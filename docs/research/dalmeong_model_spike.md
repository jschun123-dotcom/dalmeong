# MP5 스파이크 보고서: 우주 날씨 Kp 3시간 예측 가능성

- 실행일: 2026-11-18~19 (KST). 작업 폴더: `~/mp5-spike` (git 아님). `~/Projects/jsc-mp5`는 건드리지 않음.
- 표기: **[확인]** = 공식 페이지나 받은 파일로 직접 확인함 / **[추론]** = 확인하지 않은 판단 / **미확인** = 확인하지 못함
- 내려받은 양: 데이터 약 37 MB (`data/`). venv 328 MB(PyPI 패키지).

---

## 1. 과거 데이터 확인

### 1-1. NASA SPDF / OMNIWeb 직접 접속: **안 됨** [확인]

```
curl -sS -I -m 30 https://spdf.gsfc.nasa.gov/pub/data/omni/low_res_omni/
  -> curl: (7) Failed to connect to spdf.gsfc.nasa.gov port 443 after 240 ms
```

| 호스트 | IP | 결과 |
|---|---|---|
| spdf.gsfc.nasa.gov (https, http, ftp) | 169.154.154.63 | 연결 거부 |
| nssdcftp.gsfc.nasa.gov | 169.154.154.63 | 연결 거부 |
| cdaweb.gsfc.nasa.gov | 169.154.154.65 | 연결 거부 |
| omniweb.gsfc.nasa.gov | 169.154.154.73 | 연결 거부 |
| kauai.ccmc.gsfc.nasa.gov | 169.154.198.44 | 연결 거부 |
| nssdc.gsfc.nasa.gov, ccmc.gsfc.nasa.gov, www.nasa.gov | – | 200 OK |

- 거부되는 것은 SPDF 계열 호스트(169.154.154.x)뿐이다. 별도로 쓴 웹 가져오기 도구(다른 경로)에서도 `ECONNREFUSED 169.154.154.63:443`이 나왔다. [확인]
- 이 컴퓨터만의 문제라기보다 서버 쪽 차단(지역이나 IP 대역)일 가능성이 높다. [추론]
- 그래서 `omni2.text`(열 정의), `omni2_all_years.dat`의 크기와 날짜, OMNIWeb의 인용 규정 페이지는 **미확인**이다.

### 1-2. 대체 경로: CDPP **AMDA HAPI 서버** (프랑스 IRAP/CNES) — **받음** [확인]

- 엔드포인트: `https://amda.irap.omp.eu/service/hapi` (HAPI 2.0, 인증 없음)
- 데이터셋 `omni-hour-all`: "Hourly averaged, Provider: CDAWeb"
  - 기간: `startDate 1970-01-01`, HAPI 기준 `stopDate 2026-10-16T14:00Z`
  - AMDA 트리 XML의 표기: `dataStop 2026-10-30`, `lastUpdate 2026-11-09`
- 원천은 CDAWeb의 OMNI2 시간별 자료(omni2_h0_mrg1hr)이다. AMDA가 이를 다시 배포한다. [확인: 메타데이터의 Provider 표기]

받은 방법(연도별, 1995~2026):
```
curl "https://amda.irap.omp.eu/service/hapi/data?id=omni-hour-all&time.min=${y}-01-01T00:00:00Z&time.max=$((y+1))-01-01T00:00:00Z&parameters=omni_imf_mag,omni_imf,omni_sw_n,omni_sw_v,omni_kp"
```
- 크기: 연도별 CSV 약 460 KB, 32개 파일 합계 15 MB. 278,679개 시간 행.
- 속도: 1년에 약 1분. 전체가 약 30분 걸렸다.
- 주의 1: `time.max`가 stopDate를 넘으면 `HAPI 1405: time outside valid range`가 나고 빈 JSON이 온다. 2026년은 stopDate까지로 다시 받았다.
- 주의 2: `time.max` 시각의 행도 들어온다(끝값 포함). 겹치는 행은 중복 제거로 처리했다.

열 정의 (`data/amda_omni_hour_info.json`, `data/amda_tree.xml`) [확인]:

| AMDA 파라미터 | 이름 / 단위 | 비고 |
|---|---|---|
| `omni_imf_mag` | \|b\|, nT | 자기장 크기의 평균 (OMNI의 "F"에 해당) → Bt로 사용 |
| `omni_imf` (3성분) | **b_gse**, nT | **GSE만 제공. GSM 성분은 이 데이터셋에 없음** |
| `omni_sw_n` | sw density, cm⁻³ | |
| `omni_sw_v` | sw v_bulk, km/s | |
| `omni_kp` | Kp index | 정수 코드: 0, 3, 7, 10, 13, 17, …. 설명문: "0+ to 3, 1- to 7, 1 to 10, 1+ to 13 …" (원본 OMNI의 10×Kp 표기) |
| 결측값 | `-1e31` | 모든 실수 열에 공통 |

