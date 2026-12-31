"""전 지구 구름 지도 약 4일 캐시 계약 테스트 (#187, 계약 20절).

원본 모양은 2026-11-20 GMGSI 파일에서 확인한 것을 작게 흉내 낸다: data(1, ny, nx) 0~255(밝을수록 차가움), lat·lon 2차원,
위도는 메르카토르 간격으로 ±72.7°, 경도 첫 칸은 180° 다음 −180°부터, 품질 표시 dqf(0 정상, 20 = 255로 채운 빈 곳).
기대값은 규칙(등장방형 칸 가운데 위경도, 4일 = 97칸, 새것부터)에서 계산한다."""

import io
import json
import math
from datetime import UTC, datetime, timedelta

import h5py
import numpy as np
import pytest

from collector import earth_global as g

NOW = datetime(2026, 11, 24, 6, 50, tzinfo=UTC)
LAT_MAX = 72.7


def mercator_lats(ny: int) -> np.ndarray:
    """북 → 남, 메르카토르 y를 고르게 나눈 위도(가장자리일수록 촘촘)"""
    ymax = math.log(math.tan(math.pi / 4 + math.radians(LAT_MAX) / 2))
    ys = np.linspace(ymax, -ymax, ny)
    return np.degrees(2 * np.arctan(np.exp(ys)) - math.pi / 2)


def make_nc(ny=120, nx=240, *, value=None, dqf=None, fill_at=None, drop=None) -> bytes:
    lat1 = mercator_lats(ny)
    lon1 = np.concatenate([[180.0], -180.0 + (np.arange(1, nx)) * 360.0 / nx])  # 첫 칸 180, 그 뒤 −180부터
    lat = np.repeat(lat1[:, None], nx, axis=1).astype(np.float32)
    lon = np.repeat(lon1[None, :], ny, axis=0).astype(np.float32)
    if value is None:
        # 북위 20~30·동경 0~10은 차가운 구름(200), 나머지 100
        data = np.where((lat >= 20) & (lat <= 30) & (lon >= 0) & (lon <= 10), 200.0, 100.0)
    else:
        data = value(lat, lon)
    data = data.astype(np.float32)
    q = np.zeros((ny, nx), np.int8) if dqf is None else dqf(lat, lon).astype(np.int8)
    if fill_at is not None:
        data[fill_at(lat, lon)] = -9999.0
    buf = io.BytesIO()
    with h5py.File(buf, "w") as f:
        if drop != "data":
            d = f.create_dataset("data", data=data[None, :, :])
            d.attrs["_FillValue"] = np.array([-9999.0], np.float32)
        if drop != "lat":
            f.create_dataset("lat", data=lat)
        if drop != "lon":
            f.create_dataset("lon", data=lon)
        f.create_dataset("dqf", data=q[None, :, :])
    return buf.getvalue()


def px_at(img: np.ndarray, lat: float, lon: float) -> int:
    h, w = img.shape
    i = int((90 - lat) / 180 * h)
    j = int((lon + 180) / 360 * w)
    return int(img[min(i, h - 1), min(j, w - 1)])


# ---- 바꾸기 ----

def test_reprojects_mercator_to_equirect_at_right_place():
    img = g.to_equirect(*g.read_gmgsi(make_nc()), width=360, height=180)
    assert img.shape == (180, 360) and img.dtype == np.uint8
    assert px_at(img, 25, 5) == pytest.approx(200, abs=2)  # 구름 자리 그대로(메르카토르 간격을 위도로 맞춤)
    assert px_at(img, -25, 5) == pytest.approx(100, abs=2)  # 남반구 같은 경도는 맑음
    assert px_at(img, 25, -175) == pytest.approx(100, abs=2)
    assert px_at(img, 60, 5) == pytest.approx(100, abs=2)  # 메르카토르면 늘어나는 고위도도 제자리


def test_outside_valid_lat_is_zero():
    img = g.to_equirect(*g.read_gmgsi(make_nc()), width=360, height=180)
    assert px_at(img, 80, 0) == 0 and px_at(img, -80, 100) == 0  # ±72.7° 밖은 원본에 값이 없음
    assert px_at(img, 70, 0) == pytest.approx(100, abs=2)


