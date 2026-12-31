"""같은 조건 모델 비교(#321): 기준선·선형·HGB·RandomForest·ExtraTrees·MLP. 운영 모델·게이트와 무관한 실험.

사용: OMP_NUM_THREADS=2 uv run --group train python -m training.compare artifacts/base/features_targets.csv artifacts/compare

조건은 train.py와 같다:
- 나누기 rules.split_of(학습 t<2016 · 검증 2016~2019 · 시험 2020~2025, 예보 시각 기준), 입력 rules.FEATURES 5개, float32, 결측 행 제외
- 고르기: 후보마다 학습 구간으로 학습 → 검증 RMSE. 가장 낮은 설정 하나만 고른다(시험 구간은 보지 않음)
- 최종: 고른 설정을 t<2020(학습+검증)으로 다시 학습 → 같은 시험 행에서 한 번만 잰다(첫 모델과 같은 방식)
- HGB는 운영 설정(train.HGB_PARAMS, 스파이크가 검증 구간으로 고른 것) 하나만 → code-guide 8절 0.768 재현 확인
메모리가 적은 PC용: 나무 모델 n_jobs=2, 잎 최소 행 수로 나무 크기 제한, 후보 모델은 점수만 남기고 버린다.
"""
import json
import sys
import time
from pathlib import Path

import numpy as np

from training import rules
from training.build_base import read_csv
from training.fetch_base import sha256
from training.train import HGB_PARAMS, scores


def candidates():
    from sklearn.ensemble import (
        ExtraTreesRegressor,
        HistGradientBoostingRegressor,
        RandomForestRegressor,
    )
    from sklearn.linear_model import LinearRegression
    from sklearn.neural_network import MLPRegressor
    from sklearn.pipeline import make_pipeline
    from sklearn.preprocessing import StandardScaler

    forest = [{"n_estimators": 100, "min_samples_leaf": leaf, "max_features": mf, "random_state": 0, "n_jobs": 2}
              for leaf in (10, 30) for mf in (0.6, 1.0)]
    mlp = [{"hidden_layer_sizes": h, "alpha": a, "learning_rate_init": 1e-3, "max_iter": 200,
            "early_stopping": True, "n_iter_no_change": 10, "random_state": 0}
           for h in ((32,), (64, 64)) for a in (1e-4, 1e-2)]
    return {
        "선형회귀": [({}, lambda p: LinearRegression())],
        "HGB (운영 설정)": [(HGB_PARAMS, lambda p: HistGradientBoostingRegressor(**p))],
        "RandomForest": [(p, lambda p: RandomForestRegressor(**p)) for p in forest],
        "ExtraTrees": [(p, lambda p: ExtraTreesRegressor(**p)) for p in forest],
        "MLP": [(p, lambda p: make_pipeline(StandardScaler(), MLPRegressor(**p))) for p in mlp],
    }


def main(csv: str, out: str) -> None:
    import sklearn

    sys.stdout.reconfigure(encoding="utf-8")  # Windows 콘솔(cp949)에서도 표가 깨지지 않게
    outd = Path(out)
    outd.mkdir(parents=True, exist_ok=True)
    d = read_csv(Path(csv))
    X = np.column_stack([d[c] for c in rules.FEATURES]).astype(np.float32)
    y = d[rules.TARGET].astype(np.float32)
    part = rules.split_of(d["t"])
    ok = rules.complete_rows(X, y)
    m = {s: (part == s) & ok for s in ["train", "val", "test"]}
    final_train = m["train"] | m["val"]

    res = {"dataset": {"file": Path(csv).name, "sha256": sha256(Path(csv))}, "features": rules.FEATURES,
           "rows": {s: int(m[s].sum()) for s in m}, "sklearn": sklearn.__version__, "models": {}}
    res["models"]["지속성(기준선)"] = {
        "params": "kp_prev 그대로", "seconds": 0.0,
        "val_rmse": rules.rmse(rules.persistence(X[m["val"]]), y[m["val"]]),
        "test": scores(rules.persistence(X[m["test"]]), y[m["test"]])}

    for name, cands in candidates().items():
        t0 = time.perf_counter()
        tried = []
        for params, make in cands:
            model = make(params).fit(X[m["train"]], y[m["train"]])
            tried.append({"params": params, "val_rmse": rules.rmse(model.predict(X[m["val"]]), y[m["val"]])})
            del model
            print(f"  {name} {params} val={tried[-1]['val_rmse']:.4f}", flush=True)
        best = min(range(len(cands)), key=lambda i: tried[i]["val_rmse"])
        params, make = cands[best]
        final = make(params).fit(X[final_train], y[final_train])  # 시험 구간은 여기서 한 번만
        res["models"][name] = {"params": params, "val_rmse": tried[best]["val_rmse"], "tried": tried,
                               "seconds": round(time.perf_counter() - t0, 1),
                               "test": scores(final.predict(X[m["test"]]), y[m["test"]])}
        del final
        print(f"{name}: {res['models'][name]['seconds']}s", flush=True)

    (outd / "compare.json").write_text(json.dumps(res, indent=1, ensure_ascii=False, default=str) + "\n",
                                       encoding="utf-8")
    print("\n| 모델 | 시험 RMSE | 시험 MAE | 폭풍 RMSE | 폭풍 bias | 검증 RMSE | 걸린 시간 |\n|---|---|---|---|---|---|---|")
    for name, r in res["models"].items():
        t = r["test"]
        print(f"| {name} | {t['rmse']:.3f} | {t['mae']:.3f} | {t['storm_rmse']:.3f} | {t['storm_bias']:+.2f} "
              f"| {r['val_rmse']:.3f} | {r['seconds']}초 |")
    print(f"\n시험 {res['rows']['test']}행 · 폭풍 {res['models']['지속성(기준선)']['test']['storm_blocks']}블록")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
