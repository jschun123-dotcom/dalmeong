"""room: 실시간 방 서버. 입장(welcome)·인원 상한·move/face/ping 받기·10Hz 스냅샷·공용 음악 곡 고르기.
기준: docs/contracts-1A.md 1·4·7·12절.

규칙(상한·검증·스냅샷 내용)은 room/state.py에 있고, 여기는 socket.io와 시계만 잇는다.
"""
import asyncio
import json
import logging
import os
import time
import urllib.request

import socketio
from fastapi import FastAPI, Response

from room import metrics as metrics_mod
from room import music as music_mod
from room.state import Room

log = logging.getLogger("room")

MAX_CLIENTS = 30  # ARCHITECTURE 10절: 1단계 전체 접속 상한
SNAPSHOT_INTERVAL = 0.1  # 10Hz
WELCOME_WAIT = 1.0  # 연결 완료(CONNECT 패킷 전송)를 기다리는 최대 시간(초)

# 곡 기준(4절): 위치 = (서버 시각 − epoch_ms) mod duration_ms. 곡 고르기는 #11, 값은 환경 변수로 바꾼다.
TRACK = {
    "track_id": os.environ.get("ROOM_TRACK_ID", "c3"),
    "duration_ms": int(os.environ.get("ROOM_TRACK_DURATION_MS", "312000")),
    "epoch_ms": int(os.environ.get("ROOM_TRACK_EPOCH_MS", "1795478400000")),  # 2026-11-24 00:00 UTC
}  # 4절 옛 필드: 12절 화면은 welcome.music을 쓴다. 옛 화면 호환으로 남김

# 공용 채널(12절): 곡 묶음 파일과 예보 주소. 주소가 없으면 늘 잔잔(예보 없음과 같음)
MUSIC_CATALOG = os.environ.get("ROOM_MUSIC_CATALOG", str(music_mod.DEFAULT_CATALOG))
FORECAST_URL = os.environ.get("ROOM_FORECAST_URL", "")  # 예: http://api:8000/forecast
FORECAST_INTERVAL = 300.0  # 예보는 3시간 블록이라 5분마다 읽으면 충분
FORECAST_TIMEOUT = 3.0
MUSIC_INTERVAL = 0.25  # 곡 끝 확인 주기. 늦어도 다음 곡 시작은 끝 + 3초로 같음


def wall_ms() -> int:
    return time.time_ns() // 1_000_000


def mono() -> float:
    return time.monotonic()


def _new_room() -> Room:
    return Room(max_clients=MAX_CLIENTS, wall_ms=lambda: wall_ms())


class RoomServer(socketio.AsyncServer):
    """클라이언트가 보낸 EVENT의 이름이 서버 쪽 처리기 이름(connect·disconnect·"*")과 같으면 그 처리기를 부르지 않는다.

    python-socketio는 이름이 같은 명시 처리기를 "*"보다 먼저 부른다 → 원시 패킷 42["connect",{}]로
    connect가 다시 불려 상한 기록이 초기화되고 welcome이 다시 간다. 이런 이벤트는 모두 any_event로 보내
    모르는 이벤트로 버리고(dropped) 연결 전체 상한에도 센다. 이 메서드는 받은 EVENT 패킷에만 쓰인다.
    """

    async def _handle_event_internal(self, server, sid, eio_sid, data, namespace, id):
        name = data[0] if data else None
        if not isinstance(name, str) or name in self.handlers.get(namespace, {}):
            await any_event(name if isinstance(name, str) else repr(name), sid, *data[1:])
            return  # 버린 것이므로 ack 없음
        await super()._handle_event_internal(server, sid, eio_sid, data, namespace, id)


# 기본값: 같은 출처(Host와 같은 Origin)만 허용. caddy 뒤에서 같은 도메인으로 서비스한다.
# max_http_buffer_size: 이보다 큰 메시지는 Engine.IO가 연결을 끊는다(악의적 큰 메시지 방어, 1절).
sio = RoomServer(async_mode="asgi", max_http_buffer_size=1024)
http = FastAPI(title="dalmeong room")
state = _new_room()
playlist = music_mod.Playlist(music_mod.load_catalog(MUSIC_CATALOG), wall_ms())
stage = music_mod.CALM
_tasks: list[asyncio.Task] = []
metrics = metrics_mod.RoomMetrics(clients=lambda: state.n)  # #195: 숫자만(IP·sid는 남기지 않음)


@sio.event
async def connect(sid, environ, auth=None):
    state.max_clients = MAX_CLIENTS
    pid = state.join(sid, mono())
    if pid is None:
        metrics.refused_full()
        raise socketio.exceptions.ConnectionRefusedError("room full")
    metrics.joined(sid, mono())
    sio.start_background_task(_send_welcome, sid, pid)


