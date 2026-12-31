"""room 상태와 규칙 (socket.io 없이 시험할 수 있게 분리). 기준: docs/contracts-1A.md 1·7·11절.

시각은 모두 인자로 받는다(`t` = time.monotonic() 초, `ts_ms` = UTC 밀리초) → 시험에서 경계를 정확히 맞춘다.
"""
from __future__ import annotations

import json
import math
from collections import deque
from dataclasses import dataclass, field

MAX_MESSAGE_BYTES = 256  # 앱 상한: data를 다시 직렬화한 UTF-8 바이트 수
FLOOD_MAX_COUNT = 30  # 연결 전체(검증 전): 1초 창에 받은 메시지 수
FLOOD_MAX_BYTES = 4096  # 연결 전체(검증 전): 1초 창 바이트(크기 식 + 이벤트 이름)
FLOOD_KICK_SECONDS = 10.0  # 첫 초과 뒤 이동 창이 한 번도 정상으로 돌아오지 않고 이만큼 지나면 끊음
MOVE_PER_SEC = 12
PING_PER_SEC = 2
POSE_PER_SEC = 2
CHANNEL_PER_SEC = 2  # 계약 21절: 공용 채널 바꾸기
CHANNELS = range(-1, 16)  # 계약 21절: 0~15 공용 채널 번호(web/music/catalog.json 순서), −1 = 내 음악(YouTube)
SEATS = range(0, 15)  # 자리 번호 0~14 (계약 11절, #71 사람 결정: 시연용 15자리)
POSES = ("stand", "sit")
FACE_MIN_GAP = 0.300
WINDOW = 1.0  # 이동 1초 창 (T − 1.0, T]
_EPS = 1e-9  # 0.1 + 0.2 같은 부동소수 오차로 0.300 경계가 흔들리지 않게

FACE_IDS = range(1, 7)
HOLD_FACE = 6  # 계약 22절: '잠' — 다른 표정·움직임까지 유지, 스냅샷 hold로 나중에 온 사람에게도
WAKE_MOVE_M = 0.05  # 잠든 자리에서 수평으로 이보다 멀어지면 깸(화면 face-queue.js와 같은 값)
WAKE_Y = 0.02  # 땅에서 이보다 뜨면(점프) 깸
LIMITS = {"x": (-50.0, 50.0), "y": (0.0, 20.0), "z": (-50.0, 50.0), "yaw": (-3.15, 3.15)}
# 계약 19절(#10): move에 선택 필드 head(몸 기준 고개 각도, 라디안). 없으면 0(예전 클라이언트도 그대로 반영)
HEAD_LIMIT = (-1.22, 1.22)
# 계약 23절(#157): move에 선택 필드 jet(분사 중이면 true). 없으면 false(예전 클라이언트도 그대로 반영)


def payload_size(data) -> int | None:
    """계약의 크기 식. 직렬화할 수 없으면(바이너리 첨부 등) None."""
    try:
        return len(json.dumps(data, separators=(",", ":"), ensure_ascii=False).encode("utf-8"))
    except (TypeError, ValueError):
        return None


def _utf8_len(s: str) -> int:
    return len(s.encode("utf-8", "surrogatepass"))


def _is_number(v) -> bool:
    # bool은 int의 하위형이라 type()으로 정확히 거른다 (True를 1로 받지 않음)
    return type(v) in (int, float) and math.isfinite(v)


def _r2(v: float) -> float:
    return round(v, 2) + 0.0  # -0.0을 0.0으로


@dataclass
class Outcome:
    accepted: bool
    reason: str | None = None  # "flood" | "too_big" | "invalid" | "rate" | "unknown" (/health dropped에 합산) | "seat_taken"(정상 응답, 안 셈)
    ack: dict | None = None  # ping 반영 때, pose는 늘(이벤트 단계까지 오면 성공·실패 모두)
    kick: bool = False  # 지속 초과로 끊어야 함


@dataclass
class Person:
    id: int
    joined_at: float
    x: float = 0.0  # 첫 move 전 자리 [추론: 계약에 없음, PR에 적음]
    y: float = 0.0
    z: float = 0.0
    yaw: float = 0.0
    head: float = 0.0  # 몸 기준 고개 각도(계약 19절)
    jet: bool = False  # 분사 중(계약 23절)
    recv: deque = field(default_factory=deque)  # (t, 바이트) 받은 것 모두
    moves: deque = field(default_factory=deque)  # 반영된 move 시각
    pings: deque = field(default_factory=deque)  # 반영된 ping 시각
    poses: deque = field(default_factory=deque)  # 반영된 pose 시각
    channels: deque = field(default_factory=deque)  # 반영된 channel 시각
    ch: int = 0  # 듣는 공용 채널(계약 21절, LED 색). 보내기 전에는 기본 채널 0(달빛)
    pose: str = "stand"
    seat: int | None = None  # 앉은 자리(0~14). 서 있거나 바닥에 앉으면 None
    last_face: float | None = None
    hold: int | None = None  # 유지 중인 표정(잠 6), 없으면 None — 계약 22절
    hold_at: tuple[float, float] | None = None  # 잠든 자리 (x, z)
    over_since: float | None = None  # 연결 전체 상한을 처음 넘은 시각(정상 창이 오면 None)


