"""/forecast 상태 판단과 표시 Kp (contracts-1A 3절). DB를 모르는 순수 함수만 둔다.

상태 순서(now = 서버 UTC, t = now가 속한 3시간 블록 시작, P = 선택 예보):
1. 모델 none → no_model (forecast null)
2. P가 있고 target_start ≤ now < valid_until → ok
3. 블록 t에 "입력 부족" 시도 기록 → input_missing
4. now < t + 30분 → issuing ("다음 예보 준비 중")
5. 그 밖 → expired
3·4·5는 P가 있으면 함께 보낸다(화면이 "이전 예보"로 작게 표시), 없으면 null.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

BLOCK = timedelta(hours=3)
ISSUING_WINDOW = timedelta(minutes=30)
STORM_KP = Decimal("5.00")
# G 등급 하한 (표시 Kp 기준): G1 ≥ 5, G2 ≥ 6, G3 ≥ 7, G4 ≥ 8, G5 = 9
G_SCALE = ((Decimal(9), 5), (Decimal(8), 4), (Decimal(7), 3), (Decimal(6), 2), (Decimal(5), 1))


@dataclass(frozen=True)
class Issued:
    """predictions 표의 발행 예보 한 행(status='issued')."""
    id: int
    target_start: datetime
    issued_at: datetime
    kp: float  # 모델 원래 출력(자르지 않음)
    model_version: str


def block_start(now: datetime) -> datetime:
    u = now.astimezone(UTC)
    return u.replace(hour=u.hour - u.hour % 3, minute=0, second=0, microsecond=0)


def display_kp(raw: float) -> Decimal:
    """① 0~9로 자름 ② 소수 2자리 ROUND_HALF_UP(repr 기준, float 오차·짝수 반올림을 쓰지 않음)."""
    clipped = min(max(float(raw), 0.0), 9.0)
    return Decimal(repr(clipped)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def g_scale(kp: Decimal) -> int:
    for low, g in G_SCALE:
        if kp >= low:
            return g
    return 0


def iso(t: datetime) -> str:
    return t.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def forecast_body(p: Issued) -> dict:
    kp = display_kp(p.kp)
    end = p.target_start + BLOCK
    return {
        "kp": float(kp),
        "storm": kp >= STORM_KP,
        "g_scale": g_scale(kp),
        "target_start": iso(p.target_start),
        "target_end": iso(end),
        "issued_at": iso(p.issued_at),
        "valid_until": iso(end),
        "model_version": p.model_version,
    }


def decide(now: datetime, model_version: str, p: Issued | None, input_missing_in_block: bool) -> dict:
    """/forecast 응답 전체. p는 선택 예보(api/store.py latest_issued, 없으면 None)."""
    body = {"now": iso(now), "model_version": model_version}
    if model_version == "none":
        return {"status": "no_model", **body, "forecast": None}

    t = block_start(now)
    if p is not None and p.target_start <= now < p.target_start + BLOCK:
        status = "ok"
    elif input_missing_in_block:
        status = "input_missing"
    elif now < t + ISSUING_WINDOW:
        status = "issuing"
    else:
        status = "expired"
    return {"status": status, **body, "forecast": forecast_body(p) if p is not None else None}
