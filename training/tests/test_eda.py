"""EDA(#54) 계약: PSI 정의값, 재학습 분할(고정 시험 구간 제외), numbers.json만으로 만든 보고서. matplotlib 없이 돈다."""
import json

import numpy as np
import pytest

from training.eda import psi, year_of


def test_같은_분포면_0():
    x = np.arange(1000, dtype=float)
    assert psi(x, x) == pytest.approx(0.0, abs=1e-12)


def test_알려진_이동():
    # 기준 0..999 → 10분위 칸마다 10%. 비교 자료가 위쪽 두 칸(800..999)에 반씩 몰리면
    # 그 두 칸은 0.5, 나머지 8칸은 0(→ 1e-4로 자름)
    ref = np.arange(1000, dtype=float)
    cur = np.arange(800, 1000, dtype=float)
    want = 2 * (0.5 - 0.1) * np.log(0.5 / 0.1) + 8 * (1e-4 - 0.1) * np.log(1e-4 / 0.1)
    assert psi(ref, cur) == pytest.approx(want, rel=1e-9)


def test_결측은_빼고_계산():
    ref = np.arange(1000, dtype=float)
    cur = np.concatenate([np.arange(1000, dtype=float), [np.nan] * 50])
    assert psi(ref, cur) == pytest.approx(0.0, abs=1e-12)


def test_연도():
    t = np.array(["1995-01-01T06", "2025-12-31T21"], dtype="datetime64[h]")
    assert year_of(t).tolist() == [1995, 2025]


# ── 재학습 분할: 운영 게이트와 같게 고정 시험 구간(2020~2025)을 학습에서 뺀다(ARCHITECTURE 5-1) ──


def _blocks():
    from training import rules

    t = np.arange(np.datetime64("1995-01-01T06", "h"), np.datetime64("2026-01-01T00", "h"), 3)
    return t, rules.split_of(t), np.ones(t.shape, bool)


def test_재학습에_고정_시험_구간이_없다():
    from training.eda import retrain_rows

    t, part, ok = _blocks()
    for Y in range(2016, 2026):
        assert not (retrain_rows(t, part, ok, Y) & (part == "test")).any(), Y


def test_재학습은_그해_직전까지():
    from training.eda import retrain_rows

    t, part, ok = _blocks()
    tr = retrain_rows(t, part, ok, 2018)
    assert tr.tolist() == (t < np.datetime64("2018-01-01T00", "h")).tolist()


def test_2021년_이후_재학습은_t_2020_전_전부():
    from training.eda import retrain_rows

    t, part, ok = _blocks()
    want = (t < np.datetime64("2020-01-01T00", "h")).tolist()
    for Y in (2021, 2025):
        assert retrain_rows(t, part, ok, Y).tolist() == want


def test_결측_행은_재학습에서_뺀다():
    from training.eda import retrain_rows

    t, part, ok = _blocks()
    ok[:10] = False
    assert not retrain_rows(t, part, ok, 2016)[:10].any()


# ── 보고서: numbers.json만으로 eda.md를 만든다(새 출력 폴더) ──


def _numbers():
    from pathlib import Path

    return json.loads((Path(__file__).parents[1] / "reports" / "eda" / "numbers.json").read_text(encoding="utf-8"))


def test_새_폴더에_numbers와_보고서를_만든다(tmp_path):
    from training.eda import write_outputs

    num = _numbers()
    write_outputs(tmp_path / "new", num)
    assert json.loads((tmp_path / "new" / "eda" / "numbers.json").read_text(encoding="utf-8")) == num
    md = (tmp_path / "new" / "eda.md").read_text(encoding="utf-8")
    assert md.startswith("# 데이터 이해(EDA)")
    for k in range(1, 9):
        assert f"## {k}. " in md


def test_저장소_보고서는_저장소_숫자로_만든_것과_같다(tmp_path):
    from pathlib import Path

    from training.eda import render_report

    md = (Path(__file__).parents[1] / "reports" / "eda.md").read_text(encoding="utf-8")
    assert md == render_report(_numbers())


def test_보고서_숫자는_numbers에서_온다():
    from training.eda import render_report

    num = _numbers()
    num["storm_pct_all"], num["rows"] = 12.34, 123456
    md = render_report(num)
    assert "전체 블록의 12.3%" in md and "123,456" in md


def test_오차_태양활동_상관은_옛_모델이_학습하지_않은_해만으로():
    # Codex fa604b3 지적: 학습에 쓴 해(1996~2015)의 오차를 섞지 않은 상관을 따로 보고, 결론은 '상관 있음'까지만
    from training.eda import render_report

    num = _numbers()
    yr = {int(Y): r for Y, r in num["yearly_rmse"].items()}
    py = {int(Y): r for Y, r in num["per_year"].items()}
    ys = [Y for Y in sorted(yr) if Y >= 2016]  # 옛 모델 학습 1995~2015 → 2016년부터 미학습(ARCHITECTURE 5-1)
    old = np.array([yr[Y]["old"] for Y in ys])
    r_kp = np.corrcoef(old, [py[Y]["kp_mean"] for Y in ys])[0, 1]
    r_storm = np.corrcoef(old, [py[Y]["storm_pct"] for Y in ys])[0, 1]
    md = render_report(num)
    assert f"학습하지 않은 해({ys[0]}~{ys[-1]}, {len(ys)}개)의 연도별 RMSE와 그해 Kp 평균의 상관 {r_kp:.2f}, 폭풍 비율과 {r_storm:.2f}" in md
    assert "모델 나이보다" not in md
    assert "[미확인]" in md.split("## 6.")[1].split("## 7.")[0]
