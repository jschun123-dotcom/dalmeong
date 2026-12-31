"""api /predict 계약 (contracts-1A 2절). 기대값은 계약 표에서 그대로 옮겼다."""

from __future__ import annotations

import json
import threading
import time

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api import main as api_main
from api import model as model_mod
from api.main import create_app
from api.tests.conftest import VERSION

GOOD = {"speed_kms": 452.1, "density_cc": 5.3, "bz_gsm_nt": -3.2, "bt_nt": 6.1, "kp_prev": 2.33}


def row(**over):
    r = dict(GOOD)
    for k, v in over.items():
        if v is _MISSING:
            r.pop(k)
        else:
            r[k] = v
    return r


_MISSING = object()


def post(client, rows):
    return client.post("/predict", json={"rows": rows})


# --- 정상 -----------------------------------------------------------------------

def test_predict_shape_and_model_version(client):
    r = post(client, [GOOD, row(speed_kms=None, density_cc=None, bz_gsm_nt=-8.0, bt_nt=9.4, kp_prev=4.0)])
    assert r.status_code == 200
    body = r.json()
    assert set(body) == {"model_version", "predictions"}
    assert body["model_version"] == VERSION
    assert len(body["predictions"]) == 2
    assert all(set(p) == {"kp"} and isinstance(p["kp"], float) for p in body["predictions"])


def test_same_input_twice_same_kp(client):
    a = post(client, [GOOD]).json()["predictions"]
    b = post(client, [GOOD]).json()["predictions"]
    assert a == b


def test_predict_matches_onnx_directly_including_missing_rows(client, onnx_bytes):
    """parity의 축소판: 같은 입력을 ONNX(Python)에 직접 넣은 값과 1e-4 안에서 같다. 열 순서도 확인된다."""
    from training import train

    rows = [GOOD, row(speed_kms=None), row(bz_gsm_nt=None, bt_nt=None), row(kp_prev=8.0, bz_gsm_nt=-25.0),
            row(density_cc=None, kp_prev=0)]
    X = np.array([[np.nan if r[f] is None else r[f] for f in model_mod.INPUT_ORDER] for r in rows], np.float32)
    want = train.onnx_predict(onnx_bytes, X)
    got = np.array([p["kp"] for p in post(client, rows).json()["predictions"]])
    assert np.max(np.abs(got - want)) < train.PARITY_TOL


def test_input_order_matches_training_features():
    from training import rules

    assert dict(zip(model_mod.INPUT_ORDER, rules.FEATURES, strict=True)) == {
        "speed_kms": "v", "density_cc": "n", "bz_gsm_nt": "bz_gsm", "bt_nt": "bt", "kp_prev": "kp_prev"}


def test_output_is_not_clipped(client):
    """출력은 자르지 않은 원래 값(0~9 자르기는 /forecast에서만). 자르는 코드가 있으면 이 값이 바뀐다."""
    class Raw:
        version = VERSION

        def predict(self, X):
            return np.array([-0.3, 9.4][: len(X)])

    c = TestClient(create_app(Raw(), database_url=lambda: None))
    assert [p["kp"] for p in post(c, [GOOD, GOOD]).json()["predictions"]] == [-0.3, 9.4]


# --- 경계값 (계약 표) -----------------------------------------------------------

