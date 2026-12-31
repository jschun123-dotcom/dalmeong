"""예보 발행·채점 계약 (이슈 #20 완료 조건, ARCHITECTURE 4-1, contracts-1A 2·3절).

- 블록 경계 t의 10분 뒤, 직전 블록 1분 값 평균 + 한 블록 전 SWPC Kp로 /predict → issued 행(입력값 그대로)
- 한 블록 전 Kp 없음 → /predict 부르지 않고 input_missing 행(이유) → api /forecast가 input_missing으로 봄
- 모델 없음(503 model_not_loaded) → 행 없음
- 채점: 발행 예보 × 가장 좋은 정답, 더 나은 정답이 오면 새 짝
DB는 db/tests의 backend(SQLite, 있으면 Postgres). api는 가짜 predict.
"""

from datetime import UTC, datetime, timedelta

import pytest

from api import store as api_store
from collector.forecast.inputs import f32
from collector.forecast.issue import ModelNotLoaded, issue_once, make_http_predict
from collector.forecast.score import score_pending
from collector.obs.sources import Observation
from collector.obs.store import save_observations
from db.labels import add_label
from db.tests.conftest import backend, conn  # noqa: F401

T = datetime(2026, 11, 24, 6, 0, tzinfo=UTC)  # 발표 날 06:00 UTC 경계
PREV = T - timedelta(hours=3)                 # 직전 블록 [03:00, 06:00)
KP_BLOCK = T - timedelta(hours=6)             # 한 블록 전 Kp 블록 [00:00, 03:00)
NOW = T + timedelta(minutes=10)


class FakePredict:
    def __init__(self, kp=3.6721, version="2026-11-23-01", error=None):
        self.kp, self.version, self.error, self.rows = kp, version, error, []

    def __call__(self, row):
        self.rows.append(row)
        if self.error:
            raise self.error
        return self.version, self.kp


def minute(i):
    return PREV + timedelta(minutes=i)


def put_plasma(conn, values: dict[int, tuple], satellite="SOLAR1"):
    """분 번호(0~179) → (속도, 밀도)."""
    save_observations(conn, [Observation("plasma", satellite, minute(i), speed_kms=v[0], density_cc=v[1])
                             for i, v in values.items()], NOW)


def put_mag(conn, values: dict[int, tuple], satellite="SOLAR1"):
    save_observations(conn, [Observation("mag", satellite, minute(i), bz_gsm_nt=v[0], bt_nt=v[1])
                             for i, v in values.items()], NOW)


def put_swpc_kp(conn, kp, block=KP_BLOCK, ref="r1"):
    add_label(conn, block, "provisional_swpc", "noaa_swpc", ref, kp, block + timedelta(hours=3, minutes=30))


def full_block(conn):
    # 속도: 앞 90분 400, 뒤 90분 500 → 450. 밀도 5 → 5. Bz: 120분 −4, 60분 +2 → −2. Bt: 6.1 고정 → 6.1
    put_plasma(conn, {i: (400.0 if i < 90 else 500.0, 5.0) for i in range(180)})
    put_mag(conn, {i: (-4.0 if i < 120 else 2.0, 6.1) for i in range(180)})


def predictions(backend, conn):
    return backend.run(conn, "SELECT target_start, status, model_version, kp, speed_kms, density_cc,"
                             " bz_gsm_nt, bt_nt, kp_prev, kp_prev_source, reason FROM predictions ORDER BY id")


def test_issue_sends_hand_computed_inputs_and_stores_them(backend, conn):
    full_block(conn)
    put_swpc_kp(conn, 2.33)
    p = FakePredict()
    r = issue_once(conn, NOW, p)
    assert r.status == "issued"
    expected = {"speed_kms": 450.0, "density_cc": 5.0, "bz_gsm_nt": -2.0, "bt_nt": f32(6.1), "kp_prev": f32(2.33)}
    assert p.rows == [expected]
    [row] = predictions(backend, conn)
    assert row[1:] == ("issued", "2026-11-23-01", 3.6721, 450.0, 5.0, -2.0, f32(6.1), f32(2.33), "noaa_swpc", None)
    # api /forecast가 이 행을 선택 예보로 읽는다(#18)
    issued = api_store.latest_issued(conn, NOW + timedelta(seconds=1))
    assert (issued.target_start, issued.kp) == (T, 3.6721)


def test_exactly_half_minutes_is_sent_but_less_is_null(backend, conn):
    # 속도: 짝수 분만(90분 = 정확히 절반) → 평균. 밀도: 89분만 → null. Bz·Bt: 아예 없음 → null
    put_plasma(conn, {i: (300.0 + (i % 4), 7.0 if i < 178 else None) for i in range(0, 180, 2)})
    put_swpc_kp(conn, 4.0)
    p = FakePredict()
    assert issue_once(conn, NOW, p).status == "issued"
    # 짝수 분 i의 i % 4 = 0, 2 번갈아 45번씩 → (300 + 302) / 2 = 301
    assert p.rows == [{"speed_kms": 301.0, "density_cc": None, "bz_gsm_nt": None, "bt_nt": None, "kp_prev": 4.0}]


def test_only_active_rows_inside_previous_block(backend, conn):
    full_block(conn)
    put_swpc_kp(conn, 1.0)
    backend.run(conn, "INSERT INTO observations (kind, satellite, observed_at, active, speed_kms, density_cc,"
                      " fetched_at) VALUES ('plasma', 'ACE', ?, ?, 9999, 9999, ?)",
                (minute(5).strftime("%Y-%m-%dT%H:%M:%S.000000Z"), False, NOW.strftime("%Y-%m-%dT%H:%M:%S.000000Z")))
    # 블록 밖(06:00 정각 = 대상 블록, 02:59 = 그 전 블록)은 넣지 않는다
    put_plasma(conn, {180: (9999.0, 9999.0), -1: (9999.0, 9999.0)})
    p = FakePredict()
    issue_once(conn, NOW, p)
    assert (p.rows[0]["speed_kms"], p.rows[0]["density_cc"]) == (450.0, 5.0)


