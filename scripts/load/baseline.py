"""동시 사용자별 병목 측정 (#332, direction W1): 가짜 사용자 N명(10·30·100…)이 입장(화면 파일·자료·사진·API)하고 머물며
(room 움직임·API 주기 읽기) 정원 밖 사람은 거절을 다시 두드린다. 서비스별 CPU·메모리, HTTP 지연·전송량, room 전달 지연, DB 시간을 잰다.

검사 러너에서 띄운 측정 스택(deploy/load_stack.sh)에만 쓴다 — 운영 서버에 부하를 주지 않는다(direction 6절).
    uv run python -m scripts.load.baseline --url http://127.0.0.1 --steps 10,30,100 --hold 120 --out baseline.json
    --project dalmeong-load : docker stats로 볼 compose 묶음 이름(컨테이너 이름 앞부분)
    PSQL 환경 변수          : DB 시간용 psql 명령 앞부분(예: "docker compose -p dalmeong-load exec -T postgres psql -U dalmeong -d dalmeong").
                              비어 있으면 DB 시간은 재지 않음

단계마다 세 구간:
- 입장(arrive): N명이 --arrive초 안에 몰려 들어와 **지정한 파일 전체**를 받는다(사용자마다 지속 연결 최대 6개를 다시 씀, 브라우저와 같게 —
  #343까지는 요청마다 새 연결이라 연결 비용이 섞였음, #350).
  재는 것은 "지정한 파일 전체 받기 완료 시간"이다. 실제 첫 화면(첫 그림이 뜨는 때)은 이보다 앞서므로 브라우저로 재야 확정된다.
  지정한 파일 = 기본 화면이 클릭 없이 받는 것(화면 코드 기준, 첫 화면 뒤에 이어 받는 큰 은하수 등 포함):
  index.html이 부르는 js·css + 번들에 이름이 적힌 정적 파일(주소 옵션·클릭·샘플 대신일 때만 받는 것은 뺌, NOT_ON_SCREEN)
  + 지구 바탕(이번 달 낮 지도·밤 불빛) + 사진 목록 json + 목록에서 화면이 지금 시각에 고르는 사진(photo_picks) + API 4개.
  곡은 라디오를 켜야 받으므로(radio.js preload none) 넣지 않는다.
  측정 스택에는 수집기 사진이 없으므로 load_stack.sh가 fake_photos.py로 계약 모양 목록 + 저장소 실제 사진 복사본을 넣는다.
- 머무름(hold): room 정원(계약 30명)까지는 room_load.FakeVisitor(move 10Hz·face·ping), 정원 밖은 15초마다 다시 접속해 'room full'
  거절을 받음(화면 FULL_RETRY_MS와 같음). 모두 화면과 같은 간격으로 API를 읽음(forecast 60초, solar-wind·observatory 5분, 연결 하나 재사용).
- 라디오(radio, #350): N명 모두 --arrive초 안에 라디오를 켬(가장 나쁜 경우). 곡 안 무작위 위치부터 Range로 끝까지 받으며
  머리글·앞 64 KB(소리 시작 근사)·끝까지 시간과 받은 양을 잰다. 앞 두 구간과 떼어 #343 기준선과 비교할 수 있게 함.
  --radio-track ''이면 건너뜀.
- 다시 옴(revisit, #354): 같은 N명이 --arrive초 안에 다시 들어온다 — 첫 방문에 받은 머리글로 브라우저 캐시를 흉내 냄.
  Cache-Control max-age가 0보다 크면 요청하지 않고(캐시에서), 아니면 ETag·Last-Modified로 조건부 요청(304면 본문 없음),
  둘 다 없으면 다시 받음. 머리글이 없는 파일에 브라우저가 스스로 잡는 짧은 캐시(heuristic)는 넣지 않음 — 서버에 나쁘게 잡은 값 [추론].
  --no-revisit이면 건너뜀. 앞 세 구간 뒤에 두어 #350 기준선과 순서·숫자를 그대로 비교할 수 있게 함.
"""
from __future__ import annotations

import argparse
import calendar
import http.client
import json
import os
import random
import re
import shlex
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import deque
from concurrent.futures import ThreadPoolExecutor

import socketio

from scripts.load import stats
from scripts.load.room_load import FakeVisitor

ROOM_MAX = 30  # 계약(ARCHITECTURE 10절·room MAX_CLIENTS). 측정은 바꾸지 않는다
FULL_RETRY_S = 15.0  # web/src/room-client.js FULL_RETRY_MS
POLL_S = {"/api/forecast": 60.0, "/api/solar-wind": 300.0, "/api/observatory": 300.0}  # web/src/main.js 간격
MY_STAR_KEY = "hip:32349"  # 계약 28절 예(시리우스). 내 별을 고른 적 있는 사람이 들어올 때 읽는 수
API_ON_ENTER = ["/api/forecast", "/api/solar-wind", "/api/observatory", f"/api/my-star?key={MY_STAR_KEY}"]
# 사진 목록 → (화면이 고르는 법, 사진 주소 앞부분). 화면 시각 = 지금일 때 [추론: 화면 코드 읽기]
PHOTO_LISTS = {
    "/images/earth/recent.json": ("himawari", "/images/earth/"),  # main.js 한낮 1장 + earth-globe.js 지금 1장(trackAt)
    "/images/earth/global/recent.json": ("latest1", "/images/earth/global/"),  # earth-globe.js 구름 지금 1장
    "/images/sun/recent.json": ("latest4", "/images/sun/"),  # sun.js 지금 1장 + 미리 받기 LOOKAHEAD 3장
}
DATA_ON_ENTER = list(PHOTO_LISTS) + ["/images/sky/comets.json"]  # latest.json은 화면이 읽지 않음(earth-latest.js 비교용)
HIMAWARI_LON = 140.7  # 히마와리 9 위치(동경). 한낮 = 위성 아래 지방시 12시
BASE_JSON = "/earth/base/base.json"  # 계약 20-3: 화면은 이번 달 낮 지도 + 밤 불빛을 받음(earth-globe.js)
# 번들에 이름은 있지만 기본 화면이 클릭 없이 받지 않는 것 [추론: 화면 코드 읽기]:
# ?sky=eso일 때만(옛 은하수·6.5등급 별), 시연 묶음 A일 때만(은하수 2048), 망원·확대로 처음 당길 때만(은하수 8192, #356 milkyway.js zoom),
# 우주 날씨 소리를 누를 때만(space-weather-sound.js), 사진 목록이 없을 때만 쓰는 샘플(히마와리 2d·4d, 태양 frames.json)
NOT_ON_SCREEN = re.compile(r"^/sky/eso0932a_|^/stars/hip_v65\.json$|^/sky/milkyway_2020_gal_(?:2048|8192)\.jpg$"
                           r"|^/space/vap_[a-z]+\.mp3$|^/samples/himawari9_|^/sun/frames\.json$")
