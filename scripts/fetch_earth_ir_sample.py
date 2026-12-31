"""지구 적외선 구름 샘플 받기 (#43, 결정 016, 계약 11절과 같은 원천·같은 픽셀 뜻).

수집기 목록(/images/earth/ir/recent.json)이 없을 때(개발 서버, 수집기 장애) 화면이 대신 돌리는 저장소 샘플.
지금 샘플 사진(EARTH_SAMPLE, 2026-11-18 03:00 UTC)에서 끝나는 24시간, 10분 간격 145장.
저장소 크기를 줄이려고 1d(550px 타일 1장)를 받는다 — 실시간 수집기는 2d(1100px).

NICT 히마와리 밴드 13(10.4 µm) 타일은 흰색 + 투명도이고 투명도가 구름 밝기 → 투명도만 흑백 JPEG로 저장.

실행: uv run --with pillow python scripts/fetch_earth_ir_sample.py
"""

import io
import json
import time
import urllib.error
import urllib.request
from datetime import UTC, datetime, timedelta
from pathlib import Path

from PIL import Image

END = datetime(2026, 11, 18, 3, 0, tzinfo=UTC)  # = web/src/sources.js EARTH_SAMPLE.observedAtUtc
STEP = timedelta(minutes=10)
COUNT = 24 * 6 + 1
QUALITY = 75
OUT = Path(__file__).resolve().parent.parent / "web" / "public" / "earth" / "ir"
BASE = "https://himawari8.nict.go.jp/img/FULL_24h/B13/1d/550"


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "dalmeong-sample"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    frames = []
    for k in range(COUNT):
        t = END - STEP * (COUNT - 1 - k)
        name = t.strftime("%Y%m%dT%H%M%SZ") + ".jpg"
        path = OUT / name
        if not path.exists():
            try:
                raw = fetch(f"{BASE}/{t:%Y/%m/%d}/{t:%H%M%S}_0_0.png")
            except urllib.error.HTTPError as e:
                # 히마와리는 매일 02:40·14:40 UTC에 전구 관측을 쉰다 → 그 장은 비워 둔다(지어내지 않음)
                print(f"{name}: 없음({e.code}) — 건너뜀")
                continue
            with Image.open(io.BytesIO(raw)) as tile:
                if tile.size != (550, 550) or "A" not in tile.getbands():
                    raise SystemExit(f"{name}: 형식이 다름 {tile.mode} {tile.size}")
                tile.getchannel("A").save(path, format="JPEG", quality=QUALITY)
            time.sleep(0.3)  # 원천에 부담 주지 않게
        frames.append({"url": f"/earth/ir/{name}", "observedAtUtc": t.strftime("%Y-%m-%dT%H:%M:%SZ")})
    meta = {
        "satellite": "Himawari-9",
        "product": "Infrared Band 13 (10.4 µm)",
        "band": 13,
        "px": 550,
        "source": "JMA",
        "provider": "NICT himawari8.nict.go.jp (FULL_24h B13, 1d 550px)",
        "processed": "타일의 투명도를 흑백 JPG로",
        "note": "샘플: 11/18 03:00 UTC(지구 샘플 사진)까지 24시간, 10분 간격. 실시간은 수집기 ir/recent.json(계약 11절)",
        "frames": frames,
    }
    (OUT / "frames.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    total = sum(p.stat().st_size for p in OUT.glob("*.jpg"))
    print(f"{len(frames)}장, {total / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
