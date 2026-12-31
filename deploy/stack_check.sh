#!/usr/bin/env bash
# 검사 러너(ci)에서 이미지 4개를 서버와 같은 compose 묶음으로 띄워 확인한다(모델 없는 첫 배포와 같은 상태).
# ci.yml images(PR·main push)만 쓴다. 운영 러너에서는 돌리지 않는다(#278). 서버·비밀값과 상관없다.
# 사용: deploy/stack_check.sh <web 이미지> <room 이미지> <api 이미지> <collector 이미지>
set -euo pipefail
cd "$(dirname "$0")"
# 운영 서버에서는 실행하지 않음(#278): 묶음 이름(dalmeong)이 같아 끝날 때 down -v가 운영 컨테이너·DB 볼륨을 지운다
other="$(docker ps -a --filter label=com.docker.compose.project=dalmeong \
  --format '{{.Label "com.docker.compose.project.working_dir"}}' | grep -vxF "$PWD" | head -1 || true)"
[ -z "$other" ] || { echo "다른 폴더($other)의 dalmeong 묶음이 있음 — 운영 서버에서는 실행하지 않음" >&2; exit 1; }
{
  echo "SITE_ADDRESS=:80"
  echo "POSTGRES_PASSWORD=ci$(openssl rand -hex 8)"
  echo "IMAGE_WEB=$1"; echo "IMAGE_ROOM=$2"; echo "IMAGE_API=$3"; echo "IMAGE_COLLECTOR=$4"
  echo "APP_VERSION=ci"
  echo "MODEL_VERSION="
  echo "GRAFANA_ADMIN_PASSWORD=ci$(openssl rand -hex 12)"
  echo "GRAFANA_DB_PASSWORD=ci$(openssl rand -hex 12)"
  # CI에는 도메인이 없어(SITE_ADDRESS=:80) 바깥 주소를 직접 준다. 서버는 비워 두면 https://<SITE_ADDRESS>/grafana/
  echo "GRAFANA_ROOT_URL=http://127.0.0.1/grafana/"
} > .env
# 시작 전 정리(#348): 취소된 실행은 끝 정리(down -v)가 끊겨 이 폴더 묶음의 컨테이너·DB 볼륨을 남긴다.
# 남은 DB 볼륨은 이전 비밀번호라 새 POSTGRES_PASSWORD로 접속이 거절됨 → 띄우기 전에 같은 묶음을 지움(위 보호 검사를 통과한 뒤에만)
docker compose down -v --remove-orphans
mkdir -p models state   # state: 배포 중 표시 폴더(#240, compose가 caddy에 연결)
trap 'status=$?; [ $status = 0 ] || docker compose logs --no-color --tail 100; docker compose down -v >/dev/null 2>&1 || true; rm -f .env; rm -rf music' EXIT
mkdir -p music && printf 'OggS-ci-probe' > music/ci-probe.ogg   # #182 곡 연결 경로 시험 파일(끝나면 지움)
docker compose up -d --wait --wait-timeout 120 postgres api room web caddy
docker compose up -d collector
for _ in $(seq 1 30); do curl -fsS -o /dev/null http://127.0.0.1/api/health && break; sleep 2; done
COMPOSE_DIR="$PWD" EXPECT_MODEL=none ./smoke.sh http://127.0.0.1   # 서버가 아니라 이 폴더의 compose
# #182: 곡은 이미지에 없고 서버 music/ 폴더(버킷에서 받음)를 web이 /srv/music으로 내줌. 여기(호스팅 러너)엔 버킷이 없으므로
# 연결 경로만 시험 파일 하나로 확인. 곡마다 확인은 서버 배포의 sync_music(release의 곡 목록)이 함
echo "== 곡 파일 연결 music/ → /music/ (시험 파일)"
probe="$(curl -fsS "http://127.0.0.1/music/ci-probe.ogg")" || { echo "실패: /music/ci-probe.ogg를 받지 못함(compose music 연결)" >&2; exit 1; }
[ "$probe" = "OggS-ci-probe" ] || { echo "실패: /music/ci-probe.ogg 내용이 다름: $probe" >&2; exit 1; }
# #354: 해시 붙은 빌드 결과(/assets/)만 긴 캐시(immutable). html·해시 없는 파일·곡·없는 주소(404)에는 붙지 않아야 함
echo "== 캐시 머리글 (/assets/만 immutable)"
cc() { curl -s -o /dev/null -D - "http://127.0.0.1$1" | tr -d '\r' | grep -i '^cache-control:' || true; }
asset="$(curl -fsS http://127.0.0.1/ | grep -oE '/assets/[A-Za-z0-9_.-]+\.(js|css)' | head -n 1 || true)"
[ -n "$asset" ] || { echo "실패: index.html에 /assets/ 파일이 없음" >&2; exit 1; }
grep -qi 'max-age=31536000.*immutable' <<<"$(cc "$asset")" || { echo "실패: $asset 에 긴 캐시 머리글 없음: '$(cc "$asset")'" >&2; exit 1; }
for p in / /icons/icon-a-earthrise.svg /music/ci-probe.ogg /assets/no-such-0000.js; do
  if grep -qi immutable <<<"$(cc "$p")"; then echo "실패: $p 에 immutable이 붙음(바뀌면 다시 받아야 함)" >&2; exit 1; fi
