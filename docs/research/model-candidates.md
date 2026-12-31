# 모델 후보 — 서비스·운영·모델 없이 (#341)
**정하려는 것**: 달멍에서 모델을 계속 쓸 곳이 있나, 없으면 Kp 모델을 빼고 무엇으로 바꾸나(사람이 고를 후보 표와 상위 3개)
**볼 범위**: NOAA SWPC 공식 예보 제품·이용 조건, 오디오 생성·임베딩 모델 카드(라이선스·크기), 저장소의 데이터 유무(코드·DB·워크플로) · 조사일 2026-11-25
**근거 맥락**: 결정 019(발표 피드백 "Kp 예보에 ML이 들어갈 이유가 약함", 성능 높이기 필요 없음), direction W4·2절(부하 예측 모델은 만들어 두지 않음)

## 결론 3줄
1. **Kp는 NOAA 공식 예보로 바꿀 수 있다** — 같은 3시간 블록 단위 Kp 예보가 공개 JSON으로 있고(약 2.5~3일 앞) [확인], 미국 기상청 자료는 공공 영역 [확인]. 화면(바다 분위기·오로라 단계)은 `/forecast` 모양만 지키면 그대로 [확인: 저장소].
2. **서비스 쪽 모델은 "데이터가 없거나 라이선스·GPU가 걸림"** — 사용자 행동 기록 없음(개인화 불가) [확인: 저장소], 곡에 분위기 태그 없음 [확인: 저장소], 소리 생성 모델은 비상업(MusicGen) 또는 가입·등록 조건(Stable Audio Open) [확인].
3. **추천**: ① 2주 비교 — 그동안 **화면·모델은 지금 그대로, NOAA 예보는 기록만** ② 비교 숫자를 보고 사람이 NOAA로 바꿀지(지금 모델 제거) 정함 ③ 서비스 쪽은 미리 만든 소리(오프라인 생성) 하나만 실험 후보 — 셋 다 큰 변경이라 사람이 고름.

## 확인한 외부 사실
| # | 항목 | 내용 | 표시 | 출처 (2026-11-25 열어 봄) |
|---|---|---|---|---|
| 1 | NOAA Kp 예보 JSON | 객체 배열, 필드는 `time_tag, kp, observed, noaa_scale` 넷뿐 — **발행 시각 필드 없음**(받은 시각을 우리가 따로 남겨야 함). `observed`는 `"observed"`/`"estimated"`/`"predicted"`. 3시간 간격(00·03…21, `time_tag`에 시간대 표시 없음), 1/3 단위 값. 받은 사본(2026-11-25 두 번 받음, 같은 구성): 관측 61개 11/17 00시~11/24 12시, 추정 3개 11/24 15~21시, **예측 17개 11/25 00시~11/27 00시** | [확인] | https://services.swpc.noaa.gov/products/noaa-planetary-k-index-forecast.json |
| 2 | NOAA 3일 예보 텍스트 | ":Product: 3-Day Forecast", "NOAA Kp index breakdown Nov 24-Nov 26 2026", 행은 `00-03UT … 21-00UT` | [확인] | https://services.swpc.noaa.gov/text/3-day-forecast.txt |
| 3 | 3일 예보 발행 주기 | "issued every 12 hours, at 0030 and 1230 UTC" | [확인] | https://www.spaceweather.gov/products/3-day-forecast (swpc.noaa.gov에서 옮겨짐) |
| 4 | JSON 예보 갱신 주기 | 텍스트와 같은 12시간인지, 더 자주인지 | 미확인 | 위 1·3 페이지에 없음 → 며칠 받아 보면 확인 가능 |
| 5 | 이용 조건 | NWS 자료는 "in the public domain, unless specifically noted otherwise, and may be used without charge for any lawful purpose". 내 것이라 주장·NOAA 보증처럼 보이게·고쳐서 공식처럼 내놓기는 안 됨. 출처 표시 의무 문장은 없음 | [확인] | https://www.weather.gov/disclaimer (SWPC 자체 disclaimers 페이지는 404) |
| 6 | Kp 정의 | "mean standardized K-index from 13 geomagnetic observatories" | [확인] | https://www.spaceweather.gov/products/planetary-k-index |
| 7 | MusicGen | 코드 MIT, "model weights are released under CC-BY-NC 4.0", 32 kHz 모노 | [확인] | https://huggingface.co/facebook/musicgen-small · https://github.com/facebookresearch/audiocraft |
| 8 | Stable Audio Open 1.0 | "up to 47s stereo audio at 44.1kHz", 학습 자료는 CC0·CC BY·CC Sampling+ 녹음(Freesound·FMA). Stability AI Community License: 연 매출 US $1,000,000 미만 무료, 상업 이용은 Stability AI에 등록, 내려받기 전 동의(gated) | [확인] | https://huggingface.co/stabilityai/stable-audio-open-1.0 (LICENSE.md 포함) |
| 9 | Stable Audio Open small | 약 0.5B, "up to 11s", 같은 라이선스, Arm CPU용 최적화 안내(생성 시간은 적혀 있지 않음) | [확인] / 생성 시간 미확인 | https://huggingface.co/stabilityai/stable-audio-open-small |
| 10 | CLAP | Apache-2.0, 소리·글 임베딩(제로샷 분류) — 생성 모델 아님 | [확인] | https://huggingface.co/laion/clap-htsat-unfused |
| 11 | 생성 모델을 4 GB CPU 서버에서 실시간으로 | GPU 없는 서버에서 실시간 생성은 무리일 것 | [추론] 0.5B~ 확산 모델, 서버 4 GB(ARCHITECTURE 2절) — 재 본 적 없음 | — |

