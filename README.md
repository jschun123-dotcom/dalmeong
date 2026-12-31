# 달멍 (Cosmic Oasis)

**달의 바닷가에 앉아 진짜 지구를 바라보며 쉬는 3D 웹 공간입니다.**
바다와 오로라는 직접 만든 우주 날씨 예보 모델에 따라 달라지고, 그 모델은 매일 새 관측 자료로 스스로 다시 학습하고 배포됩니다.

### ▶ 바로 들어가기: https://jsc.eta.pyhub.kr

설치와 로그인은 필요 없습니다. PC의 크롬이나 엣지에서 주소를 열고 **입장**을 누르면 됩니다.

![달멍 화면. 달의 바닷가에서 바라본 지구](docs/images/home.jpg)

- 과제: 미니프로젝트 5 · ML 시스템 클라우드 배포 (2026-11-18 ~ 11-24, 발표 11-24)
- 발표 자료: [dalmeong-slides.pdf](docs/presentation/dalmeong-slides.pdf)
- 계획서: [docs/project-plan.md](docs/project-plan.md)
- AI 도구로 살펴보실 때: 요구별 근거 파일과 테스트 위치를 [AGENTS.md](AGENTS.md)에 정리했습니다

---

## 1. 어떤 서비스인가

| | |
|---|---|
| 하는 일 | 여러 사람이 브라우저로 달에 모여, 채팅 없이 음악을 들으며 지구와 태양, 별을 함께 바라봅니다 |
| 진짜인 것 | 지구 구름은 위성 관측 자료, 태양은 NASA SDO 사진, 별은 실제 별 목록, 달 땅은 아폴로 11호 착륙지의 실측 높이 자료입니다 |
| 모델이 하는 일 | 실시간 태양풍으로 다음 3시간의 **Kp**(지구 자기장이 흔들리는 정도, 0~9)를 예보합니다. 잔잔하면 바다가 고요하고, 폭풍이면 파도와 오로라가 커집니다 |
| 하지 않는 것 | 광고, 결제, 점수, 알림이 없습니다. 의료나 치료 효과를 주장하지 않습니다 |

실제와 다르게 연출한 것(달을 실제 거리의 1/5로 가까이 둔 것 등)은 숨기지 않고 [docs/real-vs-staged.md](docs/real-vs-staged.md)와 화면의 '출처' 단추에 적었습니다.

## 2. 접속해서 둘러보기

| 순서 | 볼 것 | 여는 곳 |
|---|---|---|
| 1 | 지금 예보에 맞춘 달멍 화면. 왼쪽 위에 예보 Kp가 나옵니다 | https://jsc.eta.pyhub.kr |
| 2 | 폭풍일 때의 화면(연출용 주소) | https://jsc.eta.pyhub.kr/?sea=storm |
| 3 | **관측소**: 예보와 실제 Kp 그래프, 지금 모델, 재학습·게이트·승격 기록 | https://jsc.eta.pyhub.kr/observatory.html |
| 4 | 예보 API의 실제 응답 | https://jsc.eta.pyhub.kr/api/forecast |
| 5 | 서버 상태와 지금 앱·모델 버전 | https://jsc.eta.pyhub.kr/api/health |
| 6 | 서버가 잠깐 멈췄을 때 나오는 기다리기 페이지 | https://jsc.eta.pyhub.kr/oops/wait |

운영 대시보드(`/ops/`)는 비밀번호로 막아 두었습니다. 모델과 재학습 기록은 관측소에서 누구나 볼 수 있습니다.

**조작 키** (화면 오른쪽 아래 ⌨ 단추에서도 볼 수 있습니다)

| 키 | 하는 일 |
|---|---|
| `W` `A` `S` `D` 또는 방향키 | 걷기 |
| `F` | 의자에 앉기, 일어서기 |
| `Space` | 점프. 공중에서 한 번 더 누르면 둥실 떠오름 |
| 마우스 왼쪽 끌기 | 둘러보기 |
| 휠 | 확대, 축소. 끝까지 당기면 망원으로 태양과 행성이 크게 보임 |
| `V` | 1인칭, 3인칭 바꾸기 |
| `H` | 글자를 숨기고 화면만 보기 |

휴대폰에서도 열리지만 걷기 조작이 아직 없어 PC를 권합니다.

| 폭풍일 때 (`?sea=storm`) | 관측소 (2026-12-31) |
|---|---|
| ![폭풍 연출 화면](docs/images/storm.jpg) | ![관측소 화면. 예보와 실제 Kp, 재학습 기록](docs/images/observatory.png) |

## 3. 과제 요구 5개와 확인하는 곳

