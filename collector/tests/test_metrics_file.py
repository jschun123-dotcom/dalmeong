"""#195 수집기 지표 파일: node-exporter textfile이 읽는 Prometheus 글자 형식, 바퀴별 성공·실패·마지막 성공 시각."""

from __future__ import annotations

import contextlib
import re
from datetime import UTC, datetime, timedelta

from collector.metrics_file import FILE_NAME, CollectorMetrics
from db.tests.conftest import backend, conn  # noqa: F401  (fixture: SQLite + 있으면 Postgres)


def read(path) -> str:
    return (path / FILE_NAME).read_text(encoding="utf-8")


def value(text: str, name: str) -> float | None:
    m = re.search(rf"^{re.escape(name)} ([0-9.e+-]+)$", text, re.M)
    return float(m.group(1)) if m else None


def test_관측_바퀴_성공과_실패_마지막_성공_시각(tmp_path):
    t = iter([1000.0, 2000.0, 3000.0])
    m = CollectorMetrics(tmp_path, clock=lambda: next(t))
    m.step("obs", True)
    m.step("obs", False)
    text = read(tmp_path)
    assert value(text, 'dalmeong_collector_runs_total{result="ok",step="obs"}') == 1
    assert value(text, 'dalmeong_collector_runs_total{result="fail",step="obs"}') == 1
    assert value(text, 'dalmeong_collector_last_success_timestamp_seconds{step="obs"}') == 1000.0  # 실패는 시각을 바꾸지 않음


def test_사진_결과_실패는_failed와_error_모르는_글자는_other(tmp_path):
    m = CollectorMetrics(tmp_path, clock=lambda: 50.0)
    for r in ["updated", "unchanged", "partial", "failed", "error", "weird"]:
        m.image("sun", r)
    text = read(tmp_path)
    assert value(text, 'dalmeong_collector_runs_total{result="ok",step="image_sun"}') == 4  # updated·unchanged·partial·weird
    assert value(text, 'dalmeong_collector_runs_total{result="fail",step="image_sun"}') == 2
    assert value(text, 'dalmeong_collector_image_results_total{image="sun",result="other"}') == 1
    assert "weird" not in text


def test_예보_발행_결과(tmp_path):
    m = CollectorMetrics(tmp_path)
    m.forecast("issued")
    m.forecast("input_missing")
    m.forecast("???")
    text = read(tmp_path)
    assert value(text, 'dalmeong_forecast_issue_total{status="issued"}') == 1
    assert value(text, 'dalmeong_forecast_issue_total{status="input_missing"}') == 1
    assert value(text, 'dalmeong_forecast_issue_total{status="other"}') == 1


# ---------- 통합: 실제 관측 회차(run_once + DB)와 지표가 같은 판정(collector_runs.ok)을 쓰는지 ----------
def _obs_turn(conn, metrics, answers, t):
    from collector.loop import ForecastSchedule, obs_step
    from collector.obs.run import run_once
    from collector.obs.tests.test_run import FakeFetch

    obs_step(lambda: contextlib.nullcontext(conn), t, ForecastSchedule(), metrics,
             collect=lambda c: run_once(c, FakeFetch(answers), clock=lambda: t), predict=None)


def test_원본_저장이_실패한_회차는_지표도_실패_마지막_성공_시각은_그대로(backend, conn, tmp_path):  # noqa: F811
    from collector.obs.tests.test_run import all_ok, runs

    t1 = datetime(2026, 11, 19, 9, 1, tzinfo=UTC)  # 블록 시작 직후: 예보 차례 아님(관측만)
    t2 = t1 + timedelta(minutes=5)
    clock = iter([1000.0, 2000.0])
    m = CollectorMetrics(tmp_path, clock=lambda: next(clock))
    _obs_turn(conn, m, all_ok(), t1)
    broken = {**all_ok("v2"), "plasma": RuntimeError("원본 서버 503")}  # 태양풍 원본 하나 실패 → 예외 없이 ok=False
    _obs_turn(conn, m, broken, t2)

    assert runs(backend, conn) == [(t1, True), (t2, False)]
    text = read(tmp_path)
    assert value(text, 'dalmeong_collector_runs_total{result="ok",step="obs"}') == 1
    assert value(text, 'dalmeong_collector_runs_total{result="fail",step="obs"}') == 1
    assert value(text, 'dalmeong_collector_last_success_timestamp_seconds{step="obs"}') == 1000.0