done
# /assets/ 아래라도 해시 없는 이름(빌드가 만들지 않는 모양)에는 긴 캐시가 붙지 않아야 함 — 시험 파일을 web 컨테이너에 넣어 확인
plain="$(mktemp)"; echo "ci-plain" >"$plain"; chmod 644 "$plain"
for f in ci-plain.js ci-plain-probe.css; do
  docker compose cp "$plain" "web:/srv/assets/$f"
  st="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1/assets/$f")"
  [ "$st" = 200 ] || { echo "실패: 시험 파일 /assets/$f 를 받지 못함(상태 $st)" >&2; exit 1; }
  if grep -qi immutable <<<"$(cc "/assets/$f")"; then echo "실패: 해시 없는 /assets/$f 에 immutable이 붙음" >&2; exit 1; fi
done
rm -f "$plain"
echo "캐시 머리글 확인: $asset immutable, html·해시 없는 파일(/icons/·/assets/)·곡·없는 주소는 아님"
test "$(docker compose ps --format '{{.State}}' collector)" = running
# 운영 지표(#195): 밖에서는 /metrics가 막히고(어느 접두 경로든 404), 안에서는 Prometheus가 api·room·node와 수집기 지표 파일을 읽는다
for p in /api/metrics /room/metrics /metrics /api/METRICS/; do
  code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1$p")"
  [ "$code" = 404 ] || { echo "밖에서 $p 가 $code (404여야 함)" >&2; exit 1; }
done
docker compose up -d --wait --wait-timeout 120 node-exporter prometheus
q() { docker compose exec -T prometheus wget -qO- "http://localhost:9090/api/v1/query?query=$1"; }
ok=0
for _ in $(seq 1 40); do
  up="$(q 'sum(up%7Bjob%3D~%22api%7Croom%7Cnode%22%7D)' | python3 -c 'import json,sys; r=json.load(sys.stdin)["data"]["result"]; print(int(float(r[0]["value"][1])) if r else 0)')"
  col="$(q 'count(dalmeong_collector_runs_total)' | python3 -c 'import json,sys; r=json.load(sys.stdin)["data"]["result"]; print(int(float(r[0]["value"][1])) if r else 0)')"
  [ "$up" = 3 ] && [ "$col" -gt 0 ] && { ok=1; break; }
  sleep 5
done
[ "$ok" = 1 ] || { echo "Prometheus: up(api·room·node)=$up, 수집기 지표 줄=$col" >&2; exit 1; }
echo "운영 지표 확인: api·room·node up, 수집기 지표 $col줄"
# node-exporter(ARCH 9절): 호스트 경로 연결 없음(이름 있는 볼륨만), 그래도 CPU·메모리·스왑·디스크(/rootdisk)는 나옴
mounts="$(docker inspect --format '{{range .Mounts}}{{.Type}} {{.Destination}} {{.RW}}{{"\n"}}{{end}}' "$(docker compose ps -q node-exporter)")"
echo "$mounts"
if grep -qv '^volume ' <<<"$(grep . <<<"$mounts")"; then echo "node-exporter에 볼륨이 아닌 연결이 있음" >&2; exit 1; fi
if grep -q ' true$' <<<"$mounts"; then echo "node-exporter 연결 중 쓰기 가능한 것이 있음" >&2; exit 1; fi
for m in 'node_filesystem_size_bytes%7Bmountpoint%3D%22%2Frootdisk%22%7D' node_memory_MemTotal_bytes node_memory_SwapTotal_bytes node_cpu_seconds_total; do
  n="$(q "count($m)" | python3 -c 'import json,sys; r=json.load(sys.stdin)["data"]["result"]; print(int(float(r[0]["value"][1])) if r else 0)')"
  [ "$n" -gt 0 ] || { echo "node 지표 $m 없음" >&2; exit 1; }
