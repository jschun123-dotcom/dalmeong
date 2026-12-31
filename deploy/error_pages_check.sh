#!/usr/bin/env bash
# 오류 페이지 확인(#196): 진짜 caddy로 경로마다 상태 코드·본문을 본다. stack_check.sh가 묶음을 띄운 뒤 부른다(CI 전용 묶음).
# 사용: deploy/error_pages_check.sh <주소>   (이 폴더의 compose 묶음이 떠 있어야 함 — web을 잠깐 멈췄다 다시 띄움)
set -euo pipefail
cd "$(dirname "$0")"
BASE=$1
tmp=$(mktemp -d)
fake=""
trap 'rm -rf "$tmp"; [ -z "$fake" ] || docker rm -f "$fake" >/dev/null 2>&1 || true' EXIT

# $1 경로, $2 기대 상태 코드, $3 기대 표식(404·50x) 또는 "none"(오류 페이지가 아니어야 함)
#   또는 "short"(프로그램 주소의 오류: HTML 없이 짧은 글자만 — 64바이트 이하, '<' 없음)
expect() {
  local code
  code=$(curl -s -o "$tmp/body" -w '%{http_code}' "$BASE$1")
  [ "$code" = "$2" ] || { echo "오류 페이지: $1 → $code (기대 $2)" >&2; return 1; }
  if [ "$3" = none ]; then
    if grep -q 'data-dalmeong-error' "$tmp/body"; then echo "오류 페이지: $1 에 HTML 오류 페이지가 붙음" >&2; return 1; fi
  elif [ "$3" = short ]; then
    if [ "$(wc -c <"$tmp/body")" -gt 64 ] || grep -q '<' "$tmp/body"; then
      echo "오류 페이지: $1 은 짧은 글자여야 함: $(head -c 120 "$tmp/body")" >&2; return 1
    fi
  else
    grep -q "data-dalmeong-error=\"$3\"" "$tmp/body" || { echo "오류 페이지: $1 에 $3 페이지가 없음" >&2; return 1; }
  fi
  echo "오류 페이지: $1 → $code ($3)"
}

# 받은 본문을 페이지 스크립트째 돌려(가짜 DOM, errors/page_sim.mjs) 화면에 보일 제목·번호를 확인(Codex b056ae2 지적 3)
# $1 기대 제목, $2 기대 번호
says() {
  local got want
  got=$(node errors/page_sim.mjs "$tmp/body")
  want=$(python3 -c 'import json,sys; print(json.dumps({"h1": sys.argv[1], "code": sys.argv[2]}, ensure_ascii=False, separators=(",", ":")))' "$1" "$2")
  [ "$got" = "$want" ] || { echo "오류 페이지 문구: $got (기대 $want)" >&2; return 1; }
  echo "오류 페이지 문구: $got"
}
# 가짜 web: 상태 코드 $1만 답하는 caddy를 같은 망에 'web' 이름으로 띄우고, 앞단이 그 코드를 줄 때까지 기다림(Codex 9aab7f2 지적 1)
fake_web() {
  [ -z "$fake" ] || docker rm -f "$fake" >/dev/null
  fake=$(docker run -d --rm --network "$net" --network-alias web caddy:2.10-alpine \
    caddy respond --listen :8080 --status "$1" "busy")
  for _ in $(seq 1 20); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/")" = "$1" ] && break; sleep 1; done
}

expect /no-such-page 404 404            # 화면에 없는 주소 → 길 잃은 우주인
expect /a/b/c.html 404 404
expect /api/no-such 404 none            # api의 404는 그대로(JSON)
expect /images/no-such.jpg 404 short    # 사진 없음은 상태 코드와 짧은 글자만(화면 코드가 판단)
expect /predict 404 none                # 내부 전용 차단은 그대로
expect / 200 none
expect /oops/wait 200 50x                # 기다리기 페이지 미리보기(#312 ⑬): 같은 페이지를 200으로, 자동 복귀 끔
grep -q 'data-preview="1"' "$tmp/body" || { echo "오류 페이지: 미리보기 표시가 없음(#312 ⑬)" >&2; exit 1; }
says "잠시 숨을 고르는 중이에요" 503

docker compose stop web >/dev/null
expect / 502 50x                        # web이 멈춰도 caddy가 가진 페이지
grep -q 'data-status="502"' "$tmp/body" || { echo "오류 페이지: 502 상태 코드가 페이지에 안 들어감(#240)" >&2; exit 1; }
says "잠시 숨을 고르는 중이에요" 502
# 배포 중 표시(#240, Codex b056ae2 지적 1): 배포 스크립트(lib.sh mark_deploying)처럼 state/deploying을 두면 caddy가 읽어 새 버전 준비 문구
touch state/deploying
expect / 502 50x
grep -q 'data-deploying="1"' "$tmp/body" || { echo "오류 페이지: 배포 중 표시를 caddy가 못 읽음(#240)" >&2; exit 1; }
says "새 버전을 준비하고 있어요" 502
expect /api/no-such 404 none            # 배포 중 표시는 오류 페이지에만
rm -f state/deploying
expect / 502 50x
grep -q 'data-deploying=""' "$tmp/body" || { echo "오류 페이지: 표시를 지운 뒤에도 배포 중으로 나옴(#240)" >&2; exit 1; }
says "잠시 숨을 고르는 중이에요" 502
expect /observatory.html 502 50x
expect /api/health 200 none             # api는 그대로

# web이 HTTP 503을 직접 돌려줄 때도 같은 상태 코드로 기다리기 페이지(Codex 9aab7f2 지적 1):
# 503만 답하는 가짜 web(caddy respond)을 같은 망에 'web' 이름으로 잠깐 띄운다
net=$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$(docker compose ps -q caddy)" | awk '{print $1}')
fake_web 503
expect / 503 50x                        # 상태 코드는 web이 준 503 그대로, 본문은 기다리기 페이지
grep -q 'data-status="503"' "$tmp/body" || { echo "오류 페이지: 503 상태 코드가 페이지에 안 들어감(#240)" >&2; exit 1; }
says "잠시 숨을 고르는 중이에요" 503
expect /api/health 200 none
# 그 밖의 오류(#240, Codex b056ae2 지적 3): 500은 '살펴보는 중' + 번호, 504는 숨 고르기
fake_web 500
expect / 500 50x
says "문제를 살펴보고 있어요" 500
fake_web 504
expect / 504 50x
says "잠시 숨을 고르는 중이에요" 504
docker rm -f "$fake" >/dev/null; fake=""

docker compose start web >/dev/null
for _ in $(seq 1 30); do [ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/")" = 200 ] && break; sleep 1; done
expect / 200 none                       # 다시 뜨면 원래 화면(50x 페이지가 이걸 보고 돌아감)

# api·room이 멈추면(연결 실패 502) 프로그램 주소는 HTML 없이 짧은 글자와 상태 코드만, 화면은 그대로(Codex 6d3bed1 지적 1)
docker compose stop api room >/dev/null
expect /api/health 502 short
expect /api/forecast 502 short
expect /room/health 502 short
expect / 200 none
docker compose start api room >/dev/null
for _ in $(seq 1 60); do
  [ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/health")" = 200 ] \
    && [ "$(curl -s -o /dev/null -w '%{http_code}' "$BASE/room/health")" = 200 ] && break
  sleep 1
done
expect /api/health 200 none
expect /room/health 200 none