CONNS_PER_USER = 6  # 브라우저가 한 사이트에 여는 HTTP/1.1 지속 연결 수(최대). 사용자마다 이 연결들을 다시 씀(#350)
HEADERS = {"Accept-Encoding": "gzip", "User-Agent": "dalmeong-load/350"}
# 라디오(#350): 화면은 켤 때 audio.src = 곡 주소, 공용 채널의 지금 위치로 옮겨(currentTime) 받는다(radio.js begin·seekPublic).
# 측정 스택에는 저장소에 있는 실제 곡 하나(web/public/music, catalog.json의 곡)를 load_stack.sh가 넣는다.
RADIO_TRACK = "/music/borodin_notturno_musopen.ogg"
RADIO_START_BYTES = 64 * 1024  # 소리가 나기 시작하는 때의 근사: 앞 64 KB(약 78 kbps면 6~7초 분량)를 받은 때 [추론]

BUNDLE_RE = re.compile(r"""(?:src|href)=["'](/[^"'?#]+\.(?:js|css))["']""")
CHUNK_RE = re.compile(r"""["'`(/.]*(assets/[A-Za-z0-9_.-]+\.(?:js|css))["'`)]""")
STATIC_RE = re.compile(r"""["'`](/(?:sky|earth|sun|space|stars|planets|landmarks|terrain|samples|icons)/[A-Za-z0-9_./-]+"""
                       r"""\.(?:jpe?g|png|webp|json|bin|glb|ktx2|ogg|mp3))["'`]""")


def group_of(path: str) -> str:
    """경로 → 표의 묶음 이름"""
    if path == "/":
        return "html"
    if path.startswith("/api/"):
        return "api"
    if path.startswith("/images/"):
        return "사진 목록" if path.endswith(".json") else "사진"
    if path.endswith((".js", ".css")):
        return "js·css"
    return "정적 파일"


def discover(html: str, bundles: dict[str, str]) -> tuple[list[str], list[str]]:
    """index.html과 js·css 본문 → (js·css 경로, 정적 파일 경로). 번들 안의 다른 조각(assets/x.js)도 따라간다."""
    code = [p for p in BUNDLE_RE.findall(html)]
    for text in bundles.values():
        code += ["/" + c for c in CHUNK_RE.findall(text)]
    statics = set(STATIC_RE.findall(html))
    for text in bundles.values():
        statics |= set(STATIC_RE.findall(text))
    return sorted(set(code)), sorted(statics)


def valid(path: str, status: int, body: bytes, conditional: bool = False) -> bool:
    """정상 응답인가: 200이고, /api/my-star는 계약 28절 모양 {"key": 보낸 열쇠, "count": 0 이상 정수}.
    조건부 요청(다시 옴, #354)이면 304(바뀌지 않음, 본문 없음)도 정상"""
    if conditional and status == 304:
        return True
    if status != 200:
        return False
    if path.startswith("/api/my-star"):
        try:
            j = json.loads(body)
        except ValueError:
            return False
        if not isinstance(j, dict):
            return False
        c = j.get("count")
        return j.get("key") == MY_STAR_KEY and isinstance(c, int) and not isinstance(c, bool) and c >= 0
    return True


def fetch(base: str, path: str, timeout: float = 60.0) -> dict:
    """한 번 받기 → {g, path, status, ok, ms, bytes}. bytes는 줄 위로 오간 크기(gzip 그대로, 풀지 않음). 연결 실패는 status 0"""
    req = urllib.request.Request(base + path, headers=HEADERS)
    t0 = time.perf_counter()
    status, body = 0, b""
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            status, body = r.status, r.read()
    except urllib.error.HTTPError as e:
        status, body = e.code, e.read() or b""
    except Exception:  # noqa: BLE001 — 끊김·시간 초과는 status 0으로 센다
        pass
    ms = (time.perf_counter() - t0) * 1000
    return {"g": group_of(path), "path": path, "status": status, "ok": valid(path, status, body), "ms": ms, "bytes": len(body)}


def range_problem(status: int, content_range: str, start: int, got: int) -> str:
    """'start부터 끝까지' Range 응답이 온전한가 → 문제 까닭(온전하면 빈 글자).
    206 + 'bytes start-last/전체'(last = 전체-1) + 받은 바이트 = last-start+1"""
    if status != 206:
        return f"상태 {status}"
    m = re.fullmatch(r"bytes (\d+)-(\d+)/(\d+)", content_range.strip())
    if not m:
        return f"Content-Range 틀림 '{content_range}'"
    a, z, total = map(int, m.groups())
    if a != start or z != total - 1 or z < a:
        return f"범위 다름 {a}-{z}/{total} (요청 {start}-)"
    if got != z - a + 1:
        return f"받은 양 {got} ≠ {z - a + 1}"
    return ""


class _CountedConn(http.client.HTTPConnection):
    """연결을 새로 맺을 때마다 센다(재사용이 되는지 보려고)"""

    def __init__(self, *a, counter: list[int], **kw):
        super().__init__(*a, **kw)
        self._counter = counter

    def connect(self):
        super().connect()
        self._counter[0] += 1


