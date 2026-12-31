# 배포·롤백 공통 함수 (이슈 #22·#24, ARCHITECTURE 5-4·6-3). deploy.sh·rollback.sh가 source 한다.
# 부르기 전: 현재 폴더 = 서버 폴더(/srv/dalmeong), SRC = 이 파일이 있는 폴더(smoke.sh 위치).
# (&& 왼쪽에서 불리면 set -e가 꺼지므로 함수 안 단계마다 실패를 직접 돌려준다)

fail() { FAIL_MSG="$*"; echo "실패: $*" >&2; exit 1; }  # FAIL_MSG: 관측소 기록의 실패 이유(#85)
envget() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- || true; }
envset() { if grep -qE "^$1=" .env; then sed -i "s|^$1=.*|$1=$2|" .env; else echo "$1=$2" >> .env; fi; }
relget() { python3 -c 'import json,sys; print(json.load(open(sys.argv[1]))[sys.argv[2]])' "$1" "$2"; }
# 태그·모델 버전 이름: 경로 조각이 되므로 글자·숫자·. _ - 만(../ 같은 것을 막는다)
name_ok() { [[ "$1" =~ ^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$ ]]; }
# releases/current는 같은 폴더 안 태그 이름을 가리키는 상대 링크(releases/current → <태그>, Codex P2).
# 예전 모양(releases/<태그>)도 basename으로 읽는다. 결과: releases/<태그> 또는 빈 문자열
current_release() { local t; t="$(readlink releases/current 2>/dev/null)" || return 0; [ -n "$t" ] && echo "releases/$(basename "$t")"; }
set_current_release() { ln -sfn "$(basename "$1")" releases/current; }

# api 컨테이너 안에서 /health의 model_version. 컨테이너가 아예 없으면(첫 배포 전) "(api 없음)".
# 컨테이너는 있는데 /health를 못 읽으면 실패(Codex #121 2차 P2: 확인 실패를 '없음'으로 넘기지 않음)
running_model() {
  # ps -a: 멈춘 api도 '있음'(멈춘 것은 /health 실패로 멈춤). ps 자체 실패도 '없음'과 구분(Codex 3차)
  local ids
  # 첫 배포: 서버 폴더에 아직 compose.yml이 없으면 띄운 것이 없다 → '(api 없음)'(ARCH 5-5 초기 상태).
  # 이 경우 docker compose ps는 "no configuration file provided"로 실패하므로 먼저 거른다(v0.1.0 첫 배포에서 발견)
  [ -f compose.yml ] || { echo "compose.yml 없음 — 첫 배포" >&2; echo "(api 없음)"; return 0; }
  ids="$(docker compose ps -a -q api)" || { echo "docker compose ps 실패 — 실행 중 모델을 확인할 수 없음" >&2; return 1; }
  if [ -z "$ids" ]; then echo "(api 없음)"; return 0; fi
  docker compose exec -T api python -c 'import json,urllib.request; print(json.load(urllib.request.urlopen("http://127.0.0.1:8000/health", timeout=5))["model_version"])' \
    || { echo "api 컨테이너는 있는데 /health를 읽지 못함" >&2; return 1; }
}

# 버킷 current.json의 version. 버킷에는 접근되는데 객체만 '없음'(404·NoSuchKey)일 때만 none(초기 상태, ARCH 5-5).
# 버킷 설정 없음·aws 없음·버킷 없음(NoSuchBucket·head-bucket 실패)·권한·통신 오류·JSON 오류·이상한 버전(name_ok 아님)은
# 실패(Codex #96·#121 1·2차 P1). HEAD 요청의 404는 버킷이 없을 때도 나므로 그때는 head-bucket으로 한 번 더 확인.
# 부르는 쪽은 `pointer="$(bucket_pointer)" || fail …`로 아무것도 바꾸기 전에 멈춘다
bucket_pointer() {
  local b out err rc
  b="$(envget BUCKET)"
  [ -n "$b" ] || { echo ".env BUCKET 없음 — current.json을 확인할 수 없음" >&2; return 1; }
  command -v aws >/dev/null || { echo "aws 명령 없음 — current.json을 확인할 수 없음" >&2; return 1; }
  err="$(mktemp)"; rc=0
  out="$(aws s3 cp "s3://$b/current.json" - 2>"$err")" || rc=$?
  if [ "$rc" != 0 ]; then
    if grep -q 'NoSuchBucket' "$err"; then
      echo "버킷 $b 없음(NoSuchBucket) — .env BUCKET 확인" >&2; rm -f "$err"; return 1
    fi
    if grep -qE '\(404\)|NoSuchKey|Not Found|does not exist' "$err"; then
      # head-bucket은 성공하면 JSON(BucketRegion 등)을 표준 출력에 찍는다 → 버림(pointer에 섞이지 않게, Codex 3차)
      if aws s3api head-bucket --bucket "$b" >/dev/null 2>"$err"; then rm -f "$err"; echo none; return 0; fi
      echo "버킷 $b에 접근할 수 없음(없거나 권한): $(tr '\n' ' ' < "$err")" >&2; rm -f "$err"; return 1
    fi
    echo "current.json 읽기 실패(객체 없음 아님): $(tr '\n' ' ' < "$err")" >&2; rm -f "$err"; return 1
  fi
  rm -f "$err"
  python3 -c '
import json, re, sys
try:
    v = json.loads(sys.stdin.read())["version"]
except Exception as e:
    sys.exit(f"current.json 내용이 이상함: {e!r}")
if not isinstance(v, str) or not re.fullmatch(r"[0-9A-Za-z][0-9A-Za-z._-]{0,63}", v) or v == "none":
    sys.exit(f"current.json version이 이상함: {v!r}")
print(v)' <<<"$out"
}

