"""api /observatory 계약 (contracts-1A 15절, #85). 기대값은 15절 규칙·테스트 경계값 표(api 쪽 줄)에서 계산한다.

- series: now 블록 시작 = to, from = to − 7일, 블록 정확히 56개·3시간 간격·오래된 것부터, 값이 없으면 null
- forecast_kp: 블록의 issued 예보 중 issued_at 큰 것 → id 큰 것, 0~9 자르기 → 소수 2자리 ROUND_HALF_UP. input_missing만이면 null
- actual_kp·actual_status: best_labels(definitive > provisional_gfz > provisional_swpc), 없으면 둘 다 null
- DB를 못 읽으면 503 {"detail":{"code":"db_unavailable"}}
- retrains·events: DB model_runs·model_events(Q115), 최근 것부터 14·20개, 실패한 시도도. model.since = 지금 버전이 된 ok 기록의 at
"""

from __future__ import annotations

from datetime import timedelta

from fastapi.testclient import TestClient

from api.main import create_app
from db import dialect
from db.migrate import connect_sqlite
from deploy import model_history as mh  # 서버 스크립트가 쓰는 것과 같은 행 만들기(쓰는 쪽 → 읽는 쪽 한 줄로)

from .conftest import VERSION, at

KEYS = {"now", "model", "series", "retrains", "events"}
BLOCK_KEYS = {"target_start", "forecast_kp", "actual_kp", "actual_status"}
NOW = "2026-11-24T06:12:03Z"


def label(db, block_start: str, kp: float, status: str = "definitive", received_at: str = "2026-11-24T01:00:00Z",
          source_ref: str = "r1"):
    db.run("INSERT INTO labels (block_start, status, source, source_ref, kp, received_at) VALUES (?, ?, ?, ?, ?, ?)",
           (dialect.to_text(at(block_start)), status, f"src_{status}", source_ref, kp, dialect.to_text(at(received_at))))


def get(client, clock, now=NOW):
    clock.set(now)
    r = client.get("/observatory")
    assert r.status_code == 200
    body = r.json()
    assert set(body) == KEYS
    return body


def block(body, target_start):
    hits = [b for b in body["series"]["blocks"] if b["target_start"] == target_start]
    assert len(hits) == 1
    return hits[0]


# --- 모양·범위 ------------------------------------------------------------------------

def test_shape_and_range_from_contract_example(client, clock):
    body = get(client, clock)
    assert body["now"] == NOW
    assert body["model"] == {"version": VERSION, "since": None}
    s = body["series"]
    # now 06:12:03 → 블록 06:00 = to(넣지 않음), from = 7일 전 06:00
    assert s["from"] == "2026-11-17T06:00:00Z"
    assert s["to"] == "2026-11-24T06:00:00Z"
    blocks = s["blocks"]
    assert len(blocks) == 56
    starts = [at(b["target_start"]) for b in blocks]
    assert starts[0] == at(s["from"])
    assert starts[-1] == at(s["to"]) - timedelta(hours=3)
    assert all(b - a == timedelta(hours=3) for a, b in zip(starts, starts[1:], strict=False))
    for b in blocks:
        assert set(b) == BLOCK_KEYS
        assert b["forecast_kp"] is None and b["actual_kp"] is None and b["actual_status"] is None
    assert body["retrains"] == [] and body["events"] == []


def test_now_exactly_on_block_boundary(client, clock):
    """now = 09:00:00 정각 → to = 09:00(그 블록은 넣지 않음), 마지막 블록 06:00."""
    s = get(client, clock, "2026-11-24T09:00:00Z")["series"]
    assert s["to"] == "2026-11-24T09:00:00Z"
    assert s["blocks"][-1]["target_start"] == "2026-11-24T06:00:00Z"
    assert len(s["blocks"]) == 56


def test_model_none_without_model(client_no_model, clock):
    body = get(client_no_model, clock)
    assert body["model"] == {"version": "none", "since": None}
    assert len(body["series"]["blocks"]) == 56


