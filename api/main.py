"""api: FastAPI 서빙 앱 — /health, /predict(내부용), /forecast, /observatory, /docs (ARCHITECTURE 3, contracts-1A 2·3·15절).

모델이 없어도 뜬다(ARCH 5-5): /health `model_version: "none"`, /predict 503, /forecast `no_model`.
설정(환경 변수): APP_VERSION, MODEL_DIR, MODEL_VERSION, DATABASE_URL.
"""

from __future__ import annotations

import logging
import math
import os
import threading
import time
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from typing import Annotated

import numpy as np
from fastapi import FastAPI, HTTPException, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse, Response
from pydantic import BaseModel, ConfigDict, Field

from api import forecast as fc
from api import metrics as metrics_mod
from api import model as model_mod
from api import my_star
from api import observatory as obs
from api import store

log = logging.getLogger(__name__)

MAX_ROWS = 20_000
MAX_BODY_BYTES = 4 * 1024 * 1024  # 4 MiB, 넘으면 413
PREDICT_WAIT_S = 5.0  # 동시 1건, 기다림 최대 5초 → 넘으면 429 predict_busy
COLLECTOR_FRESH = timedelta(minutes=10)  # 마지막 수집 성공이 10분 미만이면 fresh, 10분부터 stale (ARCH 6-3)

_STRICT = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)


class Row(BaseModel):
    """입력 한 행. 숫자(정수·실수)만, 태양풍 4개는 null(결측) 허용, 필드가 빠지면 422."""
    model_config = _STRICT
    speed_kms: Annotated[float | None, Field(ge=200, le=3000)]
    density_cc: Annotated[float | None, Field(ge=0, le=200)]
    bz_gsm_nt: Annotated[float | None, Field(ge=-100, le=100)]
    bt_nt: Annotated[float | None, Field(ge=0, le=100)]
    kp_prev: Annotated[float, Field(ge=0, le=9)]


class MyStarIn(BaseModel):
    """내 별 고르기 본문. 내가 붙인 이름은 받지 않는다(브라우저에만). key = null이면 그만두기(prev −1만, #295)"""
    model_config = ConfigDict(extra="forbid")
    key: str | None = Field(max_length=16)  # 빠뜨리면 422(null은 직접 적어야 그만두기)
    prev: str | None = Field(default=None, max_length=16)


class PredictIn(BaseModel):
    model_config = _STRICT
    rows: Annotated[list[Row], Field(min_length=1, max_length=MAX_ROWS)]


class BodyLimit:
    """/predict 본문 4 MiB 상한. 다 읽기 전에 413 (Content-Length로 먼저, 없으면 읽으면서 센다)."""

    def __init__(self, app, path: str = "/predict", limit: int = MAX_BODY_BYTES):
        self.app, self.path, self.limit = app, path, limit

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["path"] != self.path:
            return await self.app(scope, receive, send)
        length = dict(scope["headers"]).get(b"content-length")
        if length is not None and length.isdigit() and int(length) > self.limit:
            return await self._too_large(send)
        chunks, size = [], 0
        while True:
            msg = await receive()
            if msg["type"] != "http.request":  # 연결 끊김
                return
            size += len(msg.get("body", b""))
            if size > self.limit:
                return await self._too_large(send)
            chunks.append(msg.get("body", b""))
            if not msg.get("more_body"):
                break
        body = b"".join(chunks)
        replayed = False

        async def replay():  # 읽어 둔 본문을 앱에 한 번에 넘긴다
            nonlocal replayed
            if not replayed:
                replayed = True
                return {"type": "http.request", "body": body, "more_body": False}
            return await receive()

        return await self.app(scope, replay, send)

    @staticmethod
    async def _too_large(send):
        payload = b'{"detail":{"code":"body_too_large"}}'
        await send({"type": "http.response.start", "status": 413,
                    "headers": [(b"content-type", b"application/json"),
                                (b"content-length", str(len(payload)).encode())]})
        await send({"type": "http.response.body", "body": payload})


