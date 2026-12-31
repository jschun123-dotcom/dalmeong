"""망원 해 일렁임 계약 테스트 (계약 29절, #177). 기대값은 규칙에서 계산한다:
가장 새 사진 L − 1시간(포함) ~ L의 2분 칸(분 짝수, 초 00)마다 칸에서 ±60초 안의 사진 한 장, 새것부터 받음, 창 밖은 지움,
원판 지름 = 사진 너비 × 0.79가 되도록 imageScale, 목록은 매 회차(실패 포함) 폴더에 실제로 있는 사진으로."""

import io
import json
from datetime import UTC, datetime, timedelta
from urllib.parse import parse_qs, urlparse

import pytest
from PIL import Image

from collector import sun_live as s

NOW = datetime(2026, 11, 23, 14, 15, tzinfo=UTC)
LATEST = datetime(2026, 11, 23, 13, 1, 29, tzinfo=UTC)  # Helioviewer는 약 1시간 늦음(11/23 실제 응답과 같은 모양)
RSUN, SCALE = 1619.6023, 0.592518900194528  # 11/23 실제 getClosestImage 응답 값


def png(color=(200, 120, 40)) -> bytes:
    out = io.BytesIO()
    im = Image.effect_noise((s.IMAGE_PX, s.IMAGE_PX), 60).convert("RGB")  # 잡음 — JPEG가 MIN_BYTES보다 크게
    im.paste(color, (0, 0, 64, 64))
    im.save(out, "PNG")
    return out.getvalue()


PNG = png()


class FakeHv:
    """Helioviewer를 흉내: 사진이 있는 시각 목록(약 12~36초 간격)에서 가장 가까운 것. 요청을 기록한다."""

    def __init__(self, times, fail_head=False, bad_png=(), clock=None, json_s=0.0, bytes_s=0.0, slow=()):
        self.times = sorted(times)
        self.fail_head = fail_head
        self.bad_png = set(bad_png)
        self.json_calls, self.byte_calls = [], []
        self.timeouts = []  # (요청 시작 시각, 받은 남은 시간)
        self.clock = clock  # 가짜 시계 [초] — 응답에 걸리는 시간만큼 앞으로
        self.json_s, self.bytes_s, self.slow = json_s, bytes_s, set(slow)

    def _spend(self, need, timeout):
        """응답에 need초 걸림. 남은 시간(timeout)을 넘으면 timeout만큼 지나고 TimeoutError(실제 _get과 같게)"""
        if self.clock is None:
            return
        self.timeouts.append((self.clock[0], timeout))
        if need > timeout:
            self.clock[0] += timeout
            raise TimeoutError("느림")
        self.clock[0] += need

    def json(self, url, timeout):
        self.json_calls.append(url)
        self._spend(self.json_s, timeout)
        q = parse_qs(urlparse(url).query)
        assert q["sourceId"] == ["11"]
        at = datetime.strptime(q["date"][0], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC)
        if self.fail_head and at == NOW:
            raise OSError("down")
        best = min(self.times, key=lambda t: abs(t - at))
        return {"id": "1", "date": best.strftime("%Y-%m-%d %H:%M:%S"), "rsun": RSUN, "scale": SCALE}

    def bytes(self, url, timeout):
        self.byte_calls.append(url)
        q = parse_qs(urlparse(url).query)
        at = datetime.strptime(q["date"][0], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=UTC)
        self._spend(100.0 if at in self.slow else self.bytes_s, timeout)
        return b"<html>error" if at in self.bad_png else PNG


def every(start, end, step_s):
    out, t = [], start
    while t <= end:
        out.append(t)
        t += timedelta(seconds=step_s)
    return out


def test_slots_two_minutes_newest_first_within_one_hour():
    got = s.slots(LATEST)
    assert got[0] == datetime(2026, 11, 23, 13, 0, tzinfo=UTC)  # 13:01:29 → 아래 짝수 분 13:00
    assert got[-1] == datetime(2026, 11, 23, 12, 2, tzinfo=UTC)  # 12:01:29(L − 1시간) 이후 첫 짝수 분
    assert len(got) == 30 and all(b - a == -s.SLOT for a, b in zip(got, got[1:]))
    exact = datetime(2026, 11, 23, 13, 0, tzinfo=UTC)
    assert s.slots(exact)[-1] == exact - timedelta(hours=1) and len(s.slots(exact)) == 31  # 정각 L − 1시간은 포함


