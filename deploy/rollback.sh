#!/usr/bin/env bash
# 서버에서 되돌리기 한 번 (이슈 #24, 필수 ⑤, ARCHITECTURE 5-4·6-3). self-hosted job(rollback.yml)만 부른다.
# 사용: deploy/rollback.sh image <v*태그>          이전 release의 이미지 digest·compose 사본으로 되돌림
#       deploy/rollback.sh model <모델 버전>        버킷 models/<버전>/으로 모델만 되돌림(5-4와 같은 절차)
#       deploy/rollback.sh reconcile [모델 버전]    어긋난 .env·api·current.json을 다시 맞춤(기본: current.json)
# DB·볼륨은 되돌리지 않는다(추가만 하는 마이그레이션, ARCH 6-3). 재시도 없음: 실패하면 원래대로 돌리고 실패로 끝남.
set -euo pipefail
MODE="${1:?모드: image | model | reconcile}"
TARGET="${2:-}"
SRC="$(cd "$(dirname "$0")" && pwd)"
SRV="${SRV:-/srv/dalmeong}"
# shellcheck source=deploy/lib.sh
. "$SRC/lib.sh"
cd "$SRV"
[ -f .env ] || fail "$SRV/.env 없음"
[ -z "$TARGET" ] || name_ok "$TARGET" || fail "대상 이름이 이상함: $TARGET"

# ---------- 프로그램(이미지) 되돌리기 ----------
rollback_image() {
  local dir="releases/$TARGET" prev
  [ -f "$dir/release.json" ] && [ -f "$dir/compose.yml" ] && [ -f "$dir/Caddyfile" ] \
    || fail "$dir 기록 없음(release.json·compose.yml·Caddyfile) — 이 서버에 배포된 적 있는 태그만"
  echo "== 상태 일치 검사"; state_check
  prev="$(current_release)"
  echo "== 지금 release: ${prev:-없음} → 되돌릴 release: $TARGET"
  # check_services(smoke.sh)는 image 모드에서도 내부 /predict·room 연결을 확인한다(#94, Codex P2)
  if apply_release "$dir" && check_services && verify_release "$dir"; then
    set_current_release "$dir"
    log_history "rollback image ${prev:+$(basename "$prev") }-> $TARGET"
    echo "== 이미지 되돌리기 성공: $TARGET"
    return 0
  fi
  echo "== 되돌리기 실패 → 원래 release로 복귀"
  [ -n "$prev" ] || fail "원래 release 기록이 없음 — 사람이 확인"
  # 복귀도 digest·compose를 다시 확인한다(Codex P2): 잘못된 이미지가 돌고 있으면 '돌아옴'이라 하지 않음
  if apply_release "$prev" && check_services && verify_release "$prev"; then
    log_history "rollback image -> $TARGET failed, back to $(basename "$prev")"
    fail "$TARGET로 되돌리기 실패, $(basename "$prev")로 돌아옴"
  fi
  log_history "rollback image -> $TARGET failed, back to $(basename "$prev") ALSO FAILED"
  fail "원래 release로 복귀도 실패 — 사람이 확인"
}

# 모델 바꾸기(fetch_model·switch_model 등)는 lib.sh로 옮김 — 승격(promote.sh, #23)과 같은 절차를 쓴다
BY="rollback:$MODE"  # current.json의 by·기록 이름

# 관측소 기록(#85): 끝날 때 성공·실패 모두 model_events 한 행. kind = rollback(image·model) | reconcile.
# 이전·대상은 모델 버전, image 모드만 release 이름(v* 태그). 기록 실패는 결과를 바꾸지 않음
case "$MODE" in
  image) ev_kind=rollback; ev_from="$(current_release)"; ev_from="${ev_from##*/}"
         ev_ok="이미지 되돌리기: 서비스별 확인·digest 일치" ;;
  model) ev_kind=rollback; ev_from="$(envget MODEL_VERSION)"; ev_ok="모델 되돌리기: /health·/predict·서비스 확인" ;;
  *) ev_kind=reconcile; ev_from="$(envget MODEL_VERSION)"; ev_ok="어긋난 상태를 맞춤: 세 값 일치" ;;
esac
ev_from="${ev_from:-none}"; ev_to="${TARGET:-(current.json)}"
trap 'rc=$?; if [ "$rc" = 0 ]; then record_event "$ev_kind" "$ev_from" "$ev_to" yes "$ev_ok";
      else record_event "$ev_kind" "$ev_from" "$ev_to" no "${FAIL_MSG:-되돌리기 실패(종료 코드 $rc)}"; fi' EXIT

case "$MODE" in
  image)
    [ -n "$TARGET" ] || fail "image 모드는 되돌릴 v* 태그가 필요"
    rollback_image ;;
  model)
    [ -n "$TARGET" ] && [ "$TARGET" != none ] || fail "model 모드는 되돌릴 모델 버전이 필요"
    echo "== 상태 일치 검사(어긋나 있으면 reconcile 먼저)"; state_check
    switch_model "$TARGET" ;;
  reconcile)
    echo "== 지금 상태(어긋나 있어도 진행)"
    pointer="$(bucket_pointer)" || fail "current.json을 확인할 수 없어 맞추지 않음"
    echo ".env=$(envget MODEL_VERSION) 실행 중=$(running_model || echo '(확인 실패)') current.json=$pointer"
    target="${TARGET:-$pointer}"
    ev_to="$target"
    [ "$target" != none ] || [ "$pointer" = none ] || fail "current.json($pointer)이 있으면 none으로 맞추지 않음"
    switch_model "$target" ;;
  *) fail "모드는 image | model | reconcile: $MODE" ;;
esac
