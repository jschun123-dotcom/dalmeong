"""오류 페이지 두 장을 Caddyfile 안(heredoc)에 넣는다 (#196).

왜 Caddyfile 안에: 배포·롤백은 서버에 compose.yml·Caddyfile 두 파일만 옮기고 release마다 사본을 남긴다(deploy.sh·lib.sh).
페이지를 Caddyfile 안에 두면 배포 스크립트를 바꾸지 않아도 앞단 caddy가 페이지를 직접 가진다 → web 컨테이너가 멈춰도 보이고,
롤백하면 그 release의 페이지로 함께 돌아간다.

고치는 곳은 이 폴더의 404.html·50x.html(브라우저로 바로 열어 볼 수 있음). 고친 뒤:
    python deploy/errors/build.py          # Caddyfile의 <<NOTFOUND ~ NOTFOUND, <<WAITING ~ WAITING, <<PREVIEW ~ PREVIEW 사이를 바꿈
    python deploy/errors/build.py --check  # 같은지만 확인(테스트가 부름)
표준 라이브러리만 쓴다.
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
CADDYFILE = HERE.parent / "Caddyfile"
PAGES = {"NOTFOUND": HERE / "404.html", "WAITING": HERE / "50x.html"}

# 기다리기 페이지 미리보기(#312 ⑬, 사람 11/24 04시 '시연에서 이 페이지를 보여 주고 싶다'): /oops/wait가 같은 HTML을 200으로.
# caddy가 채우던 자리(상태 코드·배포 중)는 503·0으로 고정하고, data-preview="1"이면 페이지가 자동 복귀를 하지 않음
PREVIEW_ATTRS = ('data-status="{err.status_code}" data-deploying="{vars.deploying}"',
                 'data-status="503" data-deploying="0" data-preview="1"')


def preview_html() -> str:
    html = PAGES["WAITING"].read_text(encoding="utf-8")
    old, new = PREVIEW_ATTRS
    if html.count(old) != 1:
        raise SystemExit("50x.html의 <html data-status·data-deploying 자리가 하나가 아님")
    return html.replace(old, new)


def embed(caddyfile: str, marker: str, html: str) -> str:
    """`<<MARKER` 줄 다음부터 닫는 `MARKER` 줄 앞까지를 html로 바꾼다. 각 줄 앞에 닫는 줄의 들여쓰기를 붙인다
    (Caddy heredoc은 닫는 줄의 들여쓰기만큼을 모든 줄에서 떼어 낸다)."""
    pat = re.compile(rf"(<<{marker}\n)(.*?)(^([ \t]*){marker}\b)", re.S | re.M)
    m = pat.search(caddyfile)
    if not m:
        raise SystemExit(f"Caddyfile에 <<{marker} ... {marker} 가 없음")
    indent = m.group(4)
    body = "".join(indent + line + "\n" for line in html.rstrip("\n").split("\n"))
    return caddyfile[: m.start(2)] + body + caddyfile[m.start(3) :]


def build(caddyfile: str) -> str:
    for marker, path in PAGES.items():
        caddyfile = embed(caddyfile, marker, path.read_text(encoding="utf-8"))
    return embed(caddyfile, "PREVIEW", preview_html())


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--check", action="store_true", help="바꾸지 않고 같은지만 확인")
    args = ap.parse_args(argv)
    now = CADDYFILE.read_text(encoding="utf-8")
    new = build(now)
    if args.check:
        if new != now:
            print("Caddyfile 안의 오류 페이지가 deploy/errors/*.html과 다름 — python deploy/errors/build.py", file=sys.stderr)
            return 1
        return 0
    CADDYFILE.write_bytes(new.encode("utf-8"))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
