"""밝은 혜성 위치 캐시 (#207, 계약 `docs/contracts-1A.md` 25절). 수집기 사진 바퀴가 하루에 한 번 부른다.

1) MPC `CometEls.txt`(약 165 KB, 혜성 약 970개의 궤도 요소)를 받아, 지금 해에서의 거리 r을 케플러 식으로 계산하고
   어림 등급(H + 5·log10(가장 가까울 수 있는 거리) + 2.5·G·log10 r — 낙관적)으로 후보 CANDIDATES개를 고른다.
   목록의 밝기 상수는 크게 틀릴 수 있어(161P: 계산 9.7등급, 실제 16.2등급 — 조사 문서 3절) 후보 고르기에만 쓴다.
2) 후보마다 JPL Horizons에 지구 중심에서 본 적경·적위·전체 등급(T-mag)·해 거리 r·지구 거리 Δ를 6시간 간격으로
   (지금 −4일 ~ +1일) 묻고(1초 간격), 지금 등급이 밝은 KEEP개를 `/images/sky/comets.json`으로 둔다.
   화면은 화면 시각(지난 약 59시간)의 위치를 이 표에서 보간한다 — 화면에서 궤도를 풀지 않음.

관측자는 지구 중심(500@399). 화면의 자리(1/5 거리 달, 지구에서 약 7만 7천 km)와의 시차는 혜성이 0.3 AU보다 멀면 0.02° 미만[추론].
받은 것이 이상하면(목록이 너무 짧음·Horizons가 하나도 안 됨) 기존 파일을 그대로 둔다.
"""

from __future__ import annotations

import json
import logging
import math
import time
import urllib.parse
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

from collector import earth_global
from collector.earth_image import iso_z, write_atomic

log = logging.getLogger(__name__)

MPC_URL = "https://www.minorplanetcenter.net/iau/MPCORB/CometEls.txt"
HORIZONS_URL = "https://ssd.jpl.nasa.gov/api/horizons.api"
FILE = "comets.json"
CREDIT = {"source": "MPC CometEls.txt + JPL Horizons", "link": "https://ssd.jpl.nasa.gov/horizons/"}
CANDIDATES = 20  # Horizons에 물을 후보 수(1초 간격 → 약 20~40초)
KEEP = 5  # 파일에 남길 밝은 혜성 수
MIN_ROWS = 100  # 목록이 이보다 짧으면 이상한 응답(안내 글 등)
EVERY = timedelta(hours=24)
SLACK = timedelta(hours=1)  # 파일이 이만큼 덜 오래됐어도 다시 받음(하루 일정이 조금 밀려도)
BEFORE, AFTER, STEP_H = timedelta(days=4), timedelta(days=1), 6  # 화면은 지난 약 59시간 + 하루 늦은 파일
K_GAUSS = 0.01720209895  # 가우스 중력 상수(rad/일, AU)

Fetch = Callable[[str, float], bytes]  # (주소, 남은 시간 초) — 이 시간 안에 끝나거나 TimeoutError(OSError)
REQUEST_S = 30.0  # 요청 하나의 최대 시간


class BadData(ValueError):
    """받은 것이 기대한 모양이 아님."""


def _num(text: str) -> float | None:
    try:
        v = float(text)
    except ValueError:
        return None
    return v if math.isfinite(v) else None


def parse_mpc(text: str) -> list[dict]:
    """MPC 혜성 궤도 요소(고정폭, https://minorplanetcenter.net/iau/info/CometOrbitFormat.html) → 행 목록.
    한 행: {name, horizons, tp(datetime UTC), q, e, H, G}. 읽을 수 없는 줄은 건너뜀."""
    rows = []
    for line in text.splitlines():
        if len(line) < 103:
            continue
        y, mo, d = _num(line[14:18]), _num(line[19:21]), _num(line[22:29])
        q, e, h, g = _num(line[30:39]), _num(line[41:49]), _num(line[90:95]), _num(line[96:100])
        name = line[102:158].strip()
        if None in (y, mo, d, q, e, h, g) or not name or q <= 0 or e < 0:
            continue
        try:
            tp = datetime(int(y), int(mo), 1, tzinfo=UTC) + timedelta(days=d - 1)
        except ValueError:
            continue
        rows.append({"name": name, "horizons": horizons_id(name), "tp": tp, "q": q, "e": e, "H": h, "G": g})
    return rows


