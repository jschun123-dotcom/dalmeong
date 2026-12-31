"""room 규칙 계약 (docs/contracts-1A.md 1·7절 "테스트 경계값 — 1단계 A"). 시계를 주입해 경계를 정확히 맞춘다.

socket.io 없이 room.state.Room만 본다. 소켓으로 실제 주고받는 것은 test_room.py.
"""
import json
import math

import pytest

from room.state import Room, payload_size

WALL = 1_795_500_000_180


def _room(max_clients=30):
    return Room(max_clients=max_clients, wall_ms=lambda: WALL)


def _joined(t=0.0):
    r = _room()
    assert r.join("a", t) == 1
    return r


MOVE = {"x": 3.21, "y": 0.0, "z": -12.4, "yaw": 1.57}


# ---- 입장·퇴장·인원 상한 ----
def test_30th_join_ok_31st_refused():
    r = _room()
    ids = [r.join(f"s{i}", 0.0) for i in range(30)]
    assert ids == list(range(1, 31))
    assert r.join("s30", 0.0) is None
    assert r.n == 30


def test_leave_frees_seat_and_smallest_id_is_reused():
    r = _room()
    for i in range(3):
        r.join(f"s{i}", 0.0)
    r.leave("s1")
    assert r.n == 2
    assert r.join("new", 0.0) == 2
    r.leave("nobody")  # 없는 sid 퇴장은 조용히
    assert r.n == 3


def test_pending_face_of_leaver_not_sent_to_new_person_with_same_id():
    r = _room()
    r.join("a", 0.0)
    r.join("b", 0.0)
    assert r.receive("a", "face", ({"face_id": 3},), 0.0).accepted
    assert r.receive("b", "face", ({"face_id": 5},), 0.0).accepted
    r.leave("a")
    assert r.join("c", 0.05) == 1  # a의 id 1을 다시 씀
    assert r.snapshot(WALL)["faces"] == [{"id": 2, "face_id": 5}]  # 남은 사람 표정은 그대로


# ---- 크기 ----
def test_payload_size_is_compact_utf8_json():
    assert payload_size({"a": 1}) == len('{"a":1}')
    assert payload_size({"k": "한"}) == len('{"k":""}') + 3  # 한글 1자 = UTF-8 3바이트
    assert payload_size({"b": b"\x00"}) is None  # 바이너리는 직렬화 불가


def _ping_of_size(n):
    data = {"t0": int("1" * (n - len('{"t0":}')))}
    assert payload_size(data) == n
    return data


def test_message_256_bytes_kept_257_dropped():
    r = _joined()
    assert r.receive("a", "ping", (_ping_of_size(256),), 0.0).accepted
    out = r.receive("a", "ping", (_ping_of_size(257),), 0.1)
    assert not out.accepted and out.reason == "too_big"


