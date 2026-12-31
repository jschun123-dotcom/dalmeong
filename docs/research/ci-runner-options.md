# 공개 저장소 PR 검사 러너 선택지
**정하려는 것**: 저장소를 공개(11/24)한 채 PR 검사를 어느 러너에서 돌릴까 — ① 다시 비공개 ② 검사·판정을 GitHub 호스팅 러너로 ③ 지금 유지(외부 기여자 승인) 중 하나. (검토 반영 1/2에서 ② 범위를 "PR 검사만" → "모두"로 바꿈)
**볼 범위**: GitHub 공식 문서(요금·러너 사양·한도·포크 PR 권한·승인 설정), 저장소 워크플로·설정(gh API 읽기만), 비용은 `aws-credit-account-move.md` 3절 · 조사일 2026-11-25 · 이슈 #339

## 결론
1. **공개 저장소에서 표준 호스팅 러너는 무료**이고 사양(4 vCPU·16 GB)이 검사 인스턴스(2 GB)보다 크며, Docker·Compose·PostgreSQL 서비스 컨테이너가 그대로 된다 → 지금 PR 검사(check·images·compose 확인·DB 검사)는 호스팅 러너에서 돌 수 있다. [확인 + 실행은 미확인]
2. **PR 검사만 호스팅 러너로 옮겨도(②) 낯선 코드가 검사 러너에 안 온다고 보장할 수 없다**: 포크 PR은 자기 브랜치의 workflow 파일(`runs-on`)을 고쳐 등록된 self-hosted 라벨을 다시 지정할 수 있고, 러너를 특정 workflow·이벤트로 묶는 러너 그룹은 **조직(Team 플랜) 기능** [확인 ⑰]. 개인 계정 저장소(이 저장소 `owner.type: User`)에서 쓸 제한 설정은 공식 문서에서 **찾지 못함(미확인 — "없다"는 문장도 못 봄)**. 이 조사는 **제한할 수 없다고 전제**하고, 그러면 남는 막이는 "외부 기여자 승인" 하나뿐(③과 같음). → 2절 아래·⑰⑱
3. 그래서 (위 전제 아래) **판정 job(8곳)·부하 시험까지 모두 호스팅 러너로 옮기고 검사 인스턴스를 지움(그 전까지 비공개)** 이 추천. 비용은 공개 여부에 달림(4절): **다시 공개하면** GitHub 0원 + Lightsail 월 −$12~−$24(인스턴스 몇 대가 과금 중인지 미확인), **비공개로 두면** 월 2,000분을 넘는 GitHub 추가 요금(지금 실행 속도로 월 약 $13~$74 [추론])이 붙어 순비용이 줄지 않을 수 있음. 단 **운영 러너(`lightsail`)도 self-hosted라 공개 저장소에서는 같은 위험이 남음** — 공개를 유지하는 한 승인 정책이 유일한 막이(정해야 할 것). 그동안 PR 검사를 돌린 검사 러너는 오염됐을 수 있어 **재사용하지 않고 폐기**.