def horizons_id(name: str) -> str:
    """MPC 이름 → Horizons 지정자. '78P/Gehrels' → '78P', 'C/2026 A2 (Bok)' → 'C/2026 A2'."""
    base = name.split(" (")[0].strip()
    head, _, _ = base.partition("/")
    return head if head.endswith("P") and head[:-1].isdigit() else base


def sun_distance_au(q: float, e: float, days_from_tp: float) -> float:
    """근일점에서 days일 지난(음수면 전) 해 거리(AU). 타원·포물선(Barker)·쌍곡선 케플러 방정식."""
    if abs(1 - e) < 1e-3:  # 거의 포물선
        w = 3 * K_GAUSS / math.sqrt(2 * q**3) * days_from_tp
        y = math.cbrt(w / 2 + math.sqrt(w * w / 4 + 1))
        s = y - 1 / y  # s³ + 3s = w의 실근(tan(ν/2))
        return q * (1 + s * s)
    a = q / abs(1 - e)
    m = K_GAUSS / a**1.5 * days_from_tp
    if e < 1:
        m = math.remainder(m, 2 * math.pi)
        big_e = m if e < 0.8 else math.pi * (1 if m >= 0 else -1)
        for _ in range(60):
            big_e -= (big_e - e * math.sin(big_e) - m) / (1 - e * math.cos(big_e))
        return a * (1 - e * math.cos(big_e))
    hh = math.asinh(m / e)
    for _ in range(60):
        hh -= (e * math.sinh(hh) - hh - m) / (e * math.cosh(hh) - 1)
    return a * (e * math.cosh(hh) - 1)


def rough_mag(row: dict, now: datetime) -> float:
    """후보 고르기용 낙관적 어림 등급(지구가 가장 가까이 있다고 침)."""
    r = sun_distance_au(row["q"], row["e"], (now - row["tp"]).total_seconds() / 86400)
    delta = max(abs(r - 1.0), 0.05)
    return row["H"] + 5 * math.log10(delta) + 2.5 * row["G"] * math.log10(max(r, 0.01))


def pick_candidates(rows: list[dict], now: datetime, n: int = CANDIDATES) -> list[dict]:
    """조각(이름에 '-')은 빼고, 이름이 같은 것은 하나만, 어림 등급이 밝은 n개."""
    seen, out = set(), []
    for row in sorted(rows, key=lambda r: rough_mag(r, now)):
        hid = row["horizons"]
        if "-" in hid or hid in seen:
            continue
        seen.add(hid)
        out.append(row)
        if len(out) == n:
            break
    return out


def horizons_url(hid: str, now: datetime) -> str:
    t0, t1 = now - BEFORE, now + AFTER
    fmt = "%Y-%m-%d %H:%M"
    q = {"format": "json", "COMMAND": f"'DES={hid};CAP;NOFRAG'", "EPHEM_TYPE": "OBSERVER", "CENTER": "'500@399'",
         "START_TIME": f"'{t0:{fmt}}'", "STOP_TIME": f"'{t1:{fmt}}'", "STEP_SIZE": f"'{STEP_H}h'",
         "QUANTITIES": "'1,9,19,20'", "ANG_FORMAT": "DEG", "CSV_FORMAT": "YES", "OBJ_DATA": "NO", "MAKE_EPHEM": "YES"}
    return HORIZONS_URL + "?" + urllib.parse.urlencode(q)


def parse_horizons(raw: bytes) -> list[dict]:
    """Horizons JSON 응답 → [{t, ra, dec, mag, r, delta}]. 표가 없거나 등급이 없으면 BadData."""
    try:
        text = json.loads(raw)["result"]
    except (UnicodeDecodeError, ValueError, KeyError, TypeError):
        raise BadData("Horizons JSON이 아님") from None
    if not isinstance(text, str) or "$$SOE" not in text or "$$EOE" not in text:
        raise BadData("표가 없음(이름을 못 찾았거나 여러 개)")
    body = text.split("$$SOE", 1)[1].split("$$EOE", 1)[0]
    out = []
    for line in body.strip().splitlines():
        c = [x.strip() for x in line.split(",")]
        if len(c) < 9:
            raise BadData(f"열이 모자람: {line!r}")
        try:
            t = datetime.strptime(c[0], "%Y-%b-%d %H:%M").replace(tzinfo=UTC)
        except ValueError:
            raise BadData(f"시각 형식이 아님: {c[0]!r}") from None
        ra, dec, mag, r, delta = (_num(c[3]), _num(c[4]), _num(c[5]), _num(c[7]), _num(c[9]) if len(c) > 9 else None)
        if None in (ra, dec, mag, r, delta) or not (0 <= ra < 360 and -90 <= dec <= 90 and r > 0 and delta > 0):
            raise BadData(f"숫자가 이상함: {line!r}")
        out.append({"t": iso_z(t), "ra": round(ra, 5), "dec": round(dec, 5), "mag": round(mag, 2),
                    "r": round(r, 6), "delta": round(delta, 6)})
    if len(out) < 2:
        raise BadData("표가 너무 짧음")
    return out


