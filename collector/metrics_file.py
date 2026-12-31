"""수집기 지표 파일(#195 운영 대시보드): 수집기는 웹 서버가 없으므로 Prometheus 글자 파일을 쓰고, node-exporter의
textfile 수집기가 읽는다(설계안 Q4 추천: 포트를 새로 열지 않음).

- 바퀴별(관측 = obs, 사진 종류별) 성공·실패 수와 마지막 성공 시각, 예보 발행 결과 수·채점 성공·실패 수(관측과 따로)
- 파일은 임시 파일에 다 쓴 뒤 이름을 바꿈(write_to_textfile) — node-exporter가 반쯤 쓴 파일을 읽지 않게
- 쓰기가 실패해도 수집은 멈추지 않음(경고만). 경로가 없으면(로컬·시험) 쓰지 않음
"""

from __future__ import annotations

import logging
import threading
import time
from pathlib import Path

from prometheus_client import CollectorRegistry, Counter, Gauge, write_to_textfile

log = logging.getLogger(__name__)

FILE_NAME = "collector.prom"
FAILED = {"error", "failed"}  # 사진 받기 결과 중 실패(그 밖: updated·unchanged·partial)
KNOWN_RESULTS = {"updated", "unchanged", "partial", "failed", "error"}  # 사진 모듈 run_once의 결과 + 예외(images_tick)
KNOWN_STATUSES = {"issued", "skipped", "input_missing", "no_model", "error"}  # issue.py Result + 발행 중 예외(loop.obs_step)


class CollectorMetrics:
    def __init__(self, directory: str | Path | None, clock=time.time):
        self.path = Path(directory) / FILE_NAME if directory else None
        self.clock = clock
        self._lock = threading.Lock()  # 관측 스레드와 사진 스레드가 같이 씀
        self.registry = CollectorRegistry()
        self.runs = Counter("dalmeong_collector_runs_total", "수집 바퀴 결과 수", ["step", "result"], registry=self.registry)
        self.last_ok = Gauge("dalmeong_collector_last_success_timestamp_seconds", "바퀴별 마지막 성공 시각(유닉스 초)",
                             ["step"], registry=self.registry)
        self.images = Counter("dalmeong_collector_image_results_total", "사진 받기 결과 수", ["image", "result"],
                              registry=self.registry)
        self.forecasts = Counter("dalmeong_forecast_issue_total", "예보 발행 시도 결과 수", ["status"], registry=self.registry)
        # 채점(발행 뒤 score_pending)은 관측·발행과 따로: 마지막 성공 시각 칸(10분 기준)에 넣지 않음 — 예보는 3시간마다라
        self.scores = Counter("dalmeong_forecast_score_runs_total", "예보 채점 결과 수", ["result"], registry=self.registry)

    def step(self, name: str, ok: bool) -> None:
        with self._lock:
            self.runs.labels(step=name, result="ok" if ok else "fail").inc()
            if ok:
                self.last_ok.labels(step=name).set(self.clock())
            self._write()

    def image(self, name: str, result: str) -> None:
        """사진 한 종류의 결과(images_tick의 값). 처음 보는 결과 글자는 other로(줄이 늘지 않게)"""
        r = result if result in KNOWN_RESULTS else "other"
        with self._lock:
            self.images.labels(image=name, result=r).inc()
            ok = result not in FAILED
            self.runs.labels(step=f"image_{name}", result="ok" if ok else "fail").inc()
            if ok:
                self.last_ok.labels(step=f"image_{name}").set(self.clock())
            self._write()

    def forecast(self, status: str) -> None:
        with self._lock:
            self.forecasts.labels(status=status if status in KNOWN_STATUSES else "other").inc()
            self._write()

    def score(self, ok: bool) -> None:
        with self._lock:
            self.scores.labels(result="ok" if ok else "fail").inc()
            self._write()

    def _write(self) -> None:
        if self.path is None:
            return
        try:
            self.path.parent.mkdir(parents=True, exist_ok=True)
            write_to_textfile(str(self.path), self.registry)
        except OSError as e:
            log.warning("지표 파일을 쓰지 못함(수집은 계속): %s", e)
