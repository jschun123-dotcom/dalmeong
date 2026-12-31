"""번개 표본 캐시 (#207, 계약 `docs/contracts-1A.md` 26절). 수집기 사진 바퀴가 10분마다 부른다.

GOES-19 GLM(정지궤도 번개 관측기, NOAA 공개 버킷 `noaa-goes19`, 계정 없이)의 20초 파일 가운데 **10분 칸마다 첫 파일 하나만**
받아 플래시 위경도를 뽑고(원본은 바로 버림), 칸마다 최대 PER_BUCKET개를 `/images/sky/lightning.json`에 KEEP 시간치 둔다.
화면은 화면 시각의 칸에 든 플래시를 그 10분에 고르게 펴서 지구 원판 위에 짧게 번쩍인다.
사실: 위치·시각 칸·서반구(미주·대서양·태평양 동부)만 덮음. 표본: 10분 중 20초(약 3%)만 받음 → 화면의 번개 수는 실제보다 적다.
"""

from __future__ import annotations

import io
import json
import logging
import re
import urllib.request
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

from collector.earth_image import iso_z, write_atomic

log = logging.getLogger(__name__)

BUCKET_URL = "https://noaa-goes19.s3.amazonaws.com"
FILE = "lightning.json"
CREDIT = {"source": "NOAA GOES-19 GLM L2 LCFA (NODD, AWS)", "link": "https://registry.opendata.aws/noaa-goes/",
          "note": "10분마다 20초 파일 하나만(표본)"}
KEEP = timedelta(hours=60)  # 화면 한 바퀴(약 59시간)
BUCKET = timedelta(minutes=10)
PER_BUCKET = 60  # 칸마다 남길 플래시 수(파일 크기 — 60시간 × 6칸 × 60쌍 ≈ 약 30만 자)
BACKFILL = timedelta(hours=1)  # 빈 칸을 채우러 거슬러 가는 범위(처음 켰을 때 60시간을 한꺼번에 받지 않게)
NAME_RE = re.compile(r"_s(\d{4})(\d{3})(\d{2})(\d{2})(\d{2})\d_e")  # s YYYY DDD HH MM SS t

Fetch = Callable[[str], bytes]


class BadData(ValueError):
    """받은 것이 기대한 모양이 아님."""


def bucket_of(t: datetime) -> datetime:
    return t.replace(minute=t.minute - t.minute % 10, second=0, microsecond=0)


def list_url(hour: datetime) -> str:
    return f"{BUCKET_URL}/?list-type=2&prefix=GLM-L2-LCFA/{hour:%Y}/{hour:%j}/{hour:%H}/"


def parse_listing(xml: bytes) -> dict[datetime, str]:
    """S3 목록 → {파일 시작 시각: 키}."""
    out = {}
    for key in re.findall(r"<Key>([^<]+)</Key>", xml.decode("utf-8", errors="replace")):
        m = NAME_RE.search(key)
        if not m:
            continue
        y, doy, hh, mm, ss = (int(x) for x in m.groups())
        out[datetime(y, 1, 1, hh, mm, ss, tzinfo=UTC) + timedelta(days=doy - 1)] = key
    return out


def read_flashes(raw: bytes) -> list[list[float]]:
    """GLM netCDF4(HDF5) → [[lat, lon], …](0.1° 반올림). 변수가 없으면 BadData."""
    import h5py  # collector 의존성(#187 전 지구 구름과 같음)

    try:
        with h5py.File(io.BytesIO(raw), "r") as f:
            lat, lon = _decoded(f["flash_lat"]), _decoded(f["flash_lon"])
    except (OSError, KeyError) as e:
        raise BadData(f"GLM 파일이 아님: {e}") from None
    return [[round(float(a), 1), round(float(o), 1)] for a, o in zip(lat, lon)
            if -90 <= a <= 90 and -180 <= o <= 180]  # 채움값은 nan → 비교가 거짓이라 빠짐


def _attr(ds, name: str, default=None):
    v = ds.attrs.get(name)
    if v is None:
        return default
    v = v.ravel()[0] if hasattr(v, "ravel") else v
    return v.decode() if isinstance(v, bytes) else v


def _decoded(ds):
    """netCDF 규칙대로 실제 값으로: 실제 GLM 위경도는 16비트 정수(_Unsigned="true")에 scale_factor·add_offset로 압축,
    _FillValue는 빈 칸(PR #256 검토). 속성이 없으면(실수 배열) 그대로. 채움값 → nan."""
    import numpy as np

    raw = ds[:]
    fill = _attr(ds, "_FillValue")
    missing = raw == fill if fill is not None else np.zeros(raw.shape, dtype=bool)
    if str(_attr(ds, "_Unsigned", "")).lower() == "true" and raw.dtype.kind == "i":
        raw = raw.view(raw.dtype.str.replace("i", "u"))
    val = raw.astype(np.float64) * float(_attr(ds, "scale_factor", 1.0)) + float(_attr(ds, "add_offset", 0.0))
    val[missing] = np.nan
    return val


def thin(rows: list, n: int) -> list:
    """고르게 n개만(앞에서부터 같은 간격) — 한 지역만 남지 않게."""
    if len(rows) <= n:
        return rows
    step = len(rows) / n
    return [rows[int(i * step)] for i in range(n)]


def _old(path: Path) -> dict[str, list]:
    try:
        b = json.loads(path.read_text(encoding="utf-8"))["buckets"]
        return {k: v for k, v in b.items() if isinstance(v, list)} if isinstance(b, dict) else {}
    except (OSError, ValueError, KeyError, TypeError):
        return {}


def run_once(fetch: Fetch, sky_dir: Path, now: datetime) -> str:
    """한 번 받기. 지난 1시간의 빈 10분 칸마다 첫 파일 하나. 결과: updated / same(채울 칸 없음) / bad(목록 실패)."""
    path = Path(sky_dir) / FILE
    buckets = _old(path)
    done = bucket_of(now)  # 지금 칸은 아직 차는 중 → 다음 바퀴에
    want = [done - BUCKET * k for k in range(1, int(BACKFILL / BUCKET) + 1)]
    want = [b for b in want if iso_z(b) not in buckets]
    if not want:
        return "same"
    files: dict[datetime, str] = {}
    try:
        for hour in sorted({b.replace(minute=0) for b in want}):
            files.update(parse_listing(fetch(list_url(hour))))
    except OSError as e:
        log.warning("GLM 목록 실패: %s", e)
        return "bad"
    got = 0
    for b in want:
        first = min((t for t in files if b <= t < b + BUCKET), default=None)
        if first is None:
            continue  # 아직 안 올라옴 → 다음 바퀴
        try:
            buckets[iso_z(b)] = thin(read_flashes(fetch(f"{BUCKET_URL}/{files[first]}")), PER_BUCKET)
            got += 1
        except (BadData, OSError) as e:
            log.info("GLM %s 건너뜀: %s", files[first], e)
    if not got:
        return "same"
    cutoff = iso_z(now - KEEP)
    kept = {k: buckets[k] for k in sorted(buckets) if k >= cutoff}
    body = {"fetched_at": iso_z(now), "bucket_min": 10, "sample_s": 20, "buckets": kept, **CREDIT}
    path.parent.mkdir(parents=True, exist_ok=True)
    write_atomic(path, json.dumps(body, ensure_ascii=False, separators=(",", ":")).encode("utf-8"))
    return "updated"


def http_fetch(url: str) -> bytes:  # pragma: no cover — 실제 네트워크
    req = urllib.request.Request(url, headers={"User-Agent": "dalmeong-collector"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()
