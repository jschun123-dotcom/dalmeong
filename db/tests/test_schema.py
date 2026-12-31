"""표 제약: 관측 키, 예보 발행·입력 부족 기록, 발행 예보만 채점 (이슈 #15, ARCH 4-1, contracts-1A 2·3절)."""

import pytest

B = "2026-11-24T06:00:00.000000Z"  # 대상 블록
ISSUED = "2026-11-24T06:10:12.000000Z"


def _obs(backend, conn, kind="plasma", sat="DSCOVR", at="2026-11-24T05:59:00.000000Z", **vals):
    cols = {"speed_kms": None, "density_cc": None, "bz_gsm_nt": None, "bt_nt": None} | vals
    backend.run(
        conn,
        "INSERT INTO observations VALUES (?, ?, ?, TRUE, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING",
        (kind, sat, at, cols["speed_kms"], cols["density_cc"], cols["bz_gsm_nt"], cols["bt_nt"],
         "2026-11-24T06:00:30.000000Z"),
    )


PRED_COLS = ("target_start, issued_at, status, model_version, kp, speed_kms, density_cc,"
             " bz_gsm_nt, bt_nt, kp_prev, kp_prev_source, reason")


def _issued(backend, conn, target=B, issued_at=ISSUED, kp=3.7, **over) -> int:
    row = {
        "status": "issued", "model_version": "2026-11-23-01", "kp": kp,
        "speed_kms": 452.1, "density_cc": 5.3, "bz_gsm_nt": -3.2, "bt_nt": 6.1,
        "kp_prev": 2.33, "kp_prev_source": "noaa_swpc", "reason": None,
    } | over
    rows = backend.run(
        conn,
        f"INSERT INTO predictions ({PRED_COLS}) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING id",
        (target, issued_at, row["status"], row["model_version"], row["kp"], row["speed_kms"],
         row["density_cc"], row["bz_gsm_nt"], row["bt_nt"], row["kp_prev"], row["kp_prev_source"],
         row["reason"]),
    )
    return rows[0][0]


def _missing(backend, conn, issued_at, target=B) -> int:
    return backend.run(
        conn,
        "INSERT INTO predictions (target_start, issued_at, status, reason)"
        " VALUES (?, ?, 'input_missing', 'kp_prev 없음') RETURNING id",
        (target, issued_at),
    )[0][0]


# --- 관측 ---------------------------------------------------------------

def test_same_minute_fetched_twice_keeps_first(conn, backend):
    _obs(backend, conn, speed_kms=450.0, density_cc=5.0)
    _obs(backend, conn, speed_kms=999.0, density_cc=9.0)  # 다음 수집에서 같은 분
    assert backend.run(conn, "SELECT speed_kms FROM observations") == [(450.0,)]


def test_same_minute_other_satellite_or_kind_is_separate_row(conn, backend):
    _obs(backend, conn, speed_kms=450.0)
    _obs(backend, conn, sat="ACE", speed_kms=460.0)
    _obs(backend, conn, kind="mag", bz_gsm_nt=-3.0, bt_nt=6.0)
    assert backend.run(conn, "SELECT COUNT(*) FROM observations") == [(3,)]


@pytest.mark.parametrize(
    "kind, vals",
    [("plasma", {"bz_gsm_nt": -3.0}), ("mag", {"speed_kms": 450.0}), ("swe", {})],
)
def test_observation_kind_and_columns_must_match(conn, backend, kind, vals):
    with backend.refused(conn):
        _obs(backend, conn, kind=kind, **vals)


# --- 예보 ---------------------------------------------------------------

def test_several_issued_in_same_block_are_kept_with_increasing_id(conn, backend):
    """contracts-1A 3절: 같은 블록 예보 2개(06:10, 06:40)도, issued_at까지 같은 2개도 저장된다(고르는 건 /forecast)."""
    a = _issued(backend, conn)
    b = _issued(backend, conn, issued_at="2026-11-24T06:40:00.000000Z")
    c = _issued(backend, conn, issued_at="2026-11-24T06:40:00.000000Z")
    assert a < b < c


def test_input_missing_attempts_then_issue_in_same_block(conn, backend):
    """입력 부족 시도는 여러 번 남고, 그 뒤 발행이 들어갈 수 있다(/forecast input_missing 근거)."""
    _missing(backend, conn, "2026-11-24T06:10:00.000000Z")
    _missing(backend, conn, "2026-11-24T06:20:00.000000Z")
    _issued(backend, conn, issued_at="2026-11-24T06:30:00.000000Z")
    rows = backend.run(conn, "SELECT status FROM predictions ORDER BY issued_at")
    assert rows == [("input_missing",), ("input_missing",), ("issued",)]


def test_issued_allows_null_solar_wind_but_not_null_kp_prev(conn, backend):
    _issued(backend, conn, speed_kms=None, density_cc=None, bz_gsm_nt=None, bt_nt=None)
    with backend.refused(conn):
        _issued(backend, conn, kp_prev=None)


@pytest.mark.parametrize(
    "over",
    [{"kp": None}, {"model_version": None}, {"kp_prev_source": None}, {"status": "ok"}],
)
def test_issued_requires_output_and_input_source(conn, backend, over):
    with backend.refused(conn):
        _issued(backend, conn, **over)


