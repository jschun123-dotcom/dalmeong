"""실제 고요의 바다 지형(#42): LROC NAC DTM "APOLLO11"(2 m)과 짝 정사영상(0.5 m)에서 착륙지 주변을 잘라 web용으로 만든다.

- 자료: NASA PDS LROC 데이터 노드, public domain. 표기 "NASA/GSFC/Arizona State University"
  (docs/research/dalmeong_terrain.md 1-1·2-1)
- GDAL 없이: PDS IMG는 고정 길이 행이라 필요한 행만 HTTP Range로 받는다(DTM 약 10 MB, 사진 약 81 MB. 전체는 1 GB).
  받은 바이트의 SHA-256을 아래 PINNED와 비교한다. 원본은 git 밖(--cache, 기본 ~/.cache/dalmeong/terrain)
- 결과(web/public/terrain/): 높이 u16 원시값 + 메타 JSON, 사진 JPG 두 단계(2048·1024)

실행: uv run --group terrain python scripts/terrain_a11.py
"""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import re
import sys
import urllib.request
from dataclasses import dataclass
from pathlib import Path

BASE_URL = (
    "https://pds.mcp.nasa.gov/data/store/img/lunar_reconnaissance_orbiter/pds4/lroc/"
    "lro-l-lroc-5-rdr/LROLRC_2001/DATA/SDP/NAC_DTM/APOLLO11/"
)
DTM_FILE = "NAC_DTM_APOLLO11_E008N0234.IMG"
ORTHO_FILE = "NAC_DTM_APOLLO11_M150361817_50CM.IMG"

# 착륙 지점(아폴로 11호 달 착륙선). docs/research/dalmeong_terrain.md 머리말과 같은 값
LANDING_LAT = 0.6741
LANDING_LON = 23.4730

# 자를 범위(착륙 지점 기준 m). 착륙 지점에서 DTM 동쪽 끝이 약 1.18 km라 동쪽은 1100 m까지만
CROP = {"west": 1300.0, "east": 1100.0, "south": 1200.0, "north": 1200.0}
HEIGHT_STEP_M = 4.0  # 웹 높이 격자 간격(2 m DTM을 2×2 평균)
ORTHO_SIZES = (2048, 1024)  # 사진 단계: 기본·가벼움
# 밝기: 정사영상은 원래 밝기 정보(scale·offset)가 없어 직접 늘린다(README). 0.5~99.5 백분위를 0~1로 늘린 뒤
# 감마 0.75로 가운데를 밝게 — 돔 모래(sRGB 약 155)와 평균 밝기를 맞추려고(연출). 무늬·그늘의 순서는 그대로
ORTHO_GAMMA = 0.75

# 받은 바이트(Range)의 SHA-256. 처음 실행 때 출력된 값을 적어 둔다 — 원본이 바뀌면 멈춘다
PINNED = {
    DTM_FILE: "5e14dffcd982745f15092739a6b12f1e2bb4cd876961e1e3dffdb8a59a857bfa",
    ORTHO_FILE: "d07bceaaba8c0724aeb743d7d35ec93899993b4e5afa122cbc2ad9ce49cf54a2",
}


@dataclass(frozen=True)
class Label:
    record_bytes: int
    image_record: int  # ^IMAGE (1부터)
    lines: int
    samples: int
    sample_bits: int
    sample_type: str
    map_resolution: float  # pix/deg (위도 방향)
    map_scale: float  # m/pix
    center_lat: float
    center_lon: float
    line_offset: float
    sample_offset: float
    core_null: float | int


def _num(text: str, key: str) -> float:
    m = re.search(rf"^\s*{key}\s*=\s*([-+0-9.Ee]+)", text, re.M)
    if not m:
        raise ValueError(f"라벨에 {key} 없음")
    return float(m.group(1))


def parse_label(text: str) -> Label:
    """PDS3 라벨 앞부분에서 행 길이·크기·투영 값을 읽는다."""
    st = re.search(r"^\s*SAMPLE_TYPE\s*=\s*(\w+)", text, re.M).group(1)
    null_m = re.search(r"^\s*CORE_NULL\s*=\s*(\S+)", text, re.M).group(1)
    if null_m.startswith("16#"):
        import struct

        core_null: float | int = struct.unpack("<f", int(null_m[3:-1], 16).to_bytes(4, "little"))[0]
    else:
        core_null = int(null_m)
    return Label(
        record_bytes=int(_num(text, "RECORD_BYTES")),
        image_record=int(_num(text, r"\^IMAGE")),
        lines=int(_num(text, "LINES")),
        samples=int(_num(text, "LINE_SAMPLES")),
        sample_bits=int(_num(text, "SAMPLE_BITS")),
        sample_type=st,
        map_resolution=_num(text, "MAP_RESOLUTION"),
        map_scale=_num(text, "MAP_SCALE"),
        center_lat=_num(text, "CENTER_LATITUDE"),
        center_lon=_num(text, "CENTER_LONGITUDE"),
        line_offset=_num(text, "LINE_PROJECTION_OFFSET"),
        sample_offset=_num(text, "SAMPLE_PROJECTION_OFFSET"),
        core_null=core_null,
    )