def test_lon_wraps_across_dateline_and_first_column_180():
    nc = make_nc(value=lambda la, lo: np.where(np.abs(lo) >= 175, 250.0, 50.0))
    img = g.to_equirect(*g.read_gmgsi(nc), width=360, height=180)
    assert px_at(img, 0, 179.6) == pytest.approx(250, abs=3)
    assert px_at(img, 0, -179.6) == pytest.approx(250, abs=3)
    assert px_at(img, 0, 0) == pytest.approx(50, abs=3)


def test_quality_flag_not_zero_and_fill_become_no_data():
    nc = make_nc(value=lambda la, lo: np.full(la.shape, 255.0),
                 dqf=lambda la, lo: np.where(lo > 90, 20, 0),
                 fill_at=lambda la, lo: lo < -90)
    img = g.to_equirect(*g.read_gmgsi(nc), width=360, height=180)
    assert px_at(img, 0, 120) == 0  # dqf 20(255로 채운 빈 곳) → 값 없음, 하얀 띠를 그리지 않음
    assert px_at(img, 0, -120) == 0  # 채움 값 → 값 없음
    assert px_at(img, 0, 0) == pytest.approx(255, abs=2)


@pytest.mark.parametrize("missing", ["data", "lat", "lon"])
def test_changed_source_format_raises_not_invents(missing):
    with pytest.raises(ValueError):
        g.read_gmgsi(make_nc(drop=missing))


def test_jpeg_is_grayscale_2048x1024():
    from PIL import Image

    raw = g.encode_jpeg(g.to_equirect(*g.read_gmgsi(make_nc())))
    with Image.open(io.BytesIO(raw)) as im:
        assert im.format == "JPEG" and im.mode == "L" and im.size == (2048, 1024)


# ---- 목록·시각 ----

def test_wanted_hours_4_days_newest_first():
    # 최종 사양(결정 018): 해 한 바퀴 = 실제 약 59시간 → 4일 창(59시간 + 여유)
    assert g.WINDOW == timedelta(days=4) and g.WINDOW > timedelta(hours=59)
    hs = g.wanted_hours(NOW)
    assert len(hs) == 4 * 24 + 1
    assert hs[0] == datetime(2026, 11, 24, 6, 0, tzinfo=UTC)
    assert hs[-1] == datetime(2026, 11, 20, 6, 0, tzinfo=UTC)


def s3_listing(keys):
    items = "".join(f"<Contents><Key>{k}</Key><Size>7000000</Size></Contents>" for k in keys)
    return f'<?xml version="1.0"?><ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/">{items}</ListBucketResult>'.encode()


def key_for(h: datetime) -> str:
    return (f"GMGSI_LW/{h:%Y/%m/%d/%H}/GLOBCOMPLIR_v3r0_blend_s{h:%Y%m%d%H%M%S}0_"
            f"e{h:%Y%m%d%H}09599_c{h:%Y%m%d%H}33478.nc")


def test_parse_listing_reads_start_time_and_ignores_others():
    h = datetime(2026, 11, 20, 16, 0, tzinfo=UTC)
    got = g.parse_listing(s3_listing([key_for(h), "GMGSI_LW/2026/11/20/16/readme.txt"]))
    assert got == [(h, key_for(h))]
    assert g.list_url(h) == f"{g.S3_BASE}/?list-type=2&prefix=GMGSI_LW/2026/11/20/16/"


class FakeS3:
    def __init__(self, hours, nc=None, broken=()):
        self.hours = set(hours)
        self.nc = nc or make_nc(ny=40, nx=80)
        self.broken = set(broken)
        self.calls = []
        self.timeouts = []

    def __call__(self, url, timeout=None):
        self.calls.append(url)
        self.timeouts.append(timeout)
        if "?list-type=2" in url:
            prefix = url.split("prefix=")[1]
            h = datetime.strptime(prefix, "GMGSI_LW/%Y/%m/%d/%H/").replace(tzinfo=UTC)
            return s3_listing([key_for(h)] if h in self.hours else [])
        for h in self.hours:
            if url.endswith(key_for(h)):
                return b"broken" if h in self.broken else self.nc
        raise OSError("404")

    def downloads(self):
        return [c for c in self.calls if c.endswith(".nc")]


@pytest.fixture(autouse=True)
def small_files_ok(monkeypatch):
    monkeypatch.setattr(g, "MIN_NC_BYTES", 1000)  # 시험 파일은 작다(진짜는 약 7 MB)


def jpgs(d):
    return sorted(p.name for p in d.iterdir() if p.name.endswith(".jpg"))


