# 핵심 코드 설명서 (발표 준비용, #185)

> 줄 번호는 이 문서를 쓴 2026-11-23 코드 기준이라 지금 코드와 몇 줄 다를 수 있습니다.

- 핵심 코드 원문 발췌·GitHub 줄 링크·쉬운 설명 형식으로 변경
- HistGradientBoosting 선택 근거·설정값·한계 정리
- 화면 시간(하늘 하루·빨리 감기)과 우주 날씨 같은 시각 정리
- 운영 성적(RMSE 0.80·MAE 0.59·평균 −0.30, 20블록)·폭풍 분류 지표 추가
- 재학습 단계 건너뜀 버그(#283) 수정 반영

읽는 법: 각 절은 ① 파일과 줄 ② 실제 코드(원문 그대로) ③ GitHub 링크 ④ 쉬운 말 설명 순서.
코드와 링크는 모두 main 커밋 `24b0de8`(2026-11-23) 고정 — 나중에 main이 바뀌어도 링크의 줄은 그대로.
표기: [확인] = 파일·실행 출력으로 직접 확인 / [추론] = 확인하지 않은 판단 / 미확인 = 근거를 못 찾음.

---

## 목차

| 절 | 과제 필수 | 무엇 | 파일 |
|---|---|---|---|
| 1-1 | ③ | 학습·검증·시험 나누기, 입력 5개, 지속성 기준선 | `training/rules.py` |
| 1-2 | ③ | HGB 학습과 ONNX 변환 | `training/train.py` |
| 1-3 | ③ | 게이트 G1·G2·G3 | `training/gate.py` |
| 2-1 | ③ | 재학습 순서와 결과 네 가지 | `training/retrain.py` |
| 2-2 | ③ | parity — 서버가 같은 답을 내는가 | `training/retrain.py` |
| 2-3 | ③④ | 재학습 워크플로 단계 조건(#283 수정) | `.github/workflows/model.yml` |
| 3-1 | ④ | 승격 전 후보 확인 | `deploy/promote.sh` |
| 3-2 | ④⑤ | 모델 바꾸기 — 승격과 롤백이 같은 함수 | `deploy/lib.sh` |
| 3-3 | ⑤ | 이미지 되돌리기 | `deploy/rollback.sh` |
| 4-1 | ② | 태그가 main에 있을 때만 배포 | `.github/workflows/deploy.yml` |
| 4-2 | ②⑤ | 배포 → 확인 → 실패면 자동 복귀 | `deploy/deploy.sh` |
| 5-1 | ④ | 모델 읽기 — 없어도 서버는 뜸 | `api/model.py` |
| 5-2 | ④ | `/health`·`/predict` | `api/main.py` |
| 6-1 | ③ | 예보 입력 만들기와 발행 | `collector/forecast/inputs.py`·`issue.py` |
| 6-2 | ③ | 채점 — 예보 대 가장 좋은 정답 | `collector/forecast/score.py` |
| 7-1 | — | 하늘 시계 — 화면 시각 | `web/src/sky-clock.js` |
| 7-2 | — | 우주 날씨도 화면 시각과 같은 시각 | `web/src/screen-weather.js` |
| 8 | ③ | 왜 HGB인가(비교 숫자) | 문서 근거 |
| 9 | ③ | 운영 성적과 폭풍 분류 지표 | 계산 기록 |
| 10 | — | 질의응답 짧은 답 | — |

---

## 1. 학습 (`training/`)

### 1-1. 나누기·입력·기준선

`training/rules.py:15-57` · [파일 보기](../training/rules.py)

```python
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
```

- 예보 시각 t로 학습(~2015)·검증(2016~2019)·시험(2020~2025)을 나눔. 시험 구간은 학습에 절대 넣지 않아야 "새 모델 대 옛 모델" 비교가 공정함.
- 입력은 5개(`FEATURES`): 태양풍 속도·밀도·Bz·Bt와 한 블록 전 Kp. 순서를 이 한 곳에만 둬서 학습·ONNX·서버가 같은 순서를 씀.
- 폭풍 = Kp 5.0 이상(`STORM_KP`). 새 블록이 4개(`NEW_BLOCKS_MIN`) 미만이면 재학습을 하지 않음.
- `persistence`는 "한 블록 전 Kp를 그대로 다음 예보로" — 아무것도 안 배운 기준선. 게이트 G1이 이것과 비교함.

### 1-2. HGB 학습과 ONNX 변환

`training/train.py:20-54` · [파일 보기](../training/train.py)

```python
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
```

- `HGB_PARAMS`는 사전 실험(스파이크)에서 검증 구간 RMSE가 가장 낮았던 설정. `early_stopping` 끄고 `random_state` 고정 → 같은 자료면 늘 같은 모델.
- `fit`은 입력을 float32로 바꿔 학습. ONNX가 float32라서, float64로 학습하면 답이 최대 0.26까지 달라졌음 [확인 docs/research/dalmeong_model_spike.md:157-159].
- `to_onnx`로 sklearn 모델을 ONNX 파일로 바꿈 → 서버는 sklearn 없이 가벼운 onnxruntime만 씀. 입력 이름 `X`가 서버와의 약속.
- `scores`는 RMSE·MAE와 폭풍 블록만 따로 본 RMSE·평균 오차를 냄. 게이트와 보고서가 같은 숫자를 봄.

### 1-3. 게이트 G1·G2·G3

`training/gate.py:1-18` · [파일 보기](../training/gate.py)

```python
"""게이트: 새 모델을 서비스에 올려도 되는지 판정한다 (ARCHITECTURE 5-2, 결정 007, 이슈 #17).

실행: python -m training.gate eval.json
출력: {"pass": bool, "checks": [{"id": "G1", "pass": bool, "reason": str}, ...]}
종료 코드: 0 합격 / 1 불합격 / 2 입력 오류
"""
import json
import math
import sys
from pathlib import Path

G2_MARGIN = 0.01        # 운영 모델보다 이만큼까지는 나빠져도 됨
G3_MARGIN = 0.03        # 폭풍 오차: 운영 모델보다 이만큼까지
G3_CAP = 1.70           # 폭풍 오차 고정 상한 (결정 007 고침)
MIN_STORM_BLOCKS = 400  # 폭풍 자료가 이보다 적으면 판정하지 않고 실패

EPS = 1e-9  # 계산 오차만 흡수(0.75+0.01=0.7600000000000001). 1.7000004 같은 실제 초과는 그대로 실패

```

`training/gate.py:42-74` · [파일 보기](../training/gate.py)

```python
def g1(ev):
    c = ev["candidate"]["rmse"]
    p = ev["persistence"]["rmse"]
    ok = c < p
    return {"id": "G1", "pass": ok, "reason": f"후보 {c:.3f} < 기준선 {p:.3f}"}

def g2(ev):
    if ev["first_model"]:
        return {"id": "G2", "pass": True, "reason": "첫 모델: 비교할 운영 모델이 없어 건너뜀"}
    c = ev["candidate"]["rmse"]
    cur = ev["current"]["rmse"]
    ok = le(c, cur + G2_MARGIN)
    return {"id": "G2", "pass": ok, "reason": f"후보 {c:.3f} <= 운영 {cur:.3f} + {G2_MARGIN}"}

def g3(ev):
    cand = ev["candidate"]
    n = cand["storm_blocks"]
    s = cand["storm_rmse"]
    if n < MIN_STORM_BLOCKS:
        return {"id": "G3", "pass": False, "reason": f"폭풍 자료 {n}개 < {MIN_STORM_BLOCKS}개: 판정 불가"}
    ok = le(s, G3_CAP)
    reason = f"폭풍 {s:.3f} <= 상한 {G3_CAP}"
    if not ev["first_model"]:
        cur_s = ev["current"]["storm_rmse"]
        ok = ok and le(s, cur_s + G3_MARGIN)
        reason += f", 운영 {cur_s:.3f} + {G3_MARGIN}"
    return {"id": "G3", "pass": ok, "reason": reason}

def judge(ev):
    validate(ev)
    checks = [g1(ev), g2(ev), g3(ev)]
    passed = all(c["pass"] for c in checks)
    return {"pass": passed, "checks": checks}
```

- 종료 코드 0 합격 / 1 불합격 / 2 입력 오류 — 재학습은 코드와 JSON이 둘 다 합격일 때만 통과로 봄.
- G1: 후보가 지속성(기준선)보다 나아야 함.
- G2: 후보가 지금 운영 모델보다 0.01 넘게 나빠지면 안 됨. 첫 모델은 비교 대상이 없어 건너뜀.
- G3: 폭풍 RMSE가 고정 상한 1.70 이하, 그리고 운영 모델 + 0.03 이하. 전체 RMSE만 보면 폭풍을 못 맞히는 모델도 통과하므로 폭풍을 따로 검사.
- 폭풍 자료가 400개 미만이면 "판정 불가"로 실패 — 숫자가 비었는데 통과로 보이는 일을 막음.

---

## 2. 재학습 (매일 03:40 KST)

### 2-1. 재학습 순서와 결과 네 가지

`training/retrain.py:235-270` · [파일 보기](../training/retrain.py)

```python
    if current is not None:
        n = new_blocks(live, np.datetime64(current["trained_until"], "h"))
        result["new_blocks"] = n
        if n < rules.NEW_BLOCKS_MIN:
            return _finish(out, result, "no_new_samples")

    X, y, trained_until = training_rows(base, live)
    model = fit(X, y)
    onx = to_onnx(model)
    (out / "model.onnx").write_bytes(onx)
    ev = {"first_model": current is None,
          "candidate": evaluate(lambda Xt: onnx_predict(onx, Xt), base),
          "current": None if current is None else
          evaluate(lambda Xt: onnx_predict((args.current / "model.onnx").read_bytes(), Xt), base),
          "persistence": evaluate(rules.persistence, base)}
    (out / "eval.json").write_text(json.dumps(ev, indent=1) + "\n")
    result["gate"] = run_gate(out / "eval.json", gate_cmd)
    result["model"] = {"version": args.version, "onnx_sha256": hashlib.sha256(onx).hexdigest(),
                       "features": rules.FEATURES, "train_rows": int(len(y)), "trained_until": str(trained_until)}
    if not result["gate"]["pass"]:
        return _finish(out, result, "gate_failed")
    if args.api_image:
        try:
            with serve(args.api_image, onx, args.version) as url:
                result["parity"] = parity(model, onx, base, url, post)
        except (OSError, RuntimeError, subprocess.SubprocessError) as e:
            result["parity"] = {"api": "error", "passed": False, "reason": f"api 컨테이너를 띄우지 못함: {e!r}"}
        result["parity"]["api_image"] = args.api_image
    else:
        result["parity"] = parity(model, onx, base, args.predict_url, post)
    if not result["parity"]["passed"]:
        return _finish(out, result, "parity_failed")
    # model.json: 승격·롤백이 읽는 모델 카드. 승격은 이 onnx_sha256과 같은 파일일 때만(ARCH 5-3)
    (out / "model.json").write_text(json.dumps({**result["model"], "eval": ev, "gate": result["gate"],
                                                "parity": result["parity"]}, indent=1) + "\n")
    return _finish(out, result, "promotable")
```

- 새 블록이 4개 미만이면 학습하지 않고 `no_new_samples`로 끝(운영 모델 유지).
- 학습 → ONNX → 후보·운영 모델·지속성을 **같은 시험 행**으로 다시 채점(`eval.json`) → 게이트를 별도 프로세스로 실행.
- 게이트 불합격이면 `gate_failed`, parity 실패면 `parity_failed`. 둘 다 통과했을 때만 `model.json`(모델 카드, 파일 해시 포함)을 쓰고 `promotable`.
- 결과는 늘 이 네 가지 중 하나(`outcome`) → 워크플로가 이 값 하나로 승격 여부를 정함.

새 블록 세기와 학습 자료 고르기:

`training/retrain.py:49-66` · [파일 보기](../training/retrain.py)

```python
def new_blocks(live: dict | None, trained_until: np.datetime64 | None) -> int:
    """직전 학습의 마지막 블록보다 뒤에 있는, 입력 5개와 정답이 모두 있는 블록 수."""
    if live is None:
        return 0
    after = live["ok"] if trained_until is None else live["ok"] & (live["t"] > trained_until)
    return int(after.sum())


def training_rows(base: dict, live: dict | None) -> tuple[np.ndarray, np.ndarray, np.datetime64]:
    """학습 = 기반 묶음의 시험 구간 앞(t < 2020) 완전한 행 + 실시간 묶음의 완전한 행. 시험 구간은 절대 넣지 않는다."""
    m = base["ok"] & ((base["part"] == "train") | (base["part"] == "val"))
    Xs, ys, ts = [base["X"][m]], [base["y"][m]], [base["t"][m]]
    if live is not None:
        if (live["part"] == "test").any():
            raise ValueError("실시간 묶음에 고정 시험 구간(2020~2025) 행이 있음")
        Xs.append(live["X"][live["ok"]]), ys.append(live["y"][live["ok"]]), ts.append(live["t"][live["ok"]])
    return np.concatenate(Xs), np.concatenate(ys), np.concatenate(ts).max()

```

- `new_blocks`: 직전 학습 뒤에 입력·정답이 모두 있는 새 블록 수(위 4개 기준).
- `training_rows`: 기반 묶음은 학습·검증 구간(t < 2020)만, 실시간 묶음에 시험 구간 행이 있으면 바로 예외.

### 2-2. parity — 서버가 같은 답을 내는가

`training/retrain.py:134-164` · [파일 보기](../training/retrain.py)

```python
def parity(model, onx: bytes, base: dict, predict_url: str | None, post=http_post) -> dict:
    """ARCH 5-3: 고정 시험 구간의 정답이 있는 실제 행 전부(결측 섞은 행 포함)로 sklearn vs ONNX vs api /predict."""
    m = (base["part"] == "test") & np.isfinite(base["y"])
    X = base["X"][m]
    n = int(m.sum())
    sk = np.asarray(model.predict(X), dtype=np.float64).reshape(-1)
    ox = np.asarray(onnx_predict(onx, X), dtype=np.float64).reshape(-1)
    res = {"rows": n, "rows_with_missing": int((~np.isfinite(X)).any(axis=1).sum()), "tol": PARITY_TOL}
    # 비교 전에 개수·유한성부터: NaN이 섞이면 max()가 NaN을 건너뛰어 통과로 보일 수 있다(Codex #82 높음)
    bad = _shape_problem({"sklearn": sk, "onnx": ox}, n)
    if bad:
        return {**res, "api": "not_checked", "passed": False, "reason": bad}
    res["sklearn_onnx_max"] = float(np.max(np.abs(sk - ox))) if n else 0.0
    if predict_url is None:
        res.update(api="skipped", passed=False, reason="api /predict 주소 없음 → 컨테이너 parity를 못 함")
        return res
    try:
        chunks = [post(predict_url, api_rows(X[i:i + PREDICT_MAX_ROWS])) for i in range(0, n, PREDICT_MAX_ROWS)]
        api = np.array([float(k) for c in chunks for k in c], dtype=np.float64)
    except (OSError, ValueError, TypeError, KeyError) as e:
        return {**res, "api": "error", "passed": False, "reason": f"api /predict 호출 실패: {e!r}"}
    bad = _shape_problem({"api": api}, n)
    if bad:
        return {**res, "api": "checked", "passed": False, "reason": bad}
    res["onnx_api_max"] = float(np.max(np.abs(ox - api))) if n else 0.0
    res["sklearn_api_max"] = float(np.max(np.abs(sk - api))) if n else 0.0
    res["api"] = "checked"
    res["passed"] = n > 0 and max(res["sklearn_onnx_max"], res["onnx_api_max"], res["sklearn_api_max"]) < PARITY_TOL
    if n == 0:
        res["reason"] = "parity 입력 행이 없음"
    return res
```

- 시험 구간의 실제 행 전부(입력 결측 섞인 행 포함)로 sklearn·ONNX·api `/predict` 세 값을 비교. 세 차이 모두 0.0001 미만이어야 통과.
- api는 실제 배포 중인 api 이미지에 후보 모델을 붙여 띄운 컨테이너(`api_container`) — "진짜 서버가 같은 답을 내는가"를 확인.
- 개수가 다르거나 NaN이 섞이면 먼저 실패 처리(NaN은 최댓값 계산에서 빠져 통과로 보일 수 있어서).

### 2-3. 재학습 워크플로 단계 조건 (#283 수정)

`.github/workflows/model.yml:96-112` · [파일 보기](../.github/workflows/model.yml)

```yaml

  train:
    needs: export
    # always(): base(bootstrap 때만)가 skipped여도 끌려 건너뛰지 않게(#282). 상태 함수가 없으면 조상 skipped에 이 job도 skipped
    if: always() && needs.export.result == 'success' && needs.export.outputs.skip == '' && github.ref == 'refs/heads/main'
    runs-on: [self-hosted, lightsail]
    timeout-minutes: 30
    permissions: {contents: read, packages: read}
    services:
      postgres:
        image: postgres:18.1-alpine  # 서버와 같은 판(pg_dump 형식)
        env:
          POSTGRES_PASSWORD: ci-only  # 이 job 안에서만 쓰고 사라지는 복원용 DB (비밀값 아님)
        ports: ["5432:5432"]
        options: >-
          --health-cmd "pg_isready -U postgres"
          --health-interval 2s --health-timeout 5s --health-retries 15
```

`.github/workflows/model.yml:186-206` · [파일 보기](../.github/workflows/model.yml)

```yaml
  promote:
    needs: [export, train]
    # always() + train 성공 명시(#282): 예전 암묵 success()가 하던 'train 실패면 승격 안 함'은 그대로
    if: always() && needs.train.result == 'success' && needs.train.outputs.outcome == 'promotable' && github.ref == 'refs/heads/main'
    runs-on: [self-hosted, lightsail]
    timeout-minutes: 15
    concurrency:
      group: lightsail-state
      cancel-in-progress: false
    steps:
      - uses: actions/checkout@v7
      - uses: actions/download-artifact@v8
        with: {name: candidate, path: cand}
      - name: 승격(5-4) → 확인 → current.json, 실패하면 되돌림
        env: {POINTER: "${{ needs.export.outputs.pointer }}"}
        run: deploy/promote.sh cand "$POINTER"

  record:
    needs: [export, train, promote]
    # train이 실패해도(outcome=error) 기록·자료 보존. export가 건너뛴 날(bootstrap 전)·train이 시작도 못 한 날은 없음
    if: always() && needs.export.result == 'success' && needs.export.outputs.skip == '' && (needs.train.result == 'success' || needs.train.result == 'failure') && github.ref == 'refs/heads/main'
```

- 단계: guard(main만) → base(처음 한 번만) → export(서버에서 재료 꺼내기) → train(학습·게이트·parity) → promote(승격) → record(기록) → alert(3일 연속 게이트 불합격이면 이슈).
- **#283 버그**: base는 처음 한 번(bootstrap)만 돌고 평소엔 건너뜀. train·promote·alert 조건에 `always()`가 없어서 GitHub가 "앞 단계가 건너뛰면 나도 건너뜀"으로 처리 → 11/21~11/23 정기 재학습이 export에서 멈추고 학습이 한 번도 안 돎 [확인 PR #283 근거 표].
- **고친 것**: 조건 앞에 `always()`를 붙이고, 승격은 `needs.train.result == 'success'`를 직접 적음 → "학습이 실패하면 승격 안 함"은 그대로.
- promote는 `lightsail-state` 그룹 — 배포·승격·롤백이 동시에 서버를 바꾸지 않음. 학습(train)도 운영 서버 러너에서 돎(GitHub 호스팅 러너는 쓰지 않음).

---

## 3. 승격·롤백

### 3-1. 승격 전 후보 확인

`deploy/promote.sh:27-50` · [파일 보기](../deploy/promote.sh)

```bash
# ---------- 후보 확인(아무것도 바꾸기 전) ----------
[ -f "$CAND/model.onnx" ] && [ -f "$CAND/model.json" ] && [ -f "$CAND/result.json" ] \
  || fail "후보 폴더에 model.onnx·model.json·result.json이 없음"
outcome="$(relget "$CAND/result.json" outcome)" || fail "result.json을 읽지 못함"
[ "$outcome" = promotable ] || fail "후보 결과가 promotable이 아님($outcome) — 승격 안 함"
v="$(relget "$CAND/model.json" version)" || fail "model.json을 읽지 못함"
name_ok "$v" && [ "$v" != none ] || fail "후보 버전 이름이 이상함: $v"
ev_to="$v"
model_hash_ok "$CAND" "$v" || fail "후보 model.onnx 해시가 model.json과 다름 — 게이트·parity를 통과한 그 파일이 아님"

# ---------- ① 상태 일치 + current.json 재확인 ----------
echo "== 상태 일치 검사"; state_check
[ "$pointer" = "$EXPECT" ] || fail "current.json($pointer)이 게이트에서 비교한 운영 모델($EXPECT)과 다름 — 그사이 바뀜, 승격 안 함"
[ "$running" != "(api 없음)" ] || fail "api가 아직 없음 — 첫 v* 태그 배포 뒤에 승격(ARCH 5-5 ①)"
[ "$v" != "$want" ] || fail "후보 버전($v)이 이미 운영 중"
# parity를 통과한 api 이미지 = 지금 서버 api 이미지일 때만(학습 중에 태그 배포로 바뀌었으면 검증 안 된 조합, Codex 4456862 P1)
tested="$(python3 -c 'import json,sys; print((json.load(open(sys.argv[1])).get("parity") or {}).get("api_image") or "")' "$CAND/model.json")" \
  || fail "model.json에서 parity api 이미지를 읽지 못함"
[ -n "$tested" ] || fail "model.json에 parity를 한 api 이미지가 없음 — 실제 이미지 parity를 거친 후보만 승격"
rel="$(current_release)"
[ -n "$rel" ] && [ -f "$rel/release.json" ] || fail "실행 중 release 기록이 없음 — api 이미지를 확인할 수 없음"
serving="$(relget "$rel/release.json" api)" || fail "$rel/release.json에서 api 이미지를 읽지 못함"
[ "$tested" = "$serving" ] || fail "이미지 바뀜 — 다시 실행: parity는 $tested, 지금 서버 api는 $serving($(basename "$rel"))"
echo "api 이미지 일치(parity = 지금 서버): $serving"
```

- 아무것도 바꾸기 전에 확인: 결과가 `promotable`인가, `model.onnx` 해시가 `model.json`과 같은가(게이트·parity를 통과한 **그 파일**인가).
- 버킷 `current.json`이 학습 때 비교한 운영 모델과 같은가 — 그사이 바뀌었으면 검증이 무의미하므로 중단.
- parity를 한 api 이미지 = 지금 서버 api 이미지인가 — 학습 중에 태그 배포로 바뀌었으면 검증 안 된 조합이라 중단.

### 3-2. 모델 바꾸기 — 승격과 롤백이 같은 함수

`deploy/lib.sh:260-284` · [파일 보기](../deploy/lib.sh)

```bash
switch_model() {  # $1 = 목표 버전(none = 모델 없음)
  local v="$1" old; old="$(envget MODEL_VERSION)"
  # 명시 입력·current.json 어디서 왔든 같은 검사(Codex #121 P1): 파일을 바꾸기 전에 거부
  [ "$v" = none ] || name_ok "$v" || fail "모델 버전 이름이 이상함: $v — 경로로 쓰지 않음"
  [ "$v" = none ] || fetch_model "$v"
  echo "== .env MODEL_VERSION: ${old:-none} → $v, api 다시 띄우기"
  envset MODEL_VERSION "$([ "$v" = none ] || echo "$v")"
  want="$v"
  if restart_api "$v" && predict_check "$v" && check_services; then
    if [ "$v" = none ] || write_pointer "$v"; then
      echo "== 끝난 뒤 세 값 확인"; state_check
      [ "$want" = "$v" ] && [ "$running" = "$v" ] && { [ "$v" = none ] || [ "$pointer" = "$v" ]; } \
        || fail "끝난 뒤 세 값이 $v로 맞지 않음 — 사람이 확인"
      log_history "$BY model ${old:-none} -> $v"
      echo "== 모델 바꾸기 성공($BY): $v"
      return 0
    fi
    echo "current.json 갱신 실패" >&2
  fi
  echo "== 실패 → .env를 ${old:-none}으로 되돌리고 api 다시 띄움(current.json은 그대로)"
  envset MODEL_VERSION "$old"
  restart_api "${old:-none}" || { log_history "$BY model -> $v failed, revert ALSO FAILED"; fail "원래 모델로 복귀도 실패 — 사람이 확인"; }
  log_history "$BY model -> $v failed, back to ${old:-none}"
  fail "모델 $v로 바꾸기 실패, ${old:-none}으로 돌아옴"
}
```

- 순서: 모델 받기(해시 확인) → `.env`의 `MODEL_VERSION` 바꿈 → api 재시작 → `/health`·`/predict`·서비스 확인 → 버킷 `current.json` 갱신.
- 끝난 뒤 세 값(`.env`, 실행 중 `/health`, `current.json`)이 모두 같은지 다시 확인.
- 하나라도 실패하면 `.env`를 원래 버전으로 되돌리고 api 재시작 → 운영 모델은 그대로 남음.
- 승격(`promote.sh`)과 모델 롤백(`rollback.sh model`)이 이 함수 하나를 씀 → 확인 절차가 같음.

### 3-3. 이미지 되돌리기

`deploy/rollback.sh:19-42` · [파일 보기](../deploy/rollback.sh)

```bash
rollback_image() {
  local dir="releases/$TARGET" prev
  [ -f "$dir/release.json" ] && [ -f "$dir/compose.yml" ] && [ -f "$dir/Caddyfile" ] \
    || fail "$dir 기록 없음(release.json·compose.yml·Caddyfile) — 이 서버에 배포된 적 있는 태그만"
  echo "== 상태 일치 검사"; state_check
  prev="$(current_release)"
  echo "== 지금 release: ${prev:-없음} → 되돌릴 release: $TARGET"
  # check_services(smoke.sh)는 image 모드에서도 내부 /predict·room 연결을 확인한다(#94, Codex P2)
  if apply_release "$dir" && check_services && verify_release "$dir"; then
    set_current_release "$dir"
    log_history "rollback image ${prev:+$(basename "$prev") }-> $TARGET"
    echo "== 이미지 되돌리기 성공: $TARGET"
    return 0
  fi
  echo "== 되돌리기 실패 → 원래 release로 복귀"
  [ -n "$prev" ] || fail "원래 release 기록이 없음 — 사람이 확인"
  # 복귀도 digest·compose를 다시 확인한다(Codex P2): 잘못된 이미지가 돌고 있으면 '돌아옴'이라 하지 않음
  if apply_release "$prev" && check_services && verify_release "$prev"; then
    log_history "rollback image -> $TARGET failed, back to $(basename "$prev")"
    fail "$TARGET로 되돌리기 실패, $(basename "$prev")로 돌아옴"
  fi
  log_history "rollback image -> $TARGET failed, back to $(basename "$prev") ALSO FAILED"
  fail "원래 release로 복귀도 실패 — 사람이 확인"
}
```

- 배포할 때마다 `releases/<태그>/`에 이미지 digest·compose 파일을 남겨 둠 → 그 기록으로 그때 묶음을 정확히 다시 띄움.
- 되돌린 뒤 서비스 확인과 digest 일치(`verify_release`)까지 봄.
- 되돌리기가 실패하면 원래 release로 다시 복귀, 그것도 실패하면 "사람이 확인"으로 job 실패.
- 수동 실행 모드 세 가지: `image`(태그) / `model`(모델 버전) / `reconcile`(어긋난 세 값을 `current.json`에 맞춤).

---

## 4. CI·CD

### 4-1. 태그가 main에 있을 때만 배포

`.github/workflows/deploy.yml:41-63` · [파일 보기](../.github/workflows/deploy.yml)

```yaml
      - name: 수동 실행은 main 대상만 (ARCH 6-1)
        if: github.event_name == 'workflow_dispatch' && github.ref != 'refs/heads/main'
        run: echo "main이 아닌 ref($GITHUB_REF)로는 배포하지 않음" && exit 1
      - name: 태그 이름 확인
        run: '[[ "$TAG" =~ ^v[0-9A-Za-z._-]+$ ]] || { echo "v* 태그가 아님: $TAG"; exit 1; }'
      - uses: actions/checkout@v7
        with: {ref: "refs/tags/${{ env.TAG }}", fetch-depth: 0}
      - name: 태그 커밋이 main에 포함됐는지
        id: sha
        run: |
          sha="$(git rev-parse HEAD)"
          git fetch -q origin main
          git merge-base --is-ancestor "$sha" origin/main || { echo "태그 $TAG($sha)가 main에 없음 → 배포 안 함"; exit 1; }
          echo "sha=$sha" >> "$GITHUB_OUTPUT"
      - name: 이번 배포에서 바뀐 것 (태그 메시지 첫 줄 → 요약)
        id: msg
        run: |
          # checkout이 주석 태그를 가벼운 태그로 덮는 경우가 있어 태그 객체를 다시 받음
          git fetch -qf origin "refs/tags/$TAG:refs/tags/$TAG"
          msg="$(git for-each-ref "refs/tags/$TAG" --format='%(contents:subject)')"
          [[ -n "$msg" ]] || msg="$(git log -1 --format=%s "$TAG") (주석 없는 태그 — 커밋 제목)"
          echo "msg=$msg" >> "$GITHUB_OUTPUT"
          { echo "## 배포 $TAG — $msg"; echo; echo "커밋: \`$(git rev-parse --short HEAD)\`"; } >> "$GITHUB_STEP_SUMMARY"
```

- `v*` 태그를 붙이면 배포가 시작되지만, 먼저 그 태그 커밋이 main에 포함됐는지 확인(`git merge-base --is-ancestor`).
- 리뷰·병합 안 된 브랜치 코드가 서버로 가는 일을 막음. 수동 실행도 main에서만.
- 이 판정은 검사 러너(`ci`)에서 하고, 실제 배포 job은 판정을 거친 뒤 운영 러너(`lightsail`)에서 돎(#278).

### 4-2. 배포 → 확인 → 실패면 자동 복귀

`deploy/deploy.sh:41-74` · [파일 보기](../deploy/deploy.sh)

```bash
ok=1
apply_release "releases/$REL" && {
  if [ "${SIMULATE_FAILURE:-0}" = 1 ]; then
    echo "== SIMULATE_FAILURE=1: 서비스별 확인을 일부러 실패시킴(자동 복귀 시연)"
    want="__simulated_failure__" check_services || ok=0
  else
    check_services || ok=0
  fi
} || ok=0

if [ "$ok" = 1 ]; then
  set_current_release "releases/$REL"   # 링크 대상은 이름만(Codex #96 P2)
  log_history "deployed $REL"
  echo "== 배포 성공: $REL"
  exit 0
fi

echo "== 배포 실패 → 자동 복귀"
# 관측소 기록(#85, Q118): 자동 복귀 한 번에 model_events 한 행(kind auto_revert, 이전 = 실패한 새 release, 대상 = 돌아간 release).
# record_event는 늘 0을 돌려준다 — 기록이 실패해도 복귀·job 결과는 그대로
why="배포 뒤 서비스별 확인 실패"; [ "${SIMULATE_FAILURE:-0}" = 1 ] && why="자동 복귀 시연(simulate_failure)"
if [ -z "$prev" ]; then
  record_event auto_revert "$REL" none no "$why — 이전 release가 없어 되돌릴 곳 없음(첫 배포)"
  fail "이전 release가 없어 되돌릴 곳이 없음(첫 배포 실패)"
fi
want="$(envget MODEL_VERSION)"; want="${want:-none}"
if apply_release "$prev" && check_services; then
  log_history "failed $REL, reverted to $(basename "$prev")"
  record_event auto_revert "$REL" "$(basename "$prev")" yes "$why → 이전 release로 자동 복귀, 서비스별 확인 통과"
  fail "$REL 배포 실패, $(basename "$prev")로 자동 복귀함"
fi
log_history "failed $REL, revert to $(basename "$prev") ALSO FAILED"
record_event auto_revert "$REL" "$(basename "$prev")" no "$why → 자동 복귀도 실패, 사람이 확인"
fail "자동 복귀도 실패 — 사람이 확인"
```

- 새 release를 적용하고 서비스별 확인(`check_services`)을 통과하면 성공.
- 실패하면 이전 release로 자동 복귀 → 다시 확인 → job은 실패로 끝남(무엇이 실패했는지 남김).
- `SIMULATE_FAILURE=1`이면 확인을 일부러 실패시켜 자동 복귀를 시연.
- 자동 복귀 결과는 관측소 기록(`record_event auto_revert`)에도 한 줄 남음.

---

## 5. 서빙 (`api/`)

### 5-1. 모델 읽기 — 없어도 서버는 뜸

`api/model.py:29-64` · [파일 보기](../api/model.py)

```python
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
```

- `MODEL_DIR/MODEL_VERSION/model.onnx`를 읽음. 없거나 깨졌거나 입력 이름이 `X`가 아니면 "모델 없음"으로 시작.
- 첫 배포는 모델 없이도 떠야 함 — 그 뒤 bootstrap 재학습으로 첫 모델을 올림.
- ONNX 스레드 1개 → 학습 쪽 parity 계산과 같은 조건. `predict`는 값을 자르지 않고 원래 값을 돌려줌(parity를 정확히 하려고).

### 5-2. `/health`·`/predict`

`api/main.py:162-195` · [파일 보기](../api/main.py)

```python
    @app.get("/health")
    def health() -> dict:
        now = clock()
        last = None
        try:
            with store.connection(database_url()) as conn:
                last = store.last_collect_success(conn)
        except Exception as e:  # DB 없음·연결 실패: api는 살아 있으므로 200, 수집 시각은 "기록 없음"
            log.warning("/health: 수집 시각을 읽지 못함: %s", e)
        if last is None:
            state = "none"
        else:
            state = "fresh" if now - last < COLLECTOR_FRESH else "stale"
        return {
            "status": "ok",
            # 배포 때 이미지 태그(v*)를 APP_VERSION으로 넣는다. 로컬은 "dev".
            "app_version": os.environ.get("APP_VERSION", "dev"),
            "model_version": version,
            "collector": {"last_success_at": fc.iso(last) if last else None, "state": state},
        }

    @app.post("/predict", summary="예측 (내부용: collector·parity·배포 확인만, 밖에서는 caddy가 막음)")
    def predict(body: PredictIn) -> dict:
        if model is None:
            raise HTTPException(503, {"code": "model_not_loaded", "model_version": model_mod.NONE})
        if not slot.acquire(timeout=predict_wait_s):
            raise HTTPException(429, {"code": "predict_busy"})
        try:
            X = np.array([[np.nan if getattr(r, f) is None else getattr(r, f) for f in model_mod.INPUT_ORDER]
                          for r in body.rows], dtype=np.float32)
            kp = model.predict(X)
        finally:
            slot.release()
        return {"model_version": version, "predictions": [{"kp": float(k)} for k in kp]}
```

- `/health`: 앱 버전·모델 버전·수집 상태(10분 안에 성공했으면 fresh). 배포·승격 확인과 세 값 비교가 이 값을 읽음.
- `/predict`: 모델이 없으면 503. 빈 입력은 NaN으로 넣음 — HGB가 결측을 스스로 처리해서 위성 자료가 끊겨도 답을 냄.
- 동시에 한 건만 계산, 5초 넘게 기다리면 429. 바깥에서는 caddy가 막고 내부(수집기·parity·배포 확인)만 씀.

---

## 6. 수집·예보 발행 (`collector/`)

### 6-1. 예보 입력 만들기와 발행

`collector/forecast/inputs.py:90-107` · [파일 보기](../collector/forecast/inputs.py)

```python
def load_inputs(conn, t: datetime) -> Inputs:
    """블록 경계 t(대상 블록 [t, t+3h))의 입력을 DB에서 만든다."""
    if block_of(t) != dialect.utc(t):
        raise ValueError(f"블록 경계가 아님: {t}")
    t = dialect.utc(t)
    cur = conn.cursor()
    cur.execute(
        dialect.q(conn, "SELECT observed_at, speed_kms, density_cc, bz_gsm_nt, bt_nt FROM observations"
                        " WHERE active = ? AND observed_at >= ? AND observed_at < ?"),
        (True, dialect.ts(conn, t - BLOCK), dialect.ts(conn, t)),
    )
    rows = [(dialect.from_db(r[0]), *r[1:]) for r in cur.fetchall()]
    means = {}
    for j, name in enumerate(SOLAR_WIND, start=1):
        per_minute = minute_values([(r[0], r[j]) for r in rows])
        means[name] = f32(block_mean(list(per_minute.values())))
    kp = _kp_prev(conn, t - 2 * BLOCK)
    return Inputs(t, **means, kp_prev=f32(kp), kp_prev_source=None if kp is None else KP_PREV_SOURCE)
```

`collector/forecast/issue.py:104-123` · [파일 보기](../collector/forecast/issue.py)

```python
def issue_once(conn, now: datetime, predict: Predict) -> Result:
    t = block_of(now)
    if now < t + ISSUE_DELAY:
        return Result("skipped", f"블록 {t:%H:%M} 경계 10분 전")
    if _already_issued(conn, t):
        return Result("skipped", f"블록 {t:%Y-%m-%d %H:%M} 이미 발행")
    inp = load_inputs(conn, t)
    if inp.kp_prev is None:
        reason = f"kp_prev_missing: SWPC Kp 없음 (블록 {t - 2 * BLOCK:%Y-%m-%dT%H:%MZ})"
        _record(conn, inp, now, "input_missing", None, None, reason)
        log.warning("예보 안 냄 — %s", reason)
        return Result("input_missing", reason, inp)
    try:
        version, kp = predict(inp.row())
    except ModelNotLoaded:
        log.warning("예보 안 냄 — 모델 없음(model_not_loaded), 블록 %s", t.isoformat())
        return Result("no_model", "model_not_loaded", inp)
    _record(conn, inp, now, "issued", version, kp, None)
    log.info("예보 발행: 블록 %s kp=%.4f 모델 %s", t.isoformat(), kp, version)
    return Result("issued", "", inp)
```

- 블록 경계 t의 10분 뒤에 발행. 예보 대상은 **지금 막 시작한 블록** [t, t+3h).
- 입력 태양풍은 직전 3시간 [t−3h, t)의 1분 값 평균. Kp는 **한 블록 전** [t−6h, t−3h) — 경계 t에서는 직전 블록 Kp가 아직 발표 전이라서.
- 한 블록 전 Kp가 없으면 예보를 내지 않고 `input_missing`으로 기록(지어내지 않음).
- 입력을 그대로 `predictions`에 저장 → 나중에 같은 입력으로 재현·채점·재학습.

### 6-2. 채점 — 예보 대 가장 좋은 정답

`collector/forecast/score.py:16-37` · [파일 보기](../collector/forecast/score.py)

```python
def score_pending(conn, now: datetime) -> int:
    """아직 짝이 없는 (발행 예보, 지금의 가장 좋은 정답)을 채점해 쌓고, 쌓은 수를 돌려준다."""
    cur = conn.cursor()
    cur.execute(
        "SELECT p.id, p.target_start, p.kp, b.id, b.kp FROM predictions p"
        " JOIN best_labels b ON b.block_start = p.target_start"
        " WHERE p.status = 'issued' AND NOT EXISTS"
        " (SELECT 1 FROM scores s WHERE s.prediction_id = p.id AND s.label_id = b.id)"
        " ORDER BY p.id"
    )
    pending = cur.fetchall()
    sql = dialect.q(conn, "INSERT INTO scores (prediction_id, prediction_status, label_id, target_start,"
                          " predicted_kp, label_kp, abs_error, scored_at) VALUES (?, 'issued', ?, ?, ?, ?, ?, ?)")
    try:
        for pid, target, pkp, lid, lkp in pending:
            cur.execute(sql, (pid, lid, dialect.ts(conn, dialect.from_db(target)), pkp, lkp,
                              abs(float(pkp) - float(lkp)), dialect.ts(conn, now)))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    return len(pending)
```

- 발행한 예보와 그 블록의 **가장 좋은 정답**(`best_labels`: 확정 > GFZ 속보 > SWPC 추정)을 짝지어 쌓음.
- 정답이 SWPC → GFZ 속보 → 확정으로 좋아지면 덮어쓰지 않고 새 짝을 추가.
- 운영 성적 기록이지 게이트가 아님. 관측소 화면의 "예보 대 실제"가 여기서 옴.

---

## 7. 화면 시간

### 7-1. 하늘 시계 — 화면 시각

`web/src/sky-clock.js:69-86` · [파일 보기](../web/src/sky-clock.js)

```js
/** 그 거리의 원궤도: 공전(별 기준)·해 한 바퀴(삭망)·달에서 본 지구 자전 주기(ms) */
export function orbitFor(distanceKm) {
  const siderealMs = 2 * Math.PI * Math.sqrt(distanceKm ** 3 / GM_EARTH_MOON) * 1000;
  const synodicMs = 1 / (1 / siderealMs - 1 / YEAR_SIDEREAL_MS);
  const earthTurnMs = 1 / (1 / EARTH_SIDEREAL_MS - 1 / siderealMs);
  return { distanceKm, siderealMs, synodicMs, earthTurnMs };
}

/** 반복 한 바퀴의 실제 길이(ms): 화면 시각이 speed배로 흐르다 해 한 바퀴만큼 되돌아감 → synodic / (speed − 1) */
export const lapMsFor = (orbit, speed) => orbit.synodicMs / (speed - 1);

/** 한 바퀴 안의 위치 0~1(서버 시각 기준이라 모두 같음) */
export const lapPhase = (serverMs, lapMs) => (((serverMs % lapMs) + lapMs) % lapMs) / lapMs;

/** 화면 시각(ms) = 지금 − 해 한 바퀴 × (1 − 바퀴 위치). 바퀴 끝 = 지금, 바퀴 안에서는 speed배로 흐름 */
export function screenTimeMs(serverMs, orbit, speed) {
  return serverMs - orbit.synodicMs * (1 - lapPhase(serverMs, lapMsFor(orbit, speed)));
}
```

- 쉼터 달은 진짜 거리의 1/5(76,880 km). 공전 주기는 케플러 법칙으로 저절로 **58.57시간**, 해 한 바퀴(이 달의 하루)는 **58.96시간**.
- 빨리 감기 95배(사람 11/22 확정): 해 한 바퀴가 화면에서 약 37분. 반복 한 바퀴 실제 길이 = 58.96시간 ÷ (95 − 1) = **37.64분**.
- 화면 시각 = 지금 − 해 한 바퀴 × (1 − 바퀴 위치) → 37.6분마다 "약 59시간 전"에서 출발해 95배로 흘러 **지금에 도착**.
- 이음매에서 정확히 해 한 바퀴만큼 되돌아가므로 해·지구 위상은 튀지 않음. 기준이 room 서버 시각이라 모두 같은 하늘을 봄.

### 7-2. 우주 날씨도 화면 시각과 같은 시각

`web/src/screen-weather.js:47-67` · [파일 보기](../web/src/screen-weather.js)

```js
/**
 * 화면 시각 screenMs의 { aurora, sea, auroraFrom, seaFrom, block } (Kp는 없으면 null).
 * from: 'actual'(관측) | 'forecast'(그 블록의 모델 예보) | 'now'(지금 예보) | null
 */
export function screenKp(obs, nowKp, screenMs) {
  const none = { aurora: null, sea: null, auroraFrom: null, seaFrom: null, block: null };
  if (obs && screenMs >= obs.toMs) {
    return nowKp === null ? none : { aurora: nowKp, sea: nowKp, auroraFrom: 'now', seaFrom: 'now', block: obs.toMs };
  }
  const b = obs?.blocks.find((x) => screenMs >= x.t && screenMs < x.t + BLOCK_MS);
  if (!b) return none;
  const aurora = b.actualKp ?? b.forecastKp;
  const sea = b.forecastKp ?? b.actualKp;
  return {
    aurora, sea,
    auroraFrom: b.actualKp !== null ? 'actual' : (b.forecastKp !== null ? 'forecast' : null),
    seaFrom: b.forecastKp !== null ? 'forecast' : (b.actualKp !== null ? 'actual' : null),
    block: b.t,
  };
}

```

- 우주 날씨(바다 분위기·오로라)는 '지금' 예보가 아니라 **화면 시각의 그 블록** 값 [확인 docs/real-vs-staged.md:55-56].
- 바다 분위기: 그 블록에 우리 모델이 냈던 예보. 모델이 예보를 내기 전(11/20 16시 UTC 이전)은 실제 관측 Kp로 대신.
- 오로라: 그 블록의 실제 관측 Kp. 정답이 아직 없는 최근 블록은 모델 예보로 대신.
- 화면 시각이 '지금' 블록에 도착하면 둘 다 지금 예보(`/forecast`).
- 자료는 `/observatory`의 최근 7일 56블록.

---

## 8. 왜 HistGradientBoosting인가

사전 실험 2 (지금 입력 정의 `kp_prev`) [확인 docs/research/dalmeong_model_spike2.md:34-41]

| 모델 | 시험 RMSE | 시험 MAE | 폭풍 RMSE | 폭풍 bias | 검증 RMSE |
|---|---|---|---|---|---|
| 지속성 | 1.101 | 0.829 | 2.151 | −1.39 | 1.044 |
| 선형회귀 | 0.841 | 0.644 | 1.945 | −1.03 | 0.783 |
| **HGB** | **0.819** | **0.631** | **1.728** | −1.27 | **0.770** |

지금 첫 모델 (Bz 좌표 변환 버그를 고친 기반 묶음, #36) [확인 metrics.json, 11절 재실행 출력과 일치]

| 모델 | 시험 RMSE | 시험 MAE | 폭풍 RMSE (409블록) | 폭풍 bias |
|---|---|---|---|---|
| 지속성 | 1.101 | 0.829 | 2.151 | −1.39 |
| **첫 모델 HGB (t<2020 학습, ONNX)** | **0.768** | **0.589** | **1.629** | **−1.11** |

- 고른 방법: 후보 설정 중 **검증 구간(2016~2019) RMSE**가 가장 낮은 것. 시험 구간은 고를 때 보지 않음 → 시험 점수가 부풀지 않음.
- HGB가 하는 일: 작은 결정 나무를 500번 이어 붙이며 앞 나무들이 틀린 만큼을 다음 나무가 고침. 값을 최대 256칸으로 묶어 빠름(7만 행도 몇 초).
- 결측 처리: 값이 비면 어느 쪽으로 보낼지까지 학습 → 위성 끊김에도 답을 냄(5-2절).
- 조합 효과: "속도가 빠르고 **그리고** Bz가 남쪽이면 Kp ↑" 같은 조합을 나무가 저절로 배움. 선형회귀는 각 입력을 따로 더하기만 함 [추론: HGB 우세의 이유].
- 딥러닝을 쓰지 않은 이유: 문서 근거 없음. [추론] 입력 5개 표 자료, 7만 행, 매일 몇 분 안에 다시 학습, 결과가 결정적이어야 게이트 비교가 흔들리지 않음.
- 한계: 폭풍 블록에서 평균 **−1.11** 낮게 예측. 폭풍 가중 학습(×4)은 bias −0.92로 줄지만 전체 RMSE가 0.029 나빠져 안 씀 [확인 spike2.md:100, 128]. 대신 G3 상한 1.70으로 더 나빠지는 것을 막음(53회 백테스트 1.620~1.638 [확인 training/reports/16_backtest_fixed_bz.md:16]).

---

## 9. 운영 성적과 폭풍 분류 지표

### 9-1. 운영 서버 실제 성적 (`/api/observatory`, 2026-11-23 04:26Z 기록, 총괄 제공)

| 항목 | 값 |
|---|---|
| 예보·정답 짝 | 20블록 (11/20 15시 ~ 11/23 00시 UTC) |
| 정답 상태 | 모두 GFZ 속보(`provisional_gfz`) — GFZ 확정은 수 주 뒤라 아직 없음 |
| RMSE | **0.80** |
| MAE | **0.59** (평균 Kp 0.6칸 틀림) |
| 평균 오차(예보 − 실제) | **−0.30** (조금 낮게 예측) |
| 기간 최대 실제 Kp | 2.67 → 잔잔한 기간, 폭풍 평가 불가 |

- 시험 구간 첫 모델(RMSE 0.768·MAE 0.589)과 비슷한 수준 [추론: 20블록이라 흔들림 큼].
- RMSE는 크게 틀린 것에 벌점이 커서 폭풍을 크게 놓치는 실수를 무겁게 봄. MAE는 설명하기 쉬움. 평균 오차는 한쪽 치우침(폭풍 과소 예측)을 드러냄.

### 9-2. 폭풍(Kp≥5) 분류 지표 — 시험 구간 2020~2025

방법: 운영과 같은 `training.train.fit`으로 기반 묶음 t<2020(71,129행) 학습 → ONNX → 시험 구간(17,222행) 예측 → 예측 ≥ 5.0이면 "폭풍 예보". 회귀 성적이 metrics.json과 같아(0.7676·1.6294) 같은 모델임을 확인 [확인].

| | 실제 폭풍 | 실제 폭풍 아님 |
|---|---|---|
| 폭풍 예보 | TP **151** | FP **65** |
| 폭풍 아님 예보 | FN **258** | TN **16,748** |

| 모델 | 정밀도 | 재현율 | F1 |
|---|---|---|---|
| **HGB (ONNX)** | **0.699** | **0.369** | **0.483** |
| 지속성(참고) | 0.376 | 0.374 | 0.375 |

- 폭풍이라 하면 10번 중 7번 맞음(정밀도). 실제 폭풍 409블록 중 37%만 미리 잡음(재현율).
- 폭풍 블록 평균: 실제 5.79, 예측 4.68 → 평균 오차 −1.11과 같은 이야기.

---

## 10. 질의응답 대비 — 짧은 답

- **새 데이터가 없으면?** 새 블록 4개 미만이면 학습 안 함(`no_new_samples`), 운영 모델 유지 — 2-1절.
- **새 모델이 더 나쁘면?** 게이트 불합격(`gate_failed`) → 승격 단계가 돌지 않음, 3일 연속이면 이슈 자동 생성 — 1-3·2-3절.
- **재학습이 정말 돌았나?** 11/21~23은 단계 조건 버그(#283)로 학습이 건너뛰어졌고 11/23 수정. 이제 매일 train·record가 돎 — 2-3절.
- **시험 자료를 학습에 쓰면?** 실시간 묶음에 시험 구간 행이 있으면 바로 예외 — 2-1절.
- **서버가 정말 같은 답을 내나?** 실제 api 이미지에 후보를 붙여 `/predict`까지 비교, 차이 < 0.0001 — 2-2절.
- **승격 도중 실패하면?** `.env`를 원래 모델로 되돌리고 api 재시작 — 3-2절.
- **배포가 실패하면?** 이전 release로 자동 복귀, `SIMULATE_FAILURE=1`로 시연 — 4-2절.
- **사람이 직접 되돌리려면?** `rollback.yml` 수동 실행: `image` / `model` / `reconcile` — 3-3절.
- **브랜치 코드가 서버로 가나?** 아니오. 태그 커밋이 main에 있어야 배포 — 4-1절.
- **모델 없이 처음 배포하면?** api는 모델 없이 뜨고 `/predict` 503, bootstrap으로 첫 모델 — 5-1절.
- **입력 Kp가 늦게 오면?** 예보를 내지 않고 `input_missing` 기록 — 6-1절.
- **폭풍을 왜 못 맞히나?** 폭풍은 시험 구간의 약 2.4%(409/17,222)로 드묾, 평균 −1.11 — 8·9절.
- **화면의 우주 날씨는 지금 것인가?** 화면 시각의 그 블록 값. 화면이 '지금'에 도착하면 지금 예보 — 7-2절.
- **화면 하늘은 진짜인가?** 해·행성·지구 위상은 화면 시각의 실제 천체력, 달 거리(1/5)와 배율(95배)은 연출 — 7-1절.

---

## 11. 계산 기록 (9-2절)
- 스크립트: 저장소 밖(scratchpad) `storm_cls.py` — `training.train`의 `fit`·`to_onnx`·`onnx_predict`·`scores`와 `rules`를 그대로 import
- 명령: `PYTHONPATH=. OMP_NUM_THREADS=2 uv run --group train python storm_cls.py ../jsc-mp5-113/artifacts/base/features_targets.csv`
- 기반 묶음 sha256 `a30471a9…d0b9` = `training/base_manifest.json` [확인]
- 출력 전체:
```
train_rows 71129 test_rows 17222 fit_seconds 53.66
regression {'rows': 17222, 'rmse': 0.7676, 'mae': 0.5894, 'storm_blocks': 409, 'storm_rmse': 1.6294, 'storm_bias': -1.1112}
HGB(ONNX): storm_blocks(actual) 409 predicted_storm 216 | TP 151 FP 65 FN 258 TN 16748 | precision 0.699 recall 0.369 F1 0.483
HGB(sklearn): storm_blocks(actual) 409 predicted_storm 216 | TP 151 FP 65 FN 258 TN 16748 | precision 0.699 recall 0.369 F1 0.483
persistence: storm_blocks(actual) 409 predicted_storm 407 | TP 153 FP 254 FN 256 TN 16559 | precision 0.376 recall 0.374 F1 0.375
storm blocks: mean actual 5.792 mean predicted 4.681 max predicted overall 8.178
```
- 이 PC(스레드 2)에서 학습 53.7초. README의 "약 2초"는 euclid 서버·스레드 4 기준.

## 12. 미확인
- 고친 기반 묶음에서 선형회귀 성적(사전 실험 2는 Bz 버그 묶음)
- 딥러닝을 고르지 않은 이유의 문서 근거(8절은 [추론])
- 운영 중인 모델 버전 자체의 폭풍 분류 지표(9-2절은 같은 방식으로 다시 학습한 모델)
- 실시간 구간의 GFZ 확정값 비교 — 확정 발표 전
- #283 수정 뒤 재학습 결과 — 수동 실행 45132057808 이 문서 쓸 때 대기 중, 첫 정기 실행은 11/24 03:40 KST
