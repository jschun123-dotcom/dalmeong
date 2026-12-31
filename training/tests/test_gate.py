"""게이트 계약 테스트 — 기대값은 규칙(ARCHITECTURE 5-2, 결정 007)에서 계산한다."""
import json

from training import gate


def ev(cand_rmse=0.74, cand_storm=1.60, storm_blocks=409,
       cur_rmse=0.75, cur_storm=1.62, pers_rmse=0.86, first=False):
    def s(r, st):
        return {"rmse": r, "storm_rmse": st, "storm_blocks": storm_blocks}
    return {
        "first_model": first,
        "candidate": s(cand_rmse, cand_storm),
        "current": None if first else s(cur_rmse, cur_storm),
        "persistence": s(pers_rmse, 1.90),
    }


def check(result, gid):
    return next(c for c in result["checks"] if c["id"] == gid)

def test_all_pass():
    r = gate.judge(ev())
    assert r["pass"] is True


def test_g1_equal_to_persistence_fails():
    assert check(gate.judge(ev(cand_rmse=0.86, pers_rmse=0.86, cur_rmse=0.90)), "G1")["pass"] is False


def test_g2_exactly_plus_001_passes():
    assert check(gate.judge(ev(cand_rmse=0.76, cur_rmse=0.75)), "G2")["pass"] is True


def test_g2_over_plus_001_fails():
    assert check(gate.judge(ev(cand_rmse=0.7601, cur_rmse=0.75)), "G2")["pass"] is False


def test_g3_exactly_plus_003_passes():
    assert check(gate.judge(ev(cand_storm=1.65, cur_storm=1.62)), "G3")["pass"] is True


def test_g3_over_plus_003_fails():
    assert check(gate.judge(ev(cand_storm=1.6501, cur_storm=1.62)), "G3")["pass"] is False


def test_g3_exactly_cap_passes():
    assert check(gate.judge(ev(cand_storm=1.70, cur_storm=1.69)), "G3")["pass"] is True


def test_g3_over_cap_fails():
    assert check(gate.judge(ev(cand_storm=1.7001, cur_storm=1.69)), "G3")["pass"] is False


def test_g3_399_blocks_fails():
    assert gate.judge(ev(storm_blocks=399))["pass"] is False


def test_g3_400_blocks_is_judged():
    assert check(gate.judge(ev(storm_blocks=400)), "G3")["pass"] is True


def test_first_model_skips_g2_and_uses_cap_only():
    assert gate.judge(ev(first=True, cand_storm=1.70))["pass"] is True


def test_first_model_over_cap_fails():
    assert gate.judge(ev(first=True, cand_storm=1.71))["pass"] is False


def test_first_model_still_needs_g1():
    assert gate.judge(ev(first=True, cand_rmse=0.90, pers_rmse=0.86))["pass"] is False

def write(tmp_path, data):
    p = tmp_path / "eval.json"
    p.write_text(json.dumps(data), encoding="utf-8")
    return p


def test_main_exit_0_on_pass(tmp_path):
    assert gate.main([str(write(tmp_path, ev()))]) == 0


def test_main_exit_1_on_fail(tmp_path):
    assert gate.main([str(write(tmp_path, ev(storm_blocks=10)))]) == 1


def test_main_exit_2_on_missing_file(tmp_path):
    assert gate.main([str(tmp_path / "없음.json")]) == 2


def test_main_exit_2_on_missing_key(tmp_path):
    bad = ev()
    del bad["candidate"]
    assert gate.main([str(write(tmp_path, bad))]) == 2


# ---- 검토 반영(Codex f2d4bdd): 입력 검사와 상한 경계 ----

def test_g3_tiny_over_cap_fails():
    # 반올림으로 봐주면 안 됨: 1.7000004는 상한 초과
    assert check(gate.judge(ev(cand_storm=1.7000004, cur_storm=1.69)), "G3")["pass"] is False


import pytest


@pytest.mark.parametrize("bad", [
    {"first_model": "false"},                       # 문자열
    {"candidate": {"rmse": -0.1, "storm_rmse": 1.6, "storm_blocks": 409}},   # 음수
    {"candidate": {"rmse": float("inf"), "storm_rmse": 1.6, "storm_blocks": 409}},  # 무한대
    {"candidate": {"rmse": 0.74, "storm_rmse": 1.6, "storm_blocks": 409.5}},  # 정수 아님
])
def test_bad_input_is_error(tmp_path, bad):
    data = ev(); data.update(bad)
    assert gate.main([str(write(tmp_path, data))]) == 2