def test_korean_counts_as_utf8_bytes_at_the_257_boundary():
    r = _joined()
    base = len('{"x":0,"y":0,"z":0,"yaw":0,"memo":""}')
    # 256B: 크기는 통과, 필드가 더 있어 형식에서 버림 / 257B: 크기에서 버림
    for size, reason in ((256, "invalid"), (257, "too_big")):
        extra = size - base
        memo = "한" * (extra // 3) + "a" * (extra % 3)
        data = {"x": 0, "y": 0, "z": 0, "yaw": 0, "memo": memo}
        assert payload_size(data) == size
        assert r.receive("a", "move", (data,), float(size)).reason == reason


@pytest.mark.parametrize("args", [([1, 2],), ("move",), (b"\x00\x01",), ({"x": b"\x00"},), (MOVE, MOVE), ()])
def test_data_must_be_one_json_object(args):
    r = _joined()
    out = r.receive("a", "move", args, 0.0)
    assert not out.accepted
    assert r.dropped == 1


# ---- move ----
def test_move_is_reflected_rounded_in_next_snapshot():
    r = _joined()
    assert r.receive("a", "move", ({"x": 3.214, "y": 0, "z": -12.405, "yaw": 1.5708},), 0.0).accepted
    p = r.snapshot(WALL)["people"][0]
    assert p == {"id": 1, "x": 3.21, "y": 0.0, "z": -12.4, "yaw": 1.57, "head": 0.0, "jet": False, "pose": "stand", "seat": None, "hold": None, "ch": 0}  # hold: 계약 22절, jet: 23절, ch: 21절


# ---- move.head (계약 19절, #10): 선택 필드, 몸 기준 고개 각도 ±1.22 ----
def test_move_head_is_optional_and_reflected_rounded():
    r = _joined()
    assert r.receive("a", "move", ({**MOVE, "head": -0.7854},), 0.0).accepted
    assert r.snapshot(WALL)["people"][0]["head"] == -0.79
    # 예전 클라이언트(head 없음)도 반영, 그때 head는 0으로
    assert r.receive("a", "move", (MOVE,), 0.5).accepted
    assert r.snapshot(WALL)["people"][0]["head"] == 0.0


@pytest.mark.parametrize("ok,bad", [(1.22, 1.23), (-1.22, -1.23)])
def test_move_head_range(ok, bad):
    r = _joined()
    assert r.receive("a", "move", ({**MOVE, "head": ok},), 0.0).accepted
    before = r.snapshot(WALL)["people"][0]
    assert r.receive("a", "move", ({**MOVE, "x": 1.0, "head": bad},), 0.5).reason == "invalid"
    assert r.snapshot(WALL)["people"][0] == {**before}  # 버린 move는 위치도 바꾸지 않음


@pytest.mark.parametrize("value", [math.nan, math.inf, True, "0.5", None])
def test_move_head_rejects_non_numbers(value):
    assert _joined().receive("a", "move", ({**MOVE, "head": value},), 0.0).reason == "invalid"



# ---- move.jet (계약 23절, #157): 선택 필드, 분사 중이면 true ----
def test_move_jet_is_reflected_and_defaults_false():
    r = _joined()
    assert r.receive("a", "move", ({**MOVE, "y": 0.05, "jet": True},), 0.0).accepted  # 낮은 높이에서도 그대로
    assert r.snapshot(WALL)["people"][0]["jet"] is True
    # 예전 클라이언트(jet 없음)도 반영, 그때 jet은 false로
    assert r.receive("a", "move", (MOVE,), 0.5).accepted
    assert r.snapshot(WALL)["people"][0]["jet"] is False


@pytest.mark.parametrize("value", [1, 0, "true", None, 1.0])
def test_move_jet_rejects_non_bool(value):
    assert _joined().receive("a", "move", ({**MOVE, "jet": value},), 0.0).reason == "invalid"


def test_snapshot_with_jet_30_people_fits_4kb():
    r = Room()
    for i in range(30):
        r.join(f"s{i}", 0.0)
        r.receive(f"s{i}", "move", ({"x": -49.99, "y": 19.99, "z": -49.99, "yaw": -3.14, "head": -1.22, "jet": True},), 0.0)
    snap = r.snapshot(WALL)
    assert all(p["jet"] is True for p in snap["people"])
    assert len(json.dumps(snap, separators=(",", ":")).encode()) <= 4096


def test_snapshot_with_head_30_people_fits_4kb():
    r = Room()
    for i in range(30):
        r.join(f"s{i}", 0.0)
        r.receive(f"s{i}", "move", ({"x": -49.99, "y": 19.99, "z": -49.99, "yaw": -3.14, "head": -1.22},), 0.0)
    snap = r.snapshot(WALL)
    assert len(json.dumps(snap, separators=(",", ":")).encode()) <= 4096


@pytest.mark.parametrize(
    "key,ok,bad",
    [("x", 50.0, 50.01), ("x", -50.0, -50.01), ("z", 50.0, 50.01), ("y", 20.0, 20.01),
     ("y", 0.0, -0.01), ("yaw", 3.15, 3.16), ("yaw", -3.15, -3.16)],
)
def test_move_range_boundaries(key, ok, bad):
    r = _joined()
    assert r.receive("a", "move", ({**MOVE, key: ok},), 0.0).accepted
    assert r.receive("a", "move", ({**MOVE, key: bad},), 0.5).reason == "invalid"


@pytest.mark.parametrize("value", [math.nan, math.inf, True, "1.0", None])
def test_move_rejects_non_numbers(value):
    r = _joined()
    assert r.receive("a", "move", ({**MOVE, "x": value},), 0.0).reason == "invalid"


@pytest.mark.parametrize("data", [{"x": 1, "y": 0, "z": 0}, {**MOVE, "extra": 1}])
def test_move_rejects_missing_or_extra_fields(data):
    assert _joined().receive("a", "move", (data,), 0.0).reason == "invalid"


def test_move_rate_moving_one_second_window():
    r = _joined()
    for i in range(12):  # T = 0.000 ~ 0.550
        assert r.receive("a", "move", (MOVE,), i * 0.05).accepted
    assert r.receive("a", "move", (MOVE,), 0.999).reason == "rate"  # 13번째
    assert r.receive("a", "move", (MOVE,), 1.000).accepted  # 첫 것(0.000)이 창 밖


def test_rate_drops_do_not_count_toward_move_limit():
    r = _joined()
    for i in range(12):
        r.receive("a", "move", (MOVE,), 0.0)
    for _ in range(5):
        assert r.receive("a", "move", (MOVE,), 0.5).reason == "rate"
    assert r.receive("a", "move", (MOVE,), 1.0).accepted  # 반영된 12개만 창 밖으로


# ---- face ----
@pytest.mark.parametrize("fid", [0, 7, True, "2", 2.0, None])
def test_face_id_invalid(fid):
    assert _joined().receive("a", "face", ({"face_id": fid},), 0.0).reason == "invalid"


@pytest.mark.parametrize("fid", [1, 6])
def test_face_id_valid_and_in_next_snapshot_only(fid):
    r = _joined()
    assert r.receive("a", "face", ({"face_id": fid},), 0.0).accepted
    assert r.snapshot(WALL)["faces"] == [{"id": 1, "face_id": fid}]
    assert r.snapshot(WALL + 100)["faces"] == []  # 지난 스냅샷 이후 것만


@pytest.mark.parametrize("t0", [0.0, 0.1])
def test_face_gap_0299_dropped_0300_kept(t0):
    r = _joined()
    assert r.receive("a", "face", ({"face_id": 1},), t0).accepted
    assert r.receive("a", "face", ({"face_id": 2},), t0 + 0.299).reason == "rate"
    assert r.receive("a", "face", ({"face_id": 3},), t0 + 0.300).accepted  # 마지막 "반영된" 것 기준
    assert [f["face_id"] for f in r.snapshot(WALL)["faces"]] == [1, 3]


# ---- ping ----
def test_ping_ack_has_integer_server_ms():
    out = _joined().receive("a", "ping", ({"t0": 1795500000123},), 0.0)
    assert out.accepted and out.ack == {"server_ms": WALL}
    assert type(out.ack["server_ms"]) is int


def test_third_ping_in_one_second_dropped_without_ack():
    r = _joined()
    assert r.receive("a", "ping", ({"t0": 1},), 0.0).ack
    assert r.receive("a", "ping", ({"t0": 2},), 0.5).ack
    out = r.receive("a", "ping", ({"t0": 3},), 0.9)
    assert out.reason == "rate" and out.ack is None
    assert r.receive("a", "ping", ({"t0": 4},), 1.0).ack  # 첫 것이 창 밖


# ---- pose·seat (1단계 B, 계약 1절 + 11절: 자리 0~14) ----
OK = {"ok": True}
INVALID = {"ok": False, "error": "invalid"}


def _two(t=0.0):
    r = _room()
    r.join("a", t)
    r.join("b", t)
    return r


def _pose(r, sid, pose, seat, t=0.0):
    return r.receive(sid, "pose", ({"pose": pose, "seat": seat},), t)


def _people(r):
    return {p["id"]: (p["pose"], p["seat"]) for p in r.snapshot(WALL)["people"]}


def test_empty_seat_ok_taken_seat_refused():
    r = _two()
    assert _pose(r, "a", "sit", 4).ack == OK
    out = _pose(r, "b", "sit", 4)
    assert out.ack == {"ok": False, "error": "seat_taken"} and not out.accepted
    assert r.dropped == 0  # 자리 다툼은 버림이 아니라 정상 응답
    assert _people(r) == {1: ("sit", 4), 2: ("stand", None)}


def test_seat_range_is_0_to_14():
    r = _two()
    assert _pose(r, "a", "sit", 0).ack == OK
    assert _pose(r, "b", "sit", 14).ack == OK
    for bad in (15, -1):
        r2 = _joined()
        assert _pose(r2, "a", "sit", bad).ack == INVALID


@pytest.mark.parametrize(
    "data",
    [
        {"pose": "jump", "seat": None},
        {"pose": "sit", "seat": True},  # bool은 정수로 보지 않음
        {"pose": "sit", "seat": 4.0},
        {"pose": "sit", "seat": "4"},
        {"pose": "stand", "seat": 3},  # 서면서 자리 번호 [추론]
        {"pose": "sit"},  # 필드 빠짐
        {"pose": "sit", "seat": 1, "x": 0},  # 필드 더 있음
        {"pose": ["sit"], "seat": None},
    ],
)
def test_bad_pose_gets_invalid_ack(data):
    r = _joined()
    out = r.receive("a", "pose", (data,), 0.0)
    assert out.ack == INVALID and out.reason == "invalid" and r.dropped == 1
    assert _people(r) == {1: ("stand", None)}


def test_pose_over_256_bytes_and_non_object_get_invalid_ack():
    r = _joined()
    big = {"pose": "sit", "seat": None, "pad": "x" * 240}
    assert payload_size(big) > 256
    assert r.receive("a", "pose", (big,), 0.0).ack == INVALID
    assert r.receive("a", "pose", ("sit",), 0.0).ack == INVALID
    assert r.receive("a", "pose", ({"pose": "sit", "seat": 1}, 2), 0.0).ack == INVALID  # 인자 2개
    assert r.dropped == 3


def test_third_pose_in_one_second_rate_limited_then_window_moves():
    r = _joined()
    assert _pose(r, "a", "sit", 1, 0.0).ack == OK
    assert _pose(r, "a", "stand", None, 0.5).ack == OK
    assert _pose(r, "a", "sit", 2, 0.9).ack == {"ok": False, "error": "rate_limited"}
    assert _pose(r, "a", "sit", 2, 1.0).ack == OK  # 0.0이 창 (0.0, 1.0] 밖


def test_seat_taken_and_invalid_not_counted_toward_pose_rate():
    r = _two()
    assert _pose(r, "a", "sit", 4, 0.0).ack == OK
    assert _pose(r, "b", "sit", 4, 0.1).ack["error"] == "seat_taken"
    assert _pose(r, "b", "sit", 99, 0.2).ack == INVALID
    assert _pose(r, "b", "sit", 5, 0.3).ack == OK
    assert _pose(r, "b", "sit", 6, 0.4).ack == OK  # 반영된 것은 2개뿐


def test_flooded_pose_gets_no_ack():
    r = _joined()
    for i in range(30):
        r.receive("a", "zz", ({},), 0.0)
    out = _pose(r, "a", "sit", 4, 0.0)
    assert out.reason == "flood" and out.ack is None


def test_seat_freed_by_stand_move_to_other_seat_and_leave():
    r = _two()
    assert _pose(r, "a", "sit", 4, 0.0).ack == OK
    assert _pose(r, "a", "stand", None, 0.1).ack == OK  # 일어서면 비움
    assert _pose(r, "b", "sit", 4, 0.2).ack == OK
    assert _pose(r, "b", "sit", 5, 0.3).ack == OK  # 옮기면 4번 비움
    assert _pose(r, "a", "sit", 4, 1.2).ack == OK
    r.leave("a")  # 끊기면 비움
    assert _pose(r, "b", "sit", 4, 1.4).ack == OK
    assert _people(r) == {2: ("sit", 4)}


def test_same_person_same_seat_again_ok_and_floor_sit_needs_no_seat():
    r = _two()
    assert _pose(r, "a", "sit", 7, 0.0).ack == OK
    assert _pose(r, "a", "sit", 7, 0.5).ack == OK
    assert _pose(r, "b", "sit", None, 0.0).ack == OK  # 바닥에 앉기: 누구와도 겹치지 않음
    assert _people(r) == {1: ("sit", 7), 2: ("sit", None)}


def test_fifteen_people_fill_all_seats_sixteenth_refused():
    r = _room()
    for i in range(16):
        r.join(f"s{i}", 0.0)
    for i in range(15):
        assert _pose(r, f"s{i}", "sit", i).ack == OK
    for i in range(15):  # 1초씩 띄워 초당 상한과 섞이지 않게
        assert _pose(r, "s15", "sit", i, float(i)).ack == {"ok": False, "error": "seat_taken"}
    assert sorted(seat for _, seat in _people(r).values() if seat is not None) == list(range(15))


@pytest.mark.parametrize("event", ["\ud800", "move\udfff", "\udc00\ud800"])
def test_event_name_with_lone_surrogate_dropped_without_error(event):
    r = _joined()
    out = r.receive("a", event, ({"face_id": 1},), 0.0)
    assert not out.accepted and out.reason == "unknown"
    assert r.dropped == 1


def test_lone_surrogate_event_names_still_count_toward_flood():
    r = _joined()
    for i in range(30):
        assert r.receive("a", "\ud800", ({},), 0.01 * i).reason == "unknown"
    assert r.receive("a", "\ud800", ({},), 0.5).reason == "flood"
    assert r.dropped == 31


def test_message_from_unjoined_sid_dropped():
    assert _room().receive("ghost", "move", (MOVE,), 0.0).reason == "unknown"


# ---- 연결 전체 상한 ----
def test_flood_30_counted_then_31st_dropped_before_validation():
    r = _joined()
    for i in range(30):
        assert r.receive("a", "zz", ({},), 0.01 * i).reason == "unknown"
    # 31번째는 정상 move라도 검증 없이 버림
    assert r.receive("a", "move", (MOVE,), 0.5).reason == "flood"
    assert r.dropped == 31
    # 창이 지나면 다시 받는다
    assert r.receive("a", "move", (MOVE,), 1.5).accepted


def test_flood_over_4kb_in_window_dropped():
    r = _joined()
    data = {"p": "x" * (256 - len('{"p":""}') - 2)}  # 크기 254 + 이벤트 이름 "zz" 2 = 256
    for i in range(16):  # 16 × 256 = 4096: 넘지 않음
        assert r.receive("a", "zz", (data,), 0.01 * i).reason == "unknown"
    assert r.receive("a", "zz", (data,), 0.2).reason == "flood"  # 4352 > 4096


def test_flood_byte_boundary_exact():
    r = _joined()
    small = {"p": "x" * (250 - len('{"p":""}'))}  # 250 + "zz" 2 = 252
    for i in range(16):
        assert r.receive("a", "zz", (small,), 0.01 * i).reason == "unknown"  # 16 × 252 = 4032
    last = {"p": "x" * (62 - len('{"p":""}'))}  # 62 + 2 = 64 → 합 4096
    assert r.receive("a", "zz", (last,), 0.5).reason == "unknown"
    assert r.receive("a", "zz", ({},), 0.6).reason == "flood"  # 4096 + 4 > 4096


def _burst(r, t, n=31):
    """시각 t에 n개를 보낸다. 마지막 결과를 돌려준다."""
    out = None
    for _ in range(n):
        out = r.receive("a", "zz", ({},), t)
    return out


def _flood(r, start, end, step=0.5):
    """start부터 step마다 31개씩 → 이동 창이 계속 상한을 넘는다. 시각별 마지막 결과를 돌려준다."""
    outs = {}
    k = 0
    while start + k * step <= end + 1e-9:
        t = round(start + k * step, 6)
        outs[t] = _burst(r, t)
        assert outs[t].reason == "flood"
        k += 1
    return outs


def test_sustained_flood_kicks_exactly_10_seconds_after_first_excess():
    r = _joined()
    outs = _flood(r, 0.5, 10.0)  # 첫 초과 0.5초
    assert not any(o.kick for o in outs.values())
    # 직전 묶음(10.0)이 창 안에 있어 계속 초과
    assert not r.receive("a", "zz", ({},), 10.499).kick  # 9.999초: 유지
    assert r.receive("a", "zz", ({},), 10.5).kick  # 10.000초: 끊김("rate")


def test_sustained_flood_not_kicked_before_10_seconds_even_across_10_buckets():
    # 입장 기준 1초 칸으로 세면 0.99~9.01(8.02초)이 칸 10개라 끊겼다 → 경과 시간으로 세야 한다
    r = _joined(0.0)
    outs = _flood(r, 0.99, 8.99)
    assert not r.receive("a", "zz", ({},), 9.01).kick
    assert not any(o.kick for o in outs.values())


def test_flood_streak_resets_when_a_normal_window_comes_between():
    r = _joined()
    _flood(r, 0.5, 5.0)
    # 5.0 묶음 뒤 1.0초 동안 없음 → 6.0에 첫 메시지를 받은 순간 창 (5.0, 6.0]은 1개(정상) → 연속이 끊김
    _flood(r, 6.0, 15.5)
    assert not r.receive("a", "zz", ({},), 15.999).kick  # 새 첫 초과(6.0)부터 9.999초
    assert r.receive("a", "zz", ({},), 16.0).kick


def test_steady_flood_at_window_edge_kicks_after_10_seconds():
    # 540B(이벤트 이름 포함)를 0.125초마다: 이동 창은 어느 순간에도 8개 4320B > 4096B로 계속 초과.
    # t−1.0에 받은 것이 t에 빠지는 것과 t에 새로 받는 것이 같은 순간이라, 그 사이에 정상 창은 없다.
    r = _joined()
    data = {"p": "x" * (538 - len('{"p":""}'))}  # 크기 538 + "zz" 2 = 540
    assert payload_size(data) + 2 == 540
    step = 0.125  # 2의 거듭제곱 분수라 부동소수 오차 없음
    first = 7 * step  # 8번째(0.875초)에 처음 4320B
    for k in range(88):
        t = k * step
        out = r.receive("a", "zz", (data,), t)
        if t < first:
            assert out.reason == "too_big"  # 아직 창 안: 256B 상한에서 버림
            continue
        assert out.reason == "flood"
        assert out.kick == (t - first >= 10.0), t  # 10.75초(9.875초 경과) 유지 / 10.875초 끊김


def test_bursts_in_10_consecutive_buckets_with_normal_windows_between_never_kick():
    # 1초 칸 0~11마다 몰리지만, 1.99초 간격마다 정상 이동 창이 끼어 있다 → 버림만, 끊지 않음
    r = _joined()
    for k in range(6):
        for t in (2 * k, 2 * k + 1.99):
            out = _burst(r, t)
            assert out.reason == "flood" and not out.kick


# ---- 스냅샷 ----
def test_snapshot_shape_seq_and_ts():
    r = _room()
    assert r.snapshot(WALL) is None  # 0명: 보내지 않음
    r.join("a", 0.0)
    r.join("b", 0.0)
    s0 = r.snapshot(WALL)
    s1 = r.snapshot(WALL + 100)
    assert set(s0) == {"ts_ms", "seq", "n", "people", "faces"}
    assert (s0["seq"], s1["seq"]) == (0, 1)  # 프로세스 시작 0, 1씩
    assert s0["ts_ms"] == WALL and s1["ts_ms"] > s0["ts_ms"]
    assert s0["n"] == 2 and [p["id"] for p in s0["people"]] == [1, 2]


def test_dropped_counter_sums_all_drops():
    r = _joined()
    r.receive("a", "zz", ({},), 0.0)
    r.receive("a", "face", ({"face_id": 0},), 0.0)
    r.receive("a", "move", (MOVE,), 0.0)
    assert r.dropped == 2
