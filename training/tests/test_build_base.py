"""기반 묶음 만들기 계약 (ARCHITECTURE 4-1): 블록 경계, 한 블록 전 Kp, 결측 규칙, 원자료 읽기, float32 저장.
기대값은 규칙에서 손으로 계산한다."""
import math

import numpy as np
import pytest

from training import build_base as bb


def H(s: str) -> int:
    """'2000-01-01T06' → 정수 시간"""
    return int(np.datetime64(s, "h").astype(np.int64))


# ---- 블록 평균과 결측 규칙 ----

def test_block_mean_uses_hours_s_to_s_plus_2_only():
    # 값 = 시각(시). 03시 블록은 3·4·5시만 → 평균 4. 2시·6시 값은 들어가면 안 된다
    t = np.arange(H("2000-01-01T00"), H("2000-01-01T09"))
    x = (t - H("2000-01-01T00")).astype(float)
    out = bb.block_means(t, x, np.array([H("2000-01-01T03")]))
    assert out[0] == pytest.approx(4.0)


@pytest.mark.parametrize("vals, expected", [
    ([1.0, 2.0, 6.0], 3.0),           # 3개 모두 유효
    ([1.0, np.nan, 5.0], 3.0),        # 2개 유효 = 절반 이상 → 두 값 평균
    ([np.nan, np.nan, 5.0], np.nan),  # 1개만 유효 → 결측
    ([np.nan, np.nan, np.nan], np.nan),
])
def test_block_mean_missing_rule(vals, expected):
    s = H("2000-01-01T12")
    out = bb.block_means(np.array([s, s + 1, s + 2]), np.array(vals), np.array([s]))
    assert (np.isnan(out[0]) and np.isnan(expected)) or out[0] == pytest.approx(expected)


def test_absent_hours_count_as_missing():
    s = H("2000-01-01T12")
    # 자료에 s+1, s+2 시각이 아예 없다 → 유효 1개 → 결측
    assert np.isnan(bb.block_means(np.array([s]), np.array([7.0]), np.array([s]))[0])
    # s+2만 없다 → 유효 2개 → 평균
    assert bb.block_means(np.array([s, s + 1]), np.array([7.0, 9.0]), np.array([s]))[0] == pytest.approx(8.0)


# ---- 행 만들기: 입력 [t−3h,t), 한 블록 전 Kp [t−6h,t−3h), 목표 [t,t+3h) ----

def synthetic(start="2000-01-01T00", n_hours=24):
    t = np.arange(H(start), H(start) + n_hours)
    k = (t - H(start)).astype(float)
    omni = {"t": t, "v": 400 + k, "n": 1 + k, "bz_gsm": -k, "F": 10 + k}
    kt = np.arange(H(start), H(start) + n_hours, 3)
    gfz = {"t": kt, "kp": (kt - H(start)) / 3.0,  # 블록 번호 = Kp (0,1,2,…)
           "status": np.array(["definitive"] * len(kt))}
    return omni, gfz


def test_rows_on_3h_boundaries_from_start_to_end_exclusive():
    omni, gfz = synthetic()
    r = bb.build_rows(omni, gfz, np.datetime64("2000-01-01T06", "h"), np.datetime64("2000-01-01T21", "h"))
    assert r["t"].tolist() == [H("2000-01-01T06"), H("2000-01-01T09"), H("2000-01-01T12"),
                               H("2000-01-01T15"), H("2000-01-01T18")]


def test_row_inputs_and_target_windows():
    omni, gfz = synthetic()
    r = bb.build_rows(omni, gfz, np.datetime64("2000-01-01T09", "h"), np.datetime64("2000-01-01T12", "h"))
    # t = 09시: 태양풍 [06,09)시 → k = 6,7,8 → 평균 k = 7
    assert r["v"][0] == pytest.approx(407.0)
    assert r["n"][0] == pytest.approx(8.0)
    assert r["bz_gsm"][0] == pytest.approx(-7.0)
    assert r["bt"][0] == pytest.approx(17.0)
    # 한 블록 전 Kp = [03,06)시 블록 = 1, 직전 블록 [06,09)(=2)이 아니다
    assert r["kp_prev"][0] == pytest.approx(1.0)
    # 목표 = [09,12)시 블록 = 3
    assert r["kp_target"][0] == pytest.approx(3.0)
    assert r["kp_prev_status"][0] == "definitive"


