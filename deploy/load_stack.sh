#!/usr/bin/env bash
# 병목 측정(#332): 운영과 같은 compose 묶음을 검사 러너에서 띄우고 가짜 사용자 측정(scripts/load/baseline.py)을 돌린 뒤 지운다.
# load-baseline.yml(검사 러너 ci)에서만 쓴다. 운영 서버에서는 실행하지 않는다 — 묶음 이름을 dalmeong-load로 따로 두어
# 끝날 때 down -v가 운영 묶음(dalmeong)의 컨테이너·DB 볼륨에 닿지 않고, /srv/dalmeong(운영 폴더)이 있으면 바로 멈춘다.
# .env 만들기는 stack_check.sh와 같다(모델 없는 첫 배포 상태, 버린 무작위 비밀번호). 측정용으로 DB에 pg_stat_statements만 켠다.
# 사용: deploy/load_stack.sh <web 이미지> <room 이미지> <api 이미지> <collector 이미지> [baseline.py 인자…]
set -euo pipefail
cd "$(dirname "$0")"
P=dalmeong-load
[ ! -e /srv/dalmeong ] || { echo "/srv/dalmeong이 있음 — 운영 서버에서는 측정 스택을 띄우지 않음" >&2; exit 1; }
WEB="${1:?web 이미지}" ROOM="${2:?room 이미지}" API="${3:?api 이미지}" COL="${4:?collector 이미지}"
shift 4
ENVF="$PWD/.env.load"
DC=(docker compose -p "$P" --project-directory "$PWD" --env-file "$ENVF" -f "$PWD/compose.yml" -f "$PWD/../scripts/load/compose.measure.yml")
# 정리 trap을 임시 파일을 만들기 전에 먼저 건다(검토 #351: 중간에 멈춰도 앞에서 만든 것이 남지 않게).
# 지울 것은 CLEAN에 만든 차례대로 더한다 — 측정이 만든 것만(원래 있던 곡 등은 넣지 않음). 모두 절대 경로(아래 cd ..에도 지울 수 있게, 검토 #343)
CLEAN=("$ENVF")
trap 'status=$?; [ $status = 0 ] || "${DC[@]}" logs --no-color --tail 60 || true; "${DC[@]}" down -v >/dev/null 2>&1 || true; rm -rf "${CLEAN[@]}"' EXIT
{
  echo "SITE_ADDRESS=:80"
  echo "POSTGRES_PASSWORD=load$(openssl rand -hex 8)"
  echo "IMAGE_WEB=$WEB"; echo "IMAGE_ROOM=$ROOM"; echo "IMAGE_API=$API"; echo "IMAGE_COLLECTOR=$COL"
  echo "APP_VERSION=load"
  echo "MODEL_VERSION="
  echo "GRAFANA_ADMIN_PASSWORD=load$(openssl rand -hex 12)"   # 운영처럼 Grafana도 띄움(메모리 몫을 보려고)
  echo "GRAFANA_DB_PASSWORD=load$(openssl rand -hex 12)"
  echo "GRAFANA_ROOT_URL=http://127.0.0.1/grafana/"
} > "$ENVF"
mkdir -p models state music
# 끝난 뒤 지워졌는지는 load-baseline.yml이 확인
PHOTOS="$(mktemp -d "${TMPDIR:-/tmp}/dalmeong-load-photos.XXXXXX")"  # 측정용 사진 목록·사진
CLEAN+=("$PHOTOS")
# 곡(#350): 라디오 구간만 받는다(입장에는 넣지 않음 — 화면은 라디오를 켜야 곡을 받음, radio.js preload none, 검토 #343).
# 저장소에 있는 실제 곡 하나(catalog.json의 곡, 약 5.3 MB)를 music/(compose가 web의 /srv/music으로 연결)에 복사, 끝나면 지움.
# 이미 있으면 측정이 만든 게 아니므로 지우지 않고 멈춤(위 trap이 임시 파일만 정리)
TRACK="$PWD/music/borodin_notturno_musopen.ogg"
[ ! -e "$TRACK" ] || { echo "$TRACK이 이미 있음 — 측정이 지우면 안 되는 곡일 수 있어 그대로 두고 멈춤" >&2; exit 1; }
CLEAN+=("$TRACK")
cp ../web/public/music/borodin_notturno_musopen.ogg "$TRACK"
"${DC[@]}" up -d --wait --wait-timeout 180 postgres api room web caddy
"${DC[@]}" up -d collector node-exporter prometheus grafana
# 사진: 측정 스택에는 수집기가 받은 사진이 없다 → 계약 모양 목록 + 저장소 실제 사진 복사본을 images 볼륨에(collector가 쓰는 곳, caddy가 /images/로 줌)
(cd .. && uv run python -m scripts.load.fake_photos "$PHOTOS")
"${DC[@]}" cp "$PHOTOS/." collector:/images/
for _ in $(seq 1 30); do curl -fsS -o /dev/null http://127.0.0.1/api/health && break; sleep 2; done
"${DC[@]}" exec -T postgres psql -U dalmeong -d dalmeong -qc 'CREATE EXTENSION IF NOT EXISTS pg_stat_statements'
"${DC[@]}" ps --format '{{.Service}} {{.State}}'
cd ..
PSQL="${DC[*]} exec -T postgres psql -U dalmeong -d dalmeong" uv run python -m scripts.load.baseline --project "$P" "$@"
