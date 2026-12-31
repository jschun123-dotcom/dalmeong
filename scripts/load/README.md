# room 부하 시험 (#34)

가짜 접속 30명(상한)으로 실제 서버를 두드려 지연·놓친 스냅샷·재접속·서버 메모리를 숫자로 본다.
**실제 서버에 부하를 주는 실행은 사람만** — Actions의 `load-test` 워크플로(main 대상 수동 실행).

## 무엇을 하나
| 가짜 접속 하나가 | 값 |
|---|---|
| 보내는 것 | `move` 10Hz(시작 줄 근처 천천히 걷기), `face` 8초마다(1~5), `ping` 2초마다 |
| 받는 것 | `welcome`, `snapshot` 10Hz |
| 재는 것 | 방송 지연(받은 시각 + 시계 차이 − `ts_ms`), 놓친 스냅샷(`seq` 빈 곳), ping RTT, 끊김·재접속 시간 |
| 재접속 대기 | 0.5 → 최대 2초(시험용). 화면은 2 → 10초라 실제 사람은 더 늦을 수 있음 |

계산 규칙은 계약 7절(결정 006) 그대로: 연결 구간마다 `(마지막 seq − 첫 seq + 1) − 받은 개수`, seq가 줄면 서버 재시작 → 새 구간,
끊겨 있던 동안은 놓친 것이 아니라 재접속 시간으로 센다. 시계 차이는 RTT가 가장 짧은 ping으로 잡는다.

## 합격 기준(제안 — 사람 확정 전)
| 기준 | 제안값 | 근거 |
|---|---|---|
| 방송 지연 p95 | < 200 ms | 계약 7절 후보(이슈 본문 예시는 300 ms) |
| 놓친 스냅샷 비율 | < 1% | 계약 7절 후보 |
| 끝날 때 모두 접속 | 전원 | 이슈 완료 조건 |
| 끊긴 뒤 모두 다시 붙음 | 0명 못 돌아옴 | 이슈 완료 조건(배포 중) |
| 가장 긴 재접속 | ≤ 15초 | [추론] 배포 전환·room 재시작 + 재접속 대기 2초 |
| 31번째 접속 | `room full` 거절 | 계약 1절 |

값은 `scripts/load/stats.py`의 `DEFAULT_CRITERIA` 한 곳.

## 돌리는 법 (사람)
Actions → `load-test` → Run workflow(branch main):

| 시나리오 | 입력 | 사람이 할 일 |
|---|---|---|
| `steady` | 30명 · 300초 | 없음 |
| `deploy` | 30명 · 600초 | 실행 뒤 약 1분(접속이 다 붙은 뒤) v* 태그 push → 배포가 시험 중에 돈다 |
| `restart` | 30명 · 300초 | 없음(가운데쯤 room 컨테이너만 다시 시작, `lightsail-state`) |

결과: 실행 요약(Summary)의 표 한 장 + 아티팩트 `load-result`(load.json·log), `server-stats`(Prometheus 구간·docker stats).
시험 중에는 러너를 잡지 않는다(가짜 접속은 GitHub 러너, 서버 자원은 끝난 뒤 Prometheus 기록으로) → `deploy` 때 배포 job이 바로 돈다.

주의
- 진짜 사람이 들어와 있으면 상한 30 때문에 일부 가짜 접속이 거절된다(표에 '모두 접속' 실패로 보임). 발표 전 비어 있을 때 돌린다.
- 서버 자원은 Prometheus 30초 간격이라 짧은 튐은 안 보인다. 컨테이너별 값은 끝난 뒤 한 번.
- GitHub 러너 → 서버 경로의 인터넷 지연이 방송 지연에 들어간다(실제 사람과 같은 길).

## 로컬에서 도구만 확인 (서버 없이)
```bash
uv run uvicorn room.main:app --port 8001 &
uv run python -m scripts.load.room_load --smoke          # 3명 · 10초
uv run python -m scripts.load.report load.json           # --out load.json 으로 저장했을 때
```