def mag_now(ephem: list[dict], now: datetime) -> float:
    """지금에 가장 가까운 행의 등급."""
    return min(ephem, key=lambda e: abs(datetime.fromisoformat(e["t"].replace("Z", "+00:00")) - now))["mag"]


def _fresh(path: Path, now: datetime) -> bool:
    try:
        t = datetime.fromisoformat(json.loads(path.read_text(encoding="utf-8"))["fetched_at"].replace("Z", "+00:00"))
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return False
    return now - t < EVERY - SLACK


def run_once(fetch: Fetch, sky_dir: Path, now: datetime, *, budget_s: float = 60.0, pause_s: float = 1.0,
             clock: Callable[[], float] = time.monotonic, sleep: Callable[[float], None] = time.sleep) -> str:
    """하루 한 번 받기. 결과: updated / wait(파일이 아직 하루가 안 됨 — 수집기를 다시 띄워도 다시 묻지 않음)
    / bad(목록이 이상하거나 Horizons가 하나도 안 됨 — 기존 파일 그대로)."""
    path = Path(sky_dir) / FILE
    if _fresh(path, now):
        return "wait"
    start = clock()  # 예산은 MPC 목록 받기부터 — 요청 도중 경과까지 넣어 전체가 budget_s를 넘지 않게(PR #255 검토)

    def left() -> float:
        return budget_s - (clock() - start)

    try:
        rows = parse_mpc(fetch(MPC_URL, min(REQUEST_S, left())).decode("utf-8", errors="replace"))
    except OSError as e:
        log.warning("MPC 목록 받기 실패: %s", e)
        return "bad"
    if len(rows) < MIN_ROWS:
        log.warning("MPC 목록이 너무 짧음(%d줄) — 기존 파일 유지", len(rows))
        return "bad"
    comets = []
    for i, row in enumerate(pick_candidates(rows, now)):
        if i:
            sleep(max(0.0, min(pause_s, left())))  # Horizons를 천천히(호출 제한 문서 없음, 조사 문서 3절)
        remaining = left()
        if remaining <= 0:
            log.warning("혜성 예산 시간 끝 — %d개까지만 물음", i)
            break
        try:
            ephem = parse_horizons(fetch(horizons_url(row["horizons"], now), min(REQUEST_S, remaining)))
        except (BadData, OSError) as e:
            log.info("Horizons %s 건너뜀: %s", row["horizons"], e)
            continue
        comets.append({"name": row["name"], "id": row["horizons"], "mag": mag_now(ephem, now), "ephem": ephem})
    if not comets:
        return "bad"
    comets.sort(key=lambda c: c["mag"])
    body = {"fetched_at": iso_z(now), "observer": "geocenter", "step_h": STEP_H, "comets": comets[:KEEP], **CREDIT}
    path.parent.mkdir(parents=True, exist_ok=True)
    write_atomic(path, json.dumps(body, ensure_ascii=False).encode("utf-8"))
    return "updated"


def http_fetch(url: str, timeout: float = REQUEST_S) -> bytes:
    """이 요청 **전체**를 timeout 초 안에 받거나 TimeoutError. 실제 받기를 마감에서 끊는다(earth_global.http_fetch —
    한 번씩만 받고 받기마다 남은 시간으로 제한) → 조금씩 계속 응답하는 원천도 일하는 스레드를 붙잡지 못한다(PR #255 검토 ①).
    예전에는 별도 스레드 결과만 timeout까지 기다려, 끊기지 않은 받기가 스레드 두 개를 다 막으면 뒤 요청도 실패했다."""
    if timeout <= 0:
        raise TimeoutError("예산 시간 없음")
    return earth_global.http_fetch(url, timeout)
