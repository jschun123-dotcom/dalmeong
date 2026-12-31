"""계약: 구름 움직임 보간 흐름 만들기(#43). 값 뜻(128 + 이동 × SCALE)·칸 평균·10분 쌍·아틀라스 자리. numpy만 씀."""

import numpy as np

from scripts.make_cloud_flow import CELL, SCALE, block_mean, decode_flow, encode_flow, flow_pairs, pack_atlas


def test_encode_decode_roundtrip_and_meaning():
    f = np.array([[[1.0, -2.5], [0.0, 0.0]]], np.float32)
    img = encode_flow(f)
    assert img[0, 0, 0] == 128 + 1 * SCALE  # R = 오른쪽
    assert img[0, 0, 1] == 128 - 2.5 * SCALE  # G = 아래쪽(+), 위로 2.5px
    assert img[0, 1, 0] == 128 and img[0, 1, 2] == 0
    np.testing.assert_allclose(decode_flow(img), f, atol=0.5 / SCALE)


def test_encode_clips_to_byte_range():
    img = encode_flow(np.array([[[100.0, -100.0]]], np.float32))
    assert img[0, 0, 0] == 255 and img[0, 0, 1] == 1


def test_block_mean_to_cell():
    n = CELL * 8
    flow = np.zeros((n, n, 2), np.float32)
    flow[:8, :8, 0] = 2.0  # 첫 칸만
    out = block_mean(flow)
    assert out.shape == (CELL, CELL, 2)
    assert out[0, 0, 0] == 2.0 and out[0, 1, 0] == 0.0


def test_pairs_only_exact_ten_minutes():
    t = ["2026-11-17T03:00:00Z", "2026-11-17T03:10:00Z", "2026-11-17T03:30:00Z", "2026-11-17T03:40:00Z"]
    assert flow_pairs([{"observedAtUtc": x} for x in t]) == [(0, 1), (2, 3)]


def test_atlas_places_cells_row_major_and_fills_empty_with_zero_motion():
    c = np.full((4, 4, 3), 200, np.uint8)
    atlas = pack_atlas([c, c, c], grid=2)
    assert atlas.shape == (8, 8, 3)
    assert (atlas[0:4, 4:8] == 200).all()  # 칸 1 = 0행 1열
    assert (atlas[4:8, 0:4] == 200).all()  # 칸 2 = 1행 0열
    assert (atlas[4:8, 4:8, :2] == 128).all()  # 빈칸 = 이동 없음
