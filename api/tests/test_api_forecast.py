"""api /forecast 계약 (contracts-1A 3절). 항상 200, 상태 5개, 예보 선택 순서, 표시 Kp 반올림.

기대값은 계약의 테스트 경계값 표에서 옮겼다. 시각은 서버 시계를 주입해 경계를 정확히 맞춘다.
"""

from __future__ import annotations

from decimal import Decimal

import pytest

from api import forecast as fc

KEYS = {"status", "now", "model_version", "forecast"}
FORECAST_KEYS = {"kp", "storm", "g_scale", "target_start", "target_end", "issued_at", "valid_until",
                 "model_version"}


def get(client, clock, now):
    clock.set(now)
    r = client.get("/forecast")
    assert r.status_code == 200  # 어떤 상태든 200
    body = r.json()
    assert set(body) == KEYS
    assert body["now"] == now
    if body["forecast"] is not None:
        assert set(body["forecast"]) == FORECAST_KEYS
    return body


# --- 모양 -------------------------------------------------------------------------

def test_ok_example_from_contract(client, db, clock):
    db.issued("2026-11-24T06:00:00Z", "2026-11-24T06:10:12Z", 3.6712)
    body = get(client, clock, "2026-11-24T06:12:03Z")
    assert body == {
        "status": "ok", "now": "2026-11-24T06:12:03Z", "model_version": "2026-11-23-01",
        "forecast": {"kp": 3.67, "storm": False, "g_scale": 0,
                     "target_start": "2026-11-24T06:00:00Z", "target_end": "2026-11-24T09:00:00Z",
                     "issued_at": "2026-11-24T06:10:12Z", "valid_until": "2026-11-24T09:00:00Z",
                     "model_version": "2026-11-23-01"}}


def test_forecast_model_version_is_the_issuing_model(client, db, clock):
    """forecast.model_version = 그 예보를 낸 모델, 바깥 = 지금 api 모델(롤백 뒤 다를 수 있음)."""
    db.issued("2026-11-24T06:00:00Z", "2026-11-24T06:10:12Z", 3.0, model_version="2026-11-22-01")
    body = get(client, clock, "2026-11-24T06:12:03Z")
    assert body["model_version"] == "2026-11-23-01"
    assert body["forecast"]["model_version"] == "2026-11-22-01"


# --- 상태 경계 --------------------------------------------------------------------

def test_valid_until_boundary(client, db, clock):
    db.issued("2026-11-24T03:00:00Z", "2026-11-24T03:10:08Z", 2.1)
    assert get(client, clock, "2026-11-24T05:59:59Z")["status"] == "ok"
    assert get(client, clock, "2026-11-24T06:00:00Z")["status"] == "issuing"


@pytest.mark.parametrize("now", ["2026-11-24T06:00:00Z", "2026-11-24T06:05:00Z", "2026-11-24T06:10:00Z"])
def test_presentation_time_is_issuing_with_previous_forecast(client, db, clock, now):
    db.issued("2026-11-24T03:00:00Z", "2026-11-24T03:10:08Z", 2.1)
    body = get(client, clock, now)
    assert body["status"] == "issuing"
    assert body["forecast"]["target_start"] == "2026-11-24T03:00:00Z"
    assert body["forecast"]["valid_until"] == "2026-11-24T06:00:00Z"
    assert body["forecast"]["kp"] == 2.1


def test_new_forecast_after_issue_is_ok(client, db, clock):
    db.issued("2026-11-24T03:00:00Z", "2026-11-24T03:10:08Z", 2.1)
    db.issued("2026-11-24T06:00:00Z", "2026-11-24T06:10:12Z", 3.0)
    body = get(client, clock, "2026-11-24T06:10:13Z")
    assert body["status"] == "ok"
    assert body["forecast"]["target_start"] == "2026-11-24T06:00:00Z"


def test_issuing_window_boundary_thirty_minutes(client, db, clock):
    db.issued("2026-11-24T03:00:00Z", "2026-11-24T03:10:08Z", 2.1)
    assert get(client, clock, "2026-11-24T06:29:59Z")["status"] == "issuing"
    body = get(client, clock, "2026-11-24T06:30:00Z")
    assert body["status"] == "expired"
    assert body["forecast"]["target_start"] == "2026-11-24T03:00:00Z"  # 이전 예보를 함께 보냄


def test_input_missing_recorded_for_current_block(client, db, clock):
    db.issued("2026-11-24T03:00:00Z", "2026-11-24T03:10:08Z", 2.1)
    db.input_missing("2026-11-24T06:00:00Z", "2026-11-24T06:10:00Z")
    body = get(client, clock, "2026-11-24T06:10:00Z")
    assert body["status"] == "input_missing"
    assert body["forecast"]["target_start"] == "2026-11-24T03:00:00Z"


def test_input_missing_of_other_block_does_not_count(client, db, clock):
    db.issued("2026-11-24T03:00:00Z", "2026-11-24T03:10:08Z", 2.1)
    db.input_missing("2026-11-24T03:00:00Z", "2026-11-24T03:10:00Z")  # 지난 블록의 시도
    assert get(client, clock, "2026-11-24T06:10:00Z")["status"] == "issuing"


