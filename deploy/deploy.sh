#!/usr/bin/env bash
# 서버에서 배포 한 번 (이슈 #22, ARCHITECTURE 6-2·6-3, 5-4 상태 일치). self-hosted job(deploy.yml)만 부른다.
# 사용: deploy/deploy.sh <release.json>      (GHCR 로그인은 워크플로가 먼저 한다)
# 순서: 상태 일치 검사 → 이전 release 기억 → releases/<태그>/ 기록 → .env의 이미지 digest 교체·묶음 다시 띄우기
#       → 서비스별 확인(smoke.sh, 1번) → 실패하면 이전 release로 자동 복귀하고 실패로 끝남
# SIMULATE_FAILURE=1: 배포 뒤 확인을 일부러 실패시켜 자동 복귀를 시연한다(main 대상 수동 실행에서만)
# 공통 함수(상태 검사·release 적용·서비스별 확인)는 lib.sh — rollback.sh와 같이 쓴다(#24)
set -euo pipefail
REL_JSON="$(realpath "$1")"
SRC="$(cd "$(dirname "$0")" && pwd)"
CATALOG="${MUSIC_CATALOG:-$SRC/../web/music/catalog.json}"
SRV="${SRV:-/srv/dalmeong}"
# shellcheck source=deploy/lib.sh
. "$SRC/lib.sh"
cd "$SRV"
trap unmark_deploying EXIT   # 중간에 끝나도 배포 중 표시를 남기지 않음(#240)
[ -f .env ] || fail "$SRV/.env 없음 — 사람이 deploy/server.env.example을 보고 만든다"
TAG="$(relget "$REL_JSON" tag)"
name_ok "$TAG" || fail "태그 이름이 이상함: $TAG"

echo "== 상태 일치 검사 (.env MODEL_VERSION / 실행 중 /health / current.json)"
state_check

prev="$(current_release)"
# 이미 있는 release는 덮어쓰지 않는다(Codex #96 P1, 시도별 보존): 같은 태그를 다시 배포하면 수동 실행이 이미지를
# 다시 빌드해 digest가 달라질 수 있다 → 내용이 같으면 그 폴더를 그대로, 다르면 releases/<태그>-r2, -r3 …에 새로 둔다.
# 이전 release 원본은 그대로 남아 실패하면 그것으로 복귀한다. 폴더 이름(REL)이 곧 rollback.sh image의 대상 이름
same_release() { cmp -s "$REL_JSON" "$1/release.json" && cmp -s "$SRC/compose.yml" "$1/compose.yml" && cmp -s "$SRC/Caddyfile" "$1/Caddyfile" && same_ops "$SRC/ops" "$1/ops" && { [ ! -f "$CATALOG" ] || cmp -s "$CATALOG" "$1/music_catalog.json"; }; }
REL="$TAG"; n=1
while [ -d "releases/$REL" ] && ! same_release "releases/$REL"; do n=$((n + 1)); REL="$TAG-r$n"; done
echo "== 이전 release: ${prev:-없음(첫 배포)} → 새 release: $REL"
if [ -d "releases/$REL" ]; then
  echo "releases/$REL 이미 있음(내용 같음) — 그대로 다시 배포"
else
  rm -rf "releases/.new-$REL"; mkdir -p "releases/.new-$REL"
  cp "$SRC/compose.yml" "$SRC/Caddyfile" "releases/.new-$REL/"
  if [ -d "$SRC/ops" ]; then cp -r "$SRC/ops" "releases/.new-$REL/ops"; fi   # 운영 설정(#195): 롤백하면 그때 것으로
  if [ -f "$CATALOG" ]; then cp "$CATALOG" "releases/.new-$REL/music_catalog.json"; fi   # #182: 곡 목록도 release마다(롤백하면 그때 곡)
  cp "$REL_JSON" "releases/.new-$REL/release.json"
  mv "releases/.new-$REL" "releases/$REL"   # 다 쓴 뒤에만 이름을 붙임
fi
mkdir -p models

ok=1
apply_release "releases/$REL" && {
  if [ "${SIMULATE_FAILURE:-0}" = 1 ]; then
    echo "== SIMULATE_FAILURE=1: 서비스별 확인을 일부러 실패시킴(자동 복귀 시연)"
    want="__simulated_failure__" check_services || ok=0
  else
    check_services || ok=0
  fi
} || ok=0

if [ "$ok" = 1 ]; then
  set_current_release "releases/$REL"   # 링크 대상은 이름만(Codex #96 P2)
  log_history "deployed $REL"
  echo "== 배포 성공: $REL"
  exit 0
fi

echo "== 배포 실패 → 자동 복귀"
# 관측소 기록(#85, Q118): 자동 복귀 한 번에 model_events 한 행(kind auto_revert, 이전 = 실패한 새 release, 대상 = 돌아간 release).
# record_event는 늘 0을 돌려준다 — 기록이 실패해도 복귀·job 결과는 그대로
why="배포 뒤 서비스별 확인 실패"; [ "${SIMULATE_FAILURE:-0}" = 1 ] && why="자동 복귀 시연(simulate_failure)"
if [ -z "$prev" ]; then
  record_event auto_revert "$REL" none no "$why — 이전 release가 없어 되돌릴 곳 없음(첫 배포)"
  fail "이전 release가 없어 되돌릴 곳이 없음(첫 배포 실패)"
fi
want="$(envget MODEL_VERSION)"; want="${want:-none}"
if apply_release "$prev" && check_services; then
  log_history "failed $REL, reverted to $(basename "$prev")"
  record_event auto_revert "$REL" "$(basename "$prev")" yes "$why → 이전 release로 자동 복귀, 서비스별 확인 통과"
  fail "$REL 배포 실패, $(basename "$prev")로 자동 복귀함"
fi
log_history "failed $REL, revert to $(basename "$prev") ALSO FAILED"
record_event auto_revert "$REL" "$(basename "$prev")" no "$why → 자동 복귀도 실패, 사람이 확인"
fail "자동 복귀도 실패 — 사람이 확인"