done
echo "node-exporter: 볼륨만 읽기 전용, CPU·메모리·스왑·디스크(/rootdisk) 지표 있음"
# 대시보드 'api 오류 비율' 식: 정상만 → 0, 요청 없음 → 빈칸, 5xx 발생 → 비율(promtool, 같은 Prometheus 이미지)
docker run --rm -v "$PWD/tests/promql:/t:ro" --entrypoint promtool prom/prometheus:v3.5.0 test rules /t/api_error_ratio_test.yml

# 운영 화면(#195 ②): /ops 스킨 페이지는 비밀번호 뒤, Grafana는 /grafana 하위 경로·로그인·끼워 넣기 허용,
# 데이터 원본 두 개(Prometheus·DB 읽기 전용 사용자)가 실제로 연결됨
echo "== /ops 비밀번호: 처음엔 기본값(버린 비밀번호) — 아무도 못 들어감"
code="$(curl -s -o /dev/null -w '%{http_code}' -u ops:anything http://127.0.0.1/ops/)"
[ "$code" = 401 ] || { echo "/ops 기본 비밀번호 상태인데 $code (401이어야 함)" >&2; exit 1; }
OPS_PW="ci$(openssl rand -hex 8)"
hash="$(docker compose exec -T caddy caddy hash-password --plaintext "$OPS_PW" | tr -d '\r\n' | base64 | tr -d '\n')"
echo "OPS_PASSWORD_HASH=$hash" >> .env
docker compose up -d --wait --wait-timeout 60 caddy
for p in /ops /ops/ /ops/index.html; do
  code="$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1$p")"
  [ "$code" = 401 ] || { echo "비밀번호 없이 $p 가 $code (401이어야 함)" >&2; exit 1; }
done
code="$(curl -s -o /dev/null -w '%{http_code}' -u "ops:wrong$OPS_PW" http://127.0.0.1/ops/)"
[ "$code" = 401 ] || { echo "틀린 비밀번호로 /ops/ 가 $code" >&2; exit 1; }
page="$(curl -fsS -u "ops:$OPS_PW" http://127.0.0.1/ops/)"
grep -q '달멍 관측소' <<<"$page" || { echo "/ops/ 가 스킨 페이지가 아님" >&2; exit 1; }
# caddy에는 ops 폴더 전체가 연결돼 있지만 내주는 것은 skin/ 아래뿐
code="$(curl -s -o /dev/null -w '%{http_code}' -u "ops:$OPS_PW" http://127.0.0.1/ops/prometheus.yml)"
[ "$code" = 404 ] || { echo "/ops/prometheus.yml 이 $code (skin 밖은 404여야 함)" >&2; exit 1; }
# 개편(#195): 화면 계산(ops.js)·조회 식(queries.json)도 비밀번호 뒤에서 나옴, js는 모듈로 읽히는 종류
for f in ops.js queries.json; do
  code="$(curl -s -o /dev/null -w '%{http_code}' -u "ops:$OPS_PW" "http://127.0.0.1/ops/$f")"
  [ "$code" = 200 ] || { echo "/ops/$f 가 $code" >&2; exit 1; }
done
curl -fsS -o /dev/null -D - -u "ops:$OPS_PW" http://127.0.0.1/ops/ops.js | tr -d '\r' | grep -qi '^content-type: text/javascript'   || { echo "/ops/ops.js 가 자바스크립트 종류로 안 나옴(모듈을 못 읽음)" >&2; exit 1; }
# 스킨이 쓰는 바탕 그림이 web 이미지에 있음
for img in /sky/milkyway_2020_gal_2048.jpg; do
  curl -fsS -o /dev/null "http://127.0.0.1$img" || { echo "바탕 그림 $img 없음" >&2; exit 1; }
