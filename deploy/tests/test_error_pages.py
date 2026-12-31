"""오류 페이지 계약 테스트 (#196). 실제 caddy로 경로·상태 코드를 보는 것은 CI의 deploy/stack_check.sh.

규칙: 페이지는 외부 파일·글꼴 없이 한 파일, Caddyfile 안 heredoc이 deploy/errors/*.html과 같음,
Caddy가 본문을 바꾸지 않게 `{`는 늘 공백이나 `}`가 뒤따름(`{path}`·`{$ENV}` 같은 자리 표시자로 읽히지 않게),
화면 주소에만 HTML, /api·/room·/images는 상태 코드만, 화면(web)의 404도 오류 페이지로.
"""

import re
import sys
from pathlib import Path

import pytest

DEPLOY = Path(__file__).resolve().parents[1]
ERRORS = DEPLOY / "errors"
sys.path.insert(0, str(ERRORS))
import build  # noqa: E402

PAGES = {"404": ERRORS / "404.html", "50x": ERRORS / "50x.html"}
CADDY = (DEPLOY / "Caddyfile").read_text(encoding="utf-8")


def block(name: str) -> str:
    """Caddyfile에서 `name {`로 시작하는 블록(괄호 짝 맞춤, heredoc 안은 build가 넣은 그대로)"""
    i = CADDY.index(name + " {")
    depth = 0
    for j in range(i, len(CADDY)):
        depth += {"{": 1, "}": -1}.get(CADDY[j], 0)
        if depth == 0 and CADDY[j] == "}":
            return CADDY[i : j + 1]
    raise AssertionError(name)


def test_caddyfile_has_same_pages_as_html_files():
    assert build.build(CADDY) == CADDY, "python deploy/errors/build.py 를 돌려 Caddyfile에 넣기"


@pytest.mark.parametrize("kind", PAGES)
def test_page_is_one_file_without_outside_files(kind):
    html = PAGES[kind].read_text(encoding="utf-8")
    assert f'data-dalmeong-error="{kind}"' in html
    assert len(html.encode()) < 16_000
    low = html.lower()
    for bad in ["<link", "@import", "@font-face", "url(", "http://", "https://", "<img", "<iframe"]:
        assert bad not in low, bad
    for attr in re.findall(r'\b(?:src|href)\s*=\s*"([^"]*)"', html):
        assert attr in ("/", "#g"), attr  # 첫 화면으로 가는 링크·같은 파일 안 그림만
    assert html.count("<h1>") == 1  # 글자 적게(결정 011)
    assert "prefers-reduced-motion" in html


@pytest.mark.parametrize("kind", PAGES)
def test_braces_never_look_like_caddy_placeholders(kind):
    html = PAGES[kind].read_text(encoding="utf-8")
    assert "{$" not in html
    if kind == "50x":  # #240: 일부러 넣은 자리 표시자 둘만(상태 코드 → 오류별 문구, 배포 중 표시)
        for ph in ("{err.status_code}", "{vars.deploying}"):
            assert html.count(ph) == 1, ph
            html = html.replace(ph, "")
    assert not re.search(r"\{[^\s}]", html), re.search(r".{20}\{[^\s}].{20}", html)


def test_404_page_links_home_and_has_small_play():
    html = PAGES["404"].read_text(encoding="utf-8")
    assert 'href="/"' in html and "pointermove" in html and '"click"' in html


def test_50x_page_comes_back_when_page_and_api_answer():
    html = PAGES["50x"].read_text(encoding="utf-8")
    assert "ask(location.href)" in html and 'ask("/api/health")' in html and "location.reload()" in html
    assert "Math.min(wait * 1.5, 30000)" in html  # 5초에서 30초까지 천천히
    # Codex 6d3bed1 지적 2: 5xx가 아니면(404 포함) 복구된 것 — 없는 주소였으면 다시 불러와 404 페이지로
    assert "function recovered(code) { return code > 0 && code < 500; }" in html


def test_web_404_becomes_error_and_predict_still_blocked_first():
    proxy = block("reverse_proxy web:8080")
    assert "@missing status 404" in proxy
    assert re.search(r"handle_response @missing \{\s*error 404\s*\}", proxy)
    assert CADDY.index("respond @predict 404") < CADDY.index("handle_path /api/*") < CADDY.index("reverse_proxy web:8080")


def test_web_5xx_keeps_status_and_becomes_waiting_page():
    """Codex 9aab7f2 지적 1: web이 5xx를 직접 돌려줘도 같은 상태 코드로 handle_errors 5xx(기다리기 페이지)에."""
    proxy = block("reverse_proxy web:8080")
    assert "@down status 5xx" in proxy
    assert re.search(r'handle_response @down \{\s*error "[^"]*" \{rp\.status_code\}\s*\}', proxy)


def test_50x_page_gives_up_on_hung_requests_and_keeps_checking():
    """Codex 9aab7f2 지적 2: 요청마다 시간 제한, 중간에 실패해도 다음 확인 예약(동작은 web/src/error-page-50x.test.js가 돌려 봄)."""
    html = PAGES["50x"].read_text(encoding="utf-8")
    assert "AbortController" in html and "Promise.race" in html and "LIMIT = 8000" in html
    assert "}, again);" in html