def last_hours(n, top=datetime(2026, 11, 24, 6, 0, tzinfo=UTC)):
    return [top - timedelta(hours=k) for k in range(n)]


# ---- 한 회차 ----

def test_run_downloads_newest_first_skips_not_yet_published_and_writes_recent(tmp_path):
    # 06시 파일은 아직 안 올라옴(관측 뒤 약 35~40분) → 05시부터
    s3 = FakeS3(last_hours(6)[1:])
    ticks = iter(range(0, 10_000))
    assert g.run_once(s3, tmp_path, NOW, budget_s=8, clock=lambda: next(ticks)) == "partial"
    assert s3.downloads()[0].endswith(key_for(datetime(2026, 11, 24, 5, 0, tzinfo=UTC)))
    assert "20261124T060000Z.jpg" not in jpgs(tmp_path)  # 지어내지 않음
    recent = json.loads((tmp_path / "recent.json").read_text())
    assert recent["schema"] == 1 and recent["product"] == "NOAA GMGSI longwave infrared"
    assert recent["width"] == 2048 and recent["height"] == 1024 and recent["window_hours"] == 96
    assert recent["valid_lat_deg"] == [-72.7, 72.7]
    assert recent["frames"] == sorted(recent["frames"], key=lambda f: f["observed_at"])
    assert recent["frames"][-1] == {"observed_at": "2026-11-24T05:00:00Z", "image": "/images/earth/global/20261124T050000Z.jpg"}
    assert all(f["image"].startswith("/images/earth/global/") for f in recent["frames"])
    assert "NOAA" in recent["credit"] and not list(tmp_path.glob("*.tmp"))


def test_later_runs_fill_rest_and_unchanged_run_downloads_nothing(tmp_path):
    hours = last_hours(5)
    g.run_once(FakeS3(hours), tmp_path, NOW)
    assert jpgs(tmp_path) == sorted(f"{h:%Y%m%dT%H%M%SZ}.jpg" for h in hours)
    s3 = FakeS3(hours)
    assert g.run_once(s3, tmp_path, NOW) == "unchanged"
    assert s3.downloads() == []


def test_broken_file_skips_that_hour_only(tmp_path):
    hours = last_hours(3)
    bad = hours[1]
    g.run_once(FakeS3(hours, broken=[bad]), tmp_path, NOW)
    assert f"{bad:%Y%m%dT%H%M%SZ}.jpg" not in jpgs(tmp_path)
    assert len(jpgs(tmp_path)) == 2


def test_cleanup_keeps_4_days_from_newest(tmp_path):
    newest = datetime(2026, 11, 24, 6, 0, tzinfo=UTC)
    for at in [newest, newest - timedelta(days=4), newest - timedelta(days=4, hours=1)]:
        (tmp_path / g.image_name(at)).write_bytes(b"x")
    (tmp_path / "note.txt").write_bytes(b"x")
    g.cleanup(tmp_path)
    left = jpgs(tmp_path)
    assert g.image_name(newest - timedelta(days=4)) in left  # 4일 포함
    assert g.image_name(newest - timedelta(days=4, hours=1)) not in left
    assert (tmp_path / "note.txt").exists()


def test_all_listings_fail_gives_failed_and_empty_frames(tmp_path):
    def down(url, timeout=None):
        raise OSError("down")

    assert g.run_once(down, tmp_path, NOW) == "failed"  # 97칸 목록이 모두 실패
    assert json.loads((tmp_path / "recent.json").read_text())["frames"] == []


# ---- 예산 (Codex 643004d ①): 요청마다 남은 예산, 목록 뒤에도 마감 검사 ----

class SlowS3(FakeS3):
    """요청마다 delay초가 걸리는 원천. 시계(self.t)는 요청 시간만큼 흐르고, timeout보다 오래 걸리면 timeout만큼 흐른 뒤 실패"""

    def __init__(self, hours, delay, **kw):
        super().__init__(hours, **kw)
        self.t = 0.0
        self.delay = delay
        self.seen = []  # (요청 시작 시각, 받은 timeout)

    def clock(self):
        return self.t

    def __call__(self, url, timeout=None):
        self.seen.append((self.t, timeout))
        took = self.delay(url) if callable(self.delay) else self.delay
        if timeout is not None and took > timeout:
            self.t += timeout
            raise TimeoutError("느림")
        self.t += took
        return super().__call__(url, timeout)


