"""밝은 혜성 캐시 계약(25절, #207). 네트워크 없이 가짜 fetch로."""

import json
import math
from datetime import UTC, datetime, timedelta

import pytest

from collector import sky_comets as sc

NOW = datetime(2026, 11, 21, 0, 0, tzinfo=UTC)
# MPC 실제 줄(2026-11-22 받은 CometEls.txt)
LINE_161P = ("0161P         2026 11 27.1784  1.265109  0.836166   47.0653    1.4737   95.7922  20261122   8.5  6.0  "
             "161P/Hartley-IRAS                                        MPEC 2026-V22")
LINE_BOK = ("    CK26A020  2026 12 22.3550  1.937766  0.997666  155.9392  206.5872   82.3063  20261122  11.0  4.0  "
            "C/2026 A2 (Bok)                                          MPC xxxxx")


def mpc_line(name: str, h: float, q: float = 1.2, e: float = 0.5) -> str:
    """LINE_161P 틀에 이름·H·q·e만 바꿔 끼움(고정폭 유지)."""
    s = list(LINE_161P.ljust(170))
    s[30:39] = f"{q:9.6f}"
    s[41:49] = f"{e:8.6f}"
    s[90:95] = f"{h:5.1f}"
    s[102:158] = name.ljust(56)
    return "".join(s).rstrip()


def horizons_body(mag0: float, rows: int = 21, bad_mag: bool = False) -> bytes:
    lines = []
    for i in range(rows):
        t = NOW - sc.BEFORE + timedelta(hours=6 * i)
        mag = "n.a." if bad_mag else f"{mag0 + 0.01 * i:.3f}"
        lines.append(f" {t:%Y-%b-%d %H:%M}, , ,   318.19038,   41.26764,   {mag},   n.a.,   1.978372634541, -4.28,  1.58425217078457,  2.45,")
    result = ("header\n Date__(UT)__HR:MN, , , R.A._(ICRF), DEC_(ICRF), T-mag, N-mag, r, rdot, delta, deldot,\n$$SOE\n"
              + "\n".join(lines) + "\n$$EOE\nfooter")
    return json.dumps({"result": result}).encode()


# ── 목록 읽기 ──
def test_parse_mpc_known_lines():
    rows = sc.parse_mpc(LINE_161P + "\n" + LINE_BOK + "\n짧은 줄\n")
    assert len(rows) == 2
    a, b = rows
    assert a["name"] == "161P/Hartley-IRAS" and a["horizons"] == "161P"
    assert (a["q"], a["e"], a["H"], a["G"]) == (1.265109, 0.836166, 8.5, 6.0)
    assert a["tp"] == datetime(2026, 11, 27, tzinfo=UTC) + timedelta(days=0.1784)
    assert b["horizons"] == "C/2026 A2" and b["tp"].month == 12


@pytest.mark.parametrize("name,hid", [("78P/Gehrels", "78P"), ("C/2026 A2 (Bok)", "C/2026 A2"),
                                      ("P/2026 R2 (PANSTARRS)", "P/2026 R2"), ("C/1995 O1 (Hale-Bopp)", "C/1995 O1")])
def test_horizons_id(name, hid):
    assert sc.horizons_id(name) == hid


# ── 해 거리(케플러) — 기대값은 궤도 식에서 직접 ──
@pytest.mark.parametrize("e", [0.5, 0.9995, 1.0, 1.5])
def test_sun_distance_at_perihelion_is_q(e):
    assert sc.sun_distance_au(1.3, e, 0.0) == pytest.approx(1.3, rel=1e-9)


def test_sun_distance_ellipse_aphelion():
    q, e = 1.0, 0.5
    a = q / (1 - e)
    half_period_days = math.pi / (sc.K_GAUSS / a**1.5)
    assert sc.sun_distance_au(q, e, half_period_days) == pytest.approx(a * (1 + e), rel=1e-9)


def test_sun_distance_parabola_known_point():
    q = 1.0  # tan(ν/2) = 1 → s³+3s = 4, r = 2q
    days = 4 / (3 * sc.K_GAUSS / math.sqrt(2 * q**3))
    assert sc.sun_distance_au(q, 1.0, days) == pytest.approx(2.0, rel=1e-9)
    assert sc.sun_distance_au(q, 1.0, -days) == pytest.approx(2.0, rel=1e-9)