class Conn:
    """브라우저처럼 지속 연결 하나(HTTP/1.1 keep-alive)를 다시 쓰며 받는다(#350, 검토 #343: 요청마다 새 연결은 부하를 부풀림).
    서버가 쉬는 연결을 닫았으면(재사용한 연결에서 끊김) 브라우저처럼 새 연결로 한 번만 다시 보낸다."""

    def __init__(self, base: str, timeout: float = 60.0):
        u = urllib.parse.urlsplit(base)
        self.opened = [0]
        self._c = _CountedConn(u.hostname, u.port or 80, timeout=timeout, counter=self.opened)

    def _once(self, path: str, headers: dict) -> tuple[int, bytes, dict]:
        self._c.request("GET", path, headers=headers)
        r = self._c.getresponse()
        body = r.read()  # 끝까지 읽어야 연결을 다시 쓸 수 있음
        return r.status, body, {k.lower(): v for k, v in r.getheaders()}

    def get(self, path: str, extra: dict | None = None) -> tuple[int, bytes, dict, float]:
        """→ (상태, 본문, 머리글, ms). 연결 실패는 상태 0"""
        headers = {**HEADERS, **(extra or {})}
        t0 = time.perf_counter()
        for attempt in (0, 1):
            reused = self._c.sock is not None
            try:
                st, body, hd = self._once(path, headers)
                return st, body, hd, (time.perf_counter() - t0) * 1000
            except (http.client.HTTPException, OSError):
                self._c.close()
                if not (reused and attempt == 0):
                    break
        return 0, b"", {}, (time.perf_counter() - t0) * 1000

    def fetch(self, path: str, extra: dict | None = None) -> dict:
        """fetch()와 같은 모양의 기록. bytes는 줄 위로 오간 크기(gzip 그대로). extra = 조건부 머리글(다시 옴, #354)"""
        status, body, _, ms = self.get(path, extra)
        return {"g": group_of(path), "path": path, "status": status, "ok": valid(path, status, body, bool(extra)), "ms": ms,
                "bytes": len(body)}

    def stream(self, path: str, start: int, first: int = RADIO_START_BYTES) -> dict:
        """곡 하나를 start 바이트부터 끝까지 받기(브라우저 audio가 위치를 옮겨 Range로 받는 것과 같게).
        → {status, ok, why, ttfb_ms(머리글), start_ms(first 바이트까지 = 소리 시작 근사), ms(끝까지), bytes}
        ok = 206이고 Content-Range가 'bytes start-(전체-1)/전체'이며 받은 바이트가 그 길이와 같을 때만(검토 #351: 중간에 끊긴 곡을
        성공으로 세지 않게). 아니면 why에 까닭"""
        headers = {**HEADERS, "Range": f"bytes={start}-", "Accept-Encoding": "identity"}
        t0 = time.perf_counter()
        out = {"status": 0, "ok": False, "why": "", "ttfb_ms": None, "start_ms": None, "ms": None, "bytes": 0}
        crange = ""
        for attempt in (0, 1):
            reused = self._c.sock is not None
            try:
                self._c.request("GET", path, headers=headers)
                r = self._c.getresponse()
                out["status"], out["ttfb_ms"] = r.status, (time.perf_counter() - t0) * 1000
                crange = r.getheader("Content-Range", "")
                while chunk := r.read(64 * 1024):
                    out["bytes"] += len(chunk)
                    if out["start_ms"] is None and out["bytes"] >= first:
                        out["start_ms"] = (time.perf_counter() - t0) * 1000
                break
            except (http.client.HTTPException, OSError) as e:
                self._c.close()
                if not (reused and attempt == 0 and out["bytes"] == 0):
                    out["why"] = f"끊김 {type(e).__name__}"
                    break
        out["ms"] = (time.perf_counter() - t0) * 1000
        if not out["why"]:
            out["why"] = range_problem(out["status"], crange, start, out["bytes"])
        out["ok"] = not out["why"]
        if out["start_ms"] is None and out["bytes"] and out["ok"]:
            out["start_ms"] = out["ms"]  # 남은 곡이 first보다 짧음
        return out

    def close(self):
        self._c.close()


def _frames(j, prefix: str) -> list[tuple[int, str]]:
    """사진 목록(계약 10·13·20-1 모양) → [(UTC 초, 주소)] 오래된 순, 같은 시각 한 번.
    시각이 Z로 안 끝나거나 주소가 prefix 밖인 장은 뺌(화면과 같음)"""
    out: dict[int, str] = {}
    frames = j.get("frames") if isinstance(j, dict) else None
    for f in frames if isinstance(frames, list) else []:
        t, img = (f.get("observed_at"), f.get("image")) if isinstance(f, dict) else (None, None)
        if not (isinstance(t, str) and t.endswith("Z") and isinstance(img, str) and img.startswith(prefix)):
            continue
        try:
            out.setdefault(calendar.timegm(time.strptime(t, "%Y-%m-%dT%H:%M:%SZ")), img)
        except ValueError:
            continue
    return sorted(out.items())


def photo_picks(kind: str, j, prefix: str) -> list[str]:
    """목록에서 화면이 지금 시각에 받는 사진 주소.
    latest1 = 가장 최근 1장, latest4 = 가장 최근 4장, himawari = 한낮(위성 아래 지방시 12시에 가장 가까운 장, 같으면 새것) + 가장 최근.
    한낮은 균시차(±16분)를 빼고 근사 — 화면(earth-latest.js 해 방향 계산)과 한두 칸 다를 수 있으나 사진 크기는 같다."""
    fr = _frames(j, prefix)
    if not fr:
        return []
    if kind == "latest1":
        return [fr[-1][1]]
    if kind == "latest4":
        return [img for _, img in fr[-4:]]
    if kind != "himawari":
        raise ValueError(kind)
    noon_s = (12 - HIMAWARI_LON / 15) % 24 * 3600

    def off(t: int) -> float:
        d = abs(t % 86400 - noon_s)
        return min(d, 86400 - d)

    midday = min(fr, key=lambda f: (off(f[0]), -f[0]))[1]
    return list(dict.fromkeys([midday, fr[-1][1]]))


def base_maps(j, month: int) -> list[str]:
    """base.json(계약 20-3) → 이번 달 낮 지도(없으면 달 없는 장, 그것도 없으면 첫 장) + 밤 불빛.
    earth-globe-data.js parseBase·dayMapFor와 같은 규칙"""
    maps = j.get("maps") if isinstance(j, dict) else None
    maps = [m for m in maps if isinstance(m, dict) and str(m.get("file", "")).startswith("/earth/base/")] if isinstance(maps, list) else []
    role = lambda m: str(m.get("role") or "").lower()  # noqa: E731
    day = [m for m in maps if "day" in role(m) and "night" not in role(m)]
    night = [m for m in maps if "night" in role(m)]
    if not day:
        return []
    pick = next((m for m in day if m.get("month") == month), None) or next((m for m in day if m.get("month") is None), day[0])
    return [pick["file"]] + ([night[0]["file"]] if night else [])


