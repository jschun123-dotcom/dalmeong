"""히마와리 지구 사진 캐시 (#21, 계약 contracts-1A.md 6절).

한 회차(run_once)에 하는 일:
1. NICT `latest.json`으로 최신 관측 시각을 알아낸다.
2. 이미 가진 사진과 같고 그 파일도 있으면 받지 않는다(원천 사이트에 불필요한 요청을 하지 않음).
3. 2d 타일 4장(550×550)을 받아 1100×1100 JPEG 한 장(품질 95, 색 4:4:4)으로 붙여 `<관측시각>.jpg`로 저장한다(결정 017 Q77, 계약 18절).
4. **그다음** `latest.json`을 임시 파일 + 이름 바꾸기로 교체한다(사진과 메타가 어긋나지 않게).
5. 24시간 지난 사진을 지운다. 단 `latest.json`이 가리키는 사진은 남기고,
   `latest.json`을 읽지 못하면 아무것도 지우지 않는다. 정리 중 오류는 기록만 하고 다음 회차로 넘어간다.
6. 정리 뒤 남은 사진으로 `recent.json`(최근 24시간 매시 정각 사진 + 지금 사진, 계약 10절)을 교체한다.
(적외선 구름은 `earth_ir.py`, 계약 11절 — `main()`이 같은 회차에 돌린다.)

받기에 실패하면 1~4에서 멈추고 기존 사진·`latest.json`을 그대로 둔다(마지막 사진 유지).
네트워크 함수(fetch)를 인자로 받아서, 테스트는 샘플 응답으로 돌린다.
"""

import io
import json
import logging
import os
import re
import time
import urllib.request
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

from PIL import Image

log = logging.getLogger("collector.earth_image")

NICT_BASE = "https://himawari8.nict.go.jp/img/D531106"
LATEST_URL = f"{NICT_BASE}/latest.json"
TILES = 2  # 2d = 가로·세로 2장씩
TILE_PX = 550
IMAGE_PX = TILES * TILE_PX  # 1100
URL_PREFIX = "/images/earth/"  # caddy가 주는 주소 (계약 6절)
RETENTION = timedelta(hours=24)  # ARCHITECTURE 10절
RECENT_WINDOW = timedelta(hours=24)  # recent.json이 덮는 시간 (계약 10절)
INTERVAL_S = 600  # 10분마다

# 파일 이름 = 관측 시각(UTC). 예: 20261124T055000Z.jpg (계약 18절: PNG → JPEG)
NAME_FORMAT = "%Y%m%dT%H%M%SZ"
NAME_RE = re.compile(r"^\d{8}T\d{6}Z\.jpg$")
# JPEG 품질 95·색 4:4:4: 실제 사진에서 PSNR 약 41 dB(눈으로 차이 없음), 1.88 MB → 0.63 MB (Q77, 지구 화질은 줄이지 않음)
JPEG_QUALITY = 95

Fetch = Callable[[str], bytes]


def valid_name(name: str, pattern: re.Pattern = NAME_RE) -> bool:
    """이름 규칙에 맞고 날짜로 읽히는가. 규칙만 맞고 없는 날짜(예: 20261301T000000Z.jpg)인 파일 하나 때문에
    정리·목록 전체가 매 회차 실패하지 않게, 그런 파일은 이름 규칙 밖처럼 건너뛴다."""
    if not pattern.match(name):
        return False
    try:
        datetime.strptime(name[:16], NAME_FORMAT)
    except ValueError:
        return False
    return True


def iso_z(t: datetime) -> str:
    return t.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def parse_nict_latest(raw: bytes) -> datetime:
    """NICT `latest.json`의 `date`("2026-11-19 00:40:00", UTC)를 읽는다. 형식이 다르면 ValueError."""
    data = json.loads(raw)
    if not isinstance(data, dict) or not isinstance(data.get("date"), str):
        raise ValueError("NICT latest.json에 date 문자열이 없음")
    return datetime.strptime(data["date"], "%Y-%m-%d %H:%M:%S").replace(tzinfo=UTC)


def tile_urls(observed_at: datetime) -> list[tuple[int, int, str]]:
    """(열 x, 행 y, 주소) 4개. 주소 형식: /2d/550/YYYY/MM/DD/HHMMSS_x_y.png"""
    day = observed_at.strftime("%Y/%m/%d")
    hms = observed_at.strftime("%H%M%S")
    return [
        (x, y, f"{NICT_BASE}/{TILES}d/{TILE_PX}/{day}/{hms}_{x}_{y}.png")
        for y in range(TILES)
        for x in range(TILES)
    ]