| # | 요구 | 달멍에서 한 것 | 코드 |
|---|---|---|---|
| ① | Lightsail 인스턴스·버킷 | 운영 서버 1대(4GB)와 검사 전용 서버 1대, 비공개 버킷(모델, 학습 자료, DB 백업, 음악). 서버에 AWS 키 파일을 두지 않음 | [deploy/lightsail/](deploy/lightsail/) |
| ② | GitHub CI/CD | PR 검사 → main 병합 → `v*` 태그 → 같은 커밋의 검사 성공 확인 → 배포 → 서비스별 확인 | [ci.yml](.github/workflows/ci.yml) · [deploy.yml](.github/workflows/deploy.yml) |
| ③ | 새 데이터 자동 학습과 검증 | 태양풍과 Kp를 5분마다 수집, 매일 재학습, 게이트 G1~G4 통과 여부 판정 | [model.yml](.github/workflows/model.yml) · [training/gate.py](training/gate.py) |
| ④ | 통과한 모델을 API 서버로 배포 | 게이트를 통과한 ONNX 모델만 자동 승격 | [deploy/promote.sh](deploy/promote.sh) · [api/](api/) |
| ⑤ | 롤백 | 배포나 승격이 실패하면 자동 복귀. 앱과 모델을 따로 되돌리는 수동 워크플로도 있음 | [deploy/rollback.sh](deploy/rollback.sh) · [rollback.yml](.github/workflows/rollback.yml) |

⑤는 실제로 일어난 기록이 있습니다. 2026-11-23에 v0.10.0 배포가 확인 단계에서 실패해 v0.9.1로 자동 복귀했고, 다시 실행해 성공했습니다(발표 자료 15쪽).

## 4. 지금 상태 (2026-12-31 확인)

| 항목 | 값 |
|---|---|
| 앱 버전 | v0.17.0 |
| 모델 버전 | `2026-12-30-r46-1` |
| 재학습 워크플로 | 46번 실행, 43번 성공. 실패 3번은 처음 준비하던 11/20과 11/23 |
| 배포 워크플로 | 33번 실행, 29번 성공, 4번 실패 |
| 최근 7일 예보 | 3시간 블록 56개, 실제 Kp와 평균 차이 0.53 |

발표가 끝난 뒤에도 사람이 버튼을 누르지 않고 재학습과 승격이 계속되고 있습니다. 예약 시각은 매일 03:40(KST)이고, GitHub 예약 실행이 밀려 실제로는 그보다 몇 시간 늦게 돕니다.

## 5. 구조

![달멍 전체 구성](docs/images/architecture.png)

운영 서버 한 대에 Docker Compose로 컨테이너 10개를 띄웁니다([deploy/compose.yml](deploy/compose.yml)).

| 컨테이너 | 하는 일 |
|---|---|
| caddy | 입구. HTTPS와 주소별 전달 |
| web | 3D 화면(Three.js) |
| api | 예보 서버(FastAPI + ONNX) |
| room | 실시간 방(FastAPI + Socket.IO, 최대 30명) |
| collector | 태양풍·Kp 수집, 3시간마다 예보 요청과 채점, 위성 사진 받기 |
| postgres · migrate | DB, 표 맞추기 |
| node-exporter · prometheus · grafana | 서버 지표 수집과 운영 대시보드 |

설계에서 중요하게 본 것은 세 가지입니다.
- **방(room)과 예보(api)를 나눔**: 모델을 바꾸거나 되돌려도 접속한 사람이 끊기지 않습니다.
- **러너를 둘로 나눔**: PR 코드를 실행하는 검사 러너에는 권한과 비밀값이 없고, 배포는 운영 러너만 합니다. GitHub에 서버 접속 키를 두지 않습니다.
- **모델과 백업은 버킷에 둠**: 서버가 사라져도 남아서 되돌릴 근거가 됩니다.

## 6. 모델

- **입력 5개**: 직전 3시간 태양풍의 속도, 밀도, 자기장 Bz와 Bt, 그리고 한 블록 전 Kp
- **출력**: 다음 3시간의 Kp
- **자료**: NASA OMNI 태양풍과 GFZ Kp, 1995~2025년. 시험은 학습에 쓰지 않은 2020~2025년(17,222행)

| 모델 | 시험 RMSE | 폭풍 RMSE |
|---|---:|---:|
| 기준선(직전 Kp 그대로) | 1.101 | 2.151 |
| 선형회귀 | 0.804 | 1.968 |
| RandomForest | 0.775 | 1.682 |
| ExtraTrees | 0.781 | 1.757 |
| **HistGradientBoosting (사용)** | **0.768** | **1.629** |

**게이트**: 아래를 모두 통과해야 새 모델이 서버로 갑니다.