## 추천: ① 지금 바로 비공개 → ② 모든 검사·판정·부하 시험을 호스팅 러너(`ubuntu-latest`)로 → 검사 인스턴스 2대 폐기 → (사람 결정 시) 다시 공개
- 이유(**전제: 개인 계정 저장소에서 self-hosted 러너를 workflow·이벤트로 제한할 수 없음** — 공식 문서에서 그런 설정을 찾지 못함, 미확인 ⑰. 제한 설정이 있다고 밝혀지면 ②′를 다시 볼 수 있음): 그러면 "검사 러너에 낯선 코드가 안 온다"를 보장하는 방법은 **검사용 self-hosted 러너를 아예 없애는 것**뿐. 바꾸는 동안 열려 있지 않게 먼저 비공개(포크 PR이 사실상 없음).
- 전환 절차(순서대로):
  1. 저장소 비공개(사람 설정). 이 시점까지는 기존 검사 러너 오염 가능성이 **남아 있음**(그동안 PR 검사를 돌림 — 남은 프로세스·변조된 도구가 판정 job을 속일 수 있음 [확인 ⑱ "persistently compromised"]).
  2. 워크플로 바꾸는 PR: ci·db-postgres·load-test `load`·판정 job 8곳의 `runs-on`을 `ubuntu-latest`로, `test_runner_labels.py` 규칙 변경(순서대로만 하는 작업, 사람 병합).
  3. 병합 뒤 검사 러너 2개를 GitHub에서 **등록 해제**, Lightsail 인스턴스 `dalmeong-runner`·`dalmeong-runner2` **삭제**(스냅샷으로 되살리지 않음), 고정 IP 해제. 다시 필요하면 새 이미지로 **깨끗하게 새로 만들고** 같은 디스크를 재사용하지 않음.
  4. 사람이 정하면 다시 공개. 승인 정책은 `all_external_contributors` 유지, workflow 파일을 고친 포크 PR은 승인하지 않음. 비공개로 두면 GitHub 추가 요금이 붙음(4절) — 공개 여부와 비용을 함께 정함.
- 남는 위험: 운영 러너(`[self-hosted, lightsail]`)는 배포에 꼭 필요해 남음 → 공개 중 포크 PR이 승인되면 운영 서버까지 닿을 수 있음 [추론 — ⑰과 같은 이유]. 공개를 길게 둘지 사람 결정.
- 잃는 것: 부하 시험 출발 위치가 시드니 검사 인스턴스 → GitHub 데이터센터로 바뀌어 #332 기준값과 비교가 끊김(새 기준 다시 측정).
- 이것은 direction 4절 큰 변경(인프라·보안·워크플로 규칙)이므로 사람 결정. 결정은 #336과 함께.

## 1. GitHub 호스팅 러너 — 무료·한도·사양 (공식 문서)
| # | 항목 | 내용 | 표시 | 출처 (본 날 2026-11-25) |
|---|---|---|---|---|
| 1 | 공개 저장소 요금 | "The use of standard GitHub-hosted runners is free: … In public repositories" | [확인] | https://docs.github.com/en/billing/concepts/product-billing/github-actions |
| 2 | 비공개(Free 플랜) 포함량 | "GitHub Free \| 500 MB \| $12 USD \| 10 GB" (포함 사용량이 분이 아니라 금액). "$300 USD covers 50,000 minutes on a standard Linux runner at $0.006 USD per minute" | [확인] | 같은 곳 |
| 3 | 비공개 포함량을 분으로 | $12 ÷ $0.006 = 약 2,000분/월 | [추론] 식 | 위 두 숫자 |
| 4 | self-hosted 요금 | "Self-hosted runners." — 포함량을 줄이지 않고 무료로 남는 항목에 있음. self-hosted 분당 요금 언급 없음 | [확인] | 같은 곳 |
| 5 | 사양 — 공개 저장소 Linux | `ubuntu-latest`·24.04 등: CPU 4, RAM 16 GB, SSD 14 GB, x64 | [확인] | https://docs.github.com/en/actions/reference/runners/github-hosted-runners |
| 6 | 사양 — 비공개 저장소 Linux | CPU 2, RAM 8 GB, SSD 14 GB | [확인] | 같은 곳 |
| 7 | job 시간 한도 | "Job execution time \| 6 hours" | [확인] | https://docs.github.com/en/actions/reference/limits |
| 8 | 동시 실행 (Free) | "Standard GitHub-hosted runner \| Free \| 20 \| 5" (전체 20, macOS 5) | [확인] | 같은 곳 |
| 9 | 설치된 도구 | Ubuntu 24.04 이미지: "Docker Client 28.0.4", "Docker Server 28.0.4", "Docker Compose 2.38.2", "Node.js 22.23.5", "shellcheck \| 0.9.0-1" (이미지 20261116). uv는 목록에 없음 → `setup-uv`가 받음 | [확인] | https://github.com/actions/runner-images/blob/main/images/ubuntu/Ubuntu2404-Readme.md |
| 10 | 서비스 컨테이너 | "If you are using GitHub-hosted runners, you must use an Ubuntu runner." | [확인] | https://docs.github.com/en/actions/using-containerized-services/about-service-containers |