def test_missing_kp_is_nan_and_columns_are_float32():
    omni, gfz = synthetic()
    gfz["kp"][gfz["t"] == H("2000-01-01T09")] = np.nan
    r = bb.build_rows(omni, gfz, np.datetime64("2000-01-01T09", "h"), np.datetime64("2000-01-01T18", "h"))
    assert np.isnan(r["kp_target"][0])     # t=09 목표
    assert r["kp_prev"][1] == pytest.approx(2.0)  # t=12의 kp_prev는 [06,09) → 있음
    assert np.isnan(r["kp_prev"][2])       # t=15의 kp_prev는 [09,12) → 결측
    for c in ["v", "n", "bz_gsm", "bt", "kp_prev", "kp_target"]:
        assert r[c].dtype == np.float32


# ---- 원자료 읽기 ----

def test_read_omni_fill_value_to_nan_and_dedup(tmp_path):
    p = tmp_path / "omni_hour_2000.csv"
    p.write_text("2000-01-01T01:00:00.000Z,5,1,2,3,4,500,10\n"
                 "2000-01-01T00:00:00.000Z,-1e+31,1,-2,-1e31,4,-1e31,10\n"
                 "2000-01-01T01:00:00.000Z,9,9,9,9,9,999,99\n")
    o = bb.read_omni([p])
    assert o["t"].tolist() == [H("2000-01-01T00"), H("2000-01-01T01")]  # 시각 순으로 정렬, 중복은 처음 것
    assert math.isnan(o["F"][0]) and math.isnan(o["bz_gse"][0]) and math.isnan(o["v"][0])
    assert o["by_gse"][0] == -2 and o["n"][0] == 4
    assert o["v"][1] == 500 and o["F"][1] == 5


def test_read_gfz_missing_and_status(tmp_path):
    p = tmp_path / "kp.txt"
    p.write_text("# header\n"
                 "2000 01 01 00.0 01.50 24837.00000 24837.06250  2.333    9 1\n"
                 "2000 01 01 03.0 04.50 24837.12500 24837.18750 -1.000   -1 1\n"
                 "2000 01 01 21.0 22.50 24837.87500 24837.93750  5.000   48 0\n")
    g = bb.read_gfz(p)
    assert g["t"].tolist() == [H("2000-01-01T00"), H("2000-01-01T03"), H("2000-01-01T21")]
    assert g["kp"][0] == pytest.approx(2.333) and math.isnan(g["kp"][1])
    assert g["status"].tolist() == ["definitive", "definitive", "provisional_gfz"]


# ---- GSE → GSM ----

def test_gse_to_gsm_is_rotation_about_x():
    pytest.importorskip("geopack")
    t = np.array([H("2003-10-29T06"), H("2015-03-17T12"), H("2024-05-10T18")])
    # X축 둘레 회전(각 ψ, 쌍극자 기울기 때문에 |ψ| ≤ 35°): GSE (By=0, Bz=B) → GSM Bz = B·cosψ
    b = np.array([10.0, -20.0, 30.0])
    bzg = bb.gse_to_gsm_bz(t, np.zeros(3), b)
    assert np.all(np.abs(bzg) <= np.abs(b) + 1e-9)
    assert np.all(np.abs(bzg) >= np.abs(b) * np.cos(np.radians(35)))
    assert np.all(np.sign(bzg) == np.sign(b))
    # 크기 보존: (By, Bz)를 바꿔도 |Bz_gsm| ≤ √(By²+Bz²)
    by, bz = np.array([5.0, -12.0, 30.0]), np.array([-20.0, 8.0, -40.0])
    assert np.all(np.abs(bb.gse_to_gsm_bz(t, by, bz)) <= np.hypot(by, bz) + 1e-9)
    # 알려진 값: NOAA SWPC rtsw_mag_1m 2026-11-18T14:30:00 기록 (by_gse 3.31, bz_gse −4.92 → SWPC가 낸 bz_gsm −5.71).
    # 시각 단위를 잘못 넘기면(스파이크의 pandas 마이크로초 문제) −4.11이 나온다
    t1 = np.array([H("2026-11-18T14")])
    assert bb.gse_to_gsm_bz(t1, np.array([3.31]), np.array([-4.92]))[0] == pytest.approx(-5.71, abs=0.05)
    # 하나라도 없으면 결측
    assert np.isnan(bb.gse_to_gsm_bz(t[:1], np.array([np.nan]), np.array([1.0]))[0])


