"""은하수 빛 층(NASA SVS Deep Star Maps 2020, 은하 좌표, 밝은 별을 뺀 판) EXR → 화면용 JPG.

원본은 저장소 밖(web/.sky-src/, fetch_sky.mjs가 SHA-256을 확인해 받음). 결과 JPG만 web/public/sky/에 둔다.
- 원본: milkyway_2020_8k_gal.exr (8192×4096, 선형 밝기 float16). Hipparcos·Tycho 별(대략 11등급보다 밝은 별)이
  빠져 있어, 별은 화면에서 별 목록의 점으로 따로 찍는다(플라네타륨 방식, #122).
- 좌표: 가운데 = 은경 0°, 왼쪽으로 은경 증가, 위 = 은하 북극 → sky.js panoramaUV와 같은 식. 사진이 아니라
  별 목록에서 계산한 그림이라 ESO 사진처럼 회전 보정(PANORAMA_CORRECTION)이 필요 없다.
- 밝기: 선형 값 × GAIN → sRGB 8비트. 옛 ESO 사진은 구워진 별까지 합친 밝기라, 별을 뺀 이 층을 같은 배율(약 2)로
  두면 화면에서 거의 보이지 않았다(헤드리스 확인). GAIN 6: 은하 중심 근처 밝기 99.9% 지점 0.10 → 0.59로 8비트
  범위를 넓게 써 어두운 하늘의 계단도 줄인다. 화면의 은은함은 main.js의 배경 밝기로 맞춘다.
- 크기: 원본에는 아주 어두운 별(Gaia)이 픽셀 하나 크기의 고운 알갱이로 들어 있어 JPG가 커진다(8192판 품질 90 그대로
  10.3 MB). 8192판만 반지름 0.6px 가우스로 아주 살짝 고르게 한 뒤 품질 85로 저장(약 5.7 MB). 화면은 1°에 약 23px,
  8192판은 1°에 약 22.8px라 0.6px 고르기는 눈에 거의 드러나지 않는다. 4096판은 2배 평균이 같은 역할을 해 고르지 않는다.

실행(한 번만, 저장소 밖 의존성):
  uv run --no-project --with openexr --with numpy --with pillow python -I web/tools/make_milkyway.py \
      web/.sky-src/milkyway_2020_8k_gal.exr web/public/sky/milkyway_2020_gal_8192.jpg 8192
  (4096 판은 마지막 인자를 4096으로)
"""
import sys

import numpy as np
from PIL import Image

GAIN = 6.0
JPEG_QUALITY = 85
BLUR_SIGMA_FULL = 0.6  # 원본 크기 그대로 쓸 때만


def gaussian_blur(img, sigma):
    """분리형 가우스(5탭). 가로는 360° 이어지므로 감아 돌고, 세로(극)는 가장자리 값을 늘림"""
    x = np.arange(-2, 3)
    k = np.exp(-0.5 * (x / sigma) ** 2)
    k /= k.sum()
    out = sum(w * np.roll(img, int(d), axis=1) for d, w in zip(x, k))
    pad = np.pad(out, ((2, 2), (0, 0), (0, 0)), mode="edge")
    h = img.shape[0]
    return sum(w * pad[2 + int(d): 2 + int(d) + h] for d, w in zip(x, k))


def srgb_encode(lin):
    lin = np.clip(lin, 0.0, 1.0)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)


def downsample(img, factor):
    """정수 배 상자 평균(선형 밝기에서 평균해야 어두운 쪽이 맞음)"""
    if factor == 1:
        return img
    h, w, c = img.shape
    return img.reshape(h // factor, factor, w // factor, factor, c).mean(axis=(1, 3))


def main(src, out, width):
    import OpenEXR

    with OpenEXR.File(src) as f:
        rgb = f.channels()["RGB"].pixels.astype(np.float32)  # (H, W, 3) R,G,B 선형
    h, w, _ = rgb.shape
    assert w == 2 * h, f"등장방형(2:1)이 아님: {w}×{h}"
    assert w % width == 0, f"{w}를 {width}로 정수 배 줄일 수 없음"
    rgb = gaussian_blur(rgb, BLUR_SIGMA_FULL) if width == w else downsample(rgb, w // width)
    enc = srgb_encode(rgb * GAIN) * 255.0
    img = Image.fromarray(np.clip(np.rint(enc), 0, 255).astype(np.uint8), "RGB")
    img.save(out, quality=JPEG_QUALITY, optimize=True, progressive=True)
    print(f"{w}×{h} → {img.width}×{img.height}: {out}")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], int(sys.argv[3]))
