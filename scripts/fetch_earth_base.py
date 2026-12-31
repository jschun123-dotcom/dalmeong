"""지구 바탕 지도(월별 낮 12장 + 밤 불빛 1장)를 한 번 받아 저장소에 둔다 (#187, 사람 결정 Q114·최종 사양 결정 018, 계약 20-3절).

- 낮 쪽 땅·바다 색: NASA Blue Marble Next Generation **2004년 1~12월 월별** 구름 없는 합성(MODIS, 사람 11/21: 계절별로).
  NASA Earth Observatory의 원본(5400×2700, 'bmng-base' = 지형 음영·해저 지형을 넣지 않은 판)을 NASA 이미지 서버가
  2048×1024로 줄여 준 것을 받는다. GIBS의 BlueMarble_NextGeneration 층은 시간 축이 없어(어느 달인지 미확인) 쓰지 않는다.
- 밤 쪽 도시 불빛: NASA Black Marble(VIIRS, 2016년 합성, NASA GIBS WMS). 더 최근 연간판(VNP46A4)은 Earthdata 토큰이
  필요해 사람이 계정·토큰을 만든 뒤(조사 #187 2-0절).
모두 2048×1024 등장방형(경도 −180~180 왼→오, 위도 90~−90 위→아래) JPEG. 키·계정 없음.
이용 조건: NASA 자료는 표시가 없으면 자유 이용, NASA 출처 표기 요청, 보증 암시 금지.
**과거 합성**이라 "지금"이 아니다 — 화면 출처 패널에 그대로 밝힌다(base.json).

    python scripts/fetch_earth_base.py            # web/public/earth/base/에 jpg 13장 + base.json
표준 라이브러리만 쓴다.
"""

from __future__ import annotations

import argparse
import json
import struct
import urllib.parse
import urllib.request
from pathlib import Path

WMS = "https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi"
BMNG = "https://assets.science.nasa.gov/dynamicimage/assets/science/esd/eo/images/bmng/bmng-base"
BMNG_PAGE = "https://science.nasa.gov/earth/earth-observatory/blue-marble-next-generation/base-map/"
WIDTH, HEIGHT = 2048, 1024
MONTHS = ["january", "february", "march", "april", "may", "june",
          "july", "august", "september", "october", "november", "december"]


def wms_url(layer: str, time: str | None) -> str:
    q = {"SERVICE": "WMS", "REQUEST": "GetMap", "VERSION": "1.3.0", "LAYERS": layer, "STYLES": "",
         "CRS": "EPSG:4326", "BBOX": "-90,-180,90,180", "WIDTH": str(WIDTH), "HEIGHT": str(HEIGHT), "FORMAT": "image/jpeg"}
    if time:
        q["TIME"] = time
    return f"{WMS}?{urllib.parse.urlencode(q)}"


def bmng_url(month: int) -> str:
    """month 1~12 → 2004년 그달 Blue Marble NG(구름 없음) 2048×1024"""
    name = f"world.2004{month:02d}.3x5400x2700.jpg"
    return f"{BMNG}/{MONTHS[month - 1]}/{name}?" + urllib.parse.urlencode({"w": WIDTH, "h": HEIGHT, "fit": "clip"})


def jpeg_size(data: bytes) -> tuple[int, int] | None:
    """JPEG의 SOF 표지에서 (너비, 높이). JPEG가 아니거나 못 찾으면 None."""
    if data[:3] != b"\xff\xd8\xff":
        return None
    i = 2
    while i + 9 < len(data):
        if data[i] != 0xFF:
            return None
        marker = data[i + 1]
        if marker == 0xFF:  # 채움 바이트
            i += 1
            continue
        seg = struct.unpack(">H", data[i + 2 : i + 4])[0]
        if 0xC0 <= marker <= 0xCF and marker not in (0xC4, 0xC8, 0xCC):
            h, w = struct.unpack(">HH", data[i + 5 : i + 9])
            return w, h
        i += 2 + seg
    return None


def targets() -> list[dict]:
    out = [{"name": f"blue-marble-{m:02d}.jpg", "url": bmng_url(m), "month": m, "layer": "BMNG base (no topography/bathymetry)",
            "time": f"2004-{m:02d}", "role": "day side land and ocean color",
            "source": "NASA Blue Marble Next Generation (MODIS, 2004 monthly cloud-free composite), NASA Earth Observatory / Reto Stöckli",
            "via": "NASA Earth Observatory (assets.science.nasa.gov, resized by server)", "page": BMNG_PAGE}
           for m in range(1, 13)]
    out.append({"name": "black-marble.jpg", "url": wms_url("VIIRS_Black_Marble", "2016-01-01"), "month": None,
                "layer": "VIIRS_Black_Marble", "time": "2016-01-01", "role": "night side city lights",
                "source": "NASA Black Marble (Suomi NPP VIIRS, 2016 composite)", "via": "NASA GIBS WMS", "page": None})
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--out", default=str(Path(__file__).resolve().parents[1] / "web" / "public" / "earth" / "base"))
    args = ap.parse_args(argv)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    meta = {"schema": 2, "width": WIDTH, "height": HEIGHT,
            "projection": "equirectangular, lon -180..180 left to right, lat 90..-90 top to bottom", "maps": []}
    for t in targets():
        req = urllib.request.Request(t["url"], headers={"User-Agent": "dalmeong-tools"})
        with urllib.request.urlopen(req, timeout=120) as resp:  # noqa: S310 (고정된 https 주소)
            data = resp.read()
        if jpeg_size(data) != (WIDTH, HEIGHT):
            raise SystemExit(f"{t['name']}: {WIDTH}×{HEIGHT} JPEG가 아님 — 크기 {jpeg_size(data)}, 앞부분 {data[:80]!r}")
        (out / t["name"]).write_bytes(data)
        meta["maps"].append({"file": f"/earth/base/{t['name']}", "month": t["month"], "layer": t["layer"], "time": t["time"],
                             "role": t["role"], "source": t["source"], "via": t["via"], "page": t["page"]})
        print(f"{t['name']}: {len(data) // 1024} KB")
    meta["credit"] = "NASA Earth Observatory Blue Marble Next Generation (Reto Stöckli) / NASA Black Marble via NASA GIBS (ESDIS)"
    meta["note"] = ("past composites (2004 monthly / 2016), not live; pick the day map by the month of the screen time; "
                    "clouds come from /images/earth/global/ (live)")
    (out / "base.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
