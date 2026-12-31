"""ISS 궤도 요소 캐시 (#207, 계약 `docs/contracts-1A.md` 23절). 수집기 사진 바퀴가 2시간마다 부른다.

CelesTrak GP(OMM JSON) 한 건을 받아 `/images/sky/iss.json`으로 둔다 → 화면이 satellite.js로 화면 시각의 위치를 계산한다.
브라우저가 CelesTrak을 직접 부르지 않게(사용자 수만큼 요청 → 차단 위험, docs/research/dalmeong_observables.md 1절).

CelesTrak 받는 규칙(조사 문서): 2시간마다 갱신 확인·갱신당 한 번만, 오류가 쌓이면 IP 차단, `.org`만.
→ 2시간에 한 번만 요청하고(loop.IMAGE_EVERY), 실패해도 다음 주기까지 다시 부르지 않는다(loop.images_tick).
받은 것이 이상하면(모양·숫자·위성 번호) 기존 파일을 그대로 둔다. 에포크가 같으면 파일을 다시 쓰지 않는다.
"""

from __future__ import annotations

import json
import logging
import math
import re
import urllib.request
from collections.abc import Callable
from datetime import UTC, datetime, timedelta
from pathlib import Path

from collector.earth_image import iso_z, write_atomic

log = logging.getLogger(__name__)

URL = "https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=json"
NORAD_ID = 25544
FILE = "iss.json"
CREDIT = {"source": "CelesTrak GP (OMM)", "link": "https://celestrak.org/NORAD/elements/", "calc": "satellite.js SGP4 (MIT)"}
# satellite.js json2satrec가 읽는 필드(OMM). 숫자 범위는 지구 저궤도 ISS로 충분히 넓게
NUMBERS = {"MEAN_MOTION": (14.0, 17.0), "ECCENTRICITY": (0.0, 0.1), "INCLINATION": (0.0, 180.0),
           "RA_OF_ASC_NODE": (0.0, 360.0), "ARG_OF_PERICENTER": (0.0, 360.0), "MEAN_ANOMALY": (0.0, 360.0),
           "BSTAR": (-1.0, 1.0), "MEAN_MOTION_DOT": (-1.0, 1.0), "MEAN_MOTION_DDOT": (-1.0, 1.0)}
TEXTS = ("OBJECT_NAME", "OBJECT_ID", "EPOCH")
INTS = ("NORAD_CAT_ID", "ELEMENT_SET_NO", "REV_AT_EPOCH", "EPHEMERIS_TYPE")

Fetch = Callable[[str], bytes]


class BadOmm(ValueError):
    """받은 궤도 요소가 기대한 모양이 아님."""


# OMM EPOCH: 날짜와 시각을 모두 적은 꼴만(CelesTrak 예: 2026-11-22T05:40:03.767808). 날짜만·주차 날짜(2026-W47-7)는
# fromisoformat이 받아 주지만 궤도 요소 시각으로는 이상한 값 → 거부(Codex 검토 734c7b8 ②)
EPOCH_RE = re.compile(r"\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z?")


def parse_epoch(text: str) -> datetime:
    if not isinstance(text, str) or not EPOCH_RE.fullmatch(text):
        raise BadOmm(f"EPOCH 형식이 아님: {text!r}")
    try:
        t = datetime.fromisoformat(text)
    except (TypeError, ValueError):
        raise BadOmm(f"EPOCH 형식이 아님: {text!r}") from None
    return t.replace(tzinfo=UTC) if t.tzinfo is None else t.astimezone(UTC)


