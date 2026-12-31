"""지난 폭풍 다시 보기(#86)의 예보 값: 첫 모델을 실제 지난 폭풍 날의 실제 입력에 돌린 결과를 화면용 JSON으로 남긴다.

사용 (README의 기반 묶음 → 첫 모델 다음):
    uv run --group train python -m training.storm_replay artifacts/base/features_targets.csv \
        artifacts/first web/src/storm-replay.json

- 폭풍: 2024-05-10~12 (G5, 20년 만의 가장 큰 지자기 폭풍). 시험 구간(2020~2025)이라 첫 모델(t < 2020 학습)이 본 적 없는 날
- 예보 값 = ONNX 모델 출력을 api 표시 규칙(계약 3절: 0~9로 자르고 소수 2자리 ROUND_HALF_UP)으로 반올림한 것
- 실제 Kp(GFZ 확정값)도 같이 남긴다(출처 표시·발표용, 화면 연출에는 예보 값만 씀)
"""
import csv
import hashlib
import json
import sys
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path

import numpy as np

from training import rules
from training.train import onnx_predict

START, END = "2024-05-10T12", "2024-05-12T15"  # 잔잔 → 활동 → 폭풍 → 잔잔이 다 들어가는 구간 [START, END)


def display_kp(x: float) -> float:
    """계약 3절 표시 Kp: 0~9로 자르고 Decimal(repr(값))을 소수 2자리 ROUND_HALF_UP."""
    c = min(9.0, max(0.0, float(x)))
    return float(Decimal(repr(c)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def main(csv_path: str, model_dir: str, out: str) -> None:
    onx_path = Path(model_dir) / "model.onnx"
    metrics = json.loads((Path(model_dir) / "metrics.json").read_text(encoding="utf-8"))
    with open(csv_path, encoding="utf-8") as f:
        rows = [r for r in csv.DictReader(f) if START <= r["t"] < END]
    X = np.array([[float(r[k]) if r[k] not in ("", "nan") else np.nan for k in rules.FEATURES] for r in rows],
                 dtype=np.float32)
    pred = onnx_predict(onx_path.read_bytes(), X)
    blocks = [{"target_start": r["t"], "kp": display_kp(p), "kp_actual": round(float(r[rules.TARGET]), 3)}
              for r, p in zip(rows, pred)]
    res = {
        "storm": "2024-05-10",
        "g_scale_max": 5,
        "note": "첫 모델(2019년까지 자료로 학습)을 2024-05-10~12 실제 태양풍·Kp 입력에 돌린 3시간 뒤 Kp 예보",
        # ONNX 파일 해시는 같은 자료로 다시 바꿔도 달라진다(README) — 예측값이 같은지는 묶음 해시로 확인
        "model": {"onnx_sha256": hashlib.sha256(onx_path.read_bytes()).hexdigest(),
                  "train_t_last": metrics["first_model"]["train_t_last"]},
        "dataset_sha256": metrics["dataset"]["sha256"],
        "sources": ["AMDA(CDPP) OMNI 시간값 — J.H. King, N.E. Papitashvili, NASA/GSFC",
                    "GFZ Kp (CC BY 4.0, Matzka et al. 2021)"],
        "blocks": blocks,
    }
    Path(out).write_text(json.dumps(res, ensure_ascii=False, indent=1) + "\n", encoding="utf-8", newline="\n")  # 어느 OS에서나 같은 파일
    print(f"{len(blocks)} blocks → {out}")


if __name__ == "__main__":
    main(*sys.argv[1:4])
