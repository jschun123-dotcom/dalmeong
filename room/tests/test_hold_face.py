"""계약 22절: '잠'(face_id 6) 유지 → 스냅샷 people[].hold. 다른 표정·움직임(수평 0.05 m 초과·점프)이면 None."""
from room.state import Room

WALL = 1_795_500_000_180
MOVE = {"x": 1.0, "y": 0.0, "z": 2.0, "yaw": 0.0}


def _joined():
    r = Room(max_clients=30, wall_ms=lambda: WALL)
    assert r.join("a", 0.0) == 1
    assert r.receive("a", "move", (MOVE,), 0.0).accepted
    return r


def _hold(r):
    return r.snapshot(WALL)["people"][0]["hold"]


def _face(r, fid, t):
    return r.receive("a", "face", ({"face_id": fid},), t).accepted


def _move(r, t, **kw):
    return r.receive("a", "move", ({**MOVE, **kw},), t).accepted


def test_no_hold_by_default_and_for_other_faces():
    r = _joined()
    assert _hold(r) is None
    for i, fid in enumerate([1, 2, 3, 4, 5]):
        assert _face(r, fid, 1.0 + i)
        assert _hold(r) is None


def test_sleep_face_held_across_many_snapshots_for_late_joiner():
    r = _joined()
    assert _face(r, 6, 1.0)
    for _ in range(50):  # 5초 뒤에도(스냅샷 faces[]는 한 번뿐이지만 hold는 계속)
        assert _hold(r) == 6
    assert r.join("b", 6.0) == 2  # 나중에 들어온 사람의 첫 스냅샷에도
    people = {p["id"]: p for p in r.snapshot(WALL)["people"]}
    assert people[1]["hold"] == 6 and people[2]["hold"] is None


def test_other_face_wakes():
    r = _joined()
    assert _face(r, 6, 1.0)
    assert _face(r, 2, 2.0)
    assert _hold(r) is None


def test_small_move_and_turning_keep_sleep_bigger_move_wakes():
    r = _joined()
    assert _face(r, 6, 1.0)
    assert _move(r, 1.1, x=1.05, yaw=1.0)  # 0.05 m까지·돌기만 → 그대로
    assert _hold(r) == 6
    assert _move(r, 1.2, x=1.06)  # 0.06 m → 깸
    assert _hold(r) is None


def test_jump_wakes():
    r = _joined()
    assert _face(r, 6, 1.0)
    assert _move(r, 1.1, y=0.02)
    assert _hold(r) == 6
    assert _move(r, 1.2, y=0.03)
    assert _hold(r) is None


def test_dropped_move_does_not_wake():
    r = _joined()
    assert _face(r, 6, 1.0)
    assert not _move(r, 1.1, x=999.0)  # 범위 밖 → invalid, 반영 안 됨
    assert _hold(r) == 6