# 관측 저장이 성공한 뒤 예보 발행·채점에서 예외(Codex 재검토 e4f320b): 관측은 성공 그대로, 예보·채점만 따로 실패
T_DUE = datetime(2026, 11, 19, 9, 11, tzinfo=UTC)  # 09시 블록 + 11분: 예보 차례


def _boom(*_a, **_k):
    raise RuntimeError("DB 끊김")


def test_관측_성공_뒤_발행이_예외면_관측은_성공_예보는_error(backend, conn, tmp_path, monkeypatch):  # noqa: F811
    import pytest

    from collector import loop
    from collector.obs.tests.test_run import all_ok, runs

    monkeypatch.setattr(loop, "issue_once", _boom)
    m = CollectorMetrics(tmp_path, clock=lambda: 1000.0)
    with pytest.raises(RuntimeError):
        _obs_turn(conn, m, all_ok(), T_DUE)

    assert runs(backend, conn) == [(T_DUE, True)]
    text = read(tmp_path)
    assert value(text, 'dalmeong_collector_runs_total{result="ok",step="obs"}') == 1
    assert value(text, 'dalmeong_collector_runs_total{result="fail",step="obs"}') is None
    assert value(text, 'dalmeong_collector_last_success_timestamp_seconds{step="obs"}') == 1000.0
    assert value(text, 'dalmeong_forecast_issue_total{status="error"}') == 1
    assert value(text, 'dalmeong_forecast_score_runs_total{result="fail"}') is None


def test_발행_뒤_채점이_예외면_발행은_남고_채점만_실패(backend, conn, tmp_path, monkeypatch):  # noqa: F811
    import pytest

    from collector import loop
    from collector.forecast.issue import Result
    from collector.obs.tests.test_run import all_ok, runs

    monkeypatch.setattr(loop, "issue_once", lambda *_a, **_k: Result("issued"))
    monkeypatch.setattr(loop, "score_pending", _boom)
    m = CollectorMetrics(tmp_path, clock=lambda: 1000.0)
    with pytest.raises(RuntimeError):
        _obs_turn(conn, m, all_ok(), T_DUE)

    assert runs(backend, conn) == [(T_DUE, True)]
    text = read(tmp_path)
    assert value(text, 'dalmeong_collector_runs_total{result="ok",step="obs"}') == 1
    assert value(text, 'dalmeong_collector_last_success_timestamp_seconds{step="obs"}') == 1000.0
    assert value(text, 'dalmeong_forecast_issue_total{status="issued"}') == 1  # 이미 발행한 예보는 빠지지 않음
    assert value(text, 'dalmeong_forecast_score_runs_total{result="fail"}') == 1


def test_발행·채점이_끝나면_채점_성공(backend, conn, tmp_path, monkeypatch):  # noqa: F811
    from collector import loop
    from collector.forecast.issue import Result
    from collector.obs.tests.test_run import all_ok

    monkeypatch.setattr(loop, "issue_once", lambda *_a, **_k: Result("input_missing"))
    monkeypatch.setattr(loop, "score_pending", lambda *_a, **_k: 0)
    m = CollectorMetrics(tmp_path, clock=lambda: 1000.0)
    _obs_turn(conn, m, all_ok(), T_DUE)
    text = read(tmp_path)
    assert value(text, 'dalmeong_forecast_issue_total{status="input_missing"}') == 1
    assert value(text, 'dalmeong_forecast_score_runs_total{result="ok"}') == 1


def test_경로가_없으면_쓰지_않고_쓰기_실패는_수집을_멈추지_않음(tmp_path):
    CollectorMetrics(None).step("obs", True)  # 예외 없음
    blocker = tmp_path / "file"
    blocker.write_text("x")
    CollectorMetrics(blocker / "sub").step("obs", True)  # 폴더를 못 만듦 → 경고만
    assert not (tmp_path / FILE_NAME).exists()