@pytest.mark.parametrize(("name", "marker", "status"), [("handle_errors 404", "NOTFOUND", "404"),
                                                       ("handle_errors 5xx", "WAITING", "{err.status_code}")])
def test_error_pages_only_for_page_addresses(name, marker, status):
    b = block(name)
    assert "@page not vars program 1" in b  # 접두를 지우기 전에 붙인 표시로 판단(Codex 6d3bed1 지적 1)
    assert 'header @page Content-Type "text/html; charset=utf-8"' in b
    assert f"respond @page <<{marker}" in b
    assert re.search(rf"^\s*{marker} {re.escape(status)}$", b, re.M)
    last = b.rstrip("}").rstrip().splitlines()[-1].strip()  # 나머지(프로그램) 주소: 짧은 글자 + 같은 상태 코드
    assert re.fullmatch(rf'respond "[a-z ]{{1,32}}" {re.escape(status)}', last), last


def test_program_addresses_marked_before_prefix_is_stripped():
    """Codex 6d3bed1 지적 1: handle_path가 /api·/room·/images 접두를 지우기 전에 프로그램 주소 표시를 붙인다."""
    route = block("route")
    assert "@program path /api/* /room/* /images/*" in route
    assert route.index("vars @program program 1") < route.index("handle_path /api/*")


def test_handle_errors_are_outside_route():
    route = block("route")
    assert "handle_errors" not in route
    assert CADDY.index("handle_errors 404") > CADDY.index(route) + len(route)


def test_50x_page_knows_status_code_and_has_astronaut_play():
    """#240: caddy가 상태 코드를 <html data-status>에 넣고, 페이지가 오류별 한 줄을 고름. 우주인은 톡 둥실·끌면 천천히(점수 없음)."""
    html = PAGES["50x"].read_text(encoding="utf-8")
    assert '<html lang="ko" data-dalmeong-error="50x" data-status="{err.status_code}" data-deploying="{vars.deploying}">' in html
    assert "잠시 숨을 고르는 중이에요" in html and "문제를 살펴보고 있어요" in html and "새 버전을 준비하고 있어요" in html
    assert '"pointerdown"' in html and '"pointerup"' in html and 'body.classList.add("up")' in html
    for bad in ["score", "점수:"]:
        assert bad not in html


def test_deploying_marker_is_read_by_caddy():
    """#240(Codex b056ae2 지적 1): 배포가 묶음을 바꾸는 동안 둔 state/deploying을 caddy가 읽어 {vars.deploying} = 1."""
    errors5 = CADDY[CADDY.index("handle_errors 5xx") :]
    assert "root /srv/state" in errors5 and "try_files /deploying" in errors5
    assert "vars @deploying deploying 1" in errors5
    compose = (DEPLOY / "compose.yml").read_text(encoding="utf-8")
    assert "- ./state:/srv/state:ro" in compose
    # 배포 스크립트가 표시를 실제로 만들고 지우는지는 deploy/tests/test_deploy.py가 apply_release를 돌려 확인(Codex bf89e63 지적 2)


def test_waiting_preview_is_same_page_with_fixed_status_and_no_auto_return():
    """#312 ⑬(사람 11/24 04시 '시연에서 이 페이지를 보여 주고 싶다'): /oops/wait가 기다리기 페이지를 200으로.
    본문 = 50x.html에서 caddy 자리(상태·배포 중)만 503·0으로 고정 + data-preview, 자동 복귀는 끔(늘 200이라 곧바로 다시 불러오므로)."""
    b = block("handle /oops/wait")
    assert re.search(r"^\s*PREVIEW 200$", b, re.M)
    assert 'header Content-Type "text/html; charset=utf-8"' in b and 'header Cache-Control "no-store"' in b
    body = b[b.index("<<PREVIEW") + len("<<PREVIEW") : b.rindex("PREVIEW 200")]
    lines = [line.strip() for line in body.strip().split("\n")]
    want = build.preview_html().rstrip("\n").split("\n")
    assert lines == [w.strip() for w in want]  # 50x.html과 자리 셋만 다름
    page = "\n".join(lines)
    assert '<html lang="ko" data-dalmeong-error="50x" data-status="503" data-deploying="0" data-preview="1">' in page
    assert "{err." not in page and "{vars." not in page  # 오류 처리 밖이라 caddy 자리 표시자를 쓰지 않음
    src = PAGES["50x"].read_text(encoding="utf-8")
    assert 'if (!(root && root.getAttribute("data-preview") === "1")) setTimeout(check, wait);' in src
    assert src.count("setTimeout(check, wait);") == 2  # again() 안 한 번 + 첫 확인(미리보기면 건너뜀) 한 번


def test_waiting_preview_is_inside_route_before_web():
    """미리보기는 화면(web)으로 넘기기 전에 caddy가 직접 답함 — web이 멈춰도 보이고, 실제 5xx 처리(handle_errors)는 그대로."""
    route = block("route")
    assert "handle /oops/wait {" in route
    assert route.index("handle /oops/wait {") < route.index("reverse_proxy web:8080")
    assert "handle_errors 5xx" in CADDY and "<<WAITING" in block("handle_errors 5xx")
    check = (DEPLOY / "error_pages_check.sh").read_text(encoding="utf-8")
    assert "expect /oops/wait 200 50x" in check and 'says "잠시 숨을 고르는 중이에요" 503' in check