def test_image_scale_makes_disk_079_of_width():
    k = s.image_scale(RSUN, SCALE)
    disk_px = 2 * RSUN * SCALE / k
    assert disk_px == pytest.approx(s.DISK_FRACTION * s.IMAGE_PX)
    assert k == pytest.approx(2.3725, abs=1e-3)  # 959.6″ 반지름 → 1024 × 0.79 픽셀


def test_first_run_fills_window_newest_first(tmp_path):
    hv = FakeHv(every(LATEST - timedelta(hours=2), LATEST, 36))
    assert s.run_once(hv.json, hv.bytes, tmp_path, NOW) == "updated"
    have = sorted(s.local_frames(tmp_path))
    assert len(have) == len(s.slots(LATEST))
    for slot in s.slots(LATEST):
        assert s.covered(slot, have)
    shot_times = [parse_qs(urlparse(u).query)["date"][0] for u in hv.byte_calls]
    assert shot_times == sorted(shot_times, reverse=True)  # 새것부터
    q = parse_qs(urlparse(hv.byte_calls[0]).query)
    assert q["layers"] == ["[SDO,AIA,AIA,193,1,100]"] and q["width"] == ["1024"] and q["display"] == ["true"]
    data = (tmp_path / sorted(p.name for p in tmp_path.glob("*.jpg"))[0]).read_bytes()
    assert data[:3] == b"\xff\xd8\xff"  # JPEG로 바꿔 저장
    doc = json.loads((tmp_path / "live.json").read_text())
    assert doc["schema"] == 1 and doc["instrument"] == "SDO/AIA" and doc["wavelength_a"] == 193
    assert doc["window_minutes"] == 60 and doc["interval_minutes"] == 2 and doc["disk_fraction"] == 0.79
    obs = [f["observed_at"] for f in doc["frames"]]
    assert obs == sorted(obs) and all(f["image"].startswith("/images/sun/live/") for f in doc["frames"])
    assert "NASA/SDO" in doc["credit"]


def test_second_run_only_new_slots_and_drops_old(tmp_path):
    hv = FakeHv(every(LATEST - timedelta(hours=2), LATEST, 36))
    s.run_once(hv.json, hv.bytes, tmp_path, NOW)
    before = list(s.local_frames(tmp_path))
    hv.byte_calls.clear()
    hv.times += every(LATEST + timedelta(seconds=36), LATEST + timedelta(minutes=10), 36)  # 10분 뒤 새 사진
    new_latest = max(hv.times)
    assert s.run_once(hv.json, hv.bytes, tmp_path, NOW + timedelta(minutes=10)) == "updated"
    expect_new = [t for t in s.slots(new_latest) if not s.covered(t, before)]
    assert 4 <= len(expect_new) <= 5 and len(hv.byte_calls) == len(expect_new)  # 새 칸만(지난 칸은 다시 받지 않음)
    have = s.local_frames(tmp_path)
    assert min(have) >= new_latest - s.WINDOW - s.TOLERANCE  # 1시간 밖은 지움


def test_gap_slot_left_empty_not_invented(tmp_path):
    times = [t for t in every(LATEST - timedelta(hours=2), LATEST, 12)
             if not (datetime(2026, 11, 23, 12, 29, tzinfo=UTC) < t < datetime(2026, 11, 23, 12, 35, tzinfo=UTC))]
    hv = FakeHv(times)
    s.run_once(hv.json, hv.bytes, tmp_path, NOW)
    have = list(s.local_frames(tmp_path))
    for gap in (datetime(2026, 11, 23, 12, 30, tzinfo=UTC), datetime(2026, 11, 23, 12, 32, tzinfo=UTC),
                datetime(2026, 11, 23, 12, 34, tzinfo=UTC)):
        assert not s.covered(gap, have)  # 61초 넘게 떨어진 사진으로 채우지 않음
    assert s.covered(datetime(2026, 11, 23, 12, 36, tzinfo=UTC), have)
    assert len(hv.byte_calls) == len(have)  # 칸에서 먼 사진을 받아 놓고 정리로 지우는 헛걸음 없음


