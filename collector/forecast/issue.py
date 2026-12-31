"""3시간 예보 발행 한 번 (이슈 #20, ARCHITECTURE 4-1, contracts-1A 2·3절).

한 번 실행 = 지금 블록 t에 대해
1. now < t + 10분이면 아무것도 하지 않음(직전 블록의 마지막 1분 값이 아직 덜 왔을 수 있음)
2. 블록 t에 이미 발행한 예보가 있으면 아무것도 하지 않음(다시 실행해도 두 번 내지 않게)
3. 입력을 만든다(inputs.py). 한 블록 전 Kp가 없으면 → `input_missing` 행 하나(이유 포함), /predict 부르지 않음
   (/forecast가 이 행을 보고 "입력 부족" 상태를 낸다. 나중에 Kp가 오면 다시 실행해 발행할 수 있다)
4. api `/predict` 호출 → `issued` 행 하나(쓴 입력값·모델 버전·모델 원래 출력)
   - 503 `model_not_loaded`(모델 없음, 첫 배포 직후) → 예보를 내지 않고 **행을 쓰지 않는다**. 로그에 이유.
     (predictions의 상태는 issued·input_missing 둘뿐이고, 모델 없음은 /forecast가 api에서 직접 `no_model`로 본다)
   - 429 `predict_busy` → 30초 뒤 한 번만 다시(contracts-1A 2절). 그 밖의 실패는 행 없이 실패로 끝남
태양풍 4개는 결측(None)이어도 발행한다: /predict가 null을 받고 모델이 결측으로 처리한다(contracts-1A 2-b).
"""

from __future__ import annotations

import json
import logging
import time
import urllib.error
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime, timedelta

from collector.forecast.inputs import BLOCK, Inputs, block_of, load_inputs
from db import dialect

log = logging.getLogger(__name__)

ISSUE_DELAY = timedelta(minutes=10)
BUSY_RETRY_S = 30
TIMEOUT_S = 30


class ModelNotLoaded(Exception):
    """api에 모델이 없음 (/predict 503 model_not_loaded)."""


# predict(행) → (모델 버전, 모델 원래 출력 kp). 시험에서는 가짜로 바꾼다.
Predict = Callable[[dict], tuple[str, float]]


@dataclass(frozen=True)
class Result:
    status: str  # issued | input_missing | no_model | skipped
    reason: str = ""
    inputs: Inputs | None = None


def make_http_predict(api_url: str, post=None, sleep=time.sleep) -> Predict:
    """api `/predict`를 부르는 predict. post(url, 본문 bytes) → (상태 코드, 응답 JSON)."""
    post = post or _http_post
    url = api_url.rstrip("/") + "/predict"

    def predict(row: dict) -> tuple[str, float]:
        body = json.dumps({"rows": [row]}).encode()
        status, data = post(url, body)
        if status == 429:
            log.warning("/predict 바쁨(429), %d초 뒤 한 번 다시", BUSY_RETRY_S)
            sleep(BUSY_RETRY_S)
            status, data = post(url, body)
        if status == 503 and (data.get("detail") or {}).get("code") == "model_not_loaded":
            raise ModelNotLoaded()
        if status != 200:
            raise RuntimeError(f"/predict 응답 {status}: {str(data)[:200]}")
        return data["model_version"], float(data["predictions"][0]["kp"])

    return predict


def _http_post(url: str, body: bytes) -> tuple[int, dict]:
    req = urllib.request.Request(url, data=body, headers={"Content-Type": "application/json"}, method="POST")
    try:
        with urllib.request.urlopen(req, timeout=TIMEOUT_S) as r:
            return r.status, json.loads(r.read())
    except urllib.error.HTTPError as e:
        try:
            return e.code, json.loads(e.read())
        except ValueError:
            return e.code, {}


def _already_issued(conn, t: datetime) -> bool:
    cur = conn.cursor()
    cur.execute(dialect.q(conn, "SELECT 1 FROM predictions WHERE status = 'issued' AND target_start = ? LIMIT 1"),
                (dialect.ts(conn, t),))
    return cur.fetchone() is not None


def _record(conn, inp: Inputs, issued_at: datetime, status: str, model_version: str | None,
            kp: float | None, reason: str | None) -> None:
    cur = conn.cursor()
    cur.execute(
        dialect.q(conn, "INSERT INTO predictions (target_start, issued_at, status, model_version, kp,"
                        " speed_kms, density_cc, bz_gsm_nt, bt_nt, kp_prev, kp_prev_source, reason)"
                        " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)"),
        (dialect.ts(conn, inp.target_start), dialect.ts(conn, issued_at), status, model_version, kp,
         inp.speed_kms, inp.density_cc, inp.bz_gsm_nt, inp.bt_nt, inp.kp_prev, inp.kp_prev_source, reason),
    )
    conn.commit()


def issue_once(conn, now: datetime, predict: Predict) -> Result:
    t = block_of(now)
    if now < t + ISSUE_DELAY:
        return Result("skipped", f"블록 {t:%H:%M} 경계 10분 전")
    if _already_issued(conn, t):
        return Result("skipped", f"블록 {t:%Y-%m-%d %H:%M} 이미 발행")
    inp = load_inputs(conn, t)
    if inp.kp_prev is None:
        reason = f"kp_prev_missing: SWPC Kp 없음 (블록 {t - 2 * BLOCK:%Y-%m-%dT%H:%MZ})"
        _record(conn, inp, now, "input_missing", None, None, reason)
        log.warning("예보 안 냄 — %s", reason)
        return Result("input_missing", reason, inp)
    try:
        version, kp = predict(inp.row())
    except ModelNotLoaded:
        log.warning("예보 안 냄 — 모델 없음(model_not_loaded), 블록 %s", t.isoformat())
        return Result("no_model", "model_not_loaded", inp)
    _record(conn, inp, now, "issued", version, kp, None)
    log.info("예보 발행: 블록 %s kp=%.4f 모델 %s", t.isoformat(), kp, version)
    return Result("issued", "", inp)