def test_slow_requests_never_push_run_past_budget(tmp_path):
    s3 = SlowS3(last_hours(10), delay=70)  # 요청 하나 70초, 예산 100초
    assert g.run_once(s3, tmp_path, NOW, budget_s=100, clock=s3.clock) == "partial"
    assert s3.t <= 100 + 1e-9  # 회차 전체가 예산 안에서 끝남(전에는 요청마다 120초까지 기다려 넘침)
    for started, timeout in s3.seen:
        assert timeout is not None and timeout <= 100 - started + 1e-9  # 남은 예산보다 길게 기다리지 않음


def test_listing_that_ends_at_deadline_does_not_start_file_download(tmp_path):
    s3 = SlowS3(last_hours(3), delay=lambda url: 10 if "?list-type=2" in url else 1)
    assert g.run_once(s3, tmp_path, NOW, budget_s=10, clock=s3.clock) == "partial"
    assert s3.downloads() == []  # 목록을 받고 나니 마감 → 7 MB 파일은 시작하지 않음
    assert jpgs(tmp_path) == []


def test_without_budget_each_request_gets_default_timeout(tmp_path):
    s3 = FakeS3(last_hours(2))
    g.run_once(s3, tmp_path, NOW)
    assert set(s3.timeouts) == {g.REQUEST_TIMEOUT_S}


def test_http_fetch_stops_slow_trickle_at_total_deadline(monkeypatch):
    """urllib timeout은 한 번 읽기마다의 제한 → 조각마다 전체 마감을 본다(천천히 흘러오는 응답)"""
    now = [0.0]
    monkeypatch.setattr(g.time, "monotonic", lambda: now[0])

    class Resp:
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False

        def read1(self, n):
            now[0] += 3  # 조각 하나에 3초
            return b"x" * 10

    monkeypatch.setattr(g.urllib.request, "urlopen", lambda req, timeout: Resp())
    with pytest.raises(TimeoutError):
        g.http_fetch("https://example.test/f.nc", timeout=10)


def test_http_fetch_real_socket_trickle_stops_before_one_chunk_fills():
    """Codex 854e787 ①: 진짜 HTTP 서버가 1 MB라고 알리고 0.1초마다 1바이트씩 보냄(한 조각 64 KB도 못 채움) →
    전체 1초 마감에서 끊겨야 한다. read(n)이 n바이트를 기다리면 서버가 끊을 때(약 6초)까지 붙잡힌다."""
    import http.server
    import time as real_time

    class Trickle(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            self.send_response(200)
            self.send_header("Content-Length", str(1_000_000))
            self.end_headers()
            try:
                for _ in range(60):
                    self.wfile.write(b"x")
                    self.wfile.flush()
                    real_time.sleep(0.1)
            except OSError:
                pass  # 받는 쪽이 먼저 끊음

        def log_message(self, *a):
            pass

    assert _fetch_seconds(Trickle, timeout=1.0) < 2.5


def test_http_fetch_stall_after_part_of_budget_waits_only_remaining_time():
    """0.8초 동안 조금씩 보내다 멈춤 → 다음 한 번 받기는 남은 약 0.2초만 기다려야 한다(전체 1초 언저리).
    받기마다 처음 timeout(1초)을 그대로 쓰면 약 1.8초가 된다."""
    import http.server
    import time as real_time

    class Stall(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            self.send_response(200)
            self.send_header("Content-Length", str(1_000_000))
            self.end_headers()
            try:
                for _ in range(8):
                    self.wfile.write(b"x")
                    self.wfile.flush()
                    real_time.sleep(0.1)
                real_time.sleep(5)
            except OSError:
                pass

        def log_message(self, *a):
            pass

    assert _fetch_seconds(Stall, timeout=1.0) < 1.5


def _fetch_seconds(handler, timeout):
    """handler로 띄운 로컬 HTTP 서버에서 http_fetch가 시간 초과로 끝나기까지 걸린 초"""
    import http.server
    import threading
    import time as real_time

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        t0 = real_time.monotonic()
        with pytest.raises((TimeoutError, OSError)):
            g.http_fetch(f"http://127.0.0.1:{srv.server_address[1]}/f.nc", timeout=timeout)
        return real_time.monotonic() - t0
    finally:
        srv.shutdown()
        srv.server_close()