# --- 예보 값 ---------------------------------------------------------------------------

def test_two_forecasts_in_block_picks_later_issued(client, db, clock):
    """15절 경계값: 블록에 예보 2개(issued_at 06:10, 06:40) → 06:40 것."""
    db.issued("2026-11-24T03:00:00Z", "2026-11-24T03:10:00Z", 2.0)
    db.issued("2026-11-24T03:00:00Z", "2026-11-24T03:40:00Z", 4.0)
    db.issued("2026-11-24T03:00:00Z", "2026-11-24T03:25:00Z", 6.0)
    assert block(get(client, clock), "2026-11-24T03:00:00Z")["forecast_kp"] == 4.0


def test_same_issued_at_picks_larger_id(client, db, clock):
    db.issued("2026-11-24T03:00:00Z", "2026-11-24T03:10:00Z", 2.0)
    db.issued("2026-11-24T03:00:00Z", "2026-11-24T03:10:00Z", 3.0)  # id가 더 큼
    assert block(get(client, clock), "2026-11-24T03:00:00Z")["forecast_kp"] == 3.0


def test_display_rule_clip_and_round_half_up(client, db, clock):
    """15절 경계값: 모델 출력 9.4 → 9.00. 3절 표시 규칙: 2.345 → 2.35(ROUND_HALF_UP), −0.3 → 0.00."""
    db.issued("2026-11-23T00:00:00Z", "2026-11-23T00:10:00Z", 9.4)
    db.issued("2026-11-23T03:00:00Z", "2026-11-23T03:10:00Z", 2.345)
    db.issued("2026-11-23T06:00:00Z", "2026-11-23T06:10:00Z", -0.3)
    body = get(client, clock)
    assert block(body, "2026-11-23T00:00:00Z")["forecast_kp"] == 9.0
    assert block(body, "2026-11-23T03:00:00Z")["forecast_kp"] == 2.35
    assert block(body, "2026-11-23T06:00:00Z")["forecast_kp"] == 0.0


def test_input_missing_only_is_null(client, db, clock):
    """15절 경계값: input_missing만 → null."""
    db.input_missing("2026-11-24T00:00:00Z", "2026-11-24T00:10:00Z")
    assert block(get(client, clock), "2026-11-24T00:00:00Z")["forecast_kp"] is None


def test_blocks_outside_range_are_left_out(client, db, clock):
    """now 블록(06:00)과 7일보다 오래된 블록(11/17 03:00)의 예보는 넣지 않는다 — 56개 그대로."""
    db.issued("2026-11-24T06:00:00Z", "2026-11-24T06:10:00Z", 5.0)
    db.issued("2026-11-17T03:00:00Z", "2026-11-17T03:10:00Z", 5.0)
    db.issued("2026-11-17T06:00:00Z", "2026-11-17T06:10:00Z", 1.5)  # 맨 처음 블록(넣음)
    blocks = get(client, clock)["series"]["blocks"]
    assert len(blocks) == 56
    assert [b["forecast_kp"] for b in blocks if b["forecast_kp"] is not None] == [1.5]
    assert blocks[0]["forecast_kp"] == 1.5


# --- 실제 값 ---------------------------------------------------------------------------

def test_actual_uses_best_label(client, db, clock):
    """definitive > provisional_gfz > provisional_swpc. 값과 상태가 함께."""
    label(db, "2026-11-23T09:00:00Z", 3.333, "provisional_swpc")
    label(db, "2026-11-23T09:00:00Z", 2.667, "definitive")
    label(db, "2026-11-23T09:00:00Z", 4.0, "provisional_gfz")
    b = block(get(client, clock), "2026-11-23T09:00:00Z")
    assert (b["actual_kp"], b["actual_status"]) == (2.67, "definitive")


def test_actual_provisional_only(client, db, clock):
    label(db, "2026-11-24T03:00:00Z", 5.333, "provisional_swpc")
    b = block(get(client, clock), "2026-11-24T03:00:00Z")
    assert (b["actual_kp"], b["actual_status"]) == (5.33, "provisional_swpc")