def join_tiles(tiles: dict[tuple[int, int], bytes]) -> bytes:
    """타일 4장을 1100×1100 JPEG로 붙인다. 타일이 550×550 그림이 아니면 ValueError."""
    canvas = Image.new("RGB", (IMAGE_PX, IMAGE_PX))
    for (x, y), raw in tiles.items():
        with Image.open(io.BytesIO(raw)) as tile:
            if tile.size != (TILE_PX, TILE_PX):
                raise ValueError(f"타일 {x}_{y} 크기가 {tile.size}")
            canvas.paste(tile.convert("RGB"), (x * TILE_PX, y * TILE_PX))
    out = io.BytesIO()
    canvas.save(out, format="JPEG", quality=JPEG_QUALITY, subsampling=0, optimize=True)
    return out.getvalue()


def image_name(observed_at: datetime) -> str:
    return observed_at.strftime(NAME_FORMAT) + ".jpg"


def build_meta(observed_at: datetime, fetched_at: datetime) -> dict:
    """계약 6절 `latest.json` 형식. 출처·크레딧·가공 문구는 JMA 이용 조건(satellite_terms 1-1·1-3) 그대로."""
    return {
        "schema": 1,
        "satellite": "Himawari-9",
        "product": "True Color Reproduction",
        "observed_at": iso_z(observed_at),
        "fetched_at": iso_z(fetched_at),
        "image": URL_PREFIX + image_name(observed_at),
        **_credit_fields(),
    }


def _credit_fields() -> dict:
    """`latest.json`·`recent.json`이 같이 쓰는 크기·출처·가공 필드."""
    return {
        "width": IMAGE_PX,
        "height": IMAGE_PX,
        "source": {
            "name": "Meteorological Satellite Center of JMA",
            "url": "https://www.data.jma.go.jp/mscweb/data/himawari/",
            "via": "NICT himawari8.nict.go.jp",
        },
        "credit": "JMA, NOAA/NESDIS, CSU/CIRA",
        "edited": True,
        "edits": ["tiles joined", "resized", "mapped onto a 3D sphere"],
    }


def write_atomic(path: Path, data: bytes) -> None:
    """임시 파일에 다 쓴 뒤 이름 바꾸기 → caddy가 반쯤 쓴 파일을 주는 일이 없다."""
    tmp = path.with_name(path.name + ".tmp")
    try:
        tmp.write_bytes(data)
        os.replace(tmp, path)
    except BaseException:
        tmp.unlink(missing_ok=True)  # 실패하면 반쯤 쓴 임시 파일을 남기지 않는다(기존 파일은 그대로)
        raise


def read_latest_image(image_dir: Path) -> str | None:
    """지금 `latest.json`이 가리키는 사진 파일 이름. 없거나 깨졌으면 None."""
    try:
        meta = json.loads((image_dir / "latest.json").read_bytes())
        image = meta["image"]
    except (OSError, ValueError, TypeError, KeyError):
        return None
    if not isinstance(image, str) or not image.startswith(URL_PREFIX):
        return None
    name = image.removeprefix(URL_PREFIX)
    return name if valid_name(name) else None


def cleanup(image_dir: Path, now: datetime) -> list[str]:
    """관측 후 24시간 넘은 사진을 지우고 지운 이름을 돌려준다.
    `latest.json`이 가리키는 사진은 나이와 관계없이 남긴다. `latest.json`을 못 읽으면 아무것도 지우지 않는다."""
    keep = read_latest_image(image_dir)
    if keep is None:
        log.warning("latest.json을 읽지 못해 이번 회차 정리를 건너뜀")
        return []
    removed = []
    for path in sorted(image_dir.iterdir()):
        if not valid_name(path.name) or path.name == keep:
            continue
        observed = datetime.strptime(path.stem, NAME_FORMAT).replace(tzinfo=UTC)
        if now - observed > RETENTION:
            try:
                path.unlink()
            except OSError:
                log.exception("오래된 사진 %s 삭제 실패 — 다음 회차에 다시 시도", path.name)
                continue
            removed.append(path.name)
    return removed


def observed_of(name: str) -> datetime:
    return datetime.strptime(name[:16], NAME_FORMAT).replace(tzinfo=UTC)


