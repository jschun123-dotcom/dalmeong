# 1단계 A 계약 (2026-11-19 확정 — 결정 010)

> 상태: **확정.** 사람이 아래 체크리스트의 ★ 추천안을 모두 채택했다(결정 010). 숫자는 출발점이며 구현·시험에서 바꾸려면 사람에게 묻는다. 곡 선택(맨 아래 범위 밖 항목)은 아직 미정.
> 근거: 이슈 #8·#9·#11·#13·#18, ARCH 3·4·5-5·7·10절, 결정 003·005·006·008,
> `research/dalmeong_social.md` 4-4, `dalmeong_load_sound.md` 1-4, `dalmeong_satellite_terms.md`, `drafts/spec.md` UC3·UC4·4-2, 리뷰 `2026-11-19-issues-1A-codex.md`.
> 표시: `[추론]` 조사·확인 없이 판단한 값. 숫자는 모두 출발점이다.

> **고침 기록(11/19 Codex 12건, `reviews/2026-11-19-contracts-1A-codex.md`)** — 결정 010의 방향은 그대로, 모호한 곳 구체화·보안 상한 추가·모순 해소만.
> 1절: 연결별 전체 빈도·바이트 상한(검증 전), 256B 계산식·제한 시간창(이동 1초 창), `pose` ack 통일, A/B 시험 분리, 표정 표시 유지·교체·소리 중첩(결정 008 덧붙임).
> 2절: `/predict` 내부 전용(caddy 밖 차단)·본문 4 MiB·동시 1건, JSON 숫자만(문자열·불리언 422).
> 3절: `issuing`은 "다음 예보 준비 중" + 이전 예보 대상·만료 표시, 06:00·06:05·06:10 시험, `forecast: null` 처리, `ok` = `target_start ≤ now < valid_until`·예보 선택 순서, 표시 Kp 반올림(ROUND_HALF_UP, 4.995 경계).
> 4절: 측정의 공통 기준(`wall_ms − pos_ms`)·순환 거리. 6절: `latest.json`이 가리키는 사진은 정리에서 보존.

## 결정 목록 (★ = 채택)

