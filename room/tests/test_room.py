"""room 계약 (서버·TCP 포트 없이): /health, 입장 welcome, 인원 상한, 받은 것 → 다음 스냅샷, ping ack, 스냅샷 주기.

/health는 TestClient로, 소켓은 TestClient의 메모리 내 ASGI WebSocket으로 socket.io 규약을 직접 주고받는다.
socket.io(EIO=4) 패킷: 서버 "0{...}"=열림, 클라이언트 "40"=네임스페이스 연결 요청,
서버 "40{...}"=연결 허락 / "44{...}"=연결 거부, 클라이언트 "41"=연결 해제,
"42[이벤트, 데이터]"=이벤트, "42<id>[...]"=ack 요청 이벤트, 서버 "43<id>[...]"=ack.
규칙의 경계값은 test_state.py(시계 주입). 실제 Uvicorn 서버는 test_room_integration.py (마커 integration).
"""
import asyncio
import json
import statistics
import time
from contextlib import ExitStack

import pytest
from starlette.testclient import TestClient

from room import main as room

WS_PATH = "/socket.io/?EIO=4&transport=websocket"
# 실제 브라우저처럼 Upgrade 헤더를 보낸다 (engine.io가 없으면 "Invalid websocket upgrade"로 거부)
WS_HEADERS = {"Upgrade": "websocket", "Connection": "Upgrade"}
MOVE = {"x": 3.21, "y": 0.0, "z": -12.4, "yaw": 1.57}


@pytest.fixture
def client():
    with TestClient(room.app) as c:
        yield c


def _clients(client) -> int:
    return client.get("/health").json()["clients"]


def _open_and_join(ws) -> str:
    """engine.io 열림을 받고 기본 네임스페이스 연결을 요청한다. 서버 응답 패킷을 돌려준다."""
    opened = ws.receive_text()
    assert opened.startswith("0") and "sid" in json.loads(opened[1:])
    ws.send_text("40")
    return ws.receive_text()


def _next_event(ws, name, limit=50):
    """이벤트 `name`이 올 때까지 받는다(사이의 스냅샷 등은 넘김). 데이터를 돌려준다."""
    for _ in range(limit):
        msg = ws.receive_text()
        if msg.startswith("42"):
            ev, data = json.loads(msg[2:])
            if ev == name:
                return data
    raise AssertionError(f"{name} not received")


def _wait_ack(ws, ack_id, limit=50):
    for _ in range(limit):
        msg = ws.receive_text()
        if msg.startswith(f"43{ack_id}["):
            return json.loads(msg[2 + len(str(ack_id)):])
    raise AssertionError(f"ack {ack_id} not received")


def _emit(ws, event, data, ack_id=None):
    ws.send_text(f"42{'' if ack_id is None else ack_id}{json.dumps([event, data])}")


def _leave(ws):
    ws.send_text("41")
    ws.send_text("1")  # engine.io close: 서버가 연결을 정리하게 한다


def test_health_shape(client):
    r = client.get("/health")
    assert r.status_code == 200
    body = r.json()
    assert body["status"] == "ok"
    assert body["max_clients"] == 30
    assert isinstance(body["clients"], int)
    assert isinstance(body["dropped"], int)


def test_welcome_after_join(client):
    with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as ws:
        assert _open_and_join(ws).startswith("40")
        w = _next_event(ws, "welcome")
        assert set(w) == {"id", "server_ms", "n", "max", "track", "music"}  # music: 12절 덧붙임
        assert w["id"] == 1 and w["n"] == 1 and w["max"] == 30
        assert type(w["server_ms"]) is int
        assert set(w["track"]) == {"track_id", "duration_ms", "epoch_ms"}
        assert w["track"]["duration_ms"] > 0
        assert set(w["music"]) == {"track_id", "started_at_ms", "duration_ms"}
        assert w["music"]["started_at_ms"] <= w["server_ms"] < w["music"]["started_at_ms"] + w["music"]["duration_ms"]
        _leave(ws)