def _get_json(base: str, path: str):
    """준비용 한 번 받기(측정에 넣지 않음). 없거나 깨지면 멈춤 — 측정이 사진을 조용히 빠뜨리지 않게(검토 #343)"""
    try:
        with urllib.request.urlopen(base + path, timeout=30) as r:
            return json.loads(r.read())
    except (urllib.error.URLError, ValueError) as e:
        raise SystemExit(f"측정 준비 실패: {path} — {e}") from e


def page_list(base: str) -> list[str]:
    """입장 때 받을 경로 목록(사용자마다 같음). 한 번만 계산 — 이 요청은 측정에 넣지 않는다."""
    with urllib.request.urlopen(base + "/", timeout=30) as r:
        html = r.read().decode("utf-8", "replace")
    bundles: dict[str, str] = {}
    todo = BUNDLE_RE.findall(html)
    while todo:
        p = todo.pop()
        if p in bundles:
            continue
        with urllib.request.urlopen(base + p, timeout=30) as r:
            bundles[p] = r.read().decode("utf-8", "replace")
        todo += ["/" + c for c in CHUNK_RE.findall(bundles[p]) if "/" + c not in bundles]
    code, statics = discover(html, bundles)
    statics = [s for s in statics if not NOT_ON_SCREEN.search(s)]
    maps = base_maps(_get_json(base, BASE_JSON), time.gmtime().tm_mon)
    if not maps:
        raise SystemExit(f"측정 준비 실패: {BASE_JSON}에 낮 지도가 없음")
    for p in API_ON_ENTER:  # 정상 응답이 아닌 API로 재면 DB 비용이 빠진다(검토 #343) — 시작 전에 멈춤
        h = fetch(base, p)
        if not h["ok"]:
            raise SystemExit(f"측정 준비 실패: {p} 정상 응답 아님 (상태 {h['status']})")
    photos: list[str] = []
    for lst, (kind, prefix) in PHOTO_LISTS.items():
        got = photo_picks(kind, _get_json(base, lst), prefix)
        if not got:
            raise SystemExit(f"측정 준비 실패: {lst}에 사진이 없음 (deploy/load_stack.sh가 scripts/load/fake_photos.py로 넣음)")
        photos += got
    return ["/"] + code + statics + maps + DATA_ON_ENTER + photos + API_ON_ENTER


def ms_stats(values: list[float]) -> dict:
    r = lambda v: None if v is None else round(v, 1)  # noqa: E731
    return {"n": len(values), "p50": r(stats.percentile(values, 50)), "p95": r(stats.percentile(values, 95)),
            "max": r(max(values) if values else None)}


def http_summary(hits: list[dict]) -> dict:
    """묶음별 {요청 수, 오류(연결 실패·5xx), 4xx, 비정상(200 아님·모양 틀림), 지연 p50·p95·최대, 받은 바이트}"""
    out: dict[str, dict] = {}
    for g in sorted({h["g"] for h in hits}):
        hs = [h for h in hits if h["g"] == g]
        out[g] = {**ms_stats([h["ms"] for h in hs]), "errors": sum(h["status"] == 0 or h["status"] >= 500 for h in hs),
                  "4xx": sum(400 <= h["status"] < 500 for h in hs), "bad": sum(not h.get("ok", h["status"] == 200) for h in hs),
                  "bytes": sum(h["bytes"] for h in hs)}
        bad: dict[str, int] = {}
        for h in hs:
            if not h.get("ok", h["status"] == 200):
                k = f'{h.get("path", "?")} {h["status"]}'
                bad[k] = bad.get(k, 0) + 1
        out[g]["bad_by"] = bad  # 비정상 응답이 어느 주소·상태였나(원자료 json에만, 표에는 수만)
    return out


def parse_docker_line(line: str, project: str) -> tuple[str, float, float] | None:
    """`docker stats --format '{{json .}}'` 한 줄 → (서비스, CPU %, 메모리 MiB). 이 묶음 컨테이너가 아니면 None.
    컨테이너 이름은 '<묶음>-<서비스>-<번호>'."""
    try:
        r = json.loads(line)
    except json.JSONDecodeError:
        return None
    name = r.get("Name", "")
    m = re.fullmatch(re.escape(project) + r"-(.+)-\d+", name)
    if not m:
        return None
    one = stats.docker_stats([r])[name]
    return m.group(1), one["cpu_pct"], one["mem_mib"]


def resource_summary(samples: list[tuple[str, float, float]]) -> dict:
    """[(서비스, CPU %, MiB)…] → 서비스마다 CPU 평균·최대(%, 100 = 코어 하나), 메모리 평균·최대(MiB)"""
    out = {}
    for svc in sorted({s for s, _, _ in samples}):
        cpu = [c for s, c, _ in samples if s == svc]
        mem = [m for s, _, m in samples if s == svc]
        out[svc] = {"cpu_avg": round(sum(cpu) / len(cpu), 1), "cpu_max": round(max(cpu), 1),
                    "mem_avg": round(sum(mem) / len(mem), 1), "mem_max": round(max(mem), 1), "samples": len(cpu)}
    return out


class DockerSampler:
    """배경에서 docker stats를 계속 읽어 지금 구간 이름표를 붙여 모은다(한 번 읽는 데 약 2초)."""

    def __init__(self, project: str):
        self.project = project
        self.phase: str | None = None
        self.samples: dict[str, list] = {}
        self._stop = threading.Event()
        self._t = threading.Thread(target=self._loop, daemon=True)

    def start(self):
        self._t.start()

    def _loop(self):
        while not self._stop.is_set():
            phase = self.phase
            try:
                out = subprocess.run(["docker", "stats", "--no-stream", "--format", "{{json .}}"],
                                     capture_output=True, text=True, timeout=20).stdout
            except (OSError, subprocess.TimeoutExpired):
                time.sleep(2)
                continue
            if phase is None or phase != self.phase:
                continue  # 구간이 바뀌는 사이에 걸친 값은 버림
            for line in out.splitlines():
                p = parse_docker_line(line, self.project)
                if p:
                    self.samples.setdefault(phase, []).append(p)

    def stop(self):
        self._stop.set()


