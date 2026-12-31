"""태양 사진 약 4일·10분 간격 캐시 (#12, 결정 016 → #187 최종 사양 결정 018, 계약 contracts-1A.md 13절·20절).

SDO AIA 193Å browse 1024px 사진을 10분마다 받아 최근 약 4일을 둔다(최종 사양: 화면 시각의 실제 해 표면, 해 한 바퀴 = 실제 약 59시간). 지구 사진 캐시(#21, 6·10절)와 같은 규칙:
사진 파일 이름 = 관측 시각, 임시 파일 + 이름 바꾸기, 매 회차 끝에 폴더에 **실제로 있는** 사진으로 `recent.json` 교체.

한 회차(run_once)에 하는 일:
1. SDO 날짜 폴더 목록을 읽는다(하루 목록이 약 1.6MB라 오늘 + **덜 찬 날만**, 새 날부터 한 번에 최대 LIST_DAYS_PER_RUN일.
   덜 찬 날 = 4일 창 안에서 그날 있어야 할 10분 칸 사진보다 GAP_OK장 넘게 모자란 날. 처음 4일치·장애 뒤 빈 시간을 회차마다 나눠 메운다).
2. 고르기(select): 가장 최근 사진 = '지금' + 그보다 4일 이내의 10분 칸마다 가장 가까운 사진(±5분) 한 장씩. 최대 577장.
   정각 기준이라 이미 받은 지난 시간의 사진은 회차가 바뀌어도 그대로 고른다(다시 받지 않음).
3. 고른 것 중 없는 사진을 **새것부터** 받는다(예산 시간이 있으면 넘기 전에 멈춤 — 개발 서버 켤 때용).
4. 정리: 폴더 사진으로 다시 고른 것 밖의 사진을 지운다(지난 회차의 '지금' 사진, 4일 밖). 가장 최근 사진은 늘 남는다.
5. `recent.json`을 교체한다(받기 실패 회차 포함 — 정리 다음이라 지운 사진은 목록에 없다).

받기에 실패하면 기존 사진·`recent.json`(다시 씀)은 그대로 둔다. 네트워크 함수(fetch)를 인자로 받아 테스트는 샘플 응답으로.
표준 라이브러리만 쓴다(개발 PC에서 `python scripts/fetch_sun_week.py`로 바로 돌게).
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import re
import time
import urllib.request
from collections.abc import Callable
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

log = logging.getLogger("collector.sun_image")

SDO_BASE = "https://sdo.gsfc.nasa.gov/assets/img/browse"
LISTING_RE = re.compile(r'href="((\d{8})_(\d{6})_1024_0193\.jpg)"')
URL_PREFIX = "/images/sun/"  # caddy가 주는 주소 (계약 13절), 개발 서버는 web/public/images/sun/
WINDOW = timedelta(days=4)  # 최종 사양(결정 018): 해 한 바퀴 = 실제 약 59시간 + 여유(전 지구 구름과 같게)
SLOT = timedelta(minutes=10)  # 10분 칸(사람 추가 확정 11/21): 화면 시각의 실제 해 표면
TOLERANCE = timedelta(minutes=5)  # 칸 시각에서 이만큼 안쪽 사진만 그 칸 사진으로(칸의 절반, SDO browse는 약 10분 간격)
LIST_DAYS_PER_RUN = 8  # 한 회차에 읽는 날짜 목록 최대 수(하루 약 1.6MB) — 4일 창은 오늘 + 4일 = 5개라 한 번에 다 읽힘
RELIST_AFTER = timedelta(hours=6)  # 덜 찬 지난 날짜 목록은 이만큼 지나야 다시 읽음(원천에 영영 빠진 날이 자리를 막지 않게, Codex ②)
GAP_OK = 6  # 그날 있어야 할 10분 칸 사진보다 이만큼(1시간치)까지 모자라면 다 찬 날로 봄(원천의 작은 빈 시간 때문에 다시 읽지 않게)
INTERVAL_S = 600  # 10분 칸(혼자 돌릴 때, 운영은 loop.IMAGE_EVERY)
IMAGE_PX = 1024
MIN_BYTES = 10_000  # 이보다 작으면 사진이 아닌 응답(오류 페이지 등)으로 본다



@dataclass(frozen=True)
class Channel:
    """받을 파장 하나(#245). 193Å = 넓게 볼 때·타임랩스(13·20절), 304Å = 망원으로 볼 때 홍염·채층(27절)."""

    wavelength_a: int
    slot: timedelta  # 칸 간격
    tolerance: timedelta  # 칸 시각에서 이만큼 안쪽 사진만 그 칸 사진으로
    gap_ok: int  # 그날 있어야 할 칸보다 이만큼까지 모자라면 다 찬 날로 봄
    url_prefix: str  # caddy가 주는 주소(사진 폴더)

    @property
    def listing_re(self) -> re.Pattern:
        return re.compile(r'href="((\d{8})_(\d{6})_1024_%04d\.jpg)"' % self.wavelength_a)


CH193 = Channel(193, SLOT, TOLERANCE, GAP_OK, URL_PREFIX)
# 304Å(#245, 결정 018 Q139): 망원으로 해를 볼 때만 쓰므로 1시간 칸(4일 97장 — 193Å 577장의 약 1/6, 서버 디스크·받기 부담 작게).
# 홍염·채층 모양은 몇 시간에 걸쳐 바뀌어 1시간 사이는 두 장 섞기로 충분[추론]
CH304 = Channel(304, timedelta(hours=1), timedelta(minutes=30), 1, "/images/sun/304/")

NAME_FORMAT = "%Y%m%dT%H%M%SZ"
NAME_RE = re.compile(r"^\d{8}T\d{6}Z\.jpg$")

Fetch = Callable[[str], bytes]


def iso_z(t: datetime) -> str:
    return t.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def image_name(at: datetime) -> str:
    return at.strftime(NAME_FORMAT) + ".jpg"


def observed_of(name: str) -> datetime | None:
    """이름 규칙에 맞고 날짜로 읽히면 관측 시각, 아니면 None(그런 파일은 건드리지 않음)."""
    if not NAME_RE.match(name):
        return None
    try:
        return datetime.strptime(name[:16], NAME_FORMAT).replace(tzinfo=UTC)
    except ValueError:
        return None


def parse_listing(html: str, day_url: str, ch: Channel = CH193) -> dict[datetime, str]:
    """SDO 날짜 폴더 목록 → {관측 시각: 원래 주소}(ch 파장만)"""
    out = {}
    for name, d, t in ch.listing_re.findall(html):
        try:
            at = datetime.strptime(d + t, "%Y%m%d%H%M%S").replace(tzinfo=UTC)
        except ValueError:
            continue
        out[at] = day_url + name
    return out


def select(times: list[datetime] | set[datetime], ch: Channel = CH193) -> list[datetime]:
    """계약 13절(20절로 4일·10분) 고르기: 가장 최근 = 기준. 기준 − 4일(포함) ~ 기준 사이의 10분 칸마다 가장 가까운 사진(±5분, 같은 거리면
    이른 쪽) + 기준. 오래된 순, 마지막 = 기준, 같은 사진은 한 번만."""
    ts = sorted(set(times))
    if not ts:
        return []
    newest = ts[-1]
    picked = {newest}
    hour = _slot_floor(newest - WINDOW, ch)
    if hour < newest - WINDOW:
        hour += ch.slot
    i = 0
    while hour <= newest:
        while i + 1 < len(ts) and ts[i + 1] <= hour:
            i += 1  # ts[i] = hour 이하에서 가장 늦은 사진(없으면 0번)
        best = min(ts[i : i + 2], key=lambda t: (abs(t - hour), t))
        if abs(best - hour) <= ch.tolerance and best >= newest - WINDOW:
            picked.add(best)
        hour += ch.slot
    return sorted(picked)


def _slot_floor(t: datetime, ch: Channel) -> datetime:
    """t 이하에서 가장 늦은 칸 시각(10분 칸 = 10분 단위, 1시간 칸 = 정각)."""
    step = int(ch.slot / timedelta(minutes=1))
    m = t.hour * 60 + t.minute
    m = m // step * step
    return t.replace(hour=m // 60, minute=m % 60, second=0, microsecond=0)


def local_frames(image_dir: Path) -> dict[datetime, str]:
    out = {}
    for p in image_dir.iterdir():
        at = observed_of(p.name)
        if at is not None and p.is_file():
            out[at] = p.name
    return out


def write_atomic(path: Path, data: bytes) -> None:
    """임시 파일에 다 쓴 뒤 이름 바꾸기 → caddy가 반쯤 쓴 파일을 주는 일이 없다(지구 캐시와 같음)."""
    tmp = path.with_name(path.name + ".tmp")
    try:
        tmp.write_bytes(data)
        os.replace(tmp, path)
    except BaseException:
        tmp.unlink(missing_ok=True)
        raise


def looks_like_jpeg(data: bytes) -> bool:
    return len(data) >= MIN_BYTES and data[:3] == b"\xff\xd8\xff"


def expected_hours(day: datetime, start: datetime, end: datetime, ch: Channel = CH193) -> int:
    """day(0시) 하루 중 [start, end] 안에 드는 칸 수(193Å 10분 칸, 304Å 1시간 칸)"""
    lo = max(day, start)
    hi = min(day + timedelta(days=1) - timedelta(microseconds=1), end)
    if hi < lo:
        return 0
    first = _slot_floor(lo, ch)
    if first < lo:
        first += ch.slot
    return 0 if first > hi else int((hi - first) / ch.slot) + 1


def list_days(local: list[datetime], now: datetime, checked: dict[str, datetime] | None = None,
              ch: Channel = CH193) -> list[datetime]:
    """읽을 날짜 폴더: 오늘 + 창 안에서 덜 찬 날, 최대 LIST_DAYS_PER_RUN개.
    Codex 643004d ②: 원천에 영영 빠진 사진이 있는 날이 늘 앞자리를 차지해 다른 날이 밀리지 않게 —
    checked(날짜 → 마지막으로 목록을 읽은 시각)를 보고 RELIST_AFTER 안에 읽은 날은 건너뛰고,
    **아직 안 읽은 날(새 날부터) → 오래전에 읽은 날** 순으로 고른다(돌아가며 다시 읽음)."""
    checked = checked or {}
    today = now.replace(hour=0, minute=0, second=0, microsecond=0)
    start = now - WINDOW
    cands = []
    for k in range(1, WINDOW.days + 1):
        day = today - timedelta(days=k)
        need = expected_hours(day, start, now, ch)
        have = sum(1 for t in local if day <= t < day + timedelta(days=1) and t >= start - ch.tolerance)
        if not need or have >= need - ch.gap_ok:
            continue
        last = checked.get(day.strftime("%Y-%m-%d"))
        if last is not None and now - last < RELIST_AFTER:
            continue
        cands.append((last is not None, last or now, k, day))
    cands.sort(key=lambda c: (c[0], c[1], c[2]))
    return [today] + [c[3] for c in cands][: LIST_DAYS_PER_RUN - 1]


CHECKED_FILE = "list_checked.json"  # 날짜별 마지막 목록 읽은 시각(사진 폴더 안, 사진 이름 규칙과 겹치지 않음)


CHECKED_KEY_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
CHECKED_AT_RE = re.compile(r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$")  # iso_z가 쓰는 UTC 형식만(시간대 없는 날짜는 깨진 것)


def load_checked(image_dir: Path, now: datetime) -> dict[str, datetime]:
    """날짜 → 마지막으로 목록을 읽은 UTC 시각. 파일이 없거나 형식이 하나라도 틀리면 통째로 무시({} = 모두 안 읽은 날),
    다음 회차 끝에 바른 형식으로 다시 쓴다. 비교까지 복구 처리 안에서 한다(Codex 854e787 ②)."""
    try:
        raw = json.loads((image_dir / CHECKED_FILE).read_text(encoding="utf-8"))
        if not isinstance(raw, dict):
            return {}
        out = {}
        for k, v in raw.items():
            if not (isinstance(v, str) and CHECKED_KEY_RE.match(k) and CHECKED_AT_RE.match(v)):
                return {}
            out[k] = datetime.strptime(v, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC)
        return {k: v for k, v in out.items() if v > now - WINDOW - timedelta(days=1)}  # 창 밖 날짜는 잊음
    except (OSError, ValueError, AttributeError, TypeError):
        return {}


def build_recent(image_dir: Path, now: datetime, ch: Channel = CH193) -> dict:
    """폴더에 실제로 있는 사진으로 `recent.json` 내용(계약 13절, 304Å는 27절 — 같은 모양)."""
    local = local_frames(image_dir)
    return {
        "schema": 1,
        "instrument": "SDO/AIA",
        "wavelength_a": ch.wavelength_a,
        "generated_at": iso_z(now),
        "window_hours": int(WINDOW / timedelta(hours=1)),
        "interval_minutes": int(ch.slot / timedelta(minutes=1)),
        "frames": [{"observed_at": iso_z(t), "image": ch.url_prefix + local[t]} for t in select(local.keys(), ch)],
        "width": IMAGE_PX,
        "height": IMAGE_PX,
        "disk_fraction": 0.79,
        "source": {"name": "NASA/SDO", "url": "https://sdo.gsfc.nasa.gov/data/", "via": "sdo.gsfc.nasa.gov browse 1024px"},
        "credit": "Courtesy of NASA/SDO and the AIA science team",
        "edited": True,
        "edits": ["bottom time label hidden", "mapped onto a disk in the sky"],
    }


def cleanup(image_dir: Path, ch: Channel = CH193) -> list[str]:
    """폴더 사진으로 고른 것 밖의 사진을 지운다. 가장 최근 사진은 select가 늘 고르므로 남는다."""
    local = local_frames(image_dir)
    keep = set(select(local.keys(), ch))
    removed = []
    for at, name in sorted(local.items()):
        if at in keep:
            continue
        try:
            (image_dir / name).unlink()
        except OSError:
            log.exception("사진 %s 삭제 실패 — 다음 회차에 다시 시도", name)
            continue
        removed.append(name)
    return removed


def run_once(
    fetch: Fetch,
    image_dir: Path,
    now: datetime,
    budget_s: float | None = None,
    clock: Callable[[], float] = time.monotonic,
    pause_s: float = 0.0,
    ch: Channel = CH193,
) -> str:
    """한 회차(ch 파장 하나, 폴더도 파장마다 따로). 결과: "updated"(새 사진) / "unchanged" / "partial"(예산 시간이 다 돼 일부만) / "failed"(목록을 못 받음)."""
    start = clock()
    image_dir.mkdir(parents=True, exist_ok=True)
    local = local_frames(image_dir)
    result = "unchanged"
    remote: dict[datetime, str] = {}
    checked = load_checked(image_dir, now)
    for day in list_days(list(local), now, checked, ch):
        url = f"{SDO_BASE}/{day:%Y/%m/%d}/"
        checked[day.strftime("%Y-%m-%d")] = now  # 받기 실패도 '읽어 봄' — 다음엔 다른 날이 먼저
        try:
            remote.update(parse_listing(fetch(url).decode("utf-8", "replace"), url, ch))
        except Exception:  # noqa: BLE001 (아직 없는 날짜 폴더 등 — 그날만 건너뜀)
            log.warning("SDO 목록 %s 받기 실패", url)
    if not remote:
        result = "failed"
    else:
        wanted = sorted((t for t in select(set(remote) | set(local), ch) if t not in local and t in remote), reverse=True)
        for i, at in enumerate(wanted):  # 새것부터: 예산이 모자라도 '지금'과 가까운 시간은 있게
            if budget_s is not None and clock() - start > budget_s:
                result = "partial"
                # 예산 때문에 못 받은 날은 원천 탓이 아니므로 '읽어 봄'에서 빼서 다음 회차가 바로 이어 받게
                for t in wanted[i:]:
                    checked.pop(t.strftime("%Y-%m-%d"), None)
                break
            try:
                data = fetch(remote[at])
                if not looks_like_jpeg(data):
                    raise ValueError(f"JPEG가 아님({len(data)}바이트)")
                write_atomic(image_dir / image_name(at), data)
                result = "updated" if result == "unchanged" else result
            except Exception:  # noqa: BLE001 (한 장 실패는 그 장만 건너뜀, 다음 회차에 다시)
                log.exception("태양 사진 %s 받기 실패", remote[at])
            if pause_s:
                time.sleep(pause_s)  # 처음 몰아 받을 때 원천 서버에 부담 주지 않게
    try:
        write_atomic(image_dir / CHECKED_FILE, json.dumps({k: iso_z(v) for k, v in checked.items()}).encode())
    except Exception:
        log.exception("%s 쓰기 실패 — 다음 회차는 처음부터 순서대로", CHECKED_FILE)
    try:
        cleanup(image_dir, ch)
    except Exception:
        log.exception("태양 사진 정리 실패 — 다음 회차로 넘어감")
    try:
        recent = build_recent(image_dir, now, ch)
        write_atomic(image_dir / "recent.json", json.dumps(recent, ensure_ascii=False).encode())
    except Exception:
        log.exception("태양 recent.json 쓰기 실패 — 지난 목록 유지")
    return result


def http_fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "dalmeong-collector"})
    with urllib.request.urlopen(req, timeout=60) as resp:  # noqa: S310 (고정된 https 주소)
        return resp.read()


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="SDO 태양 사진 약 4일·10분 캐시 (계약 13절·20절)")
    ap.add_argument("--dir", default=os.environ.get("SUN_IMAGE_DIR", "/images/sun"))
    ap.add_argument("--once", action="store_true", help="한 회차만 (개발 서버 켤 때)")
    ap.add_argument("--budget-s", type=float, default=None, help="이 시간(초)이 지나면 받기를 멈추고 목록을 씀")
    ap.add_argument("--wavelength", type=int, choices=(193, 304), default=193, help="304 = 망원용 304Å(--dir 아래 304/에, #245)")
    args = ap.parse_args(argv)
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")
    ch = CH304 if args.wavelength == 304 else CH193
    image_dir = Path(args.dir) / "304" if ch is CH304 else Path(args.dir)
    while True:
        result = run_once(http_fetch, image_dir, datetime.now(UTC), budget_s=args.budget_s, pause_s=0.2, ch=ch)
        n = len(local_frames(image_dir))
        log.info("태양 사진 회차: %s (%d장)", result, n)
        if args.once:
            return {"failed": 1, "partial": 3}.get(result, 0)  # 3 = 예산 시간이 다 돼 일부만(나머지는 다음에)
        time.sleep(INTERVAL_S)


if __name__ == "__main__":
    raise SystemExit(main())