# ---- 저장: float32 그대로 되살아나야 한다 ----

def test_csv_round_trip_float32_exact(tmp_path):
    rng = np.random.default_rng(0)
    n = 200
    rows = {"t": np.arange(H("2001-01-01T06"), H("2001-01-01T06") + 3 * n, 3)}
    for c in ["v", "n", "bz_gsm", "bt", "kp_prev", "kp_target"]:
        rows[c] = (rng.normal(size=n) * 100).astype(np.float32)
    rows["kp_prev"][[0, 5]] = np.float32(2.333)
    rows["n"][3] = np.nan
    rows["kp_prev_status"] = np.array(["definitive"] * n)
    rows["kp_target_status"] = np.array(["provisional_gfz"] * n)
    p = tmp_path / "f.csv"
    bb.write_csv(rows, p)
    back = bb.read_csv(p)
    assert p.read_text().splitlines()[1].startswith("2001-01-01T06:00:00Z,")
    assert (back["t"].astype(np.int64) == rows["t"]).all()
    for c in ["v", "n", "bz_gsm", "bt", "kp_prev", "kp_target"]:
        np.testing.assert_array_equal(back[c], rows[c])  # NaN 자리까지 같다
    assert back["kp_target_status"][0] == "provisional_gfz"


def test_geopack_uses_pinned_igrf_without_network(tmp_path):
    """새로 설치한 geopack(계수 파일 없음)을 네트워크 없이 초기화해도 고정 IGRF-14로 같은 값이 나와야 한다."""
    pytest.importorskip("geopack")
    import importlib.util
    import shutil
    import subprocess
    import sys
    from pathlib import Path

    src = Path(importlib.util.find_spec("geopack").submodule_search_locations[0])
    shutil.copytree(src, tmp_path / "geopack", ignore=shutil.ignore_patterns("igrf_coeffs", "__pycache__"))
    repo = Path(__file__).resolve().parents[2]
    code = f"""
import socket, sys
def no_net(*a, **k): raise OSError("network blocked in test")
socket.socket.connect = no_net
socket.create_connection = no_net
sys.path[:0] = [{str(tmp_path)!r}, {str(repo)!r}]
import numpy as np
from training import build_base as bb
gp = bb.load_geopack()
assert gp.__file__.startswith({str(tmp_path)!r}), gp.__file__
assert sorted(p.name for p in (__import__('pathlib').Path(gp.__file__).parent / 'igrf_coeffs').iterdir()) == ['igrf14coeffs.txt']
assert gp.years[-1] == 2030  # IGRF-14: 마지막 2025 + 영년변화 5년
t = np.array([int(np.datetime64('2026-11-18T14', 'h').astype(np.int64))])
print(bb.gse_to_gsm_bz(t, np.array([3.31]), np.array([-4.92]))[0])
"""
    r = subprocess.run([sys.executable, "-I", "-c", code], capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    assert float(r.stdout.strip().splitlines()[-1]) == pytest.approx(-5.71, abs=0.05)


def test_pinned_igrf_file_hash():
    assert bb.sha256(bb.IGRF_FILE) == bb.IGRF_SHA256
