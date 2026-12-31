#!/usr/bin/env bash
# 곡 파일을 버킷 music/에 올리기 (#182). self-hosted job(music.yml)만 부른다 — 에이전트는 버킷 키를 다루지 않는다.
# 사용: deploy/music_upload.sh <catalog.json>
# 곡마다: 버킷에 같은 sha256(메타데이터)으로 이미 있으면 건너뜀. 없으면 저장소 파일(web/public/music/) 또는 download_url
# (Wikimedia Commons, 곡 사이 2초 쉼)에서 받아 catalog.json의 sha256과 맞는지 확인한 뒤 올린다.
# catalog.json의 sha256이 null(아직 기록 전)이면 처음 받은 파일이 기준: 그 해시를 메타데이터로 남기고 실행 요약에 표로 적는다
# (→ 다음 PR에서 catalog.json에 기록). 맞지 않거나 못 받은 곡은 올리지 않고 끝에 실패로 알린다(나머지 곡은 계속).
# 서비스는 바꾸지 않는다 — 서버 폴더로 내려받기는 배포(apply_release의 sync_music)가 한다.
set -euo pipefail
TRACKS="$(cd "$(dirname "${1:?catalog.json 경로}")" && pwd)/$(basename "$1")"
SRC="$(cd "$(dirname "$0")" && pwd)"
REPO_PUBLIC="$SRC/../web/public"
SRV="${SRV:-/srv/dalmeong}"
UA="dalmeong-music-upload/1.0 (educational project; github actions)"
# shellcheck source=deploy/lib.sh
. "$SRC/lib.sh"
cd "$SRV"
b="$(envget BUCKET)"
[ -n "$b" ] && command -v aws >/dev/null || fail "버킷 접근 없음(.env BUCKET·aws 명령)"
region="$(envget AWS_DEFAULT_REGION)"
[ -z "$region" ] || export AWS_DEFAULT_REGION="$region"

tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT
failed=0; up=0; skip=0
python3 - "$TRACKS" > "$tmp/tracks.tsv" <<'PY'
import json, sys
for t in json.load(open(sys.argv[1], encoding="utf-8"))["tracks"]:
    print("\t".join([t["track_id"], t["file"], t.get("sha256") or "-", t.get("download_url") or "-"]))
PY

while IFS=$'\t' read -r id file sha url; do
  key="music/$(basename "$file")"
  have="$(aws s3api head-object --bucket "$b" --key "$key" --query 'Metadata.sha256' --output text 2>/dev/null || true)"
  # 해시 미기록 곡(sha = -)은 버킷에 있으면 그대로(처음 받은 것이 기준), 기록된 곡은 같은 해시일 때만 건너뜀
  if [ -n "$have" ] && [ "$have" != None ] && { [ "$sha" = - ] || [ "$have" = "$sha" ]; }; then
    skip=$((skip + 1)); printf '%s\t%s\n' "$id" "$have" >> "$tmp/hashes"; continue
  fi
  f="$tmp/$(basename "$file")"
  if [ -f "$REPO_PUBLIC$file" ]; then
    cp "$REPO_PUBLIC$file" "$f"
  elif [ -n "$url" ] && [ "$url" != - ]; then
    sleep 2
    curl -fsSL --retry 3 --retry-delay 20 -A "$UA" -o "$f" "$url" || { echo "받기 실패: $id" >&2; failed=$((failed + 1)); continue; }
  else
    echo "받을 곳 없음: $id" >&2; failed=$((failed + 1)); continue
  fi
  if ! python3 - "$f" <<'PY'
import sys
with open(sys.argv[1], "rb") as f:
    head = f.read(4)
if not (head.startswith((b"OggS", b"ID3")) or (len(head) >= 2 and head[0] == 255 and head[1] & 224 == 224)):
    raise SystemExit("음원 형식 아님")
PY
  then echo "음원 아님: $id" >&2; failed=$((failed + 1)); continue; fi
  got="$(sha256sum "$f" | cut -d' ' -f1)"
  if [ "$sha" != - ] && [ "$got" != "$sha" ]; then
    echo "해시 다름: $id ($got)" >&2; failed=$((failed + 1)); rm -f "$f"; continue
  fi
  aws s3 cp "$f" "s3://$b/$key" --metadata "sha256=$got" --only-show-errors || { echo "올리기 실패: $id" >&2; failed=$((failed + 1)); continue; }
  rm -f "$f"; up=$((up + 1)); echo "올림: $key"; printf '%s\t%s\n' "$id" "$got" >> "$tmp/hashes"
done < "$tmp/tracks.tsv"
echo "곡: 올림 $up · 이미 있음 $skip · 실패 $failed"
# 해시 표(catalog.json에 기록할 값): 로그와 실행 요약에
if [ -s "$tmp/hashes" ]; then
  { echo "### 곡 sha256 (catalog.json 기록용)"; echo '```'; cat "$tmp/hashes"; echo '```'; } | tee -a "${GITHUB_STEP_SUMMARY:-/dev/null}"
fi
[ "$failed" -eq 0 ] || fail "곡 $failed개를 올리지 못함(위 줄 참고). 다시 실행하면 빠진 곡만 다시 시도"
