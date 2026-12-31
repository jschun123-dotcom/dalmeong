"""수집기의 DB 쓰기를 두 DB에서 (이슈 #19, contracts-1A 8절).

Postgres 시험 job(db-postgres.yml)은 db/tests만 돌린다. 수집기 쓰기 중 DB마다 다를 수 있는 것
(ON CONFLICT DO NOTHING의 rowcount, BOOLEAN, 시각 비교)을 여기서 운영과 같은 Postgres로도 본다.
회차 규칙 전체는 collector/obs/tests/test_run.py.
"""

from collector.obs.sources import KpValue, Observation
from collector.obs.store import record_run, save_labels, save_observations
from db import dialect
from db.labels import label_history
from db.tests.conftest import utc

T0 = utc(2026, 11, 19, 8, 30)
LAST_SUCCESS = "SELECT MAX(finished_at) FROM collector_runs WHERE ok = TRUE"  # api /health가 읽는 값


def test_last_success_is_latest_ok_run_only(conn, backend):
    assert backend.run(conn, LAST_SUCCESS)[0][0] is None
    record_run(conn, T0, True, "plasma=+1")
    record_run(conn, utc(2026, 11, 19, 8, 35), False, "plasma=실패")
    record_run(conn, utc(2026, 11, 19, 8, 32), True, "")
    assert dialect.from_db(backend.run(conn, LAST_SUCCESS)[0][0]) == utc(2026, 11, 19, 8, 32)


def test_collector_runs_requires_time_and_ok(conn, backend):
    with backend.refused(conn):
        backend.run(conn, "INSERT INTO collector_runs (finished_at, ok) VALUES (?, NULL)", ("2026-11-19T08:30:00Z",))
    with backend.refused(conn):
        backend.run(conn, "INSERT INTO collector_runs (ok) VALUES (TRUE)")
    record_run(conn, T0, True, None)  # detail은 비워도 됨


def test_observation_already_saved_is_not_counted_twice(conn, backend):
    rows = [Observation("plasma", "SOLAR1", utc(2026, 11, 19, 6, 33), speed_kms=445.7, density_cc=3.75),
            Observation("mag", "SOLAR1", utc(2026, 11, 19, 6, 33), bz_gsm_nt=1.86, bt_nt=5.18)]
    assert save_observations(conn, rows, T0) == 2
    assert save_observations(conn, rows, utc(2026, 11, 19, 8, 35)) == 0
    first = backend.run(conn, "SELECT fetched_at, active FROM observations WHERE kind = 'plasma'")
    assert [(dialect.from_db(t), bool(a)) for t, a in first] == [(T0, True)]  # 처음 받은 행 유지


def test_label_revision_only_when_value_changes(conn):
    b = utc(2026, 11, 19, 3)
    v = KpValue(b, "provisional_gfz", "gfz_nowcast", 2.667)
    assert save_labels(conn, [v], "last-modified:A", T0) == 1
    assert save_labels(conn, [v], "last-modified:B", T0) == 0          # 새 판, 같은 값
    assert save_labels(conn, [KpValue(b, "provisional_gfz", "gfz_nowcast", 3.0)], "last-modified:C", T0) == 1
    assert save_labels(conn, [KpValue(b, "definitive", "gfz_definitive", 3.0)], "last-modified:D", T0) == 1
    assert [(h.status, h.kp, h.source_ref) for h in label_history(conn, b)] == [
        ("provisional_gfz", 2.667, "last-modified:A"),
        ("provisional_gfz", 3.0, "last-modified:C"),
        ("definitive", 3.0, "last-modified:D"),
    ]