def _finite(v):
    """422 응답에 되돌려 주는 입력값 중 NaN·Infinity는 JSON에 못 쓰므로 글자로 바꾼다(그대로 두면 500)."""
    if isinstance(v, float) and not math.isfinite(v):
        return repr(v).replace("nan", "NaN").replace("inf", "Infinity")
    if isinstance(v, dict):
        return {k: _finite(x) for k, x in v.items()}
    if isinstance(v, list | tuple):
        return [_finite(x) for x in v]
    return v


async def _validation_error(request: Request, exc: RequestValidationError) -> JSONResponse:
    """FastAPI 기본 422 형식 그대로({"detail": [...]}), 값만 JSON에 쓸 수 있게."""
    return JSONResponse(status_code=422, content={"detail": _finite(jsonable_encoder(exc.errors()))})


def _utcnow() -> datetime:
    return datetime.now(UTC)


def create_app(model: model_mod.Model | None = None, *, load_model: bool = True,
               database_url: Callable[[], str | None] = store.database_url,
               clock: Callable[[], datetime] = _utcnow,
               predict_wait_s: float = PREDICT_WAIT_S) -> FastAPI:
    """model을 주지 않으면 환경 변수대로 읽는다(load_model=False면 모델 없음). 시험은 clock·DB를 주입한다."""
    if model is None and load_model:
        model = model_mod.load()
    version = model.version if model is not None else model_mod.NONE
    slot = threading.Semaphore(1)  # 동시 처리 1건

    app = FastAPI(title="dalmeong api", description="달멍 오로라 예보 api. `/predict`는 내부용.")
    app.add_middleware(BodyLimit)
    app.add_exception_handler(RequestValidationError, _validation_error)
    metrics = metrics_mod.ApiMetrics(os.environ.get("APP_VERSION", "dev"), version)

    @app.middleware("http")
    async def _measure(request: Request, call_next):
        # #195: 경로 틀별 요청 수·응답 시간·상태 묶음(IP·질의 문자열 없음). /metrics 자신은 세지 않음
        started = time.perf_counter()
        status = 500  # 처리 중 예외면 500으로 셈
        try:
            response = await call_next(request)
            status = response.status_code
            return response
        finally:
            route = metrics_mod.route_template(request.scope)
            if route != "/metrics":
                metrics.observe(route, request.method, status, time.perf_counter() - started)

    @app.get("/metrics", include_in_schema=False)
    def prometheus_metrics() -> Response:
        # 내부 전용(Prometheus가 api:8000/metrics로 읽음). 밖에서는 caddy가 막는다(#195)
        return Response(metrics.render(), media_type=metrics_mod.CONTENT_TYPE)

    @app.get("/health")
    def health() -> dict:
        now = clock()
        last = None
        try:
            with store.connection(database_url()) as conn:
                last = store.last_collect_success(conn)
        except Exception as e:  # DB 없음·연결 실패: api는 살아 있으므로 200, 수집 시각은 "기록 없음"
            log.warning("/health: 수집 시각을 읽지 못함: %s", e)
        if last is None:
            state = "none"
        else:
            state = "fresh" if now - last < COLLECTOR_FRESH else "stale"
        return {
            "status": "ok",
            # 배포 때 이미지 태그(v*)를 APP_VERSION으로 넣는다. 로컬은 "dev".
            "app_version": os.environ.get("APP_VERSION", "dev"),
            "model_version": version,
            "collector": {"last_success_at": fc.iso(last) if last else None, "state": state},
        }

    @app.post("/predict", summary="예측 (내부용: collector·parity·배포 확인만, 밖에서는 caddy가 막음)")
    def predict(body: PredictIn) -> dict:
        if model is None:
            raise HTTPException(503, {"code": "model_not_loaded", "model_version": model_mod.NONE})
        if not slot.acquire(timeout=predict_wait_s):
            raise HTTPException(429, {"code": "predict_busy"})
        try:
            X = np.array([[np.nan if getattr(r, f) is None else getattr(r, f) for f in model_mod.INPUT_ORDER]
                          for r in body.rows], dtype=np.float32)
            kp = model.predict(X)
        finally:
            slot.release()
        return {"model_version": version, "predictions": [{"kp": float(k)} for k in kp]}

    @app.get("/forecast", summary="최신 예보 (항상 200, 상태는 status)")
    def forecast() -> dict:
        now = clock()
        if model is None:  # 1번 규칙: DB를 보지 않아도 정해진다
            return fc.decide(now, version, None, False)
        with store.connection(database_url()) as conn:
            p = store.latest_issued(conn, now)
            missing = store.input_missing_in_block(conn, fc.block_start(now))
        return fc.decide(now, version, p, missing)

    @app.get("/observatory", summary="관측소: 지금 모델, 최근 7일 예보 대 실제, 재학습·승격·롤백 기록 (contracts-1A 15절)")
    def observatory() -> dict:
        now = clock()
        frm, to = obs.series_range(now)
        try:
            with store.connection(database_url()) as conn:
                issued = store.issued_between(conn, frm, to)
                labels = store.best_labels_between(conn, frm, to)
                runs = store.recent_runs(conn)
                events = store.recent_events(conn)
                since = store.model_since(conn, version)
        except Exception as e:  # DB를 못 읽으면 503 → 화면은 "기록을 받지 못함"
            log.warning("/observatory: DB를 읽지 못함: %s", e)
            raise HTTPException(503, {"code": "db_unavailable"}) from None
        return obs.body(now, version, issued, labels, runs, events, since)

    @app.get("/solar-wind", summary="지금 태양풍 (항상 200, 최근 1시간 관측이 없으면 solar_wind: null)")
    def solar_wind() -> dict:
        now = clock()
        sw = None
        try:
            with store.connection(database_url()) as conn:
                sw = store.latest_solar_wind(conn, now)
        except Exception as e:  # DB 없음·연결 실패: 화면은 단계의 대표 값으로 그리므로 오류 대신 null
            log.warning("/solar-wind: 태양풍을 읽지 못함: %s", e)
        return {"now": fc.iso(now), "solar_wind": None if sw is None else {
            "observed_at": fc.iso(sw["observed_at"]),
            "satellite": sw["satellite"],
            "speed_kms": round(sw["speed_kms"], 1),
            "density_cc": round(sw["density_cc"], 2),
            "bz_gsm_nt": None if sw["bz_gsm_nt"] is None else round(sw["bz_gsm_nt"], 1),
        }}

    def _star_key(key: object, field: str) -> str:
        if not my_star.valid_key(key):
            raise HTTPException(422, {"code": "bad_key", "field": field})
        return key  # type: ignore[return-value]

    @app.get("/my-star", summary="내 별: 이 대상을 고른 사람 수 (contracts-1A 24절)")
    def my_star_count(key: str) -> dict:
        k = _star_key(key, "key")
        try:
            with store.connection(database_url()) as conn:
                n = my_star.count(conn, k)
        except Exception as e:  # DB를 못 읽으면 503 → 화면은 수 줄을 숨김
            log.warning("/my-star: DB를 읽지 못함: %s", e)
            raise HTTPException(503, {"code": "db_unavailable"}) from None
        return {"key": k, "count": n}

    @app.post("/my-star", summary="내 별 고르기: key +1, 이전 것(prev) −1. key = null이면 그만두기(prev −1만) (contracts-1A 28절)")
    def my_star_pick(body: MyStarIn) -> dict:
        if body.key is None:  # #295 그만두기: prev가 있어야 함(줄일 대상이 없으면 잘못된 요청)
            if body.prev is None:
                raise HTTPException(422, {"code": "bad_key", "field": "prev"})
            p = _star_key(body.prev, "prev")
            try:
                with store.connection(database_url()) as conn:
                    my_star.cancel(conn, p)
            except Exception as e:
                log.warning("/my-star: DB에 쓰지 못함: %s", e)
                raise HTTPException(503, {"code": "db_unavailable"}) from None
            return {"key": None, "count": None}
        k = _star_key(body.key, "key")
        prev = None if body.prev is None else _star_key(body.prev, "prev")
        try:
            with store.connection(database_url()) as conn:
                n = my_star.pick(conn, k, prev)
        except Exception as e:
            log.warning("/my-star: DB에 쓰지 못함: %s", e)
            raise HTTPException(503, {"code": "db_unavailable"}) from None
        return {"key": k, "count": n}

    return app


app = create_app()
