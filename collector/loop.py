"""collector 컨테이너의 반복 실행 (이슈 #22). `python -m collector.loop` — 끝나지 않는다.

한 바퀴(tick) = 5분마다(결정 017 Q50, collector.obs.run.INTERVAL_S)
1. 관측·정답 수집 한 회차(collector.obs.run_once) — 회차마다 collector_runs 한 행
2. 예보가 "할 때"면 발행 한 번(collector.forecast.issue_once) + 채점(score_pending)
   - 할 때 = 블록 경계 t의 10분 뒤부터, 그 블록에 아직 발행하지 못했고, 직전 시도에서 30분이 지났을 때
   - 입력 부족·모델 없음이면 30분 뒤 다시(한 블록에 최대 6번). 발행했으면 다음 블록까지 쉰다
   - 시도 기록은 메모리에만 둔다: 컨테이너가 다시 뜨면 바로 한 번 더 시도할 수 있고, 이미 발행한 블록은
     issue_once가 DB를 보고 건너뛴다(두 번 발행하지 않음)
3. 사진 받기(DB와 무관, 1·2가 실패해도 돈다 — #21): **1·2와 다른 스레드에서 따로 5분마다**(Q101) — 사진 서버가
   느려도 관측·예보 5분 주기가 밀리지 않고, 한쪽 한 바퀴가 실패해도 다른 쪽은 계속 돈다. 일정이 된 것만
   - 지구 실사(collector.earth_image, 계약 6·10·18절)·적외선 구름(collector.earth_ir, 11절): 10분마다, 서로 따로
   - 태양(collector.sun_image, 13·20절): 10분마다(10분 칸, 결정 018), 한 번에 최대 SUN_BUDGET_S초. 예산이 다 돼 일부만 받았으면(partial)
     다음 바퀴에 이어서(처음 4일치 채우기)
   - 전 지구 구름(collector.earth_global, 20절, #187): 20분마다(원천은 매시, 관측 뒤 약 35~40분에 올라옴),
     한 번에 최대 GLOBAL_BUDGET_S초, partial이면 다음 바퀴에 이어서(처음 4일치 96장)
   - ISS 궤도 요소(collector.sky_iss, 24절, #207): 5분마다 확인, 요청은 마지막 요청(상태 볼륨)에서 정확히 2시간 뒤(CelesTrak 규칙), images/sky/iss.json
   - 유성(collector.sky_meteors, 26절, #207): 6시간마다 GMN 일일 궤적 파일, images/sky/meteors.json(72시간)
   - 번개(collector.sky_lightning, 26절, #207): 10분마다 GOES-19 GLM 10분 칸당 20초 파일 하나, images/sky/lightning.json(60시간)
   - 밝은 혜성(collector.sky_comets, 25절, #207): 1시간마다 확인, 파일이 하루 지났을 때만 MPC 목록 + Horizons 약 20번, images/sky/comets.json
   - 실패해도 다음 주기까지 기다린다(원천 사이트에 몰아서 다시 요청하지 않음). 한쪽 실패가 다른 쪽을 막지 않음
한 바퀴가 실패해도(DB·네트워크) 로그를 남기고 다음 바퀴에서 다시 한다. DB 연결은 바퀴마다 새로 연다.
"""
from __future__ import annotations

import contextlib
import logging
import os
import threading
import time
from datetime import UTC, datetime, timedelta
from pathlib import Path

from collector.forecast.inputs import block_of
from collector.forecast.issue import ISSUE_DELAY, issue_once, make_http_predict
from collector.forecast.score import score_pending
from collector.metrics_file import CollectorMetrics
from collector.obs.run import INTERVAL_S, Validators, run_once

log = logging.getLogger(__name__)

FORECAST_RETRY = timedelta(minutes=30)


