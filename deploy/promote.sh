#!/usr/bin/env bash
# 서버에서 모델 승격 한 번 (이슈 #23, 필수 ④, ARCHITECTURE 5-4). self-hosted job(model.yml promote)만 부른다.
# 사용: deploy/promote.sh <후보 폴더> <게이트에서 비교한 운영 모델 버전 | none(bootstrap)>
#   후보 폴더 = train job 아티팩트: model.onnx, model.json(해시·parity.api_image), result.json(outcome=promotable)
# 순서(5-4): ① 상태 일치 검사 + current.json이 게이트에서 비교한 운영 모델과 같은지
#              + parity를 한 api 이미지가 지금 서버 api 이미지(실행 중 release의 digest)와 같은지 → ② 이전 상태 기록
#            → ③ 버킷 models/<버전>/에 올림(해시 확인) → .env MODEL_VERSION → api 재시작 → /health·/predict·서비스별 확인
#            → ④ current.json 갱신. 실패하면 .env를 되돌리고 api 재시작, job 실패(switch_model, lib.sh — 롤백과 같은 절차)
# 재시도 없음.
set -euo pipefail
CAND_IN="${1:?후보 폴더}"
EXPECT="${2:?게이트에서 비교한 운영 모델 버전(첫 모델이면 none)}"
SRC="$(cd "$(dirname "$0")" && pwd)"
SRV="${SRV:-/srv/dalmeong}"
# shellcheck source=deploy/lib.sh
. "$SRC/lib.sh"
CAND="$(cd "$CAND_IN" && pwd)"
cd "$SRV"
[ -f .env ] || fail "$SRV/.env 없음"
[ "$EXPECT" = none ] || name_ok "$EXPECT" || fail "운영 모델 버전 이름이 이상함: $EXPECT"
BY=promote  # current.json의 by(contracts-1A 16절: "promote"). 첫 승격(bootstrap)도 같은 값, 구분은 history.log의 before=none
# 관측소 기록(#85): 끝날 때 성공·실패 모두 model_events 한 행(실패 이유 = fail 문구). 기록 실패는 결과를 바꾸지 않음
ev_from="$(envget MODEL_VERSION)"; ev_from="${ev_from:-none}"; ev_to="(후보 확인 전)"
trap 'rc=$?; if [ "$rc" = 0 ]; then record_event promote "$ev_from" "$ev_to" yes "게이트·parity 통과, /health·/predict·서비스 확인";
      else record_event promote "$ev_from" "$ev_to" no "${FAIL_MSG:-승격 실패(종료 코드 $rc)}"; fi' EXIT

# ---------- 후보 확인(아무것도 바꾸기 전) ----------
[ -f "$CAND/model.onnx" ] && [ -f "$CAND/model.json" ] && [ -f "$CAND/result.json" ] \
  || fail "후보 폴더에 model.onnx·model.json·result.json이 없음"
outcome="$(relget "$CAND/result.json" outcome)" || fail "result.json을 읽지 못함"
[ "$outcome" = promotable ] || fail "후보 결과가 promotable이 아님($outcome) — 승격 안 함"
v="$(relget "$CAND/model.json" version)" || fail "model.json을 읽지 못함"
name_ok "$v" && [ "$v" != none ] || fail "후보 버전 이름이 이상함: $v"
ev_to="$v"
model_hash_ok "$CAND" "$v" || fail "후보 model.onnx 해시가 model.json과 다름 — 게이트·parity를 통과한 그 파일이 아님"

# ---------- ① 상태 일치 + current.json 재확인 ----------
echo "== 상태 일치 검사"; state_check
[ "$pointer" = "$EXPECT" ] || fail "current.json($pointer)이 게이트에서 비교한 운영 모델($EXPECT)과 다름 — 그사이 바뀜, 승격 안 함"
[ "$running" != "(api 없음)" ] || fail "api가 아직 없음 — 첫 v* 태그 배포 뒤에 승격(ARCH 5-5 ①)"
[ "$v" != "$want" ] || fail "후보 버전($v)이 이미 운영 중"
# parity를 통과한 api 이미지 = 지금 서버 api 이미지일 때만(학습 중에 태그 배포로 바뀌었으면 검증 안 된 조합, Codex 4456862 P1)
tested="$(python3 -c 'import json,sys; print((json.load(open(sys.argv[1])).get("parity") or {}).get("api_image") or "")' "$CAND/model.json")" \
  || fail "model.json에서 parity api 이미지를 읽지 못함"
[ -n "$tested" ] || fail "model.json에 parity를 한 api 이미지가 없음 — 실제 이미지 parity를 거친 후보만 승격"
rel="$(current_release)"
[ -n "$rel" ] && [ -f "$rel/release.json" ] || fail "실행 중 release 기록이 없음 — api 이미지를 확인할 수 없음"
serving="$(relget "$rel/release.json" api)" || fail "$rel/release.json에서 api 이미지를 읽지 못함"
[ "$tested" = "$serving" ] || fail "이미지 바뀜 — 다시 실행: parity는 $tested, 지금 서버 api는 $serving($(basename "$rel"))"
echo "api 이미지 일치(parity = 지금 서버): $serving"

# ---------- ② 이전 상태 기록 ----------
echo "== 이전 상태: .env=$want 실행 중=$running current.json=$pointer → 후보 $v"
log_history "$BY start $v (before .env=$want running=$running current.json=$pointer)"

# ---------- ③ 버킷에 올림 ----------
b="$(envget BUCKET)"
if aws s3 cp "s3://$b/models/$v/model.json" - >/dev/null 2>&1; then
  fail "버킷에 models/$v/가 이미 있음 — 같은 버전을 덮어쓰지 않음"
fi
echo "== 버킷 models/$v/ 올리기"
aws s3 cp - "s3://$b/models/$v/model.onnx" --only-show-errors < "$CAND/model.onnx" || fail "model.onnx 올리기 실패"
aws s3 cp - "s3://$b/models/$v/model.json" --only-show-errors < "$CAND/model.json" || fail "model.json 올리기 실패"
# 학습 자료(live·평가·분할 명세)는 승격과 상관없이 record job(model_record.sh)이 datasets/<버전>/에 남긴다

# ---------- ③④ 서버 전환 → 확인 → current.json (실패하면 되돌림) ----------
# fetch_model이 버킷에서 다시 받아 해시를 한 번 더 확인한다(올린 그 파일인지)
switch_model "$v"
echo "== 승격 성공: ${EXPECT} → $v"