def test_sun_distance_hyperbola_known_point():
    q, e = 1.0, 2.0  # a = 1, H = 1 → M = e·sinh1 − 1, r = a(e·cosh1 − 1)
    days = (e * math.sinh(1) - 1) / sc.K_GAUSS
    assert sc.sun_distance_au(q, e, days) == pytest.approx(e * math.cosh(1) - 1, rel=1e-9)


def test_pick_candidates_brightest_skips_fragments_and_duplicates():
    rows = sc.parse_mpc("\n".join([mpc_line("C/2026 B1 (Dim)", 14.0), mpc_line("C/2026 B2 (Bright)", 5.0),
                                   mpc_line("C/2026 B2 (Bright)", 5.0), mpc_line("C/2026 B3-A (Frag)", 1.0),
                                   mpc_line("C/2026 B4 (Mid)", 9.0)]))
    assert [r["horizons"] for r in sc.pick_candidates(rows, NOW, n=2)] == ["C/2026 B2", "C/2026 B4"]


# ── Horizons 표 읽기 ──
def test_parse_horizons_rows():
    eph = sc.parse_horizons(horizons_body(13.8))
    assert len(eph) == 21
    assert eph[0] == {"t": "2026-11-17T00:00:00Z", "ra": 318.19038, "dec": 41.26764, "mag": 13.8, "r": 1.978373, "delta": 1.584252}


@pytest.mark.parametrize("raw", [b"not json", json.dumps({"result": "No matches found."}).encode(),
                                 json.dumps({"error": "x"}).encode(), horizons_body(13.8, bad_mag=True),
                                 horizons_body(13.8, rows=1)])
def test_parse_horizons_bad(raw):
    with pytest.raises(sc.BadData):
        sc.parse_horizons(raw)


# ── 한 번 받기 ──
def fake_world(mags: dict[str, float], n_filler: int = 120, horizons_fail=()):
    """mags: {Horizons 지정자: 등급}. 목록엔 그 혜성들(H는 등급 순으로) + 채우는 어두운 혜성 n_filler개."""
    names = list(mags)
    lines = [mpc_line(f"C/2026 C{i + 1} (T)", 5.0 + i) for i in range(len(names))]
    lines += [mpc_line(f"C/2020 Z{i + 1} (Filler)", 30.0) for i in range(n_filler)]
    hid_of = {f"C/2026 C{i + 1}": n for i, n in enumerate(names)}
    calls = []

    def fetch(url, timeout=None):
        calls.append(url)
        if url == sc.MPC_URL:
            return "\n".join(lines).encode()
        hid = next((h for h in hid_of if f"DES%3D{h.replace('/', '%2F').replace(' ', '+')}%3B" in url), None)
        if hid is None or hid_of[hid] in horizons_fail:
            return json.dumps({"result": "No matches found."}).encode()
        return horizons_body(mags[hid_of[hid]])
    return fetch, calls


def test_run_once_keeps_brightest_by_horizons_mag(tmp_path):
    # 목록 순서(어림 등급)와 실제 등급 순서가 다름 → Horizons 등급으로 고름
    mags = {"a": 16.0, "b": 13.0, "c": 15.0, "d": 12.0, "e": 17.0, "f": 14.0}
    fetch, calls = fake_world(mags)
    sleeps = []
    assert sc.run_once(fetch, tmp_path, NOW, sleep=sleeps.append) == "updated"
    body = json.loads((tmp_path / "comets.json").read_text(encoding="utf-8"))
    assert [c["mag"] for c in body["comets"]] == [12.16, 13.16, 14.16, 15.16, 16.16]  # 지금 = 16번째 행(+0.16)
    assert len(body["comets"]) == sc.KEEP and body["fetched_at"] == "2026-11-21T00:00:00Z"
    assert body["observer"] == "geocenter" and body["source"] and body["link"]
    assert len(calls) == 1 + sc.CANDIDATES and sleeps == [1.0] * (sc.CANDIDATES - 1)  # 1초 간격


def test_run_once_waits_while_file_is_fresh(tmp_path):
    fetch, calls = fake_world({"a": 13.0})
    assert sc.run_once(fetch, tmp_path, NOW, sleep=lambda s: None) == "updated"
    calls.clear()
    for h in (1, 12, 22.9):  # 수집기를 다시 띄워도 하루 안엔 묻지 않음
        assert sc.run_once(fetch, tmp_path, NOW + timedelta(hours=h), sleep=lambda s: None) == "wait"
    assert calls == []
    assert sc.run_once(fetch, tmp_path, NOW + timedelta(hours=23), sleep=lambda s: None) == "updated"