class ForecastSchedule:
    def __init__(self):
        self.last_try: dict[datetime, datetime] = {}  # 블록 시작 → 마지막 시도 시각
        self.issued: set[datetime] = set()

    def due(self, now: datetime) -> bool:
        t = block_of(now)
        if now < t + ISSUE_DELAY or t in self.issued:
            return False
        last = self.last_try.get(t)
        return last is None or now - last >= FORECAST_RETRY

    def record(self, now: datetime, status: str) -> None:
        t = block_of(now)
        self.last_try = {t: now}  # 지난 블록 기록은 버린다
        self.issued = {t} if status in ("issued", "skipped") else set()


IMAGE_EVERY = {"earth": timedelta(minutes=10), "earth_ir": timedelta(minutes=10), "sun": timedelta(minutes=10),
               "earth_global": timedelta(minutes=20), "sun304": timedelta(hours=1),  # 304Å는 1시간 칸(#245, 계약 27절)
               "sun_live": timedelta(minutes=10),  # #177 망원 해 일렁임: 최근 1시간 2분 칸(계약 29절), 10분마다 새 칸 약 5장
               "sky_comets": timedelta(hours=1),  # #207: 1시간마다 확인, 실제로는 파일이 하루 지났을 때만 받음(sky_comets.run_once)
               "sky_iss": timedelta(minutes=5),  # #207: 5분마다 확인 — 2시간 규칙은 sky_iss.run_once가 상태 볼륨의 마지막 요청 시각으로 지킴(바퀴가 2시간 조금 전에 오면 다음 바퀴에, Codex 검토 734c7b8 ①)
               "sky_meteors": timedelta(hours=6), "sky_lightning": timedelta(minutes=10)}  # #207: GMN은 6시간마다 갱신, GLM은 10분 칸
IMAGE_SLACK = timedelta(seconds=30)  # 바퀴 시작 시각이 조금씩 밀려도 10분 일정이 15분으로 미뤄지지 않게
SUN_BUDGET_S = 120.0  # 태양 한 회차 최대 시간(사진 바퀴가 길어져 지구 10분 일정이 밀리지 않게)
SUN304_BUDGET_S = 60.0  # 304Å 한 회차 최대 시간(처음 4일 97장을 채울 때만 길고, 그 뒤는 한 시간에 한 장)
SUN_LIVE_BUDGET_S = 60.0  # #177 한 회차 최대 시간(한 장 약 4~5초 — 처음 31장은 2~3회차, 그 뒤는 10분에 약 5장)
COMETS_BUDGET_S = 60.0  # 혜성 Horizons 질의 최대 시간(약 20번 × 1~2초)
GLOBAL_BUDGET_S = 100.0  # 전 지구 구름 한 회차 최대 시간(한 장 7 MB 받기 + 바꾸기 약 2~9초). 태양과 합쳐도 5분 바퀴 안


class ImageSchedule:
    """사진 종류별 마지막 시도 시각(메모리). 컨테이너가 다시 뜨면 바로 한 번씩 받는다."""

    def __init__(self, every: dict[str, timedelta] | None = None):
        self.every = dict(every or IMAGE_EVERY)
        self.last: dict[str, datetime] = {}

    def due(self, name: str, now: datetime) -> bool:
        last = self.last.get(name)
        return last is None or now - last >= self.every[name] - IMAGE_SLACK


def images_tick(now: datetime, schedule: ImageSchedule, jobs: dict) -> dict[str, str]:
    """일정이 된 사진 받기만 돌린다. jobs = {이름: now → 결과 문자열}. 돌려주는 값 = 이번에 돈 것의 결과(예외는 "error")."""
    results: dict[str, str] = {}
    for name, job in jobs.items():
        if not schedule.due(name, now):
            continue
        schedule.last[name] = now  # 실패해도 다음 주기까지 기다림
        try:
            results[name] = job(now)
        except Exception:  # noqa: BLE001 — 사진 하나가 바퀴 전체를 멈추지 않게
            log.exception("사진 받기 %s 실패 — 다음 주기에 다시", name)
            results[name] = "error"
        if results[name] == "partial":  # 태양: 예산 시간이 다 돼 일부만 → 다음 바퀴에 이어서
            del schedule.last[name]
    return results