## 2. 지금 검사가 호스팅 러너에서 돌 수 있나
저장소 읽기(gh API, 11/25): 공개(`visibility: public`), 포크 0, 승인 정책 `all_external_contributors`, 러너 3개 — `dalmeong`(lightsail, 온라인), `dalmeong-runner`(ci, 온라인), `dalmeong-runner2`(ci, **오프라인**). [확인]

| 검사 | 트리거 | 지금 러너 | 필요한 것 | 호스팅 러너에서 | 표시 |
|---|---|---|---|---|---|
| ci `check` | PR·main push | ci | uv·node(setup 액션), shellcheck, pytest·web 빌드 | 됨: 액션으로 받고 shellcheck 있음(1-9). 11/24 main 실행 약 3분, 한도 15분 | [확인] 도구 / [추론] 시간 |
| ci `images` | PR·main push | ci | docker build 4개, compose 묶음(postgres·api·room·web·caddy·collector·prometheus), 80번 포트 | 됨: Docker·Compose 있음, 메모리 16 GB(검사 인스턴스 2 GB보다 큼). 11/24 약 2.5분. 캐시가 없어 처음엔 더 걸릴 수 있음 | [확인] 도구 / 미확인 실제 시간 |
| db-postgres | PR·main push(db 경로) | ci | `postgres:18` 서비스 컨테이너 | 됨: Ubuntu 호스팅 러너는 서비스 컨테이너 지원(1-10) | [확인] |
| load-test `load` | 수동(main) | ci | 바깥 주소로 가짜 접속 30명, 최대 30분 | 시간·사양은 됨(6시간 한도). 단 출발 위치가 시드니 검사 인스턴스 → GitHub 데이터센터로 바뀌어 지연 숫자가 #332 기준과 달라짐 | [추론] |
| 판정 job (guard·verify) | 신뢰 이벤트(태그·schedule·수동) | ci | ref·태그 확인, `contents: read` | 됨: git·gh만 씀. 추천에서 함께 옮김 | [추론] |

판정 job이 검사 러너에 있는 곳: deploy `verify`, model·rollback·backup·collect-import·music·observatory-import·load-test `guard` (8곳). [확인: `.github/workflows/*.yml` runs-on]

**포크 PR이 self-hosted 러너를 다시 지정할 수 있나** [확인 + 추론]
- `pull_request`는 PR 병합 커밋에서 돈다: "`GITHUB_SHA` for this event is the last merge commit of the pull request merge branch." → workflow 파일도 PR 쪽 것이 쓰이므로 포크가 `runs-on: [self-hosted, ci]`(또는 `lightsail`)로 고칠 수 있음 [확인 인용 ⑲ / 추론 workflow 파일]
- 러너 접근 제한(러너 그룹·workflow 제한)은 조직용: "To control access to runners at the organization level, organizations using the GitHub Team plan can use runner groups." 개인 계정·저장소 단위 러너의 workflow 제한 설정은 공식 문서에서 **찾지 못함** [확인 ⑰ / 개인 계정 설정 없음은 미확인(찾지 못함)]
- 이 저장소 주인은 개인 계정(`owner.type: User`, gh API 11/25) [확인]
- 문서: "forks of your public repository can potentially run dangerous code on your self-hosted runner machine by creating a pull request that executes the code in a workflow." [확인 ⑰]

사용량(참고): 11/17~11/24(8일) 실행 수 ci 651, db-postgres 96, deploy 25, model 10(gh run list, 취소 포함). 공개 저장소면 호스팅 러너 분은 무료라 제한 없음(1-1). 비공개로 돌아가 호스팅 러너를 쓰면 하루 수십 번 × job 2개 × 약 3분 → 월 2,000분을 며칠 만에 넘음. [확인 실행 수 / 추론 분]

