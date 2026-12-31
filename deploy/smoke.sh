#!/usr/bin/env bash
# 서비스별 확인 (이슈 #22, ARCHITECTURE 6-3). 앞단 caddy를 거쳐 바깥에서 보는 그대로 확인한다.
# 사용: deploy/smoke.sh <바깥 주소>     예) deploy/smoke.sh http://127.0.0.1   /   https://jsc.eta.pyhub.kr
#   REQUIRE_COLLECTOR_FRESH=1 이면 collector 마지막 수집 성공이 10분 이내(/health collector.state = fresh)여야 통과(배포용)
#   EXPECT_MODEL=<버전> 이면 /health model_version이 그 값이어야 통과 (none = 모델 없는 첫 배포)
#   COMPOSE_DIR=<compose.yml·.env가 있는 폴더> (기본: 서버 /srv/dalmeong, CI는 deploy) — 내부 /predict·collector 쓰기 확인을 docker compose exec로
set -euo pipefail
BASE="${1:?바깥 주소}"
HERE="$(cd "$(dirname "$0")" && pwd)"
CHECKS="$HERE/smoke_checks.py"   # 판정 규칙(계약 테스트: deploy/tests/test_smoke_checks.py)
COMPOSE_DIR="${COMPOSE_DIR:-/srv/dalmeong}"
fail() { echo "실패: $*" >&2; exit 1; }
get() { curl -fsS --max-time 10 "$BASE$1"; }
dc() { docker compose --project-directory "$COMPOSE_DIR" -f "$COMPOSE_DIR/compose.yml" "$@"; }
[ -f "$COMPOSE_DIR/compose.yml" ] || fail "$COMPOSE_DIR/compose.yml 없음 — 서비스가 도는 compose 폴더를 COMPOSE_DIR로(서버 /srv/dalmeong)"

echo "== web /"
page="$(get /)"  # 변수에 받은 뒤 검사(grep -q가 파이프를 먼저 닫으면 pipefail로 curl이 실패한다)
grep -q '<script' <<<"$page" || fail "web 첫 페이지에 빌드된 스크립트가 없음"

echo "== room /room/health"
room="$(get /room/health)"; echo "$room"
grep -q '"status":"ok"' <<<"$room" || fail "room /health"

echo "== api /api/health"
health="$(get /api/health)"; echo "$health"
python3 - "$health" <<'PY' || fail "api /health 내용"
import json, os, sys
h = json.loads(sys.argv[1])
assert h["status"] == "ok", h
want = os.environ.get("EXPECT_MODEL")
assert not want or h["model_version"] == want, f"model_version {h['model_version']} != {want}"
if os.environ.get("REQUIRE_COLLECTOR_FRESH") == "1":
    c = h["collector"]
    assert c["state"] == "fresh", f"collector 마지막 수집 성공이 10분 이내가 아님: {c}"
    print("collector 마지막 수집 성공:", c["last_success_at"])
PY

echo "== api /api/forecast"
fc="$(get /api/forecast)"; echo "$fc"
python3 - "$fc" <<'PY' || fail "api /forecast 상태"
import json, sys
f = json.loads(sys.argv[1])
assert f["status"] in ("ok", "issuing", "input_missing", "expired", "no_model"), f
if f["model_version"] == "none":
    assert f["status"] == "no_model", "모델 없음이면 no_model(준비 중)"
PY

echo "== /predict는 밖에서 막힘(404)"
for p in /api/predict /predict /api/x/predict /API/PREDICT; do
  code="$(curl -s -o /dev/null -w '%{http_code}' --max-time 10 -X POST -H 'Content-Type: application/json' -d '{"rows":[]}' "$BASE$p")"
  [ "$code" = 404 ] || fail "$p → $code (404여야 함)"
done
echo "== api 내부 /predict (도커 내부망, 계약 2절: 모델 없음이면 503 model_not_loaded, 있으면 200)"
body="$(python3 "$CHECKS" predict-body)"
out="$(dc exec -T api /app/.venv/bin/python - "$body" <<'PY'
import sys, urllib.error, urllib.request
req = urllib.request.Request("http://127.0.0.1:8000/predict", data=sys.argv[1].encode(),
                             headers={"Content-Type": "application/json"}, method="POST")
try:
    with urllib.request.urlopen(req, timeout=20) as r:
        print(r.status); print(r.read().decode())
except urllib.error.HTTPError as e:
    print(e.code); print(e.read().decode())
PY
)" || fail "api 컨테이너 안에서 /predict를 부르지 못함"
status="${out%%$'\n'*}"; resp="${out#*$'\n'}"
echo "$status $resp"
python3 "$CHECKS" predict "$status" "$resp" "${EXPECT_MODEL:-}" || fail "내부 /predict"

echo "== room Socket.IO 연결 (caddy 너머, polling: 열기 → 40 보내기 → 연결 확인)"
q="EIO=4&transport=polling"
open_body="$(get "/room/socket.io/?$q")"
sid="$(python3 "$CHECKS" eio-open "$open_body")" || fail "room socket.io 열기"
curl -fsS --max-time 10 -o /dev/null -X POST -H 'Content-Type: text/plain;charset=UTF-8' --data '40' \
  "$BASE/room/socket.io/?$q&sid=$sid" || fail "room 연결 요청 보내기"
ack="$(get "/room/socket.io/?$q&sid=$sid")"
python3 "$CHECKS" sio-connected "$ack" || fail "room 연결"
curl -s --max-time 5 -o /dev/null -X POST --data '41' "$BASE/room/socket.io/?$q&sid=$sid" || true  # 끊기(실패해도 무관)

echo "== collector가 /state·/images에 씀 → caddy가 /images/로 제공 (볼륨 소유권 UID 10001)"
probe="smoke-$(date +%s)-$$.txt"
dc exec -T collector sh -c "touch /state/.smoke-write && rm /state/.smoke-write && echo ok > /images/$probe" \
  || fail "collector가 /state 또는 /images에 쓰지 못함(볼륨 소유권)"
served="$(get "/images/$probe" || true)"
dc exec -T collector rm -f "/images/$probe" || true
[ "$served" = ok ] || fail "collector가 쓴 /images/$probe를 caddy가 제공하지 못함(같은 볼륨인지)"

echo "== 서비스별 확인 통과"