def latlon_to_pixel(lab: Label, lat: float, lon: float) -> tuple[float, float]:
    """위도·경도(도) → 0부터 세는 (행, 열) 실수 좌표. 픽셀 중심이 정수.

    PDS 등장방형: 행 = LINE_PROJECTION_OFFSET − 위도·해상도, 열 = SAMPLE_PROJECTION_OFFSET + (경도 − 중심 경도)·해상도·cos(중심 위도)
    (라벨 설명: 오프셋은 (1,1) 픽셀에서 투영 원점까지. 0부터 세면 그대로 빼고 더하면 된다)
    """
    line = lab.line_offset - (lat - 0.0) * lab.map_resolution
    sample = lab.sample_offset + (lon - lab.center_lon) * lab.map_resolution * math.cos(math.radians(lab.center_lat))
    return line, sample


def crop_window(lab: Label, lat: float, lon: float, crop: dict[str, float]) -> tuple[int, int, int, int]:
    """착륙 지점 기준 m 범위 → (첫 행, 행 수, 첫 열, 열 수). 원본 범위를 넘으면 오류"""
    line, sample = latlon_to_pixel(lab, lat, lon)
    s = lab.map_scale
    l0 = round(line - crop["north"] / s)
    l1 = round(line + crop["south"] / s)
    c0 = round(sample - crop["west"] / s)
    c1 = round(sample + crop["east"] / s)
    if l0 < 0 or c0 < 0 or l1 > lab.lines or c1 > lab.samples:
        raise ValueError(f"자를 범위가 원본 밖: 행 {l0}~{l1}/{lab.lines}, 열 {c0}~{c1}/{lab.samples}")
    return l0, l1 - l0, c0, c1 - c0


def row_byte_range(lab: Label, first_line: int, n_lines: int) -> tuple[int, int]:
    """행 [first_line, first_line+n_lines)의 파일 바이트 범위(끝 포함)"""
    start = (lab.image_record - 1 + first_line) * lab.record_bytes
    return start, start + n_lines * lab.record_bytes - 1


def to_u16(heights, lo: float, hi: float):
    """높이(m) → 0~65535. 되돌리기: h = lo + v / 65535 · (hi − lo) (web/src/moon-terrain.js와 같은 식)"""
    import numpy as np

    q = np.rint((np.asarray(heights, dtype=np.float64) - lo) / (hi - lo) * 65535.0)
    return np.clip(q, 0, 65535).astype("<u2")


def remove_plane(h, step_m: float):
    """넓은 기울기(평면)만 빼고 굴곡은 그대로 둔다. 기울기는 가운데를 축으로 뺀다(평균 높이 유지)
    → 반환 (높이, {동쪽·남쪽 기울기 m/km})

    이 자르기 범위는 동쪽으로 약 1.3 %, 남쪽으로 약 0.9 % 기울어 있어 그대로 두면 한쪽이 30 m 솟는다.
    무대 배치(연출)를 위해 평면 기울기만 뺀다. 크레이터·언덕 같은 굴곡은 실제 값.
    """
    import numpy as np

    h = np.asarray(h, dtype=np.float64)
    r, c = h.shape
    yy, xx = np.mgrid[0:r, 0:c]
    xx = xx - (c - 1) / 2
    yy = yy - (r - 1) / 2
    a = np.c_[xx.ravel(), yy.ravel(), np.ones(xx.size)]
    coef = np.linalg.lstsq(a, h.ravel(), rcond=None)[0]
    flat = h - (xx * coef[0] + yy * coef[1])
    return flat, {"eastMPerKm": round(float(coef[0]) / step_m * 1000, 2), "southMPerKm": round(float(coef[1]) / step_m * 1000, 2)}


# ── 받기 ──
def _get(url: str, rng: tuple[int, int] | None = None) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "dalmeong-terrain/1"})
    if rng:
        req.add_header("Range", f"bytes={rng[0]}-{rng[1]}")
    with urllib.request.urlopen(req, timeout=120) as r:
        return r.read()


def fetch_rows(cache: Path, name: str, lab: Label, first_line: int, n_lines: int) -> bytes:
    rng = row_byte_range(lab, first_line, n_lines)
    path = cache / f"{name}.rows{first_line}-{first_line + n_lines}.bin"
    if path.exists():
        data = path.read_bytes()
    else:
        print(f"받는 중: {name} 바이트 {rng[0]}~{rng[1]} ({(rng[1] - rng[0] + 1) / 1e6:.1f} MB)")
        data = _get(BASE_URL + name, rng)
        path.write_bytes(data)
    digest = hashlib.sha256(data).hexdigest()
    pinned = PINNED.get(name)
    if pinned and pinned != digest:
        raise SystemExit(f"SHA-256 다름: {name}\n  받은 값 {digest}\n  적어 둔 값 {pinned}")
    print(f"SHA-256 {name} [{rng[0]}-{rng[1]}] = {digest}{' (일치)' if pinned else ' (아직 안 적음)'}")
    return data


