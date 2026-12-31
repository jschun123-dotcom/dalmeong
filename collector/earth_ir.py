"""히마와리 적외선 구름 사진 캐시 (#21·#43, 결정 016, 계약 contracts-1A.md 11절).

지구 타임랩스는 낮밤(지금 실사 사진)을 고정하고 그 위에 구름만 10분 간격으로 흐르게 겹친다.
밤에도 구름이 보여야 해서 밴드 13(10.4 µm 적외 창, 옛 MTSAT IR1을 잇는 밴드)을 쓴다.

한 회차(run_once)에 하는 일:
1. NICT `FULL_24h/latest.json`으로 최신 관측 시각을 알아낸다.
2. 그 시각 파일이 이미 있으면 받지 않는다.
3. B13 2d 타일 4장(흰색 + 투명도)을 받아 **투명도 채널만** 1100×1100 흑백 JPEG로 붙여 `ir/<관측시각>.jpg`로 저장.
4. 24시간 지난 사진을 지운다(폴더의 가장 최근 사진 한 장은 남김).
5. 남은 사진으로 `ir/recent.json`(최근 24시간 전부, 10분 간격)을 교체한다.

받기에 실패하면 3에서 멈추고 기존 파일을 그대로 둔다. 4·5는 받기 실패 회차에도 돈다.
"""

import io
import json
import logging
import re
from datetime import UTC, datetime, timedelta
from pathlib import Path

from PIL import Image

from collector.earth_image import (
    NAME_FORMAT,
    TILE_PX,
    TILES,
    Fetch,
    iso_z,
    valid_name,
    parse_nict_latest,
    write_atomic,
)

log = logging.getLogger("collector.earth_ir")

IR_BASE = "https://himawari8.nict.go.jp/img/FULL_24h"
IR_LATEST_URL = f"{IR_BASE}/latest.json"
BAND = 13
IMAGE_PX = TILES * TILE_PX  # 1100, 실사(6절)와 같은 2d 격자
JPEG_QUALITY = 80
URL_PREFIX = "/images/earth/ir/"
RETENTION = timedelta(hours=24)
WINDOW = timedelta(hours=24)
INTERVAL_MIN = 10

NAME_RE = re.compile(r"^\d{8}T\d{6}Z\.jpg$")


def image_name(observed_at: datetime) -> str:
    return observed_at.strftime(NAME_FORMAT) + ".jpg"


def observed_of(name: str) -> datetime:
    return datetime.strptime(name.removesuffix(".jpg"), NAME_FORMAT).replace(tzinfo=UTC)


def tile_urls(observed_at: datetime) -> list[tuple[int, int, str]]:
    """(열 x, 행 y, 주소) 4개. 주소 형식: /B13/2d/550/YYYY/MM/DD/HHMMSS_x_y.png"""
    day = observed_at.strftime("%Y/%m/%d")
    hms = observed_at.strftime("%H%M%S")
    return [
        (x, y, f"{IR_BASE}/B{BAND}/{TILES}d/{TILE_PX}/{day}/{hms}_{x}_{y}.png")
        for y in range(TILES)
        for x in range(TILES)
    ]


def join_alpha(tiles: dict[tuple[int, int], bytes]) -> bytes:
    """타일 4장의 투명도 채널을 1100×1100 흑백 JPEG로 붙인다.
    타일이 550×550이 아니거나 투명도 채널이 없으면(원천 형식이 바뀜) ValueError — 밝기를 지어내지 않는다."""
    canvas = Image.new("L", (IMAGE_PX, IMAGE_PX))
    for (x, y), raw in tiles.items():
        with Image.open(io.BytesIO(raw)) as tile:
            if tile.size != (TILE_PX, TILE_PX):
                raise ValueError(f"타일 {x}_{y} 크기가 {tile.size}")
            if "A" not in tile.getbands():
                raise ValueError(f"타일 {x}_{y}에 투명도 채널이 없음({tile.mode})")
            canvas.paste(tile.getchannel("A"), (x * TILE_PX, y * TILE_PX))
    out = io.BytesIO()
    canvas.save(out, format="JPEG", quality=JPEG_QUALITY, optimize=True)  # optimize: 화질 그대로 크기만 줄임(Q77)
    return out.getvalue()


