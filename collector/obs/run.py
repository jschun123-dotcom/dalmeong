"""관측·정답 수집 한 회차 (이슈 #19).

한 회차 = 원본 4개(sources.URLS)를 차례로 받아 저장하고, 끝에 collector_runs에 한 행을 쓴다.
- ok = **태양풍 두 원본(plasma·mag)** 을 받아 저장했을 때 TRUE(결정 017 Q51). Kp 원본(SWPC·GFZ)의 실패는
  detail에 기록만 하고 ok를 바꾸지 않는다: 지수 하나가 멈춰도 /health·배포 확인이 막히지 않게.
  어느 원본이 실패해도 나머지는 그래도 저장한다.
  api `/health`의 마지막 수집 성공 시각은 ok = TRUE 행만 본다 → 실패한 회차는 성공 시각을 바꾸지 않는다.
- 조건부 요청: 지난번 받은 판의 ETag/Last-Modified를 보내고, 304(바뀐 것 없음)는 성공으로 본다.
  판 정보는 **저장까지 마친 뒤에만** 기억한다(저장에 실패한 판을 304로 건너뛰지 않게).
  조건부 요청은 **태양풍 두 파일만** 한다(CONDITIONAL). Kp 파일은 "끝난 블록만" 저장하므로, 받을 때 진행 중이던
  블록은 같은 판이라도 나중에 다시 읽어야 한다 → 304로 건너뛰면 그 블록을 영영 놓친다(Codex 검토, PR #53).
  Kp 파일은 작아서(수십 KB) 매번 전부 받고, 같은 값은 저장 단계에서 쌓지 않는다(store.save_labels).
- 주기: **5분마다** 한 회차(결정 017 Q50, INTERVAL_S). 반복 실행은 배포(#22)의 일정이 맡고, 여기는 한 회차만 돈다.
  실패해도 이 회차 안에서 다시 시도하지 않는다:
  NOAA는 실패 시 1분 이상 간격으로 다시 시도하라고 안내한다(NWS 면책 페이지) → 다음 회차가 다시 시도.

실행: `python -m collector.obs <DB 주소>` (DB 주소를 주지 않으면 DATABASE_URL). 한 회차만 돌고 끝난다.
"""

from __future__ import annotations

import json
import logging
import os
import sys
import urllib.error
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from collector.obs import sources, store

log = logging.getLogger(__name__)

USER_AGENT = "dalmeong-collector/0.1"
CONDITIONAL = ("plasma", "mag")  # 조건부 요청(ETag/Last-Modified)을 보내는 원본
REQUIRED = ("plasma", "mag")  # 회차 성공(ok)을 정하는 원본 (결정 017 Q51)
INTERVAL_S = 300  # 회차 간격 5분 (결정 017 Q50) — 배포 일정이 이 값을 쓴다
TIMEOUT_S = 60


@dataclass(frozen=True)
class Response:
    status: int  # 200 또는 304
    body: bytes = b""
    etag: str | None = None
    last_modified: str | None = None


# fetch(url, 지난번 판 정보) → Response. 시험에서는 저장해 둔 파일을 돌려주는 가짜로 바꾼다.
Fetch = Callable[[str, dict], Response]


def http_fetch(url: str, validators: dict) -> Response:
    headers = {"User-Agent": USER_AGENT}
    if validators.get("etag"):
        headers["If-None-Match"] = validators["etag"]
    if validators.get("last_modified"):
        headers["If-Modified-Since"] = validators["last_modified"]
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
            return Response(r.status, r.read(), r.headers.get("ETag"), r.headers.get("Last-Modified"))
    except urllib.error.HTTPError as e:
        if e.code == 304:
            return Response(304)
        raise


class Validators:
    """원본별 지난번 판 정보(ETag/Last-Modified). 파일 하나에 JSON으로. 경로가 없으면 기억하지 않는다."""

    def __init__(self, path: Path | None):
        self.path = path
        self.data: dict[str, dict] = {}
        if path and path.exists():
            try:
                self.data = json.loads(path.read_text())
            except (OSError, ValueError) as e:  # 깨졌으면 조건 없이 다시 받으면 된다
                log.warning("판 정보 파일을 읽지 못함(무시): %s", e)

    def get(self, name: str) -> dict:
        return self.data.get(name, {})

    def remember(self, name: str, r: Response) -> None:
        self.data[name] = {"etag": r.etag, "last_modified": r.last_modified}
        if self.path:
            tmp = self.path.with_suffix(".tmp")
            tmp.write_text(json.dumps(self.data, indent=1))
            tmp.replace(self.path)


def _source_ref(r: Response, fetched_at: datetime) -> str:
    if r.last_modified:
        return f"last-modified:{r.last_modified}"
    if r.etag:
        return f"etag:{r.etag}"
    return f"fetched:{fetched_at.isoformat()}"


def _collect_one(conn, name: str, r: Response, now: datetime) -> str:
    """받은 파일 하나를 읽어 저장하고 결과 한 마디를 돌려준다. 파일이 깨졌으면 ParseError."""
    if name in ("plasma", "mag"):
        added = store.save_observations(conn, sources.parse_solar_wind(name, r.body), now)
        return f"+{added}"
    parse = sources.parse_kp_swpc if name == "kp_swpc" else sources.parse_kp_gfz
    added = store.save_labels(conn, parse(r.body, now), _source_ref(r, now), now)
    return f"+{added}"


def run_once(conn, fetch: Fetch = http_fetch, validators: Validators | None = None,
             clock: Callable[[], datetime] = lambda: datetime.now(UTC)) -> bool:
    """한 회차. 태양풍 두 원본이 성공하면 True. 결과는 collector_runs에 한 행으로 남긴다."""
    validators = validators or Validators(None)
    results = []
    ok = True
    for name, url in sources.URLS.items():
        try:
            r = fetch(url, validators.get(name) if name in CONDITIONAL else {})
            if r.status == 304:
                results.append(f"{name}=304")
                continue
            if r.status != 200 or not r.body:
                raise RuntimeError(f"응답 {r.status}, {len(r.body)}바이트")
            results.append(f"{name}={_collect_one(conn, name, r, clock())}")
            if name in CONDITIONAL:
                validators.remember(name, r)
        except Exception as e:  # 원본 하나의 실패가 다른 원본을 막지 않게
            if name in REQUIRED:
                ok = False
            conn.rollback()
            log.warning("%s 수집 실패: %s", name, e)
            results.append(f"{name}=실패({type(e).__name__}: {str(e)[:120]})")
    detail = " ".join(results)
    store.record_run(conn, clock(), ok, detail)
    log.info("수집 %s: %s", "성공" if ok else "실패", detail)
    return ok


def main(argv: list[str]) -> int:
    from db.migrate import connect

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    target = argv[1] if len(argv) > 1 else os.environ.get("DATABASE_URL")
    if not target:
        print("사용법: python -m collector.obs <sqlite 경로 | postgresql://...> (또는 DATABASE_URL)", file=sys.stderr)
        return 2
    state = os.environ.get("COLLECTOR_STATE_DIR")
    validators = Validators(Path(state) / "obs_validators.json" if state else None)
    conn = connect(target)
    try:
        return 0 if run_once(conn, validators=validators) else 1
    finally:
        conn.close()
