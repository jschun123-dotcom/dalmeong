"""원자료(fetch_base.py로 받은 것)로 기반 묶음 `features_targets.csv`를 만든다 (ARCHITECTURE 4-1, 5-1).

사용: uv run --group train python -m training.build_base incoming/base_raw artifacts/base [--expect training/base_manifest.json]

1행 = 예보 시각 t 하나 (3시간 블록 경계).
- 입력: [t−3h, t) 태양풍 평균 v, n, Bz(GSM), Bt + 한 블록 전 Kp [t−6h, t−3h)
- 목표: [t, t+3h) Kp. Kp는 입력·목표 모두 GFZ 파일에서 (2025년까지는 모두 확정값)
- 결측: 태양풍 변수마다 블록 안 유효 시간값이 2개 미만(3개 중 절반 미만)이면 결측
- 숫자는 float32로 바꾼 뒤 9자리 유효숫자로 저장 (다시 float32로 읽으면 같은 값)
"""
import json
import sys
from pathlib import Path

import numpy as np

from training import rules
from training.fetch_base import sha256

FILL = -1e30  # AMDA HAPI 결측값은 -1e31
MIN_VALID = 2  # 블록(3시간) 안 유효 시간값이 이보다 적으면 결측
STATUS = {1: "definitive", 0: "provisional_gfz"}  # GFZ D 열
COLUMNS = ["t", "v", "n", "bz_gsm", "bt", "kp_prev", "kp_prev_status", "kp_target", "kp_target_status"]

# GSE→GSM 회전에 쓰는 IGRF 계수 (지구 쌍극자 축 방향). 저장소에 고정한 파일만 쓴다.
# 원본: https://www.ngdc.noaa.gov/IAGA/vmod/coeffs/igrf14coeffs.txt (IGRF-14, 2026-11-19에 받음)
IGRF_VERSION = "14"
IGRF_FILE = Path(__file__).parent / "igrf" / f"igrf{IGRF_VERSION}coeffs.txt"
IGRF_SHA256 = "8f8d88403028fc4ee92c4f38d97b46e0a87e2cfc496045b43c9e26c1d6b0903c"


def hours(dt: np.ndarray) -> np.ndarray:
    """datetime64 → 1970년부터 센 정수 시간."""
    return dt.astype("datetime64[h]").astype(np.int64)


def read_omni(paths: list[Path]) -> dict[str, np.ndarray]:
    """AMDA 시간값 CSV들 → 시간(정수), F, by_gse, bz_gse, n, v. 결측값(-1e31)은 NaN. 같은 시각이 두 번 나오면 처음 것."""
    rows = []
    for p in sorted(paths):
        for line in p.read_text().splitlines():
            if line.strip():
                rows.append(line.split(","))
    t = hours(np.array([r[0][:19] for r in rows], dtype="datetime64[s]"))
    vals = np.array([[float(x) for x in r[1:7]] for r in rows], dtype=np.float64)
    vals[vals <= FILL] = np.nan
    t, first = np.unique(t, return_index=True)  # 정렬 + 중복 제거
    vals = vals[first]
    return {"t": t, "F": vals[:, 0], "by_gse": vals[:, 2], "bz_gse": vals[:, 3], "n": vals[:, 4], "v": vals[:, 5]}


def read_gfz(path: Path) -> dict[str, np.ndarray]:
    """GFZ Kp_ap_since_1932.txt → 블록 시작 시간(정수), Kp(-1은 NaN), 상태 문자열."""
    t, kp, st = [], [], []
    for line in path.read_text().splitlines():
        if line.startswith("#") or not line.strip():
            continue
        f = line.split()
        start = np.datetime64(f"{f[0]}-{f[1]}-{f[2]}T00", "h") + np.timedelta64(int(float(f[3])), "h")
        t.append(start)
        k = float(f[7])
        kp.append(np.nan if k < 0 else k)
        st.append(STATUS[int(f[9])])
    return {"t": hours(np.array(t)), "kp": np.array(kp), "status": np.array(st)}


def _offline(*a, **k):
    raise OSError("geopack의 IGRF 자동 받기를 막음 (training/igrf의 고정 파일만 씀)")