def test_forecast_and_actual_in_same_block(client, db, clock):
    db.issued("2026-11-22T12:00:00Z", "2026-11-22T12:10:00Z", 3.6712)
    label(db, "2026-11-22T12:00:00Z", 4.0)
    b = block(get(client, clock), "2026-11-22T12:00:00Z")
    assert b == {"target_start": "2026-11-22T12:00:00Z", "forecast_kp": 3.67, "actual_kp": 4.0, "actual_status": "definitive"}


def test_actual_kp_and_status_are_both_null_or_both_set(client, db, clock):
    """15절: actual_kp가 null인데 상태가 있거나 그 반대는 안 됨."""
    label(db, "2026-11-21T00:00:00Z", 1.0)
    for b in get(client, clock)["series"]["blocks"]:
        assert (b["actual_kp"] is None) == (b["actual_status"] is None)


# --- 재학습·승격·롤백 기록 (Q115: DB model_runs·model_events, 서버 스크립트가 deploy/model_history.py로 씀) ---

def put(db, sql: str):
    conn = connect_sqlite(db.url)
    conn.executescript(sql)
    conn.close()


def ts(text: str) -> str:
    return dialect.to_text(at(text))


GATE = {"pass": False, "checks": [{"id": "G1", "pass": True, "reason": "a"}, {"id": "G2", "pass": False, "reason": "b"}]}


def add_run(db, at_text: str, run_id: str, outcome: str = "gate_failed", gate=GATE, version="2026-11-24-01", nb=8,
            url="https://github.com/o/r/actions/runs/1"):
    result = {"outcome": outcome, "version": version, "new_blocks": nb}
    if gate is not None:
        result["gate"] = {"status": "passed" if gate["pass"] else "failed", "detail": gate}
    put(db, mh.run_sql(mh.run_row(result, run_id=run_id, mode="retrain", at=ts(at_text), url=url)))


def add_event(db, at_text: str, to: str, ok: bool = True, kind: str = "promote", frm: str = "none", reason: str = "확인"):
    put(db, mh.event_sql(mh.event_row(kind=kind, frm=frm, to=to, ok=ok, reason=reason, at=ts(at_text), url=None)))


def test_retrain_item_shape_from_contract_example(client, db, clock):
    add_run(db, "2026-11-24T02:41:00Z", "1")
    [r] = get(client, clock)["retrains"]
    assert r == {"at": "2026-11-24T02:41:00Z", "outcome": "gate_failed", "candidate_version": "2026-11-24-01",
                 "new_blocks": 8, "gate": GATE, "run_url": "https://github.com/o/r/actions/runs/1"}


def test_not_gated_outcomes_have_null_gate(client, db, clock):
    add_run(db, "2026-11-23T02:41:00Z", "1", outcome="no_new_samples", gate=None, nb=2)
    add_run(db, "2026-11-24T02:41:00Z", "2", outcome="error", gate=None, nb=None)
    rs = get(client, clock)["retrains"]
    assert [(r["outcome"], r["gate"], r["candidate_version"]) for r in rs] == [("error", None, None), ("no_new_samples", None, None)]


def test_broken_gate_json_in_db_is_shown_as_no_gate(client, db, clock):
    db.run("INSERT INTO model_runs (run_id, at, mode, outcome, candidate_version, gate) VALUES (?, ?, 'retrain', 'gate_failed', 'v9', ?)",
           ("9", ts("2026-11-24T02:41:00Z"), "{깨짐"))
    [r] = get(client, clock)["retrains"]
    assert (r["outcome"], r["gate"]) == ("no_gate", None)


def test_retrains_newest_first_and_at_most_14(client, db, clock):
    for d in range(15):  # 11/09 ~ 11/23
        add_run(db, f"2026-11-{9 + d:02d}T18:45:00Z", str(100 + d), outcome="no_new_samples", gate=None)
    rs = get(client, clock)["retrains"]
    assert len(rs) == 14
    assert rs[0]["at"] == "2026-11-23T18:45:00Z" and rs[-1]["at"] == "2026-11-10T18:45:00Z"
    assert [r["at"] for r in rs] == sorted((r["at"] for r in rs), reverse=True)