def psql(sql: str) -> str | None:
    cmd = os.environ.get("PSQL", "").strip()
    if not cmd:
        return None
    r = subprocess.run(shlex.split(cmd) + ["-AtF", "|", "-c", sql], capture_output=True, text=True, timeout=30)
    return r.stdout if r.returncode == 0 else None


DB_TOP_SQL = ("SELECT calls, round(total_exec_time::numeric, 1), round(mean_exec_time::numeric, 3), "
              "left(regexp_replace(query, '\\s+', ' ', 'g'), 90) FROM pg_stat_statements "
              "WHERE dbid = (SELECT oid FROM pg_database WHERE datname = current_database()) "
              "AND query NOT ILIKE '%pg_stat_statements%' ORDER BY total_exec_time DESC")


def parse_db(text: str | None, top: int = 5) -> dict | None:
    """psql -At 출력(calls|total_ms|mean_ms|query) → 합계와 위에서 top개"""
    if text is None:
        return None
    rows = []
    for line in text.splitlines():
        parts = line.split("|", 3)
        if len(parts) == 4:
            rows.append({"calls": int(parts[0]), "total_ms": float(parts[1]), "mean_ms": float(parts[2]), "query": parts[3]})
    return {"calls": sum(r["calls"] for r in rows), "total_ms": round(sum(r["total_ms"] for r in rows), 1), "top": rows[:top]}


def refuse_once(url: str, path: str) -> dict:
    """정원이 찼을 때 한 번 두드리기 → {ms, refused, message}"""
    c = socketio.Client(reconnection=False)
    why: list[str] = []
    c.on("connect_error", lambda data=None: why.append(str(data.get("message", data) if isinstance(data, dict) else data)))
    t0 = time.perf_counter()
    try:
        c.connect(url, transports=["websocket"], socketio_path=path, wait_timeout=10)
        c.disconnect()
        return {"ms": (time.perf_counter() - t0) * 1000, "refused": False, "message": "붙어 버림"}
    except socketio.exceptions.ConnectionError as e:
        return {"ms": (time.perf_counter() - t0) * 1000, "refused": True, "message": why[0] if why else str(e)}


def load_page(base: str, paths: list[str], conns: int = CONNS_PER_USER,
              plan: dict[str, dict | None] | None = None) -> tuple[list[dict], int]:
    """한 사용자가 paths를 받는다: html을 첫 연결로 받고, 나머지를 지속 연결 conns개가 차례로 나눠 받음(첫 연결도 다시 씀).
    plan(다시 옴, #354): 경로 → None이면 캐시에서(요청 안 함), dict면 그 조건부 머리글로 요청. 없으면 모두 그냥 받음.
    → (요청 기록, 새로 맺은 연결 수)"""
    plan = plan or {}
    asks = [(p, plan.get(p) or {}) for p in paths if not (p in plan and plan[p] is None)]
    pool = [Conn(base) for _ in range(conns)]
    mine = [pool[0].fetch(p, h) for p, h in asks[:1]]
    todo = deque(asks[1:])
    lock = threading.Lock()

    def worker(c: Conn):
        got = []
        while True:
            with lock:
                if not todo:
                    break
                p, h = todo.popleft()
            got.append(c.fetch(p, h))
        return got

    with ThreadPoolExecutor(conns) as ex:
        for got in ex.map(worker, pool):
            mine += got
    for c in pool:
        c.close()
    return mine, sum(c.opened[0] for c in pool)


def arrive(base: str, paths: list[str], n: int, spread: float,
           plan: dict[str, dict | None] | None = None) -> tuple[list[dict], list[float], list[int]]:
    """N명이 spread초 안에 무작위로 들어와 paths를 받는다(plan은 load_page와 같음 — 다시 옴)
    → (요청 기록, 사용자마다 지정 파일 전체를 받기까지 걸린 ms, 사용자마다 맺은 연결 수)"""
    hits: list[dict] = []
    took: list[float] = []
    opened: list[int] = []
    lock = threading.Lock()

    def user():
        time.sleep(random.uniform(0, spread))
        t0 = time.perf_counter()
        mine, k = load_page(base, paths, plan=plan)
        with lock:
            hits.extend(mine)
            took.append((time.perf_counter() - t0) * 1000)
            opened.append(k)

    ts = [threading.Thread(target=user, daemon=True) for _ in range(n)]
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    return hits, took, opened


def fresh_seconds(cache_control: str) -> int:
    """Cache-Control → 브라우저가 서버에 묻지 않고 캐시를 쓰는 초. no-store·no-cache·머리글 없음·max-age 없음 = 0"""
    cc = [d.strip().lower() for d in (cache_control or "").split(",")]
    if "no-store" in cc or "no-cache" in cc:
        return 0
    for d in cc:
        k, _, v = d.partition("=")
        if k.strip() == "max-age" and v.strip().isdigit():
            return int(v.strip())
    return 0


def current_age(hd: dict, now: float) -> float:
    """캐시한 응답의 지금 나이(초) = 받을 때 Age 머리글 + 받은 뒤 지난 시간(RFC 9111 4.2.3을 줄인 것).
    ':received' = 받은 때(time.monotonic). Age가 숫자가 아니면 0으로 봄"""
    age = hd.get("age", "").strip()
    return (int(age) if age.isdigit() else 0) + max(0.0, now - hd.get(":received", now))


def revisit_plan(first: dict[str, dict], now: float | None = None) -> dict[str, dict | None]:
    """첫 방문에 받은 머리글(경로 → 소문자 머리글, ':status' = 상태, ':received' = 받은 때) → now(time.monotonic,
    기본 지금)에 다시 올 때 할 일(#354, 브라우저 캐시 흉내).
    None = 캐시에서(아직 신선함: max-age > 지금 나이, 요청 안 함) / {If-None-Match·If-Modified-Since} = 조건부 요청(만료됨)
    / {} = 그냥 다시 받음. 첫 방문이 200이 아니었던 경로, no-store(브라우저가 저장하지 않음 — ETag가 있어도 물을 것이 없음)는 그냥 다시 받음."""
    now = time.monotonic() if now is None else now
    out: dict[str, dict | None] = {}
    for p, hd in first.items():
        no_store = "no-store" in [d.strip().lower() for d in hd.get("cache-control", "").split(",")]
        if hd.get(":status") != 200 or no_store:
            out[p] = {}
        elif fresh_seconds(hd.get("cache-control", "")) > current_age(hd, now):
            out[p] = None
        else:
            cond = {}
            if hd.get("etag"):
                cond["If-None-Match"] = hd["etag"]
            if hd.get("last-modified"):
                cond["If-Modified-Since"] = hd["last-modified"]
            out[p] = cond
    return out


