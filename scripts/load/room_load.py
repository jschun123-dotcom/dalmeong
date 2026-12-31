"""room 부하 시험 (#34): 가짜 접속 N명이 움직임·표정을 보내고 스냅샷을 받으며 지연·놓친 수·재접속 시간을 잰다.

사용(사람·워크플로만 — 실제 서버에 부하를 준다):
    uv run python -m scripts.load.room_load --url https://<도메인> --clients 30 --duration 300 --out load.json
    --overflow  : 모두 붙은 뒤 한 명 더 붙여 'room full'로 거절되는지 확인(상한 30)
    --smoke     : 로컬 room(uvicorn room.main:app)에 3명·10초만 — 서버 없이 도구가 도는지 보기

보내는 것(계약 1절 상한 안): move 10Hz(제자리 근처 천천히 걷기), face 8초마다, ping 2초마다(ack로 RTT·시계 차이).
재접속 대기는 시험용으로 짧게(0.5→2초). 화면(room-client.js)은 2→10초라 실제 사람의 재접속은 이보다 늦을 수 있다.
Origin 머리글은 넣지 않는다: websocket-client가 주소에서 같은 출처 값(https://도메인)을 스스로 넣고, 겹쳐 넣으면 room이 거절한다.
결과: JSON(요약·합격 줄·가짜 접속 기록 없이 숫자만) + 표(마크다운). 합격 기준이 안 맞으면 종료 코드 1.
"""
from __future__ import annotations

import argparse
import json
import math
import random
import sys
import threading
import time

import socketio

from scripts.load import stats

MOVE_HZ = 10
FACE_EVERY_S = 8.0
PING_EVERY_S = 2.0


def now_ms() -> float:
    return time.time() * 1000


class FakeVisitor:
    """가짜 접속 하나. 이벤트 처리는 python-socketio 배경 스레드, 보내기는 이 객체의 스레드."""

    def __init__(self, k: int, url: str, path: str, reconnect_max: float):
        self.k = k
        self.url, self.path = url, path
        self.sio = socketio.Client(reconnection=True, reconnection_delay=0.5, reconnection_delay_max=reconnect_max)
        self.connections: list[list[dict]] = []
        self.pings: list[tuple[float, float, float]] = []
        self.disconnects: list[str] = []
        self.reconnects_s: list[float] = []
        self.refused: str | None = None
        self.welcome: dict | None = None
        self.last_n: int | None = None  # 마지막 스냅샷의 방 인원(진짜 사람 포함)
        self._down_at: float | None = None
        self._stop = threading.Event()
        self.sio.on("connect", self._on_connect)
        self.sio.on("disconnect", self._on_disconnect)
        self.sio.on("welcome", self._on_welcome)
        self.sio.on("snapshot", self._on_snapshot)
        # 걷기 시작 자리: 시작 줄 근처(실제 화면과 비슷한 범위, 계약 범위 |x|,|z| ≤ 50)
        self.x, self.z, self.yaw = random.uniform(-8, 8), random.uniform(8, 16), random.uniform(-3, 3)

    def _on_connect(self):
        self.connections.append([])
        if self._down_at is not None:
            self.reconnects_s.append(time.monotonic() - self._down_at)
            self._down_at = None

    def _on_disconnect(self, *args):
        self.disconnects.append(str(args[0]) if args else "")
        if not self._stop.is_set():
            self._down_at = time.monotonic()

    def _on_welcome(self, data):
        self.welcome = data

    def _on_snapshot(self, data):
        t = now_ms()
        self.last_n = data.get("n")
        if self.connections:
            self.connections[-1].append({"t": t, "seq": data["seq"], "ts": data["ts_ms"]})

    def connect(self) -> bool:
        try:
            self.sio.connect(self.url, transports=["websocket"],
                             socketio_path=self.path, wait_timeout=5)
            return True
        except socketio.exceptions.ConnectionError as e:
            self.refused = str(e) or repr(e)
            return False

    def _step(self, dt: float) -> dict:
        self.yaw = math.remainder(self.yaw + random.uniform(-0.3, 0.3) * dt, 2 * math.pi)
        self.x = max(-45.0, min(45.0, self.x + math.sin(self.yaw) * 0.8 * dt))
        self.z = max(-45.0, min(45.0, self.z + math.cos(self.yaw) * 0.8 * dt))
        return {"x": round(self.x, 2), "y": 0.0, "z": round(self.z, 2), "yaw": round(max(-3.15, min(3.15, self.yaw)), 2)}

    def run(self, until: float) -> None:
        """until(monotonic)까지 보낸다. 끊겨 있는 동안은 보내지 않고 python-socketio가 다시 붙기를 기다린다."""
        dt = 1 / MOVE_HZ
        next_face = time.monotonic() + random.uniform(0, FACE_EVERY_S)
        next_ping = time.monotonic() + random.uniform(0, PING_EVERY_S)
        while time.monotonic() < until and not self._stop.is_set():
            if self.sio.connected:
                try:
                    self.sio.emit("move", self._step(dt))
                    tm = time.monotonic()
                    if tm >= next_face:
                        self.sio.emit("face", {"face_id": random.randint(1, 5)})  # 6(잠)은 유지 표정이라 뺌
                        next_face = tm + FACE_EVERY_S
                    if tm >= next_ping:
                        t0 = now_ms()
                        ack = self.sio.call("ping", {"t0": t0}, timeout=2)
                        self.pings.append((t0, float(ack["server_ms"]), now_ms()))
                        next_ping = tm + PING_EVERY_S
                except (socketio.exceptions.BadNamespaceError, socketio.exceptions.TimeoutError, TypeError, KeyError):
                    pass  # 보내는 순간 끊김·ack 늦음 — 끊김은 disconnect 기록으로 센다
            time.sleep(dt)

    def close(self) -> None:
        self._stop.set()
        try:
            self.sio.disconnect()
        except Exception:  # noqa: BLE001 — 이미 끊겼으면 그대로
            pass

    def record(self) -> dict:
        """끝난 순간의 기록(복사본) — 뒤에 close()가 남기는 정상 종료는 끊김으로 세지 않는다"""
        return {"connected": self.sio.connected, "refused": self.refused, "connections": [list(c) for c in self.connections],
                "pings": list(self.pings), "reconnects_s": list(self.reconnects_s), "disconnects": list(self.disconnects)}


