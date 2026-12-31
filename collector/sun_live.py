"""망원으로 본 해 표면 일렁임(#177, 사람 11/23 '177 해야 해'): SDO AIA 193Å 최근 1시간을 2분 칸으로 (계약 29절).

- 원천: Helioviewer.org API v2(https://api.helioviewer.org/docs/v2/). AIA 193Å는 약 12~36초마다 들어오고, 가장 새 사진은
  지금보다 약 1시간 늦다(11/23 확인). SDO browse(13·20절)는 약 10분 간격이라 짧은 일렁임이 안 보여 따로 받는다.
  - getClosestImage(date, sourceId 11 = AIA 193) → 그 시각에 가장 가까운 사진의 촬영 시각·태양 반지름
  - takeScreenshot(display=true) → 1024px PNG. 원판 지름이 사진 너비의 DISK_FRACTION(0.79, browse와 같음)이 되도록 imageScale을
    사진마다 정함 → 화면이 browse 원판 위에 그대로 겹침. 받은 PNG는 JPEG(품질 80, 약 80 KB)로 바꿔 저장
- 이용: "Courtesy of NASA/SDO and the AIA, EVE, and HMI science teams"(SDO 이용 규칙, 비상업·교육 이용은 허락 없이 가능),
  Helioviewer.org 거쳐 받음. browse류(과학 분석용 아님)
- 칸: 가장 새 사진 시각 L에서 1시간 전까지, 분이 짝수인 2분 칸(초 00)마다 칸에서 ±60초 안의 사진 한 장 → 최대 31장 + L
- 정리: 창 밖 사진은 지운다. 목록 `live.json`은 매 회차 끝에 폴더에 실제로 있는 사진으로 교체(받기 실패 회차 포함)
"""

from __future__ import annotations

import io
import json
import logging
import time
import urllib.parse
import urllib.request
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Callable

from collector.sun_image import iso_z, local_frames, image_name, write_atomic

log = logging.getLogger("collector.sun_live")

API = "https://api.helioviewer.org/v2"
SOURCE_ID = 11  # Helioviewer 자료 번호: SDO AIA 193 (docs/v2/appendix/data_sources)
LAYERS = "[SDO,AIA,AIA,193,1,100]"
WINDOW = timedelta(hours=1)
SLOT = timedelta(minutes=2)
TOLERANCE = timedelta(seconds=60)
IMAGE_PX = 1024
DISK_FRACTION = 0.79  # 사진 너비 대비 원판 지름 — browse(13절)와 같게 정해 화면에서 그대로 겹침
JPEG_QUALITY = 80
URL_PREFIX = "/images/sun/live/"
LIST_NAME = "live.json"
MIN_BYTES = 10_000

FetchJson = Callable[[str, float], dict]  # (주소, 남은 시간 초) — 그 안에 응답을 다 읽지 못하면 예외
FetchBytes = Callable[[str, float], bytes]
REQUEST_MAX_S = 60.0  # 예산이 없을 때(혼자 돌릴 때) 요청 하나의 최대 시간


def parse_hv_time(s: str) -> datetime:
    """Helioviewer 시각 'YYYY-MM-DD HH:MM:SS'(UTC) → datetime"""
    return datetime.strptime(s, "%Y-%m-%d %H:%M:%S").replace(tzinfo=UTC)


def slots(latest: datetime) -> list[datetime]:
    """latest − 1시간(포함) ~ latest 사이의 2분 칸(분 짝수, 초 00), 새것부터"""
    start = latest - WINDOW
    t = latest.replace(second=0, microsecond=0)
    t -= timedelta(minutes=t.minute % 2)
    out = []
    while t >= start:
        out.append(t)
        t -= SLOT
    return out


def image_scale(rsun_px: float, scale_arcsec: float) -> float:
    """원판 지름이 IMAGE_PX × DISK_FRACTION 픽셀이 되는 Helioviewer imageScale(초각/픽셀). rsun_px·scale = 원본 사진의 태양 반지름·배율"""
    return 2 * rsun_px * scale_arcsec / (DISK_FRACTION * IMAGE_PX)


def closest_url(at: datetime) -> str:
    return f"{API}/getClosestImage/?" + urllib.parse.urlencode({"date": iso_z(at), "sourceId": SOURCE_ID})


def screenshot_url(at: datetime, scale: float) -> str:
    q = {
        "date": iso_z(at), "imageScale": f"{scale:.6f}", "layers": LAYERS, "x0": 0, "y0": 0,
        "width": IMAGE_PX, "height": IMAGE_PX, "display": "true", "watermark": "false",
    }
    return f"{API}/takeScreenshot/?" + urllib.parse.urlencode(q)


def covered(slot: datetime, have: list[datetime]) -> bool:
    return any(abs(t - slot) <= TOLERANCE for t in have)


def keep_set(local: list[datetime], latest: datetime) -> set[datetime]:
    """창 안(latest − 1시간 ~ latest)에서 칸마다 가장 가까운 한 장(같은 거리면 이른 쪽) + latest와 가장 가까운 것"""
    keep: set[datetime] = set()
    inside = [t for t in local if latest - WINDOW - TOLERANCE <= t <= latest + TOLERANCE]
    for s in slots(latest):
        near = [t for t in inside if abs(t - s) <= TOLERANCE]
        if near:
            keep.add(min(near, key=lambda t: (abs(t - s), t)))
    if inside:
        keep.add(max(inside))
    return keep