# 상태 일치 검사(ARCH 5-4 ⑤): .env MODEL_VERSION / 실행 중 /health / current.json. 다르면 멈춘다.
# 결과를 전역 want(.env 값, 비었으면 none)·running·pointer에 남긴다.
state_check() {
  want="$(envget MODEL_VERSION)"; want="${want:-none}"
  running="$(running_model)" || fail "실행 중 모델을 확인할 수 없어 바꾸지 않음"
  pointer="$(bucket_pointer)" || fail "상태 일치 검사를 할 수 없어 바꾸지 않음"
  echo ".env=$want 실행 중=$running current.json=$pointer"
  if [ "$pointer" = none ]; then
    echo "current.json 없음 → 초기 상태로 통과(ARCH 5-5)"
  else
    [ "$want" = "$pointer" ] || fail ".env MODEL_VERSION($want)과 current.json($pointer)이 다름 — rollback.yml reconcile로 맞춘 뒤 다시"
  fi
  [ "$running" = "(api 없음)" ] || [ "$running" = "$want" ] || fail "실행 중 모델($running)과 .env($want)이 다름 — rollback.yml reconcile로 맞춘 뒤 다시"
}

APP_SERVICES="postgres migrate api room web collector caddy"

# 배포 중 표시(#240, Codex b056ae2 지적 1): 묶음을 바꾸는 동안 state/deploying 파일을 둔다 → caddy가 읽어(compose의 ./state 연결)
# 기다리기 페이지가 '새 버전을 준비하고 있어요'. 폴더는 지우지 않고 안의 파일만(ops와 같은 까닭 — caddy가 폴더째 연결).
# 표시를 못 써도 배포는 그대로(문구만 평소대로)
mark_deploying() { mkdir -p state && touch state/deploying || echo "경고: 배포 중 표시(state/deploying)를 못 씀" >&2; }
unmark_deploying() { rm -f state/deploying; }

# $1 = release 폴더: 그 release의 이미지 digest·compose·Caddyfile로 묶음을 맞춘다(볼륨·MODEL_VERSION은 그대로).
# 맞추는 동안만 배포 중 표시(성공·실패 모두 끝나면 지움)
apply_release() {
  local rc=0
  mark_deploying
  _apply_release "$1" || rc=$?
  unmark_deploying
  return "$rc"
}
_apply_release() {
  local s img
  for s in web room api collector; do
    img="$(relget "$1/release.json" "$s")" || return 1
    envset "IMAGE_${s^^}" "$img" || return 1
  done
  envset APP_VERSION "$(relget "$1/release.json" tag)" || return 1
  cp "$1/compose.yml" "$1/Caddyfile" . || return 1
  # 운영 설정(#195)도 그 release 것으로. 없는 예전 release면 지움(compose에도 운영 지표가 없으므로).
  # ops 폴더 자체는 지우지 않고 안만 바꾼다: caddy가 이 폴더를 통째로 연결(/ops 스킨 페이지)해 두는데, 폴더를 새로
  # 만들면 실행 중 컨테이너는 지워진 옛 폴더를 계속 본다(Docker 연결은 처음 폴더를 붙잡음)
  if [ -d "$1/ops" ]; then mkdir -p ops && find ops -mindepth 1 -delete && cp -r "$1/ops/." ops/ || return 1; else rm -rf ops; fi
  # 앱 이미지만 받기 실패가 배포·롤백 실패(과제 필수 경로). 운영 이미지(#195)는 start_ops가 따로 받고 실패해도 경고만
  # (예전엔 전체 pull 하나라 Grafana 이미지를 못 받아도 앱 배포가 실패했다, Codex 0c42e1d). 7개는 모든 release compose에 있음
  if grep -q "./music:/srv/music:ro" compose.yml; then sync_music "$1" || return 1; fi
  docker compose pull -q $APP_SERVICES || return 1
  docker compose up -d --remove-orphans --wait --wait-timeout 180 postgres api room web caddy || return 1
  docker compose up -d collector || return 1
  start_ops
}

