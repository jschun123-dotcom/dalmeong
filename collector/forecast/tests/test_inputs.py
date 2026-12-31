"""입력 계산 계약 (이슈 #20 완료 조건, ARCHITECTURE 4-1). DB 없이 순수 함수만.

기대값은 손으로 계산한 값이다(코드로 다시 계산하지 않음).
"""

from datetime import UTC, datetime, timedelta

import pytest

from collector.forecast.inputs import block_mean, block_of, f32, minute_values

NAN = float("nan")


def test_block_mean_hand_computed():
    # 앞 90분 400, 뒤 90분 500 → (90×400 + 90×500) / 180 = 450
    assert block_mean([400.0] * 90 + [500.0] * 90) == 450.0
    # 1, 2, …, 180의 평균 = (1 + 180) / 2 = 90.5
    assert block_mean([float(i) for i in range(1, 181)]) == 90.5
    # 음수(Bz): 120분 −4, 60분 +2 → (−480 + 120) / 180 = −2
    assert block_mean([-4.0] * 120 + [2.0] * 60) == -2.0


def test_exactly_half_is_not_missing():
    # 180분 중 90분만 값이 있음(정확히 절반) → 결측 아님. 평균은 있는 값으로만: 10, 20 각 45분 → 15
    assert block_mean([10.0] * 45 + [20.0] * 45) == 15.0


def test_less_than_half_is_missing():
    assert block_mean([10.0] * 89) is None  # 89분 < 90분 → 결측
    assert block_mean([]) is None


def test_nan_and_none_do_not_count_as_valid():
    # 값 90개 중 하나가 NaN, 하나가 None → 유효 88개 < 90 → 결측
    assert block_mean([1.0] * 88 + [NAN, None]) is None
    # 유효 90개 + NaN 10개 → 평균 1
    assert block_mean([1.0] * 90 + [NAN] * 10) == 1.0


def test_minute_values_merge_same_minute():
    t = datetime(2026, 11, 24, 3, 0, tzinfo=UTC)
    rows = [(t, 400.0), (t.replace(second=30), 410.0),  # 같은 분 두 값 → 405
            (t + timedelta(minutes=1), None),          # 값 없음 → 그 분은 없음
            (t + timedelta(minutes=2), NAN)]
    assert minute_values(rows) == {t: 405.0}


@pytest.mark.parametrize("now, start", [
    ("2026-11-24T06:10:00Z", "2026-11-24T06:00:00Z"),
    ("2026-11-24T05:59:59Z", "2026-11-24T03:00:00Z"),
    ("2026-11-24T00:00:00Z", "2026-11-24T00:00:00Z"),
    ("2026-11-24T23:59:00Z", "2026-11-24T21:00:00Z"),
])
def test_block_of(now, start):
    assert block_of(datetime.fromisoformat(now)) == datetime.fromisoformat(start)


def test_f32():
    assert f32(None) is None
    assert f32(452.1) == 452.1000061035156  # float32에 가장 가까운 값
    assert f32(f32(452.1)) == f32(452.1)
    assert f32(2.0) == 2.0
