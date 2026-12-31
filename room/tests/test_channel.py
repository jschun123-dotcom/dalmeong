"""계약 21절(#182): 듣는 공용 채널 {ch} → 스냅샷 people[].ch (LED 색). 기대값은 계약 규칙에서."""
import pytest

from room.state import Room

WALL = 1_795_500_000_180


def _joined():
    r = Room(max_clients=30, wall_ms=lambda: WALL)
    assert r.join("a", 0.0) == 1
    return r


def _ch(r, ch, t, sid="a"):
    return r.receive(sid, "channel", ({"ch": ch},), t)


def test_default_channel_is_zero_moonlight():
    assert _joined().snapshot(WALL)["people"][0]["ch"] == 0


@pytest.mark.parametrize("ch", [-1, 0, 7, 15])
def test_valid_channel_shows_in_snapshot(ch):
    r = _joined()
    assert _ch(r, ch, 0.1).accepted
    assert r.snapshot(WALL)["people"][0]["ch"] == ch


@pytest.mark.parametrize("data", [{"ch": -2}, {"ch": 16}, {"ch": 1.0}, {"ch": True}, {"ch": "1"}, {}, {"ch": 1, "x": 1}])
def test_bad_channel_dropped_and_unchanged(data):
    r = _joined()
    out = r.receive("a", "channel", (data,), 0.1)
    assert not out.accepted and out.reason == "invalid"
    assert r.snapshot(WALL)["people"][0]["ch"] == 0


def test_third_channel_in_one_second_rate_limited_then_window_moves():
    r = _joined()
    assert _ch(r, 1, 0.0).accepted
    assert _ch(r, 2, 0.5).accepted
    out = _ch(r, 3, 0.9)
    assert not out.accepted and out.reason == "rate"
    assert _ch(r, 4, 1.0).accepted  # 0.0이 창 (0.0, 1.0] 밖
    assert r.snapshot(WALL)["people"][0]["ch"] == 4