@pytest.mark.parametrize("field, value, status", [
    ("kp_prev", 0, 200), ("kp_prev", 9, 200), ("kp_prev", 9.01, 422), ("kp_prev", -0.01, 422),
    ("kp_prev", _MISSING, 422), ("kp_prev", None, 422),
    ("speed_kms", 200, 200), ("speed_kms", 199.9, 422), ("speed_kms", None, 200), ("speed_kms", _MISSING, 422),
    ("speed_kms", 3000, 200), ("speed_kms", 3000.1, 422),
    ("bz_gsm_nt", -100, 200), ("bz_gsm_nt", -100.1, 422), ("bz_gsm_nt", 100, 200), ("bz_gsm_nt", 100.1, 422),
    ("density_cc", 0, 200), ("density_cc", -0.1, 422), ("density_cc", 200, 200), ("density_cc", 200.1, 422),
    ("bt_nt", 0, 200), ("bt_nt", -0.1, 422), ("bt_nt", 100, 200), ("bt_nt", 100.1, 422),
    # 숫자만: 문자열·불리언·배열·객체는 422, 정수는 200
    ("kp_prev", "2", 422), ("kp_prev", True, 422), ("kp_prev", [2], 422), ("kp_prev", {"v": 2}, 422),
    ("kp_prev", 2, 200),
    ("speed_kms", "452.1", 422), ("speed_kms", False, 422),
])
def test_field_boundaries(client, field, value, status):
    assert post(client, [row(**{field: value})]).status_code == status


@pytest.mark.parametrize("n, status", [(0, 422), (1, 200), (20_000, 200), (20_001, 422)])
def test_row_count_boundaries(client, n, status):
    r = post(client, [GOOD] * n)
    assert r.status_code == status
    if status == 200:
        assert len(r.json()["predictions"]) == n


def test_unknown_field_is_422(client):
    assert post(client, [dict(GOOD, extra=1)]).status_code == 422


def test_unknown_top_level_field_is_422(client):
    assert client.post("/predict", json={"rows": [GOOD], "x": 1}).status_code == 422


@pytest.mark.parametrize("literal", ["NaN", "Infinity", "-Infinity"])
def test_nan_and_infinity_literals_are_422(client, literal):
    text = json.dumps({"rows": [GOOD]}).replace("2.33", literal)
    r = client.post("/predict", content=text, headers={"content-type": "application/json"})
    assert r.status_code == 422


def test_missing_field_error_is_fastapi_default_shape(client):
    r = post(client, [row(kp_prev=_MISSING)])
    assert r.status_code == 422
    assert r.json()["detail"][0]["loc"] == ["body", "rows", 0, "kp_prev"]
    assert r.json()["detail"][0]["type"] == "missing"


def test_rows_not_a_list_is_422(client):
    assert client.post("/predict", json={"rows": GOOD}).status_code == 422
    assert client.post("/predict", json=[GOOD]).status_code == 422


# --- 본문 크기 상한 4 MiB ----------------------------------------------------------

def _body_of_size(n: int) -> bytes:
    base = json.dumps({"rows": [GOOD] * 100}).encode()
    assert len(base) < n
    return base + b" " * (n - len(base))  # JSON 뒤 공백은 허용 → 크기만 정확히 맞춘다


def test_body_exactly_4mib_is_processed(client):
    body = _body_of_size(api_main.MAX_BODY_BYTES)
    assert len(body) == 4 * 1024 * 1024
    r = client.post("/predict", content=body, headers={"content-type": "application/json"})
    assert r.status_code == 200


def test_body_4mib_plus_one_is_413(client):
    body = _body_of_size(4 * 1024 * 1024 + 1)
    r = client.post("/predict", content=body, headers={"content-type": "application/json"})
    assert r.status_code == 413


def test_body_over_limit_without_content_length_is_413(client):
    """Content-Length 없이(chunked) 보내도 읽으면서 세어 413."""
    body = _body_of_size(4 * 1024 * 1024 + 1)
    chunks = (body[i:i + 65536] for i in range(0, len(body), 65536))
    r = client.post("/predict", content=chunks, headers={"content-type": "application/json"})
    assert r.status_code == 413


def test_body_limit_only_on_predict(client):
    assert client.get("/health").status_code == 200


# --- 모델 없음 ---------------------------------------------------------------------

def test_no_model_normal_input_is_503_model_not_loaded(client_no_model):
    r = post(client_no_model, [GOOD])
    assert r.status_code == 503
    assert r.json() == {"detail": {"code": "model_not_loaded", "model_version": "none"}}


