# AGENTS.md · 달멍 저장소 안내

> 미니프로젝트 5 "ML 시스템 클라우드 배포" 제출물. 우주 날씨 지수 Kp를 예보하는 모델을 매일 다시 학습하고, 게이트를 통과하면 자동으로 서버에 승격하는 MLOps 시스템과, 그 예보로 바다와 오로라가 바뀌는 3D 웹 화면입니다.

이 파일은 AI 도구(Claude Code, Codex 등)가 저장소를 빠르게 읽도록 돕는 안내입니다. 사실과 파일 위치만 적었습니다. 값은 2026-12-31에 확인했습니다. 설명과 코드가 다르면 코드가 맞습니다.

- 운영 주소: https://jsc.eta.pyhub.kr
- 지금 버전 확인: https://jsc.eta.pyhub.kr/api/health
- 재학습·승격 기록(JSON): https://jsc.eta.pyhub.kr/api/observatory
- 사람용 설명: README.md

## 읽는 순서

1. README.md: 서비스, 과제 요구, 구조, 모델, 한계
2. docs/ARCHITECTURE.md: 구조와 선택 이유(4절 모델과 시간, 5절 재학습·승격, 6절 배포·롤백·러너 규칙)
3. docs/code-guide.md: 핵심 코드 설명
4. 아래 '과제 요구와 근거'의 파일

## 과제 요구와 근거

| 요구 | 구현 | 테스트 |
|---|---|---|
| ① Lightsail 인스턴스·버킷 | deploy/lightsail/launch.sh, deploy/lightsail/README.md, deploy/compose.yml | deploy/tests/test_ops_compose.py |
| ② CI/CD | .github/workflows/ci.yml (check, images), .github/workflows/deploy.yml (verify → build → deploy → release), deploy/deploy.sh | deploy/tests/test_deploy.py, test_deploy_workflow.py, test_deploy_ci_gate.py |
| ③ 새 데이터 자동 학습·검증 | collector/obs/ (수집), .github/workflows/model.yml (guard → export → train → promote → record → alert), training/retrain.py, training/gate.py 의 g1·g2·g3·judge | training/tests/test_retrain.py, test_gate.py, test_export.py |
| ④ 통과 모델을 API로 배포 | deploy/promote.sh, api/model.py, api/main.py 의 /predict·/forecast | deploy/tests/test_model.py, api/tests/test_api_predict.py, test_api_forecast.py |
| ⑤ 롤백 | deploy/deploy.sh (실패 시 자동 복귀), deploy/rollback.sh (image, model, reconcile), .github/workflows/rollback.yml | deploy/tests/test_rollback.py |

## 데이터가 흐르는 길

1. collector가 5분마다 태양풍과 Kp를 받아 postgres에 쌓음 (collector/obs/, db/migrations/0001_init.sql)
2. 3시간마다 api의 /predict를 불러 예보를 저장하고, 정답이 오면 채점 (collector/forecast/issue.py, score.py)
3. 매일 새 3시간 블록이 4개 이상이면 다시 학습 (training/rules.py, training/retrain.py)
4. 게이트 G1~G3와 parity(G4)를 통과하면 승격, 아니면 지금 모델 유지 (training/gate.py, deploy/promote.sh)
5. 화면이 /forecast를 읽어 바다와 오로라를 바꿈 (web/src/forecast.js, web/src/screen-weather.js)

## 숫자와 근거

- 시험 RMSE 0.768, 기준선 1.101, 폭풍 RMSE 1.629: training/reports/17_model_compare.md
- 시험 구간 2020~2025, 17,222행은 학습에 쓰지 않음: training/rules.py
- 게이트 숫자를 정한 이유: docs/decisions/007-게이트-숫자와-parity-입력.md, training/reports/16_backtest_fixed_bz.md
- 데이터 분석: training/reports/eda.md
- 동시 접속 측정: docs/research/load-baseline.md, docs/research/measure-fps-30users.md

## 알려진 한계

- 폭풍(Kp 5 이상)을 평균 1.1 낮게 예보함
- 해마다 다시 학습해도 오차가 거의 같음: training/reports/eda/6_drift_error.png
- 운영 서버가 한 대라 이중화가 없음
- 휴대폰에서 걷기 조작이 없음
- 화면의 일부는 연출임: docs/real-vs-staged.md

## 개발할 때 지킨 규칙

코드 주석의 "AGENTS 보안", "AGENTS 테스트 규칙"은 원본의 규칙 문서를 가리킵니다. 요점은 아래와 같습니다.

- 보안: 비밀값을 커밋하지 않음. 워크플로 입력은 env로만, 토큰은 stdin으로만 넘김. 서버 변경은 워크플로로만 함
- 러너: PR 코드와 판정은 검사 러너(`ci`, 읽기 권한만), 배포·승격·롤백은 운영 러너(`lightsail`, main과 `v*` 태그만). 확인하는 테스트는 deploy/tests/test_runner_labels.py
- 동시 실행: 서버 상태를 바꾸는 작업은 `lightsail-state` 그룹에서 하나씩만 돌고 중간에 취소하지 않음
- 테스트: 구현이 아니라 계약(형식, 상태 코드, 경계값)을 확인함. Docker 없이 `bash scripts/check.sh`로 돎
- 반복 방지: 게이트에서 3일 연속 막히면 이슈를 하나 만듦(training/history.py)

## 저장소에서 알 수 없는 것

- 이 저장소는 비공개 원본에서 코드와 문서를 옮긴 것이라 커밋, PR, 이슈, Actions 실행 기록이 없음. 문서의 #숫자는 원본의 번호
- 워크플로는 원본에 연결된 자체 러너에서만 돎. 여기서 실행 기록이 없는 것은 정상
- 실제로 도는지는 위 운영 주소의 /api/health와 /api/observatory로 확인할 수 있음
- docs/decisions/와 docs/research/는 그때 쓴 기록이라 지금 코드와 다른 곳이 있을 수 있음