async def _send_welcome(sid: str, pid: int) -> None:
    # connect 처리기 안에서 보내면 CONNECT 패킷보다 먼저 나가 버려질 수 있어, 연결이 끝난 뒤 보낸다.
    end = mono() + WELCOME_WAIT
    while not sio.manager.is_connected(sid, "/"):
        if mono() > end or sid not in state.people:
            return
        await asyncio.sleep(0.005)
    await sio.emit(
        "welcome",
        {"id": pid, "server_ms": wall_ms(), "n": state.n, "max": MAX_CLIENTS, "track": TRACK, "music": playlist.music()},
        to=sid,
    )


@sio.event
async def disconnect(sid, *args):
    state.leave(sid)
    metrics.left(sid, mono(), args[0] if args else None)  # 끊긴 이유(python-socketio 5.12+)


@sio.on("*")
async def any_event(event, sid, *args):
    """모든 클라이언트 이벤트가 여기로 온다 → 연결 전체 상한을 이벤트 종류와 관계없이 센다."""
    out = state.receive(sid, event, args, mono())
    if out.kick:
        log.info("disconnect sid=%s reason=rate", sid)
        await sio.disconnect(sid)
    if out.ack is not None:
        return out.ack
    return sio.not_handled  # ack를 보내지 않는다(버림은 조용히)


async def broadcast_once() -> None:
    snap = state.snapshot(wall_ms())
    if snap is not None:
        await sio.emit("snapshot", snap)


async def snapshot_loop(tick=broadcast_once, clock=mono, sleep=asyncio.sleep) -> None:
    """100 ms마다 tick. 목표 시각을 누적해 계산해 밀림이 쌓이지 않게 하고, 크게 밀리면 몰아 보내지 않고 다시 맞춘다."""
    next_t = clock()
    while True:
        next_t += SNAPSHOT_INTERVAL
        delay = next_t - clock()
        if delay > 0:
            await sleep(delay)
        else:
            next_t = clock()
        try:
            await tick()
        except Exception:  # 한 번 실패로 방 전체가 멈추지 않게
            log.exception("snapshot failed")


def _read_forecast(url: str) -> object:
    with urllib.request.urlopen(url, timeout=FORECAST_TIMEOUT) as r:  # noqa: S310 (설정한 내부 주소만)
        return json.loads(r.read())


async def refresh_stage(read=_read_forecast) -> str:
    """예보 단계를 새로 읽음. 실패(응답 없음·형식 오류)면 잔잔(12절)."""
    global stage
    try:
        body = await asyncio.to_thread(read, FORECAST_URL) if FORECAST_URL else None
    except Exception as e:  # 예보가 안 돼도 음악은 계속
        log.info("forecast read failed: %s", e)
        body = None
    stage = music_mod.stage_from_forecast(body)
    return stage


async def music_tick() -> None:
    """곡이 끝났으면 다음 곡을 골라 모두에게 알린다(12절 music 이벤트)."""
    m = playlist.advance(wall_ms(), stage)
    if m is not None:
        log.info("music next %s stage=%s", m["track_id"], stage)
        await sio.emit("music", m)


async def _every(seconds: float, fn) -> None:
    while True:
        try:
            await fn()
        except Exception:
            log.exception("%s failed", getattr(fn, "__name__", fn))
        await asyncio.sleep(seconds)


async def on_startup() -> None:
    global state, playlist, _tasks
    state = _new_room()  # 프로세스 시작: seq 0
    await refresh_stage()
    playlist = music_mod.Playlist(music_mod.load_catalog(MUSIC_CATALOG), wall_ms(), stage)  # 시작: 새 곡을 처음부터
    _tasks = [
        asyncio.create_task(snapshot_loop()),
        asyncio.create_task(_every(MUSIC_INTERVAL, music_tick)),
        asyncio.create_task(_every(FORECAST_INTERVAL, refresh_stage)),
    ]


async def on_shutdown() -> None:
    for t in _tasks:
        t.cancel()


@http.get("/health")
def health() -> dict:
    return {"status": "ok", "clients": state.n, "max_clients": MAX_CLIENTS, "dropped": state.dropped}


@http.get("/metrics", include_in_schema=False)
def prometheus_metrics() -> Response:
    # 내부 전용(Prometheus가 room:8000/metrics로 읽음). 밖에서는 caddy가 막는다(#195)
    return Response(metrics.render(), media_type=metrics_mod.CONTENT_TYPE)


# socket.io 경로(/socket.io/)는 sio가, 나머지 HTTP(/health)는 FastAPI가 받는다.
app = socketio.ASGIApp(sio, other_asgi_app=http, on_startup=on_startup, on_shutdown=on_shutdown)