# 곡 파일(#182): release마다 확인된 곡 사본 releases/<태그>/music/을 두고, 서버 music/(compose가 web의 /srv/music으로 연결)은
# 그 사본과 같게 맞춘다. 올리기는 music.yml(사람이 시작).
# - 사본이 이미 있으면(같은 release 다시 배포·롤백·자동 복귀) 버킷을 보지 않고 그 사본을 곡 목록으로 다시 확인해 씀
#   → 버킷 장애로 새 배포가 실패해도 자동 복귀는 되고, 버킷 곡이 같은 경로로 바뀐 뒤에도 그 release의 곡으로 돌아감(Codex 828da76 높음)
# - 사본이 없으면(새 release) 버킷 music/을 임시 폴더로 받아 그 release의 곡 목록(music_catalog.json, deploy.sh가 넣음)으로
#   곡마다 확인한 뒤에만 사본으로 이름 붙임 — 빠지거나 다르면 배포 실패(→ 자동 복귀)
# 받을 양·디스크를 줄이려고 지금 서버 곡을 하드 링크로 먼저 깔고 받는다. aws는 바뀐 파일을 임시 파일로 받아 이름을 바꾸므로
# 다른 release 사본의 같은 파일은 그대로이고, 사본 파일은 쓰기 금지라 제자리 덮어쓰기는 실패로 끝난다(사본을 망가뜨리지 않음)
music_ok() { python3 "$SRC/smoke_checks.py" music-files "$1/music_catalog.json" "$2" >/dev/null; }
sync_music() {
  local rel="$1" b tmp
  [ -f "$rel/music_catalog.json" ] || { echo "$rel에 곡 목록(music_catalog.json) 없음 — 곡을 확인할 수 없음" >&2; return 1; }
  if [ -d "$rel/music" ] && music_ok "$rel" "$rel/music"; then
    echo "곡: $rel/music 사본(확인됨) — 버킷은 보지 않음"
  else
    [ ! -d "$rel/music" ] || echo "경고: $rel/music 사본이 곡 목록과 다름 — 버킷에서 다시 받음" >&2
    b="$(envget BUCKET)"
    [ -n "$b" ] && command -v aws >/dev/null || { echo "버킷 접근 없음(.env BUCKET·aws 명령) — 곡을 받을 수 없음" >&2; return 1; }
    tmp="$rel/.music.tmp"; rm -rf "$tmp"; mkdir -p "$tmp" || return 1
    if [ -d music ]; then cp -al music/. "$tmp/" || return 1; fi
    aws s3 sync "s3://$b/music/" "$tmp/" --only-show-errors || { rm -rf "$tmp"; echo "버킷 music/ 받기 실패" >&2; return 1; }
    music_ok "$rel" "$tmp" || { rm -rf "$tmp"; echo "버킷 곡이 $rel 곡 목록과 다름 — 쓰지 않음" >&2; return 1; }
    find "$tmp" -type f -exec chmod a-w {} + || return 1
    rm -rf "$rel/music" && mv "$tmp" "$rel/music" || return 1
  fi
  # 서버 music/을 사본과 같게. 폴더는 지우지 않고 안만 바꿈(ops와 같은 이유: 실행 중 web이 옛 폴더를 붙잡지 않게)
  mkdir -p music && find music -mindepth 1 -delete && cp -al "$rel/music/." music/ || return 1
  music_ok "$rel" music || { echo "서버 music/이 $rel 곡 목록과 다름" >&2; return 1; }
}

# 운영 설정 폴더(#195, deploy/ops)가 같은지. 둘 다 없으면(예전 release) 같음
same_ops() { if [ -d "$1" ] || [ -d "$2" ]; then diff -rq "$1" "$2" >/dev/null 2>&1; else return 0; fi; }