def test_no_kp_prev_means_no_forecast(backend, conn):
    full_block(conn)
    # 다른 블록의 SWPC Kp, 같은 블록의 GFZ 값은 서빙 입력이 아니다(ARCH 4-1)
    put_swpc_kp(conn, 3.0, block=PREV)
    add_label(conn, KP_BLOCK, "provisional_gfz", "gfz_nowcast", "g1", 3.0, NOW)
    p = FakePredict()
    r = issue_once(conn, NOW, p)
    assert r.status == "input_missing"
    assert p.rows == []  # /predict를 부르지 않음
    [row] = predictions(backend, conn)
    assert row[1] == "input_missing" and row[3] is None and row[8] is None and "kp_prev_missing" in row[10]
    assert api_store.input_missing_in_block(conn, T)  # /forecast → input_missing
    assert api_store.latest_issued(conn, NOW) is None


def test_kp_arrives_later_then_rerun_issues(backend, conn):
    full_block(conn)
    assert issue_once(conn, NOW, FakePredict()).status == "input_missing"
    put_swpc_kp(conn, 2.0)
    assert issue_once(conn, NOW + timedelta(minutes=20), FakePredict()).status == "issued"
    assert [r[1] for r in predictions(backend, conn)] == ["input_missing", "issued"]


def test_latest_swpc_revision_is_used(backend, conn):
    full_block(conn)
    put_swpc_kp(conn, 2.0, ref="r1")
    put_swpc_kp(conn, 2.67, ref="r2")
    p = FakePredict()
    issue_once(conn, NOW, p)
    assert p.rows[0]["kp_prev"] == f32(2.67)


def test_model_not_loaded_writes_nothing(backend, conn):
    full_block(conn)
    put_swpc_kp(conn, 2.0)
    r = issue_once(conn, NOW, FakePredict(error=ModelNotLoaded()))
    assert r.status == "no_model"
    assert predictions(backend, conn) == []


def test_too_early_and_already_issued_do_nothing(backend, conn):
    full_block(conn)
    put_swpc_kp(conn, 2.0)
    p = FakePredict()
    assert issue_once(conn, T + timedelta(minutes=9, seconds=59), p).status == "skipped"
    assert issue_once(conn, NOW, p).status == "issued"
    assert issue_once(conn, NOW + timedelta(minutes=30), p).status == "skipped"
    assert len(p.rows) == 1 and len(predictions(backend, conn)) == 1


def test_scores_pair_prediction_with_best_label(backend, conn):
    full_block(conn)
    put_swpc_kp(conn, 2.0)
    issue_once(conn, NOW, FakePredict(kp=3.5))
    assert score_pending(conn, NOW) == 0  # 대상 블록 정답이 아직 없음
    add_label(conn, T, "provisional_swpc", "noaa_swpc", "s1", 4.0, T + timedelta(hours=3, minutes=30))
    assert score_pending(conn, T + timedelta(hours=4)) == 1
    assert score_pending(conn, T + timedelta(hours=5)) == 0  # 같은 짝은 한 번만
    add_label(conn, T, "provisional_gfz", "gfz_nowcast", "g1", 3.0, T + timedelta(days=1))
    assert score_pending(conn, T + timedelta(days=1)) == 1  # 더 나은 정답 → 새 짝
    rows = backend.run(conn, "SELECT predicted_kp, label_kp, abs_error FROM scores ORDER BY id")
    assert [tuple(r) for r in rows] == [(3.5, 4.0, 0.5), (3.5, 3.0, 0.5)]


def test_input_missing_is_not_scored(backend, conn):
    full_block(conn)
    issue_once(conn, NOW, FakePredict())
    add_label(conn, T, "provisional_swpc", "noaa_swpc", "s1", 4.0, T + timedelta(hours=4))
    assert score_pending(conn, T + timedelta(hours=4)) == 0


# --- api /predict 호출 (contracts-1A 2절) -------------------------------------------------

class FakePost:
    def __init__(self, *answers):
        self.answers, self.calls = list(answers), 0

    def __call__(self, url, body):
        self.calls += 1
        assert url == "http://api:8000/predict"
        return self.answers.pop(0)


ROW = {"speed_kms": None, "density_cc": None, "bz_gsm_nt": None, "bt_nt": None, "kp_prev": 2.0}


def test_http_predict_ok():
    post = FakePost((200, {"model_version": "v1", "predictions": [{"kp": 2.48}]}))
    assert make_http_predict("http://api:8000/", post=post)(ROW) == ("v1", 2.48)


def test_http_predict_model_not_loaded():
    post = FakePost((503, {"detail": {"code": "model_not_loaded", "model_version": "none"}}))
    with pytest.raises(ModelNotLoaded):
        make_http_predict("http://api:8000", post=post)(ROW)


def test_http_predict_busy_retries_once_after_30s():
    slept = []
    post = FakePost((429, {"detail": {"code": "predict_busy"}}), (200, {"model_version": "v1", "predictions": [{"kp": 1.0}]}))
    assert make_http_predict("http://api:8000", post=post, sleep=slept.append)(ROW) == ("v1", 1.0)
    assert slept == [30] and post.calls == 2
    post = FakePost((429, {}), (429, {}))
    with pytest.raises(RuntimeError):
        make_http_predict("http://api:8000", post=post, sleep=slept.append)(ROW)
    assert post.calls == 2  # 두 번째 429면 더 기다리지 않고 실패