| 검사 | 조건 | 까닭 |
|---|---|---|
| G1 | 기준선보다 오차가 작음 | 가장 단순한 방법보다는 나아야 함 |
| G2 | 지금 모델보다 0.01 넘게 나빠지지 않음 | 새 모델이 조금씩 나빠지는 것을 막음 |
| G3 | 폭풍 오차가 지금 모델 + 0.03 이하, 1.70 이하 | 평균에 묻히는 폭풍 실수를 막음 |
| G4 | 원본, ONNX, 컨테이너의 답 차이가 0.0001 미만 | 학습한 모델과 서버 모델이 다르게 답하는 것을 막음 |

자세한 비교는 [training/reports/](training/reports/), 코드 설명은 [docs/code-guide.md](docs/code-guide.md)에 있습니다.

## 7. 한계와 아직 안 되는 것

- 폭풍일 때 실제보다 평균 1.1 낮게 예보합니다.
- 해마다 다시 학습해도 오차가 크게 줄지는 않았습니다. 재학습의 역할은 성능을 높이는 것보다 새 자료를 안전하게 반영하는 데 있습니다([오차 그림](training/reports/eda/6_drift_error.png)).
- 운영 서버가 한 대라 서버가 멈추면 서비스도 멈춥니다.
- 휴대폰에서는 걷기 조작이 없습니다.
- 확대했을 때 실제 관측 사진을 겹쳐 보이는 기능(`?hips=1`)은 시험판입니다.

## 8. 직접 돌려 보기

필요한 것: Python은 [.python-version](.python-version), Node.js는 [.node-version](.node-version)에 적힌 버전, 그리고 [uv](https://docs.astral.sh/uv/)

```bash
# 화면만 보기 (서버 없이 저장소에 든 샘플 자료로)
cd web
npm ci
npm run dev

# 전체 검사(저장소 맨 위 폴더에서): Python 테스트, 화면 테스트와 빌드
bash scripts/check.sh
```

화면은 http://localhost:5173 에서 열립니다. 처음 켤 때는 최근 태양 사진을 받느라 30초쯤 걸릴 수 있습니다.

Windows에서는 Git Bash에서 `PYTHONUTF8=1 bash scripts/check.sh`로 돌리면 됩니다. 서버용 셸 스크립트 테스트는 리눅스에서만 돌고 Windows에서는 건너뜁니다.

배포는 `v*` 태그를 올리면 시작됩니다. 자체 러너와 Lightsail 서버가 연결된 원래 저장소에서만 돌고, 이 저장소의 워크플로는 읽는 용도입니다. 순서는 [deploy/README.md](deploy/README.md)에 있습니다.

## 9. 폴더와 문서

| 폴더 | 내용 |
|---|---|
| `web/` | 화면(Vite + Three.js) |
| `api/` · `room/` · `collector/` | 예보 API, 실시간 방, 수집기 |
| `training/` | 학습, 게이트, 재학습, 데이터 분석 |
| `db/` | DB 표 정의 |
| `deploy/` | 배포·승격·롤백 스크립트, Compose, 오류 페이지, 모니터링 |
| `.github/workflows/` | CI, 배포, 재학습, 롤백, 백업 |

| 문서 | 내용 |
|---|---|
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | 구조와 선택 이유 |
| [contracts-1A.md](docs/contracts-1A.md) | api와 room의 약속(형식, 상태 코드) |
| [code-guide.md](docs/code-guide.md) | 핵심 코드 설명 |
| [decisions/](docs/decisions/) | 결정 기록. 주제 선정(002), 게이트 숫자(007)부터 보시면 됩니다 |
| [ai-collaboration.md](docs/ai-collaboration.md) | AI와 함께 만든 방법과 사람이 한 일 |
| [research/](docs/research/) | 모델 후보, 위성 자료 조건, 부하 측정 같은 조사 |

## 10. AI와 함께 만든 방법

사람이 주제와 구조, 게이트 기준을 정하고, Claude가 이슈별로 구현하고, 다른 회사의 AI인 Codex가 PR을 독립 검토했습니다. 역할과 지킨 규칙, 실제로 있었던 실수는 [docs/ai-collaboration.md](docs/ai-collaboration.md)에 적었습니다.

## 11. 자료 출처와 이용 조건

사진, 별 목록, 음악은 저마다 이용 조건이 다르고, 별 목록처럼 **비영리로만 쓸 수 있는 자료**가 섞여 있습니다. 목록은 [docs/CREDITS.md](docs/CREDITS.md)에 있습니다.

---

이 저장소는 비공개로 운영하는 저장소의 공개판입니다. 코드는 운영 중인 v0.17.0과 같고, 작업 일지와 개인 설정은 뺐습니다. 그래서 커밋과 PR 기록은 여기에 없습니다. 문서에 나오는 `#숫자`는 원래 저장소의 이슈와 PR 번호입니다.
