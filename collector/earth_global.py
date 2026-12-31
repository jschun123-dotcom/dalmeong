"""전 지구 구름 지도 약 4일 캐시 (#187, 사람 최종 사양 결정 018, 계약 contracts-1A.md 20절).

달에서 보면 지구는 23.93시간에 한 번 자전해 모든 경도가 차례로 보인다 → 히마와리 한 면이 아니라 360° 지도가 필요하다.
NOAA GMGSI(Global Mosaic of Geostationary Satellite Imagery) 장파 적외선: GOES-East·GOES-West·Meteosat 2대·Himawari-9를
매시 이어 붙인 전 지구 합성. 공개 S3 `noaa-gmgsi-pds`(계정 없이), 관측 뒤 약 35~40분에 올라옴(조사 #187 2-0절).

원본 형식(2026-11-20 파일로 확인): netCDF4(HDF5) `data`(1, 3000, 4999) = 0~255로 바꾼 밝기 온도(**밝을수록 차가움** —
사하라 약 70, 그린란드 약 200), `lat`·`lon`(3000, 4999). 위도는 **메르카토르 간격**(적도 0.072°, 가장자리 0.021°),
±72.7°까지. 경도 첫 칸은 180°, 그 뒤 −180°부터 올라감.

한 회차(run_once)에 하는 일:
1. 지금 시각(정시)부터 4일 전까지의 매시 칸 중 아직 없는 칸을 **새것부터** 고른다.
2. 칸마다 S3 시간 폴더 목록 → 파일 하나 → 받아서 2048×1024 **등장방형**(경도 −180~180, 위도 90~−90) 흑백 JPEG로 바꿔
   `<관측시각>.jpg`로 저장한다. 값은 원본 0~255 그대로(밝을수록 차가운 구름 꼭대기·얼음) — 구름 투명도로 바꾸는 것은 화면.
   ±72.7° 밖(원본에 값이 없음)은 0. 목록에 아직 파일이 없는 칸(올라오기 전)은 건너뛴다(지어내지 않음).
3. 예산 시간(budget_s)이 지나면 멈추고 "partial"(처음 4일치는 여러 회차에 나눠 채움, 사진 바퀴 loop가 이어서 부름).
4. 정리: 가장 최근 사진 − 4일보다 오래된 사진을 지운다(가장 최근 사진은 늘 남음).
5. `recent.json`(폴더에 실제로 있는 사진, 오래된 순)을 교체한다. 받기 실패 회차에도.
"""

from __future__ import annotations

import io
import json
import logging
import re
import time
import urllib.request
import xml.etree.ElementTree as ET
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

import numpy as np
from PIL import Image

from collector.earth_image import write_atomic

log = logging.getLogger("collector.earth_global")

S3_BASE = "https://noaa-gmgsi-pds.s3.amazonaws.com"
PRODUCT = "GMGSI_LW"  # 장파 적외선(밤낮 모두 구름이 보임)
KEY_RE = re.compile(r"GLOBCOMPLIR_v\d+r\d+_blend_s(\d{14})\d_e\d{15}_c\d{15}\.nc$")
WINDOW = timedelta(days=4)  # 최종 사양(결정 018): 해 한 바퀴 = 실제 약 59시간을 화면 60분에 → 59시간 + 여유
STEP = timedelta(hours=1)
WIDTH, HEIGHT = 2048, 1024
SUPER = 2  # 원본에서 2배로 뽑아 BOX로 줄임(계단 무늬 줄이기)
JPEG_QUALITY = 80
MIN_NC_BYTES = 1_000_000  # 이보다 작으면 netCDF가 아닌 응답(오류 등)
REQUEST_TIMEOUT_S = 120.0  # 요청 하나의 상한(예산이 없을 때)
MIN_TIMEOUT_S = 1.0  # 예산이 거의 다 됐을 때도 이만큼은(0초 요청은 의미 없음)
URL_PREFIX = "/images/earth/global/"
NAME_FORMAT = "%Y%m%dT%H%M%SZ"
NAME_RE = re.compile(r"^\d{8}T\d{6}Z\.jpg$")

Fetch = Callable[..., bytes]  # fetch(url, timeout=초) → 바이트


def iso_z(t: datetime) -> str:
    return t.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def image_name(at: datetime) -> str:
    return at.strftime(NAME_FORMAT) + ".jpg"