## 3. 선택지 비교
| | ① 다시 비공개 | ② 검사·판정·부하 시험 모두 호스팅 러너 + 검사 인스턴스 폐기 (추천, ①을 먼저) | ②′ PR 검사만 호스팅 러너 (처음 추천, 철회) | ③ 지금 유지 |
|---|---|---|---|---|
| 낯선 PR 코드가 어디서 도나 | 포크 PR 자체가 사실상 없음(비공개) | GitHub 호스팅 러너(쓰고 버리는 VM). 검사용 self-hosted 러너가 없음 | 보통은 호스팅 러너. 단 포크가 `runs-on`을 고치면 검사 러너 — 사람이 승인을 누르면 | 검사 러너 — 사람이 승인을 누르면 |
| 보안 | 문서 권고와 맞음. AGENTS 원래 규칙으로 복귀 | 문서 권고와 맞음. 포크 PR은 "read-only" 토큰·비밀값 없음 [확인 ⑪] | 사실상 ③과 같음 — 개인 계정 저장소에서 러너를 workflow로 제한하는 설정을 찾지 못함(미확인 ⑰, 제한 불가 전제) | 문서: "self-hosted runners should almost never be used for public repositories" [확인 ⑫]. 승인 실수 한 번이면 검사 러너에 프로세스가 남아 판정 job을 속일 수 있음(결정 018 3번째 검토 high와 같은 종류) [추론] |
| 남는 위험 | 없음(지금 기준) | 공개 중엔 운영 러너(`lightsail`)가 같은 방식으로 지정될 수 있음 — 승인 정책이 유일한 막이 [추론] | 검사·운영 러너 모두 승인 정책 하나에 기댐 | 위와 같음. `pull_request_target`은 승인 설정과 상관없이 돈다 [확인 ⑬] — 지금 워크플로엔 없음 [확인] |
| 기존 검사 러너 오염 | 남음(폐기 전까지) | 인스턴스 폐기로 없앰 | 남음 | 남음 |
| 비용 변화(월) | 0 (self-hosted는 비공개에서도 무료 [확인 1-4]) | 공개 전환 뒤: Lightsail −$12~−$24, GitHub 0 / 비공개 유지: Lightsail −$12~−$24 + GitHub +$13~$74 → 순 −$11~+$62 (4절) | 0 (`dalmeong-runner2`가 과금 중일 때만 지우면 −$12). 비공개면 +GitHub 요금 | 0 |
| 잃는 것 | 공개 이유(발표·제출 등 — 사람이 11/24에 정함, 이유는 이 조사 범위 밖) | #332 부하 기준값과 비교(다시 측정). 검사 결과가 GitHub 장애에 묶임 | 없음 | 없음 |
| 바꿀 파일 | 저장소 설정 한 개(사람). 파일 변경 없음 | ②′ 파일 + 판정 job 8곳·`load-test.yml` runs-on, ARCHITECTURE 6-1 러너 두 종류 설명 | `ci.yml`·`db-postgres.yml` runs-on, `deploy/tests/test_runner_labels.py`(“호스팅 러너 없음” 규칙·`test_ci_workflows_run_on_ci_runner`), AGENTS 보안 절 마지막 줄, ARCHITECTURE 6-1(126줄), `docs/project-plan.md` 70·143줄, `deploy/stack_check.sh` 머리 주석 | 없음. 승인 정책 고정 기록 정도 |
| 큰 변경(direction 4절) | 예(보안·저장소 설정) | 예(보안·워크플로 규칙·인프라 삭제) | 예 | 아니오(현상 유지) |

승인 설정 선택지 [확인 ⑭]: "Require approval for first-time contributors who are new to GitHub" / "… for first-time contributors" / "… for all external contributors"(지금 값: "All users that are not a member or owner of this repository … will require approval"). 기본값은 "all first-time contributors require approval".