def select_recent(names: list[str], newest: str) -> list[str]:
    """계약 10절 고르기(#43 결정 018 Q137로 10분 칸): 기준(newest)과 그보다 24시간 이내(경계 포함)의 10분 칸(분이 10의 배수·초 00) 사진
    + 기준 사진.
    기준보다 새 것·이름 규칙 밖은 뺀다. 오래된 순, 마지막 = 기준. 기준이 목록에 없으면 빈 목록."""
    if newest not in names:
        return []
    base = observed_of(newest)
    picked = {newest}
    for name in names:
        if not valid_name(name):
            continue
        t = observed_of(name)
        if t.minute % 10 == 0 and t.second == 0 and base - RECENT_WINDOW <= t <= base:
            picked.add(name)
    return sorted(picked, key=observed_of)


def build_recent(image_dir: Path, now: datetime) -> dict | None:
    """폴더에 실제로 있는 사진으로 `recent.json` 내용을 만든다. `latest.json`을 못 읽으면 None(건드리지 않음)."""
    newest = read_latest_image(image_dir)
    if newest is None:
        return None
    names = [p.name for p in image_dir.iterdir() if p.is_file()]
    return {
        "schema": 1,
        "satellite": "Himawari-9",
        "product": "True Color Reproduction",
        "generated_at": iso_z(now),
        "window_hours": int(RECENT_WINDOW / timedelta(hours=1)),
        "frames": [
            {"observed_at": iso_z(observed_of(n)), "image": URL_PREFIX + n} for n in select_recent(names, newest)
        ],
        **_credit_fields(),
    }


def write_recent(image_dir: Path, now: datetime) -> bool:
    """`recent.json`을 교체한다. `latest.json`을 못 읽어 건너뛰면 False."""
    recent = build_recent(image_dir, now)
    if recent is None:
        log.warning("latest.json을 읽지 못해 이번 회차 recent.json을 건너뜀")
        return False
    write_atomic(image_dir / "recent.json", json.dumps(recent, ensure_ascii=False).encode())
    return True


def run_once(fetch: Fetch, image_dir: Path, now: datetime) -> str:
    """한 회차. 결과: "updated"(새 사진) / "unchanged"(이미 최신) / "failed"(받기 실패, 기존 유지)."""
    image_dir.mkdir(parents=True, exist_ok=True)
    try:
        observed_at = parse_nict_latest(fetch(LATEST_URL))
        name = image_name(observed_at)
        # 메타가 같은 사진을 가리키고 그 파일도 있어야 "이미 최신". 사진만 없어졌으면 다시 받는다
        if read_latest_image(image_dir) == name and (image_dir / name).is_file():
            result = "unchanged"
        else:
            tiles = {(x, y): fetch(url) for x, y, url in tile_urls(observed_at)}
            write_atomic(image_dir / name, join_tiles(tiles))
            meta = build_meta(observed_at, now)
            write_atomic(image_dir / "latest.json", json.dumps(meta, ensure_ascii=False).encode())
            result = "updated"
    except Exception:
        log.exception("지구 사진 받기 실패 — 마지막 사진 유지")
        result = "failed"
    try:
        cleanup(image_dir, now)
    except Exception:
        # 정리 실패가 반복 수집을 멈추지 않게 한다. 사진·latest.json은 이미 위에서 끝남.
        log.exception("오래된 사진 정리 실패 — 다음 회차로 넘어감")
    try:
        # 정리 다음에 써야 지운 사진이 목록에 남지 않는다(계약 10절). 받기 실패 회차에도 쓴다
        write_recent(image_dir, now)
    except Exception:
        log.exception("recent.json 쓰기 실패 — 지난 목록 유지, 다음 회차로 넘어감")
    return result


def http_fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "dalmeong-collector"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def main() -> None:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    from collector import earth_ir  # 순환 import 피하기(earth_ir가 이 모듈의 도구를 씀)

    image_dir = Path(os.environ.get("EARTH_IMAGE_DIR", "/images/earth"))
    while True:
        result = run_once(http_fetch, image_dir, datetime.now(UTC))
        log.info("지구 사진 회차: %s", result)
        # 적외선 구름(계약 11절)은 같은 회차에 따로 받는다 — 한쪽 실패가 다른 쪽을 막지 않음
        ir_result = earth_ir.run_once(http_fetch, image_dir / "ir", datetime.now(UTC))
        log.info("적외선 구름 회차: %s", ir_result)
        time.sleep(INTERVAL_S)


if __name__ == "__main__":
    main()