def observed_of(name: str) -> datetime | None:
    if not NAME_RE.match(name):
        return None
    try:
        return datetime.strptime(name[:16], NAME_FORMAT).replace(tzinfo=UTC)
    except ValueError:
        return None


def hour_floor(t: datetime) -> datetime:
    return t.astimezone(UTC).replace(minute=0, second=0, microsecond=0)


def wanted_hours(now: datetime) -> list[datetime]:
    """지금(정시 내림) − 4일(포함) ~ 지금의 매시 칸, 새것부터. 4일 × 24 + 1 = 97칸"""
    top = hour_floor(now)
    n = int(WINDOW / STEP)
    return [top - k * STEP for k in range(n + 1)]


def list_url(hour: datetime) -> str:
    return f"{S3_BASE}/?list-type=2&prefix={PRODUCT}/{hour:%Y/%m/%d/%H}/"


def parse_listing(xml_bytes: bytes) -> list[tuple[datetime, str]]:
    """S3 목록(XML) → [(관측 시작 시각, 키)] — 규칙에 맞는 파일만"""
    root = ET.fromstring(xml_bytes)
    out = []
    for el in root.iter():
        if not el.tag.endswith("Key") or el.text is None:
            continue
        m = KEY_RE.search(el.text)
        if not m:
            continue
        try:
            at = datetime.strptime(m.group(1), "%Y%m%d%H%M%S").replace(tzinfo=UTC)
        except ValueError:
            continue
        out.append((at, el.text))
    return sorted(out)


