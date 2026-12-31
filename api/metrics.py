"""api 지표(#195 운영 대시보드): 요청 수·응답 시간·오류를 Prometheus 형식으로(`GET /metrics`, 내부 전용 — caddy가 밖에서 막음).

- 경로는 **경로 틀**(`/forecast`, `/observatory` …)로 묶는다. 틀에 맞지 않는 주소는 모두 `unmatched` — 아무 주소나 와도 줄이 늘지 않게.
- IP·질의 문자열·본문·사용자 정보는 모으지 않는다.
- 상태는 `2xx`·`4xx`·`5xx`처럼 묶음으로(SRE 네 신호의 오류·트래픽·지연). 방법도 알려진 것만, 나머지는 `other`.
- 앱마다 따로 된 registry(시험이 앱을 여러 번 만들어도 섞이지 않게).
"""

from __future__ import annotations

from prometheus_client import CONTENT_TYPE_LATEST, CollectorRegistry, Counter, Gauge, Histogram, generate_latest

BUCKETS = (0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1.0, 2.5, 5.0)
CONTENT_TYPE = CONTENT_TYPE_LATEST
UNMATCHED = "unmatched"


def route_template(scope: dict) -> str:
    """라우터가 맞춘 경로 틀(FastAPI가 scope["route"]에 넣음). 없으면 unmatched"""
    path = getattr(scope.get("route"), "path", None)
    return path if isinstance(path, str) and path.startswith("/") else UNMATCHED


KNOWN_METHODS = frozenset({"GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"})


def method_label(method: str) -> str:
    """알려진 HTTP 방법만 그대로, 나머지(아무 글자나 보낸 것)는 모두 other — 방법을 바꿔 가며 보내도 줄이 늘지 않게(Codex 0c42e1d)"""
    m = method.upper()
    return m if m in KNOWN_METHODS else "other"


def code_class(status: int) -> str:
    return f"{int(status) // 100}xx" if 100 <= int(status) <= 599 else "other"


class ApiMetrics:
    def __init__(self, app_version: str, model_version: str):
        self.registry = CollectorRegistry()
        self.requests = Counter("dalmeong_api_requests_total", "api 요청 수(경로 틀·방법·상태 묶음)",
                                ["route", "method", "code"], registry=self.registry)
        self.latency = Histogram("dalmeong_api_request_seconds", "api 응답 시간(초, 경로 틀별)",
                                 ["route"], buckets=BUCKETS, registry=self.registry)
        self.info = Gauge("dalmeong_api_info", "지금 앱·모델 버전(값은 늘 1)", ["app_version", "model_version"],
                          registry=self.registry)
        self.info.labels(app_version=app_version, model_version=model_version).set(1)

    def observe(self, route: str, method: str, status: int, seconds: float) -> None:
        self.requests.labels(route=route, method=method_label(method), code=code_class(status)).inc()
        self.latency.labels(route=route).observe(max(0.0, seconds))

    def render(self) -> bytes:
        return generate_latest(self.registry)
