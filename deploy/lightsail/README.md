# Lightsail 서버 다시 만들기 (#27, 과제 필수 ①)

서버가 사라져도 같은 서버를 다시 만들 수 있게 **처음 만들 때 한 일**을 모아 둔다.
스크립트로 되는 것은 `launch.sh`, 사람이 콘솔에서 한 것은 아래 표(비밀값·IP 주소는 적지 않는다).
지금 서버(`dalmeong`)는 2026-11-19에 이 순서로 만들었다(#6·#7 이슈에 결과).

## 1. 인스턴스 만들기 (사람, Lightsail 콘솔)
| 항목 | 값 | 이유 |
|---|---|---|
| 리전 | 시드니 | 수업 리전 |
| 이미지 | Amazon Linux 2023 (OS만) | `launch.sh`가 이 OS 기준(dnf) |
| 네트워크 | 듀얼 스택 | GitHub 러너·GHCR(이미지 받기)에 IPv4가 필요 |
| 사양 | 범용 4GB·2vCPU·80GB | api·room·collector·DB·caddy 묶음 + 스왑 2GB |
| SSH 키 | `jsc-mp5` | 키 파일은 저장소·euclid 서버에 두지 않음 |
| 자동 스냅샷 | 끔 | 비용 |
| 시작 스크립트 | **`launch.sh` 내용 전체를 '시작 스크립트' 칸에 붙여 넣기** | 생성 때 root로 한 번 실행됨(cloud-init) |
| 이름 | `dalmeong` | 러너·문서가 이 이름으로 부름 |

## 2. `launch.sh`가 하는 일
1. Docker 설치·켜기, `ec2-user`를 docker 그룹에. 러너에 필요한 git·libicu·shasum
2. Docker Compose 플러그인 **v2.29.7**을 받아 **SHA-256 확인 뒤** 설치(버전 고정, x86_64)
3. 서비스 폴더 `/srv/dalmeong/{releases,models}` 만들고 그 셋만 `ec2-user` 소유로(나중에 생길 DB 데이터는 건드리지 않게 재귀 없음)
4. 스왑 2GB(이미 켜져 있으면 건너뜀, `/etc/fstab`에 한 번만)

다시 실행해도 깨지지 않는다(설치는 dnf가 건너뜀, 폴더는 `-p`, 스왑·fstab은 검사 후). 이 파일은 #6에서 실제로 쓴 Codex 검토 반영본(#27 댓글)과 **글자 하나까지 같다**. 바꾸면 서버와 달라지므로, 바꿀 때는 서버에도 같은 일을 하고 이슈에 적는다.

- **스왑 파일을 만들다 중간에 끊기면**(`/swapfile`은 있는데 켜지지 않음) 다시 실행해도 그 파일을 그대로 켜려다 실패한다 → `sudo swapoff /swapfile; sudo rm /swapfile` 뒤 다시 실행(Q103, 스크립트는 서버와 같게 그대로 둠).

## 3. 만든 뒤 확인 (사람, 브라우저 SSH)
```bash
sudo tail -n 20 /var/log/cloud-init-output.log   # 오류 없이 끝났는지, "/tmp/docker-compose: OK"
docker compose version                            # v2.29.7
free -h                                           # Swap 2.0Gi
ls -ld /srv/dalmeong /srv/dalmeong/releases /srv/dalmeong/models   # 소유자 ec2-user
id ec2-user                                       # docker 그룹
```
지금 서버의 결과: #6 댓글 "결과 (2026-11-19)" — cloud-init 04:46 UTC 오류 없음, Docker 25.0.14, Compose v2.29.7, 스왑 2.0Gi, 폴더 소유자 ec2-user.

## 4. 콘솔에서 하는 설정 (사람, 순서대로)
| 순서 | 설정 | 값 | 기록 |
|---|---|---|---|
| 1 | 고정 IP | `dalmeong-ip`를 만들어 인스턴스에 연결 (주소는 저장소에 적지 않음) | #6 |
| 2 | 버킷 | `dalmeong-models` · 시드니 · 5GB · 비공개, **리소스 액세스**로 `dalmeong` 연결 → 서버에 키 파일 없이 `aws s3` 가능(연결 반영까지 1~2분) | #6 |
| 3 | 러너 | GitHub 저장소 Settings → Actions → Runners → New self-hosted runner(Linux x64)의 명령을 서버에서 `ec2-user`로 실행, 레이블 **`lightsail`**, 서비스로 등록(`sudo ./svc.sh install ec2-user && sudo ./svc.sh start`). 등록 토큰은 붙여 넣고 끝(저장 안 함) | #7 |
| 4 | GitHub Variables | `MODEL_BUCKET` = 버킷 이름 | #7 |
| 5 | 방화벽(IPv4·IPv6 둘 다) | **80·443** 열기(443은 caddy HTTPS, UDP 443은 HTTP/3), **22는 '브라우저 SSH만'**으로 제한 | 22: 러너 등록 뒤(11/19). 443: 11/20 오전 IPv4·IPv6 전체 허용, 80은 처음부터 허용(#22 댓글). IPv6 쪽 80은 배포 확인 때 한 번 더 |
| 6 | 도메인 | `jsc.eta.pyhub.kr` A 레코드를 고정 IP로(강사님께 요청) | 11/19 확인(#22 댓글) |
| 7 | 서버 `.env` | 브라우저 SSH에서 `/srv/dalmeong/.env`를 `deploy/server.env.example`(배포 #22)을 보고 만들기, `chmod 600`. 비밀번호 등 값은 서버에만 | #22 |

- 서버 변경은 이 뒤로 **워크플로(self-hosted 러너)로만** 한다(AGENTS 보안). 직접 들어가서 고치지 않는다.
- 러너 job은 main에 포함된 `v*` 태그·main 정기 실행·main 대상 수동 실행으로만 시작한다.

## 5. 배포가 쓰는 서버 폴더 (배포 #22 이후)
```
/srv/dalmeong/
  .env                 사람이 만듦(비밀값). 배포가 이미지 digest·APP_VERSION을 바꿔 씀
  compose.yml          배포가 그 release의 사본을 둠
  Caddyfile            〃
  releases/<태그>/     배포 기록(release.json + compose·Caddyfile 사본), current → 지금 release
  models/              승격된 모델(api가 읽기 전용으로)
```
DB·위성 사진 캐시·수집기 상태는 Docker 볼륨(`pgdata`·`images`·`collector-state`)이라 폴더에 없다.

## 6. 러너에 필요한 도구 (#278, 사람이 설치)

러너는 둘: 운영 러너 `lightsail`(이 서버), 검사 러너 `ci`(검사 전용 인스턴스 `dalmeong-runner`, 둘 다 Amazon Linux 2023). 규칙은 ARCHITECTURE 6-1.

| 명령 | 쓰는 job | 운영 `lightsail` | 검사 `ci` |
|---|---|---|---|
| `gh` | deploy build(같은 커밋 ci 성공 확인)·release, model alert | **필요 — 없음(v0.8.7 build 실패)** | 지금은 안 씀 — 같이 설치 권장 |
| `uv`·Python 3.14 | 학습·테스트 | `astral-sh/setup-uv`가 받음 | 〃 |
| 프로젝트 빌드용 Node 26 | deploy verify·ci check(web 빌드·테스트) | 안 씀 | `actions/setup-node`가 받음, **libatomic 필요**(있음) |
| 액션 실행용 Node(러너 내장) | `actions/checkout`·`astral-sh/setup-uv`·`upload/download-artifact` 같은 JS 액션 | **씀** — 지금까지 실행 성공, libatomic 없이 동작 [추론] | 씀 |
| `libatomic` | Node 실행(위 두 Node) | 없음 — 지금은 불필요 [추론], 러너 업데이트로 내장 Node가 바뀔 때 대비해 설치 권장 | 있음 |
| `docker build`·`docker compose` | 이미지 빌드·배포 / ci images | 있음 | 있음 |
| `shellcheck` | ci check | 안 씀 | 있음 |
| `git`·`tar`·`gzip`·`xz`·`python3` | checkout·setup 압축 풀기·판정 스크립트 | 확인 필요 | 있음 |

- 두 Node는 다름: 프로젝트 빌드용은 `setup-node`가 job마다 받는 것, 액션 실행용은 러너 프로그램에 들어 있는 것(`setup-node` 없이도 JS 액션이 씀)
- `jq`는 따로 쓰지 않음(`gh --jq` 내장). `aws`는 운영 서버 스크립트만(서버에 있음), 검사 러너에는 두지 않음(키 없음)
- 상태는 11/23 총괄 알림 기준(검사 러너 읽기 전용 SSH 확인, v0.8.7 실패 로그)

```bash
# 두 러너 공통: GitHub CLI (cli.github.com 공식 rpm 저장소)
sudo dnf install -y 'dnf-command(config-manager)'
sudo dnf config-manager --add-repo https://cli.github.com/packages/rpm/gh-cli.repo
sudo dnf install -y gh
gh --version

# 운영 러너(이 서버)만: Node 실행용 라이브러리(러너 내장 Node는 지금 없이 동작, 예비) + 압축 도구 확인
sudo dnf install -y libatomic git tar gzip xz
```
- 러너 서비스는 다시 시작하지 않아도 됨(job마다 PATH에서 찾음) [추론]. 설치 뒤 deploy.yml을 main 대상 수동 실행(같은 태그 다시 배포)으로 확인
- gh 인증은 하지 않음 — 워크플로가 `GH_TOKEN`(job 토큰)을 넘김

## 하지 않는 것
- 새 인스턴스를 실제로 만들어 보는 재현 시험(비용)
- 러너 등록·Variables 자동화(토큰이 필요해 사람이 직접)
