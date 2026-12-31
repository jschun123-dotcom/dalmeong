# /// script
# requires-python = ">=3.11"
# dependencies = ["pillow==11.3.0"]
# ///
"""#370 타일 안 방향 대조용: HiPS 타일을 받아 밝은 별(포화 안 된 덩어리) 다섯 개의 무게중심 픽셀(열, 행 — 행은 위에서 아래)을 찍는다.
방향 계산을 쓰지 않고 사진만 보고 찾으므로, 이 숫자와 Hipparcos 위치를 대조하면 방향 계산(web/src/hips.js)을 따로 확인할 수 있다.
타일은 메모리에서만 다루고 저장하지 않는다(거울은 unclonable). 요청은 넘긴 주소만, 한 번씩.
사용: uv run --script web/tools/hips_star_centroid.py https://skies.esac.esa.int/DSSColor/Norder3/Dir0/Npix232.jpg
결과는 web/src/hips.test.js의 STAR_MATCH 표에 (열, 행)으로 옮긴다."""
import io
import sys
import urllib.request

from PIL import Image

UA = "dalmeong-research/0.1 (education project)"


def stars(url: str, top: int = 5) -> list[tuple[float, float, float]]:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        img = Image.open(io.BytesIO(r.read())).convert("L")
    w, h = img.size
    px = list(img.getdata())
    med = sorted(px)[len(px) // 2]
    at = lambda c, r_: px[r_ * w + c]  # noqa: E731
    found = []
    for r_ in range(8, h - 8):
        for c in range(8, w - 8):
            p = at(c, r_)
            if p < 150:
                continue
            ok, sat = True, 0
            for dr in range(-6, 7):  # 13×13 안에서 가장 밝은 점(같으면 먼저 나온 것)이고, 포화(≥250) 픽셀이 4개 이하
                for dc in range(-6, 7):
                    q = at(c + dc, r_ + dr)
                    sat += q >= 250
                    if q > p or (q == p and (dr < 0 or (dr == 0 and dc < 0))):
                        ok = False
                        break
                if not ok:
                    break
            if not ok or sat > 4:
                continue
            sc = sr = sw = 0.0
            for dr in range(-3, 4):  # 7×7 무게중심(바탕 중앙값을 뺀 밝기), 픽셀 가운데 = +0.5
                for dc in range(-3, 4):
                    wgt = max(0, at(c + dc, r_ + dr) - med)
                    sc += wgt * (c + dc + 0.5)
                    sr += wgt * (r_ + dr + 0.5)
                    sw += wgt
            found.append((sc / sw, sr / sw, sw))
    return sorted(found, key=lambda s: -s[2])[:top]


if __name__ == "__main__":
    for u in sys.argv[1:]:
        for c, r_, wgt in stars(u):
            print(f"{u}\tcol={c:.1f}\trow={r_:.1f}\tweight={wgt:.0f}")
