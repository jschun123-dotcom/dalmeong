"""api /solar-wind 계약 (contracts-1A 17절, #150). 항상 200, 최근 1시간 운영 위성의 마지막 값.

기대값은 계약의 규칙(1시간 창·active만·속도와 밀도 둘 다 있는 plasma·Bz는 mag에서·반올림 자리)에서 정했다.
"""

from __future__ import annotations

from db import dialect

from api.main import create_app
from api.tests.conftest import at
from fastapi.testclient import TestClient


def plasma(db, observed_at, speed, density, active=True, satellite="DSCOVR"):
    db.run("INSERT INTO observations (kind, satellite, observed_at, active, speed_kms, density_cc, fetched_at)"
           " VALUES ('plasma', ?, ?, ?, ?, ?, ?)",
           (satellite, dialect.to_text(at(observed_at)), active, speed, density, dialect.to_text(at(observed_at))))


def mag(db, observed_at, bz, active=True, satellite="DSCOVR"):
    db.run("INSERT INTO observations (kind, satellite, observed_at, active, bz_gsm_nt, bt_nt, fetched_at)"
           " VALUES ('mag', ?, ?, ?, ?, 5.0, ?)",
           (satellite, dialect.to_text(at(observed_at)), active, bz, dialect.to_text(at(observed_at))))


def get(client, clock, now):
    clock.set(now)
    r = client.get("/solar-wind")
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"now", "solar_wind"}
    assert body["now"] == now
    return body


def test_example_from_contract(client, db, clock):
    plasma(db, "2026-11-24T06:10:00Z", 452.34, 4.876)
    mag(db, "2026-11-24T06:11:00Z", -3.26)
    body = get(client, clock, "2026-11-24T06:12:03Z")
    assert body["solar_wind"] == {"observed_at": "2026-11-24T06:10:00Z", "satellite": "DSCOVR",
                                  "speed_kms": 452.3, "density_cc": 4.88, "bz_gsm_nt": -3.3}


def test_latest_plasma_wins(client, db, clock):
    plasma(db, "2026-11-24T06:00:00Z", 400, 5)
    plasma(db, "2026-11-24T06:11:00Z", 610, 3)
    assert get(client, clock, "2026-11-24T06:12:03Z")["solar_wind"]["speed_kms"] == 610


def test_one_hour_window_boundary(client, db, clock):
    """창은 (now − 1시간, now]: 정확히 1시간 전은 빠지고 1초 뒤는 들어감."""
    plasma(db, "2026-11-24T05:12:03Z", 400, 5)
    assert get(client, clock, "2026-11-24T06:12:03Z")["solar_wind"] is None
    plasma(db, "2026-11-24T05:12:04Z", 420, 5)
    assert get(client, clock, "2026-11-24T06:12:03Z")["solar_wind"]["speed_kms"] == 420


def test_future_rows_are_not_used(client, db, clock):
    plasma(db, "2026-11-24T06:20:00Z", 900, 5)
    assert get(client, clock, "2026-11-24T06:12:03Z")["solar_wind"] is None


def test_inactive_satellite_is_ignored(client, db, clock):
    plasma(db, "2026-11-24T06:11:00Z", 900, 5, active=False, satellite="ACE")
    plasma(db, "2026-11-24T06:05:00Z", 410, 5)
    assert get(client, clock, "2026-11-24T06:12:03Z")["solar_wind"]["speed_kms"] == 410


def test_plasma_needs_both_speed_and_density(client, db, clock):
    plasma(db, "2026-11-24T06:11:00Z", 500, None)
    plasma(db, "2026-11-24T06:10:00Z", None, 6)
    plasma(db, "2026-11-24T06:01:00Z", 430, 4)
    assert get(client, clock, "2026-11-24T06:12:03Z")["solar_wind"]["speed_kms"] == 430


def test_bz_missing_is_null_but_plasma_still_returned(client, db, clock):
    plasma(db, "2026-11-24T06:10:00Z", 450, 5)
    mag(db, "2026-11-24T05:00:00Z", -9)  # 창 밖
    assert get(client, clock, "2026-11-24T06:12:03Z")["solar_wind"]["bz_gsm_nt"] is None


def test_no_database_is_still_200_with_null(clock):
    client = TestClient(create_app(None, load_model=False, database_url=lambda: None, clock=clock))
    assert get(client, clock, "2026-11-24T06:12:03Z")["solar_wind"] is None


def test_works_without_model(client_no_model, db, clock):
    plasma(db, "2026-11-24T06:10:00Z", 450, 5)
    assert get(client_no_model, clock, "2026-11-24T06:12:03Z")["solar_wind"]["speed_kms"] == 450
