"""api /health 계약: ARCHITECTURE 5-5(모델 없이 뜸, model_version "none"), 6-3(collector 마지막 수집 성공 시각).

collector 상태: 마지막 성공이 10분 미만 전 → fresh, 10분부터 → stale, 기록 없음 → none (이슈 #18 사람 결정).
"""
import pytest
from fastapi.testclient import TestClient

from api.main import app, create_app

client = TestClient(app)  # 환경 변수 그대로(모델·DB 없음) = 첫 배포 상태


def test_health_returns_200_with_exact_keys():
    r = client.get("/health")
    assert r.status_code == 200
    assert set(r.json()) == {"status", "app_version", "model_version", "collector"}
    assert set(r.json()["collector"]) == {"last_success_at", "state"}


def test_health_bootstrap_state_without_model_or_db(monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    body = client.get("/health").json()
    assert body["status"] == "ok"
    assert body["model_version"] == "none"
    assert body["collector"] == {"last_success_at": None, "state": "none"}


def test_health_shows_loaded_model_version(client):
    assert client.get("/health").json()["model_version"] == "2026-11-23-01"


def test_app_version_defaults_to_dev(monkeypatch):
    monkeypatch.delenv("APP_VERSION", raising=False)
    assert client.get("/health").json()["app_version"] == "dev"


def test_app_version_comes_from_env(monkeypatch):
    monkeypatch.setenv("APP_VERSION", "v0.1.0")
    assert client.get("/health").json()["app_version"] == "v0.1.0"


def test_health_rejects_post():
    assert client.post("/health").status_code == 405


def test_unknown_path_is_404():
    assert client.get("/nope").status_code == 404


# --- collector 마지막 수집 성공 시각 (세 상태, 10분 경계) ---------------------

@pytest.mark.parametrize("now, state", [
    ("2026-11-24T06:10:59Z", "fresh"),   # 9분 59초 뒤
    ("2026-11-24T06:11:00Z", "stale"),   # 정확히 10분 뒤
    ("2026-11-24T06:01:00Z", "fresh"),   # 방금
    ("2026-11-24T09:00:00Z", "stale"),
])
def test_collector_state_ten_minute_boundary(client, db, clock, now, state):
    db.collector_table()
    db.collector_run("2026-11-24T06:01:00Z", ok=True)
    clock.set(now)
    assert client.get("/health").json()["collector"] == {"last_success_at": "2026-11-24T06:01:00Z",
                                                         "state": state}


def test_collector_failed_runs_do_not_count_as_success(client, db, clock):
    db.collector_table()
    db.collector_run("2026-11-24T05:50:00Z", ok=True)
    db.collector_run("2026-11-24T06:05:00Z", ok=False)  # 나중 회차는 실패
    clock.set("2026-11-24T06:06:00Z")
    assert client.get("/health").json()["collector"] == {"last_success_at": "2026-11-24T05:50:00Z",
                                                         "state": "stale"}


def test_collector_latest_of_several_successes(client, db, clock):
    db.collector_table()
    for t in ("2026-11-24T05:51:00Z", "2026-11-24T06:01:00Z", "2026-11-24T05:56:00Z"):
        db.collector_run(t, ok=True)
    clock.set("2026-11-24T06:02:00Z")
    assert client.get("/health").json()["collector"]["last_success_at"] == "2026-11-24T06:01:00Z"


def test_collector_no_record(client, db):
    db.collector_table()
    assert client.get("/health").json()["collector"] == {"last_success_at": None, "state": "none"}


def test_collector_table_not_yet_created_is_no_record(client):
    """#19 마이그레이션 전: 표가 없어도 /health는 200, 기록 없음."""
    r = client.get("/health")
    assert r.status_code == 200
    assert r.json()["collector"] == {"last_success_at": None, "state": "none"}


def test_health_is_200_when_db_unreachable(model, tmp_path):
    bad = str(tmp_path / "no-such-dir" / "x.sqlite")
    c = TestClient(create_app(model, database_url=lambda: bad))
    r = c.get("/health")
    assert r.status_code == 200
    assert r.json()["collector"]["state"] == "none"
