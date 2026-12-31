#!/usr/bin/env bash
# 서버에서 학습 재료 내보내기 (이슈 #23, 필수 ③, ARCHITECTURE 5·5-5). self-hosted job(model.yml export)만 부른다.
# 사용: deploy/model_export.sh retrain <출력 폴더>
#       deploy/model_export.sh bootstrap <출력 폴더> <기반 묶음 폴더(GitHub 러너가 #16 스크립트로 만든 것)>
# 출력 폴더(→ Actions 아티팩트):
#   export.json  {mode, pointer(게이트에서 비교할 운영 모델, 없으면 none), api_image(실행 중 release의 api digest), base_sha256, skip}
#   base/features_targets.csv  버킷 datasets/base/ (기반 묶음, sha256 = training/base_manifest.json)
#   current/     운영 모델(model.onnx·model.json, 해시 확인)      — retrain만
#   db.dump      DB 스냅샷(pg_dump -Fc). GitHub 러너가 복원해 training.export로 live.csv를 만든다 — retrain만
# bootstrap: 버킷 datasets/base/가 없으면 받은 묶음의 해시를 확인해 올리고, 다시 받아 식별값(sha256)을 확인한다. 있으면 확인만.
# 서버는 바꾸지 않는다(버킷 datasets/base/ 첫 업로드만). 상태가 어긋나 있으면 멈춘다.
set -euo pipefail
MODE="${1:?모드: retrain | bootstrap}"
OUT_IN="${2:?출력 폴더}"
BUILT_IN="${3:-}"
SRC="$(cd "$(dirname "$0")" && pwd)"
SRV="${SRV:-/srv/dalmeong}"
MANIFEST="${BASE_MANIFEST:-$SRC/../training/base_manifest.json}"
# shellcheck source=deploy/lib.sh
. "$SRC/lib.sh"
mkdir -p "$OUT_IN"
OUT="$(cd "$OUT_IN" && pwd)"
[ -z "$(ls -A "$OUT")" ] || fail "출력 폴더 $OUT가 비어 있지 않음"
BUILT=""; [ -z "$BUILT_IN" ] || BUILT="$(cd "$BUILT_IN" && pwd)"
# 이번 실행의 후보 버전(워크플로가 정함). 버킷 datasets/<버전>/에 DB 스냅샷을 남기는 이름이기도 함
VERSION="${VERSION:?VERSION(후보 모델 버전) 환경 변수가 필요}"
name_ok "$VERSION" && [ "$VERSION" != none ] || fail "VERSION 이름이 이상함: $VERSION"
expect_sha="$(relget "$MANIFEST" sha256)" || fail "기반 묶음 식별값($MANIFEST)을 읽지 못함"
cd "$SRV"
[ -f .env ] || fail "$SRV/.env 없음"
case "$MODE" in retrain|bootstrap) ;; *) fail "모드는 retrain | bootstrap: $MODE" ;; esac