def test_two_people_get_same_music(client):
    # 12절: 같은 시각에 들어온 두 사람은 같은 곡·같은 시작 시각 → 같은 위치
    with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as w1, \
            client.websocket_connect(WS_PATH, headers=WS_HEADERS) as w2:
        _open_and_join(w1)
        _open_and_join(w2)
        m1, m2 = _next_event(w1, "welcome")["music"], _next_event(w2, "welcome")["music"]
        assert m1 == m2
        _leave(w1)
        _leave(w2)


def test_track_end_broadcasts_next_music_after_gap(client):
    # 12절: 곡이 끝나면 room이 다음 곡을 고르고 모두에게 music(시작 = 끝 + 3초)
    with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as ws:
        _open_and_join(ws)
        first = _next_event(ws, "welcome")["music"]
        room.playlist.started_at_ms = room.wall_ms() - first["duration_ms"]  # 지금 막 끝난 것으로
        end = room.playlist.end_ms
        nxt = _next_event(ws, "music", limit=200)  # 0.25초 안에 옴(스냅샷 사이)
        assert nxt["started_at_ms"] == end + 3000
        assert nxt["track_id"] != first["track_id"]  # 2곡 묶음: 방금 곡은 피함
        _leave(ws)


def test_new_person_after_switch_gets_current_music(client):
    # 12절: 새로 들어온 사람은 지금 곡(바뀐 뒤의 곡)을 받는다
    with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as w1:
        _open_and_join(w1)
        _next_event(w1, "welcome")
        room.playlist.started_at_ms = room.wall_ms() - room.playlist.track.duration_ms
        nxt = _next_event(w1, "music", limit=200)
        with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as w2:
            _open_and_join(w2)
            assert _next_event(w2, "welcome")["music"] == nxt
            _leave(w2)
        _leave(w1)


def test_forecast_read_failure_means_calm(monkeypatch):
    monkeypatch.setattr(room, "FORECAST_URL", "http://forecast.invalid/forecast")

    def boom(url):
        raise OSError("no route")

    assert asyncio.run(room.refresh_stage(read=boom)) == "calm"
    assert asyncio.run(room.refresh_stage(read=lambda url: {"status": "ok", "forecast": {"kp": 5.0}})) == "storm"
    monkeypatch.setattr(room, "FORECAST_URL", "")
    assert asyncio.run(room.refresh_stage(read=boom)) == "calm"  # 주소 없음: 읽지 않고 잔잔


def test_connect_and_disconnect_change_count(client):
    before = _clients(client)
    with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as ws:
        assert _open_and_join(ws).startswith("40")
        assert _clients(client) == before + 1
        _leave(ws)
    assert _clients(client) == before


def test_30_join_31st_refused_room_full(client):
    with ExitStack() as stack:
        socks = []
        for _ in range(30):
            ws = stack.enter_context(client.websocket_connect(WS_PATH, headers=WS_HEADERS))
            assert _open_and_join(ws).startswith("40")
            socks.append(ws)
        assert _clients(client) == 30
        with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as extra:
            reply = _open_and_join(extra)
            assert reply.startswith("44")
            assert json.loads(reply[2:])["message"] == "room full"
        assert _clients(client) == 30
        for ws in socks:
            _leave(ws)
    assert _clients(client) == 0


def test_move_and_face_appear_in_next_snapshot(client):
    with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as ws:
        _open_and_join(ws)
        me = _next_event(ws, "welcome")["id"]
        _emit(ws, "move", MOVE)
        _emit(ws, "face", {"face_id": 6})
        seen_pos = seen_face = False
        for _ in range(30):
            s = _next_event(ws, "snapshot")
            p = next(p for p in s["people"] if p["id"] == me)
            seen_pos |= (p["x"], p["z"], p["yaw"]) == (3.21, -12.4, 1.57)
            seen_face |= {"id": me, "face_id": 6} in s["faces"]
            if seen_pos and seen_face:
                break
        assert seen_pos and seen_face
        assert p["pose"] == "stand" and p["seat"] is None
        _leave(ws)