- [x] **0. 발표 시각 주의**: 11/24 15:00 KST = **06:00 UTC = 블록 경계**. 예보는 06:10에 나오므로 그대로면 발표 중 "지난 예보"가 뜬다 → 3번의 `issuing` 상태 ★로 해결
- [x] 1-a. room 이벤트: ★`move`·`face`·`pose` 3개 + 10Hz `snapshot` 하나에 표정까지 담기 / 표정만 즉시 방송
- [x] 1-b. `pose`·`seat`: ★계약은 지금 정하고 구현은 1단계 B / 1단계 A에 같이 구현
- [x] 1-c. 상한: ★메시지 256B, `move` 초당 12개, `face` 0.3초 간격, `pose` 초당 2개, 넘으면 조용히 버림 / 넘으면 끊기
- [x] 1-d. 잘못된 메시지: ★버림(응답 없음, `pose`만 ack로 이유) / 모두 오류 응답
- [x] 2-a. `/predict` 입력: ★여러 행 한 번에(`rows`, 최대 20,000) / 한 행씩
- [x] 2-b. 결측: ★태양풍 4개는 `null` 허용(모델이 결측 처리), `kp_prev`는 필수 / 모두 필수
- [x] 2-c. 모델 없음: ★`503` + `code: model_not_loaded` / `200` + 빈 결과
- [x] 3-a. "예보 없음": ★항상 `200` + `status` 필드 / `404`·`503` 상태 코드
- [x] 3-b. 상태 5개: ★`ok`·`issuing`·`input_missing`·`expired`·`no_model` (+ 화면 쪽 "응답 없음") / `issuing` 없이 4개
- [x] 3-c. 폭풍 기준: ★표시 Kp(소수 2자리) ≥ 5.00 → `storm: true`, `g_scale` 0~5 같이
- [x] 4. 음악 허용 시차: ★두 브라우저 차이 **250 ms 이하**, 각자 서버 기준 100 ms 넘게 어긋나면 보정 / 100 ms / 500 ms
- [x] 4-b. 곡 기준 시각: ★고정 기준 시각(EPOCH)에서 나머지 계산(서버 재시작해도 안 튐) / room 시작 시각
- [x] 5. Kp → 오로라: ★5단계(경계 2·4·5·7) / 연속값(밝기 = Kp/9) / 3단계(꺼짐·보통·폭풍)
- [x] 6-a. 사진 경로: ★`/images/earth/latest.json`이 시각 붙은 사진 파일을 가리킴 / `latest.png` + `latest.json` 고정 이름
- [x] 6-b. 받는 곳: ★NICT `latest.json`(NICT 조건 미확인 → 사람이 위험 수용) / NOAA AWS L1b(공식이지만 직접 합성)
- [x] 6-c. 사진 지연 표시: ★촬영 후 60분 넘으면 "사진 갱신 지연" / 30분
- [x] 7. 지연 측정: ★스냅샷에 `ts_ms`·`seq` 추가 + `ping` 이벤트(시계 차이 보정, 음악과 같이 씀) — **ARCH 메시지 계약 변경**
- (범위 밖, 이슈 #8에는 있음) 1단계 A 곡 C3/F1/C8 — `dalmeong_music.md` 5절에서 고른다

---

## 1. room 메시지 (#9)

### 추천안
**클라이언트 → 서버** (Socket.IO 이벤트, JSON 객체 하나)

| 이벤트 | 내용 | 상한 | 1단계 |
|---|---|---|---|
| `move` | `{x, y, z, yaw}` m·라디안 | 초당 12개(클라이언트는 10Hz, 바뀔 때만) | A |
| `face` | `{face_id}` 1~6 (결정 005 LED 표정, `dalmeong_social.md` 2절) | 같은 사람 0.3초 간격(전송 상한, 화면 표시 유지는 아래 "표정 표시") | A |
| `pose` | `{pose: "stand"\|"sit", seat: 정수\|null}` | 초당 2개, 항상 ack(아래) | B (계약만 지금) |
| `ping` | `{t0}` 클라이언트 시각 ms | 초당 2개, ack로 `{server_ms}` | A (4·7절) |

**서버 → 클라이언트**

| 이벤트 | 언제 | 내용 |
|---|---|---|
| `welcome` | 접속 직후 1번 | `{id, server_ms, n, max, track}` — `track`은 4절 |
| `snapshot` | 10Hz(100 ms마다) 모두에게 같은 것 | `{ts_ms, seq, n, people[], faces[]}` |
| (접속 거절) | 31번째 | Socket.IO `connect_error`, 메시지 `"room full"`(지금 코드 그대로) |

- `id`: 서버가 주는 작은 정수(1부터). Socket.IO `sid`는 보내지 않는다 [추론].
- `faces[]`: 지난 스냅샷 이후 들어온 표정 `{id, face_id}`. 스냅샷 하나를 놓치면 그 표정도 놓친다(장식이므로 허용) [추론].
- 좌표는 소수 2자리(cm), `yaw`도 2자리로 반올림해 보낸다. 범위: `|x|,|z| ≤ 50`, `0 ≤ y ≤ 20`, `-3.15 ≤ yaw ≤ 3.15` — **장면 크기는 #5에서 확인 필요**.
- `pose`는 `jump`를 넣지 않는다(점프는 1단계 B 결정 008, 그때 값 추가).
- `seat`: 자리 번호 **0~14** (11/20 덧붙임 14절: 처음 0~11에서 바꿈) [추론 → 사람 결정]. 이미 누가 앉은 자리면 ack `{ok:false, error:"seat_taken"}`. `sit` + `null`은 그 자리에 앉기(허용).
- **`pose` ack (1단계 B)**: 이벤트 단계까지 온 `pose`는 항상 ack 하나를 받는다 — 성공 `{ok:true}` / 형식·범위·256B 초과 `{ok:false,error:"invalid"}` / `pose` 초당 2개 초과 `{ok:false,error:"rate_limited"}` / 자리 있음 `{ok:false,error:"seat_taken"}`. 아래 **연결 전체 상한**에 걸린 메시지는 검증 전에 버리므로 ack가 없다(클라이언트는 2초 시간 초과로 처리) [추론].
- **1단계 A 서버의 `pose`**: 구현 전이므로 모르는 이벤트처럼 버린다(ack 없음). 스냅샷의 `pose`는 항상 `"stand"`, `seat`는 `null`.

**크기·빈도**
- 앱 상한: 클라이언트 메시지 **256바이트**, 넘으면 버림. 크기 = 받은 `data`를 `json.dumps(data, separators=(",",":"), ensure_ascii=False)`로 다시 직렬화한 **UTF-8 바이트 수**(이벤트 이름 제외). `data`가 JSON 객체 하나가 아니거나 바이너리 첨부가 있으면 버림.
- **연결 전체 상한(검증 전)** [추론]: 이벤트 종류·정상 여부와 관계없이 연결마다 받은 모든 메시지를 센다 — **1초 창에 30개, 4 KB**(위 크기 식 + 이벤트 이름 바이트). 넘는 메시지는 검증하지 않고 버린다. 정상 최대치(`move` 12 + `face` 4 + `pose` 2 + `ping` 2 = 20개)보다 넉넉하다.
  - **지속 초과**: 10초 연속(1초 창 10개 모두) 상한을 넘으면 그 연결을 끊는다(`disconnect`, 사유 `"rate"`). 잠깐 몰린 것은 버림만 하고 끊지 않는다(결정 010 "조용히 버림" 유지).
- **시간창 규칙**: 서버 `time.monotonic()` 기준 **이동 1초 창** — 시각 T의 메시지는 `(T − 1.0, T]`에 이미 있는 개수와 비교한다. 이벤트별 상한(`move`·`pose`·`ping`)은 **반영된 것만** 세고, 연결 전체 상한은 **받은 것 모두**를 센다. `face`는 마지막으로 반영된 `face`로부터 ≥ 0.300초. 시험은 시계를 주입해 경계를 정확히 맞춘다.
- 전송 상한: python-socketio `max_http_buffer_size=1024` — 이보다 크면 Engine.IO가 연결을 끊는다(악의적 큰 메시지 방어).
- 스냅샷 크기: 사람 하나 약 75B → 30명이면 약 2.5KB. 30명 × 10Hz ≈ 초당 750KB 송신 [추론]. 상한 4KB로 테스트.

**잘못된 메시지**: 모르는 이벤트, 필드 빠짐·더 있음, 타입 다름(`true`를 숫자로 보는 Python 함정 포함), `NaN`·범위 밖 → **버리고 카운터만 올림**(응답 없음, 위 `pose` ack만 예외). 접속은 끊지 않는다(지속 초과만 예외). `/health`에 `dropped` 합계를 보인다 [추론].

**표정 표시(화면, 결정 008 덧붙임 "느긋함")** [추론] — 0.3초 간격은 **서버 전송 상한**일 뿐, 화면은 따로 천천히 보인다.
- 한 표정은 **최소 3.5초** 유지(결정 008의 3~4초). 유지 중에 새 표정이 오면 **가장 마지막 하나만** 대기시키고 중간 것은 버린다. 유지가 끝나면 대기한 표정으로 바뀐다. 내 표정도 같은 규칙.
- 바뀔 때 LED 밝기는 **0.8초** 동안 부드럽게 넘어간다(깜빡임 없음). "움직임 줄이기"여도 밝기 전환은 유지.
- 표정 소리: 시작 0.2초 이상 서서히 커짐. **동시에 울리는 표정 소리는 장면 전체 최대 3개**, 한 사람은 1개 — 넘으면 새 소리는 내지 않는다(표정은 바뀜). 사람별 소리는 표정이 실제로 바뀔 때만.

### JSON 예시
```json
// client → server
{"event":"move","data":{"x":3.21,"y":0.0,"z":-12.4,"yaw":1.57}}
{"event":"face","data":{"face_id":2}}
{"event":"pose","data":{"pose":"sit","seat":4}}          // ack: {"ok":true} | {"ok":false,"error":"invalid"|"rate_limited"|"seat_taken"}
{"event":"ping","data":{"t0":1795500000123}}             // ack: {"server_ms":1795500000180}

// server → client
{"event":"welcome","data":{"id":7,"server_ms":1795500000180,"n":12,"max":30,
  "track":{"track_id":"c3","duration_ms":312000,"epoch_ms":1795478400000}}}
{"event":"snapshot","data":{"ts_ms":1795500000200,"seq":48213,"n":12,
  "people":[{"id":7,"x":3.21,"y":0.0,"z":-12.4,"yaw":1.57,"pose":"stand","seat":null}],
  "faces":[{"id":3,"face_id":6}]}}
```

### 다른 안
- 표정은 즉시 방송(`dalmeong_social.md` 4-4 제안): 늦지 않지만 이벤트 종류가 늘고 지연 측정(7절)에 안 잡힘. 100 ms 늦어도 체감 차이 작다 [추론].
- 상한을 넘으면 끊기: 단순하지만 네트워크가 잠깐 몰릴 때 정상 사용자도 끊김.

### 이유
- 받는 것과 보내는 것을 나누면 #9 테스트가 "넣은 것 → 다음 스냅샷에 나온 것"으로 단순해진다.
- 버림은 조용히, 끊기는 전송 상한에서만: 힐링 서비스에서 접속이 끊기는 쪽이 더 나쁘다.

### 테스트 경계값 — 1단계 A (필수)
| 입력 | 기대 |
|---|---|
| 30번째 접속 / 31번째 | 성공 / `room full` 거절 |
| 메시지 256B / 257B (위 크기 식, 한글 섞인 값 포함) | 반영 / 버림 |
| `data`가 배열·문자열·바이너리 | 버림 |
| `face` 같은 사람 0.299초 뒤 / 0.300초 뒤 | 버림 / 반영 |
| `move` T=0.000~0.550에 12개 반영 → 0.999에 13번째 / 1.000에 (첫 것 창 밖) | 버림 / 반영 |
| 연결 전체: 1초 창에 모르는 이벤트 30개 / 31번째 | 셈만(버림) / 검증 없이 버림 |
| 연결 전체 4 KB 초과(1초 창) | 버림 |
| 상한 초과 9초 연속 / 10초 연속 | 연결 유지 / 끊김(`"rate"`) |
| `face_id` 0, 7, `true`, `"2"`, `2.0` / 1, 6 | 버림 / 반영 |
| `x` 50.00 / 50.01, `yaw` 3.15 / 3.16, `NaN` | 반영 / 버림 |
| `pose` (1단계 A 서버) | 버림, ack 없음, 스냅샷 `pose:"stand"` |
| 접속 0명일 때 | 스냅샷 안 보내도 됨(보낼 대상 없음) |
| 스냅샷 간격 | 100 ms ± 20 ms, `seq` 1씩 증가 |
| 표정 표시: A(0초) → B(1초) → C(2초) | A 0~3.5초, 그 뒤 C (B는 건너뜀) |
| 표정 표시: A(0초) → B(5초) | A 0~5초, B 5초부터 |
| 표정 소리 4명 동시 | 소리 3개, 표정은 4명 모두 바뀜 |

### 테스트 경계값 — 1단계 B (보류, 계약만)
| 입력 | 기대 ack |
|---|---|
| 빈 자리 `seat 4` / 이미 앉은 `seat 4` | `{ok:true}` / `seat_taken` |
| `pose:"jump"`, `seat 15`, `seat -1`, 257B | `invalid` (14절: 처음 `seat 12`) |
| `pose` 1초 창에 3번째 | `rate_limited` |
| 연결 전체 상한에 걸린 `pose` | ack 없음 |

---

## 2. `/predict` (#18)

### 추천안
- 입력 = ARCH 4-1의 다섯 값. 이름에 단위를 붙인다.

| 필드 | 뜻 | 허용 범위 [추론] | `null` |
|---|---|---|---|
| `speed_kms` | 직전 블록 태양풍 속도 평균 | 200 ~ 3000 | 허용(결측) |
| `density_cc` | 밀도 (개/cm³) | 0 ~ 200 | 허용 |
| `bz_gsm_nt` | Bz(GSM) nT | -100 ~ 100 | 허용 |
| `bt_nt` | Bt nT | 0 ~ 100 | 허용 |
| `kp_prev` | 한 블록 전 Kp | 0 ~ 9 | **불가**(없으면 collector가 발행 안 함, 4-1) |

- **내부 전용**: caddy는 `/predict`를 밖으로 전달하지 않는다(어떤 접두 경로로 와도 caddy에서 404). 호출하는 곳은 collector(도커 내부망 `http://api:<포트>/predict`), parity(GitHub 러너의 컨테이너에 직접), 배포 서비스별 확인(Lightsail 러너가 내부망·localhost로)뿐이다. `/docs`에는 남기되 설명에 "내부용"을 적는다.
- **자원 상한** [추론]: 요청 본문 **4 MiB**(20,000행 ≈ 2 MB의 두 배), 넘으면 본문을 다 읽기 전에 **413**. 동시 처리 **1건**, 대기 최대 **5초**, 넘으면 **429** `{"detail":{"code":"predict_busy"}}`. collector는 429면 30초 뒤 한 번만 다시 시도한다.
- **숫자만**: 각 필드는 JSON 숫자(정수·실수) 또는 `null`(태양풍 4개만). 숫자 문자열 `"2"`, `true`/`false`, 배열, 객체는 **422** (pydantic `strict=True`로 자동 변환을 막는다).
- 필드가 **빠진 것**과 **`null`**은 다르다: 빠지면 422, `null`은 결측(NaN)으로 모델에 넣는다. parity 고정 입력에 결측 행이 있으므로 필요(ARCH 5-3).
- 여러 행: `{"rows":[...]}` 1 ~ 20,000행(parity는 시험 구간 2020~2025 약 17,500행을 한 번에).
- 출력 `kp`는 **자르지 않은 원래 값**(parity 비교용). 0~9 자르기·반올림은 `/forecast`에서만.
- 오류
  - 입력 형식·범위·`NaN`·`Infinity` → **422** (FastAPI 기본 형식, pydantic `allow_inf_nan=False`)
  - 모델 없음 → **503** `{"detail":{"code":"model_not_loaded","model_version":"none"}}`
  - 첫 배포(ARCH 5-5) 서비스별 확인은 "`/health`가 `none`이면 `/predict` 503 + `model_not_loaded`를 정상으로 본다"로 정한다 (Codex 리뷰 #22·#23 높음 항목의 기대값)

```json
// POST /predict
{"rows":[
  {"speed_kms":452.1,"density_cc":5.3,"bz_gsm_nt":-3.2,"bt_nt":6.1,"kp_prev":2.33},
  {"speed_kms":null,"density_cc":null,"bz_gsm_nt":-8.0,"bt_nt":9.4,"kp_prev":4.0}
]}
// 200
{"model_version":"2026-11-23-01","predictions":[{"kp":2.4817},{"kp":4.9120}]}
// 503
{"detail":{"code":"model_not_loaded","model_version":"none"}}
// 422 (FastAPI 기본)
{"detail":[{"loc":["body","rows",0,"kp_prev"],"msg":"Field required","type":"missing"}]}
```

### 다른 안
- 한 행씩: 설명이 가장 쉽다. parity가 1만 7천 번 호출(컨테이너 안이라 수십 초) [추론].
- 모델 없음을 200 + 빈 결과: 배포 확인은 쉽지만 "답이 없는데 성공"이라 계약이 흐려진다.

### 이유
- 학습·서빙·parity가 같은 입력 이름과 결측 규칙을 쓰게 한다.

### 테스트 경계값
| 입력 | 기대 |
|---|---|
| `kp_prev` 0 / 9 / 9.01 / -0.01 / 빠짐 / `null` | 200 / 200 / 422 / 422 / 422 / 422 |
| `speed_kms` 200 / 199.9 / `null` / 빠짐 | 200 / 422 / 200 / 422 |
| `bz_gsm_nt` -100 / -100.1 | 200 / 422 |
| `rows` 0개 / 1개 / 20,000개 / 20,001개 | 422 / 200 / 200 / 422 |
| 모르는 필드 추가 | 422 (`extra="forbid"`) |
| `NaN` 문자 그대로 | 422 |
| `kp_prev` `"2"` / `true` / `[2]` / `{"v":2}` / `2`(정수) | 422 / 422 / 422 / 422 / 200 |
| `speed_kms` `"452.1"` / `false` | 422 / 422 |
| 본문 4 MiB / 4 MiB + 1바이트 | 정상 처리 / 413 |
| 처리 중에 두 번째 요청, 5초 안에 끝남 / 5초 넘음 | 200 / 429 `predict_busy` |
| caddy 밖에서 `/predict`(접두 경로 포함) | 404 (api까지 안 감) |
| 모델 없음 + 정상 입력 | 503 `model_not_loaded` |
| 같은 입력 두 번 | 같은 `kp` (결정론) |

---

## 3. `/forecast` (#13·#18)

### 추천안
항상 **200**, 상태는 `status`. 상태를 정하는 순서(now = 서버 UTC, t = now가 속한 3시간 블록 시작):

**예보 선택(먼저 한 건 고름)**: `target_start ≤ now`인 예보 행 중 `target_start` 큰 것 → 같으면 `issued_at` 큰 것 → 같으면 행 `id` 큰 것. 이것을 **선택 예보** P라 한다. `target_start > now`인 행(미래 대상)은 쓰지 않는다. 없으면 P = 없음.

| 순서 | 조건 | `status` | `forecast` | 화면 문구(spec 4-2) |
|---|---|---|---|---|
| 1 | api 모델 `none` | `no_model` | `null` | "모델 준비 중" · 오로라 끔 |
| 2 | P가 있고 `target_start ≤ now < valid_until` | `ok` | P | 예보 Kp·대상·발행·만료 ("예보 시각화(연출) · 밝기 과장"은 화면에 늘 띄우지 않고 **출처 패널에 표시**, #312 ⑥ 사람 11/24) |
| 3 | 블록 t의 발행 시도가 "입력 부족"으로 기록됨 | `input_missing` | P 또는 `null` | "입력 부족으로 새 예보를 내지 못함" + 이전 예보 |
| 4 | now < t + 30분 (아직 시도 전) | `issuing` | P 또는 `null` | **"다음 예보 준비 중"** + 이전 예보 |
| 5 | 그 밖 | `expired` | P 또는 `null` | "예보가 만료됨" + 이전 예보 |
| (화면) | api 응답 없음·5xx·시간 초과 | — | — | "예보를 받지 못함" · 오로라 끔 |

- **"이전 예보" 표시(3·4·5 공통)**: 머리 문구는 위 상태 문구이고, "지난 예보"를 머리 문구로 쓰지 않는다(결정 010 의도). 그 아래 작게 P의 **대상 구간과 만료 시각**을 적는다 — 예 "이전 예보 Kp 2.10 · 대상 12:00~15:00 KST · 15:00 만료". 오로라는 P의 단계 유지(5절).
- **`forecast: null`(3·4·5)**: 예보 행이 하나도 없을 때. 오로라 끔 + 상태 문구 + "예보 없음". 지난 단계를 지어내지 않는다.
- `issuing`이 없으면 **매 블록 경계마다 10분 넘게 "지난 예보"**가 뜬다. 발표 시각(06:00 UTC)이 바로 그 때다.
- **발표 중 한계**: 15:00~15:05 KST(06:00~06:05 UTC)에는 새 예보가 아직 없다(06:10 발행). 발표 화면은 `issuing` — "다음 예보 준비 중" + 03:00~06:00 UTC 블록의 이전 예보를 보인다. 새 예보는 06:10 이후 `ok`.
- 3번은 collector가 "입력 부족" 시도를 DB에 남겨야 한다 → **#15 스키마에 발행 시도 기록 필요**.
- **표시 `kp`(순서 고정)**: ① 모델 값을 0~9로 자름 ② `Decimal(repr(값)).quantize(Decimal("0.01"), ROUND_HALF_UP)`로 소수 2자리 반올림(Python `round()`의 짝수 반올림·float 오차를 쓰지 않음) ③ `storm`·`g_scale`·오로라 단계는 모두 **반올림된 값**으로 판단(G1 ≥ 5, G2 ≥ 6, G3 ≥ 7, G4 ≥ 8, G5 = 9). 화면은 받은 `kp`를 다시 반올림하지 않는다.
- 시각은 모두 ISO 8601 UTC(`Z`). 구간은 `[target_start, target_end)`, `valid_until = target_end`.

```json
{"status":"ok","now":"2026-11-24T06:12:03Z","model_version":"2026-11-23-01",
 "forecast":{"kp":3.67,"storm":false,"g_scale":0,
   "target_start":"2026-11-24T06:00:00Z","target_end":"2026-11-24T09:00:00Z",
   "issued_at":"2026-11-24T06:10:12Z","valid_until":"2026-11-24T09:00:00Z",
   "model_version":"2026-11-23-01"}}

{"status":"issuing","now":"2026-11-24T06:04:00Z","model_version":"2026-11-23-01",
 "forecast":{"kp":2.10,"storm":false,"g_scale":0,
   "target_start":"2026-11-24T03:00:00Z","target_end":"2026-11-24T06:00:00Z",
   "issued_at":"2026-11-24T03:10:08Z","valid_until":"2026-11-24T06:00:00Z",
   "model_version":"2026-11-23-01"}}

{"status":"no_model","now":"2026-11-20T09:00:00Z","model_version":"none","forecast":null}
```
- `forecast.model_version`은 그 예보를 낸 모델, 바깥 `model_version`은 지금 api의 모델(롤백 뒤 달라질 수 있음).

### 다른 안
- 예보 없음을 404/503: HTTP답지만 화면·에이전트가 두 가지 모양을 처리해야 하고, 배포 확인(서비스별 확인)이 503을 실패로 볼 위험.
- `issuing` 없이 4개: 단순하지만 위 블록 경계 문제.
- 만료를 `t+3h`가 아니라 "다음 예보가 나올 때까지"로: ARCH 4-1 변경이라 비추천.

### 이유
- "예보 없음"은 오류가 아니라 정상 상태 중 하나다(spec UC4 E1). 한 모양으로 받으면 #13 상태 판단 함수가 표 하나가 된다.

### 테스트 경계값
| 상황 | 기대 `status` |
|---|---|
| now = `valid_until` − 1초 / = `valid_until` | `ok` / `issuing` |
| 발표 시각: 06:00:00 / 06:05:00 / 06:10:00(발행 전) — 03:00 블록 예보만 있음 | 셋 다 `issuing`, `forecast.target_start` 03:00, `valid_until` 06:00 |
| 06:10:12에 06:00 블록 예보 발행 뒤 06:10:13 | `ok`, `target_start` 06:00 |
| now = t + 29:59, 시도 없음 / t + 30:00 | `issuing` / `expired` |
| t + 10분, 입력 부족 기록 있음 | `input_missing` |
| 모델 `none` + 예보 행 있음 | `no_model` (1번이 먼저) |
| 예보 행 없음, 모델 있음: t+5분 / 입력 부족 기록 / t+40분 | `issuing` / `input_missing` / `expired`, 모두 `forecast: null` → 화면 오로라 끔 + "예보 없음" |
| `target_start`가 now보다 미래인 행만 있음 | 그 행은 안 씀(P 없음) |
| 같은 블록 예보 2개(`issued_at` 06:10, 06:40) | 06:40 것 / `issued_at`도 같으면 `id` 큰 것 |
| 모델 출력 -0.3 / 9.4 | `kp` 0.00 / 9.00 |
| 모델 출력 4.994999 / 4.995 / 6.995 | `kp` 4.99·`storm` false / 5.00·true·`g_scale` 1 / 7.00·`g_scale` 3 |
| 모델 출력 -0.004 / 9.004 | `kp` 0.00 / 9.00 |
| 표시 Kp 4.99 / 5.00 / 6.00 / 9.00 | `g_scale` 0 / 1 / 2 / 5, `storm` false / true / true / true |

---

## 4. 음악 동시 재생 허용 시차 (#11)

### 추천안
- **계약**: 곡 위치 = `(서버 시각 − epoch_ms) mod duration_ms`. `epoch_ms`는 고정 상수(예: 2026-11-24 00:00 UTC) — room 재시작·배포 때도 위치가 안 튀고 room에 상태가 없다.
- 서버 시각 = `Date.now() + offset`, offset은 `ping` 5번 중 **RTT가 가장 짧은 것**으로 `server_ms − (t0 + RTT/2)`.
- **허용 시차: 두 브라우저의 재생 위치 차이 ≤ 250 ms**.
- 보정: 각 브라우저는 2초마다 자기 위치와 계산값을 비교해 **100 ms 넘게** 어긋나면 그 위치로 맞춘다. 탭 복귀(`visibilitychange`)·재접속 때는 바로 맞춘다.
  - 둘이 각각 ±100 ms 안이면 서로 차이는 최대 200 ms + 측정 오차 → 250 ms 안 [추론].
- 곡 정보 `web/music/catalog.json `tracks``: `{track_id, title, artist, license, license_url, source_url, file, duration_ms}`. 덧붙임(제안, 2026-11-23, #274 사람 11/23, 사람 병합 때 확정): 선택 `key`(조성, 예 `"Db major"`·`"A major"` — 표정 소리를 그 조성 5음계로, 없으면 「달빛」 D♭장조)·`key_source`(근거 URL).

### 측정 방법
1. 같은 PC에서 브라우저 2개(Chrome·Edge, 또는 창 2개)로 입장 — 같은 시계라 시계 차이가 빠진다.
2. `?debug=sync`일 때 1초마다 `{wall_ms: Date.now(), pos_ms: audio.currentTime*1000}`를 콘솔에 남긴다.
3. **공통 기준**: 두 기록의 `wall_ms`는 정확히 같지 않으므로 각 줄을 `base = (wall_ms − pos_ms) mod D`(D = `duration_ms`, 재생 속도 1 가정)로 바꾼다. 같은 PC 시계라 `base`가 같으면 같은 지점을 듣는 것이다. 브라우저 1의 각 줄과 `wall_ms`가 가장 가까운(500 ms 이내) 브라우저 2의 줄을 짝짓고, 차이 = **순환 거리** `min(|a−b|, D − |a−b|)`(a, b = 두 `base`). 짝이 없는 줄은 뺀다.
4. **60초 동안 최댓값**을 PR에 적는다. 한쪽 탭을 30초 다른 탭으로 옮겼다 돌아온 뒤 다시 60초. 곡이 한 바퀴 도는 경계가 측정 구간에 들어가도 순환 거리라 튀지 않는다.
5. 자동 테스트: 위치 계산 함수(경계값), 순환 거리 함수, 보정 판단 함수만(보정 판단도 순환 거리로 어긋남을 잰다). 실제 소리 지연(블루투스 이어폰의 출력 지연 등)은 재지 않는다 — 한계로 적는다.

### 다른 안
- 100 ms: 박자 단위로 맞음. `<audio>` 위치 이동 정밀도·탭 타이머 때문에 어렵다 [추론].
- 500 ms: 쉽다. 다른 사람이 표정을 박자에 맞춰 보낼 때 어긋남이 보일 수 있다 [추론].

### 이유
- 사람들은 각자 다른 방에서 자기 소리만 듣는다. 귀로 두 소리를 비교할 일이 없으므로 "같은 지점을 듣는다"는 느낌에는 수백 ms면 충분하다 [추론].

### 테스트 경계값
| 입력 | 기대 |
|---|---|
| 서버 시각 = `epoch_ms` / `epoch_ms + duration_ms` / `+ duration_ms − 1` | 위치 0 / 0 / `duration_ms − 1` |
| 서버 시각 < `epoch_ms` | 음수가 아닌 위치(나머지를 양수로) |
| 내 어긋남 100 ms / 101 ms | 보정 안 함 / 보정 |
| 순환 거리: a = 100, b = D − 100 | 200 (D − 200 아님) |
| 순환 거리: a = 0, b = D/2 | D/2 |
| 보정 판단: 내 위치 D − 50, 계산값 40 | 어긋남 90 → 보정 안 함 |
| 측정 최대 차이 250 ms / 251 ms | 통과 / 실패 |

---

## 5. Kp → 오로라 연출 (#13)

### 추천안 — 5단계, 경계는 "이상(≥)"
| 단계 | 표시 Kp | 밝기(0~1) | 범위: 자기위도 아래 끝 [추론, 근사 66° − 2·Kp를 단계 대표값으로] | 뜻 |
|---|---|---|---|---|
| 0 | < 2.00 | 0.15 | 64° | 아주 희미함(오로라 고리는 늘 있음) |
| 1 | 2.00 ~ < 4.00 | 0.35 | 60° | 약함 |
| 2 | 4.00 ~ < 5.00 | 0.60 | 57° | 보통 |
| 3 | 5.00 ~ < 7.00 | 0.85 | 54° | 폭풍 G1~G2 |
| 4 | ≥ 7.00 | 1.00 | 50° | 강한 폭풍 G3 이상 |

- 단계 사이는 30초에 걸쳐 바뀐다. "움직임 줄이기"면 커튼 일렁임을 멈추고 밝기만.
- 상태별: `ok` → 표 그대로. `issuing`·`input_missing`·`expired` → 이전 예보(P)의 단계 유지 + 3절 문구(대상·만료 표시), 이때 `forecast: null`이면 **끔** + "예보 없음". `no_model`·응답 없음 → **오로라 끔**(단계 0도 그리지 않음 — 예보가 없는데 그리면 연출이 사실처럼 보인다).
- 5.00 경계가 3-c의 `storm`과 같아서 화면과 api가 어긋나지 않는다.
- 정지궤도(동경 140.7°)에서 보면 북쪽 고리는 시베리아·알래스카 쪽 가장자리, 남쪽은 남극 쪽이다. 위치를 어떻게 그릴지는 #13 구현 판단 [추론].

### 다른 안
- 연속(밝기 = Kp/9): 부드럽지만 경계값 테스트가 흐리고 "몇부터 폭풍인지" 설명이 어렵다.
- 3단계(끔·보통·폭풍): 단순하지만 잔잔한 날(결정 006 "그대로")에 변화가 거의 없다.

### 이유
- Kp는 1/3 단위(4.67, 5.00 …)로 발표되므로 정수 경계가 자연스럽고, G 등급과 맞는다.

### 테스트 경계값
| 입력 | 기대 단계 |
|---|---|
| 0.00 / 1.99 / 2.00 | 0 / 0 / 1 |
| 3.99 / 4.00 / 4.99 | 1 / 2 / 2 |
| 5.00 / 6.99 / 7.00 / 9.00 | 3 / 3 / 4 / 4 |
| `status: no_model`, 응답 없음 | 끔 |
| `status: expired`, 이전 예보 5.33 | 3 + "예보가 만료됨" + 이전 예보 대상·만료 |
| `status: issuing` / `input_missing` / `expired` + `forecast: null` | 끔 + "예보 없음" |
| `kp: null` 또는 숫자 아님 | 끔 |

---

## 6. 지구 사진 메타 (#12, 결정 003 — 히마와리만)

### 추천안
- collector가 10분마다 받아 `images/earth/<관측시각>.png`로 저장 → **그다음** `latest.json`을 임시 파일 + 이름 바꾸기로 교체(사진과 메타가 어긋나지 않게). caddy가 `/images/earth/`를 준다. 24시간 지난 파일은 지운다(ARCH 10). **단 지금 `latest.json`의 `image`가 가리키는 사진은 나이와 관계없이 지우지 않는다**(수집 장애가 길어져도 마지막 사진 유지). `latest.json`을 읽지 못하면 그 회차 정리를 건너뛴다.
- 화면은 `latest.json`을 읽고 그 안의 `image`를 받는다(파일 이름에 시각이 있어 캐시 문제도 없다).

```json
// GET /images/earth/latest.json
{"schema":1,
 "satellite":"Himawari-9",
 "product":"True Color Reproduction",
 "observed_at":"2026-11-24T05:50:00Z",
 "fetched_at":"2026-11-24T06:06:41Z",
 "image":"/images/earth/20261124T055000Z.png",
 "width":1100,"height":1100,
 "source":{"name":"Meteorological Satellite Center of JMA",
           "url":"https://www.data.jma.go.jp/mscweb/data/himawari/",
           "via":"NICT himawari8.nict.go.jp"},
 "credit":"JMA, NOAA/NESDIS, CSU/CIRA",
 "edited":true,
 "edits":["tiles joined","resized","mapped onto a 3D sphere"]}
```
- 화면 문구(출처 패널, `dalmeong_satellite_terms.md` 1-1·1-3 조건): "지구 — 히마와리-9 실제 관측 사진, 2026-11-24 14:50 KST 촬영. 출처: JMA 기상위성센터 웹사이트 (JMA, NOAA/NESDIS, CSU/CIRA). 크기를 바꾸고 3D 구에 입혀 가공했습니다." + 장면 구석 짧은 표시 "히마와리-9 · 14:50 촬영".
- 받는 곳: NICT `D531106/latest.json` + 타일. **NICT 자체 이용 조건은 미확인**(`satellite_terms` 1-2) → 사람이 위험을 받아들일지 정한다.
- 갱신 실패: 마지막 사진과 그 촬영 시각을 그대로(spec UC3 E2). 촬영 후 60분이 넘으면 "사진 갱신 지연" 덧붙임. 한 장도 없으면 지구를 그리지 않고 "지구 사진 없음"(지어내지 않음).

### 다른 안
- 고정 이름 `latest.png` + `latest.json`: 단순하지만 둘 중 하나만 바뀐 순간·브라우저 캐시로 사진과 시각이 어긋날 수 있다.
- NOAA AWS `noaa-himawari9`(L1b): 공식 공개 경로지만 트루컬러를 직접 합성해야 한다(1단계 A 범위 초과) [추론].

### 이유
- JMA 약관의 의무(출처 표기, 가공 사실 명기)와 TCR 최소 크레딧을 메타에 필드로 두면 화면이 빠뜨릴 수 없다.

### 테스트 경계값
| 입력 | 기대 |
|---|---|
| 촬영 후 59:59 / 60:00 | 보통 / "사진 갱신 지연" |
| `satellite` ≠ `"Himawari-9"`, 필드 빠짐, JSON 깨짐 | 무시하고 지난 사진 유지 |
| `latest.json` 없음 + 지난 사진도 없음 | 지구 안 그림 + "지구 사진 없음" |
| `edited: true` | 가공 문구 표시 / `false`여도 화면은 3D 매핑이라 표시 [추론] |
| 25시간 된 파일(`latest.json`이 안 가리킴) | 정리 대상 |
| 수집 30시간 장애 뒤 정리: `latest.json`이 가리키는 30시간 된 사진 | 보존(다른 24시간 넘은 파일만 삭제) |
| `latest.json` 깨짐·없음 상태에서 정리 | 아무것도 지우지 않음 |

---

## 7. 결정 006 지연 측정 필드 (#9, 부하 시험은 1단계 A 이후)

### 추천안
| 필드 | 어디 | 값 |
|---|---|---|
| `ts_ms` | `snapshot` | 서버가 보낼 때의 UTC 밀리초(정수, `time.time_ns() // 1_000_000`) |
| `seq` | `snapshot` | 서버 프로세스 시작 때 0, 스냅샷마다 1씩. 모든 클라이언트에 같은 값 |
| `server_ms` | `ping` ack, `welcome` | 시계 차이 보정용(4절과 같이 씀) |

- 클라이언트(부하 시험 스크립트, `dalmeong_load_sound.md` 1-2)가 계산:
  - 방송 지연 = `수신 시각 + offset − ts_ms` → p50/p95/p99
  - 놓친 스냅샷 = 연결 구간마다 `(마지막 seq − 첫 seq + 1) − 받은 개수`
  - `seq`가 줄어들면 서버 재시작 → 새 구간으로 센다
  - RTT는 `ping` ack로 따로(시계 차이 영향 없음)
- 서버 쪽: 스냅샷 간 `ts_ms` 간격(100 ± 20 ms 밖 비율) = 서버가 밀렸는지.
- 합격 기준 후보(부하 시험 이슈에서 사람이 정함) [추론]: 30명, p95 지연 < 200 ms, 놓친 스냅샷 < 1%.
- 크기: 두 필드 합쳐 약 35바이트 — 1절 상한 안.

### 다른 안
- `ping` RTT만(계약 변경 없음): 방송 경로·놓친 수를 못 잰다.
- `boot_id`도 추가: 재시작을 확실히 알지만 바이트·설명 거리가 늘어난다. `seq` 감소로 충분하다 [추론].

### 이유
- 발표에서 "30명일 때 지연 p95 몇 ms, 놓친 비율 몇 %"를 숫자로 말하려면 서버가 보낸 시각과 순번이 메시지 안에 있어야 한다.

### 테스트 경계값
| 입력 | 기대 |
|---|---|
| 연속 스냅샷 두 개 | `seq` 차이 1, `ts_ms` 증가 |
| 서버 재시작 직후 첫 스냅샷 | `seq` 0 |
| 클라이언트 계산: seq 10, 11, 13 받음 | 놓친 1개 |
| `ping {t0}` | ack에 정수 `server_ms` |
| `ping` 초당 3번째 | 버림(ack 없음) |

## 8. 덧붙임 (2026-11-19, #18 질문에 사람이 추천안 채택 — Q18)
- `/health`에 수집 상태를 객체로: `"collector": {"last_success_at": "<UTC ISO8601 | null>", "state": "fresh" | "stale" | "none"}`. `fresh`는 마지막 성공이 10분 이내, `stale`은 그보다 오래됨, `none`은 기록 없음.
- 수집 성공 기록은 DB의 새 표 `collector_runs(id, finished_at, ok)`(추가만 마이그레이션). 수집기(#19)는 한 번 돌 때마다 한 행, api는 `ok=true` 중 최신 `finished_at`을 읽는다.
- api 모델 위치: `${MODEL_DIR}/${MODEL_VERSION}/model.onnx`(`MODEL_DIR` 기본 `/models`, 읽기 전용 마운트). `MODEL_VERSION`이 비었거나 파일이 없으면 `model_version: "none"`으로 시작(ARCHITECTURE 5-5). 버킷 `models/<버전>/`과 같은 모양이라 승격·롤백은 `.env`의 `MODEL_VERSION`만 바꾼다.

## 9. 덧붙임 (2026-11-19, Q21): 계약에 없던 예보 응답
- `/forecast`의 `status`가 5개 중 어느 것도 아니거나, `status: ok`인데 `forecast`가 없음·필수 필드(`issued_at`, `target_start`, `valid_until`, `kp`) 누락·형식 오류·`storm`/`g_scale`이 Kp와 안 맞으면 → 화면은 **"예보를 받지 못함"**을 띄우고 오로라를 **즉시 끈다**(30초 보간은 유효한 단계 사이에만). 같은 처리를 테스트로 고정한다.

## 10. 덧붙임 (2026-11-20, Q49): 최근 24시간 지구 사진 목록 (#43·#21)
- 6절에 **추가만** 한다(`latest.json`·사진 파일·정리 규칙은 그대로). 지구 타임랩스(#43)가 고정 샘플 대신 수집기가 실제로 받은 최근 24시간 사진을 돌리게 하려는 목록이다.
- 경로: `GET /images/earth/recent.json` — `latest.json`과 같은 폴더, caddy가 같이 준다.
- 쓰는 때: 수집기가 **매 회차 끝에**(사진 받기·`latest.json` 교체·정리 다음, 받기 실패·"이미 최신" 회차 포함) 지금 폴더에 **실제로 있는** 사진으로 만들어 임시 파일 + 이름 바꾸기로 교체한다. 정리로 지운 사진이 다음 목록에 남지 않게 하려는 순서다. `latest.json`을 읽지 못하면 그 회차에는 `recent.json`을 건드리지 않는다(6절 정리 규칙과 같음).
- 고르기(최대 **145장**, #43 결정 018 Q137로 바뀜 — 사람 병합 때 확정. 전에는 매시 정각 25장): 기준 = `latest.json`이 가리키는 사진(가장 최근). 기준과 그보다 24시간 이내(기준 − 24시간 **포함**)의 **10분 칸(분이 10의 배수·초 00) 사진** + 기준 사진. 화면은 화면 시각의 두 장만 들고 있으므로 목록이 길어도 메모리는 같다. 기준보다 새 파일(교체 중)·이름 규칙(`YYYYMMDDTHHMMSSZ.png`)에 안 맞는 파일은 뺀다. 10분 칸 사진이 받기 실패로 없으면 그 칸은 비운다(지어내지 않음, 화면은 실제 시각 간격으로 섞는다).
- 정렬: `observed_at` 오래된 것 → 새것. **마지막 = `latest.json`의 사진**(타임랩스는 항상 지금에서 끝남). 같은 시각은 한 번만.
- 빈 목록: 기준 사진 파일이 없으면 `frames: []`로 쓴다.

```json
// GET /images/earth/recent.json
{"schema":1,
 "satellite":"Himawari-9",
 "product":"True Color Reproduction",
 "generated_at":"2026-11-24T06:06:42Z",
 "window_hours":24,
 "frames":[{"observed_at":"2026-11-23T05:50:00Z","image":"/images/earth/20261123T055000Z.png"},
           {"observed_at":"2026-11-23T06:00:00Z","image":"/images/earth/20261123T060000Z.png"},
           "…",
           {"observed_at":"2026-11-24T05:50:00Z","image":"/images/earth/20261124T055000Z.png"}],
 "width":1100,"height":1100,
 "source":{"name":"Meteorological Satellite Center of JMA",
           "url":"https://www.data.jma.go.jp/mscweb/data/himawari/",
           "via":"NICT himawari8.nict.go.jp"},
 "credit":"JMA, NOAA/NESDIS, CSU/CIRA",
 "edited":true,
 "edits":["tiles joined","resized","mapped onto a 3D sphere"]}
```
- `generated_at`·`window_hours`·`frames`만 새 필드이고 나머지는 6절 `latest.json`과 같은 이름·값(출처·가공 문구를 화면이 빠뜨리지 않게).
- 화면이 받는 법:
  - 목록이 없음(404)·JSON 깨짐·`schema` ≠ 1·`satellite` ≠ `"Himawari-9"`·`frames`가 배열이 아님 → 목록 전체를 버리고 **저장소 샘플**로 조용히 대신한다(오류 문구 없음). 출처 패널에 "샘플"이라고 적는다.
  - 프레임 하나의 `observed_at`이 `Z`로 끝나는 UTC 시각이 아니거나 `image`가 `/images/earth/`로 시작하지 않으면 **그 장만** 뺀다.
  - 마지막(가장 최근) 장이 지금(브라우저 시각)보다 24시간 넘게 지났으면 목록 전체가 오래된 것으로 보고 샘플로 대신한다. 그보다 짧은 장애는 수집기 정리(24시간)로 목록이 저절로 줄어든다.
  - 사진 한 장을 못 받으면(정리와 엇갈림 등) 그 장만 뺀다.
  - 남은 장이 2장 미만이면 샘플로 대신한다.

### 테스트 경계값
| 입력 | 기대 |
|---|---|
| 기준 05:50, 사진 10분마다 25시간치 | 23일 05:50 ~ 24일 05:50 10분 칸 145장(24×6 + 기준), 오래된 순, 마지막 05:50 |
| 기준 06:00, 정확히 24시간 전 06:00 사진 있음(10분마다) | 포함(145장), 기준 06:00은 한 번만 |
| 기준보다 24시간 10분 전 10분 칸 사진(정리 전) | 제외 |
| 10분 칸 밖 사진(예: 05:45) | 제외 |
| 기준보다 새 파일, `.tmp`·이름 규칙 밖 파일 | 제외 |
| 10분 칸 사진 하나가 빠짐 | 그 칸 없이 144장 |
| 기준 사진 파일 없음 / 폴더에 사진 없음 | `frames: []` |
| `latest.json` 깨짐·없음 | `recent.json` 그대로 둠 |
| 받기 실패 회차 | 정리 뒤 목록을 다시 씀(지운 사진은 목록에서 빠짐) |
| 화면: 목록 404·JSON 깨짐·`satellite` 다름 | 샘플, 출처 패널 "샘플" |
| 화면: 형식 틀린 프레임 1장 | 그 장만 빼고 돌림 |
| 화면: 마지막 장이 지금보다 24시간 0분 1초 전 / 23시간 59분 전 | 샘플 / 목록 그대로 |
| 화면: 유효한 장 1장, 사진 받기 실패로 1장만 남음 | 샘플 |

## 11. 덧붙임 (2026-11-20, 결정 016·Q55·Q56 A): 최근 24시간 적외선 구름 목록 (#43·#21)
- 6절·10절에 **추가만** 한다(기존 `latest.json`·`recent.json`·정리 규칙은 그대로). 지구 타임랩스가 낮밤(지금 사진)은 고정한 채 **구름만 10분 간격으로 흐르게** 겹치려는 목록이다. 밤에도 구름이 보여야 해서 가시광이 아니라 적외선을 쓴다.
- 원천: NICT의 히마와리-9 **밴드 13(10.4 µm, 적외 창 — 옛 MTSAT IR1을 잇는 밴드, JMA AHI 밴드 표)**. 최신 시각 `https://himawari8.nict.go.jp/img/FULL_24h/latest.json`의 `date`, 타일 `…/img/FULL_24h/B13/2d/550/YYYY/MM/DD/HHMMSS_x_y.png` 4장. 타일은 흰색 + 투명도(구름이 차가울수록 진함) 그림이다.
- 사진 파일: `/images/earth/ir/<관측시각 YYYYMMDDTHHMMSSZ>.jpg` — 타일 4장의 **투명도 채널만** 붙인 1100×1100 **흑백 JPEG**(품질 80). 밝을수록 구름(꼭대기가 차가움), 0에 가까우면 맑음·따뜻한 지표. 원판의 위치·크기는 6절 실사 사진과 같다(같은 2d 격자). 임시 파일 + 이름 바꾸기로 쓴다.
- 받기: 10분마다(6절과 같은 회차). 이미 그 시각 파일이 있으면 받지 않는다. 받기에 실패하거나 타일에 투명도 채널이 없으면(원천 형식이 바뀜) 그 회차는 건너뛰고 기존 파일을 그대로 둔다. 빠진 10분은 메우지 않는다(지어내지 않음, 화면은 실제 시각 간격으로 섞는다).
- 정리: 지금(수집기 시각)보다 24시간 넘게 지난 적외선 사진을 지운다. 단 **폴더에서 가장 최근 사진 한 장은 나이와 관계없이 남긴다**(긴 장애 뒤에도 빈 폴더가 되지 않게).
- 목록: `GET /images/earth/ir/recent.json` — 매 회차 끝(받기·정리 다음, 받기 실패 회차 포함)에 폴더에 **실제로 있는** 사진으로 교체. 기준 = 폴더에서 가장 최근 사진. 기준 − 24시간(포함) ~ 기준의 **모든** 사진(정각만이 아님, 최대 145장), 오래된 순, 마지막 = 기준. 이름 규칙 밖·`.tmp`는 뺀다. 사진이 없으면 `frames: []`.

```json
// GET /images/earth/ir/recent.json
{"schema":1,
 "satellite":"Himawari-9",
 "product":"Infrared Band 13 (10.4 µm)",
 "band":13,
 "generated_at":"2026-11-24T06:06:42Z",
 "window_hours":24,
 "interval_minutes":10,
 "frames":[{"observed_at":"2026-11-23T05:50:00Z","image":"/images/earth/ir/20261123T055000Z.jpg"},
           "…",
           {"observed_at":"2026-11-24T05:50:00Z","image":"/images/earth/ir/20261124T055000Z.jpg"}],
 "width":1100,"height":1100,
 "pixel":"grayscale, brighter = colder cloud top",
 "source":{"name":"Meteorological Satellite Center of JMA",
           "url":"https://www.data.jma.go.jp/mscweb/data/himawari/",
           "via":"NICT himawari8.nict.go.jp"},
 "credit":"JMA",
 "edited":true,
 "edits":["tiles joined","layer opacity taken as grayscale","resized","overlaid on true color image","mapped onto a 3D sphere"]}
```
- `credit`은 실사(6절)의 CSU/CIRA·NOAA 문구가 True Color 합성 크레딧이라 적외선 단일 밴드에는 JMA만 둔다.
- 화면이 받는 법: 10절 "화면이 받는 법"과 같다(목록 404·깨짐·`schema` ≠ 1·`satellite` 다름·`frames` 배열 아님 → 저장소 샘플로 조용히 대신하고 출처 패널에 "샘플" / 틀린 장·못 받은 장은 그 장만 뺌 / 마지막 장이 브라우저 지금보다 24시간 넘게 지남 → 샘플 / 남은 장 2장 미만 → 샘플). 다만 `image`는 `/images/earth/ir/`로 시작해야 하고 `band`가 13이 아니면 목록 전체를 버린다.
- 출처 패널: "구름: 최근 24시간 적외선, 10분 간격"(결정 016).

### 테스트 경계값
| 입력 | 기대 |
|---|---|
| 최신 05:50, 10분마다 25시간치 | 23일 05:50 ~ 24일 05:50 = 145장, 오래된 순, 마지막 05:50 |
| 기준보다 24시간 10분 전 사진(정리 전) | 목록에서 제외 |
| 10분 하나가 빠짐 | 그 장 없이 144장 |
| 이미 그 시각 파일 있음 | 타일을 받지 않음 |
| 타일에 투명도 채널 없음·타일 하나 실패 | 그 회차 파일 안 씀, 기존 그대로, 목록은 다시 씀 |
| 지금보다 24시간 1초 전 사진 / 24시간 정각 사진 | 삭제 / 남김 |
| 30시간 장애 뒤(가장 최근 사진도 30시간 전) | 가장 최근 1장은 남김 |
| 폴더에 사진 없음 | `frames: []` |
| 화면: `band` ≠ 13·`image`가 `/images/earth/ir/` 밖 | 목록 전체 샘플 / 그 장만 뺌 |

## 덧붙임 (2026-11-20, 결정 017 — Q50·Q51·Q52): 수집 회차
- **주기**: 관측·정답 수집은 **5분마다** 한 회차. 반복 실행은 배포 일정(#22)이 맡는다.
- **성공 기준**: `collector_runs.ok`는 **태양풍 두 원본(plasma·mag)** 을 받아 저장했을 때 `true`. Kp 원본(NOAA SWPC·GFZ)의 실패는 `detail`에 기록만 하고 `ok`를 바꾸지 않는다(지수 하나가 멈춰도 `/health`의 `collector.state`·배포 확인이 막히지 않게). 8절의 "수집 성공" = 이 `ok`.
- **`detail` 칸 유지**: `collector_runs(id, finished_at, ok, detail)`. `detail`은 원본별 결과 한 줄(예 `plasma=+12 mag=304 kp_swpc=+0 kp_gfz=실패(...)`)로 실패 이유 확인용이다. api는 읽지 않는다.

## 12. 덧붙임 (2026-11-20, Q71·Q72): 달 라디오 — 공용 채널 이어 틀기, 개인 채널
4절(한 곡 반복)을 **곡 목록**으로 넓힌다. 4절의 허용 시차(≤ 250 ms)·ping 보정·2초마다 100 ms 넘으면 맞춤·탭 복귀 때 바로 맞춤은 그대로 쓴다. 4절의 `welcome.track`(`epoch_ms` 기준)은 이 절의 클라이언트가 쓰지 않는다(필드는 남겨 둠, 옛 화면 호환).

**공용 채널(함께 듣기)** — 모두 같은 곡을 같은 시각에 듣는다. 다음 곡은 room이 고른다.
- room이 지금 곡 `music = {track_id, started_at_ms, duration_ms}`를 가진다(`started_at_ms`는 서버 시각 ms).
- 곡 위치 = `서버 시각 − started_at_ms`. `< 0`이면 **곡 사이 쉼**(소리 없음), `≥ duration_ms`이면 끝남(다음 `music`을 기다리며 소리 없음).
- 곡이 끝나는 시각(`started_at_ms + duration_ms`)에 room이 다음 곡을 고르고 **모두에게 `music` 이벤트**를 보낸다. 다음 곡 `started_at_ms` = `max(앞 곡 끝 + 3000, 고른 시각)` — **곡 사이 3초 쉼**. 새 곡은 8초 페이드 인(4절 화면 규칙과 같음).
- **새로 들어온 사람**: `welcome`에 `music`(같은 모양)을 넣는다 → 그 곡의 지금 위치부터 듣는다.
- **고르기**: 지금 예보 단계의 곡 묶음에서 무작위. **최근 들은 2곡은 피한다**(묶음에 남는 곡이 없으면 최근 1곡만 피하고, 그래도 없으면 아무 곡). 들어올 때마다 같은 곡이 아니다.
- **예보 단계** [추론, 5절 오로라 단계에 맞춤]: room이 api `/forecast`(3절)를 읽어 `forecast.kp`로 정한다 — `kp < 4.00` **잔잔**(오로라 단계 0~1), `4.00 ≤ kp < 5.00` **활동**(단계 2), `kp ≥ 5.00` **폭풍**(단계 3~4, `storm`과 같은 경계). `status`가 `ok`가 아니어도 `forecast`(이전 예보 P)가 있으면 그 `kp`를 쓴다(5절과 같음). `no_model`·`forecast: null`·응답 없음·형식 오류면 **잔잔**.
- **곡 묶음**: room 설정 파일(곡 `track_id`·`duration_ms`·단계). 비어 있는 단계는 잔잔 묶음으로 대신한다. 지금은 「달빛」·「녹턴」 둘 다 잔잔. `track_id`는 화면 `web/music/catalog.json`과 같아야 한다.
- room 재시작 때는 새 곡을 처음부터 고른다(재접속한 사람은 새 `welcome`을 받음) [추론, 4절의 "재시작에도 위치 안 튐"보다 약해짐 — 무작위 선곡의 대가].

**개인 채널** — 화면 안에서만. room에 메시지를 보내지 않는다(다른 사람은 모름).
- 곡 목록에서 하나를 고르면 그 사람만 처음부터 듣고, 끝나면 **같은 곡을 반복**한다. 시각 맞춤 없음.
- **"공용으로 돌아가기"** 하나로 공용 채널로 돌아간다(그때 공용 곡의 지금 위치로). 반복·다음 곡 같은 설정은 넣지 않는다(힐링 게임, 선택지를 적게 — Q72).

```json
// server → client
{"event":"welcome","data":{"id":7,"server_ms":1795500000180,"n":12,"max":30,
  "track":{"track_id":"c3","duration_ms":312000,"epoch_ms":1795478400000},
  "music":{"track_id":"borodin-notturno-musopen-2012","started_at_ms":1795499800000,"duration_ms":547360}}}
{"event":"music","data":{"track_id":"clair-de-lune-goedhart-2011","started_at_ms":1795500350360,"duration_ms":304089}}
```

### 테스트 경계값
| 입력 | 기대 |
|---|---|
| 같은 서버 시각에 들어온 두 사람 | 같은 `music`(같은 `track_id`·`started_at_ms`) |
| 곡 끝 시각 E − 1 ms / E | 지금 곡 그대로 / 다음 곡, `started_at_ms` = E + 3000 |
| 늦게 고름(E + 10초, 모두 나가 있었음 등) | `started_at_ms` = 고른 시각 |
| 묶음 4곡, 최근 2곡 A·B | 다음은 C 또는 D만 (여러 번 뽑아도 A·B 안 나옴) |
| 묶음 2곡 A·B, 최근 A·B (마지막 B) | A (최근 1곡만 피함) |
| 묶음 1곡 | 그 곡 |
| 위치: 서버 시각 = `started_at_ms` − 1 / `started_at_ms` / + `duration_ms` − 1 / + `duration_ms` | 쉼 / 0 / `duration_ms` − 1 / 끝남 |
| `kp` 3.99 / 4.00 / 4.99 / 5.00 | 잔잔 / 활동 / 활동 / 폭풍 |
| `status: expired` + 이전 예보 `kp` 5.33 | 폭풍 |
| `no_model`, `forecast: null`, 응답 없음, `kp` 숫자 아님 | 잔잔 |
| 폭풍 묶음이 비었는데 단계 폭풍 | 잔잔 묶음에서 고름 |
| 개인 채널: 곡 끝 | 같은 곡 처음부터, room 메시지 없음 |

## 13. 덧붙임 (2026-11-20, #12·결정 016): 최근 7일 태양 사진 목록 — **보관 기간·간격은 20-2절(약 4일·10분 칸)이 대신함**
- 기존 절에 **추가만** 한다. 번호: 10·11(#78)·11(#91)·12(#98)가 다른 PR에 있어 13으로 둔다. 태양 타임랩스(#58)가 사람이 직접 받던 사진 대신 수집기가 받은 최근 7일을 돌리게 하려는 목록이다.
- 원천: SDO AIA 193Å browse 1024px `https://sdo.gsfc.nasa.gov/assets/img/browse/YYYY/MM/DD/YYYYMMDD_HHMMSS_1024_0193.jpg`(약 10분 간격). 표기 "Courtesy of NASA/SDO and the AIA science team", browse 사진은 과학 분석용이 아님.
- 사진 파일: `/images/sun/<관측시각 YYYYMMDDTHHMMSSZ>.jpg` — 원본 그대로(다시 압축하지 않음). 임시 파일 + 이름 바꾸기로 쓴다. JPEG가 아니거나 10,000바이트 미만인 응답은 저장하지 않는다.
- 받기: 수집기가 **1시간마다**. 날짜 폴더 목록(하루 약 1.6MB)은 가진 가장 최근 사진의 날짜부터 오늘까지만 읽는다. 가진 사진이 150장 미만이거나 가장 최근 사진이 7일보다 오래됐으면 8일치를 읽어 빈 시간을 메운다. 없는 사진을 **새것부터** 받는다.
- 고르기(목록과 정리가 같은 규칙, 최대 **169장**): 기준 = 가장 최근 사진. 기준 − 7일(**포함**) ~ 기준 사이의 **매시 정각마다 가장 가까운 사진 한 장**(정각과 ±20분 이내, 같은 거리면 이른 쪽) + 기준. 정각 기준이라 지난 시간의 사진은 회차가 바뀌어도 그대로다. 사진이 없는 시간은 비운다(지어내지 않음).
- 정리: 매 회차, 폴더 사진으로 고른 것 **밖의** 사진을 지운다(지난 회차의 '지금' 사진, 7일 밖). 기준(가장 최근) 사진은 늘 남는다. 이름 규칙 밖·`.tmp`는 건드리지 않는다.
- 목록: `GET /images/sun/recent.json` — 매 회차 끝(받기·정리 다음, 받기 실패 회차 포함)에 폴더에 **실제로 있는** 사진으로 교체. 오래된 순, 마지막 = 기준. 사진이 없으면 `frames: []`.
- 개발 서버: `npm run dev` 전에 같은 코드로 한 회차를 `web/public/images/sun/`에 받는다(30초까지 기다리고 나머지는 뒤에서, 실패해도 서버는 뜸). 같은 주소로 읽는다. git에는 넣지 않는다.

```json
// GET /images/sun/recent.json
{"schema":1,
 "instrument":"SDO/AIA",
 "wavelength_a":193,
 "generated_at":"2026-11-24T06:05:00Z",
 "window_hours":168,
 "interval_minutes":60,
 "frames":[{"observed_at":"2026-11-17T06:00:00Z","image":"/images/sun/20261117T060000Z.jpg"},
           "…",
           {"observed_at":"2026-11-24T05:50:00Z","image":"/images/sun/20261124T055000Z.jpg"}],
 "width":1024,"height":1024,
 "disk_fraction":0.79,
 "source":{"name":"NASA/SDO","url":"https://sdo.gsfc.nasa.gov/data/","via":"sdo.gsfc.nasa.gov browse 1024px"},
 "credit":"Courtesy of NASA/SDO and the AIA science team",
 "edited":true,
 "edits":["bottom time label hidden","mapped onto a disk in the sky"]}
```
- `disk_fraction`: 사진 너비 대비 태양 원판 지름(browse 1024px 기준 0.79, 화면이 크기를 실제 각도로 맞출 때 씀).
- 화면이 받는 법:
  - 목록이 없음(404)·JSON 깨짐·`schema` ≠ 1·`instrument` ≠ `"SDO/AIA"`·`frames`가 배열이 아님 → 목록 전체를 버리고 **저장소 샘플**(`/sun/frames.json`)로 조용히 대신한다. 출처 패널에 "샘플"이라고 적는다.
  - 프레임 하나의 `observed_at`이 `Z`로 끝나는 UTC 시각이 아니거나 `image`가 `/images/sun/`으로 시작하지 않으면 **그 장만** 뺀다.
  - 마지막 장이 지금(브라우저 시각)보다 7일 넘게 지났으면 샘플로 대신한다. 남은 장이 2장 미만이어도 샘플.

### 테스트 경계값
| 입력 | 기대 |
|---|---|
| 기준 05:50, 사진 10분마다 8일치 | 7일 전 06:00 ~ 오늘 05:00 정각 168장 + 05:50 = 169장, 마지막 05:50 |
| 기준 06:00 정각, 정확히 7일 전 06:00 사진 있음 | 포함(169장), 기준은 한 번만 |
| 정각에서 20분 / 21분 떨어진 사진만 있음 | 그 시간 사진 / 비움 |
| 정각 앞뒤 같은 거리(09:50·10:10) | 이른 쪽(09:50) |
| 한 시간 뒤 회차 | 날짜 목록은 오늘만, 새로 받는 것은 새 정각 + 새 지금, 지난 '지금'과 7일 밖 1장은 지움 |
| 받기 도중 멈춤(150장 미만) 다음 회차 | 8일치 목록을 다시 읽어 169장까지 메움 |
| 목록 받기 실패 | 사진 그대로, `recent.json` 다시 씀, 결과 "failed" |
| JPEG가 아닌 응답 | 저장 안 함 |
| 이름 규칙 밖·`.tmp`·없는 날짜 이름 | 건드리지 않음, 목록에서 뺌 |
| 화면: 404·`schema` 2·`instrument` 다름·`frames`가 객체 | 샘플 |
| 화면: 형식 틀린 프레임(Z 없음·다른 폴더) | 그 장만 뺌 |
| 화면: 마지막 장이 7일 + 1초 전 / 167시간 전 | 샘플 / 그대로 |

## 14. 덧붙임 (2026-11-20, #71 사람 결정): 자리 번호 0~14
> 10·11절은 PR #78, 12절은 PR #98, 13절은 태양 7일 사진(#104)이 먼저 썼으므로 14절로 둔다.
- **자리는 15개, 번호 `seat` 0~14** (사람: 시연용이니 15개). 1절의 0~11을 바꾼다. 범위 밖(15 이상, 음수, 정수 아님)은 `invalid`.
- **경계값 시험**: `seat 0`·`seat 14` → 빈 자리면 `{ok:true}` / `seat 15`·`seat -1` → `invalid`.
- 자리 번호가 장면의 어디인지(언덕 데크·모래사장 앞줄 등)는 **화면 설정값**이고 계약 밖이다. 서버는 번호 범위와 "한 자리에 한 사람"만 본다.
- 함께 적어 둠(1절에 없던 것) [추론]: 앉은 사람이 `stand`를 보내거나 **접속이 끊기면 그 자리는 비워진다**. 다른 자리에 앉으면(`sit` + 다른 번호) 앞 자리는 비워진다. 30명 중 자리에 못 앉은 사람은 서 있는다(자리 예약 없음, #71 범위 밖).

## 15. 덧붙임 (제안, 2026-11-20, #85 — 사람 병합 전까지 미확정): 관측소 `GET /observatory`
관측소 페이지(결정 017 Q53 ①)가 읽는 응답 하나. 과제 필수 3(재학습·게이트)·4(승격)·5(롤백)를 한 화면에 보이려는 것.

### 추천안
- **밖에 공개**(caddy가 api로 전달, `/forecast`와 같은 방식), 읽기만. 페이지 자체는 web의 `/observatory.html`.
- 성공하면 **200**. DB를 못 읽으면 **503** `{"detail":{"code":"db_unavailable"}}` → 화면은 "기록을 받지 못함".
- 시각은 모두 ISO 8601 UTC(`Z`). 목록이 비면 빈 배열(오류 아님).

```json
{"now":"2026-11-24T06:12:03Z",
 "model":{"version":"2026-11-23-01","since":"2026-11-23T02:52:10Z"},
 "series":{"from":"2026-11-17T06:00:00Z","to":"2026-11-24T06:00:00Z",
   "blocks":[{"target_start":"2026-11-17T06:00:00Z","forecast_kp":2.41,"actual_kp":2.33,"actual_status":"definitive"},
             "... 56개, 오래된 것부터 ..."]},
 "retrains":[{"at":"2026-11-24T02:41:00Z","outcome":"gate_failed","candidate_version":"2026-11-24-01","new_blocks":8,
   "gate":{"pass":false,"checks":[{"id":"G1","pass":true,"reason":"..."},{"id":"G2","pass":false,"reason":"..."}]},
   "run_url":"https://github.com/<저장소>/actions/runs/<번호>"}],
 "events":[{"at":"2026-11-23T02:52:10Z","kind":"promote","from_version":"none","to_version":"2026-11-23-01",
   "ok":true,"reason":"게이트·parity 통과, /health·/predict 확인","run_url":null}]}
```

| 필드 | 규칙 |
|---|---|
| `model.version` | `/health`의 `model_version`과 같음(`"none"` 가능) |
| `model.since` | 지금 버전이 된 승격·롤백 기록(`ok: true`)의 `at`. 모르거나 `none`이면 `null` |
| `series.to` | now가 속한 3시간 블록의 시작(그 블록은 넣지 않음). `from = to − 7일` |
| `series.blocks` | **정확히 56개**, `target_start` 오래된 것부터 3시간 간격, 빠진 블록 없음(값이 없으면 `null`) |
| `forecast_kp` | 그 블록의 `issued` 예보 중 3절 선택 규칙(`issued_at` 큰 것 → `id` 큰 것)의 값을 3절 표시 규칙(0~9 자르기 → 소수 2자리 ROUND_HALF_UP)으로. 없음·`input_missing`뿐이면 `null` |
| `actual_kp`·`actual_status` | `best_labels`의 Kp(소수 2자리)와 상태. 정답이 없으면 둘 다 `null` |
| `retrains` | 최근 것부터 **최대 14개**(2주). `outcome` = #23 `result.json`의 5가지(`no_new_samples`·`no_gate`·`gate_failed`·`parity_failed`·`promotable`) + 예외로 끝난 실행 `error`. `no_gate` = 게이트 자체 오류로 판정이 없음(아래 "기록을 어디에 두나") |
| `retrains[].gate` | 게이트를 돌린 결과(`gate_failed`·`parity_failed`·`promotable`)만 객체, 나머지는 `null`. 모양은 #17 게이트 출력 그대로 `{pass, checks:[{id, pass, reason}]}`. `pass`는 모든 `checks[].pass`와 같아야 함. `gate_failed`면 `pass: false`, 나머지 둘은 `true` |
| `retrains[].candidate_version`·`new_blocks` | 학습 안 했으면 `candidate_version: null`. `new_blocks`는 0 이상 정수 또는 `null` |
| `events` | 최근 것부터 **최대 20개**. `kind` = `promote`·`rollback`·`reconcile`(5-4 복구)·`auto_revert`(배포 확인 실패 뒤 자동 복귀, Q118 덧붙임). **실패한 시도도** `ok: false`로 남김(자동 복귀를 보이기 위해, Q70). `reason`은 짧은 한국어 한 줄 |
| `run_url` | GitHub Actions 실행 링크(`https://`) 또는 `null`. 저장소가 비공개라 사람만 열 수 있음 |

### 기록을 어디에 두나 (확정, 2026-11-21 Q115 — 사람 결정 "가")
- **DB 표 두 개**(추가만 마이그레이션 `0003_model_history.sql`): `model_runs`(재학습 실행 한 번에 한 행, `run_id` 같으면 다시 넣지 않음)·`model_events`(승격·되돌리기·reconcile 시도 한 번에 한 행). **api는 읽기만.**
- **쓰는 쪽**(서버의 self-hosted job만, `docker compose exec -T postgres psql`, 행은 `deploy/model_history.py`가 만듦 — 서버 python3 3.9):
  - `model_runs`: model.yml record job(`deploy/model_record.sh`)이 `result.json`으로 한 행. 버킷 `retrain/history.jsonl` 기록·연속 불합격 판정(#23)은 그대로 둔다.
  - `model_events`: `deploy/promote.sh`(`promote`)·`deploy/rollback.sh`(`image`·`model` → `rollback`, `reconcile` → `reconcile`)가 끝날 때 성공·실패 모두 한 행. 실패 `reason` = 멈춘 이유 문구. `from_version`·`to_version`은 모델 버전, **이미지 되돌리기만 release 이름(v* 태그)**.
  - `model_events`(Q118 덧붙임, 2026-11-21): `deploy/deploy.sh`가 배포 뒤 서비스별 확인이 실패해 **이전 release로 자동 복귀할 때** 한 행(`auto_revert`, `from_version` = 실패한 새 release, `to_version` = 돌아간 release, `ok` = 복귀 성공, 시연(`simulate_failure`)이면 `reason`에 시연). 이전 release가 없는 첫 배포 실패는 `to_version: "none"`, `ok: false`. 성공한 배포는 기록하지 않는다.
  - DB에 넣기가 실패해도 승격·롤백·자동 복귀·재학습 기록은 멈추지 않는다(경고만) — 기록은 보이기 위한 것.
- **`outcome` 정하기**(`result.json` → 행): `no_new_samples`·`gate_failed`·`parity_failed`·`promotable`은 그대로, train job 예외는 `error`, **게이트 자체 오류(판정 없음 — `gate.status = error`)는 `no_gate`**. 게이트를 돌린 결과인데 `{pass, checks}`가 위 규칙(`pass` = 모든 `checks[].pass`, 불합격이면 checks 있음, outcome과 pass가 맞음)에 어긋나면 틀린 행을 쓰지 않고 `no_gate`로.
- **`at`**: 기록한 시각(UTC). `run_url`은 그 Actions 실행(`https://`만, 표 CHECK).
- **예전 기록 한 번 옮기기**: 수동 실행 워크플로 `observatory-import.yml`(main 대상만, lightsail-state) → `deploy/model_history_import.sh`가 버킷 `retrain/history.jsonl`의 줄마다 같은 실행의 `datasets/<버전>/result.json`(있으면 게이트 조건별 결과까지)으로 `model_runs`에 넣는다. 시각은 Actions 실행 시각(토큰은 stdin으로만), 못 구하면 그 날짜 0시. 여러 번 눌러도 같은 실행은 한 번. 승격·롤백의 예전 기록(서버 `releases/history.log`, 자유 문장)은 옮기지 않는다(새 기록부터).
- 버리는 안: 버킷을 api가 직접 읽기(api에 AWS 키 필요) / Actions API 조회(서버에 GitHub 토큰) / 서버 기록 파일 마운트(계약에 없던 방식).

### 화면 처리 (#85)
- 응답을 **부분별로** 검사한다(`model`·`series`·`retrains`·`events`). 한 부분이 위 규칙과 다르면 그 부분만 "기록을 받지 못함", 나머지는 그대로. 틀린 행을 고치거나 빼서 보이지 않는다.
- `now`가 없거나 `Z` 시각이 아니면 전부 "기록을 받지 못함". api 응답 없음·5xx·JSON 아님·8초 초과도 같음.
- 화면 시각은 KST로 바꿔 보인다. `?fake=1`이면 같은 형식의 가짜 자료를 쓰고 "가짜 자료" 표시를 붙인다(api 전 확인용).

### 테스트 경계값
| 입력 | 기대 |
|---|---|
| `blocks` 55개 / 56개 / 57개 | 거부 / 정상 / 거부 |
| `series.to`가 3시간 경계 아님 / now 블록보다 앞 블록 / now = `to` 정각 | 거부 / 거부 / 정상 |
| 블록 두 개 순서 바뀜 | 거부 |
| `forecast_kp` 0 / 9 / `null` / -0.01 / 9.01 / `"2.5"` | 정상 / 정상 / 정상 / 거부 / 거부 / 거부 |
| `actual_kp: null` + `actual_status` 있음, 또는 그 반대 | 거부 |
| `outcome: gate_failed` + `gate.pass: true` / `promotable` + `pass: false` | 거부 / 거부 |
| `no_new_samples`·`no_gate`·`error` + `gate` 객체 | 거부 (`null`만) |
| `gate.pass: true`인데 실패한 check 있음 / `pass: false`인데 checks 빈 배열 | 거부 / 거부 |
| `retrains` 14개 / 15개, `events` 20개 / 21개 | 정상 / 거부, 정상 / 거부 |
| 기록이 최근 것부터가 아님 | 거부 |
| `run_url` `https://...` / `null` / `javascript:...` | 정상 / 정상 / 거부 |
| `model.version: "none"` + `since` 있음 | 거부 |
| `series`만 틀림 | `series`만 "기록을 받지 못함", 나머지 표시 |
| api(#46) 쪽: 블록에 예보 2개(`issued_at` 06:10, 06:40) / 모델 출력 9.4 / `input_missing`만 | 06:40 것 / `9.00` / `null` |

## 16. 덧붙임 (2026-11-20, #24 롤백 — 제안, 사람 병합 때 확정): 모델 포인터와 되돌리기
- **버킷 `current.json`**(지금 서비스 중인 모델 포인터): `{"version": "<모델 버전>", "onnx_sha256": "<model.onnx sha256>", "updated_at": "<UTC ISO8601>", "by": "promote" | "rollback:model" | "rollback:reconcile"}`. 읽는 쪽은 `version`만 필수로 본다. 승격(#23)도 같은 모양으로 쓴다.
- **모델 버전 이름**: 글자·숫자·`.`·`_`·`-`, 64자 이하(서버 경로 `models/<버전>/`가 되므로).
- **모델 되돌리기 조건**: 버킷 `models/<버전>/model.json`의 `version`이 그 버전이고 `onnx_sha256`이 `model.onnx`의 해시와 같을 때만 쓴다.
- **`rollback.yml` 모드**: `image`(서버 `releases/<태그>/`의 digest 4개·compose·Caddyfile 사본으로) / `model`(세 값이 맞을 때만, 지정 버전으로) / `reconcile`(어긋나도 진행, 기본 대상 = `current.json`, 그것도 없으면 모델 없음). 모델을 바꾼 뒤 `.env` MODEL_VERSION·`/health`·`current.json` 세 값이 같아야 성공. DB·볼륨은 되돌리지 않는다.
- **`current.json` 읽기**(Codex 1·2차 반영): 버킷에 접근되는데 객체만 없을 때(404·NoSuchKey, `head-bucket` 성공)만 "없음 = 초기 상태". 버킷 설정 없음·버킷 없음(NoSuchBucket)·권한·통신·JSON 오류·이름 규칙 위반은 실패 — 배포·되돌리기는 아무것도 바꾸기 전에 멈춘다.
- **같은 태그 다시 배포**: 내용(digest·compose·Caddyfile)이 같으면 `releases/<태그>/`를 그대로, 다르면 `releases/<태그>-r2/`, `-r3/` …에 따로 둔다(이전 원본 보존). 이 폴더 이름이 `image` 모드의 대상 이름이다.

## 17. 덧붙임 (제안, 2026-11-20, #150 — 결정 017 Q95, 사람 병합 때 확정): 지금 태양풍 `GET /solar-wind`
화면이 태양풍 빛줄기(속도·밀도)와 자기장 막(자기권계면 거리, 화면이 Shue 외 1998 식으로 계산)을 그리려고 읽는 응답 하나. 3절 `/forecast`는 바꾸지 않는다(키 집합 그대로).

### 추천안
- **밖에 공개**(caddy가 api로 전달, `/forecast`와 같은 방식), 읽기만. 화면은 5분마다 한 번.
- **항상 200**. 값을 고르는 규칙(now = 서버 UTC, 창 = `(now − 1시간, now]`):
  - plasma: `observations`의 `kind='plasma'`, `active = TRUE`, 창 안, `speed_kms`·`density_cc` **둘 다 있는** 행 중 `observed_at` 가장 늦은 것. 없으면 `solar_wind: null`.
  - Bz: 같은 창의 `kind='mag'`, `active = TRUE`, `bz_gsm_nt` 있는 행 중 가장 늦은 것. 없으면 `bz_gsm_nt: null`(plasma는 그대로 냄).
  - DB를 못 읽으면 `solar_wind: null`(오류 아님 — 화면은 예보 단계의 대표 값으로 그림).
- 반올림: `speed_kms` 소수 1자리, `density_cc` 2자리, `bz_gsm_nt` 1자리. 시각은 ISO 8601 UTC(`Z`).
- 모델 유무와 무관(no_model이어도 관측이 있으면 냄).

```json
{"now":"2026-11-24T06:12:03Z",
 "solar_wind":{"observed_at":"2026-11-24T06:10:00Z","satellite":"DSCOVR","speed_kms":452.3,"density_cc":4.88,"bz_gsm_nt":-3.3}}

{"now":"2026-11-24T06:12:03Z","solar_wind":null}
```

### 화면이 받는 법
- 응답 없음·JSON 아님·`solar_wind: null` → 예보 단계의 대표 값(잔잔 400 km/s·5 cm⁻³·Bz 0, 활동 550·9·−5, 폭풍 750·20·−12)으로 그림. 주소 옵션(`?sea=`)·지난 폭풍 다시 보기 때도 대표 값.
- 값이 바뀌어도 20초 시간 상수로 천천히 따라감(결정 008·011).

### 다른 안
- `/forecast`에 `solar_wind` 키 추가: 한 번에 받지만 3절의 고정 키 집합·예시가 바뀌어 기존 계약 테스트를 고쳐야 함.
- 화면이 NOAA를 직접 받기: 외부 요청이 청중 수만큼 늘고, 수집기와 다른 값이 될 수 있음.

### 테스트 경계값
| 상황 | 기대 |
|---|---|
| 창 시작 정확히(now − 1시간)의 행만 / 1초 뒤 행 | `null` / 그 행 |
| now보다 미래 행만 | `null` |
| 비운영 위성(active FALSE)의 더 늦은 값 | 쓰지 않음 |
| 속도만·밀도만 있는 더 늦은 행 | 건너뛰고 둘 다 있는 행 |
| plasma 있음, 창 안 mag 없음 | plasma 값 + `bz_gsm_nt: null` |
| DB 없음 | 200, `solar_wind: null` |

## 18. 덧붙임 (2026-11-20, 결정 017 Q77 — #21, 사람 병합 때 확정): 지구 '지금' 사진 PNG → JPEG
- 6절(그리고 10절 `recent.json`)에 **덧붙임**: 사진 파일 형식만 바꾼다. 나머지(경로 폴더, 이름 = 관측 시각, 임시 파일 + 이름 바꾸기, 정리·보존 규칙, `latest.json` 필드)는 그대로. 번호 14~16은 main의 다른 절, 17은 열린 PR(#150 등)이 써서 18로 둔다(처음엔 14였음).
- 사진 파일: `/images/earth/<관측시각 YYYYMMDDTHHMMSSZ>.jpg` — 1100×1100 **JPEG 품질 95, 색 4:4:4**(색 정보를 줄이지 않음). 실제 사진에서 PSNR 약 41 dB(눈으로 차이 없음), 크기 약 1.88 MB → 0.63 MB. 지구 화질은 줄이지 않는다(사람).
- `latest.json`의 `image`와 10절 `recent.json`의 `frames[].image`는 `.jpg`를 가리킨다. 이름 규칙은 `YYYYMMDDTHHMMSSZ.jpg`. 예전 `.png` 파일은 규칙 밖이라 목록·정리에서 빠진다(아직 서버에 배포 전이라 남은 `.png`는 없음).
- 화면은 넘어가는 동안 `.png`와 `.jpg`를 **둘 다** 받는다(어느 쪽이 먼저 배포돼도 지구가 사라지지 않게).
- 적외선 구름(11절)은 그대로 JPEG 품질 80, 다만 엔트로피 최적화(`optimize`)를 켜서 화질은 같고 크기만 조금 줄인다.

### 테스트 경계값
| 입력 | 기대 |
|---|---|
| 수집기가 새 사진을 받음 | `<시각>.jpg`, JPEG, 4:4:4, 1100×1100, 단색 타일은 ±2 안 |
| 이름 `20261124T055000Z.png` | 사진으로 보지 않음(규칙 밖) |
| 화면: `image`가 `/images/earth/<시각>.jpg` / `.png` | 둘 다 받음 |
| 화면: `.webp`·다른 폴더 | 무시하고 샘플(6절과 같음) |

## 19. 덧붙임 (2026-11-20, #10 사람 요청 — 사람 병합 때 확정, 17·18·20절은 main): `move`·스냅샷의 고개 각도 `head`
- **`move`**: `{x, y, z, yaw, head?}` — `head`는 **선택 필드**, 몸(`yaw`) 기준 고개 각도(라디안, 양수 = 왼쪽, three.js yaw와 같은 방향). 범위 `-1.22 ≤ head ≤ 1.22`(고개 ±70°를 2자리로 내린 값), 소수 2자리. 범위 밖·숫자 아님(`true`·`NaN`·문자열·`null`)이면 그 `move` 전체를 버린다(1절 규칙과 같음).
- `head`가 없는 `move`(예전 클라이언트)도 그대로 반영하고, 그때 `head`는 `0`.
- 반대 방향은 안 됨: **예전 room 서버는 `head`가 붙은 `move`를 '필드가 더 있음'으로 버린다**(1절 규칙). 그래서 room과 화면은 같은 `v*` 태그로 함께 배포한다(배포는 이미지 4개를 한 번에 바꿈, #22). 로컬 미리보기도 room을 같은 판으로 띄운다.
- **스냅샷 `people[]`**: `{id, x, y, z, yaw, head, pose, seat}` — `head`는 늘 있음(기본 `0.0`). 30명이어도 4 KB 상한 안(사람 하나 약 11 B 늘어남).
- 화면: 서 있으면 시선을 따라 고개가 먼저 ±70°까지, 더 돌면 몸이 천천히(시간 상수 0.8초) 따라온다. 걸으면 몸은 걷는 방향, 고개는 같은 규칙. 다른 사람 고개는 보간 위에 0.15초로 부드럽게.

| 입력 | 기대 |
|---|---|
| `head` 1.22 / 1.23, −1.22 / −1.23 | 반영 / 버림 |
| `head` 없음 | 반영, 스냅샷 `head: 0.0` |
| `head` `true`·`NaN`·`"0.5"`·`null` | 버림 |
| `head` −0.7854 | 스냅샷 −0.79 |

## 20. 덧붙임 (제안, 2026-11-21, #187 — 사람 결정 Q114 → 최종 사양 결정 018, 사람 병합 때 확정): 전 지구 구름 약 4일 목록, 태양 약 4일·10분 칸, 지구 바탕 지도(월별)
- 기존 절에 **추가만** 한다(13절의 태양 보관 기간·간격만 7일·매시 → 약 4일·10분 칸으로 바꿈). 번호: 17·19는 #151·#152(병합됨)가 써서 20으로 둔다.
- 까닭(과학적 사실): 달에서 보면 지구는 하늘의 거의 같은 자리에서 **23.93시간에 한 번 자전**해 모든 경도가 차례로 보인다 → 히마와리 한 면(6·11절)이 아니라 360° 지도가 필요하다. 최종 사양(결정 018, 사람 11/21): 시계 하나로 해·지구 위상 한 바퀴 = **화면 60분 = 실제 약 59시간**(빨리 감기 ≈ 59배)을 다시 보여 주다 지금에 도착 → 지구 구름·해 표면은 **지난 약 59시간 + 여유 = 4일**이면 된다(처음 정한 30일은 필요 없음). 해 표면은 화면 시각의 실제 사진이라 **10분 칸**(SDO browse 간격).

### 20-1. 전 지구 구름 (`/images/earth/global/`)
- 원천: NOAA NESDIS GMGSI 장파 적외선(GOES-East·GOES-West·Meteosat 0°·Meteosat 인도양·Himawari-9 합성), 공개 S3 `noaa-gmgsi-pds`의 `GMGSI_LW/YYYY/MM/DD/HH/GLOBCOMPLIR_v*r*_blend_s<시작 YYYYMMDDHHMMSS+1자리>_e…_c….nc`(netCDF4 = HDF5), 매시 1개, 관측 뒤 약 35~40분에 올라옴. 이용: "open to the public and can be used as desired", 원본 사용 시 NOAA 표기 요청, 가공본을 원본 NOAA 자료처럼 내놓지 않음, 보증·제휴 암시 금지.
- 원본 해석(2026-11-20 파일로 확인): `data`(1, ny, nx) = 0~255로 바꾼 밝기 온도, **밝을수록 차가움**(구름 꼭대기·얼음). `lat`·`lon`(ny, nx), 위도는 **메르카토르 간격**으로 ±72.7°, 경도 첫 칸 180° 다음 −180°부터. `dqf`(품질) 0 = 정상, 그 밖(20 = 위성이 못 본 곳을 255로 채움, −128 = 채움) = 값 없음. `data`·`lat`·`lon`이 없거나 모양이 다르면 그 시간은 저장하지 않는다(지어내지 않음).
- 사진 파일: `/images/earth/global/<관측 시작 YYYYMMDDTHHMMSSZ>.jpg` — **2048×1024 등장방형** 흑백 JPEG(품질 80, optimize). 칸 (i, j)의 가운데 = 위도 90 − (i + 0.5)·180/1024, 경도 −180 + (j + 0.5)·360/2048. 값은 원본 0~255 **그대로**(가장 가까운 원본 칸, 2배로 뽑아 평균해 줄임). ±72.7° 밖과 값 없음 = 0. 구름 투명도로 바꾸는 것은 화면이 한다.
- 받기: 수집기 사진 바퀴(관측·예보와 다른 스레드, #50)가 **20분마다**. 지금(정시 내림) − 4일(포함) ~ 지금의 매시 칸(97칸) 중 없는 칸을 **새것부터**, 칸마다 그 시간 폴더 목록 → 파일 하나. 목록에 아직 파일이 없는 칸은 건너뛴다. 한 회차 최대 100초(`GLOBAL_BUDGET_S`), 넘으면 `partial` → 다음 바퀴에 이어서(처음 4일치는 여러 회차에 나눠 채움). 1 MB보다 작은 응답은 netCDF로 보지 않는다.
- 정리: 매 회차, 가장 최근 사진 − 4일(**포함**)보다 오래된 사진을 지운다. 가장 최근 사진은 늘 남는다. 이름 규칙 밖·`.tmp`는 건드리지 않는다.
- 목록: `GET /images/earth/global/recent.json` — 매 회차 끝(받기 실패 회차 포함)에 폴더에 **실제로 있는** 사진으로 교체, 오래된 순. 사진이 없으면 `frames: []`.

```json
// GET /images/earth/global/recent.json
{"schema":1,
 "product":"NOAA GMGSI longwave infrared",
 "satellites":["GOES-East","GOES-West","Meteosat (0°)","Meteosat (Indian Ocean)","Himawari-9"],
 "generated_at":"2026-11-24T06:50:00Z",
 "window_hours":96,
 "interval_minutes":60,
 "frames":[{"observed_at":"2026-11-20T06:00:00Z","image":"/images/earth/global/20261120T060000Z.jpg"},
           "…",
           {"observed_at":"2026-11-24T05:00:00Z","image":"/images/earth/global/20261124T050000Z.jpg"}],
 "width":2048,"height":1024,
 "projection":"equirectangular, lon -180..180 left to right, lat 90..-90 top to bottom",
 "valid_lat_deg":[-72.7,72.7],
 "pixel":"grayscale 0-255 as in source, brighter = colder (cloud tops, ice); 0 = no data (outside valid_lat or source quality flag not 0)",
 "source":{"name":"NOAA NESDIS GMGSI","url":"https://registry.opendata.aws/noaa-gmgsi/","via":"s3://noaa-gmgsi-pds"},
 "credit":"NOAA (GMGSI: GOES, Meteosat/EUMETSAT, Himawari/JMA)",
 "edited":true,
 "edits":["reprojected from Mercator to equirectangular","resized","mapped onto a 3D sphere"]}
```

### 20-2. 태양 약 4일·10분 칸 (13절 바꿈)
- 13절의 7일·매시를 **4일·10분 칸**으로: 고르기 = 기준(가장 최근) − 4일(포함) ~ 기준 사이의 **10분 칸**(분이 10의 배수, 초 00)마다 가장 가까운 사진(칸에서 **±5분** 이내, 같은 거리면 이른 쪽) + 기준, **최대 577장**(4 × 144 + 1). `recent.json`의 `window_hours`는 96, `interval_minutes`는 10. 칸 기준이라 지난 시간의 사진은 회차가 바뀌어도 그대로다. 나머지(원천·이름·임시 파일·정리·화면이 받는 법)는 13절 그대로.
- 받기: 수집기 사진 바퀴가 **10분마다**(13절의 1시간마다를 바꿈), 한 회차 최대 120초(`SUN_BUDGET_S`), 넘으면 `partial` → 다음 바퀴에 이어서. 없는 사진을 새것부터.
- 날짜 목록 읽기(하루 약 1.6 MB): 오늘 + 4일 창 안에서 **덜 찬 날**(그날 창 안에 있어야 할 10분 칸 사진보다 **6장(1시간치) 넘게** 모자란 날)만, 한 회차 최대 8일(4일 창은 오늘 + 4일 = 5개라 한 번에 다 읽힘). 13절의 "150장 미만이면 8일치"를 대신한다.
- 다시 읽기 간격(원천에 영영 빠진 사진이 있는 날이 다른 날을 막지 않게): 덜 찬 지난 날짜는 마지막으로 목록을 읽은 지 **6시간이 지나야** 다시 읽는다. 순서는 **아직 안 읽은 날(새 날부터) → 오래전에 읽은 날**. 목록 받기 실패도 "읽어 봄"으로 센다. 다만 예산 시간이 다 돼 받지 못한 사진이 있는 날은 원천 탓이 아니므로 "읽어 봄"에서 빼 다음 회차가 바로 이어 받는다. 마지막으로 읽은 시각은 사진 폴더의 `list_checked.json`(`{"YYYY-MM-DD": "UTC 시각 Z"}`)에 두고, 파일이 없거나 깨졌으면(JSON 아님·객체 아님·날짜 이름이 아님·값이 `YYYY-MM-DDTHH:MM:SSZ`가 아님 — 시간대 없는 시각 포함) 통째로 무시하고 처음부터(모두 안 읽은 날)로 본 뒤 그 회차 끝에 다시 쓴다. 창 밖 날짜는 잊는다.

### 20-3. 지구 바탕 지도 (저장소 정적 파일 `/earth/base/`)
- 낮 쪽 땅·바다 색: `/earth/base/blue-marble-01.jpg` ~ `blue-marble-12.jpg` — NASA Blue Marble Next Generation **2004년 1~12월 월별** 구름 없는 합성(MODIS, 사람 11/21: 계절별, 눈 덮임·초록이 달마다 다름). NASA Earth Observatory 원본(5400×2700, 지형 음영·해저 지형 없는 'base' 판)을 NASA 이미지 서버가 줄여 준 것. 화면은 **화면 시각의 달(UTC)** 번호 파일을 쓴다. (GIBS의 BlueMarble_NextGeneration 층은 시간 축이 없어 어느 달인지 알 수 없어 쓰지 않는다.)
- 밤 쪽 도시 불빛: `/earth/base/black-marble.jpg` — NASA Black Marble(VIIRS 2016년 합성, NASA GIBS WMS).
- 모두 2048×1024 등장방형(20-1과 같은 칸) JPEG, 한 번 받아 저장소에 둔다(`scripts/fetch_earth_base.py`, 크기가 2048×1024 JPEG가 아니면 저장하지 않음). `/earth/base/base.json`(`schema` 2)의 `maps[]`에 파일마다 `file`·`month`(1~12, 밤 불빛은 `null`)·`layer`·`time`·`role`·`source`·`via`·`page`.
- 이용: NASA 자료는 표시가 없으면 자유 이용, NASA 출처 표기 요청(Blue Marble NG: NASA Earth Observatory / Reto Stöckli), 보증 암시 금지. **과거 합성**이라 지금이 아니다 → 출처 패널에 "바탕 = 2004년 그달(낮)·2016년(밤) 합성, 구름 = 실제 관측"으로 밝힌다.
- 더 최근 불빛(VNP46A4 연간판, 2012~2025)은 Earthdata 로그인 토큰이 있어야 받을 수 있어 이번에는 쓰지 않는다(사람이 정하면 바꿈).

### 테스트 경계값
| 입력 | 기대 |
|---|---|
| 원본 북위 20~30·동경 0~10만 200, 나머지 100(메르카토르 간격) | 등장방형의 같은 위경도에 200, 남반구 같은 경도 100 |
| 위도 ±72.7° 밖 | 0 |
| 경도 ±175° 넘는 곳만 250 | 날짜변경선 양쪽(179.6°·−179.6°) 모두 250 |
| `dqf` 20인 칸(값 255) / 채움 값 | 0(하얀 띠를 그리지 않음) |
| `data`·`lat`·`lon` 하나라도 없음 | 그 시간 저장 안 함 |
| 지금 06:50, 06시 파일은 아직 없음 | 05시부터 새것부터 받음, 06시 사진 없음 |
| 다시 돈 회차(다 있음) | 받기 없음, "unchanged" |
| 가장 최근 − 4일 / − 4일 1시간 | 남김 / 지움 |
| 목록이 모두 실패 | "failed", `frames: []` |
| 태양: 기준 05:50, 10분 간격 5일치 | 11/20 05:50 ~ 11/24 05:40 칸 576장 + 05:50 = 577장, 마지막 05:50 |
| 태양: 기준 06:03(칸 위 아님) | 첫 칸 11/20 06:10(06:00은 창 밖), 기준은 한 번만 |
| 태양: 칸에서 5분 / 칸 10:00은 더 가까운 사진에 지고 10:10에서 6분 | 그 칸 사진 / 비움 |
| 태양: 칸 앞뒤 같은 거리(09:57·10:03) | 이른 쪽(09:57) |
| 태양: 한 시간 뒤 회차 | 날짜 목록은 오늘만, 새 칸 6장 받음, 4일 밖 6장 지움 |
| 태양: 빈 폴더 | 오늘 + 4일 목록(새 날부터), 한 회차에 577장 |
| 태양: 하루에 6장 빠짐 / 7장 빠짐 | 그날 다시 안 읽음 / 다시 읽음 |
| 태양: 덜 찬 날을 5시간 59분 전 / 6시간 전에 읽음 | 건너뜀 / 다시 읽음 |
| 태양: 최근 날에 원천에서 영영 12시간 빠짐, 한 회차 하루만 읽게 함 | 23 → 22 → 21 → 20일 차례로 채움, 23일은 6시간 뒤에 다시 |
| 태양: 예산 시간이 다 돼 멈춘 다음 회차(같은 시각) | 바로 이어 받아 577장 |
| 태양: `list_checked.json`이 깨짐(JSON 아님·배열·숫자·날짜 아님·시간대 없음·+09:00·날짜 아닌 이름) | 무시하고 모두 안 읽은 날로, 다시 씀 |

## 21. 덧붙임 (제안, 2026-11-22, #182 — 결정 018, 사람 병합 때 확정): 공용 라디오 채널과 LED 색
12절의 '공용 채널 하나(room이 예보 단계로 곡을 고름)'를 **채널 여러 개가 실제 시계로 계속 도는 라디오**로 바꾼다. 4절 허용 시차·ping 보정·맞춤 규칙은 그대로.

**채널 일정(화면이 계산, room은 곡을 고르지 않음)**
- 채널·곡 순서는 `web/music/catalog.json` 한 곳의 channels·tracks에서 관리한다. 곡이 하나도 없는 채널은 화면에 두지 않는다.
- 한 바퀴 `L` = 채널 곡마다 (`duration_ms` + 3000)의 합(곡 사이 3초 쉼, 12절과 같음). 바퀴 시작 = `floor(서버 시각 / L) × L`(기준 0 = 1970-01-01 UTC).
- 서버 시각 `T`의 곡 = 바퀴 시작부터 곡 순서대로 더해 `T`가 들어가는 곡. 쉼 안이면 다음 곡(`started_at_ms`가 미래 → 12절 '쉼'). 결과 모양은 12절 `music`과 같음.
- 같은 채널 + 같은 서버 시각 = 같은 곡·같은 위치. room 재시작에도 위치가 튀지 않는다(12절의 무작위 선곡 [추론] 약점이 없어짐).
- 기본 채널 = 목록 맨 앞 '달빛'(「달빛」 한 곡 반복). 고른 채널은 '내 설정 기억하기'를 켰을 때만 저장(결정 018).
- 12절 `welcome.music`·`music` 이벤트는 room이 계속 보내지만 이 절의 화면은 쓰지 않는다(옛 화면 호환, 다음 정리에서 뺌).

**LED 색 — 듣는 채널을 room에 알림**
- client → server `channel` `{ch}`: `ch` = 정수 −1~15. 0~15 = `catalog.json`의 channels[].number 고정 번호, **−1 = 내 음악(YouTube 채널, #286)**. 초당 2번까지(넘으면 `rate`로 버림), 형식이 틀리면 `invalid`로 버림(ack 없음).
- 화면은 접속·재접속(`welcome`)마다, 채널을 바꿀 때마다 보낸다. 보내기 전 room 값은 0(달빛).
- 스냅샷 `people[]`에 `ch`(정수)를 더한다. 화면은 `ch`의 채널 `led` 색으로 그 사람 LED를 그린다. **−1 = 개인 고정 색 하나(보라 `230,130,255`)** — 공용 채널 색 목록에 채널이 하나 더 있는 셈으로, 사용자가 고르지 않고 어느 공용 채널 색과도 겹치지 않는다(결정 018, 사람 11/23). 모르는 번호·`ch` 없음 = 기본 색(달빛, 호박색 `255,181,71`).

```json
// client → server
{"event":"channel","data":{"ch":3}}
// server → client 스냅샷의 사람 하나
{"id":7,"x":3.21,"y":0.0,"z":-12.4,"yaw":1.57,"head":0.0,"pose":"stand","seat":null,"ch":3}
```

### 테스트 경계값
| 입력 | 기대 |
|---|---|
| 곡 A 10초·B 20초 채널, 바퀴 시작 + 0 / 9 999 / 10 000 / 12 999 / 13 000 / 33 000 ms | A(시작 +0) / A / B(시작 +13 000, 쉼) / B(쉼) / B / A(시작 +36 000, 쉼) |
| 한 곡 채널, 곡 길이 10초 | 13초마다 같은 곡 다시 |
| `channel` `{ch}` −1 / 0 / 15 | 스냅샷 `ch` 그대로(−1은 개인 색) |
| `{ch: −2}`·`{ch: 16}`·`{ch: 1.0}`·`{ch: true}`·`{ch: "1"}`·`{}`·다른 키 함께 | `invalid`, `ch` 그대로 |
| 1초 안에 세 번째 `channel` | `rate`, 창이 지나면 다시 반영 |
| `channel`을 보내지 않은 사람 | 스냅샷 `ch` = 0 |

### #182 혼자 듣기·기억하기
- 12절 개인 채널(공용 곡을 골라 혼자 듣기)은 없앤다(사람 11/23). 혼자 듣기는 YouTube 채널(#286): 곡·재생 위치는 화면 안에서만이고, room에는 `channel` `{ch: −1}`만 보내 다른 사람에게 개인 색 LED로 보인다. 공용으로 돌아가면 그 공용 채널 번호를 보낸다.
- 모든 브라우저 설정은 매번 기본값으로 시작한다. '내 설정 기억하기'(기본 꺼짐)를 켰을 때만 설정과 선택 공용 채널을 저장한다. 끄면 저장값을 지우고 현재 화면 값은 이번 접속 동안 유지한다.
- 빠른 채널 조작은 마지막 선택을 모아 초당 2회 이내로 전송하며, 재접속 때 마지막 채널을 다시 전송한다.
- 채널 번호는 channels[].number로 고정한다. 목록을 빼거나 순서를 바꿔도 나머지 채널 번호를 다시 매기지 않는다.

## 22. 덧붙임 (제안, 2026-11-22, #202 — 사람 결정 11/22, 사람 병합 때 확정): 스냅샷의 유지 중인 표정 `hold`
- **스냅샷 `people[]`에 `hold`**(정수 또는 `null`)를 더한다: 그 사람이 '잠'(`face_id` 6)을 유지 중이면 6, 아니면 `null`. `faces[]`(1절)는 그대로 한 번만 보낸다.
- room 규칙: `face` 6이 반영되면 `hold` = 6, 그 자리 (x, z)를 기억. 다른 `face`가 반영되거나, 반영된 `move`가 그 자리에서 수평 0.05 m 넘게 멀어지거나 `y` > 0.02(점프)면 `null`. 버려진 메시지로는 바뀌지 않는다.
- 화면: **처음 보이는 사람**의 `hold`가 6이면 바로 '잠' 표정(나중에 들어온 사람에게도 보임). 이미 보던 사람은 `faces[]`·움직임으로 따라간다.

| 입력 | 기대 `hold` |
|---|---|
| 표정 없음 / `face` 1~5 | `null` |
| `face` 6 뒤 스냅샷 50개, 그 뒤 들어온 사람의 첫 스냅샷 | 6 |
| `face` 6 → `face` 2 | `null` |
| `face` 6 → `move` 수평 0.05 m·`yaw`만 바뀜 / 0.06 m | 6 / `null` |
| `face` 6 → `move` `y` 0.02 / 0.03 | 6 / `null` |
| `face` 6 → 범위 밖 `move`(invalid) | 6 |

## 23. 덧붙임 (제안, 2026-11-22, #157 — 사람 승인 11/22 저녁, 사람 병합 때 확정): `move`·스냅샷의 분사 표시 `jet`
- 번호: 21은 비워 둠(다른 덧붙임 예약 가능), 22 다음으로 23.
- 까닭: 다른 사람 분사 가스를 높이·속도로 짐작하면 점프 최고 높이+0.1 m를 넘어야 보여, 막 떠오를 때·낮은 높이의 짧은 분사가 안 보였다(Codex 검토 2, SHA cd33088). 내 화면의 '분사 중' 여부를 그대로 보낸다.
- **`move`**: `{x, y, z, yaw, head?, jet?}` — `jet`은 **선택 필드**, 분사로 떠 있는 중이면 `true`. 참·거짓(JSON `true`/`false`)만 받고, 그 밖(`1`·`0`·`"true"`·`null`)이면 그 `move` 전체를 버린다(1절 규칙과 같음). 화면은 분사 중일 때만 `jet: true`를 붙인다.
- `jet`이 없는 `move`(예전 클라이언트)도 그대로 반영하고, 그때 `jet`은 `false`(분사 아님).
- 반대 방향은 안 됨: 예전 room 서버는 `jet`이 붙은 `move`를 '필드가 더 있음'으로 버린다 → 19절처럼 room과 화면을 같은 `v*` 태그로 함께 배포한다.
- **스냅샷 `people[]`**: `{id, x, y, z, yaw, head, jet, pose, seat, hold}` — `jet`은 늘 있음(기본 `false`). 30명·모든 값 최대여도 4 KB 상한 안.
- 화면: 다른 사람의 `jet`이 `true`면 높이와 상관없이 그 배낭에서 가스(보간 두 스냅샷 중 하나라도 `true`면 — 짧은 분사도 보이게). 가스 전체 점 한도는 그대로.

| 입력 | 기대 |
|---|---|
| `jet` `true`, `y` 0.05 | 반영, 스냅샷 `jet: true` |
| `jet` 없음 | 반영, 스냅샷 `jet: false` |
| `jet` `1`·`0`·`1.0`·`"true"`·`null` | 버림 |

## 24. 덧붙임 (제안, 2026-11-23, #207 — 사람 승인 11/23 '해야하는 것 다 이어서', 사람 병합 때 확정): ISS 궤도 요소 `/images/sky/iss.json`
- 까닭: ISS 위치를 화면이 계산하려면 궤도 요소가 필요하다. 브라우저가 CelesTrak을 직접 부르면 사용자 수만큼 요청이 가 차단될 수 있어(받는 규칙: 2시간마다·갱신당 한 번), **수집기가 2시간에 한 번** 받아 둔다(docs/research/dalmeong_observables.md 1절).
- 쓰는 쪽: collector(`collector/sky_iss.py`, 사진 바퀴의 `sky_iss` 5분마다 확인, 요청은 마지막 요청에서 정확히 2시간 뒤) → images 볼륨 `sky/iss.json`. 읽는 쪽: 화면(caddy `/images/sky/iss.json`, 6절 사진과 같은 볼륨·같은 경로 규칙).
- 모양: `{fetched_at, epoch, omm, source, link, calc}` — `fetched_at`·`epoch`는 `YYYY-MM-DDTHH:MM:SSZ`(UTC), `omm`은 CelesTrak OMM 한 건에서 SGP4에 필요한 필드만(`OBJECT_NAME`·`OBJECT_ID`·`EPOCH`(원래 글자)·`MEAN_MOTION`·`ECCENTRICITY`·`INCLINATION`·`RA_OF_ASC_NODE`·`ARG_OF_PERICENTER`·`MEAN_ANOMALY`·`BSTAR`·`MEAN_MOTION_DOT`·`MEAN_MOTION_DDOT`·`NORAD_CAT_ID`(25544)·`ELEMENT_SET_NO`·`REV_AT_EPOCH`·`EPHEMERIS_TYPE`).
- 이상한 응답(JSON 아님·한 건이 아님·25544 아님·숫자 범위 밖·`EPOCH`가 `YYYY-MM-DDTHH:MM:SS[.ffffff]` 꼴이 아님 — 날짜만·주차 날짜 포함)이면 기존 파일 그대로. 에포크가 같으면 다시 쓰지 않음. 실패해도 마지막 요청에서 **정확히 2시간**(여유 없음)까지 다시 부르지 않음 — 마지막 요청 시각(실패 포함)을 상태 볼륨(`COLLECTOR_STATE_DIR`)에 남겨 수집기를 다시 띄워도 지킴.
- 화면: 파일이 없거나 못 읽으면(30분마다 다시 확인, 그때마다) ISS를 그리지 않는다(다른 것은 그대로). 지구 뒤·그림자에 들어가는 프레임에 바로 끔. 위치는 화면 시각으로 계산(satellite.js SGP4), 지구 그림자 안이면 보이지 않음(사실), 점 크기·밝기는 연출(docs/real-vs-staged.md).

| 입력 | 기대 |
|---|---|
| CelesTrak 정상 응답(새 에포크) | `iss.json` 새로 씀(`updated`) |
| 같은 에포크 | 그대로(`same`) |
| 규칙 안내 글·빈 배열·두 건·다른 위성·`MEAN_MOTION` 1.0·`EPOCH` 날짜만·주차 날짜 | 그대로(`bad`) |
| 5분 바퀴로 4시간, 매번 실패 | 요청은 0·2·4시간에만 |
| 0시간 요청 실패 → 수집기 재시작 → 5분·1시간·1시간 59분·1시간 59분 30초·1시간 59분 59초 | 요청 안 함(`wait`), 2시간에 요청 |
| 바퀴마다 앞 사진 받기 시간이 다름(10분·0분 등) | 간격 검사·상태 저장은 요청 직전 실제 시각 → 실제 요청 간격 2시간 이상 |
| 화면: 404·통신 실패·이상한 내용 / 그 뒤 정상 | 안 그림 / 다시 그림 |

## 25. 덧붙임 (제안, 2026-11-23, #207 — 사람 승인 11/23 '아까 표에 해야할일들 다', 사람 병합 때 확정): 밝은 혜성 `/images/sky/comets.json`
- 까닭: 화면 시각의 혜성 위치를 보이려면 그날 위치·밝기가 필요하다. 목록의 밝기 상수는 크게 틀릴 수 있어(161P 계산 9.7등급 ↔ 실제 16.2등급) JPL Horizons 값으로 고른다(docs/research/dalmeong_observables.md 3절).
- 쓰는 쪽: collector(`collector/sky_comets.py`, 사진 바퀴의 `sky_comets` 1시간마다 확인, 파일이 23시간 넘었을 때만 받음 — 수집기를 다시 띄워도 하루 한 번) → images 볼륨 `sky/comets.json`. 읽는 쪽: 화면(caddy `/images/sky/comets.json`, 6절 사진과 같은 볼륨·경로 규칙).
- 받는 순서: MPC `CometEls.txt` → 지금 해 거리(케플러: 타원·포물선·쌍곡선)와 낙관적 어림 등급으로 후보 20개(조각·같은 이름 뺌) → 후보마다 Horizons(`CENTER='500@399'` 지구 중심, 지금 −4일 ~ +1일, 6시간 간격, 1초 쉬며, 목록 받기부터 요청 도중 경과까지 합쳐 한 번에 최대 60초) → 지금 등급이 밝은 5개.
- 모양: `{fetched_at, observer: "geocenter", step_h: 6, comets: [{name, id, mag, ephem: [{t, ra, dec, mag, r, delta}]}], source, link}` — `t`는 `YYYY-MM-DDTHH:MM:SSZ`(UTC), `ra`·`dec` 도(ICRF), `mag` Horizons 전체 등급(T-mag), `r` 해 거리·`delta` 지구 거리(AU). `comets`는 `mag` 밝은 순.
- 목록이 100줄 미만·받기 실패·Horizons가 하나도 안 되면 기존 파일 그대로. 일부 혜성만 실패하면 나머지로 씀.
- 화면: 파일이 없거나 못 읽으면(1시간마다 다시 확인) 혜성을 그리지 않음. 화면 시각이 표 밖이면 그 혜성은 그리지 않음(지어내지 않음). 꼬리 = 해 → 혜성 방향(해 거리는 표의 r로 풂 — 근이 둘이면 화면 시각의 실제 지구–해 거리에 가까운 근). 밝기·꼬리 길이는 연출(docs/real-vs-staged.md).

| 입력 | 기대 |
|---|---|
| 정상 목록 + Horizons 등급이 목록 어림과 다른 순서 | Horizons 등급 밝은 5개, 밝은 순(`updated`) |
| 파일이 1·12·22.9시간 전 것 | 요청 안 함(`wait`), 23시간이면 받음 |
| 목록 100줄 미만 / 받기 실패 / Horizons 모두 실패 | 기존 파일 그대로(`bad`) |
| Horizons 표 없음·등급 `n.a.`·한 줄뿐 | 그 혜성 건너뜀 |
| 예산 60초(목록 받기부터, 요청 도중 경과 포함), 요청마다 25초 | 요청마다 남은 시간까지만 기다림 → 전체 60초 이하 |
| 화면: 404·통신 실패·이상한 내용 / 그 뒤 정상 | 안 그림 / 다시 그림 |
| 화면: 표의 시각 / 사이 / 적경 359.9°→0.1° / 표 밖 | 표 값 / 선형 보간 / 0° / 안 그림 |
| 화면: 해 반대편 혜성 / 해와 90° 혜성 / 해 (1,0)·혜성 (1.2,0.2) AU(근 둘) | 꼬리 끝이 머리와 같은 방향 / 해에서 멀어지는 쪽 / 해 거리 1 AU 쪽 근 |

## 26. 덧붙임 (제안, 2026-11-23, #207 — 사람 승인 11/23 '아까 표에 해야할일들 다', 사람 병합 때 확정): 유성 `/images/sky/meteors.json`·번개 `/images/sky/lightning.json`
- 까닭: 지구에서 실제로 일어난 유성·번개를 화면 시각에 맞춰 보이려면 기록이 필요하다. 원천을 브라우저가 직접 부르지 않고 수집기가 작게 줄여 둔다(docs/research/dalmeong_observables.md 1·2절).
- 쓰는 쪽: collector(`collector/sky_meteors.py` 6시간마다, `collector/sky_lightning.py` 10분마다) → images 볼륨 `sky/`. 읽는 쪽: 화면(caddy `/images/sky/…`, 6절과 같은 볼륨·경로 규칙, 10분마다 다시 확인).
- 유성 모양: `{fetched_at, fields: ["id","t","lat0","lon0","h0","lat1","lon1","h1","mag"], meteors: [[…], …], source, link, license: "CC BY 4.0"}` — 한 줄 = `fields` 순서의 배열(GMN 궤적 id, `YYYY-MM-DDTHH:MM:SSZ`, 시작·끝 위도·경도(−180~180)·높이 km, 최대 밝기 등급). 이전 파일과 id로 합쳐 지금 −72시간 ~ 지금만, 시각 순. GMN 열은 머리글 이름(`LatBeg`·`LonBeg`·`HtBeg`·`LatEnd`·`LonEnd`·`HtEnd`·`Peak`)으로 찾음.
- 번개 모양: `{fetched_at, bucket_min: 10, sample_s: 20, buckets: {"YYYY-MM-DDTHH:M0:00Z": [[lat, lon], …]}, source, link, note}` — GOES-19 GLM 20초 파일 가운데 10분 칸마다 시작이 가장 이른 파일 하나의 플래시(위경도는 netCDF 규칙대로 `_Unsigned`·`scale_factor`·`add_offset`를 적용하고 `_FillValue`는 뺀 뒤 0.1° 반올림, 고르게 최대 60개). 지금 칸은 빼고 지난 1시간의 빈 칸만 채움, 60시간치만.
- 받기 실패·GMN 파일이 아님·기록 0건, GLM 목록 실패면 기존 파일 그대로. 채울 칸이 없으면 요청하지 않음(`same`).
- 화면: 화면 시각이 기록의 시각을 지나는 프레임에만(뒤로 가거나 30분보다 크게 뛰면 건너뜀) 지구 공과 같은 축으로, 지구 앞쪽이고 그 자리가 밤일 때만 그린다. 유성 궤적은 시작·끝을 지구 고정 벡터로 바꿔 짧은 쪽 큰 원으로 보간(날짜변경선을 넘어도 반대편으로 가지 않음). 번개 칸의 플래시는 그 10분에 고르게 폄. 파일이 없거나 못 읽으면 그 종류는 그리지 않음.

| 입력 | 기대 |
|---|---|
| GMN 정상 + 이전 파일(72시간 넘은 줄·같은 id) | 합쳐 72시간 안만, 같은 id는 새 값, 시각 순 |
| GMN 날짜 이상·위도 95°·끝이 시작보다 높음·NaN | 그 줄 건너뜀 |
| GMN 대신 안내 글 / 기록 0건 | 기존 파일 그대로(`bad`) |
| 18:47에 지난 1시간 빈 칸 | 17:40~18:30 여섯 칸, 칸마다 첫 파일 하나 |
| 18:49(같은 칸) | 요청 없음(`same`) |
| 한 칸에 플래시 80개 / 60시간 넘은 칸 | 고르게 60개 / 버림 |
| GLM 목록 실패 | 기존 파일 그대로(`bad`) |
| 화면: 기록 시각을 지남 / 크게 뜀·뒤로 / 낮 쪽 / 지구 뒤 | 나타났다 사라짐 / 안 그림 / 안 그림 / 안 그림(원판 가장자리 너머는 그림) |

## 27. 덧붙임 (제안, 2026-11-23, #245 — 결정 018 Q139 사람 '추천대로', 사람 병합 때 확정): 망원용 태양 304Å 목록 `/images/sun/304/recent.json`
- 기존 절에 **추가만** 한다(13·20절 193Å 목록은 그대로). 번호: 24~26절이 다른 PR에 있어 27로 둔다.
- 원천: SDO AIA 304Å browse 1024px `https://sdo.gsfc.nasa.gov/assets/img/browse/YYYY/MM/DD/YYYYMMDD_HHMMSS_1024_0304.jpg`(193Å와 같은 날짜 폴더 목록). 표기 "Courtesy of NASA/SDO and the AIA science team".
- 사진 파일: `/images/sun/304/<관측시각 YYYYMMDDTHHMMSSZ>.jpg` — 193Å와 같은 규칙(원본 그대로, 임시 파일 + 이름 바꾸기, JPEG 아님·10,000바이트 미만은 저장 안 함). 193Å 폴더(`/images/sun/`) 정리는 하위 폴더 `304/`를 건드리지 않는다.
- 받기: 수집기가 **1시간마다**(한 회차 최대 60초). 날짜 폴더 목록 읽기·덜 찬 날 다시 읽기는 20절과 같고, 덜 찬 날 = 그날 있어야 할 1시간 칸보다 **1장 넘게** 모자란 날.
- 고르기(목록과 정리가 같은 규칙, 최대 **97장**): 기준 = 가장 최근 사진. 기준 − 4일(포함) ~ 기준 사이의 **매시 정각 칸마다 가장 가까운 사진 한 장**(±30분, 같은 거리면 이른 쪽) + 기준. 사진이 없는 칸은 비운다.
- 목록 모양: 13절과 같고 `"wavelength_a":304`, `"interval_minutes":60`, `image`는 `/images/sun/304/`로 시작.
- 화면이 받는 법:
  - 1인칭 망원으로 해가 화면 가까이 있을 때만 화면 시각의 두 장을 받아 193Å 위에 2.5초에 걸쳐 섞는다. 망원을 풀면 2.5초에 걸쳐 193Å로 돌아가고 304Å 사진은 버린다. 넓게 볼 때는 193Å 흰 원판 그대로.
  - 목록이 없음·`wavelength_a` ≠ 304·13절 규칙으로 못 씀·`304/` 밖 사진을 빼고 2장 미만 → 304Å를 쓰지 않는다(망원도 193Å 그대로). 193Å가 저장소 샘플이면 304Å도 쓰지 않는다.
- 플레어 둘레 밝아짐(연출, 같은 이슈): 17절이 아닌 NOAA SWPC GOES 7일 플레어 목록(#89)의 M급 이상 시작·정점·끝 시각으로, 화면 시각이 그 안이면 해 눈부심 후광에 세기 × 모양을 더한다. 모양 = 시작 0 → 정점 1 → 끝 0(곧게), 세기 = M1 0.5 ~ X1 1(로그). 끝 시각이 없으면 정점 + 오르기 × 2(최소 10분). 기본 0.3, `?flareglow=0~1`로 비교.

### 테스트 경계값
| 입력 | 기대 |
|---|---|
| 기준 05:00, 사진 10분마다 5일치 | 4일 전 05:00 ~ 05:00 정각 97장 |
| 칸에서 30분 떨어진 사진 | 그 칸 사진(다음 칸과 같은 거리면 이른 칸) |
| 같은 날짜 폴더에 0193·0304 섞임 | 각 파장 회차는 제 파장만 받음 |
| `wavelength_a` 193인 목록을 304 주소에서 받음 | 304Å 안 씀 |

## 28. 덧붙임 (제안, 2026-11-23, #241 — 결정 018 사람 11/22 오후 '내 별', 사람 병합 때 확정): 내 별 고른 사람 수 `GET`·`POST /my-star`
- 번호: 24·25는 #207 브랜치가 쓰고 있어 26.
- 까닭: "이 별을 고른 사람 N명"(전체 서버 합계, DB에 숫자만). 누가 골랐는지·내가 붙인 이름은 서버에 남기지 않는다(이름은 그 사람 브라우저에만).
- **열쇠 `key`**: 별 = `hip:번호`(Hipparcos 1~120416, 앞에 0 없음), 은하·성운·성단 = 하늘 명소 키 `m31`·`m42`·`m45`·`m13`·`lmc`·`smc`. 그 밖(행성·해·지구 포함)은 422 `{"detail": {"code": "bad_key", "field": "key"|"prev"}}`.
- **`GET /my-star?key=…`** → 200 `{"key": "hip:32349", "count": 3}`. 아무도 안 골랐으면 0.
- **`POST /my-star`** 본문 `{"key": "…", "prev": "…" | null}`(다른 필드가 있으면 422 — 이름을 실수로 보내지 않게) → 200 `{"key", "count"}`(고른 뒤 수).
  - `key` +1, `prev`가 있고 `key`와 다르면 `prev` −1(0 아래로 안 감), `prev == key`면 그대로. 한 트랜잭션.
  - 선점 없음: 같은 별을 여럿이 고를 수 있음.
  - **그만두기**(#295 덧붙임, 사람 11/23 23:3x): 본문 `{"key": null, "prev": "…"}` → `prev`만 −1(0 아래로 안 감), 다른 대상은 그대로 → 200 `{"key": null, "count": null}`. `key`를 빠뜨리면(null을 직접 적지 않으면) 422, `prev`가 없거나 null·고를 수 없는 값이면 422 `bad_key`(`field: "prev"`). DB 없음 503. 화면은 이 브라우저의 내 별·붙인 이름을 바로 지우고, 요청이 실패하면 반영된 별을 기억해 두었다가 다음 고르기의 `prev`로 −1을 보낸다.
- DB 없음·연결 실패 → 503 `{"detail": {"code": "db_unavailable"}}`. 화면은 수 줄만 숨기고 내 별 고르기(브라우저 저장)는 그대로.
- 표: `my_star_counts(star_key TEXT PRIMARY KEY, n INTEGER ≥ 0)` — 마이그레이션 0004.
- 한계(알고 둠): 로그인이 없어 같은 브라우저가 여러 번 보내면 수가 부풀 수 있음. 화면은 고를 때·바꿀 때만 한 번 보냄.

| 입력 | 기대 |
|---|---|
| 처음 `GET hip:32349` | 0 |
| `POST {key: hip:32349}` 두 번(두 사람) | 1, 2 |
| `POST {key: m42, prev: hip:32349}` | m42 1, hip:32349 1 |
| `POST {key: m31, prev: m31}` | 그대로 |
| `prev`가 0인 대상 | 0 그대로 |
| `hip:0`·`hip:120417`·`hip:01`·`jupiter`·`sun`·빈 값 | 422 |
| 본문에 `nick` | 422 |
| DB 없음 | 503 |
| `POST {key: null, prev: hip:32349}`(2명 → ) | hip:32349 1, 응답 `{key: null, count: null}`, 다른 대상 그대로 |
| 아무도 안 고른 별 그만두기 | 0 그대로 |
| `{key: null}`·`{key: null, prev: null}`·`{key: null, prev: jupiter}`·`{prev: hip:1}`(key 빠짐) | 422 |

## 29. 덧붙임 (제안, 2026-11-23, #177 — 사람 11/23 '177 해야 해, 그래야 보여주지', 사람 병합 때 확정): 망원 해 일렁임 `/images/sun/live/live.json`
- 13·20절에 **추가만** 한다(넓게 볼 때·타임랩스의 4일·10분 칸은 그대로). 까닭: SDO browse는 약 10분 간격이라 망원으로 해를 볼 때 짧은 일렁임이 안 보임.
- 원천: Helioviewer.org API v2 — `getClosestImage`(`sourceId` 11 = SDO AIA 193)로 촬영 시각·태양 반지름을 알고, `takeScreenshot`(`display=true`, 1024×1024 PNG)으로 받는다. AIA 193은 약 12~36초마다 있고 가장 새 사진은 지금보다 약 1시간 늦다(11/23 확인). 표기 "Courtesy of NASA/SDO and the AIA science team · via Helioviewer.org"(SDO 이용 규칙: 비상업·교육 이용은 허락 없이, 출처 표기 요청).
- 크기: 사진마다 `imageScale` = 2 × 반지름(픽셀) × 배율(초각/픽셀) / (0.79 × 1024) → 원판 지름이 사진 너비의 **0.79**(13절 browse와 같음, 화면이 같은 원판 위에 겹침). 북쪽 위, 원판 가운데가 사진 가운데.
- 사진 파일: `/images/sun/live/<관측시각 YYYYMMDDTHHMMSSZ>.jpg` — PNG를 JPEG(품질 80, 약 80 KB)로 바꿔 저장. 임시 파일 + 이름 바꾸기. 1024×1024가 아니거나 10,000바이트 미만이면 저장하지 않는다.
- 받기: 수집기가 **10분마다**, 한 회차 최대 60초. 가장 새 사진 시각 L = `getClosestImage(지금)`. L − 1시간(**포함**) ~ L 사이의 **2분 칸**(분이 짝수, 초 00)마다, 이미 칸에서 ±60초 안의 사진이 있으면 건너뛰고, 없으면 `getClosestImage(칸)`이 ±60초 안일 때만 받는다(아니면 비움 — 지어내지 않음). 새 칸부터.
- 정리: 매 회차, 창(L − 1시간 ~ L) 안에서 칸마다 가장 가까운 한 장(같은 거리면 이른 쪽) + 가장 새 것만 남기고 지운다. 이름 규칙 밖·`.tmp`는 건드리지 않는다. L을 못 알아낸 회차는 지우지 않는다.
- 목록: `GET /images/sun/live/live.json` — 매 회차 끝(실패 회차 포함)에 폴더에 **실제로 있는** 사진으로 교체. 오래된 순.

```json
// GET /images/sun/live/live.json
{"schema":1, "instrument":"SDO/AIA", "wavelength_a":193, "generated_at":"2026-11-23T14:15:00Z",
 "window_minutes":60, "interval_minutes":2,
 "frames":[{"observed_at":"2026-11-23T12:02:05Z","image":"/images/sun/live/20261123T120205Z.jpg"}, "…",
           {"observed_at":"2026-11-23T13:01:29Z","image":"/images/sun/live/20261123T130129Z.jpg"}],
 "width":1024, "height":1024, "disk_fraction":0.79,
 "source":{"name":"NASA/SDO","url":"https://sdo.gsfc.nasa.gov/data/","via":"Helioviewer.org API v2 takeScreenshot"},
 "credit":"Courtesy of NASA/SDO and the AIA science team · via Helioviewer.org",
 "edited":true, "edits":["PNG to JPEG","mapped onto a disk in the sky","played fast in a loop"]}
```
- 화면이 받는 법: 1인칭 망원으로 해가 화면 가까이 있을 때만 목록을 받는다(첫 화면·넓게 보기는 받지 않음, 10분마다 다시). 목록이 없음(404)·JSON 깨짐·`schema` ≠ 1·`instrument` ≠ `"SDO/AIA"`·`wavelength_a` ≠ 193·`frames`가 배열이 아님 → 쓰지 않고 지금처럼 4일 타임랩스(13·20절). 프레임 하나가 `Z` UTC 시각이 아니거나 `image`가 `/images/sun/live/`로 시작하지 않으면 **그 장만** 뺀다. 남은 장이 10장 미만이거나 마지막 장이 지금보다 6시간 넘게 지났으면 쓰지 않는다.
- 재생(연출 — 빨리 감기): 최근 1시간을 약 12초에 한 바퀴(약 300배), 이웃한 두 장을 섞어 부드럽게, 마지막 → 처음도 섞어 이음. 망원으로 당기면 2.5초에 걸쳐 4일 타임랩스 위에 겹쳐 나타나고, 놓으면 2.5초에 걸쳐 사라진다. 자막에 "최근 1시간 실제 사진 빨리 감기".

### 테스트 경계값
| 입력 | 기대 |
|---|---|
| L 13:01:29 | 칸 13:00 ~ 12:02, 30칸(새것부터) |
| L 13:00:00 정각 | 12:00 포함 31칸 |
| 반지름 1619.6 px × 0.5925″ | imageScale ≈ 2.3725, 원판 = 1024 × 0.79 |
| 빈 폴더, 사진 36초 간격 | 칸마다 한 장, 새것부터, JPEG로 저장, 목록 오래된 순 |
| 10분 뒤 회차 | 새 칸만 받음, 1시간 밖은 지움 |
| 칸 앞뒤 61초 넘게 사진 없음 | 그 칸 비움 |
| PNG 대신 오류 응답 | 그 장만 건너뜀 |
| L 알아내기 실패 | 사진 그대로, 목록 다시 씀, "failed" |
| 예산 시간 다 됨 | "partial", 다음 회차에 이어 받음 |
| 이름 규칙 밖·`.tmp` | 건드리지 않음 |
| 화면: 404·`schema` 2·`instrument` 다름·`wavelength_a` 304·`frames`가 객체 | 쓰지 않음(타임랩스 그대로) |
| 화면: 형식 틀린 프레임 / 다른 폴더 | 그 장만 뺌 |
| 화면: 9장 / 마지막 장 6시간 + 1초 전 | 쓰지 않음 |
