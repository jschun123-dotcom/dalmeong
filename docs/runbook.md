# 런북 — 운영 화면과 장애 대응 (#195)

서버 명령은 **읽기 전용 확인만**(총괄 Q86, 사람). 서버를 바꾸는 일은 워크플로(deploy·rollback·model)로만 한다.
알게 된 시각을 먼저 적고, 쓴 명령과 무엇을 먼저 봤는지 남긴다. 표의 초안은 `docs/research/dalmeong_ops.md` 5절.

## 1. 운영 화면이 무엇인가

- **`/ops` — 달멍 관측소 운영 화면**(정적 페이지, 비밀번호, #195 개편 11/22). 위에서 아래로 상태등 넷(서비스·수집·예보·배포),
  큰 숫자 넷(달멍 접속 인원·현재 모델·마지막 재학습·배포 버전), 오늘 흐름(수집 → 재학습 → 게이트 → 승격·배포), 그래프 여섯, 디스크 한 줄.
  상태등·숫자·흐름은 페이지가 Grafana 조회(`/grafana/api/ds/query`, `deploy/ops/skin/queries.json`)로 30초마다 직접 읽고, 그래프는 Grafana 패널을 끼운 것.
  경고 색(초록·노랑·빨강)은 운영 관례 그대로, 회색 = 못 읽음(Grafana 로그인 전 등).
- **`/grafana` — Grafana**(로그인). 그래프를 실제로 그리는 곳. `/ops`의 칸은 이 대시보드(`달멍 관측소 운영`)의 패널을 하나씩 끼운 것이다.
- 자료: Prometheus가 **30초마다** api·room·서버(node-exporter)·수집기 지표 파일을 읽어 **7일** 보관(내부 전용, 밖에 포트 없음).
  모델 칸(예보 오차)은 DB를 **읽기 전용 사용자**(`grafana_reader`, SELECT만)로 읽는다.
  로그는 Docker가 서비스마다 10 MB × 5개까지 남긴다. → 대시보드를 **나중에 열어도** 그때 기록이 있다.

| 칸 | 실제 지표 | 노랑·빨강 |
|---|---|---|
| 서비스 상태(등) | `up` (api·room·node·prometheus) | 하나라도 0 = 빨강 |
| 수집 상태(등) | 관측(obs, 5분 바퀴) 마지막 성공 뒤 분 | 15분·60분 |
| 예보 상태(등) | 마지막 예보 발행 시각·상태(`predictions`, 3시간 블록) | 입력 없음·4시간 = 노랑, 8시간 = 빨강 |
| 배포 상태(등) | 지난 24시간 자동 복귀(`model_events` auto_revert) | 있으면 빨강 |
| 달멍 접속 인원 | `dalmeong_room_clients` 합 | — |
| 현재 모델·배포 버전 | `dalmeong_api_info`의 model_version·app_version | — |
| 마지막 재학습 | `model_runs` 마지막 결과(새 표본 부족·게이트 불합격·합격 등) | — |
| 오늘 흐름 | 한국 시각 0시부터 `collector_runs`·`model_runs`·`model_events` | 실패 있음 = 노랑, 전부 실패 = 빨강 |
| 응답 시간 | api 응답 시간 p95(5분) | 0.5초·2초 |
| 오류율 | api 5xx ÷ 전체(5분), 요청이 없으면 빈칸 | 1%·5% |
| 예보 오차 | 하루 평균 \|예보 − 정답\| Kp (지난 30일, `scores` × `best_labels`) | 1.0·2.0 |
| 수집 지연 | 수집기 바퀴별 마지막 성공 뒤 분(그래프) | 10분·30분 선 |
| CPU · 메모리 | CPU 사용 / 메모리·스왑 사용 | 80%·90% |
| 디스크(한 줄) | 디스크 사용률, 3일 추세로 본 7일 뒤 남는 공간 | 75%·85%, 7일 안에 참 = 빨강 |

## 2. 운영 화면 준비 (사람, 처음 한 번)

서버 `/srv/dalmeong/.env`에 아래 넷을 넣고(키 목록은 `deploy/server.env.example`) 다음 태그 배포를 기다리거나 `deploy.yml`을 main 대상으로 수동 실행한다. 하나라도 비어 있으면 **그 부분만 꺼지고** 사이트는 그대로 뜬다.

1. `GRAFANA_ADMIN_PASSWORD=` — `/grafana` 관리자(`admin`) 비밀번호. 비어 있으면 Grafana를 띄우지 않는다(기본 admin/admin으로 열리는 것을 막음).
   **처음 뜰 때만 쓰인다** — 나중에 바꾸려면 Grafana 화면(관리자 → 프로필 → 비밀번호 바꾸기)에서 바꾸고 `.env`도 같이 고친다.
2. `GRAFANA_DB_PASSWORD=` — 영문·숫자 **12자 이상**. 배포가 이 값으로 DB 읽기 전용 사용자 `grafana_reader`를 만들거나 비밀번호를 맞춘다(여러 번 돌려도 같음).
3. `OPS_USER=ops` — `/ops` 사용자 이름.
4. `OPS_PASSWORD_HASH=` — `/ops` 비밀번호의 bcrypt 해시를 **base64로 바꾼 것**(`.env`에 `$` 글자가 들어가지 않게). 비어 있으면 아무도 못 들어간다.
   만드는 법(서버나 Docker가 있는 PC, 비밀번호는 화면에 안 보이게 입력):
   ```bash
   read -rs P && docker run --rm caddy:2.10-alpine caddy hash-password --plaintext "$P" | tr -d '\r\n' | base64 -w0; echo; unset P
   ```

확인: 브라우저에서 `https://<도메인>/grafana` 로그인 → `https://<도메인>/ops` 비밀번호 → 상태등·숫자가 회색이 아니고 그래프 6칸이 그려지는지.
칸이 Grafana 로그인 화면으로 보이면 `/grafana`에 먼저 로그인하고 `/ops`를 새로 고친다(같은 도메인이라 한 번이면 됨).

## 3. 발표 시연 순서

1. **시연 중에는 달멍 화면만 연다.** 대시보드는 닫아 둔다(청중 PC와 같은 저사양 기준, 그래프 칸이 브라우저를 무겁게 하지 않게).
   Prometheus는 대시보드가 닫혀 있어도 늘 30초마다 모은다.
2. 시연이 끝나면 `/ops`를 연다 → 위의 **보는 시간 → "지난 15분"**.
3. 방금 시연 동안의 **함께 보는 사람(접속)·대답 빠르기·숨 고르기(CPU·메모리)**를 짚는다. "시연하는 동안 이만큼 접속했고, 응답은 이 정도, 서버는 여유가 있었다."
4. 아래 **예보가 얼마나 맞았나**(지난 30일)로 넘어가 "모델이 매일 다시 배우고, 맞는 정도를 이렇게 본다"로 재학습·게이트 이야기와 잇는다.
5. 질문이 나오면 위 표의 실제 지표 이름으로 설명하고, 필요하면 "Grafana" 단추로 원래 대시보드를 보여 준다.

발표 한 줄: "데이터·기록은 Prometheus와 Grafana가 하고, 우리가 만든 것은 달멍다운 겉모습 한 장입니다."

## 4. 장애 대응 표

| # | 증상 | 먼저 볼 것 | 조치 |
|---|---|---|---|
| 1 | 사이트가 안 열림 | `docker compose ps`, `docker compose logs --tail 50 caddy web` | 마지막 배포가 원인이면 rollback.yml `image` |
| 2 | `/api/health` 실패·5xx | `logs --tail 100 api`, `/health`의 model_version | 모델이면 rollback.yml `model`, 상태가 어긋났으면 `reconcile` |
| 3 | 수집기 stale | `logs --tail 100 collector`, 원본 사이트가 살아 있는지 | 원본 장애면 기다림(지어내지 않음), 수집기 문제면 이미지 되돌리기 |
| 4 | 예보 no_model·expired | `/forecast` 상태, model.yml 마지막 실행 | 재학습 실패 이슈 확인, 필요하면 model.yml 수동 실행 |
| 5 | 재학습 게이트 3일 연속 | 자동 이슈의 실행 링크·G1~G3 | 운영 모델 유지(자동), 원인만 기록 |
| 6 | 승격 실패(자동 복귀됨) | 관측소 기록, 실행 로그 | 이미 원래 모델 — 원인 확인 뒤 다음 재학습 |
| 7 | 배포 실패(자동 복귀됨) | 관측소 `auto_revert` 기록, deploy 실행 로그 | 이미 이전 release — 고친 뒤 새 태그 |
| 8 | 디스크 부족 | `df -h`, `df -i`, `du -sh /srv/dalmeong/*` | 로그 크기 제한 확인, 오래된 이미지는 **이름을 보고** `docker rmi` — `docker system prune` 쓰지 않음 |
| 9 | 메모리 부족·OOM | `free -h`, `vmstat 1 5`(si·so), `docker stats --no-stream`, `docker inspect --format '{{.State.OOMKilled}}' <컨테이너>` | 어느 서비스인지 보고 상한 조정은 PR로(compose). 운영 화면이 원인이면 Grafana부터(192 MB) |
| 10 | DB 다운 | `logs --tail 50 postgres`, 볼륨·디스크 | `down -v` 금지, 백업에서 복원은 사람 |
| 11 | HTTPS 인증서 | `logs caddy`(acme), 도메인 DNS | 사람(인프라) |
| 12 | `/ops` 칸이 비거나 오류 | `/grafana` 로그인 되는지, `logs --tail 50 grafana` | Grafana 멈춤이면 다음 배포가 다시 띄움(운영 화면은 실패해도 앱 배포는 성공). 모델 칸만 비면 `GRAFANA_DB_PASSWORD` 확인 |