## 4. 비용 — Lightsail 감소와 GitHub 추가 요금
`dalmeong-runner2`가 Lightsail에 아직 있고 요금이 나가는지는 **미확인**(러너 등록은 오프라인으로 남아 있음. 멈춘 인스턴스도 요금이 나감 [확인 ⑯]). 사람이 Lightsail 콘솔에서 확인. 그래서 아래 Lightsail 숫자는 **경우별 조건부 계산**이다.

**4-1. Lightsail (AWS 크레딧에서 나감)** — 2 GB 번들 $12/대 [확인 ⑮], 크레딧 $100, 11/19부터, 다른 자원(운영 $24 + 버킷 $1) 그대로 [추론 기간 — aws-credit-account-move 3절 표]
| 지금 과금 중인 검사 인스턴스 | 추천 ②(모두 삭제) 월 감소 | 크레딧 버티는 기간 | ②′(`dalmeong-runner2`만 삭제) |
|---|---|---|---|
| **2대 모두 과금 중**(각 $12) | −$24 | 약 60일 → 약 120일 | −$12, 약 60일 → 약 80일 |
| **1대만 과금 중**(`dalmeong-runner2`는 이미 없음) | −$12 | 약 80일 → 약 120일 | 0(지울 것이 없음) |
| 주의: 고정 IP를 인스턴스에서 떼어 두면 | +$0.005/시간 ≈ $3.6/월 | 고정 IP도 함께 해제해야 0 | [확인 ⑯ 요금] / [추론 월 환산] |

**4-2. GitHub 호스팅 러너 (AWS 크레딧이 아니라 GitHub 결제)** — 공개면 0원 [확인 1-1]. 비공개면 월 포함 $12(약 2,000분) 초과분이 분당 $0.006 [확인 1-2 / 추론 1-3]
| 실행 속도(ci, gh run list) | ci 한 번 분 | 월 분 | 월 추가 요금(비공개) | 표시 |
|---|---|---|---|---|
| 발표 전 개발 속도: 11/17~11/24 651회/8일 ≈ 80회/일 | check 3 + images 3 = 약 6분 | 약 14,400분 | (14,400 − 2,000) × $0.006 ≈ **$74** | [확인 실행 수 / 추론 분·요금] |
| 발표 뒤 속도: 11/24 23회/일 | 같음 | 약 4,140분 | (4,140 − 2,000) × $0.006 ≈ **$13** | 같음 |
- 빠진 것: db-postgres(11/22~23 하루 9~14회)·판정 job·부하 시험(최대 30분) 분 — 더하면 조금 늘어남. 비공개 Linux 러너는 2 CPU(1-6)라 공개(4 CPU)에서 잰 시간보다 길 수 있음 [추론]. 분 단위 올림 여부는 이번에 열어 보지 않음(미확인)
- 결제 수단·예산이 없을 때 포함량을 넘으면 job이 막히는지 요금이 붙는지는 이번에 열어 보지 않음(미확인) — AGENTS "GitHub 호스팅 러너는 쓰지 않음(결제 한도)"과 같은 문제

**4-3. 합계(월, ②로 바꾼 뒤)**
| | 2대 과금 중일 때 | 1대 과금 중일 때 |
|---|---|---|
| **다시 공개** | −$24 (GitHub 0) | −$12 (GitHub 0) |
| **비공개 유지**, 발표 뒤 속도 | −$24 + $13 = **−$11** | −$12 + $13 = **+$1** |
| **비공개 유지**, 개발 속도 | −$24 + $74 = **+$50** | −$12 + $74 = **+$62** |
- 크레딧 기간이 늘어나는 것은 Lightsail 쪽뿐. 비공개 유지 시 GitHub 요금은 크레딧 밖에서 따로 나감 [추론]
- 즉 "−$24·약 120일"은 **공개로 돌아가고 2대가 과금 중일 때**의 숫자