def first_headers(base: str, paths: list[str]) -> dict[str, dict]:
    """경로마다 한 번 받아 머리글을 모음(다시 옴 준비, 측정에 넣지 않음). ':status'에 상태 코드, ':received'에 받은 때"""
    c = Conn(base, timeout=30)
    out = {}
    for p in paths:
        st, _, hd, _ = c.get(p)
        out[p] = {**hd, ":status": st, ":received": time.monotonic()}
    c.close()
    return out


def revisit_summary(hits: list[dict], took: list[float], n: int, plan: dict[str, dict | None], paths: list[str]) -> dict:
    """다시 옴 기록 → 완료 시간, 1명 요청 수·받은 양, 캐시에서 쓴 수(요청 안 함)·304 수, 비정상 수"""
    return {"page_ms": ms_stats(took), "http": http_summary(hits),
            "requests_per_user": round(len(hits) / n, 1), "bytes_per_user": round(sum(h["bytes"] for h in hits) / n),
            "cached_per_user": sum(1 for p in paths if p in plan and plan[p] is None),
            "not_modified_per_user": round(sum(h["status"] == 304 for h in hits) / n, 1),
            "bad": sum(not h["ok"] for h in hits)}


def track_size(base: str, path: str) -> int:
    """곡 크기(바이트)와 Range 지원 확인(측정 준비, 측정에 넣지 않음). 없거나 Range를 안 받으면 멈춤"""
    c = Conn(base, timeout=30)
    st, _, hd, _ = c.get(path, {"Range": "bytes=0-0", "Accept-Encoding": "identity"})
    c.close()
    m = re.fullmatch(r"bytes 0-0/(\d+)", hd.get("content-range", ""))
    if st != 206 or not m:
        raise SystemExit(f"측정 준비 실패: {path} 곡을 Range로 받지 못함 (상태 {st}) — load_stack.sh가 곡을 넣었나")
    return int(m.group(1))