def image_jobs(earth_dir: Path, sun_dir: Path) -> dict:  # pragma: no cover — 실제 네트워크(모듈별 테스트가 run_once를 봄)
    from collector import earth_global, earth_image, earth_ir, sky_comets, sky_iss, sky_lightning, sky_meteors, sun_image, sun_live

    return {
        "earth": lambda now: earth_image.run_once(earth_image.http_fetch, earth_dir, now),
        "earth_ir": lambda now: earth_ir.run_once(earth_image.http_fetch, earth_dir / "ir", now),
        "sun": lambda now: sun_image.run_once(sun_image.http_fetch, sun_dir, now, budget_s=SUN_BUDGET_S, pause_s=0.2),
        "earth_global": lambda now: earth_global.run_once(
            earth_global.http_fetch, earth_dir / "global", now, budget_s=GLOBAL_BUDGET_S, pause_s=0.2),
        "sun304": lambda now: sun_image.run_once(sun_image.http_fetch, sun_dir / "304", now, budget_s=SUN304_BUDGET_S,
                                                 pause_s=0.2, ch=sun_image.CH304),
        # #177 망원 해 일렁임(계약 29절): Helioviewer에서 최근 1시간 2분 칸, 사진 폴더 아래 live/
        "sun_live": lambda now: sun_live.run_once(sun_live.http_json, sun_live.http_bytes, sun_dir / "live", now,
                                                  budget_s=SUN_LIVE_BUDGET_S),
        # #207: 하늘 자료는 사진과 같은 images 볼륨의 sky/ (caddy가 /images/sky/로 줌)
        "sky_comets": lambda now: sky_comets.run_once(sky_comets.http_fetch, earth_dir.parent / "sky", now,
                                                      budget_s=COMETS_BUDGET_S),
        # #207: 하늘 자료는 사진과 같은 images 볼륨의 sky/ (caddy가 /images/sky/로 줌, 계약 23절)
        # 마지막 요청 시각은 상태 볼륨에(다시 떠도 2시간 규칙 유지, Codex 검토 2a0d975 ③)
        # 간격은 바퀴 시작(now)이 아니라 요청 직전 실제 시각으로(앞 사진 받기 시간만큼 밀림, Codex 검토 1a6919e)
        "sky_iss": lambda now: sky_iss.run_once(sky_iss.http_fetch, earth_dir.parent / "sky", now,
                                                Path(os.environ.get("COLLECTOR_STATE_DIR", "/state")),
                                                clock=sky_iss.utc_now),
        "sky_meteors": lambda now: sky_meteors.run_once(sky_meteors.http_fetch, earth_dir.parent / "sky", now),
        "sky_lightning": lambda now: sky_lightning.run_once(sky_lightning.http_fetch, earth_dir.parent / "sky", now),
    }


def tick(conn, now: datetime, schedule: ForecastSchedule, *, collect, predict, on_issue=None) -> str | None:
    """관측 한 회차 + 예보 차례면 발행. 돌려주는 값 = 이번 예보 결과(차례가 아니면 None, #195 지표).
    on_issue(status)는 발행 직후·채점 전에 불린다 — 채점이 실패해도 이미 발행한 예보는 지표에 남게"""
    collect(conn)
    if schedule.due(now):
        r = issue_once(conn, now, predict)
        schedule.record(now, r.status)
        log.info("예보: %s %s", r.status, r.reason)
        if on_issue is not None:
            on_issue(r.status)
        log.info("채점: %d건", score_pending(conn, now))
        return r.status
    return None