def load_geopack():
    """geopack(1.0.13)을 네트워크 없이, 고정한 IGRF 계수로 초기화해 돌려준다.

    geopack은 import할 때 NOAA에서 IGRF 계수 파일을 모두 받아 자기 폴더(igrf_coeffs/)에 두고, 그중 가장 새 버전을 쓴다.
    그러면 언제 받았느냐에 따라 계수가 바뀌고, 테스트가 네트워크에 기대게 된다. 그래서:
    1) 고정 파일 해시 확인 → 2) geopack 폴더에 그 파일을 넣고 → 3) 받기를 막은 채 import → 4) 버전을 지정해 다시 초기화
    """
    import importlib.util
    import shutil
    import urllib.request

    if sha256(IGRF_FILE) != IGRF_SHA256:
        raise RuntimeError(f"IGRF 계수 파일 해시가 다르다: {IGRF_FILE}")
    pkg_dir = Path(importlib.util.find_spec("geopack").submodule_search_locations[0])
    dest = pkg_dir / "igrf_coeffs" / IGRF_FILE.name
    dest.parent.mkdir(exist_ok=True)
    if not dest.exists() or sha256(dest) != IGRF_SHA256:
        shutil.copyfile(IGRF_FILE, dest)
    real = urllib.request.urlopen
    urllib.request.urlopen = _offline  # geopack은 import 때 `from urllib.request import urlopen`으로 가져간다
    try:
        from geopack import geopack
    finally:
        urllib.request.urlopen = real
    geopack.urlopen = _offline
    geopack.init_igrf(IGRF_VERSION)  # 폴더에 더 새 버전이 있어도 고정 버전으로
    return geopack


def gse_to_gsm_bz(t: np.ndarray, by: np.ndarray, bz: np.ndarray) -> np.ndarray:
    """시간마다 GSE (By, Bz)를 GSM Bz로 (geopack, 시간값의 가운데 시각 = 시작 + 30분).
    GSE→GSM은 X축 둘레 회전이라 Bx는 필요 없다. By·Bz 중 하나라도 없으면 NaN."""
    geopack = load_geopack()
    out = np.full(len(t), np.nan)
    for i in np.flatnonzero(np.isfinite(by) & np.isfinite(bz)):
        geopack.recalc(float(t[i] * 3600 + 1800))
        _, _, out[i] = geopack.gsmgse(0.0, by[i], bz[i], -1)
    return out


def block_means(t: np.ndarray, x: np.ndarray, block_start: np.ndarray) -> np.ndarray:
    """block_start(정수 시간, 3의 배수)마다 [s, s+3h) 시간값 평균. 유효 값이 MIN_VALID 미만이면 NaN.
    자료에 없는 시간도 무효로 센다."""
    lookup = dict(zip(t.tolist(), x.tolist()))
    out = np.full(len(block_start), np.nan)
    for i, s in enumerate(block_start.tolist()):
        vals = [lookup.get(s + k, np.nan) for k in range(rules.BLOCK_H)]
        vals = [v for v in vals if np.isfinite(v)]
        if len(vals) >= MIN_VALID:
            out[i] = sum(vals) / len(vals)
    return out


def build_rows(omni: dict, gfz: dict, start=rules.BASE_START, end=rules.BASE_END) -> dict[str, np.ndarray]:
    """예보 시각 t ∈ [start, end), 3시간 간격으로 입력·목표 표를 만든다."""
    t = np.arange(hours(np.array(start)), hours(np.array(end)), rules.BLOCK_H, dtype=np.int64)
    prev_block = t - rules.BLOCK_H  # 태양풍 [t−3h, t)
    out = {"t": t}
    for name in ["v", "n", "bz_gsm", "F"]:
        col = "bt" if name == "F" else name
        out[col] = block_means(omni["t"], omni[name], prev_block).astype(np.float32)
    kp = dict(zip(gfz["t"].tolist(), gfz["kp"].tolist()))
    st = dict(zip(gfz["t"].tolist(), gfz["status"].tolist()))
    for col, when in [("kp_prev", t - 2 * rules.BLOCK_H), ("kp_target", t)]:  # 한 블록 전 [t−6h, t−3h) / 목표 [t, t+3h)
        out[col] = np.array([kp.get(s, np.nan) for s in when.tolist()], dtype=np.float32)
        out[col + "_status"] = np.array([st.get(s, "") for s in when.tolist()])
    return out