## 저장소에서 확인한 데이터 유무
| 무엇 | 있나 | 근거 |
|---|---|---|
| NOAA 예보 수집 | **없음** — 태양풍 1분값·관측 Kp(SWPC)·GFZ nowcast만 | `collector/obs/sources.py:26-31` |
| 사용자별 행동(곡 선택·머문 시간·이모티콘) | **없음** — room은 메모리에만, 머문 시간은 Prometheus 합계 히스토그램, 내 별은 별마다 숫자만 | `room/state.py:66-87`, `room/metrics.py:33`, `db/migrations/0004` `my_star_counts` |
| 곡 분위기 정보 | **없음** — 25곡(4채널), 필드는 제목·작곡가·조성·라이선스·길이 등, 분위기·템포 없음 | `web/music/catalog.json` |
| 곡을 예보 단계로 나누기 | 코드는 있으나 **모든 곡이 잔잔(CALM)** 이라 지금은 효과 없음 | `room/music.py:42-62` |
| 파도 소리 | 녹음 아님 — Web Audio 잡음 + 필터(절차 생성) | `web/src/sea-sound.js` |
| 부하 측정값(N명 → CPU·메모리·지연) | main에 **없음** — #332는 브랜치에 스크립트만, load-test.yml은 아티팩트로만 | `.github/workflows/load-test.yml:127-134` |

## 후보 표
| 갈래 | 후보 | 무엇이 좋아지나 | 필요한 데이터·있나 | 비용(학습·서빙·서버 메모리) | 힐링·사실 원칙 |
|---|---|---|---|---|---|
| 모델 없이 | **A. NOAA 공식 Kp 예보 그대로** | 예보가 "전문 기관 예보"가 됨(설명 쉬움), 3시간보다 먼 앞(약 2.5일)도 보여 줄 수 있음, 재학습·게이트·승격 운영 부담 없음 | NOAA JSON [확인], 수집은 아직 없음 → collector에 한 주소 추가 | 학습 0 · 서빙 0(받아 저장) · api에서 onnxruntime·sklearn 빠짐 [추론: 메모리 줄어듦, 안 잼] | 사실 원칙에 더 맞음(실제 기관 예보). 출처 패널에 NOAA 표시. 갱신이 12시간 단위면 변화가 더 느긋 [추론] |
| 모델 없이 | **B. A로 바꾸기 전 2주 비교** (비교 기간: 화면·모델은 지금 그대로, NOAA 예보는 기록만. 바꿀지는 비교 뒤 사람 결정) | 빼기 전에 "NOAA vs 우리 모델" 오차를 같은 실제 Kp로 채점한 숫자를 얻음(결정을 [확인]으로) · 남기면 MLOps(재학습·게이트·롤백)를 '비교 기준이 NOAA인 게이트'로 의미 있게 유지 | 실제 Kp 정답(`labels`) 있음 [확인], NOAA 예보 이력은 지금부터 쌓아야 함 | 지금과 같음(+ 예보 받기) | 사용자 화면은 바뀌지 않음. 비교 결과는 운영 화면·문서에만 |
| 서비스 | C. 소리 생성 DL — 미리 만든 소리(오프라인) | 우주·파도 앰비언트를 늘림 — **생성물 이용 조건(공개·상업 사용 범위)은 미확인**, 확인 전에는 라이선스 걱정이 없다고 보지 않음 | 학습 데이터 필요 없음(사전 학습 모델), 프롬프트만 | 생성은 이 PC·GPU에서 한 번, 서빙은 파일(버킷) — 서버 부담 0 [추론]. **Stable Audio Open은 동의·상업 등록(새 외부 서비스 가입 → 큰 변경)**, MusicGen 가중치는 비상업 | 생성 소리는 '연출'로 표시. 느긋함은 사람이 들어 보고 고름 |
| 서비스 | D. 소리 생성 DL — 서버 실시간 | 끝없이 바뀌는 소리 | 위와 같음 | GPU 없는 4 GB 서버에선 무리 [추론], GPU 서버는 비용·인프라 큰 변경 | — 비추천 |
| 서비스 | E. 음악·파도 분위기 맞추기(CLAP 임베딩으로 곡에 분위기 태그 → 예보 단계별 곡) | 바다 분위기와 곡이 어울림 | 25곡 파일 있음, 태그 없음. 정답(어울림)은 사람 귀 | 학습 없음(사전 학습 CLAP), 서빙 없음(태그는 미리 만들어 파일로), 서버 메모리 0 — 임베딩은 이 PC에서 한 번 [추론], 모델 Apache-2.0 [확인] | 25곡이면 사람이 직접 태그해도 됨 → 모델이 꼭 필요한 이유 약함 [추론] |
| 서비스 | F. 개인화(곡·채널 추천) | 사람마다 맞춤 | **사용자별 기록 없음** [확인] — 쌓으려면 개인정보·이용 안내(W2)부터 | 학습·서빙·서버 메모리: 방식이 정해지지 않아 **미확인**(기록 저장 DB 증가가 먼저 생김 [추론]) | 기록 수집이 힐링 쉼터 성격과 어긋날 수 있음 [추론] — 비추천 |
| 운영 | G. 용량 모델(N명 → CPU·메모리·지연) | 서버 크기 미리 정하기 | **측정값 없음** [확인] — W1 숫자 먼저 | 학습: 측정 몇십 줄 회귀(초 단위) [추론], 서빙 없음(결과는 표·문서), 서버 메모리 0 | direction 2절: W1 숫자로 충분하면 만들지 않음 — 보류 |