def test_oversized_message_dropped_and_counted(client):
    with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as ws:
        _open_and_join(ws)
        me = _next_event(ws, "welcome")["id"]
        _emit(ws, "move", {**MOVE, "pad": "가" * 80})  # 한글 80자 = 240B → 257B 넘음
        _emit(ws, "ping", {"t0": 1}, ack_id=1)  # 순서 표지: 이 ack가 오면 앞의 move도 처리됨
        _wait_ack(ws, 1)
        s = _next_event(ws, "snapshot")
        assert next(p for p in s["people"] if p["id"] == me)["x"] == 0.0  # 반영 안 됨
        assert client.get("/health").json()["dropped"] >= 1
        _leave(ws)


def test_ping_ack_returns_integer_server_ms(client):
    with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as ws:
        _open_and_join(ws)
        _emit(ws, "ping", {"t0": 1795500000123}, ack_id=7)
        (ack,) = _wait_ack(ws, 7)
        assert set(ack) == {"server_ms"} and type(ack["server_ms"]) is int
        _leave(ws)


def test_dropped_events_send_no_ack():
    """버린 메시지는 ack 없음 → 처리기가 not_handled를 돌려준다(socket.io가 ack를 보내지 않음). pose만 예외(아래)."""
    room.state = room._new_room()
    room.state.join("sid-a", 0.0)
    for event, data in [("ping", {"t0": "x"}), ("face", {"face_id": 0}), ("zz", {})]:
        assert asyncio.run(room.any_event(event, "sid-a", data)) is room.sio.not_handled


def test_pose_always_gets_ack_through_handler():
    """pose(1단계 B, 계약 1절): 성공·실패 모두 ack 하나."""
    room.state = room._new_room()
    room.state.join("sid-a", 0.0)
    room.state.join("sid-b", 0.0)
    assert asyncio.run(room.any_event("pose", "sid-a", {"pose": "sit", "seat": 4})) == {"ok": True}
    assert asyncio.run(room.any_event("pose", "sid-b", {"pose": "sit", "seat": 4})) == {"ok": False, "error": "seat_taken"}
    assert asyncio.run(room.any_event("pose", "sid-b", {"pose": "sit", "seat": 15})) == {"ok": False, "error": "invalid"}


def test_sustained_flood_disconnects(client, monkeypatch):
    clock = {"t": 1000.0}
    monkeypatch.setattr(room, "mono", lambda: clock["t"])
    with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as ws:
        _open_and_join(ws)
        _next_event(ws, "welcome")
        for k in range(20):
            # 0.5초마다 31개(모두 버림) → 이동 창이 계속 상한을 넘는다. 처리가 끝난 것을 본 뒤 시계를 넘긴다
            clock["t"] = 1000.5 + k * 0.5  # 첫 초과 1000.5
            target = client.get("/health").json()["dropped"] + 31
            for _ in range(31):
                _emit(ws, "zz", {})
            for _ in range(200):
                if client.get("/health").json()["dropped"] >= target:
                    break
                time.sleep(0.01)
            else:
                raise AssertionError("messages not processed")
            assert _clients(client) == 1  # 9.5초까지는 유지
        clock["t"] = 1010.5  # 첫 초과 후 10초
        _emit(ws, "zz", {})
        for _ in range(200):
            if ws.receive_text() == "41":  # 서버가 네임스페이스 연결을 끊음
                break
        else:
            raise AssertionError("not disconnected")
    assert _clients(client) == 0