sha() { python3 -c 'import hashlib,sys; print(hashlib.sha256(open(sys.argv[1],"rb").read()).hexdigest())' "$1"; }
write_export() {  # $1 = skip 사유(없으면 빈 문자열)
  python3 - "$OUT/export.json" "$MODE" "$pointer" "${api_image:-}" "${base_sha:-}" "$1" "$VERSION" <<'PY'
import datetime, json, sys
out, mode, pointer, api, base, skip, version = sys.argv[1:8]
json.dump({"version": version, "mode": mode, "pointer": pointer, "api_image": api or None, "base_sha256": base or None,
           "skip": skip or None,
           "exported_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}, open(out, "w"), indent=1)
PY
  cat "$OUT/export.json"
}

echo "== 상태 일치 검사"; state_check
if [ "$MODE" = retrain ] && [ "$pointer" = none ]; then
  echo "운영 모델 없음(current.json 없음) — 정기 재학습은 bootstrap 뒤부터(ARCH 5-5). 이번에는 건너뜀"
  write_export bootstrap_needed; exit 0
fi
[ "$MODE" = retrain ] || [ "$pointer" = none ] || fail "이미 운영 모델($pointer)이 있음 — bootstrap은 처음 한 번만"

rel="$(current_release)"
[ -n "$rel" ] && [ -f "$rel/release.json" ] || fail "실행 중 release 기록이 없음 — 첫 v* 태그 배포 뒤에(ARCH 5-5 ①)"
api_image="$(relget "$rel/release.json" api)" || fail "$rel/release.json에서 api 이미지를 읽지 못함"
echo "parity에 쓸 api 이미지(실행 중 release $(basename "$rel")): $api_image"

# ---------- 기반 묶음 datasets/base/ ----------
b="$(envget BUCKET)"
mkdir -p "$OUT/base"
if aws s3 cp "s3://$b/datasets/base/features_targets.csv" "$OUT/base/features_targets.csv" --only-show-errors 2>/dev/null; then
  echo "버킷 datasets/base/ 있음 → 식별값만 확인"
else
  [ "$MODE" = bootstrap ] || fail "버킷 datasets/base/가 없음 — model.yml bootstrap을 먼저"
  [ -n "$BUILT" ] && [ -f "$BUILT/features_targets.csv" ] || fail "버킷에 datasets/base/가 없는데 올릴 기반 묶음 폴더도 없음"
  got="$(sha "$BUILT/features_targets.csv")"
  [ "$got" = "$expect_sha" ] || fail "만든 기반 묶음 sha256($got)이 training/base_manifest.json($expect_sha)과 다름 — 올리지 않음"
  echo "== 버킷 datasets/base/ 올리기(sha256 $got)"
  aws s3 cp - "s3://$b/datasets/base/features_targets.csv" --only-show-errors < "$BUILT/features_targets.csv" || fail "기반 묶음 올리기 실패"
  aws s3 cp - "s3://$b/datasets/base/base_manifest.json" --only-show-errors < "$MANIFEST" || fail "base_manifest.json 올리기 실패"
  rm -f "$OUT/base/features_targets.csv"
  aws s3 cp "s3://$b/datasets/base/features_targets.csv" "$OUT/base/features_targets.csv" --only-show-errors \
    || fail "올린 기반 묶음을 다시 받지 못함"
fi
base_sha="$(sha "$OUT/base/features_targets.csv")"
[ "$base_sha" = "$expect_sha" ] || fail "버킷 datasets/base/ sha256($base_sha)이 training/base_manifest.json($expect_sha)과 다름"
echo "기반 묶음 식별값 일치: sha256 $base_sha"

# ---------- retrain: 운영 모델 + DB 스냅샷 ----------
if [ "$MODE" = retrain ]; then
  [ -f "models/$pointer/model.onnx" ] && model_hash_ok "models/$pointer" "$pointer" \
    || fail "서버 models/$pointer가 없거나 해시가 model.json과 다름 — rollback.yml reconcile로 맞춘 뒤 다시"
  mkdir -p "$OUT/current"
  cp "models/$pointer/model.onnx" "models/$pointer/model.json" "$OUT/current/"
  echo "== DB 스냅샷(pg_dump)"
  docker compose exec -T postgres pg_dump -U dalmeong -d dalmeong -Fc --no-owner > "$OUT/db.dump" || fail "pg_dump 실패"
  [ -s "$OUT/db.dump" ] || fail "DB 스냅샷이 비어 있음"
fi
write_export ""
# 학습 재료를 버킷에도 남긴다(ARCH 5 export: datasets/<버전>/ — 승격·게이트 결과와 상관없이, Codex 4456862 P2)
echo "== 버킷 datasets/$VERSION/ 에 내보낸 재료 보존"
aws s3 cp - "s3://$b/datasets/$VERSION/export.json" --only-show-errors < "$OUT/export.json" || fail "export.json 보존 실패"
if [ -f "$OUT/db.dump" ]; then
  aws s3 cp - "s3://$b/datasets/$VERSION/db.dump" --only-show-errors < "$OUT/db.dump" || fail "DB 스냅샷 보존 실패"
fi
