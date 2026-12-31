"""정답 개정 이력과 "가장 좋은 정답" 계약 (이슈 #15 완료 조건, ARCH 4-2).

기대값은 규칙에서 나온다: definitive > provisional_gfz > provisional_swpc,
같은 상태면 늦게 받은 것(같은 시각이면 나중에 쌓인 것). 정답은 덮어쓰지 않고 쌓는다.
"""

import itertools
from datetime import timedelta, timezone

import pytest

from db.labels import add_label, best_label, label_history
from db.tests.conftest import utc

BLOCK = utc(2026, 11, 24, 6, 0)
T0 = utc(2026, 11, 24, 9, 30)  # 블록이 끝난 뒤 처음 받은 시각

# 실제로 오는 순서: SWPC 추정 → 하루 뒤 GFZ nowcast → 몇 주 뒤 GFZ 확정
THREE = [
    ("provisional_swpc", "noaa_swpc", "2026-11-24T09:30Z", 4.67, T0),
    ("provisional_gfz", "gfz_nowcast", "v2026-11-25", 5.0, T0 + timedelta(days=1)),
    ("definitive", "gfz_definitive", "v2026-12-14", 5.333, T0 + timedelta(days=20)),
]


def test_three_labels_best_is_definitive_and_history_keeps_three(conn):
    """완료 조건: 같은 블록에 정답 3개 → 최선 1개 선택, 개정 이력 3행 유지."""
    ids = [add_label(conn, BLOCK, *row) for row in THREE]
    assert all(isinstance(i, int) for i in ids) and len(set(ids)) == 3

    best = best_label(conn, BLOCK)
    assert (best.status, best.kp, best.source, best.id) == ("definitive", 5.333, "gfz_definitive", ids[2])

    history = label_history(conn, BLOCK)
    assert [(h.status, h.source, h.source_ref, h.kp, h.received_at) for h in history] == THREE


@pytest.mark.parametrize("order", list(itertools.permutations(range(3))))
def test_best_does_not_depend_on_arrival_order(conn, order):
    """늦게 온 낮은 등급 정답(예: 확정 뒤에 다시 받은 SWPC 값)이 좋은 정답을 이기지 않는다."""
    for n, i in enumerate(order):
        status, source, ref, kp, _ = THREE[i]
        add_label(conn, BLOCK, status, source, ref, kp, T0 + timedelta(hours=n))
    assert best_label(conn, BLOCK).status == "definitive"
    assert len(label_history(conn, BLOCK)) == 3


def test_gfz_beats_swpc_when_no_definitive(conn):
    add_label(conn, BLOCK, "provisional_gfz", "gfz_nowcast", "a", 3.0, T0)
    add_label(conn, BLOCK, "provisional_swpc", "noaa_swpc", "b", 3.67, T0 + timedelta(hours=1))
    assert best_label(conn, BLOCK).kp == 3.0


def test_same_status_revised_latest_received_wins(conn):
    add_label(conn, BLOCK, "provisional_swpc", "noaa_swpc", "r1", 4.0, T0)
    add_label(conn, BLOCK, "provisional_swpc", "noaa_swpc", "r2", 4.33, T0 + timedelta(hours=1))
    assert best_label(conn, BLOCK).kp == 4.33
    assert [h.kp for h in label_history(conn, BLOCK)] == [4.0, 4.33]


def test_revision_in_same_second_is_kept_and_wins(conn):
    """Codex 검토 1: 같은 초(마이크로초만 다름)에 받은 개정도 둘 다 남고, 늦은 것이 이긴다."""
    first = utc(2026, 11, 24, 9, 30, 0, 100)
    second = utc(2026, 11, 24, 9, 30, 0, 900)
    add_label(conn, BLOCK, "provisional_swpc", "noaa_swpc", "r1", 4.0, first)
    add_label(conn, BLOCK, "provisional_swpc", "noaa_swpc", "r2", 4.33, second)
    history = label_history(conn, BLOCK)
    assert [(h.kp, h.received_at) for h in history] == [(4.0, first), (4.33, second)]
    assert best_label(conn, BLOCK).kp == 4.33


def test_same_received_time_later_revision_wins(conn):
    """받은 시각까지 같으면 나중에 쌓인 개정(id 큰 것)."""
    a = add_label(conn, BLOCK, "provisional_swpc", "noaa_swpc", "r1", 4.0, T0)
    b = add_label(conn, BLOCK, "provisional_swpc", "noaa_swpc", "r2", 4.33, T0)
    assert b > a
    assert best_label(conn, BLOCK).id == b


def test_refetch_of_same_original_is_not_stacked(conn):
    """같은 원본(출처·source_ref 같음)을 다시 받은 것은 한 번만."""
    assert add_label(conn, BLOCK, "provisional_swpc", "noaa_swpc", "f1", 2.33, T0) is not None
    assert add_label(conn, BLOCK, "provisional_swpc", "noaa_swpc", "f1", 2.33, T0 + timedelta(minutes=10)) is None
    assert len(label_history(conn, BLOCK)) == 1