- 결측 개수(1995~2026, 시간 행 기준): F 1113, B 1243, n 6935, v 1875, Kp 0 [확인]
- 결측 표시가 아닌데 999 이상인 값: v에 58개 있다. 2003년 할로윈 폭풍처럼 실제로 빠른 태양풍이다. [추론]

OMNI2 원본 `.dat` 형식(열 번호, 결측 표기 `999.9` 등)은 **미확인**이다. 공식 페이지에 접속하지 못했다.

**GSE→GSM 변환**: `geopack`(IGRF 사용) 라이브러리로 시간마다 변환했다. 변환이 맞는지는 SWPC 실시간 자료로 검증했다. SWPC JSON에는 같은 시각의 GSE 값과 GSM 값이 함께 들어 있다.
```
.venv/bin/python -I scripts/check_gsm.py data/swpc/rtsw_mag_1m.json
-> n=209  |dBy| max=0.207 mean=0.022  |dBz| max=0.213 mean=0.025 nT
```
SWPC 값이 0.01 nT 단위로 반올림되어 있어서, 이 정도 차이면 일치한다고 본다. [확인: 숫자 / 추론: 반올림 해석]

### 1-3. Kp 대조: OMNI Kp와 GFZ Kp [확인]

- GFZ 파일: `https://kp.gfz.de/app/files/Kp_ap_since_1932.txt` (16.6 MB)
  - 헤더 표기: `LICENSE: CC BY 4.0`, 인용 문헌 Matzka et al. 2021 (doi:10.1029/2020SW002641), 데이터 DOI 10.5880/Kp.0001
  - 결측 `-1.000`. 확정 여부 플래그 D(1=확정, 0=잠정)가 있다.
- 받은 시점의 GFZ 상태: 마지막 행 2026-11-17 21:00. 잠정값(D=0)은 2026-11-01부터.
- 3시간 블록 92,893개 비교 결과:
  - **일치율 99.876%**, 불일치 115개 블록
  - 연도별 불일치: 1996년 4, 1997년 2, 2006년 50, 2026년 59
  - 2026년 불일치는 OMNI 쪽에 들어간 Kp가 GFZ 확정값으로 아직 갱신되지 않은 것으로 보인다. [추론]
  - 따라서 Kp의 기준값(학습 목표)은 GFZ에서 직접 받는 편이 깔끔하다. [추론]

### 1-4. 갱신 지연, 이용 조건

- 갱신 지연(받은 시점 2026-11-19 기준) [확인]:
  - AMDA HAPI의 OMNI 시간별 자료: Kp 마지막 유효 시각 2026-10-16 12:00, 태양풍 마지막 유효 시각 2026-10-14 21:00 → **약 5주 늦음**
  - GFZ Kp: 약 1일 늦음
- 공식 OMNI 갱신 주기와 OMNI 원본 대비 AMDA의 추가 지연: **미확인**
- 이용 조건 [확인: catalog.data.gov/dataset/omni-hourly-data-set]
  - License `https://www.usa.gov/government-works`, Access Level public
  - Publisher SPDF, DOI 10.48322/1shr-ht18
  - "Dataset Last Updated: November 05, 2026"
- OMNIWeb 공식 인용 문구(King & Papitashvili 2005로 알려짐): 페이지에 접속하지 못해 **미확인**
- AMDA 서비스 자체의 이용·인용 조건: **미확인** (확인 안 함)
- OMNI 시간별 값이 지구 활모양 충격파 앞(bow shock nose)까지 시간 이동된 값인지: 일반적으로 그렇다고 알려져 있으나 **미확인**
- NOAA NCEI: SWPC 페이지에 따르면 ACE(1998-02-16~)와 DSCOVR(2016-07-27~) 원자료 보관소가 있다. [확인: spaceweather.gov 문구] 시간 단위로 정리된 OMNI 같은 병합 자료인지는 **미확인**이다. 1분 단위 원자료라서 직접 3시간 평균을 만들어야 할 것으로 본다. [추론]

---

## 2. 모델 시험

### 2-1. 데이터셋 구성
```
.venv/bin/python -I scripts/build_dataset.py data/amda data/gfz/Kp_ap_since_1932.txt out/dataset_3h.csv   # 13.7초 (GSE->GSM 12초 포함)
.venv/bin/python -I scripts/train_eval.py out/dataset_3h.csv out                                          # 9.2초 (벽시계 기준)
.venv/bin/python -I scripts/onnx_parity.py out/dataset_3h.csv
```
- 3시간 블록: [00, 03), [03, 06), … (UTC). Kp 블록과 경계가 같다.
  - 태양풍 값은 블록 평균이다. 블록 안에 유효한 시간이 1개 이하면 결측으로 둔다.
