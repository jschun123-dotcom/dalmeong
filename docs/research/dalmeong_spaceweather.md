# 조사 5 — 달멍 모델용 우주 날씨 데이터

- 조사일: 2026-11-18 (EUCLID 조사 세션). 읽고 정리만 했으며 판단은 사람이 한다.
- 근거: 직접 연 페이지와 내려받은 파일만 적었다. 확인하지 못한 것은 **미확인**으로 표시했다.
- 1번 항목은 이 세션이 직접 확인했다. 2·3번과 4~6번은 서브에이전트 두 개가 WebFetch로 연 페이지를 근거로 보고한 내용이다.
- 샘플 파일 위치: `<임시 폴더>/mp5-data/spaceweather/` (저장소 밖). 파일은 `python -I`로만 읽었다.
- **접속 제약:** 이 PC에서는 NASA GSFC 서버(spdf.gsfc.nasa.gov, omniweb.gsfc.nasa.gov)에 연결이 거부됐다. OMNI 관련 사실은 전부 미확인이다(2번 참고).

---

## 1. 실시간 데이터 (NOAA SWPC)

기본 주소: `https://services.swpc.noaa.gov/`. 2026-11-18 14:20 UTC 무렵에 받았다.

### 1-1. 받은 주소와 실제 필드

| 주소 (services.swpc.noaa.gov 아래) | 내용 | 확인한 필드와 값 예시 |
|---|---|---|
| `json/rtsw/rtsw_wind_1m.json` (약 3.1MB) | 태양풍 플라스마, 1분 간격, **최근 약 24시간** | `time_tag, active, source, proton_speed, proton_density, proton_temperature, proton_v{x,y,z}_{gse,gsm}, alpha_*`, 품질 플래그(`max_*_flag`, `overall_quality`). 예: `2026-11-18T14:19:00, active=true, source=SOLAR1, speed 389.5, density 3.78, temp 273183` |
| `json/rtsw/rtsw_mag_1m.json` (약 1.8MB) | 행성간 자기장(IMF), 1분 간격, 최근 약 24시간 | `bt, bx/by/bz_gse, bx/by/bz_gsm, theta/phi`, 품질 플래그. 예: `bt 6.43, bz_gsm -5.24` |
| `json/rtsw/rtsw_ephemerides_1h.json` | 위성 위치, 1시간 간격 | GCI·GSE·GSM 좌표 |
| `products/summary/solar-wind-speed.json`, `solar-wind-mag-field.json` | 현재값 1개 | `{"proton_speed":397, "time_tag":"2026-11-18T14:17:00Z"}`, `{"bt":7,"bz_gsm":-4,...}` |
| `products/noaa-planetary-k-index.json` | 관측 Kp, 3시간 간격, 약 7일치(60행) | `time_tag, Kp, a_running, station_count`. 예: `2026-11-18T09:00:00, Kp 2.33, station_count 8` |
| `products/noaa-planetary-k-index-forecast.json` | 지난 관측 + 앞으로 약 3일 예보, 3시간 간격(81행) | `time_tag, kp, observed("observed"/"predicted"), noaa_scale` |
| `json/planetary_k_index_1m.json` | 1분 간격 추정 Kp, 약 6시간치(358행) | `time_tag, kp_index(정수), estimated_kp(소수), kp("2M" 같은 문자열)` |
| `json/ovation_aurora_latest.json` (약 0.9MB) | OVATION 오로라 확률 지도 | `Observation Time, Forecast Time(약 1시간 뒤), coordinates=[경도, 위도, 오로라값]` 격자 |
| `text/3-day-forecast.txt` | 예보관 3일 예보(텍스트) | 날짜별 3시간 구간 Kp 표(예: `12-15UT 4.67 (G1)`)와 근거 문장 |

### 1-2. 주의할 점

- **경로가 바뀌었다.** 예전에 널리 쓰던 `products/solar-wind/plasma-1-day.json`, `mag-1-day.json`, `plasma-7-day.json`은 모두 **404**였다. `/products/` 디렉터리 목록에도 `solar-wind/`가 없었다.
  - 현재 태양풍은 `json/rtsw/`에 있다.
  - 서브에이전트는 같은 디렉터리 목록에서 403을 받았다고 보고했다. 이 세션에서는 목록이 열렸다.