## 추천 상위 3개 (사람이 고름 — 모두 direction 4절 큰 변경)
1. **A. NOAA 공식 예보로 교체** — 근거가 모두 [확인](공개 JSON·공공 영역·같은 3시간 블록). 계약 3절 `/forecast`의 `no_model`·`model_version`·`input_missing` 뜻이 바뀌므로 계약 변경.
2. **B. 교체 전 2주 비교** — 비교 기간에는 화면·모델을 지금 그대로 두고 NOAA 예보는 기록만(화면 전환은 비교 뒤). A를 [확인] 숫자로 결정하려면 이 단계가 필요(NOAA 예보 이력은 지금 우리에게 없음). 끝에 사람이 "NOAA로 바꿀지 / MLOps를 남길지(게이트 기준 = NOAA)"를 숫자로 고름. 비교 방법은 아래 "비교 기준".
3. **C. 미리 만든 소리(오프라인 생성) 실험** — 서비스 쪽에서 모델을 쓸 만한 유일한 곳. 단 라이선스 조건(가입·등록 또는 비상업)이 걸려 새 외부 서비스 가입 = 큰 변경. 이 PC GPU 유무·생성 시간은 미확인.
- 보류: E(사람 태그로 충분), G(W1 뒤), 비추천: D·F.

## 비교 기준 (B를 고를 때)
- **비교 기간 상태**: 사용자 화면·`/forecast`·지금 모델·재학습은 그대로. NOAA 예보는 받아서 저장만(화면에 안 씀)
- **받을 때 남길 것**: NOAA JSON의 `observed == "predicted"` 행 그대로(`time_tag`·`kp`·`noaa_scale`) + **우리가 받은 시각**. JSON에 발행 시각이 없으므로[확인: 항목 1] 받은 시각이 유일한 시점 기록. 같은 블록을 여러 번 받으면 덮어쓰지 않고 쌓음(나중 값으로 바꾸면 사후 값과 비교하게 됨). `observed`/`estimated` 행은 예보가 아니므로 비교에 안 씀
- **공통 예보 마감 시각**: 우리 예보 발행과 같은 **블록 경계 t + 10분**(ARCHITECTURE 4-1). NOAA 쪽은 받은 시각이 마감 이전인 것 중 가장 늦게 받은 값. 마감 전에 NOAA 값이 없으면 그 블록은 "NOAA 없음"으로 세고 빼서 둘 다 같은 블록으로만 비교
- **대상 블록**: 마감 직후 블록 `[t, t+3h)` 하나(우리 모델이 내는 것과 같은 앞). NOAA의 더 먼 앞(약 2.5일)은 우리 모델이 없으므로 따로 기록만
- **정답**: 블록마다 ARCHITECTURE 4-2 순서 `definitive > provisional_gfz > provisional_swpc` 중 채점 시점에 가장 좋은 값. 채점 날짜와 정답 상태별 개수를 결과에 함께 적음(2주 직후면 대부분 GFZ nowcast [추론])
- **지표**: RMSE, 폭풍 RMSE(정답 Kp ≥ 5.0, 5-1 기준과 같음), 지속성 기준선(한 블록 전 Kp — 4-1 입력과 같은 값)을 같은 블록으로 함께. 폭풍 블록 개수도 적음
- **일반화 한계**: 2주 ≈ 112블록, 폭풍 블록은 0개일 수도 있음 [추론] → 폭풍 RMSE는 숫자가 나와도 판단 근거로 약함. 결과는 그 2주(태양 활동 시기)에만 해당 — 다른 시기·큰 폭풍에서도 같다고 말할 수 없음. 결론 문장에 기간·블록 수를 같이 씀
- 남은 미확인: NOAA JSON이 12시간마다 바뀌는지(항목 4) — 갱신이 드물면 NOAA 값은 마감보다 최대 약 12시간 전 정보로 낸 예보가 됨. 그래도 "그 시각에 쓸 수 있던 NOAA 예보"라 공정한 비교로 봄 [추론]

