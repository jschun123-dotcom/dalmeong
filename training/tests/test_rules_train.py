"""분할·폭풍 세트·지속성 기준선·complete case 규칙(ARCHITECTURE 5-1)과 학습 → ONNX parity(5-3) 계약."""
import numpy as np
import pytest

from training import rules


def T(*s):
    return np.array(s, dtype="datetime64[h]")


# ---- 분할 경계 (예보 시각 t 기준) ----

@pytest.mark.parametrize("t, part", [
    ("1995-01-01T03", ""),       # 묶음 시작(06시) 전
    ("1995-01-01T06", "train"),
    ("2015-12-31T21", "train"),
    ("2016-01-01T00", "val"),
    ("2019-12-31T21", "val"),
    ("2020-01-01T00", "test"),   # 시험 구간 시작
    ("2025-12-31T21", "test"),   # 시험 구간 마지막 블록
    ("2026-01-01T00", ""),       # 묶음 밖
])
def test_split_boundaries(t, part):
    assert rules.split_of(T(t))[0] == part


def test_test_period_is_2020_to_2025_and_disjoint_from_training():
    t = np.arange(np.datetime64("1995-01-01T06", "h"), np.datetime64("2026-01-01T00", "h"), np.timedelta64(3, "h"))
    p = rules.split_of(t)
    years = t.astype("datetime64[Y]").astype(int) + 1970
    assert set(years[p == "test"]) == set(range(2020, 2026))
    assert years[(p == "train") | (p == "val")].max() == 2019
    # 6년 × 365/366일 × 8블록
    assert (p == "test").sum() == 8 * sum(366 if y % 4 == 0 else 365 for y in range(2020, 2026))


# ---- 폭풍 세트: 목표 Kp ≥ 5.0 ----

def test_storm_threshold_includes_5_and_excludes_4_667():
    y = np.array([4.667, 5.0, 5.333, 9.0, 0.0], dtype=np.float32)
    assert rules.storm_rows(y).tolist() == [False, True, True, True, False]


# ---- complete case ----

def test_complete_rows_drop_any_missing_input_or_target():
    X = np.array([[1, 2, 3, 4, 5], [1, np.nan, 3, 4, 5], [1, 2, 3, 4, 5], [1, 2, 3, 4, np.nan]], dtype=np.float32)
    y = np.array([1, 1, np.nan, 1], dtype=np.float32)
    assert rules.complete_rows(X, y).tolist() == [True, False, False, False]


# ---- 지속성 기준선과 RMSE ----

def test_persistence_returns_kp_prev_column():
    X = np.zeros((3, 5), dtype=np.float32)
    X[:, rules.FEATURES.index("kp_prev")] = [1, 2, 3]
    assert rules.persistence(X).tolist() == [1, 2, 3]
    assert rules.FEATURES == ["v", "n", "bz_gsm", "bt", "kp_prev"]


def test_persistence_rmse_known_values():
    # 예보 [1,2,3], 정답 [2,2,5] → 오차 [-1,0,-2] → √((1+0+4)/3)
    assert rules.rmse(np.array([1, 2, 3]), np.array([2, 2, 5])) == pytest.approx(np.sqrt(5 / 3))


def test_rmse_storm_subset_matches_hand_value():
    from training.train import scores
    y = np.array([1, 5, 6, 2], dtype=np.float32)
    pred = np.array([1, 4, 4, 2], dtype=np.float32)
    s = scores(pred, y)
    assert s["storm_blocks"] == 2
    assert s["storm_rmse"] == pytest.approx(np.sqrt((1 + 4) / 2))  # 폭풍 행 [5,6]만
    assert s["storm_bias"] == pytest.approx(-1.5)
    assert s["rmse"] == pytest.approx(np.sqrt(5 / 4))


# ---- 학습 → ONNX: 같은 float32 입력에 같은 답 (결측 섞인 행 포함) ----

def test_onnx_matches_sklearn_including_missing_rows():
    pytest.importorskip("skl2onnx")
    from training.train import fit, onnx_predict, to_onnx, PARITY_TOL

    rng = np.random.default_rng(1)
    X = rng.normal(size=(2000, 5)).astype(np.float32)
    X[:, 4] = np.round(rng.uniform(0, 9, 2000) * 3) / 3  # Kp처럼 1/3 단위
    y = (X[:, 4] * 0.7 - X[:, 2] * 0.3 + rng.normal(scale=0.2, size=2000)).astype(np.float32)
    model = fit(X, y, {"max_iter": 50, "max_leaf_nodes": 15, "early_stopping": False, "random_state": 0})
    Xt = rng.normal(size=(300, 5)).astype(np.float32)
    Xt[:, 4] = np.round(rng.uniform(0, 9, 300) * 3) / 3
    Xt[::7, 1] = np.nan  # 결측 섞은 행
    Xt[::11, 2] = np.nan
    onx = to_onnx(model)
    got = onnx_predict(onx, Xt)
    assert got.shape == (300,)
    assert np.isfinite(got).all()
    assert np.max(np.abs(got - model.predict(Xt))) < PARITY_TOL


def test_onnx_io_names_follow_serving_contract():
    pytest.importorskip("skl2onnx")
    import onnx
    from training.train import fit, to_onnx

    rng = np.random.default_rng(2)
    X = rng.normal(size=(200, 5)).astype(np.float32)
    m = onnx.load_from_string(to_onnx(fit(X, X[:, 0], {"max_iter": 5})))
    assert [i.name for i in m.graph.input] == ["X"]
    assert [o.name for o in m.graph.output] == ["variable"]
    dims = m.graph.input[0].type.tensor_type.shape.dim
    assert dims[1].dim_value == 5 and m.graph.input[0].type.tensor_type.elem_type == onnx.TensorProto.FLOAT


# ---- 고정 폭풍 세트: 결측과 상관없이 먼저 고정, 평가 가능한 것은 따로 ----

def test_storm_set_fixed_before_missing_rule():
    part = np.array(["test", "test", "test", "val", "test"])
    X = np.ones((5, 5), dtype=np.float32)
    X[1, 2] = np.nan  # 폭풍인데 bz_gsm 결측
    X[3, 0] = np.nan
    y = np.array([5.0, 6.0, 4.667, 7.0, np.nan], dtype=np.float32)
    total, ev = rules.storm_set(part, X, y)
    assert total.tolist() == [True, True, False, False, False]  # 검증 구간 폭풍·정답 없는 행은 세트 밖
    assert ev.tolist() == [True, False, False, False, False]    # 결측 행은 세트 안이지만 평가 불가