def radio(base: str, path: str, size: int, n: int, spread: float) -> list[dict]:
    """N명이 spread초 안에 라디오를 켠다(가장 나쁜 경우: 모두 켬). 사람마다 공용 채널의 지금 위치(곡 안 무작위)부터
    끝까지 받는다. 브라우저는 앞쪽을 받아 두면 받기를 늦추기도 하므로 '끝까지'는 받는 쪽에 나쁘게 잡은 값 [추론]"""
    out: list[dict] = []
    lock = threading.Lock()

    def listener():
        time.sleep(random.uniform(0, spread))
        c = Conn(base)
        r = c.stream(path, random.randrange(0, max(1, size * 9 // 10)))
        c.close()
        with lock:
            out.append(r)

    ts = [threading.Thread(target=listener, daemon=True) for _ in range(n)]
    for t in ts:
        t.start()
    for t in ts:
        t.join()
    return out


def radio_summary(rs: list[dict]) -> dict:
    """곡 받기 기록 → 시작 지연(머리글·앞 64 KB)·끝까지 시간 p50·p95, 1명 평균 바이트(온전한 것만),
    오류(206 아님·범위 틀림·중간 끊김 — Conn.stream의 ok)와 까닭별 수"""
    ok = [r for r in rs if r.get("ok")]
    why: dict[str, int] = {}
    for r in rs:
        if not r.get("ok"):
            why[r.get("why") or f'상태 {r["status"]}'] = why.get(r.get("why") or f'상태 {r["status"]}', 0) + 1
    return {"n": len(rs), "errors": len(rs) - len(ok), "errors_by": why,
            "ttfb_ms": ms_stats([r["ttfb_ms"] for r in ok]), "start_ms": ms_stats([r["start_ms"] for r in ok if r["start_ms"] is not None]),
            "full_ms": ms_stats([r["ms"] for r in ok]),
            "bytes_per_listener": round(sum(r["bytes"] for r in ok) / len(ok)) if ok else 0}


def hold(base: str, room_path: str, n: int, seconds: float) -> dict:
    """정원까지 room 접속 + 정원 밖은 거절 반복 + 모두 API 주기 읽기, seconds 동안"""
    in_room = min(n, ROOM_MAX)
    visitors = [FakeVisitor(k, base, room_path, 2.0) for k in range(in_room)]
    for v in visitors:
        v.connect()
        time.sleep(0.2)
    time.sleep(1.0)
    until = time.monotonic() + seconds
    hits: list[dict] = []
    refusals: list[dict] = []
    lock = threading.Lock()

    def poller():
        nxt = {p: time.monotonic() + random.uniform(0, every) for p, every in POLL_S.items()}
        c = Conn(base)  # 사용자마다 연결 하나를 다시 씀. 쉬는 동안 서버가 닫았으면 Conn이 새로 맺음(#350)
        while time.monotonic() < until:
            for p, t in nxt.items():
                if time.monotonic() >= t:
                    h = c.fetch(p)
                    with lock:
                        hits.append(h)
                    nxt[p] = time.monotonic() + POLL_S[p]
            time.sleep(0.5)
        c.close()

    def outsider():
        time.sleep(random.uniform(0, FULL_RETRY_S))
        while time.monotonic() < until:
            r = refuse_once(base, room_path)
            with lock:
                refusals.append(r)
            time.sleep(FULL_RETRY_S)

    threads = [threading.Thread(target=v.run, args=(until,), daemon=True) for v in visitors if not v.refused]
    threads += [threading.Thread(target=poller, daemon=True) for _ in range(n)]
    threads += [threading.Thread(target=outsider, daemon=True) for _ in range(n - in_room)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    records = [v.record() for v in visitors]
    for v in visitors:
        v.close()
    msgs: dict[str, int] = {}
    for r in refusals:
        msgs[r["message"]] = msgs.get(r["message"], 0) + 1
    return {"room": stats.summarize(records), "http": http_summary(hits),
            "refusals": {**ms_stats([r["ms"] for r in refusals]), "refused": sum(r["refused"] for r in refusals),
                         "accepted": sum(not r["refused"] for r in refusals), "messages": msgs}}


def run_step(base: str, room_path: str, paths: list[str], n: int, spread: float, hold_s: float, sampler: DockerSampler,
             track: tuple[str, int] | None = None, first: dict[str, dict] | None = None) -> dict:
    """입장 → 머무름(#343 기준선과 같은 순서) → 라디오(#350, 따로 떼어 앞 두 구간 숫자를 기준선과 비교할 수 있게)
    → 다시 옴(#354, first(첫 방문 머리글)가 있을 때 — 같은 N명이 캐시를 가지고 다시 입장. 신선한지는 이 구간을 시작할 때
    다시 계산: 첫 머리글을 받은 뒤 앞 단계·머무름·라디오로 시간이 지남. 입장 퍼짐(spread초) 안의 차이는 무시)"""
    psql("SELECT pg_stat_statements_reset()")
    cpu0, wall0 = time.process_time(), time.perf_counter()
    sampler.phase = f"{n}:arrive"
    hits, took, opened = arrive(base, paths, n, spread)
    sampler.phase = f"{n}:hold"
    held = hold(base, room_path, n, hold_s)
    sampler.phase = None
    gen_cpu = (time.process_time() - cpu0) / (time.perf_counter() - wall0)
    db = parse_db(psql(DB_TOP_SQL))
    out = {
        "users": n,
        "arrive": {"http": http_summary(hits), "page_ms": ms_stats(took), "bytes_per_user": round(sum(h["bytes"] for h in hits) / n),
                   "requests_per_user": round(len(hits) / n, 1), "spread_s": spread,
                   "conns_per_user": round(sum(opened) / n, 1), "conns_max": max(opened)},
        "hold": {**held, "seconds": hold_s},
        "db": db,
        "generator_cores": round(gen_cpu, 2),
    }
    phases = ["arrive", "hold"]
    if track:
        sampler.phase = f"{n}:radio"
        out["radio"] = {**radio_summary(radio(base, track[0], track[1], n, spread)), "track": track[0], "track_bytes": track[1]}
        sampler.phase = None
        phases.append("radio")
    if first is not None:
        plan = revisit_plan(first)
        sampler.phase = f"{n}:revisit"
        r_hits, r_took, _ = arrive(base, paths, n, spread, plan)
        sampler.phase = None
        out["revisit"] = revisit_summary(r_hits, r_took, n, plan, paths)
        phases.append("revisit")
    out["resources"] = {ph: resource_summary(sampler.samples.get(f"{n}:{ph}", [])) for ph in phases}
    return out


def _cell(v, unit="") -> str:
    return "—" if v is None else f"{v:g}{unit}" if isinstance(v, (int, float)) else str(v)


def _res(r: dict | None) -> str:
    return "—" if not r else f'{r["cpu_avg"]:g}/{r["cpu_max"]:g}% · {r["mem_max"]:g}'


def render(result: dict) -> str:
    """결과 JSON → 마크다운 표(load-baseline.md에 옮기는 모양)"""
    steps = result["steps"]
    head = "| 항목 | " + " | ".join(f'{s["users"]}명' for s in steps) + " |"
    sep = "|---|" + "---|" * len(steps)
    lines = [f'측정: {result["started_utc"]} · 커밋 {result.get("commit", "?")} · 러너 코어 {result.get("cores")} · '
             f'메모리 {result.get("mem_total_mib")} MiB', "", "### 사용자 경험", head, sep]

    def row(name, f):
        lines.append(f"| {name} | " + " | ".join(_cell(f(s)) for s in steps) + " |")

    row("지정 파일 전체 받기 완료 p50 / p95 (ms)",
        lambda s: f'{_cell(s["arrive"]["page_ms"]["p50"])} / {_cell(s["arrive"]["page_ms"]["p95"])}')
    row("입장 1명이 받는 양 (MB)", lambda s: round(s["arrive"]["bytes_per_user"] / 1e6, 1))
    row("입장 요청 수 / 1명", lambda s: s["arrive"]["requests_per_user"])
    for g in ("html", "js·css", "정적 파일", "사진 목록", "사진", "api"):
        row(f"입장 {g} p50 / p95 (ms)", lambda s, g=g: (lambda h: "—" if not h else f'{_cell(h["p50"])} / {_cell(h["p95"])}'
                                                          + (f' (비정상 {h["bad"]})' if h.get("bad") else ""))(s["arrive"]["http"].get(g)))
    row("머무름 api p50 / p95 (ms)", lambda s: (lambda h: "—" if not h else f'{_cell(h["p50"])} / {_cell(h["p95"])}')(s["hold"]["http"].get("api")))
    row("room 접속 (끝날 때)", lambda s: f'{s["hold"]["room"]["connected_at_end"]}/{s["hold"]["room"]["clients"]}')
    row("room 전달 지연 p50 / p95 (ms)", lambda s: f'{_cell(s["hold"]["room"]["latency_ms"]["p50"])} / {_cell(s["hold"]["room"]["latency_ms"]["p95"])}')
    row("놓친 스냅샷 비율", lambda s: round(s["hold"]["room"]["snapshots"]["ratio"], 4))
    row("정원 밖 거절 (거절 / 붙어 버림)", lambda s: f'{s["hold"]["refusals"]["refused"]} / {s["hold"]["refusals"]["accepted"]}')
    row("거절 응답 p50 / p95 (ms)", lambda s: f'{_cell(s["hold"]["refusals"]["p50"])} / {_cell(s["hold"]["refusals"]["p95"])}')
    row("DB 호출 수 / 총 시간 (ms)", lambda s: "—" if not s["db"] else f'{s["db"]["calls"]} / {s["db"]["total_ms"]:g}')
    row("부하 만드는 쪽 CPU (코어)", lambda s: s["generator_cores"])
    if any("conns_per_user" in s["arrive"] for s in steps):
        row("입장 연결 수 / 1명 (평균 · 최대)",
            lambda s: "—" if "conns_per_user" not in s["arrive"] else f'{_cell(s["arrive"]["conns_per_user"])} · {s["arrive"]["conns_max"]}')
    radio_on = any(s.get("radio") for s in steps)
    if radio_on:
        rd = lambda s, k: (lambda r: "—" if not r else f'{_cell(r[k]["p50"])} / {_cell(r[k]["p95"])}')(s.get("radio"))  # noqa: E731
        lines += ["", "### 라디오 켬 (모두가 입장과 같은 초 안에 켬, 곡 안 무작위 위치부터 끝까지)", head, sep]
        row("곡 머리글까지 p50 / p95 (ms)", lambda s: rd(s, "ttfb_ms"))
        row("소리 시작 근사(앞 64 KB) p50 / p95 (ms)", lambda s: rd(s, "start_ms"))
        row("곡 끝까지 받기 p50 / p95 (ms)", lambda s: rd(s, "full_ms"))
        row("1명이 받는 양 (MB)", lambda s: "—" if not s.get("radio") else round(s["radio"]["bytes_per_listener"] / 1e6, 2))
        row("오류 (206 아님·범위 틀림·중간 끊김)", lambda s: "—" if not s.get("radio") else s["radio"]["errors"])
    revisit_on = any(s.get("revisit") for s in steps)
    if revisit_on:
        rv = lambda s, f: "—" if not s.get("revisit") else f(s["revisit"])  # noqa: E731
        lines += ["", "### 다시 옴 (같은 사람이 캐시를 가지고 다시 입장, 입장과 같은 초 안에)", head, sep]
        row("지정 파일 전체 받기 완료 p50 / p95 (ms)", lambda s: rv(s, lambda r: f'{_cell(r["page_ms"]["p50"])} / {_cell(r["page_ms"]["p95"])}'))
        row("요청 수 / 1명", lambda s: rv(s, lambda r: r["requests_per_user"]))
        row("캐시에서(요청 안 함) / 304 / 1명", lambda s: rv(s, lambda r: f'{r["cached_per_user"]} / {_cell(r["not_modified_per_user"])}'))
        row("1명이 받는 양 (MB)", lambda s: rv(s, lambda r: round(r["bytes_per_user"] / 1e6, 2)))
        row("비정상", lambda s: rv(s, lambda r: r["bad"]))
    idle = result.get("idle", {})
    for ph, title in (("arrive", "입장"), ("hold", "머무름"), ("radio", "라디오"), ("revisit", "다시 옴")):
        if (ph == "radio" and not radio_on) or (ph == "revisit" and not revisit_on):
            continue
        svcs = sorted({k for s in steps for k in s["resources"].get(ph, {})} | set(idle))
        lines += ["", f"### 서비스별 자원 — {title} (CPU 평균/최대 %, 100 = 코어 1개 · 메모리 최대 MiB)",
                  "| 서비스 | 0명(기준) | " + " | ".join(f'{s["users"]}명' for s in steps) + " |", "|---|---|" + "---|" * len(steps)]
        for svc in svcs:
            lines.append(f"| {svc} | {_res(idle.get(svc))} | " + " | ".join(_res(s["resources"].get(ph, {}).get(svc)) for s in steps) + " |")
    return "\n".join(lines)


def _host() -> dict:
    out = {"cores": os.cpu_count()}
    try:
        with open("/proc/meminfo", encoding="utf-8") as f:
            out["mem_total_mib"] = round(int(f.readline().split()[1]) / 1024)
    except OSError:
        out["mem_total_mib"] = None
    return out


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--url", default="http://127.0.0.1")
    ap.add_argument("--room-path", default="room/socket.io")
    ap.add_argument("--steps", default="10,30,100", help="사용자 수(쉼표)")
    ap.add_argument("--hold", type=float, default=120.0, help="머무름 초")
    ap.add_argument("--arrive", type=float, default=10.0, help="입장이 몰리는 초")
    ap.add_argument("--cool", type=float, default=10.0, help="단계 사이 쉬는 초(room 인원이 비도록)")
    ap.add_argument("--idle", type=float, default=20.0, help="시작 전 아무도 없을 때 자원을 재는 초")
    ap.add_argument("--project", default="dalmeong-load")
    ap.add_argument("--commit", default=os.environ.get("GITHUB_SHA", "")[:7] or None)
    ap.add_argument("--out", default="baseline.json")
    ap.add_argument("--radio-track", default=RADIO_TRACK, help="라디오 구간에서 받을 곡 주소. 빈 값이면 라디오 구간을 건너뜀")
    ap.add_argument("--no-revisit", action="store_true", help="다시 옴 구간(#354)을 건너뜀")
    a = ap.parse_args(argv)
    steps = [int(s) for s in a.steps.split(",") if s.strip()]
    if not steps or any(not 1 <= s <= 300 for s in steps):
        ap.error("--steps는 1~300 사이 숫자들")

    paths = page_list(a.url)
    print(f"입장 때 받는 경로 {len(paths)}개", flush=True)
    track = (a.radio_track, track_size(a.url, a.radio_track)) if a.radio_track else None
    first = None if a.no_revisit else first_headers(a.url, paths)
    plan = None if first is None else revisit_plan(first)  # 시작 때 계획(기록용). 단계마다 다시 옴 직전에 다시 계산
    if plan is not None:
        print(f"다시 올 때: 캐시에서 {sum(v is None for v in plan.values())}개 · 조건부 {sum(bool(v) for v in plan.values())}개"
              f" · 그냥 다시 {sum(v == {} for v in plan.values())}개", flush=True)
    sampler = DockerSampler(a.project)
    sampler.start()
    result = {"started_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "url": a.url, "commit": a.commit, **_host(),
              "paths": paths, "revisit_plan": plan, "steps": []}
    try:
        sampler.phase = "idle"  # 아무도 없을 때(기준선)
        time.sleep(a.idle)
        sampler.phase = None
        result["idle"] = resource_summary(sampler.samples.get("idle", []))
        for i, n in enumerate(steps):
            if i:
                time.sleep(a.cool)
            print(f"== {n}명", flush=True)
            result["steps"].append(run_step(a.url, a.room_path, paths, n, a.arrive, a.hold, sampler, track, first))
            with open(a.out, "w", encoding="utf-8") as f:  # 단계마다 저장(중간에 멈춰도 앞 단계는 남게)
                json.dump(result, f, ensure_ascii=False, indent=2)
    finally:
        sampler.stop()
    result["ended_utc"] = time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime())
    with open(a.out, "w", encoding="utf-8") as f:
        json.dump(result, f, ensure_ascii=False, indent=2)
    print(render(result))
    return 0


if __name__ == "__main__":
    sys.exit(main())
