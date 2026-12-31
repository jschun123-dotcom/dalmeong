"""'게이트 3일 연속 불합격' 판정 계약 (이슈 #23 정의, AGENTS 무한 반복 방지 5).

- retrain 실행만, 날짜(UTC)별 하루 하나: 합격이 한 번이라도 있으면 합격한 날, 아니고 불합격이 있으면 막힌 날
- 새 표본 부족·게이트 자체 오류·실행 누락은 세지 않는다(늘리지도 끊지도 않음)
- 연속 = 최근부터 거꾸로 센 막힌 날 수, 3 이상이면 알림
"""
import json

import pytest

from training import history as h


def run(date, gate, outcome=None, mode="retrain"):
    outcome = outcome or {"passed": "promotable", "failed": "gate_failed", None: "no_new_samples", "error": "gate_failed"}[gate]
    return {"date": date, "mode": mode, "gate": gate, "outcome": outcome}


@pytest.mark.parametrize("runs, want", [
    ([], 0),
    ([run("2026-11-21", "failed")], 1),
    ([run("2026-11-21", "failed"), run("2026-11-22", "failed")], 2),
    ([run("2026-11-21", "failed"), run("2026-11-22", "failed"), run("2026-11-23", "failed")], 3),
    # 합격한 날이 끊는다
    ([run("2026-11-21", "failed"), run("2026-11-22", "passed"), run("2026-11-23", "failed")], 1),
    # 새 표본 부족·게이트 오류·누락(11-23 없음)은 세지도 끊지도 않음
    ([run("2026-11-20", "failed"), run("2026-11-21", None), run("2026-11-22", "failed"),
      run("2026-11-24", "error"), run("2026-11-25", "failed")], 3),
    # 같은 날 두 번: 하나라도 합격이면 합격한 날(순서 무관)
    ([run("2026-11-21", "failed"), run("2026-11-22", "passed"), run("2026-11-22", "failed")], 0),
    ([run("2026-11-22", "failed"), run("2026-11-22", "failed")], 1),  # 같은 날 두 번 막혀도 하루
    # bootstrap은 세지 않음
    ([run("2026-11-21", "failed", mode="bootstrap"), run("2026-11-22", "failed", mode="bootstrap")], 0),
    # 기록 순서가 섞여도 날짜로
    ([run("2026-11-23", "failed"), run("2026-11-21", "passed"), run("2026-11-22", "failed")], 2),
])
def test_gate_fail_streak(runs, want):
    assert h.gate_fail_streak(runs) == want


def test_alert_threshold_is_three_days():
    assert h.ALERT_DAYS == 3


def test_cli_add_and_streak_with_broken_line(tmp_path, capsys):
    hist = tmp_path / "history.jsonl"
    hist.write_text("not json\n")  # 망가진 줄은 건너뜀
    res = tmp_path / "result.json"
    for i, d in enumerate(["2026-11-21", "2026-11-22", "2026-11-23"]):
        res.write_text(json.dumps({"outcome": "gate_failed", "version": f"v{i}", "gate": {"status": "failed"}}))
        assert h.main(["add", str(hist), str(res), "--date", d, "--run", str(i), "--mode", "retrain", "--promote", "skipped"]) == 0
    capsys.readouterr()
    assert h.main(["streak", str(hist)]) == 0
    assert capsys.readouterr().out.strip() == "3"
    last = json.loads(hist.read_text().splitlines()[-1])
    assert last == {"date": "2026-11-23", "run": "2", "mode": "retrain", "outcome": "gate_failed", "gate": "failed",
                    "version": "v2", "promote": "skipped"}


def test_cli_streak_without_history_file(tmp_path, capsys):
    assert h.main(["streak", str(tmp_path / "none.jsonl")]) == 0
    assert capsys.readouterr().out.strip() == "0"
