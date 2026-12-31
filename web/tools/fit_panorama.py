"""ESO 은하수 파노라마(eso0932a)가 실제 은하 좌표에서 얼마나 돌아가 있는지 밝은 별로 맞춘다.

파노라마를 "가운데 = 은하 중심(l=0), 위 = 은하 북극"으로 그대로 쓰면 Hipparcos 별 점과 약 3° 어긋난다.
밝은 별의 실제 위치(Hipparcos → 은하 좌표)와 파노라마 속 위치(밝기 최댓값)를 짝지어
둘 사이의 회전 C(실제 은하 좌표 → 파노라마 좌표)를 최소제곱(Kabsch)으로 구한다.
결과 행렬은 web/src/sky.js의 PANORAMA_CORRECTION에 옮겨 적는다.

실행(한 번만, 저장소 밖에서): uv run --no-project --with pillow --with numpy python -I fit_panorama.py <eso0932a.jpg 6000px> <hip_v65.json>
"""
import json
import math
import sys

import numpy as np
from PIL import Image, ImageFilter

# 적도 → 은하 (J2000), sky.js의 A_G와 같음
A_G = np.array([
    [-0.0548755604, -0.8734370902, -0.4838350155],
    [0.4941094279, -0.44482963, 0.7469822445],
    [-0.867666149, -0.1980763734, 0.4559837762],
])


def lb_to_vec(l_deg, b_deg):
    l, b = math.radians(l_deg), math.radians(b_deg)
    return np.array([math.cos(b) * math.cos(l), math.cos(b) * math.sin(l), math.sin(b)])


def vec_to_lb(v):
    return math.degrees(math.atan2(v[1], v[0])), math.degrees(math.asin(max(-1, min(1, v[2]))))


def find_peak(img, l_deg, b_deg, radius_deg):
    """예측 위치(l, b) 주변에서 가장 밝은 픽셀의 (l, b). 파노라마: u = 0.5 − l/360, 위가 b=+90"""
    h, w = img.shape
    px, py = (0.5 - l_deg / 360) * w % w, (0.5 - b_deg / 180) * h
    r = max(2, int(radius_deg / 360 * w))
    y0, y1 = int(max(0, py - r)), int(min(h, py + r + 1))
    xs = np.arange(int(px - r), int(px + r + 1)) % w
    sub = img[y0:y1][:, xs]
    iy, ix = np.unravel_index(np.argmax(sub), sub.shape)
    fx, fy = xs[ix] + 0.5, y0 + iy + 0.5
    return (0.5 - fx / w) * 360, (0.5 - fy / h) * 180


def kabsch(P, Q):
    """Q ≈ C·P 인 회전 C (행렬식 +1)"""
    H = P.T @ Q
    U, _, Vt = np.linalg.svd(H)
    d = np.sign(np.linalg.det(Vt.T @ U.T))
    return Vt.T @ np.diag([1, 1, d]) @ U.T


def angle_deg(a, b):
    return math.degrees(math.acos(max(-1, min(1, float(a @ b)))))


def main(pano_path, stars_path):
    Image.MAX_IMAGE_PIXELS = None
    gray = Image.open(pano_path).convert("L")
    # 점광원만 남기기: 작은 블러 − 큰 블러 (은하수의 넓은 빛을 빼서 별을 찾기 쉽게)
    img = np.asarray(gray.filter(ImageFilter.GaussianBlur(1.5)), dtype=np.float32) - np.asarray(
        gray.filter(ImageFilter.GaussianBlur(12)), dtype=np.float32)
    stars = [s for s in json.load(open(stars_path))["stars"] if s[2] < 3.0]
    true = []
    for ra, dec, _v, _bv in stars:
        r, d = math.radians(ra), math.radians(dec)
        g = A_G @ np.array([math.cos(d) * math.cos(r), math.cos(d) * math.sin(r), math.sin(d)])
        if abs(vec_to_lb(g)[1]) < 65:  # 극 근처는 파노라마가 늘어나 위치가 부정확
            true.append(g)
    true = np.array(true)

    # 출발점: 미리 잰 대략값(은경 약 −3°)만큼 z축으로 돌린 회전
    a = math.radians(-3.0)
    C = np.array([[math.cos(a), -math.sin(a), 0], [math.sin(a), math.cos(a), 0], [0, 0, 1]])
    for radius, keep_deg in [(3.0, 1.5), (1.0, 0.5), (0.6, 0.3), (0.6, 0.3)]:
        pred = true @ C.T
        meas = np.array([lb_to_vec(*find_peak(img, *vec_to_lb(p), radius)) for p in pred])
        resid = np.array([angle_deg(m, p) for m, p in zip(meas, pred)])
        ok = resid < keep_deg
        C = kabsch(true[ok], meas[ok])
        after = np.array([angle_deg(m, C @ t) for m, t in zip(meas[ok], true[ok])])
        print(f"탐색 ±{radius}°: 사용 {ok.sum()}/{len(true)}개, 맞춘 뒤 오차 중앙값 {np.median(after):.3f}°, 95% {np.percentile(after, 95):.3f}°")

    angle = math.degrees(math.acos((np.trace(C) - 1) / 2))
    print(f"보정 회전 각도: {angle:.3f}°")
    print("PANORAMA_CORRECTION (실제 은하 → 파노라마, 행 우선):")
    for row in C:
        print("  [" + ", ".join(f"{v:.8f}" for v in row) + "],")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2])
