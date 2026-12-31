"""받은 파일을 읽어 저장할 값으로 바꾼다 (이슈 #19, ARCH 4-1·4-2). 네트워크·DB는 모른다.

원본 4개 (공개 주소, docs/research/dalmeong_spaceweather.md 1·2·4절)
- NOAA SWPC 태양풍 1분 값: plasma(속도·밀도), mag(Bz GSM·Bt). 최근 약 24시간만 남는다.
  위성 여러 개(SOLAR1·IMAP·ACE)가 섞여 있고, 그 시각 운영 위성은 `active=true` 하나뿐 → **active만** 쓴다.
- NOAA SWPC 관측 Kp(추정, 3시간): 정답 상태 `provisional_swpc`
- GFZ `Kp_ap_nowcast.txt`(최근 30일): D=0 → `provisional_gfz`, D=1 → `definitive`

규칙
- 시각은 UTC. NOAA 파일의 `time_tag`는 시간대 표시가 없지만 UTC다.
- 정답은 **끝난 블록만** 받는다. 진행 중 블록의 GFZ nowcast는 블록 동안 계속 바뀌므로(조사 4절) 쓰지 않는다.
- 파일 모양이 기대와 다르면(필드 없음·형식 오류·Kp 범위 밖) 그 파일 전체를 실패로 본다(일부만 저장하지 않음).
- 자료 행이 하나도 없는 파일(빈 JSON 배열, 머리말만 있는 GFZ 파일)도 실패다. 행은 있는데 규칙으로 걸러져
  0건이 된 것(진행 중 블록뿐, active 행 없음)은 정상이다(Codex 검토, PR #53).
- 태양풍 값이 유한하지 않으면(NaN·Infinity·1e999) 그 값만 결측(None)으로 둔다: 값 하나 때문에 24시간 파일
  전체를 버리지 않게. Kp는 0~9 검사에서 실패한다(파일 전체 실패).
"""

from __future__ import annotations

import json
import math
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

NOAA = "https://services.swpc.noaa.gov"
URLS = {
    "plasma": f"{NOAA}/json/rtsw/rtsw_wind_1m.json",
    "mag": f"{NOAA}/json/rtsw/rtsw_mag_1m.json",
    "kp_swpc": f"{NOAA}/products/noaa-planetary-k-index.json",
    "kp_gfz": "https://kp.gfz.de/app/files/Kp_ap_nowcast.txt",
}

BLOCK = timedelta(hours=3)
GFZ_STATUS = {0: ("provisional_gfz", "gfz_nowcast"), 1: ("definitive", "gfz_definitive")}


class ParseError(ValueError):
    """받은 파일이 기대한 모양이 아님."""


@dataclass(frozen=True)
class Observation:
    kind: str  # 'plasma' | 'mag'
    satellite: str
    observed_at: datetime
    speed_kms: float | None = None
    density_cc: float | None = None
    bz_gsm_nt: float | None = None
    bt_nt: float | None = None


@dataclass(frozen=True)
class KpValue:
    block_start: datetime
    status: str  # 'provisional_swpc' | 'provisional_gfz' | 'definitive'
    source: str  # 'noaa_swpc' | 'gfz_nowcast' | 'gfz_definitive'
    kp: float


def parse_time(text: str) -> datetime:
    """NOAA time_tag("2026-11-19T08:26:00", 가끔 "Z"나 공백 구분) → UTC datetime."""
    try:
        t = datetime.fromisoformat(text.strip().replace(" ", "T").removesuffix("Z"))
    except (AttributeError, ValueError):
        raise ParseError(f"시각 형식이 아님: {text!r}") from None
    if t.tzinfo is not None:
        return t.astimezone(UTC)
    return t.replace(tzinfo=UTC)


def _number(row: dict, key: str) -> float | None:
    v = row.get(key)
    if v is None:
        return None
    if isinstance(v, bool) or not isinstance(v, (int, float)):
        raise ParseError(f"{key}가 숫자가 아님: {v!r}")
    return float(v)


def _finite_or_none(v: float | None) -> float | None:
    return v if v is not None and math.isfinite(v) else None


def _rows(body: bytes, required: tuple[str, ...]) -> list[dict]:
    try:
        data = json.loads(body)
    except (UnicodeDecodeError, json.JSONDecodeError) as e:
        raise ParseError(f"JSON이 아님: {e}") from None
    if not isinstance(data, list) or not all(isinstance(r, dict) for r in data):
        raise ParseError("JSON 객체의 목록이 아님")
    if not data:
        raise ParseError("자료 행이 없음(빈 목록)")
    for r in data:
        missing = [k for k in required if k not in r]
        if missing:
            raise ParseError(f"필드 없음 {missing}: {str(r)[:120]}")
    return data


