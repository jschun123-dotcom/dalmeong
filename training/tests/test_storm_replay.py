"""#86 다시 보기 값의 표시 Kp 규칙(계약 3절: 0~9로 자르고 소수 2자리 ROUND_HALF_UP, 적힌 십진수 기준)."""
from training.storm_replay import display_kp


def test_round_half_up_on_written_decimal():
    assert display_kp(4.995) == 5.0  # float로는 4.99499…지만 적힌 값 4.995를 반올림
    assert display_kp(4.994) == 4.99
    assert display_kp(7.765) == 7.77


def test_clipped_to_0_9():
    assert display_kp(-0.3) == 0.0
    assert display_kp(9.4) == 9.0