# 운영 지표(#195)는 앱과 따로: 시작이 실패해도 배포·롤백을 실패로 만들지 않는다(경고만). 이 release compose에 없으면 건너뜀
start_ops() {
  local svcs
  svcs="$(docker compose config --services 2>/dev/null)" || svcs=""
  grep -qx prometheus <<<"$svcs" || { echo "이 release에는 운영 지표가 없음 — 건너뜀"; return 0; }
  # 설정 파일(prometheus.yml·Grafana 공급 파일)은 시작할 때만 읽고, 파일 연결도 처음 것을 붙잡으므로 늘 새로 만든다.
  # 데이터는 볼륨에 있어 지워지지 않는다. Grafana는 비밀번호가 없으면 컨테이너 안에서 기다리기만 한다(compose)
  local ops=(node-exporter prometheus)
  grep -qx grafana <<<"$svcs" && ops+=(grafana)
  # 받기 실패(레지스트리 장애 등)는 경고만: 받아 둔 이미지가 있으면 그것으로 뜨고, 없으면 아래 시작이 실패해 경고
  docker compose pull -q "${ops[@]}" || echo "경고: 운영 지표 이미지(${ops[*]}) 받기 실패 — 앱은 그대로" >&2
  docker compose up -d --force-recreate "${ops[@]}" || echo "경고: 운영 지표(${ops[*]}) 시작 실패 — 앱은 그대로" >&2
  grep -qx grafana <<<"$svcs" && { grafana_reader || echo "경고: Grafana DB 읽기 전용 사용자 준비 실패 — 모델 칸만 비어 보임" >&2; }
  return 0
}

# Grafana가 DB를 읽는 사용자(#195): SELECT만, 필요한 표만, 접속 자체를 읽기 전용으로. 여러 번 돌려도 같음.
# 역할·권한은 마이그레이션 규칙(추가만 하는 CREATE TABLE·INDEX·VIEW) 밖이라 여기서 만든다.
# 비밀번호는 .env의 GRAFANA_DB_PASSWORD(영문·숫자만 — SQL 문자열에 그대로 들어가므로 검사). 없으면 건너뜀.
# SQL은 표준 입력으로만 넘긴다(명령 줄·로그에 비밀번호가 남지 않게, db_record와 같은 컨테이너 안 접속)
GRAFANA_READ_TABLES="observations, labels, best_labels, predictions, scores, collector_runs, model_runs, model_events"
grafana_reader() {
  local pw; pw="$(envget GRAFANA_DB_PASSWORD)"
  [ -n "$pw" ] || { echo "GRAFANA_DB_PASSWORD 없음 — Grafana DB 사용자 건너뜀"; return 0; }
  [[ "$pw" =~ ^[A-Za-z0-9]{12,128}$ ]] || { echo "GRAFANA_DB_PASSWORD는 영문·숫자 12자 이상만" >&2; return 1; }
  docker compose exec -T postgres psql -U dalmeong -d dalmeong -v ON_ERROR_STOP=1 -q >/dev/null <<SQL
DO \$\$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'grafana_reader') THEN CREATE ROLE grafana_reader LOGIN; END IF;
END \$\$;
ALTER ROLE grafana_reader WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE PASSWORD '$pw';
ALTER ROLE grafana_reader SET default_transaction_read_only = on;
ALTER ROLE grafana_reader SET statement_timeout = '10s';
REVOKE CREATE ON SCHEMA public FROM grafana_reader;
GRANT USAGE ON SCHEMA public TO grafana_reader;
GRANT SELECT ON $GRAFANA_READ_TABLES TO grafana_reader;
SQL
}

# 서비스별 확인 1번(smoke.sh). 기대 모델은 전역 want. 수집 성공 기록이 생길 때까지만 기다린다(최대 3분)
check_services() {
  local site h; site="$(envget SITE_ADDRESS)"
  for _ in $(seq 1 36); do
    h="$(curl -fsS --max-time 5 "https://$site/api/health" 2>/dev/null || true)"
    grep -q '"state":"fresh"' <<<"$h" && break
    sleep "${CHECK_SLEEP:-5}"
  done
  # smoke.sh(#94): 바깥 확인 + 내부 /predict·room 연결·collector 쓰기. 서버 compose는 SRV에 있다
  COMPOSE_DIR="$SRV" EXPECT_MODEL="$want" REQUIRE_COLLECTOR_FRESH=1 "$SRC/smoke.sh" "https://$site"
}

