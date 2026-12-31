# training

학습·검증(게이트·parity)·ONNX 변환 (ARCHITECTURE 5절). 의존성은 `uv sync --group train`.

## 기반 묶음 → 첫 모델 (#16)
```
uv run --group train python -m training.fetch_base incoming/base_raw                 # 원자료 약 31MB (커밋 안 함)
uv run --group train python -m training.build_base incoming/base_raw artifacts/base \
    --expect training/base_manifest.json                                             # 약 15초, 해시가 다르면 실패
OMP_NUM_THREADS=4 uv run --group train python -m training.train \
    artifacts/base/features_targets.csv artifacts/first                              # 약 2초
```

| 파일 | 하는 일 |
|---|---|
| `rules.py` | 고정 규칙: 묶음 범위, 분할(학습 ~2015 / 검증 2016~2019 / 시험 2020~2025), 폭풍 Kp ≥ 5.0, 입력 순서, 지속성 기준선 |
| `fetch_base.py` | AMDA OMNI 시간값(1995~2025) + GFZ Kp를 받고, 받은 파일 sha256을 `sources.json`에 남김 |
| `build_base.py` | 예보 시각 t마다 [t−3h,t) 태양풍 평균(v, n, Bz GSM, Bt) + 한 블록 전 Kp [t−6h,t−3h) → 목표 [t,t+3h) Kp |
| `train.py` | float32로 HGB 학습 → ONNX, 지속성과 비교, sklearn·ONNX 일치 확인, `metrics.json`·`split.json`·`model.onnx` |
| `eda.py` | 데이터 이해(#54): 결측·분포·상관·시차·연도별 드리프트·순열 중요도 그림 8장 → `reports/eda.md`. `uv run --group train --group eda python -m training.eda artifacts/base/features_targets.csv incoming/base_raw training/reports` (약 40초) |
| `igrf/igrf14coeffs.txt` | GSE→GSM 회전용 IGRF-14 계수(NOAA NCEI, sha256 고정). geopack이 import 때 받는 계수 대신 이것만 쓴다(네트워크 없음) |
| `compare.py` | 같은 조건 모델 비교 실험(#321): 기준선·선형·HGB·RF·ET·MLP → `reports/17_model_compare.md`. 운영과 무관, 약 4분 |
| `reports/` | 재측정·백테스트 결과 (스파이크 코드는 넣지 않음) |
| `base_manifest.json` | 묶음 식별값: `features_targets.csv`의 sha256, 행 수, 결측 수, 원자료 해시 |

- 결측: 태양풍 변수마다 블록 안 유효 시간값이 2개 미만이면 결측. 학습·평가는 입력 5개와 정답이 모두 있는 행만.
- 고정 폭풍 세트: 시험 구간에서 정답 Kp ≥ 5인 블록 **전부**(417개)를 먼저 고정하고, 입력 결측으로 평가에서 뺀 블록(8개)은 `metrics.json`의 `storm_set.excluded`에 따로 남긴다. 폭풍 RMSE와 "400개 이상" 조건은 평가 가능한 블록(409개) 기준.
- GFZ Kp 파일은 매일 갱신되어 원자료 해시는 받을 때마다 달라진다. 묶음(2025년까지, 모두 확정값)의 해시가 같으면 같은 묶음이다.
- ONNX 파일 해시는 같은 자료로 다시 변환해도 달라진다(예측값은 같다). 승격은 파일 해시로 하므로, 검증한 그 파일을 올린다.
## 매일 재학습·승격 (#23, `.github/workflows/model.yml`)
| 파일 | 하는 일 |
|---|---|
| `export.py` | DB → `live.csv`(기반 묶음과 같은 형식). GitHub 러너가 서버 DB 스냅샷을 복원해 돌린다 |
| `retrain.py` | 새 표본 4블록 → 학습 → 같은 시험 행 평가(`eval.json`) → 게이트(`gate.py` 그대로) → 실제 api 이미지로 parity → `model.json`. 결과는 `result.json`의 `outcome` |
| `history.py` | 버킷 `retrain/history.jsonl` 한 줄 기록, 게이트 연속 불합격 일수(retrain만, 날짜별, 새 표본 부족·게이트 오류·누락은 세지 않음) |
| `deploy/model_export.sh`·`promote.sh`·`model_record.sh` | 서버 쪽(self-hosted): 내보내기·bootstrap 기반 묶음 업로드, 5-4 승격, 기록 |

- 출처 표기: AMDA(CDPP), OMNI(J.H. King, N.E. Papitashvili, NASA/GSFC), GFZ Kp (CC BY 4.0, Matzka et al. 2021).