@pytest.mark.parametrize("case", ["short_list", "all_horizons_fail", "network"])
def test_run_once_bad_keeps_old_file(tmp_path, case):
    old = b'{"fetched_at": "2026-11-01T00:00:00Z", "comets": []}'
    (tmp_path / "comets.json").write_bytes(old)
    if case == "short_list":
        fetch, _ = fake_world({"a": 13.0}, n_filler=10)
    elif case == "all_horizons_fail":
        fetch, _ = fake_world({"a": 13.0, "b": 14.0}, horizons_fail=("a", "b"))
    else:
        def fetch(url, timeout):
            raise OSError("down")
    assert sc.run_once(fetch, tmp_path, NOW, sleep=lambda s: None) == "bad"
    assert (tmp_path / "comets.json").read_bytes() == old


def test_run_once_some_horizons_fail_others_kept(tmp_path):
    fetch, _ = fake_world({"a": 13.0, "b": 14.0}, horizons_fail=("a",))
    assert sc.run_once(fetch, tmp_path, NOW, sleep=lambda s: None) == "updated"
    assert [c["mag"] for c in json.loads((tmp_path / "comets.json").read_text(encoding="utf-8"))["comets"]] == [14.16]


def test_run_once_budget_counts_time_inside_requests(tmp_path):
    # 요청마다 25초 걸리는 느린 원천, 예산 60초: 요청 도중 경과도 세어 전체가 60초를 넘지 않음(PR #255 검토)
    inner, calls = fake_world({"a": 13.0, "b": 14.0, "c": 15.0})
    now = [0.0]
    timeouts = []

    def fetch(url, timeout):
        timeouts.append(timeout)
        if timeout < 25:  # 남은 시간 안에 못 받음 → 그만큼만 기다리고 실패
            now[0] += timeout
            raise TimeoutError("느림")
        now[0] += 25
        return inner(url)

    def sleep(s):
        now[0] += s

    assert sc.run_once(fetch, tmp_path, NOW, budget_s=60, clock=lambda: now[0], sleep=sleep) == "updated"
    assert timeouts == [30, 30, 9]  # MPC 0→25초, 첫 Horizons 25→50초, 1초 쉬고 남은 9초만 기다림
    assert now[0] <= 60
    assert len(calls) == 2  # 세 번째는 제때 못 받아 버림 → 첫 혜성 하나로 씀
    assert len(json.loads((tmp_path / "comets.json").read_text(encoding="utf-8"))["comets"]) == 1


def test_http_fetch_cuts_trickle_and_next_requests_still_work():
    """PR #255 검토 ①: 조금씩 계속 응답하는 원천을 세 번 연달아 물어도 매번 마감(0.5초) 언저리에서 받기 자체가 끊기고,
    그 뒤 정상 원천은 바로 받는다. 대기만 끊고 받기는 계속 두면 스레드가 막혀 뒤 요청까지 실패·지연된다."""
    import http.server
    import threading
    import time as real_time

    class Handler(http.server.BaseHTTPRequestHandler):
        def do_GET(self):  # noqa: N802
            if self.path == "/ok":
                body = b"comet"
                self.send_response(200)
                self.send_header("Content-Length", str(len(body)))
                self.end_headers()
                self.wfile.write(body)
                return
            self.send_response(200)
            self.send_header("Content-Length", str(1_000_000))
            self.end_headers()
            try:
                for _ in range(100):  # 0.1초마다 1바이트 — 약 10초
                    self.wfile.write(b"x")
                    self.wfile.flush()
                    real_time.sleep(0.1)
            except OSError:
                pass  # 받는 쪽이 끊음

        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    srv.daemon_threads = True
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{srv.server_address[1]}"
    try:
        for _ in range(3):
            t0 = real_time.monotonic()
            with pytest.raises((TimeoutError, OSError)):
                sc.http_fetch(base + "/trickle", timeout=0.5)
            assert real_time.monotonic() - t0 < 1.5
        t0 = real_time.monotonic()
        assert sc.http_fetch(base + "/ok", timeout=2.0) == b"comet"
        assert real_time.monotonic() - t0 < 1.0
    finally:
        srv.shutdown()
        srv.server_close()


def test_http_fetch_no_budget_left_fails_without_request(monkeypatch):
    called = []
    monkeypatch.setattr(sc.earth_global, "http_fetch", lambda *a: called.append(a))
    with pytest.raises(TimeoutError):
        sc.http_fetch("https://example.test/x", timeout=0)
    assert called == []
