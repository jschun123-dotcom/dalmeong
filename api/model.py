"""운영 모델 읽기 (ARCHITECTURE 5-4·5-5, 10).

- 위치: `MODEL_DIR/MODEL_VERSION/model.onnx` (MODEL_DIR 기본 /models, 읽기 전용 마운트 — ARCH 9).
  버킷 `models/<버전>/`과 같은 모양이다. MODEL_VERSION은 서버 `.env`에서 온다(5-4).
- MODEL_VERSION이 비었거나 "none"이거나, 파일이 없거나 읽지 못하면 **모델 없음**으로 뜬다(5-5 부트스트랩).
  api는 그래도 정상으로 떠서 `/health`에 `model_version: "none"`을 보인다.
- ONNX 스레드 1 (ARCH 10). 입력 이름 "X" [행, 5] float32 — training/train.py ONNX_INPUT과 같은 계약.
"""

from __future__ import annotations

import logging
import os
import re
from pathlib import Path

import numpy as np

log = logging.getLogger(__name__)

NONE = "none"
ONNX_INPUT = "X"
# /predict 필드 → 모델 입력 열 순서. training/rules.py FEATURES(v, n, bz_gsm, bt, kp_prev)와 같은 순서.
INPUT_ORDER = ("speed_kms", "density_cc", "bz_gsm_nt", "bt_nt", "kp_prev")
# 버전 이름은 폴더 이름이 되므로 경로 문자(/, ..)를 막는다
_VERSION_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9._-]*$")


class Model:
    """ONNX 세션 하나. predict는 자르지 않은 원래 값을 돌려준다(parity용, contracts-1A 2절)."""

    def __init__(self, version: str, onnx_bytes: bytes):
        import onnxruntime as ort

        so = ort.SessionOptions()
        so.intra_op_num_threads = 1
        so.inter_op_num_threads = 1
        self.session = ort.InferenceSession(onnx_bytes, so, providers=["CPUExecutionProvider"])
        names = [i.name for i in self.session.get_inputs()]
        if names != [ONNX_INPUT]:
            raise ValueError(f"모델 입력 이름이 {ONNX_INPUT!r}이 아님: {names}")
        self.version = version

    def predict(self, X: np.ndarray) -> np.ndarray:
        out = self.session.run(None, {ONNX_INPUT: X.astype(np.float32)})[0]
        return np.asarray(out, dtype=np.float64).reshape(-1)


def load(model_dir: str | None = None, version: str | None = None) -> Model | None:
    """설정대로 모델을 읽는다. 없거나 잘못됐으면 None(모델 없음)."""
    model_dir = model_dir if model_dir is not None else os.environ.get("MODEL_DIR", "/models")
    version = (version if version is not None else os.environ.get("MODEL_VERSION", "")).strip()
    if version in ("", NONE):
        log.info("MODEL_VERSION 없음 → 모델 없이 시작")
        return None
    if not _VERSION_RE.match(version) or ".." in version:
        log.error("MODEL_VERSION 형식이 잘못됨: %r → 모델 없이 시작", version)
        return None
    path = Path(model_dir) / version / "model.onnx"
    try:
        return Model(version, path.read_bytes())
    except Exception as e:  # 파일 없음·깨짐·입력 이름 다름 모두 "모델 없음"으로 뜬다
        log.error("모델을 읽지 못함 (%s): %s → 모델 없이 시작", path, e)
        return None