def test_events_newest_first_at_most_20_failed_attempts_kept(client, db, clock):
    for i in range(21):
        add_event(db, f"2026-11-{3 + i:02d}T03:00:00Z", f"v{i}", ok=i % 2 == 0, frm=f"v{i - 1}" if i else "none")
    es = get(client, clock)["events"]
    assert len(es) == 20
    assert es[0] == {"at": "2026-11-23T03:00:00Z", "kind": "promote", "from_version": "v19", "to_version": "v20",
                     "ok": True, "reason": "확인", "run_url": None}
    assert es[1]["ok"] is False  # 실패한 시도도 남김(Q70)
    assert es[-1]["to_version"] == "v1"


def test_model_since_is_last_ok_event_to_current_version(client, db, clock):
    add_event(db, "2026-11-22T02:52:10Z", VERSION)                       # 승격 성공
    add_event(db, "2026-11-23T02:52:10Z", "v-bad", ok=False, frm=VERSION)  # 실패한 시도는 since가 아님
    add_event(db, "2026-11-21T02:52:10Z", VERSION, kind="reconcile")
    assert get(client, clock)["model"] == {"version": VERSION, "since": "2026-11-22T02:52:10Z"}


def test_model_since_null_without_record_or_without_model(client, client_no_model, db, clock):
    add_event(db, "2026-11-22T02:52:10Z", "other-version")
    assert get(client, clock)["model"]["since"] is None
    add_event(db, "2026-11-22T03:00:00Z", "none", kind="rollback")
    assert get(client_no_model, clock)["model"] == {"version": "none", "since": None}


# --- 기록 표 읽기 오류 (Codex 291125e P2): 표가 아직 없을 때만 빈 목록, 그 밖은 503 ---

def test_record_tables_not_yet_created_are_empty_lists(client, db, clock):
    """마이그레이션 0003 전(표 없음): 기록 없음으로 200, 나머지(series)는 그대로"""
    db.run("DROP TABLE model_runs")
    db.run("DROP TABLE model_events")
    body = get(client, clock)
    assert body["retrains"] == [] and body["events"] == [] and body["model"]["since"] is None
    assert len(body["series"]["blocks"]) == 56


def test_other_record_table_errors_are_503(client, db, clock):
    """표는 있는데 읽기가 실패(여기서는 열이 없는 쿼리 오류) → '기록 없음'으로 감추지 않고 503"""
    db.run("DROP TABLE model_runs")
    db.run("CREATE TABLE model_runs (id INTEGER)")
    clock.set(NOW)
    r = client.get("/observatory")
    assert r.status_code == 503
    assert r.json() == {"detail": {"code": "db_unavailable"}}


class _PgError(Exception):
    def __init__(self, sqlstate):
        super().__init__(sqlstate)
        self.sqlstate = sqlstate


def test_missing_table_only_for_undefined_table():
    from api import store
    import sqlite3

    assert store.missing_table(_PgError("42P01"))                      # PostgreSQL 표 없음
    assert store.missing_table(sqlite3.OperationalError("no such table: model_runs"))
    assert not store.missing_table(_PgError("42501"))                  # 권한 없음
    assert not store.missing_table(_PgError("57014"))                  # 시간 초과(쿼리 취소)
    assert not store.missing_table(_PgError("42703"))                  # 열 없음(쿼리 오류)
    assert not store.missing_table(sqlite3.OperationalError("database is locked"))
    assert not store.missing_table(RuntimeError("no such table"))      # 드라이버 오류가 아님


# --- DB 오류 ---------------------------------------------------------------------------

def test_db_unavailable_is_503(model, clock):
    client = TestClient(create_app(model, database_url=lambda: None, clock=clock))
    r = client.get("/observatory")
    assert r.status_code == 503
    assert r.json() == {"detail": {"code": "db_unavailable"}}