# $1 = release 폴더: 실행 중 컨테이너 4개의 이미지 digest와 쓰고 있는 compose·Caddyfile이 그 release와 같은지(ARCH 6-3)
verify_release() {
  local s want_img cid img digests
  for s in web room api collector; do
    want_img="$(relget "$1/release.json" "$s")" || return 1
    cid="$(docker compose ps -q "$s")" || return 1
    [ -n "$cid" ] || { echo "$s 컨테이너 없음" >&2; return 1; }
    img="$(docker inspect --format '{{.Image}}' "$cid")" || return 1
    # 변수에 받은 뒤 검사(grep -q가 파이프를 먼저 닫으면 pipefail로 실패할 수 있음, smoke.sh와 같은 이유)
    digests="$(docker image inspect --format '{{join .RepoDigests "\n"}}' "$img")" || return 1
    grep -qxF "$want_img" <<<"$digests" || { echo "$s 실행 중 이미지가 $want_img 가 아님" >&2; return 1; }
    echo "$s = $want_img"
  done
  cmp -s compose.yml "$1/compose.yml" || { echo "쓰고 있는 compose.yml이 $1 사본과 다름" >&2; return 1; }
  cmp -s Caddyfile "$1/Caddyfile" || { echo "쓰고 있는 Caddyfile이 $1 사본과 다름" >&2; return 1; }
  same_ops ops "$1/ops" || { echo "쓰고 있는 ops/가 $1 사본과 다름" >&2; return 1; }
  echo "compose.yml·Caddyfile = $1 사본"
}

log_history() { mkdir -p releases && echo "$(date -u +%FT%TZ) $*" >> releases/history.log; }

# ---------- 관측소 기록 (#85, contracts-1A 15절, Q115): DB model_runs·model_events. api는 읽기만 ----------
# 표준 입력의 SQL(deploy/model_history.py가 만듦)을 postgres 컨테이너에 넣는다(컨테이너 안 소켓 접속 — 비밀번호를 다루지 않음).
# 기록은 보이기 위한 것이라 실패해도 하던 일(승격·롤백·재학습 기록)은 멈추지 않는다: 경고만 남기고 0
db_record() {
  docker compose exec -T postgres psql -U dalmeong -d dalmeong -v ON_ERROR_STOP=1 -q >/dev/null \
    && return 0
  echo "::warning::관측소 기록을 DB에 넣지 못함(하던 일은 그대로): $1" >&2
  return 0
}
# $1 kind(promote|rollback|reconcile|auto_revert) $2 이전 $3 대상 $4 yes|no $5 이유 — 실패한 시도도 남긴다(Q70·Q118)
record_event() {
  { python3 "$SRC/model_history.py" event --kind "$1" --from "$2" --to "$3" --ok "$4" --reason "$5" \
      | db_record "$1 $2 -> $3"; } || echo "::warning::관측소 기록을 만들지 못함: $1 $2 -> $3" >&2
  return 0
}

# ---------- 모델 바꾸기 (롤백 model·reconcile과 승격 #23 공통, ARCH 5-4 ③④). 부르는 쪽이 BY(예: rollback:model, promote)를 정한다 ----------
# 버킷 models/<버전>/ → 서버 models/<버전>/ (model.json의 onnx_sha256과 같은 파일일 때만)
fetch_model() {
  local v="$1" b tmp
  name_ok "$v" && [ "$v" != none ] || fail "모델 버전 이름이 이상함: $v — 경로로 쓰지 않음"
  if [ -f "models/$v/model.onnx" ] && model_hash_ok "models/$v" "$v"; then
    echo "서버에 models/$v 있음(해시 같음)"; return 0
  fi
  b="$(envget BUCKET)"
  [ -n "$b" ] && command -v aws >/dev/null || fail "버킷 접근 없음(.env BUCKET·aws 명령) — 모델을 받을 수 없음"
  tmp="models/.$v.tmp"; rm -rf "$tmp"
  aws s3 cp --recursive --only-show-errors "s3://$b/models/$v/" "$tmp/" || fail "버킷 models/$v/ 받기 실패"
  model_hash_ok "$tmp" "$v" || { rm -rf "$tmp"; fail "models/$v 해시가 model.json과 다름 — 쓰지 않음"; }
  rm -rf "models/$v"; mv "$tmp" "models/$v"
}

