#!/usr/bin/env bash
# 재학습 한 번의 결과를 버킷에 남긴다 (이슈 #23, ARCH 5, AGENTS 5). self-hosted job(model.yml record)만 부른다.
# 사용: deploy/model_record.sh <후보 폴더> <retrain|bootstrap> <success|failure|skipped(승격 job 결과)>
#   후보 폴더 = train job 아티팩트. 학습·평가가 예외로 실패해도 train job이 result.json(outcome=error)을 만들어 올린다.
# 하는 일(승격·게이트 결과와 상관없이):
#   ① 학습 자료 보존: datasets/<버전>/ 에 live.csv·live_manifest.json·split.json(분할 명세·입력 해시)·eval.json·result.json
#      + files.sha256(올린 파일 해시). DB 스냅샷·export.json은 export job이 같은 폴더에 이미 올림
#   ② retrain/history.jsonl 에 한 줄 → 마지막 줄 = 게이트 연속 불합격 일수(training/history.py)
set -euo pipefail
CAND_IN="${1:?후보 폴더}"; MODE="${2:?모드}"; PROMOTE="${3:?승격 결과}"
SRC="$(cd "$(dirname "$0")" && pwd)"
SRV="${SRV:-/srv/dalmeong}"
# shellcheck source=deploy/lib.sh
. "$SRC/lib.sh"
CAND="$(cd "$CAND_IN" && pwd)"
REPO="$(cd "$SRC/.." && pwd)"
[ -f "$CAND/result.json" ] || fail "후보 폴더에 result.json이 없음"
v="$(relget "$CAND/result.json" version)" || fail "result.json에 version이 없음"
name_ok "$v" && [ "$v" != none ] || fail "버전 이름이 이상함: $v — 경로로 쓰지 않음"
cd "$SRV"
b="$(envget BUCKET)"
[ -n "$b" ] || fail ".env BUCKET 없음"

# ---------- ① 학습 자료 보존 ----------
sums="$(mktemp)"; tmp="$(mktemp)"; err="$(mktemp)"; trap 'rm -f "$sums" "$tmp" "$err"' EXIT
for f in live/live.csv live/live_manifest.json split.json eval.json result.json; do
  [ -f "$CAND/$f" ] || continue
  aws s3 cp - "s3://$b/datasets/$v/$(basename "$f")" --only-show-errors < "$CAND/$f" || fail "datasets/$v/$f 보존 실패"
  echo "$(python3 -c 'import hashlib,sys; print(hashlib.sha256(open(sys.argv[1],"rb").read()).hexdigest())' "$CAND/$f")  $(basename "$f")" >> "$sums"
done
aws s3 cp - "s3://$b/datasets/$v/files.sha256" --only-show-errors < "$sums" || fail "files.sha256 보존 실패"
echo "== 버킷 datasets/$v/ 보존: $(cut -d' ' -f3 "$sums" | tr '\n' ' ')"

# ---------- ② 기록 ----------
if ! aws s3 cp "s3://$b/retrain/history.jsonl" - 2>"$err" > "$tmp"; then
  # 처음 한 번은 기록 파일이 없다(객체 없음만 허용, 그 밖의 오류는 기록을 덮어쓰지 않게 멈춤)
  grep -qE '\(404\)|NoSuchKey|Not Found|does not exist' "$err" || { cat "$err" >&2; fail "retrain/history.jsonl 읽기 실패"; }
  : > "$tmp"
fi
(cd "$REPO" && python3 -m training.history add "$tmp" "$CAND/result.json" --date "$(date -u +%F)" --run "${GITHUB_RUN_ID:-local}" \
  --mode "$MODE" --promote "$PROMOTE")
aws s3 cp - "s3://$b/retrain/history.jsonl" --only-show-errors < "$tmp" || fail "retrain/history.jsonl 쓰기 실패"

# ---------- ③ 관측소 기록(#85, contracts-1A 15절): DB model_runs에 한 행. 실패해도 위 기록·판정은 그대로(경고만) ----------
{ python3 "$SRC/model_history.py" run "$CAND/result.json" --mode "$MODE" --run-id "${GITHUB_RUN_ID:-local}" \
    | db_record "재학습 $v"; } || echo "::warning::관측소 재학습 기록을 만들지 못함: $v" >&2

# 마지막 줄 = 게이트 연속 불합격 일수(model.yml이 tail -1로 읽음)
(cd "$REPO" && python3 -m training.history streak "$tmp")