def test_input_missing_must_not_have_kp_and_needs_reason(conn, backend):
    with backend.refused(conn):
        backend.run(conn, "INSERT INTO predictions (target_start, issued_at, status, kp, reason)"
                          " VALUES (?, ?, 'input_missing', 3.0, 'x')", (B, ISSUED))
    with backend.refused(conn):
        backend.run(conn, "INSERT INTO predictions (target_start, issued_at, status)"
                          " VALUES (?, ?, 'input_missing')", (B, ISSUED))


def test_issued_before_target_start_is_refused(conn, backend):
    with backend.refused(conn):
        _issued(backend, conn, issued_at="2026-11-24T05:59:59.999999Z")


def test_model_raw_output_is_not_clipped(conn, backend):
    """/predict 원래 값(-0.3, 9.4)을 그대로 남긴다. 자르기는 /forecast에서만."""
    _issued(backend, conn, kp=-0.3)
    _issued(backend, conn, target="2026-11-24T09:00:00.000000Z", issued_at="2026-11-24T09:10:00.000000Z", kp=9.4)
    assert backend.run(conn, "SELECT kp FROM predictions ORDER BY target_start") == [(-0.3,), (9.4,)]


# --- 채점 ---------------------------------------------------------------

def _label(backend, conn, status, received, kp, block=B) -> int:
    return backend.run(
        conn,
        "INSERT INTO labels (block_start, status, source, source_ref, kp, received_at)"
        " VALUES (?, ?, 'src', ?, ?, ?) RETURNING id",
        (block, status, "ref-" + received, kp, received),
    )[0][0]


SCORE_SQL = ("INSERT INTO scores (prediction_id, prediction_status, label_id, target_start,"
             " predicted_kp, label_kp, abs_error, scored_at) VALUES (?, ?, ?, ?, 3.7, ?, ?, ?)")


def _score(backend, conn, pred_id, label_id, label_kp, abs_error=None, status="issued", target=B):
    err = abs(3.7 - label_kp) if abs_error is None else abs_error
    backend.run(conn, SCORE_SQL,
                (pred_id, status, label_id, target, label_kp, err, "2026-12-20T00:00:00.000000Z"))


def test_rescore_with_better_label_keeps_both_rows(conn, backend):
    p = _issued(backend, conn)
    swpc = _label(backend, conn, "provisional_swpc", "2026-11-24T09:30:00.000000Z", 4.0)
    final = _label(backend, conn, "definitive", "2026-12-15T00:00:00.000000Z", 4.333)
    _score(backend, conn, p, swpc, 4.0)
    _score(backend, conn, p, final, 4.333)
    rows = backend.run(conn, "SELECT label_id, label_kp FROM scores ORDER BY id")
    assert rows == [(swpc, 4.0), (final, 4.333)]


def test_input_missing_attempt_cannot_be_scored(conn, backend):
    """Codex 검토 5: 입력 부족 시도는 예보가 아니므로 채점에 연결할 수 없다(DB가 막음)."""
    m = _missing(backend, conn, ISSUED)
    lab = _label(backend, conn, "definitive", "2026-12-15T00:00:00.000000Z", 4.0)
    with backend.refused(conn):  # 상태를 'issued'라고 적어도 실제 행과 안 맞음
        _score(backend, conn, m, lab, 4.0)
    with backend.refused(conn):  # 'input_missing'이라고 적으면 CHECK에 막힘
        _score(backend, conn, m, lab, 4.0, status="input_missing")


def test_score_must_pair_same_block(conn, backend):
    p = _issued(backend, conn)
    other = _label(backend, conn, "definitive", "2026-12-15T00:00:00.000000Z", 4.0,
                   block="2026-11-24T09:00:00.000000Z")
    with backend.refused(conn):  # 다른 블록의 정답
        _score(backend, conn, p, other, 4.0)
    with backend.refused(conn):  # target_start를 정답 쪽에 맞춰 적어도 예보와 안 맞음
        _score(backend, conn, p, other, 4.0, target="2026-11-24T09:00:00.000000Z")


def test_score_must_point_to_existing_rows(conn, backend):
    lab = _label(backend, conn, "definitive", "2026-12-15T00:00:00.000000Z", 4.0)
    with backend.refused(conn):  # 예보 없음
        _score(backend, conn, 999, lab, 4.0)
    p = _issued(backend, conn)
    with backend.refused(conn):  # 정답 개정판 없음
        _score(backend, conn, p, 999, 4.0)


def test_same_score_twice_and_negative_error_are_refused(conn, backend):
    p = _issued(backend, conn)
    lab = _label(backend, conn, "definitive", "2026-12-15T00:00:00.000000Z", 4.0)
    _score(backend, conn, p, lab, 4.0)
    with backend.refused(conn):
        _score(backend, conn, p, lab, 4.0)
    lab2 = _label(backend, conn, "provisional_gfz", "2026-11-25T12:00:00.000000Z", 4.0)
    with backend.refused(conn):  # 짝은 맞지만 오차가 음수
        _score(backend, conn, p, lab2, 4.0, abs_error=-0.1)