## 지금 모델을 빼면 바뀌는 것 (A를 고를 때)
(저장소 검색, 2026-11-25 main `1682521` 기준. 빼기 = 제거, 바꾸기 = 수정, 그대로 = 유지)
- **워크플로**: `model.yml` 제거(매일 재학습·게이트·승격) · `observatory-import.yml` 제거(재학습 이력) · `rollback.yml` 수정(model 모드 빼고 image·reconcile 유지) · `deploy.yml` 작은 수정(`model_format`) · ci·backup·collect-import·db-postgres·load-test·music·runner-check 유지
- **training/**: 학습·게이트·내보내기·과거 자료 스크립트와 테스트 제거 · `storm_replay.py`(지난 폭풍 다시 보기 자료) 수정 또는 고정 사본 · `pyproject.toml`/`uv.lock`에서 onnxruntime·scikit-learn·skl2onnx·onnx 제거
- **api/**: `model.py` 제거 · `main.py` `/predict` 제거, `/health`의 model_version 수정 · `forecast.py`·`store.py`(predictions 읽기)·`observatory.py`·`metrics.py` 수정 · 테스트 4개 수정
- **collector/**: `forecast/`(발행·입력·채점) NOAA 받기로 교체 · `loop.py`·`metrics_file.py` 수정 · 태양풍·실제 Kp 수집(`obs/`)은 유지(태양풍 막·오로라·관측소가 씀)
- **db/**: 새 마이그레이션 필요(파일은 덧붙이기만) — `predictions` 수정 또는 새 표, `model_runs`·`model_events` 쓰지 않음, `scores`는 NOAA 채점에 다시 쓸 수 있음, `observations`·`labels` 유지
- **room/**: `room/main.py` 유지(`/forecast` 모양이 같으면) · `music.py` 단계 나누기는 지금도 효과 없음
- **web/**: `/forecast` 모양이 같으면 `forecast.js`·`sea-mood.js`·`weather-voice.js`·`helmet-hud.js`·`main.js` 거의 그대로(문구 "모델 준비 중" 수정) · `screen-weather.js`("우리 모델이 냈던 예보")·`storm-replay.js`·`observatory/*` 수정 · 출처 패널·`real-vs-staged.md` 3·4절 "우리 모델, 매일 재학습" 문구 수정
- **deploy/**: `compose.yml`(MODEL_DIR·MODEL_VERSION·모델 볼륨)·`smoke.sh`·`smoke_checks.py`·`lib.sh`(상태 일치 검사)·`deploy.sh`·`rollback.sh`·운영 화면(`ops/skin`, Grafana 대시보드) 수정 · `promote.sh`·`model_export.sh`·`model_record.sh`·`model_history*` 제거 · 테스트 `test_model*.py` 제거
- **문서**: `contracts-1A.md` 2절(/predict) 제거·3절(/forecast)·12절·15절 수정·16절(모델 포인터) 제거 · `ARCHITECTURE.md` 4·5절 다시 쓰기, 6-3 수정 · `docs/guides/model_and_kp.md`·`gate_walkthrough.md`

## 결정에 쓰려면
- 더 확인할 것: NOAA JSON 예보 갱신 주기(며칠 받아 보기) · NOAA 과거 예보 보관소가 있는지(있으면 2주 기다리지 않고 바로 비교) · 이 PC에서 Stable Audio Open small 생성 시간
- 측정: api에서 onnxruntime·sklearn을 뺐을 때 메모리(W1과 같은 방법으로 전·후)
- 새 이슈 후보: ① collector에 NOAA 예보 받기(받은 시각 포함) + 위 비교 기준으로 나란히 채점(B, 화면 그대로) ② A 교체(계약 3절 변경 — 사람 결정 뒤) ③ 오프라인 앰비언트 생성 실험(C — 라이선스 동의는 사람)
