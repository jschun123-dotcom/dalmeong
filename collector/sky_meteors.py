"""유성 기록 캐시 (#207, 계약 `docs/contracts-1A.md` 26절). 수집기 사진 바퀴가 6시간마다 부른다.

Global Meteor Network(GMN) 일일 궤적 파일(`traj_summary_latest_daily.txt`, 6시간마다 갱신, CC BY 4.0)에서
시각·시작/끝 위경도·높이·밝기만 뽑아, 이전 파일과 합쳐 최근 KEEP 시간치를 `/images/sky/meteors.json`으로 둔다.
화면은 화면 시각(지난 약 59시간)이 기록의 시각을 지날 때 지구 원판 위에 짧은 빛 줄로 그린다.
기록은 관측 뒤 약 14시간 안에 올라오므로(조사 문서 1절) 가장 최근 몇 시간은 비어 있다(사실 — 지어내지 않음).
열 위치는 파일 머리글의 열 이름으로 찾는다(열이 늘어도 깨지지 않게).
"""

from __future__ import annotations

import json
import logging
import math
import urllib.request
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

from collector.earth_image import iso_z, write_atomic

log = logging.getLogger(__name__)

URL = "https://globalmeteornetwork.org/data/traj_summary_data/daily/traj_summary_latest_daily.txt"
FILE = "meteors.json"
CREDIT = {"source": "Global Meteor Network (GMN) trajectory summary", "link": "https://globalmeteornetwork.org/data/",
          "license": "CC BY 4.0"}
KEEP = timedelta(hours=72)  # 화면 한 바퀴(약 59시간) + 기록이 늦게 올라오는 몫
COLUMNS = {"lat0": "LatBeg", "lon0": "LonBeg", "h0": "HtBeg", "lat1": "LatEnd", "lon1": "LonEnd", "h1": "HtEnd", "mag": "Peak"}
FIELDS = ["id", "t", "lat0", "lon0", "h0", "lat1", "lon1", "h1", "mag"]  # 파일 한 줄 = 이 순서의 배열(크기를 줄이려고)

Fetch = Callable[[str], bytes]


class BadData(ValueError):
    """받은 것이 기대한 모양이 아님."""


def parse_gmn(text: str) -> list[list]:
    """GMN 궤적 요약 → [[id, t(ISO Z), lat0, lon0, h0, lat1, lon1, h1, mag], …]. 머리글이 없으면 BadData, 이상한 줄은 건너뜀."""
    head = next((ln for ln in text.splitlines() if ln.startswith("#") and "LatBeg" in ln), None)
    if head is None:
        raise BadData("머리글(LatBeg)이 없음 — GMN 파일이 아님")
    names = [c.strip().lstrip("#").strip() for c in head.split(";")]
    try:
        idx = {k: names.index(v) for k, v in COLUMNS.items()}
    except ValueError:
        raise BadData(f"열 이름이 없음: {set(COLUMNS.values()) - set(names)}") from None
    out = []
    for line in text.splitlines():
        if not line or line.startswith("#"):
            continue
        c = [x.strip() for x in line.split(";")]
        if len(c) <= max(idx.values()):
            continue
        try:
            t = datetime.strptime(c[2][:19], "%Y-%m-%d %H:%M:%S").replace(tzinfo=UTC)
            v = {k: float(c[i]) for k, i in idx.items()}
        except ValueError:
            continue
        if not all(math.isfinite(x) for x in v.values()):
            continue
        if not (-90 <= v["lat0"] <= 90 and -90 <= v["lat1"] <= 90 and 0 < v["h1"] <= v["h0"] < 300):
            continue
        lon0, lon1 = ((v["lon0"] + 180) % 360) - 180, ((v["lon1"] + 180) % 360) - 180
        out.append([c[0], iso_z(t), round(v["lat0"], 3), round(lon0, 3), round(v["h0"], 1),
                    round(v["lat1"], 3), round(lon1, 3), round(v["h1"], 1), round(v["mag"], 1)])
    return out


def _old_rows(path: Path) -> list[list]:
    try:
        body = json.loads(path.read_text(encoding="utf-8"))
        rows = body["meteors"]
        return [r for r in rows if isinstance(r, list) and len(r) == len(FIELDS)] if body.get("fields") == FIELDS else []
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return []


def run_once(fetch: Fetch, sky_dir: Path, now: datetime) -> str:
    """한 번 받기. 결과: updated / bad(받기 실패·GMN 파일이 아님·기록 0건 — 기존 파일 그대로)."""
    try:
        new = parse_gmn(fetch(URL).decode("utf-8", errors="replace"))
    except (BadData, OSError) as e:
        log.warning("GMN 유성 파일을 못 읽어 기존 파일 유지: %s", e)
        return "bad"
    if not new:
        return "bad"
    path = Path(sky_dir) / FILE
    cutoff = iso_z(now - KEEP)
    merged = {r[0]: r for r in _old_rows(path)}
    merged.update({r[0]: r for r in new})  # 같은 궤적 id면 새 값
    rows = sorted((r for r in merged.values() if cutoff <= r[1] <= iso_z(now)), key=lambda r: r[1])
    body = {"fetched_at": iso_z(now), "fields": FIELDS, "meteors": rows, **CREDIT}
    path.parent.mkdir(parents=True, exist_ok=True)
    write_atomic(path, json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    return "updated"


def http_fetch(url: str) -> bytes:  # pragma: no cover — 실제 네트워크
    req = urllib.request.Request(url, headers={"User-Agent": "dalmeong-collector"})
    with urllib.request.urlopen(req, timeout=60) as resp:
        return resp.read()
