#!/usr/bin/env bash
# 매일 DB 백업 → 비공개 버킷 (이슈 #25, ARCHITECTURE 3·9). self-hosted job(backup.yml)만 부른다.
# 사용: deploy/backup.sh
# 순서: 원본 표별 줄 수 → pg_dump(-Fc) → 원본 줄 수 다시(앞뒤가 같아야 그 사이 바뀐 줄이 없음, 다르면 최대 3번 다시)
#       → 같은 postgres 안의 빈 임시 DB에 되살려 표마다 줄 수 세기 → 원본과 다르면 실패(되살릴 수 있고 빠진 줄이 없는지 매번 확인)
#       → 버킷 backups/에 백업 파일과 줄 수 파일을 올림 → 올리기가 끝난 뒤에만 오래된 백업을 KEEP개만 남기고 지움
# 버킷 접근: 서버 .env의 BUCKET·AWS_DEFAULT_REGION과 aws 명령(#96 deploy.sh와 같은 전제, 결정 017 Q81). 하나라도 없으면 실패한다.
# 보관 개수: 최근 14개(2주, 결정 017 Q80)
set -euo pipefail
SRV="${SRV:-/srv/dalmeong}"
KEEP="${BACKUP_KEEP:-14}"
DB=dalmeong
DB_USER=dalmeong
CHECK_DB=dalmeong_restore_check
cd "$SRV"
fail() { echo "실패: $*" >&2; exit 1; }
[ -f .env ] || fail "$SRV/.env 없음"
envget() { grep -E "^$1=" .env | tail -1 | cut -d= -f2- || true; }
bucket="$(envget BUCKET)"
[ -n "$bucket" ] || fail ".env에 BUCKET 없음 — 사람이 버킷 이름을 넣는다"
region="$(envget AWS_DEFAULT_REGION)"
[ -n "$region" ] || fail ".env에 AWS_DEFAULT_REGION 없음 — 버킷 리전(ap-southeast-2, 결정 017 Q81)"
export AWS_DEFAULT_REGION="$region" # .env는 job 환경에 없으므로 aws 명령에 넘긴다
command -v aws >/dev/null || fail "aws 명령 없음 — 사람이 서버에 AWS CLI를 설치한다"
case "$KEEP" in '' | *[!0-9]* | 0) fail "BACKUP_KEEP은 1 이상의 정수: '$KEEP'" ;; esac

stamp="$(date -u +%Y%m%dT%H%M%SZ)"
name="dalmeong-$stamp"
work="$(mktemp -d)"
pg() { docker compose exec -T postgres "$@"; }
cleanup() { pg dropdb -U "$DB_USER" --if-exists "$CHECK_DB" >/dev/null 2>&1 || true; rm -rf "$work"; }
trap cleanup EXIT

# public 스키마의 모든 표를 이름 순으로. 표 이름을 코드에 적지 않아 표가 늘어도 그대로 센다
count_sql="SELECT table_name, (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM %I.%I', table_schema, table_name), false, true, '')))[1]::text
FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE' ORDER BY table_name"
counts() { pg psql -U "$DB_USER" -d "$1" -v ON_ERROR_STOP=1 -At -F $'\t' -c "$count_sql"; }

echo "== 1. pg_dump ($DB) — 앞뒤 원본 줄 수가 같은 백업만 씀(수집기가 쓰는 중이면 다시)"
ok=""
for try in 1 2 3; do
  counts "$DB" > "$work/source.before.tsv"
  pg pg_dump -U "$DB_USER" -d "$DB" -Fc > "$work/$name.dump"
  counts "$DB" > "$work/source.after.tsv"
  if cmp -s "$work/source.before.tsv" "$work/source.after.tsv"; then ok=1; break; fi
  echo "백업하는 사이 원본 줄 수가 바뀜($try/3) — 다시"
done
[ -n "$ok" ] || fail "백업하는 동안 원본 줄 수가 계속 바뀜(3번) — 원본과 견줄 수 없음"
[ -s "$work/$name.dump" ] || fail "백업 파일이 비어 있음"

echo "== 2. 빈 임시 DB($CHECK_DB)에 되살리기"
pg dropdb -U "$DB_USER" --if-exists "$CHECK_DB"
pg createdb -U "$DB_USER" "$CHECK_DB"
pg pg_restore -U "$DB_USER" -d "$CHECK_DB" --no-owner --exit-on-error < "$work/$name.dump"

echo "== 3. 되살린 DB의 표마다 줄 수 = 원본(백업 때) 줄 수인지 (사람이 복원 확인 때 견줄 기준으로도 올림)"
counts "$CHECK_DB" > "$work/$name.counts.tsv"
cat "$work/$name.counts.tsv"
[ -s "$work/$name.counts.tsv" ] || fail "되살린 DB에 표가 없음"
if ! cmp -s "$work/source.before.tsv" "$work/$name.counts.tsv"; then
  diff "$work/source.before.tsv" "$work/$name.counts.tsv" >&2 || true
  fail "되살린 DB의 줄 수가 원본과 다름(위: < 원본, > 되살린 것) — 버킷에 올리지 않음"
fi

echo "== 4. 버킷에 올리기 (s3://$bucket/backups/)"
aws s3 cp --only-show-errors "$work/$name.dump" "s3://$bucket/backups/$name.dump"
aws s3 cp --only-show-errors "$work/$name.counts.tsv" "s3://$bucket/backups/$name.counts.tsv"
aws s3 ls "s3://$bucket/backups/$name.dump" >/dev/null || fail "올린 백업이 버킷에 보이지 않음"

echo "== 5. 오래된 백업 정리 (최근 $KEEP개만 남김)"
# 목록 조회 실패(권한·통신)는 실패로 — 예전 `|| true`는 이것까지 숨겼음(Codex 검토 1/2).
# 파일이 없을 때는 s3api가 성공하고 "None"을 돌려줌 → 아래 grep이 '해당 파일 없음'만 허용
listing="$(aws s3api list-objects-v2 --bucket "$bucket" --prefix backups/ --query 'Contents[].Key' --output text)" \
  || fail "버킷 backups/ 목록을 읽지 못함(권한·통신) — 오래된 백업을 정리하지 않음"
# 이 스크립트가 만든 이름 형식만 다룬다. 이름에 UTC 시각이 들어 있어 이름 순 = 시간 순
keys="$(printf '%s\n' "$listing" | tr '\t' '\n' | sed 's#^backups/##' | { grep -E '^dalmeong-[0-9]{8}T[0-9]{6}Z\.dump$' || true; } | sort)"
total="$(printf '%s\n' "$keys" | grep -c . || true)"
if [ "$total" -gt "$KEEP" ]; then
  printf '%s\n' "$keys" | head -n "$((total - KEEP))" | while read -r old; do
    base="${old%.dump}"
    echo "지움: $base"
    aws s3 rm --only-show-errors "s3://$bucket/backups/$base.dump"
    aws s3 rm --only-show-errors "s3://$bucket/backups/$base.counts.tsv" || true
  done
fi
echo "== 백업 완료: s3://$bucket/backups/$name.dump ($(wc -c < "$work/$name.dump") bytes, 남은 백업 $((total > KEEP ? KEEP : total))개)"
