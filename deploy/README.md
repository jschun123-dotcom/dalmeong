# deploy

서버(Lightsail `/srv/dalmeong/`)의 서비스 묶음과 배포·되돌리기 스크립트 (ARCHITECTURE 6절).

| 파일 | 하는 일 |
|---|---|
| `lightsail/` | 서버를 처음 만들 때의 시작 스크립트(`launch.sh`)와 콘솔에서 사람이 한 설정 순서(#27, 과제 필수 ①) |
| `compose.yml`·`Caddyfile` | 서비스 묶음, 앞단 caddy |
| `errors/`(404·50x HTML, `build.py`)·`error_pages_check.sh` | 오류 페이지(#196): HTML을 고치고 `python deploy/errors/build.py`로 Caddyfile 안에 넣음(배포·롤백이 Caddyfile만 옮기므로). CI가 진짜 caddy로 확인 |
| `deploy.sh` | 태그 배포 1번 → 서비스별 확인 → 실패하면 자동 복귀 (`deploy.yml`, #22) |
| `rollback.sh` | 되돌리기: `image`·`model`·`reconcile` (`rollback.yml`, #24) |
| `lib.sh` | 둘이 같이 쓰는 함수: 상태 일치 검사·release 적용·서비스별 확인·digest 확인 |
| `smoke.sh` | 서비스별 확인 (바깥 주소로) |
| `stack_check.sh` | GitHub 러너에서 이미지 묶음 확인 (CI·배포) |
| `server.env.example` | 서버 `.env` 키 목록 |
| `ops/` | 운영 설정(#195): `prometheus.yml`, Grafana 공급 파일·대시보드 JSON, `/ops` 스킨 페이지(`skin/`). release마다 같이 복사되어 롤백하면 그때 것으로. 준비·시연 순서는 `docs/runbook.md` |

**서버 파이썬은 3.9**(Amazon Linux 2023 `python3` = 3.9.25). 위 스크립트 속 파이썬 조각, self-hosted job의 `run:` 속 파이썬, 서버에서 부르는 `smoke_checks.py`·`training/history.py`는 **3.9에서 돌아야 한다** — `datetime.UTC`(3.11) 대신 `datetime.timezone.utc`, `X | Y` 타입은 `from __future__ import annotations`와 함께만, `match`·`zip(strict=)` 쓰지 않기. `deploy/tests`가 Linux에서 서버 스크립트를 파이썬 3.9로 돌리고(`conftest.py`), 조각을 모아 3.9로 컴파일한다(`test_server_python.py`, #159).

## 배포하기: 태그에 '바뀐 것 한 줄'

태그는 **주석 태그**로 만들고 메시지에 이번 배포에서 바뀐 것을 쉬운 말 한 줄로 적는다.

```bash
git switch main && git pull
git tag -a v0.1.2 -m "카메라 기본 거리 2배, 공용 음악이 예보를 따름"
git push origin v0.1.2
```

- Actions 실행 목록에는 `배포 v0.1.2`로 보이고, 실행 요약 맨 위에 `배포 v0.1.2 — <메시지 첫 줄>`이 적힌다.
- 배포(서비스별 확인까지)가 성공하면 GitHub Release `v0.1.2 — <메시지 첫 줄>`이 생기고, 릴리스 노트는 직전 `v*` 태그 이후 병합된 PR 목록이다. 실패해 자동 복귀하면 릴리스는 만들지 않는다.
- 같은 태그를 수동으로 다시 배포하면 릴리스는 그대로 둔다. `-a` 없이 만든 태그는 메시지 대신 커밋 제목이 쓰인다.


## 공용 라디오 곡 준비 (#182)

- 채널·곡·크레딧·길이·LED 색의 기준은 `web/music/catalog.json` 하나다. 채널 번호 `channels[].number`는 목록을 빼거나 순서를 바꿔도 다시 매기지 않는다. `legacy`는 옛 화면용 room 송출에 남긴 곡 ID이며 길이는 같은 tracks에서 읽는다.
- 곡 파일은 web 이미지에 넣지 않는다. 기존 서버 공통 `BUCKET`의 `music/`으로 올리고, 배포가 서버 `music/`으로 받아 web 컨테이너의 `/srv/music`에 읽기 전용으로 연결한다.
- **준비 순서(사람·총괄)**: 이 변경 main 병합 → Actions `music`을 main 대상으로 수동 실행 → 전곡 업로드 성공·실행 요약 확인 → 태그 배포. 에이전트는 업로드를 직접 실행하거나 키를 다루지 않는다.
- workflow는 호스팅 guard에서 main ref를 확인한 뒤 self-hosted에서 실행하며 `lightsail-state`로 배포·롤백·승격과 직렬화한다. 새 의존성·ffmpeg 설치 없이 조사된 원본 또는 Commons Ogg 파생본을 받는다.
- 저장소에 이미 있는 보로딘 녹턴은 처음 업로드할 때 로컬 파일을 사용한다. 그 외 곡은 catalog의 download_url을 사용한다. 최초 sha256이 null인 곡은 음원 머리를 검사하고 받은 해시를 버킷 메타데이터·Actions 요약에 남긴다. **최초 받기의 파일 신원·재생 품질 검증은 해시 고정과 별개**이므로 사람 청취 확인 후 요약의 해시를 catalog에 기록한다. 기록된 해시와 다르면 업로드 실패다.
- 재실행 시 같은 해시가 있는 곡은 건너뛴다. 목록 해석 실패·다운로드 실패·음원 형식 아님·해시 불일치·업로드 실패는 job 실패로 남긴다. 배포의 sync 실패도 배포 실패로 전달한다.
- 해시 미기록 곡의 외부 서비스 확인은 200 + Ogg/MP3 머리 검사까지다. 실제 재생·버킷 권한·한국에서의 접근·곡 느낌·전환 음량·저사양 fps는 사람 확인이 필요하다. 예전 음원 볼륨이 없는 release로 되돌릴 때는 새 버킷 동기화를 요구하지 않는다.