def test_ok_wins_over_input_missing_of_same_block(client, db, clock):
    """같은 블록에 입력 부족 시도 뒤 발행이 성공했으면 ok(2번이 3번보다 먼저)."""
    db.input_missing("2026-11-24T06:00:00Z", "2026-11-24T06:10:00Z")
    db.issued("2026-11-24T06:00:00Z", "2026-11-24T06:40:00Z", 3.0)
    assert get(client, clock, "2026-11-24T06:41:00Z")["status"] == "ok"


def test_no_model_comes_first_even_with_forecast_rows(client_no_model, db, clock):
    db.issued("2026-11-24T06:00:00Z", "2026-11-24T06:10:12Z", 3.0)
    body = get(client_no_model, clock, "2026-11-24T06:12:03Z")
    assert body == {"status": "no_model", "now": "2026-11-24T06:12:03Z", "model_version": "none",
                    "forecast": None}


def test_no_model_without_database_is_still_200(clock):
    from fastapi.testclient import TestClient

    from api.main import create_app

    c = TestClient(create_app(None, load_model=False, database_url=lambda: None, clock=clock))
    assert get(c, clock, "2026-11-20T09:00:00Z")["status"] == "no_model"


@pytest.mark.parametrize("now, missing, status", [
    ("2026-11-24T06:05:00Z", False, "issuing"),
    ("2026-11-24T06:10:00Z", True, "input_missing"),
    ("2026-11-24T06:40:00Z", False, "expired"),
])
def test_no_rows_with_model(client, db, clock, now, missing, status):
    if missing:
        db.input_missing("2026-11-24T06:00:00Z", "2026-11-24T06:10:00Z")
    body = get(client, clock, now)
    assert body["status"] == status
    assert body["forecast"] is None


def test_future_target_rows_are_not_used(client, db, clock):
    db.issued("2026-11-24T09:00:00Z", "2026-11-24T09:00:00Z", 3.0)  # 대상이 now보다 미래
    body = get(client, clock, "2026-11-24T06:40:00Z")
    assert body["forecast"] is None
    assert body["status"] == "expired"


def test_same_block_two_issues_latest_issued_at_wins(client, db, clock):
    db.issued("2026-11-24T06:00:00Z", "2026-11-24T06:40:00Z", 4.0)
    db.issued("2026-11-24T06:00:00Z", "2026-11-24T06:10:00Z", 3.0)  # 늦게 쌓였지만 issued_at이 이름
    assert get(client, clock, "2026-11-24T06:50:00Z")["forecast"]["kp"] == 4.0


def test_same_block_same_issued_at_larger_id_wins(client, db, clock):
    db.issued("2026-11-24T06:00:00Z", "2026-11-24T06:10:00Z", 3.0)
    db.issued("2026-11-24T06:00:00Z", "2026-11-24T06:10:00Z", 4.0)  # id 더 큼
    assert get(client, clock, "2026-11-24T06:50:00Z")["forecast"]["kp"] == 4.0


def test_later_target_wins_over_later_issued_at(client, db, clock):
    db.issued("2026-11-24T06:00:00Z", "2026-11-24T06:10:00Z", 3.0)
    db.issued("2026-11-24T03:00:00Z", "2026-11-24T08:00:00Z", 1.0)  # 지난 블록을 늦게 낸 것
    assert get(client, clock, "2026-11-24T08:01:00Z")["forecast"]["kp"] == 3.0


# --- 표시 Kp: 자르기 → ROUND_HALF_UP 2자리 → storm·g_scale ---------------------------

@pytest.mark.parametrize("raw, kp, storm, g", [
    (-0.3, 0.0, False, 0), (9.4, 9.0, True, 5),
    (4.994999, 4.99, False, 0), (4.995, 5.0, True, 1), (6.995, 7.0, True, 3),
    (-0.004, 0.0, False, 0), (9.004, 9.0, True, 5),
    (2.005, 2.01, False, 0), (2.675, 2.68, False, 0),  # round()라면 짝수 반올림·float 오차로 2.0·2.67
])
def test_display_kp_through_api(client, db, clock, raw, kp, storm, g):
    db.issued("2026-11-24T06:00:00Z", "2026-11-24T06:10:12Z", raw)
    f = get(client, clock, "2026-11-24T06:12:03Z")["forecast"]
    assert (f["kp"], f["storm"], f["g_scale"]) == (kp, storm, g)


@pytest.mark.parametrize("kp, g, storm", [
    ("4.99", 0, False), ("5.00", 1, True), ("5.99", 1, True), ("6.00", 2, True),
    ("7.00", 3, True), ("8.00", 4, True), ("8.99", 4, True), ("9.00", 5, True), ("0.00", 0, False),
])
def test_g_scale_and_storm_from_display_kp(kp, g, storm):
    d = Decimal(kp)
    assert fc.g_scale(d) == g
    assert (d >= fc.STORM_KP) is storm


@pytest.mark.parametrize("now, block", [
    ("2026-11-24T06:00:00Z", "2026-11-24T06:00:00Z"), ("2026-11-24T08:59:59Z", "2026-11-24T06:00:00Z"),
    ("2026-11-24T00:00:00Z", "2026-11-24T00:00:00Z"), ("2026-11-24T23:59:59Z", "2026-11-24T21:00:00Z"),
])
def test_block_start(now, block):
    from api.tests.conftest import at

    assert fc.iso(fc.block_start(at(now))) == block
