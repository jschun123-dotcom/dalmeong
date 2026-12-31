#!/usr/bin/env bash
# 임시 수집기(euclid ~/mp5-collect) 자료 묶음 만들기 (이슈 #128). euclid에서 한 번 실행한다(AWS·서버 키 없이).
# 태양풍·Kp 원본 네 폴더만 받은 그대로(gzip) 담고, 깨진 gzip은 빼고 알린다. 사진(히마와리·SDO)은 넣지 않는다.
# 서버 DB에 넣는 것은 collect-import 워크플로(main 대상 수동 실행, self-hosted)가 한다 — 여기서는 서버에 접속하지 않는다.
#
# 사용: scripts/collect_bundle.sh [자료 폴더(기본 ~/mp5-collect/data)] [--upload <릴리스 태그 data-…>]
#   --upload: GitHub 사전 릴리스(prerelease)를 만들어 묶음을 자산으로 올린다(gh 로그인 필요). 태그는 data-로 시작(v*가 아니라 배포가 돌지 않음)
# 끝에 워크플로 입력(tag·sha256)을 출력한다.
set -euo pipefail
data="$HOME/mp5-collect/data"; tag=""
while [ $# -gt 0 ]; do
  case "$1" in
    --upload) tag="${2:?--upload 뒤에 태그}"; shift 2 ;;
    *) data="$1"; shift ;;
  esac
done
[ -z "$tag" ] || [[ "$tag" =~ ^data-[0-9A-Za-z._-]{1,60}$ ]] || { echo "태그는 data-로 시작(글자·숫자·._-): $tag" >&2; exit 1; }
repo="$(cd "$(dirname "$0")/.." && pwd)"  # 업로드(gh)는 저장소 폴더에서 해야 한다 — 아래에서 자료 폴더로 옮겨 가므로 먼저 기억
dirs=(swpc/rtsw_wind_1m swpc/rtsw_mag_1m swpc/noaa_planetary_k_index gfz/kp_ap_nowcast)
cd "$data"
for d in "${dirs[@]}"; do [ -d "$d" ] || { echo "폴더 없음: $data/$d" >&2; exit 1; }; done

work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
find "${dirs[@]}" -type f -name '*.gz' | LC_ALL=C sort > "$work/all"
: > "$work/ok"
while IFS= read -r f; do
  if gzip -t "$f" 2>/dev/null; then echo "$f" >> "$work/ok"; else echo "깨진 gzip이라 뺌: $f" >&2; fi
done < "$work/all"
out="$PWD/../mp5-collect-$(date -u +%Y%m%dT%H%MZ).tar.gz"
tar -czf "$out" -T "$work/ok"
if command -v sha256sum >/dev/null; then sha="$(sha256sum "$out" | cut -d' ' -f1)"; else sha="$(shasum -a 256 "$out" | cut -d' ' -f1)"; fi

echo "== 묶음: $out ($(du -h "$out" | cut -f1))"
for d in "${dirs[@]}"; do
  n="$(grep -c "^$d/" "$work/ok" || true)"
  first="$(grep "^$d/" "$work/ok" | head -1 | xargs -n1 basename 2>/dev/null || true)"
  last="$(grep "^$d/" "$work/ok" | tail -1 | xargs -n1 basename 2>/dev/null || true)"
  echo "   $d: 파일 ${n}개 ($first ~ $last)"
done
echo "   뺀 파일: $(( $(wc -l < "$work/all") - $(wc -l < "$work/ok") ))개"

if [ -n "$tag" ]; then
  (cd "$repo" && gh release create "$tag" "$out" --prerelease --target main --title "임시 수집기 자료 묶음 (#128)" \
    --notes "euclid ~/mp5-collect 태양풍·Kp 원본. sha256: $sha — collect-import 워크플로가 받아 DB에 넣음(#128)")
  echo "== 올림: 릴리스 $tag"
fi
echo "== 워크플로 입력: tag=${tag:-<올린 릴리스 태그>} sha256=$sha"