def overflow_check(url: str, path: str, people_now: int | None, room_max: int | None) -> dict:
    """방이 꽉 찼을 때 한 명 더 → 'room full' 거절인지. 꽉 차지 않았으면(다른 사람이 나감 등) 건너뜀."""
    if room_max is None or people_now is None or people_now < room_max:
        return {"skipped": True, "why": f"방이 꽉 차지 않음({people_now}/{room_max})"}
    extra = socketio.Client(reconnection=False)
    why: list[str] = []  # 거절 이유는 예외 글자에 안 남고 connect_error 이벤트로만 온다
    extra.on("connect_error", lambda data=None: why.append(str(data.get("message", data) if isinstance(data, dict) else data)))
    try:
        extra.connect(url, transports=["websocket"], socketio_path=path, wait_timeout=5)
        extra.disconnect()
        return {"refused": False, "message": "붙어 버림"}
    except socketio.exceptions.ConnectionError as e:
        return {"refused": True, "message": why[0] if why else str(e)}


def table(rows: list[dict]) -> str:
    lines = ["| 기준 | 값 | 기준값 | 결과 |", "|---|---|---|---|"]
    lines += [f'| {r["name"]} | {r["value"]} | {r["limit"]} | {"통과" if r["ok"] else "**실패**"} |' for r in rows]
    return "\n".join(lines)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--url", default="http://127.0.0.1:8001", help="사이트 주소(https://도메인) 또는 로컬 room")
    ap.add_argument("--path", default=None, help="Socket.IO 경로. 기본: 사이트면 room/socket.io, --smoke면 socket.io")
    ap.add_argument("--clients", type=int, default=30)
    ap.add_argument("--duration", type=float, default=300.0, help="모두 붙은 뒤 유지 초")
    ap.add_argument("--ramp", type=float, default=0.2, help="접속 사이 간격 초(한꺼번에 몰리지 않게)")
    ap.add_argument("--reconnect-max", type=float, default=2.0)
    ap.add_argument("--overflow", action="store_true")
    ap.add_argument("--smoke", action="store_true")
    ap.add_argument("--label", default="steady", help="결과에 적을 시나리오 이름(steady·deploy·restart)")
    ap.add_argument("--out", default=None)
    a = ap.parse_args(argv)
    if a.smoke:
        a.clients, a.duration = min(a.clients, 3), min(a.duration, 10.0)
    path = a.path or ("socket.io" if a.smoke else "room/socket.io")
    if not 1 <= a.clients <= 30:
        ap.error("--clients는 1~30(상한 넘는 것은 --overflow로 한 명만)")

    started = time.time()
    visitors = [FakeVisitor(k, a.url, path, a.reconnect_max) for k in range(a.clients)]
    for v in visitors:
        v.connect()
        time.sleep(a.ramp)
    time.sleep(1.0)  # welcome·첫 스냅샷
    welcomes = [v.welcome for v in visitors if v.welcome]
    room_max = welcomes[0]["max"] if welcomes else None
    room_n = max((v.last_n for v in visitors if v.last_n is not None), default=None)
    overflow = overflow_check(a.url, path, room_n, room_max) if a.overflow else None
    mine = sum(v.sio.connected for v in visitors)
    print(f"가짜 접속 {mine}/{a.clients} 붙음, 방 인원 {room_n}/{room_max}, 유지 {a.duration:g}초", flush=True)

    until = time.monotonic() + a.duration
    threads = [threading.Thread(target=v.run, args=(until,), daemon=True) for v in visitors if not v.refused]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    records = [v.record() for v in visitors]
    for v in visitors:
        v.close()

    summary = stats.summarize(records)
    rows = stats.judge(summary, overflow=overflow)
    result = {"label": a.label, "url": a.url, "started_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(started)),
              "ended_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "started_epoch": int(started),
              "ended_epoch": int(time.time()) + 1, "duration_s": a.duration,
              "clients": a.clients, "reconnect_delay_max_s": a.reconnect_max, "summary": summary, "overflow": overflow,
              "criteria": stats.DEFAULT_CRITERIA, "rows": rows, "ok": all(r["ok"] for r in rows)}
    text = json.dumps(result, ensure_ascii=False, indent=2)
    if a.out:
        with open(a.out, "w", encoding="utf-8") as f:
            f.write(text)
    print(text)
    print(table(rows))
    return 0 if result["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