model_hash_ok() {  # $1 폴더, $2 버전
  python3 - "$1" "$2" <<'PY'
import hashlib, json, sys
d, v = sys.argv[1], sys.argv[2]
m = json.load(open(f"{d}/model.json"))
h = hashlib.sha256(open(f"{d}/model.onnx", "rb").read()).hexdigest()
assert m["version"] == v, f"model.json version {m['version']} != {v}"
assert m["onnx_sha256"] == h, f"onnx 해시 {h} != model.json {m['onnx_sha256']}"
PY
}

# api 컨테이너 안에서 /predict 시험 호출 1번. 모델 없음(none)이면 503 model_not_loaded가 정상(contracts 2절)
predict_check() {
  docker compose exec -T api python - "$1" <<'PY'
import json, math, sys, urllib.error, urllib.request
want = sys.argv[1]
row = {"speed_kms": 450.0, "density_cc": 5.0, "bz_gsm_nt": -3.0, "bt_nt": 6.0, "kp_prev": 2.33}
req = urllib.request.Request("http://127.0.0.1:8000/predict", data=json.dumps({"rows": [row]}).encode(),
                             headers={"Content-Type": "application/json"})
try:
    code, r = 200, json.load(urllib.request.urlopen(req, timeout=10))
except urllib.error.HTTPError as e:
    code, r = e.code, json.load(e)
if want == "none":
    assert code == 503 and r["detail"]["code"] == "model_not_loaded", (code, r)
else:
    assert code == 200 and r["model_version"] == want, (code, r)
    assert len(r["predictions"]) == 1 and math.isfinite(r["predictions"][0]["kp"]), r
print("/predict 확인:", code, r)
PY
}

restart_api() {  # .env의 MODEL_VERSION으로 api만 다시 띄우고, /health가 $1이 될 때까지 최대 60초
  docker compose up -d --no-deps --force-recreate api || return 1
  for _ in $(seq 1 30); do
    [ "$(running_model)" = "$1" ] && return 0
    sleep "${CHECK_SLEEP:-2}"
  done
  echo "api /health model_version이 $1이 되지 않음(지금: $(running_model))" >&2; return 1
}

write_pointer() {  # 버킷 current.json = $1 (contracts-1A 끝의 #24 덧붙임 형식)
  local b; b="$(envget BUCKET)"
  python3 - "$1" "${BY:?}" <<'PY' | aws s3 cp - "s3://$b/current.json" --only-show-errors
import datetime, json, sys
m = json.load(open(f"models/{sys.argv[1]}/model.json"))
print(json.dumps({"version": m["version"], "onnx_sha256": m["onnx_sha256"],
                  "updated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                  "by": sys.argv[2]}))
PY
}

switch_model() {  # $1 = 목표 버전(none = 모델 없음)
  local v="$1" old; old="$(envget MODEL_VERSION)"
  # 명시 입력·current.json 어디서 왔든 같은 검사(Codex #121 P1): 파일을 바꾸기 전에 거부
  [ "$v" = none ] || name_ok "$v" || fail "모델 버전 이름이 이상함: $v — 경로로 쓰지 않음"
  [ "$v" = none ] || fetch_model "$v"
  echo "== .env MODEL_VERSION: ${old:-none} → $v, api 다시 띄우기"
  envset MODEL_VERSION "$([ "$v" = none ] || echo "$v")"
  want="$v"
  if restart_api "$v" && predict_check "$v" && check_services; then
    if [ "$v" = none ] || write_pointer "$v"; then
      echo "== 끝난 뒤 세 값 확인"; state_check
      [ "$want" = "$v" ] && [ "$running" = "$v" ] && { [ "$v" = none ] || [ "$pointer" = "$v" ]; } \
        || fail "끝난 뒤 세 값이 $v로 맞지 않음 — 사람이 확인"
      log_history "$BY model ${old:-none} -> $v"
      echo "== 모델 바꾸기 성공($BY): $v"
      return 0
    fi
    echo "current.json 갱신 실패" >&2
  fi
  echo "== 실패 → .env를 ${old:-none}으로 되돌리고 api 다시 띄움(current.json은 그대로)"
  envset MODEL_VERSION "$old"
  restart_api "${old:-none}" || { log_history "$BY model -> $v failed, revert ALSO FAILED"; fail "원래 모델로 복귀도 실패 — 사람이 확인"; }
  log_history "$BY model -> $v failed, back to ${old:-none}"
  fail "모델 $v로 바꾸기 실패, ${old:-none}으로 돌아옴"
}

