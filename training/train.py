"""기반 묶음으로 첫 모델을 학습하고 ONNX로 바꾼 뒤, 고정 시험 구간에서 다시 잰다 (ARCHITECTURE 4-3, 5-1).

사용: OMP_NUM_THREADS=4 uv run --group train python -m training.train artifacts/base/features_targets.csv artifacts/first

두 모델을 만든다 (설정은 같다):
- 검증용: 학습 구간(t < 2016)만으로 학습 → 검증 2016~2019·시험 2020~2025 성능. 스파이크 REPORT2와 바로 비교하는 용도
- 첫 모델: 시험 구간 앞 전부(t < 2020)로 학습 → ONNX로 바꿔 서비스·게이트에 쓰는 모델 (5-5 부트스트랩과 같은 자료)
학습·추론은 float32 입력. 결측이 있는 행은 학습·평가에서 뺀다. parity(sklearn vs ONNX)는 결측 섞은 실제 시험 행까지 본다.
"""
import json
import sys
from pathlib import Path

import numpy as np

from training import rules
from training.build_base import read_csv
from training.fetch_base import sha256

# 스파이크가 검증 구간 RMSE로 고른 설정 (REPORT2 §1). early_stopping 없음 → 같은 자료면 결과가 같다(결정적).
HGB_PARAMS = {"learning_rate": 0.05, "max_iter": 500, "max_leaf_nodes": 15, "l2_regularization": 1.0,
              "early_stopping": False, "random_state": 0}
PARITY_TOL = 1e-4
ONNX_INPUT = "X"  # 강의와 같은 이름 (입력 X [행, 5] float32, 출력 variable [행, 1]) — 서빙과의 계약


def fit(X: np.ndarray, y: np.ndarray, params: dict = HGB_PARAMS):
    from sklearn.ensemble import HistGradientBoostingRegressor

    return HistGradientBoostingRegressor(**params).fit(X.astype(np.float32), y.astype(np.float32))


def to_onnx(model) -> bytes:
    from skl2onnx import convert_sklearn
    from skl2onnx.common.data_types import FloatTensorType

    onx = convert_sklearn(model, initial_types=[(ONNX_INPUT, FloatTensorType([None, len(rules.FEATURES)]))])
    return onx.SerializeToString()


def onnx_predict(onnx_bytes: bytes, X: np.ndarray) -> np.ndarray:
    import onnxruntime as ort

    so = ort.SessionOptions()
    so.intra_op_num_threads = 1  # 서빙과 같게 (api: ONNX 스레드 1)
    sess = ort.InferenceSession(onnx_bytes, so, providers=["CPUExecutionProvider"])
    return sess.run(None, {ONNX_INPUT: X.astype(np.float32)})[0].reshape(-1)


def scores(pred: np.ndarray, y: np.ndarray) -> dict:
    storm = rules.storm_rows(y)
    return {"rows": int(len(y)), "rmse": rules.rmse(pred, y), "mae": float(np.mean(np.abs(pred - y))),
            "storm_blocks": int(storm.sum()), "storm_rmse": rules.rmse(pred[storm], y[storm]),
            "storm_bias": float(np.mean(pred[storm].astype(np.float64) - y[storm]))}