def _prune(q: deque, t: float, key=lambda item: item) -> None:
    while q and key(q[0]) <= t - WINDOW:
        q.popleft()


def _over(recv: deque) -> bool:
    """연결 전체 상한(1초 창 30개 또는 4 KB)을 넘었는가."""
    return len(recv) > FLOOD_MAX_COUNT or sum(b for _, b in recv) > FLOOD_MAX_BYTES


class Room:
    def __init__(self, max_clients: int = 30, wall_ms=None):
        self.max_clients = max_clients
        self.people: dict[str, Person] = {}  # sid → Person
        self.faces: list[dict] = []  # 지난 스냅샷 이후 반영된 표정
        self.seq = 0
        self.dropped = 0
        self._wall_ms = wall_ms

    # ---- 입장·퇴장 ----
    @property
    def n(self) -> int:
        return len(self.people)

    def join(self, sid: str, t: float) -> int | None:
        """빈 자리가 있으면 작은 정수 id(1부터, 비어 있는 가장 작은 값)를, 꽉 찼으면 None."""
        if self.n >= self.max_clients:
            return None
        used = {p.id for p in self.people.values()}
        pid = next(i for i in range(1, len(used) + 2) if i not in used)
        self.people[sid] = Person(id=pid, joined_at=t)
        return pid

    def leave(self, sid: str) -> None:
        p = self.people.pop(sid, None)
        if p is not None:
            # 아직 보내지 않은 표정을 지운다: 같은 id를 다음 입장자가 받으면 남의 표정이 된다
            self.faces = [f for f in self.faces if f["id"] != p.id]

    # ---- 받기 ----
    def receive(self, sid: str, event: str, args: tuple, t: float) -> Outcome:
        p = self.people.get(sid)
        if p is None:
            return self._drop("unknown")
        data = args[0] if len(args) == 1 else args
        size = payload_size(data)

        # 1) 연결 전체 상한: 종류·정상 여부와 관계없이 받은 것 모두를 센다
        # 단독 서로게이트(JSON "\ud800")는 UTF-8로 못 바꾼다 → 예외 없이 바이트를 세고, 아래에서 모르는 이벤트로 버림
        nbytes = (size if size is not None else _utf8_len(repr(data))) + _utf8_len(str(event))
        # 연속 초과는 실제로 정상인 순간이 있었을 때만 끊긴다. 지난 메시지 뒤로 창은 줄기만 하므로
        # 가장 작았던 창은 t 바로 앞 순간의 [t−1.0, t)다(t−1.0에 받은 것은 t에 빠지므로 아직 들어 있다).
        # 그 창, 또는 이 메시지를 넣은 t 순간의 창 (t−1.0, t] 중 하나라도 상한 안이면 다시 센다.
        while p.recv and p.recv[0][0] < t - WINDOW - _EPS:
            p.recv.popleft()
        normal_before = not _over(p.recv)
        _prune(p.recv, t, key=lambda item: item[0])
        p.recv.append((t, nbytes))
        if normal_before or not _over(p.recv):
            p.over_since = None
        if _over(p.recv):
            if p.over_since is None:
                p.over_since = t
            return self._drop("flood", kick=t - p.over_since >= FLOOD_KICK_SECONDS - _EPS)

        # 2) 형식: JSON 객체 하나, 256B 이하. pose만은 여기서 버려도 이유를 ack로 돌려준다(계약 1절)
        ack = {"ok": False, "error": "invalid"} if event == "pose" else None
        if len(args) != 1 or not isinstance(data, dict) or size is None:
            return self._drop("invalid", ack=ack)
        if size > MAX_MESSAGE_BYTES:
            return self._drop("too_big", ack=ack)

        handler = {"move": self._move, "face": self._face, "ping": self._ping, "pose": self._pose, "channel": self._channel}.get(event)
        if handler is None:
            return self._drop("unknown")
        return handler(p, data, t)

    def _move(self, p: Person, d: dict, t: float) -> Outcome:
        keys = set(d) - {"head", "jet"}  # head·jet은 있어도 되고 없어도 됨(계약 19·23절)
        if keys != set(LIMITS) or not all(_is_number(d[k]) for k in LIMITS):
            return self._drop("invalid")
        if not all(lo <= d[k] <= hi for k, (lo, hi) in LIMITS.items()):
            return self._drop("invalid")
        head = d.get("head", 0.0)
        if not _is_number(head) or not HEAD_LIMIT[0] <= head <= HEAD_LIMIT[1]:
            return self._drop("invalid")
        jet = d.get("jet", False)
        if not isinstance(jet, bool):  # 참·거짓만(1·"true"·null은 버림)
            return self._drop("invalid")
        _prune(p.moves, t)
        if len(p.moves) >= MOVE_PER_SEC:
            return self._drop("rate")
        p.moves.append(t)
        p.x, p.y, p.z, p.yaw = (_r2(d[k]) for k in ("x", "y", "z", "yaw"))
        p.head = _r2(head)
        p.jet = jet
        if p.hold is not None and p.hold_at is not None:
            if math.hypot(p.x - p.hold_at[0], p.z - p.hold_at[1]) > WAKE_MOVE_M + _EPS or p.y > WAKE_Y + _EPS:
                p.hold, p.hold_at = None, None  # 움직이면 깸
        return Outcome(True)

    def _face(self, p: Person, d: dict, t: float) -> Outcome:
        fid = d.get("face_id")
        if set(d) != {"face_id"} or type(fid) is not int or fid not in FACE_IDS:
            return self._drop("invalid")
        if p.last_face is not None and t - p.last_face < FACE_MIN_GAP - _EPS:
            return self._drop("rate")
        p.last_face = t
        self.faces.append({"id": p.id, "face_id": fid})
        p.hold, p.hold_at = (fid, (p.x, p.z)) if fid == HOLD_FACE else (None, None)  # 다른 표정이면 깸
        return Outcome(True)

    def _ping(self, p: Person, d: dict, t: float) -> Outcome:
        if set(d) != {"t0"} or not _is_number(d["t0"]):
            return self._drop("invalid")
        _prune(p.pings, t)
        if len(p.pings) >= PING_PER_SEC:
            return self._drop("rate")
        p.pings.append(t)
        return Outcome(True, ack={"server_ms": self._wall_ms()})

    def _pose(self, p: Person, d: dict, t: float) -> Outcome:
        """{pose: stand|sit, seat: 0~14|null}. sit + null = 그 자리(바닥)에 앉기. 서면서 자리 번호를 주면 invalid [추론].
        이미 다른 사람이 앉은 자리면 seat_taken(버림이 아니라 정상 응답이라 dropped에 안 셈).
        다른 자리로 옮기거나 일어서면 앞 자리는 비워진다(계약 11절)."""
        pose, seat = d.get("pose"), d.get("seat", ...)
        ok_shape = set(d) == {"pose", "seat"} and pose in POSES
        ok_seat = seat is None or (type(seat) is int and seat in SEATS)
        if not ok_shape or not ok_seat or (pose == "stand" and seat is not None):
            return self._drop("invalid", ack={"ok": False, "error": "invalid"})
        _prune(p.poses, t)
        if len(p.poses) >= POSE_PER_SEC:
            return self._drop("rate", ack={"ok": False, "error": "rate_limited"})
        if seat is not None and any(o.seat == seat for o in self.people.values() if o is not p):
            # 반영되지 않았으므로 pose 초당 상한에는 세지 않는다(계약 1절 "반영된 것만")
            return Outcome(False, reason="seat_taken", ack={"ok": False, "error": "seat_taken"})
        p.poses.append(t)
        p.pose, p.seat = pose, seat
        return Outcome(True, ack={"ok": True})

    def _channel(self, p: Person, d: dict, t: float) -> Outcome:
        """{ch: −1~15}(계약 21절). 스냅샷 people[].ch로 다른 사람에게 보여 LED 색을 맞춘다. 초당 2번까지."""
        ch = d.get("ch")
        if set(d) != {"ch"} or type(ch) is not int or ch not in CHANNELS:
            return self._drop("invalid")
        _prune(p.channels, t)
        if len(p.channels) >= CHANNEL_PER_SEC:
            return self._drop("rate")
        p.channels.append(t)
        p.ch = ch
        return Outcome(True)

    def _drop(self, reason: str, kick: bool = False, ack: dict | None = None) -> Outcome:
        self.dropped += 1
        return Outcome(False, reason=reason, kick=kick, ack=ack)

    # ---- 보내기 ----
    def snapshot(self, ts_ms: int) -> dict | None:
        """10Hz 스냅샷 하나. 아무도 없으면 None(보낼 대상 없음, seq도 늘지 않음)."""
        if not self.people:
            self.faces.clear()
            return None
        people = sorted(self.people.values(), key=lambda p: p.id)
        snap = {
            "ts_ms": ts_ms,
            "seq": self.seq,
            "n": len(people),
            "people": [
                {"id": p.id, "x": p.x, "y": p.y, "z": p.z, "yaw": p.yaw, "head": p.head, "jet": p.jet, "pose": p.pose, "seat": p.seat, "hold": p.hold, "ch": p.ch}
                for p in people
            ],
            "faces": self.faces,
        }
        self.seq += 1
        self.faces = []
        return snap
