"""collector 반복 실행의 일정 계약 (이슈 #22, 결정 017 Q50, ARCH 4-1). 시각은 손으로 정한 값."""
from datetime import UTC, datetime, timedelta

from collector.forecast.issue import Result
from collector.loop import ForecastSchedule, tick
from collector.obs.run import INTERVAL_S

T = datetime(2026, 11, 24, 6, tzinfo=UTC)


def m(minutes):
    return T + timedelta(minutes=minutes)


def test_collect_interval_is_five_minutes():
    assert INTERVAL_S == 300


def test_forecast_due_from_ten_minutes_after_boundary():
    s = ForecastSchedule()
    assert not s.due(m(9) + timedelta(seconds=59))
    assert s.due(m(10))


def test_retry_every_30_minutes_until_issued_then_wait_for_next_block():
    s = ForecastSchedule()
    s.record(m(10), "input_missing")
    assert not s.due(m(39)) and s.due(m(40))
    s.record(m(40), "issued")
    assert not s.due(m(45)) and not s.due(m(170))   # 같은 블록은 끝까지 쉼
    assert not s.due(m(189)) and s.due(m(190))      # 다음 블록 09:10


def test_no_model_retries_like_input_missing():
    s = ForecastSchedule()
    s.record(m(10), "no_model")
    assert s.due(m(40))


def test_tick_collects_every_time_and_issues_once(monkeypatch):
    calls = []
    monkeypatch.setattr("collector.loop.issue_once", lambda conn, now, predict: calls.append(("issue", now)) or Result("issued"))
    monkeypatch.setattr("collector.loop.score_pending", lambda conn, now: calls.append(("score", now)) or 0)
    s = ForecastSchedule()
    for minute in (5, 10, 15, 20):
        tick(None, m(minute), s, collect=lambda c: calls.append("collect"), predict=None)
    assert calls.count("collect") == 4
    assert [c for c in calls if c != "collect"] == [("issue", m(10)), ("score", m(10))]


# ---- 사진 받기 일정 (#21): 지구 실사·적외선 10분, 태양 1시간, DB와 무관, 서로 막지 않음 ----
from collector.loop import IMAGE_EVERY, IMAGE_SLACK, ImageSchedule, image_jobs, images_tick  # noqa: E402


def fake_jobs(calls, fail=(), results=None):
    def job(name):
        def run(now):
            calls.append((name, now))
            if name in fail:
                raise OSError("네트워크 끊김")
            return (results or {}).get(name, "updated")
        return run
    return {n: job(n) for n in ["earth", "earth_ir", "sun", "earth_global", "sun304"]}


def test_image_intervals():
    assert IMAGE_EVERY == {"earth": timedelta(minutes=10), "earth_ir": timedelta(minutes=10), "sun": timedelta(minutes=10),
                           "earth_global": timedelta(minutes=20), "sun304": timedelta(hours=1),
                           "sun_live": timedelta(minutes=10),  # #177 망원 해 일렁임(계약 29절)
                           "sky_comets": timedelta(hours=1), "sky_iss": timedelta(minutes=5),
                           "sky_meteors": timedelta(hours=6), "sky_lightning": timedelta(minutes=10)}  # #245 304Å 1시간 칸. #207 유성 6시간·번개 10분. #207 혜성: 1시간마다 확인(파일이 하루 지났을 때만 받음), ISS: 5분마다 확인(2시간 규칙은 sky_iss 상태 파일). #187: 원천은 매시, 관측 뒤 약 35~40분. 태양은 10분 칸(결정 018)


def test_first_tick_fetches_all_then_each_on_its_own_interval():
    s, calls = ImageSchedule(), []
    jobs = fake_jobs(calls)
    assert set(images_tick(m(0), s, jobs)) == {"earth", "earth_ir", "sun", "earth_global", "sun304"}  # 컨테이너가 뜨면 바로 한 번씩
    assert images_tick(m(5), s, jobs) == {}                                  # 5분 바퀴: 아직
    assert set(images_tick(m(10), s, jobs)) == {"earth", "earth_ir", "sun"}  # 10분: 지구 둘 + 태양(10분 칸)
    for k in range(3, 13):  # 15·20·…·60분 바퀴
        images_tick(m(5 * k), s, jobs)
    assert len([c for c in calls if c[0] == "sun"]) == 7                    # 태양도 10분마다(10분 칸, 결정 018)
    assert [c[1] for c in calls if c[0] == "earth_global"] == [m(0), m(20), m(40), m(60)]  # 전 지구 구름은 20분마다
    assert len([c for c in calls if c[0] == "earth"]) == 7                  # 0·10·…·60분
    assert [c[1] for c in calls if c[0] == "sun304"] == [m(0), m(60)]       # 304Å는 1시간마다(#245)