def read_gmgsi(nc: bytes) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    """netCDF4(HDF5) → (data 2차원 0~255, 행별 위도, 열별 경도). 모양이 다르면 ValueError(형식이 바뀜 — 지어내지 않음)."""
    import h5py  # 서버 수집기 의존성(#187). 시험은 작은 HDF5를 만들어 넘김

    with h5py.File(io.BytesIO(nc), "r") as f:
        for k in ("data", "lat", "lon"):
            if k not in f:
                raise ValueError(f"GMGSI 파일에 {k}가 없음")
        d = f["data"]
        if d.ndim != 3 or d.shape[0] != 1:
            raise ValueError(f"data 모양이 {d.shape}")
        ny, nx = d.shape[1:]
        if f["lat"].shape != (ny, nx) or f["lon"].shape != (ny, nx):
            raise ValueError("lat/lon 모양이 data와 다름")
        data = np.asarray(d[0], dtype=np.float32)
        fill = d.attrs.get("_FillValue")
        if fill is not None:
            data[data == np.float32(np.ravel(fill)[0])] = np.nan
        if "dqf" in f and f["dqf"].shape == d.shape:
            # 품질 표시 0 = 정상. 20은 위성이 못 본 곳을 255로 채운 칸(2026-11-20 파일: 북극권 띠), −128은 채움 → 값 없음
            data[np.asarray(f["dqf"][0]) != 0] = np.nan
        lat = np.asarray(f["lat"][:, nx // 2], dtype=np.float64)
        lon = np.asarray(f["lon"][ny // 2, :], dtype=np.float64)
    if not (np.all(np.diff(lat) < 0) or np.all(np.diff(lat) > 0)):
        raise ValueError("위도가 한 방향으로 늘거나 줄지 않음")
    return data, lat, lon


def to_equirect(data: np.ndarray, lat: np.ndarray, lon: np.ndarray, width: int = WIDTH, height: int = HEIGHT) -> np.ndarray:
    """원본 격자(위도 간격이 고르지 않아도 됨, 경도는 한 바퀴를 어디서 시작해도 됨) → 등장방형 uint8 (height, width).
    칸 가운데 위도 = 90 − (i + 0.5)·180/height, 경도 = −180 + (j + 0.5)·360/width. 원본 위도 범위 밖·값 없음은 0."""
    h2, w2 = height * SUPER, width * SUPER
    t_lat = 90.0 - (np.arange(h2) + 0.5) * 180.0 / h2
    t_lon = -180.0 + (np.arange(w2) + 0.5) * 360.0 / w2
    # 위도: 늘어나는 순으로 맞춰 가장 가까운 행
    order = np.argsort(lat)
    lat_s = lat[order]
    pos = np.clip(np.searchsorted(lat_s, t_lat), 1, len(lat_s) - 1)
    nearer = np.where(np.abs(lat_s[pos - 1] - t_lat) <= np.abs(lat_s[pos] - t_lat), pos - 1, pos)
    rows = order[nearer]
    inside = (t_lat >= lat_s[0]) & (t_lat <= lat_s[-1])
    # 경도: −180~180으로 감은 뒤 늘어나는 순, 끝을 이어 붙여 날짜변경선에서도 가장 가까운 열
    lon_w = (lon + 180.0) % 360.0 - 180.0
    o2 = np.argsort(lon_w)
    lon_s = np.concatenate([lon_w[o2][-1:] - 360.0, lon_w[o2], lon_w[o2][:1] + 360.0])
    idx_s = np.concatenate([o2[-1:], o2, o2[:1]])
    p2 = np.clip(np.searchsorted(lon_s, t_lon), 1, len(lon_s) - 1)
    near2 = np.where(np.abs(lon_s[p2 - 1] - t_lon) <= np.abs(lon_s[p2] - t_lon), p2 - 1, p2)
    cols = idx_s[near2]
    big = data[np.ix_(rows, cols)]
    big = np.where(np.isfinite(big), big, 0.0)
    big[~inside, :] = 0.0
    img = Image.fromarray(np.clip(np.rint(big), 0, 255).astype(np.uint8), mode="L")
    return np.asarray(img.resize((width, height), Image.Resampling.BOX))


def encode_jpeg(px: np.ndarray) -> bytes:
    out = io.BytesIO()
    Image.fromarray(px, mode="L").save(out, format="JPEG", quality=JPEG_QUALITY, optimize=True)
    return out.getvalue()


def local_frames(out_dir: Path) -> dict[datetime, str]:
    out = {}
    for p in out_dir.iterdir():
        at = observed_of(p.name)
        if at is not None and p.is_file():
            out[at] = p.name
    return out


def select(times) -> list[datetime]:
    """목록·정리 규칙: 기준 = 가장 최근 사진, 기준 − 4일(포함) ~ 기준, 오래된 순"""
    ts = sorted(set(times))
    if not ts:
        return []
    newest = ts[-1]
    return [t for t in ts if t >= newest - WINDOW]


def cleanup(out_dir: Path) -> list[str]:
    local = local_frames(out_dir)
    keep = set(select(local))
    removed = []
    for at, name in sorted(local.items()):
        if at in keep:
            continue
        try:
            (out_dir / name).unlink()
        except OSError:
            log.exception("전 지구 구름 %s 삭제 실패 — 다음 회차에 다시", name)
            continue
        removed.append(name)
    return removed


def build_recent(out_dir: Path, now: datetime) -> dict:
    local = local_frames(out_dir)
    return {
        "schema": 1,
        "product": "NOAA GMGSI longwave infrared",
        "satellites": ["GOES-East", "GOES-West", "Meteosat (0°)", "Meteosat (Indian Ocean)", "Himawari-9"],
        "generated_at": iso_z(now),
        "window_hours": int(WINDOW / timedelta(hours=1)),
        "interval_minutes": 60,
        "frames": [{"observed_at": iso_z(t), "image": URL_PREFIX + local[t]} for t in select(local)],
        "width": WIDTH,
        "height": HEIGHT,
        "projection": "equirectangular, lon -180..180 left to right, lat 90..-90 top to bottom",
        "valid_lat_deg": [-72.7, 72.7],
        "pixel": "grayscale 0-255 as in source, brighter = colder (cloud tops, ice); 0 = no data (outside valid_lat or source quality flag not 0)",
        "source": {"name": "NOAA NESDIS GMGSI", "url": "https://registry.opendata.aws/noaa-gmgsi/", "via": "s3://noaa-gmgsi-pds"},
        "credit": "NOAA (GMGSI: GOES, Meteosat/EUMETSAT, Himawari/JMA)",
        "edited": True,
        "edits": ["reprojected from Mercator to equirectangular", "resized", "mapped onto a 3D sphere"],
    }


def run_once(
    fetch: Fetch,
    out_dir: Path,
    now: datetime,
    budget_s: float | None = None,
    clock: Callable[[], float] = time.monotonic,
    pause_s: float = 0.0,
) -> str:
    """한 회차. 결과: "updated" / "unchanged" / "partial"(예산이 다 돼 일부만) / "failed"(하나도 못 받음, 목록도 실패).
    예산(Codex 643004d ①): 요청마다 **남은 예산**을 timeout으로 넘기고(최대 REQUEST_TIMEOUT_S), 목록을 받은 뒤에도 마감을 다시 본다
    → 느린 요청 하나가 회차를 예산 너머로 끌지 않는다(같은 사진 스레드의 다른 일정이 밀리지 않게)."""
    start = clock()
    out_dir.mkdir(parents=True, exist_ok=True)
    local = local_frames(out_dir)
    have_hours = {hour_floor(t) for t in local}
    result = "unchanged"
    failures = 0
    tried = 0

    def left() -> float | None:
        return None if budget_s is None else budget_s - (clock() - start)

    def timeout() -> float:
        r = left()
        return REQUEST_TIMEOUT_S if r is None else max(MIN_TIMEOUT_S, min(REQUEST_TIMEOUT_S, r))

    for hour in wanted_hours(now):
        if hour in have_hours:
            continue
        if (r := left()) is not None and r <= 0:
            result = "partial"
            break
        tried += 1
        try:
            found = parse_listing(fetch(list_url(hour), timeout=timeout()))
            if not found:
                continue  # 아직 안 올라옴(또는 원천에 없는 시간) — 지어내지 않음
            if (r := left()) is not None and r <= 0:
                tried -= 1  # 목록만 보고 마감: 실패가 아니라 다음 회차로
                result = "partial"
                break
            at, key = found[0]
            nc = fetch(f"{S3_BASE}/{key}", timeout=timeout())
            if len(nc) < MIN_NC_BYTES:
                raise ValueError(f"netCDF가 아님({len(nc)}바이트)")
            write_atomic(out_dir / image_name(at), encode_jpeg(to_equirect(*read_gmgsi(nc))))
            have_hours.add(hour)
            result = "updated" if result == "unchanged" else result
        except Exception:  # noqa: BLE001 (한 시간 실패는 그 시간만, 다음 회차에 다시)
            failures += 1
            log.exception("전 지구 구름 %s 받기 실패", hour)
        if pause_s:
            time.sleep(pause_s)
    if tried and failures == tried and result == "unchanged":
        result = "failed"
    try:
        cleanup(out_dir)
    except Exception:
        log.exception("전 지구 구름 정리 실패 — 다음 회차로")
    try:
        write_atomic(out_dir / "recent.json", json.dumps(build_recent(out_dir, now), ensure_ascii=False).encode())
    except Exception:
        log.exception("global/recent.json 쓰기 실패 — 지난 목록 유지")
    return result


RECV_BYTES = 64 * 1024  # 한 번 받기(read1 = 소켓에서 한 번만 받음)


def _limit_recv(resp, seconds: float) -> None:
    """다음 한 번 받기가 기다릴 수 있는 시간을 남은 시간으로(urllib 응답의 소켓). 소켓이 없는 가짜 응답이면 그냥 둔다."""
    sock = getattr(getattr(getattr(resp, "fp", None), "raw", None), "_sock", None)
    if sock is not None:
        sock.settimeout(max(seconds, 0.01))


def http_fetch(url: str, timeout: float = REQUEST_TIMEOUT_S) -> bytes:
    """timeout = 이 요청 **전체**에 쓸 수 있는 초. urllib의 timeout은 한 번 받을 때마다의 제한이고 read(n)은 n바이트가
    찰 때까지 여러 번 받으며 기다릴 수 있어(Codex 854e787 ①), 한 번씩만 받으며(read1) 받기마다 남은 시간으로 제한하고
    받기 사이에 전체 마감을 본다 → 조금씩 흘러오는 응답도 마감을 크게 넘지 않는다."""
    deadline = time.monotonic() + timeout
    req = urllib.request.Request(url, headers={"User-Agent": "dalmeong-collector"})
    with urllib.request.urlopen(req, timeout=timeout) as resp:  # noqa: S310 (고정된 https 주소)
        chunks = []
        while True:
            left = deadline - time.monotonic()
            if left <= 0:
                raise TimeoutError(f"{timeout:.0f}초 안에 다 받지 못함: {url}")
            _limit_recv(resp, left)
            chunk = resp.read1(RECV_BYTES)
            if not chunk:
                return b"".join(chunks)
            chunks.append(chunk)