- **위성 세 개가 섞여 있다.** rtsw 파일에는 `SOLAR1`, `IMAP`, `ACE` 행이 함께 들어 있다.
  - 받은 시점에는 `active=true`가 SOLAR1뿐이었다(1430행). 나머지 두 위성은 각각 약 1300~1430행이었다.
  - SWPC 페이지 설명: "Only one spacecraft can be 'active': true at any given time". active는 예보관이 고른 주 위성을 뜻하고, 데이터 품질을 뜻하지는 않는다.
  - 같은 페이지는 SOLAR-1과 IMAP이 2026년부터 ACE와 DSCOVR를 대체한다고 적었다. 받은 파일에는 DSCOVR 행이 없었다.
  - 출처: https://www.spaceweather.gov/products/real-time-solar-wind
- **결측이 있다.** active 행 가운데 `proton_speed`가 null인 행이 9개 있었다(mag는 0개).
- **보관 기간이 짧다.** rtsw 파일은 최근 약 24시간만 담는다. SWPC 페이지도 "last 24 hours ... static JSON files"라고 적었다. 오래된 자료는 NOAA NCEI 아카이브에 있다고 안내한다.
  - 따라서 학습 데이터를 계속 쌓으려면 우리 쪽에서 주기적으로 받아 저장해야 한다(추론).
- **갱신 주기:**
  - 태양풍: 1분 간격 자료. 가장 최근 행이 받은 시각보다 약 1~3분 앞이었다.
  - 공식 지연 시간은 미확인이다. SWPC 페이지에 수치가 없다.
  - L1에서 지구까지 태양풍이 오는 시간(선행 시간)도 SWPC 페이지에서는 미확인이다.
- **관측 Kp는 구간이 끝난 뒤에 나온다.** 14:20 UTC에 받았을 때 마지막 행은 09:00 구간(09–12 UT)이었다.
  - SWPC 추정 Kp는 관측소 8곳(Sitka, Meanook, Ottawa, Fredericksburg, Hartland, Wingst, Niemegk, Canberra)으로 계산한다.
  - 공식 Kp(GFZ)는 관측소 13곳을 쓴다.
  - 출처: https://www.spaceweather.gov/products/planetary-k-index