def parse_solar_wind(kind: str, body: bytes) -> list[Observation]:
    """rtsw_wind_1m.json(kind='plasma') 또는 rtsw_mag_1m.json(kind='mag') → active 위성의 1분 값."""
    if kind == "plasma":
        fields = ("proton_speed", "proton_density")
    elif kind == "mag":
        fields = ("bz_gsm", "bt")
    else:
        raise ValueError(f"모르는 kind: {kind}")
    out = []
    for r in _rows(body, ("time_tag", "active", "source", *fields)):
        if r["active"] is not True:
            continue
        if not isinstance(r["source"], str) or not r["source"]:
            raise ParseError(f"source가 없음: {str(r)[:120]}")
        t = parse_time(r["time_tag"])
        if kind == "plasma":
            out.append(Observation("plasma", r["source"], t,
                                   speed_kms=_finite_or_none(_number(r, "proton_speed")), density_cc=_finite_or_none(_number(r, "proton_density"))))
        else:
            out.append(Observation("mag", r["source"], t,
                                   bz_gsm_nt=_finite_or_none(_number(r, "bz_gsm")), bt_nt=_finite_or_none(_number(r, "bt"))))
    return out


def _check_kp(kp: float, where: str) -> float:
    if not 0 <= kp <= 9:
        raise ParseError(f"Kp가 0~9 밖: {kp} ({where})")
    return kp


def _ended(block_start: datetime, now: datetime) -> bool:
    return block_start + BLOCK <= now


def _check_block(t: datetime, where: str) -> datetime:
    if t.hour % 3 or (t.minute, t.second, t.microsecond) != (0, 0, 0):
        raise ParseError(f"블록 시작 시각이 아님: {t} ({where})")
    return t


def parse_kp_swpc(body: bytes, now: datetime) -> list[KpValue]:
    """noaa-planetary-k-index.json → 끝난 블록의 SWPC 관측 Kp."""
    out = []
    for r in _rows(body, ("time_tag", "Kp")):
        t = _check_block(parse_time(r["time_tag"]), "noaa kp")
        kp = _number(r, "Kp")
        if kp is None or not _ended(t, now):
            continue
        out.append(KpValue(t, "provisional_swpc", "noaa_swpc", _check_kp(kp, f"noaa {t}")))
    return out


def parse_kp_gfz(body: bytes, now: datetime) -> list[KpValue]:
    """GFZ Kp_ap_nowcast.txt → 끝난 블록의 Kp. -1.000(결측·아직 안 지난 구간)은 뺀다.

    줄 형식(파일 머리말): `YYYY MM DD hh.h hh._m days days_m Kp ap D`, '#'로 시작하는 줄은 머리말.
    """
    try:
        text = body.decode("ascii")
    except UnicodeDecodeError:
        raise ParseError("ASCII 파일이 아님") from None
    out = []
    data_lines = 0
    for n, line in enumerate(text.splitlines(), 1):
        if not line.strip() or line.startswith("#"):
            continue
        data_lines += 1
        parts = line.split()
        if len(parts) != 10:
            raise ParseError(f"{n}번째 줄: 열이 10개가 아님: {line!r}")
        try:
            y, m, d = int(parts[0]), int(parts[1]), int(parts[2])
            hour = float(parts[3])
            kp = float(parts[7])
            flag = int(parts[9])
        except ValueError:
            raise ParseError(f"{n}번째 줄: 숫자가 아님: {line!r}") from None
        if flag not in GFZ_STATUS or hour != int(hour):
            raise ParseError(f"{n}번째 줄: D 또는 시각이 이상함: {line!r}")
        try:
            t = _check_block(datetime(y, m, d, int(hour), tzinfo=UTC), f"gfz {n}번째 줄")
        except ValueError as e:
            raise ParseError(f"{n}번째 줄: {e}") from None
        if kp == -1 or not _ended(t, now):
            continue
        status, source = GFZ_STATUS[flag]
        out.append(KpValue(t, status, source, _check_kp(kp, f"gfz {n}번째 줄")))
    if data_lines == 0:
        raise ParseError("자료 줄이 없음(머리말만 있음)")
    return out