def test_bad_png_skipped_others_saved(tmp_path):
    times = every(LATEST - timedelta(hours=2), LATEST, 36)
    hv = FakeHv(times)
    first = min(times, key=lambda t: abs(t - datetime(2026, 11, 23, 13, 0, tzinfo=UTC)))
    hv.bad_png = {first}
    assert s.run_once(hv.json, hv.bytes, tmp_path, NOW) == "updated"
    assert first not in s.local_frames(tmp_path)
    assert len(s.local_frames(tmp_path)) == len(s.slots(LATEST)) - 1


def test_head_failure_keeps_photos_and_rewrites_list(tmp_path):
    hv = FakeHv(every(LATEST - timedelta(hours=2), LATEST, 36))
    s.run_once(hv.json, hv.bytes, tmp_path, NOW)
    n = len(s.local_frames(tmp_path))
    (tmp_path / "live.json").unlink()
    hv.fail_head = True
    assert s.run_once(hv.json, hv.bytes, tmp_path, NOW) == "failed"
    assert len(s.local_frames(tmp_path)) == n
    assert len(json.loads((tmp_path / "live.json").read_text())["frames"]) == n


def test_budget_partial_then_continues(tmp_path):
    hv = FakeHv(every(LATEST - timedelta(hours=2), LATEST, 36))
    ticks = iter(range(0, 10_000, 10))
    assert s.run_once(hv.json, hv.bytes, tmp_path, NOW, budget_s=55, clock=lambda: next(ticks)) == "partial"
    part = len(s.local_frames(tmp_path))
    assert 0 < part < len(s.slots(LATEST))
    assert s.run_once(hv.json, hv.bytes, tmp_path, NOW) == "updated"
    assert len(s.local_frames(tmp_path)) == len(s.slots(LATEST))


def test_other_files_untouched(tmp_path):
    (tmp_path / "notes.txt").write_text("x")
    (tmp_path / "20261123T120000Z.jpg.tmp").write_bytes(b"x")
    hv = FakeHv(every(LATEST - timedelta(hours=2), LATEST, 36))
    s.run_once(hv.json, hv.bytes, tmp_path, NOW)
    assert (tmp_path / "notes.txt").exists() and (tmp_path / "20261123T120000Z.jpg.tmp").exists()


# Codex 92468ba ①: 회차 최대 60초 — 요청·응답 읽기마다 남은 시간을 넘기고, 느린 응답 하나가 회차를 넘기지 않음
def test_each_request_gets_remaining_time_and_run_stays_in_budget(tmp_path):
    clock = [0.0]
    times = every(LATEST - timedelta(hours=2), LATEST, 36)
    slow_at = min(times, key=lambda t: abs(t - datetime(2026, 11, 23, 12, 54, tzinfo=UTC)))
    hv = FakeHv(times, clock=clock, json_s=1.0, bytes_s=4.0, slow={slow_at})
    budget = 30.0
    assert s.run_once(hv.json, hv.bytes, tmp_path, NOW, budget_s=budget, clock=lambda: clock[0]) == "partial"
    assert clock[0] <= budget + 1e-9  # 느린 사진(100초)이 있어도 회차는 예산 안에서 끝남
    for started, timeout in hv.timeouts:
        assert 0 < timeout <= budget - started + 1e-9  # 요청마다 그때 남은 시간만
    assert slow_at not in s.local_frames(tmp_path)  # 시간 초과 장은 저장 안 함
    assert len(s.local_frames(tmp_path)) >= 3


def test_http_get_gives_up_within_total_time():
    """실제 _get: 조금씩 늦게 보내는 서버는 남은 시간 안에서 끊음(읽기 한 번마다가 아니라 전체)"""
    import http.server
    import threading
    import time as _t

    class Slow(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            self.send_response(200)
            self.send_header("Content-Length", str(20 * 1000))
            self.end_headers()
            for _ in range(20):
                self.wfile.write(b"x" * 1000)
                self.wfile.flush()
                if self.path == "/slow":
                    _t.sleep(0.2)

        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Slow)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    try:
        assert len(s._get(f"{base}/fast", 5.0, chunk=1000)) == 20_000
        t0 = _t.monotonic()
        with pytest.raises((TimeoutError, OSError)):
            s._get(f"{base}/slow", 1.0, chunk=1000)  # 전체 약 4초 걸리는 응답
        assert _t.monotonic() - t0 < 2.0
        with pytest.raises(TimeoutError):
            s._get(f"{base}/fast", 0.0)
    finally:
        srv.shutdown()