def label_of(cache: Path, name: str) -> tuple[Label, str]:
    path = cache / f"{name}.label.txt"
    if not path.exists():
        path.write_bytes(_get(BASE_URL + name, (0, 20000)))
    text = path.read_bytes().decode("ascii", "replace")
    return parse_label(text), text


def main(argv: list[str] | None = None) -> int:
    import numpy as np
    from PIL import Image

    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--cache", type=Path, default=Path.home() / ".cache" / "dalmeong" / "terrain")
    ap.add_argument("--out", type=Path, default=Path(__file__).resolve().parents[1] / "web" / "public" / "terrain")
    args = ap.parse_args(argv)
    args.cache.mkdir(parents=True, exist_ok=True)
    args.out.mkdir(parents=True, exist_ok=True)

    # ── 높이 ──
    dl, _ = label_of(args.cache, DTM_FILE)
    l0, nl, c0, nc = crop_window(dl, LANDING_LAT, LANDING_LON, CROP)
    raw = fetch_rows(args.cache, DTM_FILE, dl, l0, nl)
    dtm = np.frombuffer(raw, dtype="<f4").reshape(nl, dl.samples)[:, c0 : c0 + nc].astype(np.float64)
    bad = ~np.isfinite(dtm) | (dtm < -1e30)
    if bad.any():
        print(f"높이 빈칸 {int(bad.sum())}개 → 주변 평균으로 메움")
        dtm[bad] = np.nan
        dtm = np.where(bad, np.nanmean(dtm), dtm)
    k = round(HEIGHT_STEP_M / dl.map_scale)
    h, w = (nl // k) * k, (nc // k) * k
    small = dtm[:h, :w].reshape(h // k, k, w // k, k).mean(axis=(1, 3))
    ll, ss = latlon_to_pixel(dl, LANDING_LAT, LANDING_LON)
    base = float(dtm[round(ll) - l0, round(ss) - c0])  # 착륙 지점 높이 = 0
    rel, plane = remove_plane(small - base, HEIGHT_STEP_M)
    lo, hi = math.floor(rel.min() * 10) / 10, math.ceil(rel.max() * 10) / 10
    (args.out / "a11_height.u16").write_bytes(to_u16(rel, lo, hi).tobytes())

    # ── 정사영상 ──
    ol, _ = label_of(args.cache, ORTHO_FILE)
    ol0, onl, oc0, onc = crop_window(ol, LANDING_LAT, LANDING_LON, CROP)
    oraw = fetch_rows(args.cache, ORTHO_FILE, ol, ol0, onl)
    img = np.frombuffer(oraw, dtype="<i2").reshape(onl, ol.samples)[:, oc0 : oc0 + onc].astype(np.float64)
    valid = img > -32768
    p_lo, p_hi = np.percentile(img[valid], [0.5, 99.5])
    g = np.clip((img - p_lo) / (p_hi - p_lo), 0, 1) ** ORTHO_GAMMA
    g[~valid] = float(np.median(g[valid]))
    im = Image.fromarray(np.rint(g * 255).astype(np.uint8), mode="L")
    sizes = {}
    for px in ORTHO_SIZES:
        name = f"a11_ortho_{px}.jpg"
        im.resize((px, round(px * onl / onc)), Image.LANCZOS).save(args.out / name, quality=85, optimize=True)
        sizes[name] = (args.out / name).stat().st_size

    meta = {
        "source": "LROC NAC DTM APOLLO11 (2 m) + orthophoto M150361817 (0.5 m)",
        "credit": "NASA/GSFC/Arizona State University",
        "license": "public domain (PDS LROC data node)",
        "link": "https://data.lroc.im-ldi.com/lroc/view_rdr/NAC_DTM_APOLLO11",
        "landing": {"lat": LANDING_LAT, "lon": LANDING_LON},
        "extentM": CROP,  # 착륙 지점 기준(서·동·남·북 m)
        "height": {
            "file": "a11_height.u16",
            "cols": w // k,  # 서→동
            "rows": h // k,  # 북→남
            "stepM": HEIGHT_STEP_M,
            "minM": lo,
            "maxM": hi,
            "encoding": "u16 little-endian, h = minM + v/65535*(maxM-minM). 착륙 지점 좌표의 높이 기준",
            "planeRemoved": plane,  # 넓은 기울기만 뺌(배치 연출). 굴곡은 실제
        },
        "ortho": {"files": list(sizes), "brightness": f"0.5~99.5 백분위 늘림({p_lo:.0f}~{p_hi:.0f}), 감마 {ORTHO_GAMMA}"},
        "sha256": {DTM_FILE: hashlib.sha256(raw).hexdigest(), ORTHO_FILE: hashlib.sha256(oraw).hexdigest()},
    }
    (args.out / "a11_terrain.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    hb = (args.out / "a11_height.u16").stat().st_size
    print(f"높이 {w // k}×{h // k} ({hb / 1e3:.0f} KB), 범위 {lo}~{hi} m, 사진 " + ", ".join(f"{n} {s / 1e3:.0f} KB" for n, s in sizes.items()))
    return 0


if __name__ == "__main__":
    sys.exit(main())
