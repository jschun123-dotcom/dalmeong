"""room 지표(#195 운영 대시보드): 동시 접속·입장 수·머문 시간·끊김을 숫자로만(`GET /metrics`, 내부 전용 — caddy가 밖에서 막음).

모으지 않는 것: IP, 접속 ID(sid)·세션 토큰, 브라우저 정보, 위치. sid는 머문 시간을 재는 동안만 메모리에 두고 나가면 지운다.
머문 시간 구간: 1·5·15·30·60분(조사 문서 8절). 끊김 = 사용자가 닫은 것이 아닌 종료(핑 시간 초과·전송 오류 등).
"""

from __future__ import annotations

from prometheus_client import CONTENT_TYPE_LATEST, CollectorRegistry, Counter, Gauge, Histogram, generate_latest

STAY_BUCKETS = (60.0, 300.0, 900.0, 1800.0, 3600.0)
CONTENT_TYPE = CONTENT_TYPE_LATEST


def leave_kind(reason: object) -> str:
    """python-socketio의 끊긴 이유 → normal(사용자가 닫음)·server(서버가 끊음: 속도 제한 등)·dropped(끊김)"""
    r = str(reason or "").lower()
    if "client" in r:
        return "normal"
    if "server" in r:
        return "server"
    return "dropped" if r else "normal"  # 이유를 모르는 예전 라이브러리는 정상 종료로 봄


class RoomMetrics:
    def __init__(self, clients=lambda: 0):
        self.registry = CollectorRegistry()
        self.clients = Gauge("dalmeong_room_clients", "지금 동시 접속 수", registry=self.registry)
        self.clients.set_function(lambda: float(clients()))
        self.joins = Counter("dalmeong_room_joins_total", "입장 수", registry=self.registry)
        self.refused = Counter("dalmeong_room_refused_total", "방이 가득 차 거절한 수", registry=self.registry)
        self.leaves = Counter("dalmeong_room_leaves_total", "나간 수(종류별)", ["kind"], registry=self.registry)
        self.stay = Histogram("dalmeong_room_stay_seconds", "머문 시간(초)", buckets=STAY_BUCKETS, registry=self.registry)
        self._since: dict[str, float] = {}

    def joined(self, sid: str, now: float) -> None:
        self.joins.inc()
        self._since[sid] = now

    def refused_full(self) -> None:
        self.refused.inc()

    def left(self, sid: str, now: float, reason: object = None) -> None:
        start = self._since.pop(sid, None)
        if start is None:  # 입장하지 못한 연결(가득 참)은 세지 않음
            return
        self.leaves.labels(kind=leave_kind(reason)).inc()
        self.stay.observe(max(0.0, now - start))

    def render(self) -> bytes:
        return generate_latest(self.registry)
