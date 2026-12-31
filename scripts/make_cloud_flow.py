"""구름 움직임 보간용 흐름(광류) 만들기 (#43, 사람 승인: 실제와 다른 연출임을 알고 넣음).

10분 간격 적외선 구름 사진 쌍마다 "앞 사진의 구름이 다음 사진에서 어디로 갔는지"(광류)를
OpenCV Farneback으로 미리 계산해, 저화질(쌍마다 64×64) 흐름을 한 장의 PNG 묶음(아틀라스)에 담는다.
화면(web/src/earth-timelapse.js)은 두 사진을 이 흐름 방향으로 밀며 섞어 구름이 순간이동하지 않고 흐르게 한다.

- 입력: web/public/earth/ir/frames.json(저장소 샘플, 550px)
- 출력: web/public/earth/ir/flow.png(12×12칸 × 64px = 768px), flow.json(칸 ↔ 사진 쌍, 값 뜻)
- 값: R = 오른쪽(+x), G = 아래쪽(+y) 이동, 원본 사진 픽셀 단위. 저장 값 = 128 + 이동 × SCALE (±8px까지)
- 정확히 10분 간격인 쌍만 계산한다(빠진 사진이 있는 쌍은 흐름 없이 겹치기만).

실행: uv run --group tools python scripts/make_cloud_flow.py
"""

import json
from datetime import datetime
from pathlib import Path

import numpy as np

ROOT = Path(__file__).resolve().parent.parent
IR = ROOT / "web" / "public" / "earth" / "ir"
CELL = 64  # 쌍마다 흐름 크기(px). 구름 흐름은 넓게 부드러워 64칸이면 충분, 화면 비용 작게
SCALE = 16  # 저장 값 1 = 1/16 px
MAX_PX = 127 / SCALE  # 약 ±7.9px (10분에 구름은 보통 1~3px, 제트 기류도 5px 안)
STEP_S = 600
FARNEBACK = dict(pyr_scale=0.5, levels=4, winsize=25, iterations=4, poly_n=7, poly_sigma=1.5, flags=0)


def encode_flow(flow_px: np.ndarray) -> np.ndarray:
    """(H, W, 2) 이동(px) → (H, W, 3) uint8. R = x, G = y, B = 0"""
    v = np.clip(np.rint(128 + flow_px * SCALE), 1, 255).astype(np.uint8)
    out = np.zeros(flow_px.shape[:2] + (3,), np.uint8)
    out[..., :2] = v
    return out


def decode_flow(img: np.ndarray) -> np.ndarray:
    """encode_flow의 반대: (H, W, 3) uint8 → (H, W, 2) 이동(px)"""
    return (img[..., :2].astype(np.float32) - 128) / SCALE


def block_mean(flow: np.ndarray, cell: int = CELL) -> np.ndarray:
    """(N, N, 2) 흐름을 (cell, cell, 2)로 칸 평균(N은 cell의 배수)"""
    n = flow.shape[0]
    k = n // cell
    return flow.reshape(cell, k, cell, k, 2).mean(axis=(1, 3))


def flow_pairs(frames: list[dict]) -> list[tuple[int, int]]:
    """시각 순 사진 목록에서 정확히 10분 간격인 이웃 쌍 (i, i+1)"""
    t = [datetime.fromisoformat(f["observedAtUtc"].replace("Z", "+00:00")).timestamp() for f in frames]
    return [(i, i + 1) for i in range(len(frames) - 1) if t[i + 1] - t[i] == STEP_S]


def pack_atlas(cells: list[np.ndarray], grid: int) -> np.ndarray:
    """칸 k를 (행 k // grid, 열 k % grid)에 놓은 아틀라스. 빈칸 = 128(이동 없음)"""
    c = cells[0].shape[0]
    atlas = np.zeros((grid * c, grid * c, 3), np.uint8)
    atlas[..., :2] = 128
    for k, cell in enumerate(cells):
        r, q = divmod(k, grid)
        atlas[r * c : (r + 1) * c, q * c : (q + 1) * c] = cell
    return atlas


def compute_flow(a: np.ndarray, b: np.ndarray, disk: np.ndarray) -> np.ndarray:
    """두 흑백 사진(같은 크기) → 원본 px 단위 흐름 (CELL, CELL, 2). 원판 밖(우주)은 0"""
    import cv2  # 계산할 때만(테스트는 numpy만)

    n = CELL * 8  # 512에서 계산하고 8×8 평균
    px = a.shape[1]
    blur = lambda im: cv2.GaussianBlur(cv2.resize(im, (n, n), interpolation=cv2.INTER_AREA), (5, 5), 1.2)
    flow = cv2.calcOpticalFlowFarneback(blur(a), blur(b), None, **FARNEBACK)
    flow *= px / n  # 원본 px 단위
    flow[~cv2.resize(disk.astype(np.uint8), (n, n), interpolation=cv2.INTER_NEAREST).astype(bool)] = 0
    return np.clip(block_mean(flow), -MAX_PX, MAX_PX)


def main() -> None:
    from PIL import Image

    meta = json.loads((IR / "frames.json").read_text())
    frames = sorted(meta["frames"], key=lambda f: f["observedAtUtc"])
    load = lambda f: np.asarray(Image.open(ROOT / "web" / "public" / f["url"].lstrip("/")).convert("L"))
    first = load(frames[0])
    h, w = first.shape
    yy, xx = np.mgrid[0:h, 0:w]
    r = meta.get("diskFraction", 1.0) * w / 2
    disk = (xx - w / 2 + 0.5) ** 2 + (yy - h / 2 + 0.5) ** 2 <= r * r

    pairs = flow_pairs(frames)
    grid = int(np.ceil(np.sqrt(len(pairs))))
    cells, speeds = [], []
    prev_i, prev = None, None
    for i, j in pairs:
        a = prev if prev_i == i else load(frames[i])
        b = load(frames[j])
        f = compute_flow(a, b, disk)
        speeds.append(float(np.hypot(f[..., 0], f[..., 1]).max()))
        cells.append(encode_flow(f))
        prev_i, prev = j, b
    Image.fromarray(pack_atlas(cells, grid)).save(IR / "flow.png", optimize=True)
    out = {
        "what": "구름 움직임 보간용 흐름(연출). 사진 쌍마다 Farneback 광류를 64×64로",
        "method": "OpenCV calcOpticalFlowFarneback " + json.dumps(FARNEBACK),
        "url": "/earth/ir/flow.png",
        "cell": CELL,
        "grid": grid,
        "imagePx": w,
        "scale": SCALE,
        "pairs": [{"from": frames[i]["observedAtUtc"], "to": frames[j]["observedAtUtc"], "cell": k} for k, (i, j) in enumerate(pairs)],
    }
    (IR / "flow.json").write_text(json.dumps(out, ensure_ascii=False, indent=2) + "\n")
    print(f"쌍 {len(pairs)}개, 아틀라스 {grid * CELL}px, 가장 빠른 칸 {max(speeds):.2f}px/10분, 중앙값 {np.median(speeds):.2f}")


if __name__ == "__main__":
    main()