def obs_step(open_conn, now: datetime, schedule: ForecastSchedule, metrics: CollectorMetrics, *, collect, predict) -> None:
    """관측·예보 한 바퀴 + 수집기 지표(#195). open_conn() = DB 연결을 주고 끝나면 닫는 with 블록.
    관측과 예보·채점은 따로 센다(Codex 재검토 e4f320b):
    - obs 성공 = 그 회차의 collector_runs.ok(태양풍 두 원본 저장, 결정 017 Q51)와 같은 값. 관측 회차가 끝난 뒤
      예보 발행·채점에서 예외가 나도 관측 결과는 그대로(성공이면 마지막 성공 시각도 갱신). 관측 전·중 예외면 실패
    - 예보 발행 결과는 발행 직후 센다(채점이 실패해도 빠지지 않음). 발행 자체가 예외면 error
    - 채점은 발행 뒤에 따로 ok·fail
    예외는 지표를 남긴 뒤 다시 던진다(run_every가 로그를 남기고 다음 바퀴로)"""
    collected_ok: bool | None = None  # None = 관측 회차가 끝나지 않음
    issued = False

    def collect_once(conn) -> None:
        nonlocal collected_ok
        collected_ok = collect(conn) is True

    def on_issue(status: str) -> None:
        nonlocal issued
        issued = True
        metrics.forecast(status)

    due = schedule.due(now)  # tick 안에서 같은 now로 같은 판정(발행 전 예외인지 가르는 데만 씀)
    try:
        with open_conn() as conn:
            tick(conn, now, schedule, collect=collect_once, predict=predict, on_issue=on_issue)
    except Exception:
        metrics.step("obs", collected_ok is True)
        if collected_ok is not None and due:
            if issued:
                metrics.score(False)
            else:
                metrics.forecast("error")
        raise
    metrics.step("obs", collected_ok is True)
    if issued:
        metrics.score(True)


def run_every(interval_s: float, step, stop: threading.Event, name: str) -> None:
    """stop이 켜질 때까지 interval_s마다 step()을 부른다. 한 바퀴가 실패해도 로그만 남기고 다음 바퀴(멈추지 않음)."""
    while not stop.is_set():
        started = time.monotonic()
        try:
            step()
        except Exception:  # noqa: BLE001 — 한 바퀴 실패가 반복을 끝내지 않게
            log.exception("%s 한 바퀴 실패 — 다음 바퀴에서 다시", name)
        stop.wait(max(0.0, interval_s - (time.monotonic() - started)))


def start_loops(loops: dict, stop: threading.Event) -> list[threading.Thread]:
    """loops = {이름: (간격 초, step)}. 이름마다 따로 스레드를 띄운다 — 하나가 느리거나 실패해도 다른 것은 제 주기대로."""
    threads = [threading.Thread(target=run_every, args=(every, step, stop, name), name=name, daemon=True)
               for name, (every, step) in loops.items()]
    for t in threads:
        t.start()
    return threads


def main() -> None:  # pragma: no cover — 컨테이너 안에서만 돈다(배포 확인이 본다)
    from db.migrate import connect

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    url = os.environ["DATABASE_URL"]
    state = os.environ.get("COLLECTOR_STATE_DIR")
    validators = Validators(Path(state) / "obs_validators.json" if state else None)
    predict = make_http_predict(os.environ.get("API_URL", "http://api:8000"))
    schedule = ForecastSchedule()
    images = ImageSchedule()
    jobs = image_jobs(Path(os.environ.get("EARTH_IMAGE_DIR", "/images/earth")),
                      Path(os.environ.get("SUN_IMAGE_DIR", "/images/sun")))
    metrics = CollectorMetrics(os.environ.get("OPS_METRICS_DIR"))  # #195: node-exporter textfile이 읽음(없으면 쓰지 않음)

    def obs_loop_step() -> None:
        obs_step(lambda: contextlib.closing(connect(url)), datetime.now(UTC), schedule, metrics,
                 collect=lambda c: run_once(c, validators=validators), predict=predict)

    def image_step() -> None:
        # 사진은 DB와 따로: DB가 안 돼도 화면의 지구·태양은 계속 새로 받는다(#21)
        for name, result in images_tick(datetime.now(UTC), images, jobs).items():
            log.info("사진 %s: %s", name, result)
            metrics.image(name, result)

    stop = threading.Event()
    threads = start_loops({"관측·예보": (INTERVAL_S, obs_loop_step),"사진": (INTERVAL_S, image_step)}, stop)
    for t in threads:
        t.join()


if __name__ == "__main__":
    main()