## 출처
- ⑪ 포크 PR 권한 — https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows ("Workflows in forked repositories"): "With the exception of `GITHUB_TOKEN`, secrets are not passed to the runner when a workflow is triggered from a forked repository." / "The `GITHUB_TOKEN` has read-only permissions in pull requests from forked repositories." [확인]
- ⑫ self-hosted 경고 — https://docs.github.com/en/actions/reference/security/secure-use (Hardening for self-hosted runners): "self-hosted runners should almost never be used for public repositories on GitHub, because any user can open pull requests against the repository and compromise the environment." [확인]
- ⑬⑭ 포크 PR 승인 설정 — https://docs.github.com/en/repositories/managing-your-repositorys-settings-and-features/enabling-features-for-your-repository/managing-github-actions-settings-for-a-repository ("Controlling changes from forks to workflows in public repositories"): `pull_request_target` 워크플로는 "will always run, regardless of approval settings." [확인]
- ⑰ 러너 접근 제한 — https://docs.github.com/en/actions/concepts/runners/runner-groups ("organizations using the GitHub Team plan can use runner groups"), https://docs.github.com/en/actions/how-tos/manage-runners/self-hosted-runners/manage-access ("Organization owners using the GitHub Team plan can create additional organization-level runner groups." / "By default, only private repositories can access runners in a runner group" / "forks of your public repository can potentially run dangerous code on your self-hosted runner machine") [확인]. 개인 계정 저장소용 제한 설정은 이 페이지들에 없음 — "Disabling or limiting GitHub Actions for your organization"은 열지 않음
- ⑱ 지속 오염 — https://docs.github.com/en/actions/reference/security/secure-use: self-hosted 러너는 "can be persistently compromised by untrusted code in a workflow", "there is no way to guarantee that a self-hosted runner only runs one job" [확인]
- ⑲ `pull_request` 실행 커밋 — ⑪과 같은 페이지: "Note that `GITHUB_SHA` for this event is the last merge commit of the pull request merge branch." [확인]
- ⑮⑯ Lightsail 가격·FAQ — `docs/research/aws-credit-account-move.md` 3절의 출처(https://aws.amazon.com/lightsail/pricing/ , https://aws.amazon.com/lightsail/faq/) — 이번에 다시 열지 않음
- 저장소 상태 — `gh api repos/:owner/:repo`, `…/actions/permissions/fork-pr-contributor-approval`, `…/actions/runners`, `gh run list`(11/25 읽기만)
- 위 1절 표의 URL

## 결정에 쓰려면
- **확인 못 한 것**: ②로 바꿨을 때 images job의 실제 시간(캐시 없음) — 바꾸는 PR의 CI 실행이 측정. `dalmeong-runner2` 인스턴스 존재·요금(콘솔) — 4절 숫자가 어느 경우인지 정함. 공개로 둔 이유와 유지 기간(사람). 개인 계정 저장소에 러너 제한 설정이 정말 없는지 — 공식 문서에서 찾지 못함(없다는 문장도 못 봄), 추천은 제한 불가 전제. 비공개 호스팅 러너의 실제 월 분·결제 한도 동작(4-2). 기존 검사 러너가 실제로 오염됐는지(확인 방법 없음 → 폐기로 처리).
- **정해야 할 것**: 지금 비공개로 돌릴지 / ② 뒤 다시 공개할지(공개 = GitHub 0원, 비공개 유지 = GitHub 월 약 $13~$74) / 공개 중 운영 러너 위험(승인 정책 하나)을 받아들일지.
- **새 이슈 후보**: (1) ② 구현 — 워크플로 전부(ci·db-postgres·load-test·판정 8곳)·러너 규칙 시험·문서(사람 결정 뒤, CI 워크플로는 순서대로만 하는 작업). (2) 검사 러너 등록 해제·인스턴스 2대·고정 IP 삭제(사람, 인프라). (3) 호스팅 러너 출발 부하 시험 새 기준 측정. (4) #333 점검표 15번·다음 할 일 1번을 이 결론으로 갱신.
- 조사 결과가 비용·보안 결정의 근거이므로 Codex 사실 확인 대상(총괄이 맡김).