def parse_omm(raw: bytes) -> dict:
    """CelesTrak 응답(OMM JSON 배열) → ISS 한 건(필요한 필드만). 이상하면 BadOmm."""
    try:
        data = json.loads(raw)
    except (UnicodeDecodeError, ValueError):
        raise BadOmm("JSON이 아님(받는 횟수 제한 안내 글일 수 있음)") from None
    if not isinstance(data, list) or len(data) != 1 or not isinstance(data[0], dict):
        raise BadOmm("OMM 한 건짜리 배열이 아님")
    row = data[0]
    out: dict = {}
    for k in TEXTS:
        if not isinstance(row.get(k), str) or not row[k]:
            raise BadOmm(f"{k} 없음")
        out[k] = row[k]
    for k in INTS:
        v = row.get(k, 0)
        if isinstance(v, bool) or not isinstance(v, int):
            raise BadOmm(f"{k}가 정수가 아님: {v!r}")
        out[k] = v
    for k, (lo, hi) in NUMBERS.items():
        v = row.get(k)
        if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not lo <= v <= hi:
            raise BadOmm(f"{k}가 범위({lo}~{hi}) 밖이거나 숫자가 아님: {v!r}")
        out[k] = float(v)
    if out["NORAD_CAT_ID"] != NORAD_ID:
        raise BadOmm(f"ISS(25544)가 아님: {out['NORAD_CAT_ID']}")
    parse_epoch(out["EPOCH"])
    return out


EVERY = timedelta(hours=2)  # 마지막 요청에서 정확히 2시간(여유 없음, Codex 검토 734c7b8 ①). 수집기는 5분마다 확인(loop.IMAGE_EVERY)
STATE_FILE = "sky_iss_last_request.txt"


def _last_request(state_dir: Path | None) -> datetime | None:
    if state_dir is None:
        return None
    try:
        return datetime.fromisoformat((Path(state_dir) / STATE_FILE).read_text(encoding="ascii").strip())
    except (OSError, ValueError):
        return None


Clock = Callable[[], datetime]


def utc_now() -> datetime:
    return datetime.now(UTC)


def run_once(fetch: Fetch, sky_dir: Path, now: datetime, state_dir: Path | None = None,
             clock: Clock | None = None) -> str:
    """한 번 받기. 결과: updated(새 에포크) / same(에포크 같음, 파일 그대로) / bad(이상한 응답, 기존 파일 그대로)
    / wait(마지막 요청에서 2시간이 안 됨 — 요청하지 않음).

    state_dir: 마지막 요청 시각을 남길 곳(컨테이너 밖 볼륨, Codex 검토 2a0d975 ③). 요청하기 **전에** 적으므로 실패한 요청도
    세고, 컨테이너를 다시 띄워도 2시간 안에는 다시 부르지 않는다. None이면 메모리 일정(loop)만.

    clock: 요청 직전의 실제 시각(Codex 검토 1a6919e). now는 사진 바퀴의 시작 시각이라 앞선 사진 받기가 걸린 시간만큼
    실제 요청보다 이르다 → 간격 검사·상태 저장은 clock()으로 한다(앞 작업 시간이 바퀴마다 달라도 실제 요청 간격 2시간 이상).
    None이면 now를 그대로(시험·한 번 실행)."""
    asked = clock() if clock is not None else now
    last = _last_request(state_dir)
    if last is not None and asked - last < EVERY:
        return "wait"
    if state_dir is not None:
        Path(state_dir).mkdir(parents=True, exist_ok=True)
        write_atomic(Path(state_dir) / STATE_FILE, asked.isoformat().encode("ascii"))
    try:
        omm = parse_omm(fetch(URL))
    except BadOmm as e:
        log.warning("ISS 궤도 요소가 이상해 기존 파일 유지: %s", e)
        return "bad"
    path = Path(sky_dir) / FILE
    try:
        old = json.loads(path.read_text(encoding="utf-8"))
        if old.get("omm", {}).get("EPOCH") == omm["EPOCH"]:
            return "same"
    except (OSError, ValueError, AttributeError):
        pass
    body = {"fetched_at": iso_z(asked), "epoch": iso_z(parse_epoch(omm["EPOCH"])), "omm": omm, **CREDIT}
    path.parent.mkdir(parents=True, exist_ok=True)
    write_atomic(path, json.dumps(body, ensure_ascii=False).encode("utf-8"))
    return "updated"


def http_fetch(url: str) -> bytes:  # pragma: no cover — 실제 네트워크
    req = urllib.request.Request(url, headers={"User-Agent": "dalmeong-collector"})
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read()