def _names(ir_dir: Path) -> list[str]:
    return sorted(p.name for p in ir_dir.iterdir() if p.is_file() and valid_name(p.name, NAME_RE))


def cleanup(ir_dir: Path, now: datetime) -> list[str]:
    """관측 후 24시간 넘은 사진을 지우고 지운 이름을 돌려준다. 가장 최근 사진 한 장은 남긴다."""
    names = _names(ir_dir)
    if not names:
        return []
    newest = max(names, key=observed_of)
    removed = []
    for name in names:
        if name == newest or now - observed_of(name) <= RETENTION:
            continue
        try:
            (ir_dir / name).unlink()
        except OSError:
            log.exception("오래된 적외선 사진 %s 삭제 실패 — 다음 회차에 다시 시도", name)
            continue
        removed.append(name)
    return removed


def select_recent(names: list[str]) -> list[str]:
    """계약 11절 고르기: 기준(가장 최근) − 24시간(포함) ~ 기준의 모든 사진, 오래된 순."""
    valid = [n for n in names if valid_name(n, NAME_RE)]
    if not valid:
        return []
    base = max(observed_of(n) for n in valid)
    return sorted({n for n in valid if base - WINDOW <= observed_of(n)}, key=observed_of)


def build_recent(ir_dir: Path, now: datetime) -> dict:
    return {
        "schema": 1,
        "satellite": "Himawari-9",
        "product": "Infrared Band 13 (10.4 µm)",
        "band": BAND,
        "generated_at": iso_z(now),
        "window_hours": int(WINDOW / timedelta(hours=1)),
        "interval_minutes": INTERVAL_MIN,
        "frames": [
            {"observed_at": iso_z(observed_of(n)), "image": URL_PREFIX + n} for n in select_recent(_names(ir_dir))
        ],
        "width": IMAGE_PX,
        "height": IMAGE_PX,
        "pixel": "grayscale, brighter = colder cloud top",
        "source": {
            "name": "Meteorological Satellite Center of JMA",
            "url": "https://www.data.jma.go.jp/mscweb/data/himawari/",
            "via": "NICT himawari8.nict.go.jp",
        },
        "credit": "JMA",
        "edited": True,
        "edits": [
            "tiles joined",
            "layer opacity taken as grayscale",
            "resized",
            "overlaid on true color image",
            "mapped onto a 3D sphere",
        ],
    }


def run_once(fetch: Fetch, ir_dir: Path, now: datetime) -> str:
    """한 회차. 결과: "updated"(새 사진) / "unchanged"(이미 있음) / "failed"(받기 실패, 기존 유지)."""
    ir_dir.mkdir(parents=True, exist_ok=True)
    try:
        observed_at = parse_nict_latest(fetch(IR_LATEST_URL))
        name = image_name(observed_at)
        if (ir_dir / name).is_file():
            result = "unchanged"
        else:
            tiles = {(x, y): fetch(url) for x, y, url in tile_urls(observed_at)}
            write_atomic(ir_dir / name, join_alpha(tiles))
            result = "updated"
    except Exception:
        log.exception("적외선 구름 사진 받기 실패 — 기존 사진 유지")
        result = "failed"
    try:
        cleanup(ir_dir, now)
    except Exception:
        log.exception("오래된 적외선 사진 정리 실패 — 다음 회차로 넘어감")
    try:
        write_atomic(ir_dir / "recent.json", json.dumps(build_recent(ir_dir, now), ensure_ascii=False).encode())
    except Exception:
        log.exception("ir/recent.json 쓰기 실패 — 지난 목록 유지")
    return result
