"""#42 지형 받기 스크립트의 계약: 라벨 읽기, 위경도→픽셀, 받을 바이트 범위, 높이 u16 변환, 기울기 빼기.
기대값은 PDS 라벨 값(경계 위경도·행 길이)에서 계산한다. 네트워크·Pillow 없이 돈다."""

import math

import numpy as np
import pytest

from scripts import terrain_a11 as t

# 실제 DTM 라벨에서 필요한 줄만 옮김(NAC_DTM_APOLLO11_E008N0234.IMG)
DTM_LABEL = """
RECORD_TYPE   = FIXED_LENGTH
RECORD_BYTES  = 8444
FILE_RECORDS  = 13979
LABEL_RECORDS = 1
^IMAGE        = 2
    CENTER_LATITUDE              = 1.0 <DEG>
    CENTER_LONGITUDE             = 180.0 <DEG>
    MAP_RESOLUTION               = 15161.67521207 <PIX/DEG>
    MAP_SCALE                    = 2.0000000000006 <METERS/PIXEL>
    MAXIMUM_LATITUDE             = 1.23650584 <DEG>
    MINIMUM_LATITUDE             = 0.31464201 <DEG>
    EASTERNMOST_LONGITUDE        = 23.51150435 <DEG>
    WESTERNMOST_LONGITUDE        = 23.37231647 <DEG>
    LINE_PROJECTION_OFFSET       = 18747.5 <PIXEL>
    SAMPLE_PROJECTION_OFFSET     = 2374376.5 <PIXEL>
    LINES                      = 13978
    LINE_SAMPLES               = 2111
    SAMPLE_TYPE                = PC_REAL
    SAMPLE_BITS                = 32
    CORE_NULL                  = 16#FF7FFFFB#
"""


@pytest.fixture
def lab():
    return t.parse_label(DTM_LABEL)


def test_parse_label_reads_size_and_null(lab):
    assert (lab.record_bytes, lab.image_record, lab.lines, lab.samples) == (8444, 2, 13978, 2111)
    assert lab.record_bytes == lab.samples * lab.sample_bits // 8  # 한 행 = 한 레코드
    assert lab.core_null < -3e38  # 16#FF7FFFFB# = float32 −3.40282e38 근처


def test_label_bounds_map_to_image_edges(lab):
    # 라벨의 최대 위도·서쪽 끝 경도는 첫 행·첫 열 가장자리(±1 픽셀), 최소 위도·동쪽 끝은 마지막 행·열
    line_top, sample_west = t.latlon_to_pixel(lab, 1.23650584, 23.37231647)
    line_bot, sample_east = t.latlon_to_pixel(lab, 0.31464201, 23.51150435)
    assert abs(line_top) <= 1 and abs(sample_west) <= 1
    assert abs(line_bot - lab.lines) <= 1 and abs(sample_east - lab.samples) <= 1


def test_crop_window_size_is_metres_over_scale(lab):
    crop = {"west": 1300.0, "east": 1100.0, "south": 1200.0, "north": 1200.0}
    l0, nl, c0, nc = t.crop_window(lab, 0.6741, 23.4730, crop)
    assert (nl, nc) == (1200, 1200)  # 2400 m / 2 m
    line, sample = t.latlon_to_pixel(lab, 0.6741, 23.4730)
    assert c0 == round(sample - 650) and l0 == round(line - 600)


def test_crop_window_outside_raises(lab):
    with pytest.raises(ValueError):
        t.crop_window(lab, 0.6741, 23.4730, {"west": 100.0, "east": 2000.0, "south": 100.0, "north": 100.0})


def test_row_byte_range_skips_label_record(lab):
    # ^IMAGE = 2 → 영상은 두 번째 레코드부터. 행 10~12(3행)의 바이트
    assert t.row_byte_range(lab, 10, 3) == (8444 * 11, 8444 * 14 - 1)


def test_to_u16_roundtrip_within_half_step():
    h = np.array([-27.0, -3.21, 0.0, 7.5])
    lo, hi = -27.0, 7.5
    v = t.to_u16(h, lo, hi)
    assert v.dtype == np.dtype("<u2") and v[0] == 0 and v[-1] == 65535
    back = lo + v / 65535 * (hi - lo)
    assert np.max(np.abs(back - h)) <= (hi - lo) / 65535 / 2 + 1e-12


def test_remove_plane_keeps_bumps_and_reports_slope():
    r = c = 41
    yy, xx = np.mgrid[0:r, 0:c].astype(float)
    bump = np.zeros((r, c))
    bump[20, 20] = -10.0  # 크레이터 하나
    step = 4.0
    # 동쪽(열)으로 칸마다 −0.05 m = −12.5 m/km, 남쪽(행)으로 +0.04 m = +10 m/km
    h = 5.0 - 0.05 * xx + 0.04 * yy + bump
    flat, slope = t.remove_plane(h, step)
    assert math.isclose(slope["eastMPerKm"], -12.5, abs_tol=0.2)
    assert math.isclose(slope["southMPerKm"], 10.0, abs_tol=0.2)
    # 굴곡 깊이는 그대로(주변 대비 −10 m), 기울기는 없어짐
    assert math.isclose(flat[20, 20] - flat[20, 25], -10.0, abs_tol=0.05)
    assert abs(flat[0, 0] - flat[-1, -1]) < 0.1