def to_jpeg(png: bytes) -> bytes:
    from PIL import Image  # 수집기 의존성(pyproject)

    im = Image.open(io.BytesIO(png)).convert("RGB")
    if im.size != (IMAGE_PX, IMAGE_PX):
        raise ValueError(f"크기가 {im.size}")
    out = io.BytesIO()
    im.save(out, "JPEG", quality=JPEG_QUALITY, optimize=True)
    return out.getvalue()


def build_list(image_dir: Path, now: datetime) -> dict:
    frames = sorted(local_frames(image_dir).items())
    return {
        "schema": 1,
        "instrument": "SDO/AIA",
        "wavelength_a": 193,
        "generated_at": iso_z(now),
        "window_minutes": int(WINDOW.total_seconds() // 60),
        "interval_minutes": int(SLOT.total_seconds() // 60),
        "frames": [{"observed_at": iso_z(t), "image": f"{URL_PREFIX}{name}"} for t, name in frames],
        "width": IMAGE_PX,
        "height": IMAGE_PX,
        "disk_fraction": DISK_FRACTION,
        "source": {"name": "NASA/SDO", "url": "https://sdo.gsfc.nasa.gov/data/", "via": "Helioviewer.org API v2 takeScreenshot"},
        "credit": "Courtesy of NASA/SDO and the AIA science team · via Helioviewer.org",
        "edited": True,
        "edits": ["PNG to JPEG", "mapped onto a disk in the sky", "played fast in a loop"],
    }


def cleanup(image_dir: Path, latest: datetime) -> list[str]:
    local = local_frames(image_dir)
    keep = keep_set(list(local), latest)
    gone = []
    for t, name in local.items():
        if t not in keep:
            (image_dir / name).unlink(missing_ok=True)
            gone.append(name)
    return gone


def run_once(
    fetch_json: FetchJson,
    fetch_bytes: FetchBytes,
    image_dir: Path,
    now: datetime,
    budget_s: float | None = None,
    clock: Callable[[], float] = time.monotonic,
) -> str:
    """한 회차. 결과: "updated" / "unchanged" / "partial"(예산 시간이 다 돼 일부만) / "failed"(가장 새 사진을 못 알아냄)."""
    start = clock()
    image_dir.mkdir(parents=True, exist_ok=True)
    result = "unchanged"

    def left() -> float:
        """이 회차에 남은 시간(초). 예산이 없으면 요청 하나의 최대 시간(Codex 92468ba ①: 요청·응답 읽기마다 남은 시간 적용)"""
        return REQUEST_MAX_S if budget_s is None else min(REQUEST_MAX_S, budget_s - (clock() - start))

    try:
        head = fetch_json(closest_url(now), left())
        latest = parse_hv_time(head["date"])
    except Exception:  # noqa: BLE001
        log.warning("Helioviewer 가장 새 사진 알아내기 실패")
        latest = None
        result = "failed"
    if latest is not None:
        have = list(local_frames(image_dir))
        for s in slots(latest):  # 새것부터
            if covered(s, have):
                continue
            if left() <= 0:
                result = "partial"
                break
            try:
                info = fetch_json(closest_url(s), left())
                at = parse_hv_time(info["date"])
                if abs(at - s) > TOLERANCE or covered(at, have):
                    continue  # 그 칸에 사진이 없음(지어내지 않음) 또는 이미 있는 사진
                if left() <= 0:
                    result = "partial"
                    break
                data = to_jpeg(fetch_bytes(screenshot_url(at, image_scale(float(info["rsun"]), float(info["scale"]))), left()))
                if len(data) < MIN_BYTES:
                    raise ValueError(f"너무 작음({len(data)}바이트)")
                write_atomic(image_dir / image_name(at), data)
                have.append(at)
                result = "updated" if result == "unchanged" else result
            except Exception:  # noqa: BLE001 (한 장 실패는 그 장만, 다음 회차에 다시)
                log.exception("해 일렁임 사진 %s 받기 실패", iso_z(s))
        try:
            cleanup(image_dir, latest)
        except Exception:
            log.exception("해 일렁임 사진 정리 실패")
    try:
        write_atomic(image_dir / LIST_NAME, json.dumps(build_list(image_dir, now), ensure_ascii=False).encode())
    except Exception:
        log.exception("%s 쓰기 실패 — 지난 목록 유지", LIST_NAME)
    return result


def _get(url: str, timeout_s: float, chunk: int = 64 * 1024) -> bytes:
    """timeout_s 안에 응답을 다 읽어야 함(연결·읽기 한 번마다가 아니라 전체). 넘으면 TimeoutError — 회차 예산을 넘지 않게"""
    if timeout_s <= 0:
        raise TimeoutError("회차 예산 없음")
    deadline = time.monotonic() + timeout_s
    req = urllib.request.Request(url, headers={"User-Agent": "dalmeong-collector"})
    with urllib.request.urlopen(req, timeout=timeout_s) as resp:  # noqa: S310 (고정된 https 주소)
        parts = []
        while True:
            rest = deadline - time.monotonic()
            if rest <= 0:
                raise TimeoutError(f"{timeout_s:.1f}초 안에 다 받지 못함")
            sock = getattr(getattr(resp.fp, "raw", None), "_sock", None)  # 읽기 한 번도 남은 시간까지만(없으면 처음 timeout)
            if sock is not None:
                sock.settimeout(rest)
            b = resp.read(chunk)
            if not b:
                return b"".join(parts)
            parts.append(b)


def http_json(url: str, timeout_s: float = REQUEST_MAX_S) -> dict:
    return json.loads(_get(url, timeout_s))


def http_bytes(url: str, timeout_s: float = REQUEST_MAX_S) -> bytes:
    return _get(url, timeout_s)