done

echo "== Grafana /grafana (DB 읽기 전용 사용자 → Grafana)"
# shellcheck source=deploy/lib.sh
. ./lib.sh
grafana_reader
docker compose up -d grafana
GF_AUTH="admin:$(envget GRAFANA_ADMIN_PASSWORD)"
ok=0
for _ in $(seq 1 40); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/grafana/api/health)" = 200 ] && { ok=1; break; }
  sleep 3
done
[ "$ok" = 1 ] || { echo "Grafana /grafana/api/health 가 200이 아님" >&2; docker compose logs --tail 80 grafana; exit 1; }
# health 200 직후엔 대시보드를 아직 다 불러오지 않아(로그 "Database locked, retrying" → "Dashboard not found") 404가 날 수 있음
# → 로그인해서 대시보드가 200이 될 때까지 2초 간격, 최대 30초 기다린 뒤 아래 확인(넘으면 실패)
ok=0
for _ in $(seq 1 15); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' -u "$GF_AUTH" http://127.0.0.1/grafana/api/dashboards/uid/dalmeong-ops)" = 200 ] && { ok=1; break; }
  sleep 2
done
[ "$ok" = 1 ] || { echo "Grafana 대시보드 dalmeong-ops가 30초 안에 준비되지 않음" >&2; docker compose logs --tail 80 grafana; exit 1; }
# 슬래시 없는 진입·로그인 리디렉션: 따라가면 같은 주소의 /grafana/login(200)에 닿고, 어느 단계도 내부 주소(:3000·localhost)로 튀지 않음
GF_ROOT="$(envget GRAFANA_ROOT_URL)"
for p in /grafana /grafana/ /grafana/d/dalmeong-ops/dalmeong; do
  hdr="$(curl -s -L --max-redirs 5 -o /dev/null -D - -w 'FINAL %{http_code} %{url_effective}\n' "http://127.0.0.1$p" | tr -d '\r')"
  if grep -iE '^location:.*(:3000|localhost)' <<<"$hdr" >&2; then echo "$p 리디렉션이 내부 주소로 감" >&2; exit 1; fi
  fin="$(grep '^FINAL ' <<<"$hdr" | tail -1)"
  [[ "$fin" == "FINAL 200 ${GF_ROOT}login"* ]] || { echo "$p → $fin (${GF_ROOT}login 200이어야 함)" >&2; echo "$hdr" >&2; exit 1; }
done
echo "Grafana 진입: /grafana·/grafana/·대시보드 → ${GF_ROOT}login (내부 주소로 튀지 않음)"
code="$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1/grafana/api/dashboards/uid/dalmeong-ops)"
[ "$code" = 401 ] || { echo "로그인 없이 대시보드가 $code (401이어야 함 — 익명 끔)" >&2; exit 1; }
code="$(curl -s -o /dev/null -w '%{http_code}' -u admin:admin http://127.0.0.1/grafana/api/dashboards/uid/dalmeong-ops)"
[ "$code" = 401 ] || { echo "기본 admin/admin이 통함($code)" >&2; exit 1; }
n="$(curl -fsS -u "$GF_AUTH" http://127.0.0.1/grafana/api/dashboards/uid/dalmeong-ops | python3 -c 'import json,sys; print(len(json.load(sys.stdin)["dashboard"]["panels"]))')"
[ "$n" = 9 ] || { echo "대시보드 패널 $n개 (9개여야 함 — 스킨 페이지 그래프 6칸 + Grafana에서만 보는 3칸)" >&2; exit 1; }
for ds in prometheus dalmeong-db; do
  curl -fsS -u "$GF_AUTH" "http://127.0.0.1/grafana/api/datasources/uid/$ds/health" >/dev/null \
    || { echo "Grafana 데이터 원본 $ds 연결 실패" >&2; curl -sS -u "$GF_AUTH" "http://127.0.0.1/grafana/api/datasources/uid/$ds/health" >&2; exit 1; }