- **이용 조건:**
  - SWPC 자체 이용 약관 페이지는 찾지 못했다(`/disclaimers`는 404). 데이터 접근 페이지(https://www.spaceweather.gov/content/data-access)에도 약관이나 호출 제한이 없었다.
  - NWS 면책 페이지(https://www.weather.gov/disclaimer):
    - 공개 영역이며 "any lawful purpose"로 쓸 수 있다.
    - NOAA/NWS가 보증하거나 제휴한 것처럼 보이게 하면 안 된다.
    - 필요한 자료만 요청하고, 실패하면 1분 간격으로 다시 시도한다.
    - 과도하게 요청하면 IP가 차단될 수 있다.
  - AWS Open Data 등록 페이지(https://registry.opendata.aws/noaa-space-weather):
    - "open to the public and can be used as desired"이며, 변경하지 않은 데이터에는 출처 표기를 요청한다.
    - S3 버킷 `noaa-swpc-pds`(us-east-1)는 서명 없이 읽을 수 있다. 버킷 내용은 직접 보지 않았다(미확인).

---

## 2. 학습용 과거 데이터

### GFZ Potsdam Kp (공식 Kp)

- 주소: https://kp.gfz.de/en/data. 예전 주소 kp.gfz-potsdam.de는 여기로 이동한다.
- 라이선스: **CC BY 4.0**.
  - JSON 응답의 `meta`에 `{"license":"CC BY 4.0","source":"GFZ Potsdam"}`이 들어 있다(이 세션에서 직접 받음).
  - `Kp_ap_nowcast.txt` 헤더에도 같은 라이선스가 적혀 있다(서브에이전트 확인).
- 파일:
  - `Kp_ap_since_1932.txt`, `Kp_ap_Ap_SN_F107_since_1932.txt`: 1932년부터, 매일 갱신, 확정값과 잠정값이 섞여 있다.
  - `Kp_ap_nowcast.txt`: 최근 30일.
  - DOI 아카이브 https://doi.org/10.5880/Kp.0001: 매월 갱신.
- 형식(`Kp_ap_nowcast.txt` 헤더 기준):
  - 고정폭 ASCII.
  - 열: `YYYY MM DD hh.h hh._m days days_m Kp ap D`.
  - 결측값: Kp `-1.000`, ap `-1`.
  - `D`: 1이면 확정, 0이면 잠정.
  - 아직 지나지 않은 구간도 `-1.000`으로 미리 들어 있으니 걸러야 한다.
  - `since_1932` 파일도 같은 헤더인지는 미확인이다.
- JSON API: `https://kp.gfz.de/app/json/?start=...Z&end=...Z&index=Kp`. `status=def`를 붙이면 확정값만 온다(서브에이전트 확인).
  - 이 세션에서 11/15–11/18을 받아 보니 3시간 간격 29개 값의 `status`가 모두 `"pre"`(잠정)였다.
- 크기: 1932년부터 3시간 간격이므로 약 30만 행이다(계산값). 실제 파일 크기는 미확인이다.

### NASA OMNIWeb (태양풍 + Kp를 한 파일에)

- **미확인.** spdf.gsfc.nasa.gov와 omniweb.gsfc.nasa.gov에 연결이 거부됐다(이 세션과 서브에이전트 모두).
- 다른 네트워크에서 확인할 것:
  - `https://spdf.gsfc.nasa.gov/pub/data/omni/low_res_omni/omni2.text`: 열 정의, Kp 열, 결측값
  - 파일 크기와 갱신 지연
  - 인용 규정
- 간접 근거: Chakraborty & Morley 2020은 OMNIWeb 1분 자료를 1995년부터 받아 3시간 평균을 냈고, Kp는 GFZ에서 받았다(https://ar5iv.labs.arxiv.org/html/2007.02733).

### NOAA NCEI (실시간 태양풍 아카이브)

- https://www.ngdc.noaa.gov/dscovr/ 는 https://www.ncei.noaa.gov/cloud-access/space-weather-portal 로 이동한다. 페이지 내용이 비어 있어 상품 종류와 형식은 **미확인**이다.

---

## 3. 기준선과 참고 연구

### 기준선

- **지속성(persistence, "지금 Kp 유지")** 의 Kp RMSE: 직접 연 자료로는 **미확인**이다.
  - 검색 요약에만 DTIC ADA531706의 "3시간 지속성 r=0.797, RMSE=0.918"이 있었다. 원문은 403이라 열지 못했다.
- 참고(Kp가 아니라 Dst 지수): Laperre et al. 2020 (https://www.frontiersin.org/articles/10.3389/fspas.2020.00039)
  - 지속성 RMSE: t+1h 4.75, t+3h 9.00, t+6h 11.86 nT.
  - LSTM RMSE: 3.73, 7.16, 9.57 nT.
  - 저자들은 LSTM 예측이 지속성처럼 예측 시간만큼 늦게 따라가는 문제를 지적했다.
- **기후값(climatology):** Camporeale 2019 리뷰에 따르면, Wang 2015의 확률 모델은 RPS가 기후값 모델의 약 절반이었다(https://ar5iv.labs.arxiv.org/html/1903.05192 , 5.1.1절).
- **SWPC 예보:** 예보관 예보를 비교 대상으로 쓸 수 있다. `3-day-forecast.txt`와 `noaa-planetary-k-index-forecast.json`이 3시간 구간별 Kp 예보를 준다. 만드는 방법은 적혀 있지 않다.

### 공개된 ML 성능 (3시간 앞 Kp 기준, 서로 시험 구간이 달라 직접 비교 불가)

| 연구 | 방법 | 수치 | 출처 |
|---|---|---|---|
| Tan et al. 2018 | LSTM, 3시간 앞 | RMSE 0.64, cc 0.81 | Camporeale 2019 리뷰 |
| Zhelavskaya 2019 | 신경망 등, 최대 12시간 앞 | RMSE 0.67(3시간 앞) | Chakraborty & Morley 2020에서 인용 |
| Chakraborty & Morley 2020 | 태양풍 입력 모델 | r 0.82, RMSE 0.78, MAE 0.59 (시험 2001–2010). 폭풍 구간만 RMSE 1.48. X선 입력을 더하면 0.9 | https://ar5iv.labs.arxiv.org/html/2007.02733 |
| Wintoft et al. 2017 | 20~90분 앞 | RMSE 약 0.7, cc 약 0.9 | Camporeale 2019 리뷰 |
| Wing et al. 2005 | 신경망, 1시간·4시간 앞 (L1 태양풍 + 현재 Kp) | 2≤Kp≤8에서 TSS 약 0.8 | Camporeale 2019 리뷰, http://earthref.org/ERR/85951/ |

- Shprits et al. 2019 (https://rbm.epss.ucla.edu/reference/shprits-et-al-2019-5):
  - 약 반나절 앞까지는 태양풍에 과거 Kp를 더해도 개선이 거의 없다.
  - 2일이 넘으면 재발(recurrence)만으로 충분하다.
  - 높은 Kp 구간은 학습 자료가 적어 정확도가 떨어진다.
  - 초록에 수치는 없다.
- Wing 모델이 지금도 SWPC에서 운영되는지는 미확인이다.
- Boberg 2000의 수치는 미확인이다.
- 요약: 문헌의 3시간 앞 Kp RMSE는 대체로 0.64~0.78이다. 폭풍 구간에서는 오차가 크게 늘어난다.

---

## 4. 정답이 확정되는 시점

| 값 | 언제 나오나 | 바뀌는가 | 출처 |
|---|---|---|---|
| SWPC 1분 추정 Kp | 실시간(1분 간격 레코드) | 구간 안에서 계속 바뀜 | 받은 파일. 산출 방식 설명 페이지는 미확인 |
| SWPC 3시간 관측 Kp | 구간이 끝난 뒤 | 미확인 | 받은 파일(14:20에 09–12 UT 구간까지) |
| GFZ nowcast Kp | 구간이 시작되고 약 40분 뒤 첫 값, 구간 동안 갱신 | **바뀜.** 예: 2023-03-30 구간이 2로 시작해 5-가 됐고 확정값은 5. NOAA 값은 4+로 고정 | https://cpaess.ucar.edu/sites/default/files/meetings/abstracts/sww-2023/posters/Matzka-Juergen-Thursday.pdf |
| GFZ definitive Kp | 매월 갱신 | 최종값 | https://kp.gfz.de/en/data |

- 2026-11-18 현재 GFZ 파일 상태(서브에이전트 확인): 10/31까지는 D=1(확정), 11/01부터는 D=0(잠정).
  - 즉 확정까지 약 2~6주가 걸린다(추론).
  - 이 세션에서 받은 JSON에서도 11/15–18은 모두 `pre`였다.
- "매월 둘째 주에 지난달 값을 추가한다"는 문구는 검색 요약에만 있었다(미확인).
- nowcast 파일 헤더: 최근 값은 nowcast이고, 확정값이 나오면 대체된다(https://kp.gfz.de/app/files/Kp_ap_Ap_SN_F107_nowcast.txt).
- 시사점(판단은 사람이 한다): 예측한 지 몇 시간 뒤에 받을 수 있는 정답은 SWPC 값이나 GFZ nowcast뿐이다. 둘 다 나중에 바뀔 수 있다. 확정값으로 채점하려면 수 주를 기다려야 한다.

---

## 5. 풍경 연출용 보조 자료 (모델 아님)

- **NASA EPIC API**
  - 기본 주소: `https://epic.gsfc.nasa.gov/api/`.
  - 컬렉션: `natural`, `enhanced`, `aerosol`, `cloud`. 각각 `/date/YYYY-MM-DD`, `/all`, `/available`을 지원한다.
  - 이미지 경로: `/archive/{collection}/{y}/{m}/{d}/{png|jpg|thumbs}/파일명`.
  - 출처: https://epic.gsfc.nasa.gov/about/api
  - 촬영 간격: 60~100분(https://epic.gsfc.nasa.gov/about/epic).
  - 2015년 보도자료: 하루 12장 이상, 12~36시간 전 이미지, "All images are in the public domain"(https://www.nasa.gov/news-release/daily-views-of-earth-available-on-new-nasa-website). 지금도 같은지는 미확인이다.
  - API 키와 호출 제한은 미확인이다.
  - NASA 미디어 지침: 일반적으로 저작권 대상이 아니고 출처로 NASA를 밝힌다. NASA 로고 사용이나 보증 암시는 금지된다(https://www.nasa.gov/nasa-brand-center/images-and-media/).
- **SunCalc** (BSD-2-Clause): 태양과 달의 고도·방위, 달 조도와 위상, 월출·월몰을 계산한다(https://github.com/mourner/suncalc). 지구의 관측자를 기준으로 계산한다.
- **Astronomy Engine** (MIT): 태양·달·행성 위치, 달 위상, 좌표 변환을 계산하고 JS와 Python을 지원한다. 정확도는 ±1 arcminute다(https://github.com/cosinekitty/astronomy).
- **JPL Horizons API**: `https://ssd.jpl.nasa.gov/api/horizons.api`에 GET으로 요청하고 JSON이나 텍스트로 받는다. 키·호출 제한·약관은 문서에 없고, 과부하 때 503을 돌려준다고만 되어 있다(https://ssd-api.jpl.nasa.gov/doc/horizons.html).

---

## 6. 과학적 사실 메모 (연출할 때 밝혀야 할 점)

- **달에서 맨눈으로 지구 오로라를 볼 수 있는가:** 이 질문을 직접 다룬 자료를 찾지 못했다(**미확인**).
  - Apollo 16의 원자외선 카메라(1972, 달 표면 설치)가 지구의 geocorona와 오로라를 찍었다. 이것은 가시광이 아니라 **자외선** 영상이다(https://www.nasa.gov/history/remembering-the-first-moon-based-telescope/).
  - EPIC이 오로라를 찍었다는 NASA 자료는 찾지 못했다(미확인).
  - 따라서 "달에서 오로라가 보인다"는 장면은 **연출(과장)** 로 밝히는 편이 안전하다.
- **지구의 위상:** 달에서 본 지구의 위상은 지구에서 본 달의 위상과 반대다. 달이 보름이면 지구는 "new Earth"다.
  - 오로라는 지구의 밤면에서 보이므로, 지구가 어둡게 보이는 시기가 연출에 어울린다(추론).
  - 출처: https://en.wikipedia.org/wiki/Earth_phase (2차 자료)
- **지구의 위치:** 달 앞면에서는 지구가 하늘에 거의 고정되어 있고 칭동 때문에 조금 흔들린다. 뒷면에서는 지구가 보이지 않는다. 지구가 뜨고 지는 것은 앞면과 뒷면 경계 근처에서뿐이다.
  - 지구의 겉보기 크기는 약 1.9°로, 지구에서 본 달의 약 4배다(같은 위키 문서).
- **달의 하루:** 위상 주기가 29.5일이므로 한 지점의 낮과 밤도 약 29.5 지구일이다(https://science.nasa.gov/moon/moon-phases/ , 하루 길이는 이 값에서 추론).
  - 표면 온도: 햇빛 아래 약 127°C, 어둠 속 약 −173°C. 대기는 매우 희박한 exosphere다(https://science.nasa.gov/moon/facts/).
- **하늘:** 달 사진에 별이 없는 것은 노출 때문이다(https://www.planetary.org/articles/why-are-there-no-stars). "대기가 없어 낮에도 하늘이 검다"는 NASA 원문은 직접 열지 못했다(미확인).
- **태양풍과 자기권 꼬리:** 달은 보름 약 3일 전에 지구의 자기권 꼬리(magnetotail)에 들어가 약 6일 동안 지난다.
  - 그동안 밤면의 전위가 −200V에서 −1000V까지 오른 관측이 있다(Lunar Prospector).
  - 먼지 부유는 추측 단계다.
  - 출처: NASA Goddard 2008 자료를 재게재한 https://www.sciencedaily.com/releases/2008/04/080420123319.htm
- **기획서와의 관계:** 기획서 6절에도 "지구식 노을이나 매일 해 뜨는 연출은 사실과 다르다"는 메모가 있다. 오로라 강도를 반영하는 장면도 같은 방식으로 연출임을 밝히는 것이 일관된다.

---

## 다른 네트워크에서 다시 확인할 것

1. OMNI2 `omni2.text`: Kp 열, 결측값, 갱신 지연, 인용 규정
2. Kp 지속성 RMSE 원문 (DTIC ADA531706 등)
3. EPIC API 키 필요 여부와 호출 제한
4. GFZ 확정값이 추가되는 정확한 날짜
