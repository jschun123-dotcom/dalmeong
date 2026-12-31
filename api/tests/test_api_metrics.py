"""#195 api /metrics 계약: Prometheus 형식, 경로 틀로 묶음(아무 주소나 와도 줄이 늘지 않음), 상태 묶음, IP·질의 문자열 없음."""

from __future__ import annotations

from fastapi.testclient import TestClient

from api.main import create_app
from api.metrics import ApiMetrics, code_class, route_template


def scrape(client: TestClient) -> str:
    r = client.get("/metrics")
    assert r.status_code == 200
    assert r.headers["content-type"].startswith("text/plain")
    return r.text


def test_요청은_경로_틀_방법_상태_묶음으로_셈():
    c = TestClient(create_app(load_model=False))
    c.get("/health")
    c.get("/health")
    c.get("/forecast")  # 모델 없음 → 200 no_model
    c.post("/predict", json={"rows": []})  # 모델 없음 → 503 또는 422
    text = scrape(c)
    assert 'dalmeong_api_requests_total{code="2xx",method="GET",route="/health"} 2.0' in text
    assert 'dalmeong_api_requests_total{code="2xx",method="GET",route="/forecast"} 1.0' in text
    assert 'route="/predict"' in text
    assert 'dalmeong_api_request_seconds_bucket{le="0.005",route="/health"}' in text


def test_없는_주소는_모두_unmatched_한_줄_질의_문자열은_남지_않음():
    c = TestClient(create_app(load_model=False))
    for p in ["/a", "/b?token=secret", "/x/y/z", "/.env"]:
        assert c.get(p).status_code == 404
    text = scrape(c)
    assert 'dalmeong_api_requests_total{code="4xx",method="GET",route="unmatched"} 4.0' in text
    for leak in ["/a\"", "token", "secret", "/x/y/z", ".env"]:
        assert leak not in text
    assert "testclient" not in text.lower() and "127.0.0.1" not in text  # 접속한 곳(IP)은 없음


def test_metrics_자신은_세지_않고_버전_정보가_있음(monkeypatch):
    monkeypatch.setenv("APP_VERSION", "v0.3.0")
    c = TestClient(create_app(load_model=False))
    scrape(c)
    text = scrape(c)
    assert 'route="/metrics"' not in text
    assert 'dalmeong_api_info{app_version="v0.3.0",model_version="none"} 1.0' in text


def test_처리_중_예외는_5xx로_셈():
    m = ApiMetrics("dev", "none")
    m.observe("/forecast", "get", 500, 0.2)
    m.observe("/forecast", "GET", 503, -1)  # 음수 시간은 0으로
    text = m.render().decode()
    assert 'dalmeong_api_requests_total{code="5xx",method="GET",route="/forecast"} 2.0' in text


def test_모르는_방법은_여러_개여도_other_한_줄로():
    c = TestClient(create_app(load_model=False))
    weird = ["FOO", "BAR1", "X-ANYTHING", "PROPFIND", "get2"]
    for m in weird:
        c.request(m, "/health")
    c.request("delete", "/health")  # 알려진 방법은 대문자로 그대로(경로엔 없어 405)
    text = scrape(c)
    lines = [ln for ln in text.splitlines() if ln.startswith("dalmeong_api_requests_total{")]
    assert 'dalmeong_api_requests_total{code="4xx",method="other",route="/health"} 5.0' in lines
    assert 'dalmeong_api_requests_total{code="4xx",method="DELETE",route="/health"} 1.0' in lines
    for m in weird:
        assert f'method="{m}"' not in text and f'method="{m.upper()}"' not in text


def test_도우미():
    assert code_class(204) == "2xx" and code_class(503) == "5xx" and code_class(42) == "other"
    assert route_template({}) == "unmatched"
    assert route_template({"route": type("R", (), {"path": "/health"})()}) == "/health"