done
# 개편(#195): 스킨 페이지 상태등·숫자·오늘 흐름의 식(queries.json)을 스킨과 같은 요청 묶음으로 — 데이터 원본마다 한 요청
# (ops.js dsQueryBodies와 같음, PR #261 세 번째 검토 ①: 원본을 섞으면 Grafana가 거절하므로 화면과 똑같이 보내 확인). 모든 식이 오류 없이 답해야 함
python3 - "$GF_AUTH" <<'PY' || exit 1
import base64, json, sys, time, urllib.request
auth = base64.b64encode(sys.argv[1].encode()).decode()
qs = json.load(open("ops/skin/queries.json", encoding="utf-8"))
now = int(time.time() * 1000)
groups = {"prom": [], "db": []}
for ref, q in qs.items():
    if ref == "_":
        continue
    if q["ds"] == "prom":
        groups["prom"].append({"refId": ref, "datasource": {"type": "prometheus", "uid": "prometheus"}, "expr": q["expr"], "instant": True, "range": False, "format": "table"})
    else:
        groups["db"].append({"refId": ref, "datasource": {"type": "grafana-postgresql-datasource", "uid": "dalmeong-db"}, "rawSql": q["sql"], "format": "table", "rawQuery": True})
bad = []
for ds, group in groups.items():
    if not group:
        continue
    req = urllib.request.Request("http://127.0.0.1/grafana/api/ds/query", method="POST",
                                 data=json.dumps({"queries": group, "from": str(now - 3600000), "to": str(now)}).encode(),
                                 headers={"Content-Type": "application/json", "Authorization": "Basic " + auth})
    try:
        results = json.load(urllib.request.urlopen(req, timeout=20))["results"]
        for q in group:
            res = results.get(q["refId"])
            if res is None:
                bad.append(f"{ds}/{q['refId']}: 답 없음")
            elif res.get("error"):
                bad.append(f"{ds}/{q['refId']}: {res['error']}")
    except Exception as e:  # 400·500도 여기(묶음 전체 거절)
        bad.append(f"{ds} 묶음: {e} {getattr(e, 'read', lambda: b'')()[:300]!r}")
if bad:
    print("스킨 조회 식 오류: " + " / ".join(bad), file=sys.stderr)
    sys.exit(1)
print(f"스킨 조회 식 {sum(1 for k in qs if k != '_')}개 오류 없음(데이터 원본별 묶음 {sum(1 for g in groups.values() if g)}개)")
PY
# 끼워 넣기 허용: d-solo 응답에 X-Frame-Options: deny가 없어야 함
xfo="$(curl -s -o /dev/null -D - -u "$GF_AUTH" 'http://127.0.0.1/grafana/d-solo/dalmeong-ops/dalmeong?orgId=1&panelId=1' | tr -d '\r' | grep -i '^x-frame-options:' || true)"
[ -z "$xfo" ] || { echo "Grafana가 끼워 넣기를 막음: $xfo" >&2; exit 1; }
# DB 사용자는 읽기만: 쓰기가 거절되어야 함
if docker compose exec -T -e PGPASSWORD="$(envget GRAFANA_DB_PASSWORD)" postgres \
     psql -h 127.0.0.1 -U grafana_reader -d dalmeong -v ON_ERROR_STOP=1 -qc 'CREATE TABLE ops_probe (x int)' >/dev/null 2>&1; then
  echo "grafana_reader가 표를 만들 수 있음(읽기 전용이어야 함)" >&2; exit 1
fi
docker compose exec -T -e PGPASSWORD="$(envget GRAFANA_DB_PASSWORD)" postgres \
  psql -h 127.0.0.1 -U grafana_reader -d dalmeong -v ON_ERROR_STOP=1 -qc 'SELECT count(*) FROM scores' >/dev/null \
  || { echo "grafana_reader가 scores를 못 읽음" >&2; exit 1; }
echo "운영 화면 확인: /ops 비밀번호 뒤 200, Grafana 로그인·패널 ${n}개·데이터 원본 2개·끼워 넣기 허용·DB 읽기 전용"

./error_pages_check.sh http://127.0.0.1   # 오류 페이지(#196): web을 잠깐 멈췄다 다시 띄움