def test_lone_surrogate_event_name_packet_dropped_and_counted(client):
    """JSON으로는 보낼 수 있는 단독 서로게이트 이벤트 이름: 예외 없이 버리고 dropped만 늘린다(연결 유지)."""
    with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as ws:
        _open_and_join(ws)
        _next_event(ws, "welcome")
        before = client.get("/health").json()["dropped"]
        ws.send_text('42["\\ud800",{"face_id":1}]')  # 실제 패킷 그대로(이스케이프된 단독 서로게이트)
        _emit(ws, "ping", {"t0": 1}, ack_id=3)  # 순서 표지: 이 ack가 오면 앞의 패킷도 처리됨
        _wait_ack(ws, 3)
        assert client.get("/health").json()["dropped"] == before + 1
        assert _clients(client) == 1
        _leave(ws)


@pytest.mark.parametrize("name", ["connect", "disconnect", "*"])
def test_raw_event_with_handler_name_dropped_not_lifecycle(client, name):
    """원시 패킷 42["connect",{}] 등: 생명주기 처리기를 부르지 않고 버림(dropped +1). 자리·id·연결은 그대로."""
    with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as ws:
        _open_and_join(ws)
        me = _next_event(ws, "welcome")["id"]
        before = client.get("/health").json()["dropped"]
        ws.send_text(f'42["{name}",{{}}]')  # 실제 패킷 그대로
        _emit(ws, "ping", {"t0": 1}, ack_id=5)  # 순서 표지
        seen = []
        for _ in range(50):
            msg = ws.receive_text()
            seen.append(msg)
            if msg.startswith("435["):
                break
        assert not any(m.startswith('42["welcome"') for m in seen)  # welcome이 다시 가지 않음
        assert client.get("/health").json()["dropped"] == before + 1
        assert _clients(client) == 1
        s = _next_event(ws, "snapshot")
        assert [p["id"] for p in s["people"]] == [me]  # 새 Person으로 덮이지 않음
        _leave(ws)


def test_unknown_path_is_404(client):
    assert client.get("/nope").status_code == 404


# ---- 스냅샷 주기 ----
class _Stop(BaseException):
    pass


def _run_loop(ticks, tick_cost=0.0):
    """가짜 시계로 snapshot_loop를 돌려 tick 시각 목록을 얻는다."""
    clock = {"t": 50.0}
    times = []

    async def sleep(d):
        clock["t"] += d

    async def tick():
        times.append(clock["t"])
        clock["t"] += tick_cost
        if len(times) >= ticks:
            raise _Stop

    with pytest.raises(_Stop):
        asyncio.run(room.snapshot_loop(tick=tick, clock=lambda: clock["t"], sleep=sleep))
    return times


def test_loop_ticks_every_100ms_without_drift():
    times = _run_loop(50, tick_cost=0.03)  # tick이 30 ms 걸려도 간격은 100 ms
    gaps = [b - a for a, b in zip(times, times[1:])]
    assert all(abs(g - 0.1) < 1e-6 for g in gaps)
    assert abs(times[-1] - times[0] - 4.9) < 1e-6  # 누적 밀림 없음


def test_loop_does_not_burst_after_stall():
    times = _run_loop(5, tick_cost=0.35)  # 한 번에 350 ms 밀림 → 몰아 보내지 않고 바로 다음
    gaps = [b - a for a, b in zip(times, times[1:])]
    assert all(g >= 0.35 - 1e-6 for g in gaps)


def test_real_snapshots_seq_by_one_about_100ms(client):
    with client.websocket_connect(WS_PATH, headers=WS_HEADERS) as ws:
        _open_and_join(ws)
        snaps = [_next_event(ws, "snapshot") for _ in range(12)]
        _leave(ws)
    seqs = [s["seq"] for s in snaps]
    assert seqs == list(range(seqs[0], seqs[0] + 12))
    gaps = [b["ts_ms"] - a["ts_ms"] for a, b in zip(snaps, snaps[1:])]
    assert 80 <= statistics.median(gaps) <= 120
