#!/usr/bin/env bash
# 예전 재학습 기록을 관측소 DB로 한 번 옮긴다 (이슈 #85, Q115). self-hosted job(observatory-import.yml)만 부른다.
# 버킷 retrain/history.jsonl의 줄마다 → 같은 실행의 datasets/<버전>/result.json(있으면, 게이트 조건별 결과까지) → DB model_runs.
# 같은 실행(run_id)은 다시 넣지 않으므로 여러 번 돌려도 된다. 승격·롤백 기록(releases/history.log)은 옮기지 않는다(자유 문장 — 새 기록부터).
# 서버는 바꾸지 않고 DB에 행만 더한다. 기록 넣기가 실패하면 이 job은 실패로 끝난다(옮기는 것이 이 job의 일).
set -euo pipefail
# 표준 입력 첫 줄 = Actions 토큰(예전 실행 시각을 읽는 데만, 없어도 됨 — 그러면 날짜 0시). 환경 변수·인자로 받지 않는다(AGENTS 보안)
tok=""; [ -t 0 ] || IFS= read -r tok || true
SRC="$(cd "$(dirname "$0")" && pwd)"
SRV="${SRV:-/srv/dalmeong}"
# shellcheck source=deploy/lib.sh
. "$SRC/lib.sh"
cd "$SRV"
[ -f .env ] || fail "$SRV/.env 없음"
b="$(envget BUCKET)"
[ -n "$b" ] && command -v aws >/dev/null || fail "버킷 접근 없음(.env BUCKET·aws 명령)"
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
err="$work/err"
if ! aws s3 cp "s3://$b/retrain/history.jsonl" "$work/history.jsonl" --only-show-errors 2>"$err"; then
  grep -qE '\(404\)|NoSuchKey|Not Found|does not exist' "$err" || { cat "$err" >&2; fail "retrain/history.jsonl 읽기 실패"; }
  echo "retrain/history.jsonl 없음 — 옮길 기록 없음"; exit 0
fi
# 줄마다 버전의 result.json(없으면 줄의 outcome만으로)
python3 -c 'import json,sys
for ln in open(sys.argv[1], encoding="utf-8"):
    try: v = json.loads(ln).get("version")
    except Exception: continue
    if isinstance(v, str): print(v)' "$work/history.jsonl" | sort -u | while read -r v; do
  name_ok "$v" || { echo "버전 이름이 이상해 건너뜀: $v" >&2; continue; }
  mkdir -p "$work/results/$v"
  aws s3 cp "s3://$b/datasets/$v/result.json" "$work/results/$v/result.json" --only-show-errors 2>/dev/null \
    || echo "datasets/$v/result.json 없음 — 기록 줄의 결과만으로" >&2
done
printf '%s\n' "$tok" | python3 "$SRC/model_history.py" import "$work/history.jsonl" --results "$work/results" --token-stdin \
  > "$work/import.sql"
echo "== 옮길 실행 $(grep -c '^INSERT' "$work/import.sql" || true)개(이미 있는 실행은 건너뜀)"
docker compose exec -T postgres psql -U dalmeong -d dalmeong -v ON_ERROR_STOP=1 -q < "$work/import.sql" \
  || fail "DB에 넣지 못함"
echo "== 끝: 관측소 재학습 표에 예전 기록을 옮김"