# --- 동시 처리 1건, 대기 최대 5초 --------------------------------------------------

def test_wait_limit_is_five_seconds():
    assert api_main.PREDICT_WAIT_S == 5.0


class Slow:
    """첫 호출이 release될 때까지 붙잡고 있는 가짜 모델."""
    version = VERSION

    def __init__(self):
        self.entered = threading.Event()
        self.release = threading.Event()
        self.calls = 0

    def predict(self, X):
        self.calls += 1
        if self.calls == 1:
            self.entered.set()
            assert self.release.wait(10)
        return np.zeros(len(X))


def _first_request_in_background(c):
    results = {}
    t = threading.Thread(target=lambda: results.setdefault("first", post(c, [GOOD]).status_code))
    t.start()
    return t, results


def test_second_request_waits_and_succeeds_within_limit():
    m = Slow()
    c = TestClient(create_app(m, database_url=lambda: None, predict_wait_s=2.0))
    t, results = _first_request_in_background(c)
    assert m.entered.wait(5)
    threading.Timer(0.3, m.release.set).start()  # 첫 요청이 대기 한도 안에 끝남
    t0 = time.monotonic()
    second = post(c, [GOOD])
    t.join(5)
    assert second.status_code == 200
    assert results["first"] == 200
    assert time.monotonic() - t0 >= 0.25  # 실제로 기다렸다(동시에 둘이 돌지 않음)


def test_second_request_over_wait_limit_is_429_predict_busy():
    m = Slow()
    c = TestClient(create_app(m, database_url=lambda: None, predict_wait_s=0.3))
    t, results = _first_request_in_background(c)
    assert m.entered.wait(5)
    second = post(c, [GOOD])
    m.release.set()
    t.join(5)
    assert second.status_code == 429
    assert second.json() == {"detail": {"code": "predict_busy"}}
    assert results["first"] == 200
    assert post(c, [GOOD]).status_code == 200  # 자리가 풀리면 다시 받는다


# --- 모델 읽기 (ARCH 5-5: 못 읽으면 모델 없음으로 뜬다) -----------------------------

@pytest.mark.parametrize("version", ["", "none", "  ", "no-such-version", "../models", "a/b"])
def test_load_returns_none_for_unset_missing_or_bad_version(model_dir, version):
    assert model_mod.load(str(model_dir), version) is None


def test_load_returns_none_for_corrupt_file(model_dir):
    (model_dir / "broken").mkdir()
    (model_dir / "broken" / "model.onnx").write_bytes(b"not onnx")
    assert model_mod.load(str(model_dir), "broken") is None


def test_app_reads_model_from_env(model_dir, monkeypatch):
    monkeypatch.setenv("MODEL_DIR", str(model_dir))
    monkeypatch.setenv("MODEL_VERSION", VERSION)
    c = TestClient(create_app(database_url=lambda: None))
    assert c.get("/health").json()["model_version"] == VERSION
    assert post(c, [GOOD]).status_code == 200


def test_app_starts_without_model_when_file_missing(tmp_path, monkeypatch):
    monkeypatch.setenv("MODEL_DIR", str(tmp_path))
    monkeypatch.setenv("MODEL_VERSION", VERSION)
    c = TestClient(create_app(database_url=lambda: None))
    assert c.get("/health").json()["model_version"] == "none"
    assert post(c, [GOOD]).status_code == 503


def test_onnx_session_uses_one_thread(model):
    opts = model.session.get_session_options()
    assert opts.intra_op_num_threads == 1
    assert opts.inter_op_num_threads == 1


def test_docs_page_and_predict_marked_internal(client):
    assert client.get("/docs").status_code == 200
    spec = client.get("/openapi.json").json()
    assert {"/health", "/predict", "/forecast"} <= set(spec["paths"])
    assert "내부용" in spec["paths"]["/predict"]["post"]["summary"]