def fmt(x) -> str:
    return "" if not np.isfinite(x) else f"{float(x):.9g}"


def write_csv(rows: dict, path: Path) -> None:
    ts = (rows["t"].astype("datetime64[h]")).astype(str)
    with open(path, "w", newline="\n") as f:
        f.write(",".join(COLUMNS) + "\n")
        for i in range(len(rows["t"])):
            f.write(",".join([
                ts[i] + ":00:00Z",
                *(fmt(rows[c][i]) for c in ["v", "n", "bz_gsm", "bt", "kp_prev"]),
                rows["kp_prev_status"][i], fmt(rows["kp_target"][i]), rows["kp_target_status"][i],
            ]) + "\n")


def read_csv(path: Path) -> dict[str, np.ndarray]:
    """features_targets.csv → t(datetime64[h]), 숫자 열(float32, 빈 칸은 NaN), 상태 열(문자열)."""
    lines = path.read_text().splitlines()
    assert lines[0].split(",") == COLUMNS, f"열이 다르다: {lines[0]}"
    cells = [ln.split(",") for ln in lines[1:]]
    out = {"t": np.array([c[0].rstrip("Z") for c in cells], dtype="datetime64[h]")}
    for j, col in enumerate(COLUMNS[1:], start=1):
        if col.endswith("_status"):
            out[col] = np.array([c[j] for c in cells])
        else:
            out[col] = np.array([float(c[j]) if c[j] else np.nan for c in cells], dtype=np.float32)
    return out


def main(raw: str, out: str, expect: str | None = None) -> None:
    rawd, outd = Path(raw), Path(out)
    outd.mkdir(parents=True, exist_ok=True)
    omni = read_omni(list(rawd.glob("omni_hour_*.csv")))
    omni["bz_gsm"] = gse_to_gsm_bz(omni["t"], omni["by_gse"], omni["bz_gse"])
    rows = build_rows(omni, read_gfz(rawd / "Kp_ap_since_1932.txt"))
    csv = outd / "features_targets.csv"
    write_csv(rows, csv)

    num = ["v", "n", "bz_gsm", "bt", "kp_prev", "kp_target"]
    X = np.column_stack([rows[c] for c in rules.FEATURES])
    manifest = {
        "file": csv.name,
        "sha256": sha256(csv),
        "bytes": csv.stat().st_size,
        "rows": len(rows["t"]),
        "complete_rows": int(rules.complete_rows(X, rows["kp_target"]).sum()),
        "missing": {c: int(np.isnan(rows[c]).sum()) for c in num},
        "target_status": {s: int((rows["kp_target_status"] == s).sum()) for s in sorted(set(rows["kp_target_status"]))},
        "t_first": str(rows["t"][0].astype("datetime64[h]")),
        "t_last": str(rows["t"][-1].astype("datetime64[h]")),
        "columns": COLUMNS,
        "igrf": {"version": IGRF_VERSION, "file": IGRF_FILE.name, "sha256": IGRF_SHA256},
        "raw_sources": json.loads((rawd / "sources.json").read_text()),
    }
    (outd / "manifest.json").write_text(json.dumps(manifest, indent=1, ensure_ascii=False) + "\n")
    print(json.dumps({k: v for k, v in manifest.items() if k != "raw_sources"}, ensure_ascii=False))
    if expect:
        want = json.loads(Path(expect).read_text())["sha256"]
        if want != manifest["sha256"]:
            sys.exit(f"묶음 해시가 다르다: 기대 {want}, 만든 것 {manifest['sha256']}")
        print("묶음 해시 일치:", want)


if __name__ == "__main__":
    a = sys.argv[1:]
    exp = a[a.index("--expect") + 1] if "--expect" in a else None
    main(a[0], a[1], exp)