def main(csv: str, out: str) -> None:
    import onnx
    import onnxruntime
    import skl2onnx
    import sklearn

    outd = Path(out)
    outd.mkdir(parents=True, exist_ok=True)
    d = read_csv(Path(csv))
    X = np.column_stack([d[c] for c in rules.FEATURES]).astype(np.float32)
    y = d[rules.TARGET].astype(np.float32)
    part = rules.split_of(d["t"])
    ok = rules.complete_rows(X, y)
    m = {s: (part == s) & ok for s in ["train", "val", "test"]}
    first_train = m["train"] | m["val"]
    assert not (first_train & (part == "test")).any()

    res = {"dataset": {"file": Path(csv).name, "sha256": sha256(Path(csv))},
           "features": rules.FEATURES, "params": HGB_PARAMS, "storm_kp": rules.STORM_KP}
    res["rows"] = {s: int(m[s].sum()) for s in m} | {s + "_storm": int((m[s] & rules.storm_rows(y)).sum()) for s in m}

    # 지속성 기준선 (학습 없음)
    res["persistence"] = {s: scores(rules.persistence(X[m[s]]), y[m[s]]) for s in ["val", "test"]}

    # 검증용 모델 (t < 2016)
    dev = fit(X[m["train"]], y[m["train"]])
    res["dev_model"] = {"train_rows": int(m["train"].sum()),
                        **{s: scores(dev.predict(X[m[s]]), y[m[s]]) for s in ["val", "test"]}}

    # 첫 모델 (t < 2020) → ONNX
    first = fit(X[first_train], y[first_train])
    onx = to_onnx(first)
    (outd / "model.onnx").write_bytes(onx)
    t_used = d["t"][first_train]
    res["first_model"] = {"train_rows": int(first_train.sum()), "train_t_first": str(t_used.min()),
                          "train_t_last": str(t_used.max()), "onnx_sha256": sha256(outd / "model.onnx"),
                          "test": scores(onnx_predict(onx, X[m["test"]]), y[m["test"]])}

    # parity: 시험 구간의 정답이 있는 실제 행 전부(결측 섞인 행 포함)
    pr = (part == "test") & np.isfinite(y)
    diff = np.abs(first.predict(X[pr]) - onnx_predict(onx, X[pr]))
    res["parity_sklearn_onnx"] = {"rows": int(pr.sum()), "rows_with_missing": int((~np.isfinite(X[pr])).any(axis=1).sum()),
                                  "max_abs_diff": float(diff.max()), "over_tol": int((diff >= PARITY_TOL).sum()),
                                  "tol": PARITY_TOL}
    # 고정 폭풍 세트: 정답 Kp ≥ 5인 시험 블록 전부를 먼저 고정하고, 결측으로 평가에서 뺀 블록을 따로 남긴다
    storm_total, storm_eval = rules.storm_set(part, X, y)
    excluded = np.flatnonzero(storm_total & ~storm_eval)
    res["storm_set"] = {
        "blocks_total": int(storm_total.sum()), "blocks_evaluated": int(storm_eval.sum()),
        "blocks_excluded": len(excluded),
        "excluded": [{"t": str(d["t"][i]), "kp_target": float(y[i]),
                      "missing": [c for j, c in enumerate(rules.FEATURES) if not np.isfinite(X[i, j])]} for i in excluded],
        "note": "폭풍 RMSE(storm_rmse)와 storm_blocks는 평가 가능한 블록 기준. 게이트의 '400개 이상'도 blocks_evaluated로 본다",
    }
    assert res["storm_set"]["blocks_evaluated"] == res["first_model"]["test"]["storm_blocks"]

    res["versions"] = {"python": sys.version.split()[0], "numpy": np.__version__, "scikit-learn": sklearn.__version__,
                       "skl2onnx": skl2onnx.__version__, "onnx": onnx.__version__, "onnxruntime": onnxruntime.__version__}

    # 고정 폭풍 세트 블록 목록 (게이트에서 "목록이 모두 평가됐는지" 확인용)
    (outd / "split.json").write_text(json.dumps({
        "train": [str(rules.BASE_START), str(rules.TRAIN_END)], "val": [str(rules.TRAIN_END), str(rules.TEST_START)],
        "test": [str(rules.TEST_START), str(rules.TEST_END)], "range": "[시작, 끝) 예보 시각 t, UTC",
        "storm_kp": rules.STORM_KP, "storm_blocks": [str(t) for t in d["t"][storm_total]],
        "storm_excluded_missing_input": [str(d["t"][i]) for i in excluded]}, indent=0, ensure_ascii=False) + "\n")
    (outd / "metrics.json").write_text(json.dumps(res, indent=1, ensure_ascii=False) + "\n")
    print(json.dumps(res, indent=1, ensure_ascii=False))


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