def test_tick_start_drift_within_slack_does_not_skip_a_turn():
    s = ImageSchedule()
    s.last["earth"] = m(0)
    assert s.due("earth", m(10) - IMAGE_SLACK)          # 바퀴가 조금 일찍 와도(9분 30초) 받음
    assert not s.due("earth", m(10) - IMAGE_SLACK - timedelta(seconds=1))


def test_one_failure_does_not_block_others_and_waits_for_next_interval():
    s, calls = ImageSchedule(), []
    jobs = fake_jobs(calls, fail={"earth"})
    r = images_tick(m(0), s, jobs)
    assert r == {"earth": "error", "earth_ir": "updated", "sun": "updated", "earth_global": "updated", "sun304": "updated"}
    assert images_tick(m(5), s, jobs) == {}             # 실패해도 5분 뒤에 몰아서 다시 요청하지 않음
    assert images_tick(m(10), s, jobs)["earth"] == "error"


def test_sun_partial_continues_next_tick_until_done():
    s, calls = ImageSchedule(), []
    state = {"sun": "partial"}
    jobs = fake_jobs(calls, results=state)
    images_tick(m(0), s, jobs)
    assert "sun" in images_tick(m(5), s, jobs)          # 처음 7일치 채우는 중: 다음 바퀴에 이어서
    state["sun"] = "updated"
    images_tick(m(10), s, jobs)
    assert "sun" not in images_tick(m(15), s, jobs)     # 다 받았으면 1시간 주기로


def test_image_jobs_wire_the_real_collectors(tmp_path):
    # 서버 수집기가 사진 모듈을 실제로 부르는지(연결이 빠져 지구 사진을 안 받던 문제, #21)
    jobs = image_jobs(tmp_path / "earth", tmp_path / "sun")
    assert set(jobs) == set(IMAGE_EVERY) and all(callable(j) for j in jobs.values())

# ── Q101: 사진 받기는 관측·예보와 다른 스레드에서 따로 (Codex dc89c0c P2) ──
import threading  # noqa: E402
import time  # noqa: E402

from collector.loop import run_every, start_loops  # noqa: E402

FAST = 0.02  # 시험용 관측·예보 간격(초) — 진짜는 300초


def _counter():
    n = {"v": 0}

    def step():
        n["v"] += 1
    return n, step


def test_slow_image_does_not_delay_obs_and_forecast():
    """사진 서버가 느려(한 번 받기에 0.6초 = 관측 간격의 30배) 사진 바퀴가 묶여 있어도 관측·예보는 제 주기대로."""
    obs, obs_step = _counter()
    release = threading.Event()
    image_calls = []

    def slow_image():
        image_calls.append(time.monotonic())
        release.wait(5)

    stop = threading.Event()
    threads = start_loops({"관측·예보": (FAST, obs_step), "사진": (FAST, slow_image)}, stop)
    time.sleep(0.6)
    seen = obs["v"]
    release.set()
    stop.set()
    for t in threads:
        t.join(2)
    assert len(image_calls) == 1  # 사진은 첫 번째 받기에 묶여 있었다
    assert seen >= 0.6 / FAST * 0.4, f"느린 사진 동안 관측·예보 {seen}번 — 밀림"  # 30번 중 적어도 12번
    assert not any(t.is_alive() for t in threads)


def test_image_failures_keep_both_loops_running():
    obs, obs_step = _counter()
    image, _ = _counter()

    def broken_image():
        image["v"] += 1
        raise RuntimeError("사진 서버 오류")

    stop = threading.Event()
    threads = start_loops({"관측·예보": (FAST, obs_step), "사진": (FAST, broken_image)}, stop)
    time.sleep(0.3)
    stop.set()
    for t in threads:
        t.join(2)
    assert image["v"] >= 3  # 실패해도 사진 반복은 끝나지 않고 다음 바퀴에 다시
    assert obs["v"] >= 3


def test_obs_failures_do_not_stop_images():
    image, image_step = _counter()

    def broken_obs():
        raise ConnectionError("DB 없음")

    stop = threading.Event()
    threads = start_loops({"관측·예보": (FAST, broken_obs), "사진": (FAST, image_step)}, stop)
    time.sleep(0.3)
    stop.set()
    for t in threads:
        t.join(2)
    assert image["v"] >= 3


def test_run_every_keeps_interval_from_start_and_stops_promptly():
    calls = []
    stop = threading.Event()
    t = threading.Thread(target=run_every, args=(0.1, lambda: calls.append(time.monotonic()), stop, "시험"))
    t.start()
    time.sleep(0.35)
    stop.set()
    t.join(1)
    assert not t.is_alive()  # 기다리는 중에도 stop이면 바로 끝남
    assert 3 <= len(calls) <= 5
    gaps = [b - a for a, b in zip(calls, calls[1:])]
    assert all(g >= 0.09 for g in gaps)  # 간격보다 자주 돌지 않음(원천 사이트에 몰아서 요청하지 않음)