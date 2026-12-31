"""릴리스의 tar.gz 자산 하나를 받는다 (이슈 #128, deploy/collect_import.sh가 부름). 표준 라이브러리만(서버 python3).

사용: printf '%s\\n' "$TOKEN" | python3 deploy/release_asset.py <owner/repo> <태그> <저장 경로>
토큰은 표준 입력 첫 줄로만 받는다(AGENTS 보안). tar.gz 자산이 정확히 하나가 아니면 실패(어느 것을 넣을지 모호하지 않게).
"""

from __future__ import annotations

import json
import shutil
import sys
import urllib.request


def pick_asset(release: dict) -> dict:
    assets = [a for a in release.get("assets", []) if a.get("name", "").endswith(".tar.gz")]
    if len(assets) != 1:
        raise SystemExit(f"tar.gz 자산이 하나가 아님: {[a.get('name') for a in assets]}")
    return assets[0]


def main(argv: list[str]) -> int:
    repo, tag, out = argv[1:4]
    tok = sys.stdin.readline().strip()

    def req(url: str, accept: str):
        headers = {"Authorization": f"Bearer {tok}", "Accept": accept, "X-GitHub-Api-Version": "2022-11-28"}
        return urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60)

    with req(f"https://api.github.com/repos/{repo}/releases/tags/{tag}", "application/vnd.github+json") as r:
        asset = pick_asset(json.load(r))
    with req(asset["url"], "application/octet-stream") as r, open(out, "wb") as f:
        shutil.copyfileobj(r, f, 1 << 20)
    print(f"받음: {asset['name']} ({asset['size']} B)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