def test_same_kp_from_other_source_is_kept(conn):
    """Codex 검토 4: 상태·Kp가 같아도 출처가 다르면 수신 기록을 남긴다."""
    add_label(conn, BLOCK, "provisional_swpc", "noaa_swpc", "f1", 2.33, T0)
    add_label(conn, BLOCK, "provisional_swpc", "noaa_swpc_mirror", "f1", 2.33, T0 + timedelta(minutes=5))
    assert [h.source for h in label_history(conn, BLOCK)] == ["noaa_swpc", "noaa_swpc_mirror"]


def test_same_kp_new_original_version_is_kept(conn):
    """같은 출처라도 원본 버전이 새로 나왔으면(source_ref 다름) 값이 같아도 수신 기록이다."""
    add_label(conn, BLOCK, "provisional_gfz", "gfz_nowcast", "v1", 3.0, T0)
    add_label(conn, BLOCK, "provisional_gfz", "gfz_nowcast", "v2", 3.0, T0 + timedelta(hours=6))
    assert len(label_history(conn, BLOCK)) == 2


def test_same_original_with_different_kp_is_an_error(conn):
    add_label(conn, BLOCK, "provisional_swpc", "noaa_swpc", "f1", 2.33, T0)
    with pytest.raises(ValueError, match="같은 원본"):
        add_label(conn, BLOCK, "provisional_swpc", "noaa_swpc", "f1", 2.67, T0 + timedelta(minutes=10))


def test_blocks_are_independent_and_missing_block_is_none(conn):
    nxt = BLOCK + timedelta(hours=3)
    add_label(conn, BLOCK, "definitive", "gfz_definitive", "v", 1.0, T0)
    add_label(conn, nxt, "provisional_swpc", "noaa_swpc", "f", 7.0, T0 + timedelta(hours=3))
    assert best_label(conn, BLOCK).kp == 1.0
    assert best_label(conn, nxt).kp == 7.0
    assert best_label(conn, BLOCK - timedelta(hours=3)) is None


def test_other_timezone_is_same_block(conn):
    """KST 15:00 = UTC 06:00 블록."""
    kst = timezone(timedelta(hours=9))
    from datetime import datetime

    add_label(conn, datetime(2026, 11, 24, 15, 0, tzinfo=kst), "definitive", "gfz_definitive", "v", 2.0, T0)
    assert best_label(conn, BLOCK).kp == 2.0


@pytest.mark.parametrize(
    "start",
    [
        utc(2026, 11, 24, 7, 0),  # 3시간 경계 아님
        utc(2026, 11, 24, 6, 0, 1),  # 정각에서 1초
        utc(2026, 11, 24, 6, 0, 0, 1),  # 정각에서 1마이크로초
    ],
)
def test_rejects_non_block_start(conn, start):
    with pytest.raises(ValueError):
        add_label(conn, start, "definitive", "gfz_definitive", "v", 2.0, T0)


def test_rejects_naive_datetime_and_unknown_status(conn):
    from datetime import datetime

    with pytest.raises(ValueError):
        add_label(conn, datetime(2026, 11, 24, 6, 0), "definitive", "x", "v", 2.0, T0)
    with pytest.raises(ValueError):
        add_label(conn, BLOCK, "definitive", "x", "v", 2.0, datetime(2026, 11, 24, 9, 0))
    with pytest.raises(ValueError):
        add_label(conn, BLOCK, "final", "x", "v", 2.0, T0)


@pytest.mark.parametrize("kp, ok", [(0.0, True), (9.0, True), (-0.01, False), (9.01, False)])
def test_kp_range_is_checked_by_db(conn, backend, kp, ok):
    if ok:
        assert add_label(conn, BLOCK, "definitive", "gfz_definitive", "v", kp, T0)
    else:
        with backend.refused(conn):
            add_label(conn, BLOCK, "definitive", "gfz_definitive", "v", kp, T0)


def test_status_and_original_key_checked_by_db_even_without_helper(conn, backend):
    sql = ("INSERT INTO labels (block_start, status, source, source_ref, kp, received_at)"
           " VALUES (?, ?, 'x', 'r', 2.0, ?)")
    with backend.refused(conn):
        backend.run(conn, sql, ("2026-11-24T06:00:00.000000Z", "final", "2026-11-24T09:00:00.000000Z"))
    backend.run(conn, sql, ("2026-11-24T06:00:00.000000Z", "definitive", "2026-11-24T09:00:00.000000Z"))
    with backend.refused(conn):  # 같은 원본 키
        backend.run(conn, sql, ("2026-11-24T06:00:00.000000Z", "definitive", "2026-11-25T09:00:00.000000Z"))