- **정의**
  - 예측 시각 t(블록 경계)의 입력 = 직전 블록 [t−3h, t)의 평균 v, n, Bz(GSM), Bt(=F)와, 같은 블록의 Kp(`kp_now`)
  - 목표 = 다음 블록 [t, t+3h)의 Kp. 이 블록은 t+3h에 끝난다.
  - 지속성 기준선: 목표 = `kp_now`
- Kp 코드 변환: `kp = round(code/10*3)/3` (예: 3 → 1/3, 7 → 2/3)
- 입력이 모두 있는 행만 쓴다(complete case). 전체 92,893행 중 90,523행이 해당한다.
- 기간 분할(시간 순서로 나누고 섞지 않음; 2026년은 쓰지 않음):

| 구간 | 기간 | 행 수 | 폭풍 블록(목표 Kp ≥ 5.0) |
|---|---|---|---|
| 학습 | 1995~2015 | 59,479 | 1,826 |
| 검증 | 2016~2019 | 11,652 | 197 |
| 시험 | 2020~2025 | 17,222 | 409 |

- 폭풍 기준 "Kp ≥ 5"는 5.0 이상으로 잡았다. 5−(4.67)은 포함하지 않는다.
- 데이터가 작아서 기간을 줄일 필요가 없었다.

### 2-2. 결과 (`out/results.json`, `out/train_log.txt`)

| 모델 | 학습 시간 | 시험 RMSE | 시험 MAE | 폭풍 RMSE | 폭풍 MAE | 검증 RMSE |
|---|---|---|---|---|---|---|
| 지속성 (Kp 유지) | 0 | 0.863 | 0.644 | **1.446** | **1.117** | 0.833 |
| 선형회귀 | 0.01초 | 0.769 | 0.591 | 1.621 | 1.304 | 0.729 |
| HistGradientBoosting | 2.0초 | **0.760** | **0.585** | 1.554 | 1.231 | **0.721** |

- HGB 설정은 검증 RMSE로 골랐다. 3가지 중 `lr=0.05, max_iter=500, max_leaf_nodes=15, l2=1.0`이 가장 좋았다.
  - 나머지 두 설정의 검증 RMSE: 0.7234, 0.7241. 학습 시간: 1.6초, 3.9초.
- 선형회귀 계수: v 0.0033, n 0.0357, Bz −0.0575, Bt 0.0815, kp_now 0.512, 절편 −1.20
- 학습 환경: M 시리즈 Mac, 26코어 사용.

**읽을 점** [숫자는 확인, 해석은 추론]

- 전체 구간에서는 두 모델 모두 지속성보다 낫다. RMSE가 약 11~12% 줄었다.
- **폭풍 구간(Kp ≥ 5)에서는 두 모델 모두 지속성보다 나쁘다.**
  - 평균 쪽으로 끌려가는 회귀 효과로 보인다. 폭풍이 시작되거나 이어지는 블록에서 예측을 낮게 잡는다.
  - 오로라 연출에 중요한 구간이 바로 이 폭풍 구간이다.
- 그래서 검증 게이트를 "전체 RMSE"만으로 정하면, 폭풍 성능이 나빠진 모델도 통과할 수 있다. 폭풍 구간 지표를 따로 게이트에 넣을지 판단이 필요하다.
- 폭풍 표본이 적다. 검증 구간 197개, 시험 구간 409개이고, 이것도 소수의 폭풍 사건에 몰려 있다.
- 이 기준으로 재학습할 때마다 게이트를 판정하면, 게이트 결과가 불안정할 수 있다.

### 2-3. ONNX 변환과 parity [확인]

1. **처음에는 변환 실패.** sklearn 1.9.1 / skl2onnx 1.20.0 / onnx 1.23.2 / **protobuf 7.36.2** 조합이었다.
   `ValueError: Unable to create node 'TreeEnsembleRegressor' … Field onnx.AttributeProto.ints: Expected an int, got a boolean.`
   - onnx(1.17~1.19), sklearn(1.6~1.8), numpy 2.2, skl2onnx 1.19.1로 바꿔 봐도 같았다.
   - **protobuf를 6.33.0으로 고정하니 해결됐다.** (protobuf 5.x는 onnx와 메이저 버전이 맞지 않아 쓸 수 없다.)
   - 고정한 버전 목록: `out/requirements_frozen.txt`
