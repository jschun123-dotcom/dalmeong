"""예보 입력 만들기 (이슈 #20, ARCHITECTURE 4-1). DB 읽기와 순수 계산만, 네트워크는 모른다.

입력 정의 (학습 `training/build_base.py`와 같은 규칙, 바꾸려면 사람에게 묻는다)
- 블록 경계 t의 예보 입력 = 직전 블록 [t−3h, t)의 태양풍 평균 4개 + 한 블록 전 [t−6h, t−3h)의 Kp.
- 태양풍: NOAA SWPC `active=true` 위성의 1분 값만. 변수마다 따로 센다.
  블록은 180분. 값이 있는 분이 **절반(90분) 미만**이면 그 변수는 결측(None → /predict에 null).
  정확히 90분이면 결측이 아니다("절반 넘게 비면 결측" = 90분 빈 것은 아직 결측 아님).
  같은 분에 값이 여러 개면(위성 교대 순간) 그 분의 평균을 그 분의 값으로 쓴다(한 분이 두 번 세지지 않게).
- 한 블록 전 Kp: 서빙은 NOAA SWPC 관측 Kp(추정, `provisional_swpc`)만. 같은 블록에 개정이 여러 번이면 마지막 것.
  없으면 None → 예보를 내지 않는다(issue.py). GFZ 값이 있어도 쓰지 않는다(ARCH 4-1 서빙 정의).
- 평균은 float64로 계산한 뒤 float32로 바꾼다(학습: 평균 → astype(float32)). /predict로 보내는 값과
  predictions에 저장하는 값이 같은 float32 값이다(parity·재현).
"""

from __future__ import annotations

import math
import struct
from dataclasses import dataclass
from datetime import datetime, timedelta

from db import dialect

BLOCK = timedelta(hours=3)
MINUTES_PER_BLOCK = 180
SOLAR_WIND = ("speed_kms", "density_cc", "bz_gsm_nt", "bt_nt")  # /predict·predictions 열 이름과 같다
KP_PREV_STATUS = "provisional_swpc"
KP_PREV_SOURCE = "noaa_swpc"


def block_of(t: datetime) -> datetime:
    """t가 속한 3시간 블록의 시작(UTC)."""
    u = dialect.utc(t)
    return u.replace(hour=u.hour - u.hour % 3, minute=0, second=0, microsecond=0)


def f32(x: float | None) -> float | None:
    """float32로 바꾼 값(파이썬 float로 돌려줌). None은 그대로."""
    return None if x is None else struct.unpack("f", struct.pack("f", x))[0]


def _valid(v) -> bool:
    return v is not None and math.isfinite(v)


def minute_values(rows: list[tuple[datetime, float | None]]) -> dict[datetime, float]:
    """(시각, 값) 목록 → 분마다 값 하나. 값이 없는(None·NaN) 행은 빼고, 같은 분은 평균."""
    by_minute: dict[datetime, list[float]] = {}
    for t, v in rows:
        if _valid(v):
            by_minute.setdefault(t.replace(second=0, microsecond=0), []).append(float(v))
    return {m: math.fsum(vs) / len(vs) for m, vs in by_minute.items()}


def block_mean(values: list[float], minutes: int = MINUTES_PER_BLOCK) -> float | None:
    """분 값들의 평균. 값이 있는 분이 절반 미만이면 None(결측). 정확히 절반은 평균을 낸다."""
    valid = [v for v in values if _valid(v)]
    if 2 * len(valid) < minutes:
        return None
    return math.fsum(valid) / len(valid)


@dataclass(frozen=True)
class Inputs:
    target_start: datetime
    speed_kms: float | None
    density_cc: float | None
    bz_gsm_nt: float | None
    bt_nt: float | None
    kp_prev: float | None
    kp_prev_source: str | None

    def row(self) -> dict:
        """/predict의 한 행 (contracts-1A 2절)."""
        return {"speed_kms": self.speed_kms, "density_cc": self.density_cc, "bz_gsm_nt": self.bz_gsm_nt,
                "bt_nt": self.bt_nt, "kp_prev": self.kp_prev}


def _kp_prev(conn, block: datetime) -> float | None:
    cur = conn.cursor()
    cur.execute(
        dialect.q(conn, "SELECT kp FROM labels WHERE block_start = ? AND status = ? AND source = ?"
                        " ORDER BY id DESC LIMIT 1"),
        (dialect.ts(conn, block), KP_PREV_STATUS, KP_PREV_SOURCE),
    )
    r = cur.fetchone()
    return None if r is None else float(r[0])


def load_inputs(conn, t: datetime) -> Inputs:
    """블록 경계 t(대상 블록 [t, t+3h))의 입력을 DB에서 만든다."""
    if block_of(t) != dialect.utc(t):
        raise ValueError(f"블록 경계가 아님: {t}")
    t = dialect.utc(t)
    cur = conn.cursor()
    cur.execute(
        dialect.q(conn, "SELECT observed_at, speed_kms, density_cc, bz_gsm_nt, bt_nt FROM observations"
                        " WHERE active = ? AND observed_at >= ? AND observed_at < ?"),
        (True, dialect.ts(conn, t - BLOCK), dialect.ts(conn, t)),
    )
    rows = [(dialect.from_db(r[0]), *r[1:]) for r in cur.fetchall()]
    means = {}
    for j, name in enumerate(SOLAR_WIND, start=1):
        per_minute = minute_values([(r[0], r[j]) for r in rows])
        means[name] = f32(block_mean(list(per_minute.values())))
    kp = _kp_prev(conn, t - 2 * BLOCK)
    return Inputs(t, **means, kp_prev=f32(kp), kp_prev_source=None if kp is None else KP_PREV_SOURCE)

