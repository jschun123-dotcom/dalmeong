"""학습·평가의 고정 규칙 (ARCHITECTURE 4-1, 5-1). 다른 스크립트는 숫자를 여기서만 가져온다.

시간은 모두 UTC, "시"(1970-01-01 00시부터 센 정수 시간)로 다룬다. 3시간 블록은 0·3·6…·21시에서 시작한다.
"""
import numpy as np

BLOCK_H = 3

# 기반 묶음의 예보 시각 t 범위 [BASE_START, BASE_END).
# 첫 t는 1995-01-01 06시: 태양풍 [03,06)시와 한 블록 전 Kp [00,03)시가 1995년 자료 안에 있어야 한다.
# 2026년은 넣지 않는다(AMDA 태양풍이 약 5주 늦게 들어옴, 스파이크 REPORT2 §5).
BASE_START = np.datetime64("1995-01-01T06", "h")
BASE_END = np.datetime64("2026-01-01T00", "h")

# 분할 (5-1). 경계는 예보 시각 t 기준이다. 시험 구간 2020~2025는 학습에 넣지 않는다.
TRAIN_END = np.datetime64("2016-01-01T00", "h")  # 학습(검증용 모델) t < 2016
TEST_START = np.datetime64("2020-01-01T00", "h")  # 검증 2016~2019, 시험 2020~2025
TEST_END = BASE_END

NEW_BLOCKS_MIN = 4  # 재학습 조건: 직전 학습 뒤 정답이 붙은 새 블록이 이 수 이상일 때만 학습 (ARCH 4-2)

STORM_KP = 5.0  # 폭풍 = 목표 Kp ≥ 5.0 (5.0 포함). 시험 구간의 이 블록들이 G3 폭풍 세트

FEATURES = ["v", "n", "bz_gsm", "bt", "kp_prev"]  # 모델 입력 순서 (학습·ONNX·서빙 같게)
TARGET = "kp_target"


def split_of(t: np.ndarray) -> np.ndarray:
    """예보 시각마다 'train' / 'val' / 'test' / '' (기반 묶음 범위 밖)."""
    t = t.astype("datetime64[h]")
    out = np.full(t.shape, "", dtype="<U5")
    in_base = (t >= BASE_START) & (t < BASE_END)
    out[in_base & (t < TRAIN_END)] = "train"
    out[in_base & (t >= TRAIN_END) & (t < TEST_START)] = "val"
    out[in_base & (t >= TEST_START) & (t < TEST_END)] = "test"
    return out


def complete_rows(X: np.ndarray, y: np.ndarray) -> np.ndarray:
    """입력 5개와 정답이 모두 있는 행 (학습·평가는 이 행만 쓴다, 스파이크와 같은 complete case)."""
    return np.isfinite(X).all(axis=1) & np.isfinite(y)


def storm_rows(y: np.ndarray) -> np.ndarray:
    return y >= np.float32(STORM_KP)


def storm_set(part: np.ndarray, X: np.ndarray, y: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """고정 폭풍 세트 = 시험 구간에서 정답 Kp ≥ 5.0인 블록 전부 (입력 결측과 상관없이 먼저 고정).
    돌려주는 값: (전체, 평가 가능 = 입력 5개가 모두 있는 것). 전체 − 평가 가능 = 결측 때문에 평가에서 뺀 블록."""
    total = (part == "test") & np.isfinite(y) & storm_rows(y)
    return total, total & complete_rows(X, y)


def persistence(X: np.ndarray) -> np.ndarray:
    """지속성 기준선: 한 블록 전 Kp를 그대로 다음 블록 예보로 낸다."""
    return X[:, FEATURES.index("kp_prev")]


def rmse(pred: np.ndarray, y: np.ndarray) -> float:
    d = np.asarray(pred, dtype=np.float64) - np.asarray(y, dtype=np.float64)
    return float(np.sqrt(np.mean(d * d)))
