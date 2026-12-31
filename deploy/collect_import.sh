#!/usr/bin/env bash
# 임시 수집기 자료 묶음을 서버 DB에 넣는다 (이슈 #128). self-hosted job(collect-import.yml)만 부른다.
# 릴리스 자산(scripts/collect_bundle.sh가 만든 tar.gz) 받기 → sha256 확인 → 풀기 →
# collector 이미지로 한 번 실행(python -m collector.obs.import_bundle) → observations·labels에 행만 더한다.
# 이미 있는 분은 건너뛰고, 정답은 덮어쓰지 않고 이력으로(collector/obs/import_bundle.py). 다시 돌려도 늘지 않는다.
# 선행 조건: #128이 들어간 v* 태그 배포(실행은 배포된 collector 이미지). 서비스는 바꾸지 않는다(재시작 없음). 입력: 환경 변수 TAG·SHA256·GITHUB_REPOSITORY, 토큰은 표준 입력 첫 줄로만(AGENTS 보안).
set -euo pipefail
IFS= read -r tok || true
SRC="$(cd "$(dirname "$0")" && pwd)"
SRV="${SRV:-/srv/dalmeong}"
# shellcheck source=deploy/lib.sh
. "$SRC/lib.sh"
[[ "${TAG:-}" =~ ^data-[0-9A-Za-z._-]{1,60}$ ]] || fail "태그는 data-로 시작(글자·숫자·._-): ${TAG:-}"
[[ "${SHA256:-}" =~ ^[0-9a-f]{64}$ ]] || fail "sha256은 소문자 16진수 64자"
[[ "${GITHUB_REPOSITORY:-}" =~ ^[0-9A-Za-z._-]+/[0-9A-Za-z._-]+$ ]] || fail "GITHUB_REPOSITORY 없음"
[ -n "$tok" ] || fail "토큰 없음(표준 입력)"
cd "$SRV"
[ -f compose.yml ] || fail "$SRV/compose.yml 없음 — 첫 배포 뒤에 실행"

work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
printf '%s\n' "$tok" | python3 "$SRC/release_asset.py" "$GITHUB_REPOSITORY" "$TAG" "$work/bundle.tar.gz" \
  || fail "릴리스 자산 받기 실패"
echo "$SHA256  $work/bundle.tar.gz" | sha256sum -c --quiet - || fail "sha256이 다름 — 넣지 않음"
mkdir "$work/b"
tar -xzf "$work/bundle.tar.gz" -C "$work/b" --no-same-owner || fail "묶음 풀기 실패"
chmod -R a+rX "$work/b"  # 컨테이너 안 사용자가 읽을 수 있게(읽기 전용으로 붙임)

# 선행 조건(Codex 검토 6492acb ①): 서버에 배포된 collector 이미지로 실행하므로, #128이 들어간 v* 태그가 먼저 배포돼 있어야 한다
# 이미지의 의존성(psycopg 등)은 uv sync로 /app/.venv에만 있다 — 그냥 python(시스템)으로는 못 찾음(compose의 migrate와 같은 실행 파일)
PY=/app/.venv/bin/python
docker compose run --rm --no-deps -T collector "$PY" -c "import collector.obs.import_bundle, psycopg" >/dev/null   || fail "배포된 collector 이미지에서 collector.obs.import_bundle·psycopg를 못 불러옴 — #128이 들어간 v* 태그를 먼저 배포한 뒤 다시 실행"
echo "== DB에 넣기(collector 이미지 한 번 실행, 서비스 재시작 없음)"
rc=0
docker compose run --rm --no-deps -T -v "$work/b:/import:ro" collector \
  "$PY" -m collector.obs.import_bundle /import > "$work/report.md" || rc=$?
cat "$work/report.md"
[ -z "${GITHUB_STEP_SUMMARY:-}" ] || { echo "## 임시 수집기 자료 옮기기 ($TAG)"; cat "$work/report.md"; } >> "$GITHUB_STEP_SUMMARY"
[ "$rc" -eq 0 ] || fail "넣기 끝에 형식 오류가 있음(위 목록, 나머지는 들어감 — 다시 돌려도 중복 없음) 또는 실행 실패(rc=$rc)"
echo "== 끝: 임시 수집기 자료를 DB에 옮김"