2. **일반 float64 데이터로 학습한 HGB**: ONNX(float32 입력)와 sklearn 예측의 최대 차이 **0.26**(Kp 단위)이다. 시험 17,222행 중 3,812행에서 차이가 1e-4를 넘는다.
   - 원인: ONNX 트리는 분기 기준값을 float32로 비교한다. Kp는 1/3 단위 값이라, 입력값이 기준값 바로 옆에 많이 몰려 있다. [추론]
3. **학습 데이터를 float32로 바꿨다가 다시 float64로 되돌린 뒤 학습한 HGB**: 최대 차이 **2.9e-6**, 1e-4를 넘는 행 0개
   - 입력 일부를 NaN으로 넣어도 최대 차이 2.9e-6
   - 시험 RMSE는 0.7602로 거의 같다.
   - 따라서 학습 단계에서 float32로 바꿔 두면 parity 게이트를 통과할 수 있다.
4. ONNX 파일 크기: 547 KB (`out/hgb.onnx`). 변환 시간: 0.03초
   - 주의: 이 파일은 2번의 float64 학습 모델이다. parity가 맞는 3번 모델은 저장하지 않았다.

---

## 3. 실시간 자료(NOAA SWPC)와의 대응

받은 파일: `data/swpc/rtsw_wind_1m.json`(4,184행), `rtsw_mag_1m.json`(4,168행), `kp.json`

| 모델 입력 | OMNI(AMDA) | SWPC RTSW JSON | 대조 |
|---|---|---|---|
| 속도 | `omni_sw_v` km/s (bulk) | `proton_speed` | JSON에 단위 표기 없음. 값(중앙값 374)으로 보아 km/s [추론] |
| 밀도 | `omni_sw_n` cm⁻³ | `proton_density` | 단위 표기 없음, cm⁻³로 보임 [추론]. OMNI 밀도와 같은 기기 보정인지는 **미확인** |
| Bz | GSE만 있음 → geopack으로 GSM 변환 | `bz_gsm` (`bz_gse`도 있음) | GSM 일치를 숫자로 확인함(§1-2, 최대 0.21 nT) [확인] |
| Bt | `omni_imf_mag` = 크기의 평균 | `bt` | 같은 행의 \|B_gsm 벡터\|와 최대 2.6 nT 차이 → bt는 벡터 크기가 아니라 고해상도 크기의 평균으로 보임(OMNI F와 같은 개념) [추론] |
| Kp(입력, 목표) | GFZ 확정값(OMNI 경유) | `noaa-planetary-k-index.json` `Kp` 1/3 단위(예: 3.33), 3시간 간격, 최근 7일 | SWPC 페이지 표기 "Estimated 3-hour Planetary Kp" → **추정값**이고 GFZ 확정값과 다를 수 있다 [확인: 문구 / 차이 크기는 미확인] |

- **위치와 시간 이동**
  - SWPC 페이지 표기: "any spacecraft located upwind of Earth, typically … L1" [확인]
  - JSON 값을 지구 쪽으로 시간 이동했다는 언급은 페이지에 없었다(**미확인**). L1 값으로 보고 쓰는 것이 안전하다. [추론]
  - OMNI는 bow shock 쪽으로 시간 이동된 값으로 알려져 있다(**미확인**).
  - 그래서 실시간 3시간 평균은 OMNI와 30~60분쯤 위상이 어긋날 수 있다. [추론]
- **관측 위성**
  - 받은 시점 JSON의 source: ACE, IMAP, SOLAR1. `active=true`인 것은 **SOLAR1**뿐 [확인]
  - 페이지 표기: "SOLAR-1 and IMAP I-ALiRT will replace legacy measurements from ACE and DSCOVR" [확인]
  - 학습한 과거 OMNI에는 SOLAR-1 자료가 거의 없거나 전혀 없다. 실시간 입력의 분포가 달라질 위험이 있다. [추론]
  - 실시간으로 쓸 때는 `active=true` 행만 골라야 한다.
- **결측과 품질 표시**: `overall_quality`, `max_*_flag` 필드가 있다. 필드 정의는 **미확인**.
- **실시간 운영과 학습의 정의 차이** [추론]
  - 학습에서 `kp_now`는 GFZ 확정값이다. 실시간에는 SWPC 추정값만 쓸 수 있다.
  - 학습과 서비스 사이의 이 차이가 지속성 기준선과 모델 성능을 모두 바꿀 수 있다.

---

## 파일
- `scripts/check_gsm.py`, `scripts/build_dataset.py`, `scripts/train_eval.py`, `scripts/onnx_parity.py`
- `data/amda/omni_hour_YYYY.csv`, `data/amda_omni_hour_info.json`, `data/amda_tree.xml`, `data/gfz/Kp_ap_since_1932.txt`, `data/swpc/*.json`
- `out/dataset_3h.csv`, `out/results.json`, `out/hgb.onnx`, `out/*_log.txt`, `out/requirements_frozen.txt`
