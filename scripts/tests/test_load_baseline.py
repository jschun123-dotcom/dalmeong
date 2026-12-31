"""병목 측정 계산(#332, scripts/load/baseline.py) — 소켓·Docker 없이 계산 함수만 본다."""
import json
import time

from scripts.load import baseline as b


def test_group_of_paths():
    assert b.group_of("/") == "html"
    assert b.group_of("/api/forecast") == "api"
    assert b.group_of("/images/earth/recent.json") == "사진 목록"
    assert b.group_of("/images/earth/20261124T055000Z.jpg") == "사진"
    assert b.group_of("/assets/index-abc.js") == "js·css"
    assert b.group_of("/sky/milkyway_2020_gal_4096.jpg") == "정적 파일"


def test_discover_follows_bundle_and_static_names():
    html = '<script type="module" src="/assets/index-a1.js"></script><link rel="stylesheet" href="/assets/index-b2.css">'
    js = ('import("./assets/chunk-c3.js");const a="/sky/milkyway_2020_gal_4096.jpg",b=\'/stars/my_stars.json\';'
          'const t=`/samples/x_8d/${x}_${y}.jpg`;fetch("/api/forecast")')
    code, statics = b.discover(html, {"/assets/index-a1.js": js})
    assert code == ["/assets/chunk-c3.js", "/assets/index-a1.js", "/assets/index-b2.css"]
    # 템플릿 글자(${…})로 만드는 주소·API는 정적 파일이 아님
    assert statics == ["/sky/milkyway_2020_gal_4096.jpg", "/stars/my_stars.json"]


def test_http_summary_counts_errors_and_bytes():
    hits = [{"g": "api", "status": 200, "ms": 10.0, "bytes": 100}, {"g": "api", "status": 200, "ms": 30.0, "bytes": 100},
            {"g": "api", "status": 502, "ms": 5.0, "bytes": 0}, {"g": "api", "status": 0, "ms": 60000.0, "bytes": 0},
            {"g": "사진", "status": 404, "ms": 2.0, "bytes": 9}]
    s = b.http_summary(hits)
    assert s["api"]["n"] == 4 and s["api"]["errors"] == 2 and s["api"]["4xx"] == 0 and s["api"]["bytes"] == 200
    assert s["api"]["p50"] == 10.0 and s["api"]["p95"] == 60000.0  # 가장 가까운 순위
    assert s["사진"]["4xx"] == 1 and s["사진"]["errors"] == 0


def test_my_star_is_asked_with_valid_key():
    assert "/api/my-star?key=hip:32349" in b.API_ON_ENTER  # 열쇠가 없으면 늘 422 → DB를 읽지 않음(검토 #343)
    assert b.group_of("/api/my-star?key=hip:32349") == "api"


def test_valid_my_star_needs_contract_shape():
    p = "/api/my-star?key=hip:32349"
    assert b.valid(p, 200, b'{"key": "hip:32349", "count": 0}')
    assert b.valid(p, 200, b'{"key": "hip:32349", "count": 7}')
    assert not b.valid(p, 422, b'{"detail": {"code": "bad_key", "field": "key"}}')
    assert not b.valid(p, 503, b'{"detail": {"code": "db_unavailable"}}')
    assert not b.valid(p, 200, b'{"key": "hip:1", "count": 3}')  # 다른 열쇠
    assert not b.valid(p, 200, b'{"key": "hip:32349", "count": -1}')
    assert not b.valid(p, 200, b'{"key": "hip:32349", "count": true}')
    assert not b.valid(p, 200, b'{"key": "hip:32349"}')
    assert not b.valid(p, 200, b'not json')
    assert not b.valid(p, 200, b'[1]')
    assert b.valid("/api/forecast", 200, b"{}") and not b.valid("/api/forecast", 404, b"")


def test_http_summary_counts_bad_responses():
    hits = [{"g": "api", "path": "/api/a", "status": 200, "ok": True, "ms": 1.0, "bytes": 1},
            {"g": "api", "path": "/api/my-star?key=hip:32349", "status": 200, "ok": False, "ms": 1.0, "bytes": 1},  # 모양 틀림
            {"g": "api", "path": "/api/b", "status": 422, "ok": False, "ms": 1.0, "bytes": 1}]
    s = b.http_summary(hits)["api"]
    assert s["bad"] == 2 and s["4xx"] == 1 and s["errors"] == 0
    assert s["bad_by"] == {"/api/my-star?key=hip:32349 200": 1, "/api/b 422": 1}


def _list(times, prefix="/images/earth/"):
    return {"schema": 1, "frames": [{"observed_at": t, "image": f"{prefix}{t[:19].replace('-', '').replace(':', '')}Z.jpg"}
                                    for t in times]}


def test_photo_picks_latest_and_bad_frames():
    j = _list(["2026-11-24T03:00:00Z", "2026-11-24T04:00:00Z", "2026-11-24T05:00:00Z"], "/images/sun/")
    j["frames"] += [{"observed_at": "2026-11-24T09:00:00", "image": "/images/sun/x.jpg"},  # Z 없음 → 뺌
                    {"observed_at": "2026-11-24T09:00:00Z", "image": "/sky/x.jpg"}, None]  # 주소 밖·틀린 장 → 뺌
    assert b.photo_picks("latest1", j, "/images/sun/") == ["/images/sun/20261124T050000Z.jpg"]
    assert b.photo_picks("latest4", j, "/images/sun/") == [f"/images/sun/20261124T0{h}0000Z.jpg" for h in (3, 4, 5)]
    assert b.photo_picks("latest1", {"schema": 1, "frames": []}, "/images/sun/") == []
    assert b.photo_picks("latest1", {"frames": "x"}, "/images/sun/") == []


def test_photo_picks_himawari_midday_and_newest():
    # 동경 140.7° 아래 지방시 12시 = UTC 02:37 → 02:40 칸이 한낮, 마지막(05:50)이 지금
    times = [f"2026-11-24T0{h}:{m}0:00Z" for h in range(6) for m in range(6)][:-1]  # 00:00 ~ 05:40
    j = _list(times + ["2026-11-24T05:50:00Z"])
    assert b.photo_picks("himawari", j, "/images/earth/") == ["/images/earth/20261124T024000Z.jpg",
                                                              "/images/earth/20261124T055000Z.jpg"]
    one = _list(["2026-11-24T02:40:00Z"])
    assert b.photo_picks("himawari", one, "/images/earth/") == ["/images/earth/20261124T024000Z.jpg"]  # 같은 장은 한 번


def test_photo_lists_match_fake_photos(tmp_path):
    from scripts.load import fake_photos
    now = 1795000000
    srcs = set()
    counts = fake_photos.make(tmp_path, now, copy=lambda src, dst: (srcs.add(src), dst.write_bytes(b"x")))
    assert all(s.is_file() for s in srcs)  # 복사할 실제 사진이 저장소에 있음
    assert counts == {"earth": 145, "earth/global": 97, "sun": 577}  # 계약 10절 145장·20-1 97칸·20-2 4일 10분 칸
    for lst, (kind, prefix) in b.PHOTO_LISTS.items():
        j = json.loads((tmp_path / lst.removeprefix("/images/")).read_text(encoding="utf-8"))
        picks = b.photo_picks(kind, j, prefix)
        assert picks and all((tmp_path / p.removeprefix("/images/")).is_file() for p in picks)  # 고른 사진이 실제로 있음
        assert all(f["observed_at"].endswith("Z") and f["observed_at"] < "2030" for f in j["frames"])
    assert len(b.photo_picks("latest4", json.loads((tmp_path / "sun/recent.json").read_text()), "/images/sun/")) == 4


def test_not_on_screen_drops_option_and_click_files():
    off = ["/sky/eso0932a_1024.jpg", "/sky/eso0932a_4096.jpg", "/stars/hip_v65.json", "/sky/milkyway_2020_gal_2048.jpg",
           "/sky/milkyway_2020_gal_8192.jpg",  # #356: 망원·확대로 처음 당길 때만
           "/space/vap_chorus.mp3", "/space/vap_whistler.mp3", "/samples/himawari9_20261118T0300Z_2d.jpg", "/sun/frames.json"]
    on = ["/sky/milkyway_2020_gal_1024.jpg", "/sky/milkyway_2020_gal_4096.jpg",
          "/stars/hip_v80.json", "/planets/mars_1024.jpg", "/earth/base/base.json", "/space/lasco_c2_20240509T1000Z_1024.jpg"]
    assert all(b.NOT_ON_SCREEN.search(p) for p in off)
    assert not any(b.NOT_ON_SCREEN.search(p) for p in on)
    assert not any(p.startswith(("/music/", "/images/earth/latest")) for p in b.DATA_ON_ENTER + b.API_ON_ENTER)


def test_base_maps_month_and_night():
    day = [{"file": f"/earth/base/blue-marble-{m:02d}.jpg", "month": m, "role": "day side land and ocean color"} for m in (1, 11)]
    night = {"file": "/earth/base/black-marble.jpg", "month": None, "role": "night side city lights"}
    j = {"schema": 2, "maps": day + [night, {"file": "/elsewhere/x.jpg", "month": 11, "role": "day"}]}
    assert b.base_maps(j, 11) == ["/earth/base/blue-marble-11.jpg", "/earth/base/black-marble.jpg"]
    assert b.base_maps(j, 5) == ["/earth/base/blue-marble-01.jpg", "/earth/base/black-marble.jpg"]  # 그 달이 없으면 첫 장
    assert b.base_maps({"maps": [night]}, 11) == [] and b.base_maps(None, 11) == []


def test_real_base_json_gives_day_and_night():
    from pathlib import Path
    j = json.loads((Path(__file__).resolve().parents[2] / "web/public/earth/base/base.json").read_text(encoding="utf-8"))
    got = b.base_maps(j, 11)
    assert got[0] == "/earth/base/blue-marble-11.jpg" and len(got) == 2


class _Srv:
    """시험용 HTTP/1.1 서버(지속 연결·Range). 맺은 연결 수를 센다. close_after=k면 연결마다 k번째 응답 뒤 닫음(쉬는 연결 닫힘 흉내)"""

    def __init__(self, body: bytes = b"x" * 1000, close_after: int = 0, ranges: bool = True, cut: int = 0,
                 no_length: bool = False, crange=None, etag: str = "", cache=None):
        """etag면 ETag를 붙이고 If-None-Match가 같으면 304(본문 없음). cache(path)면 그 글자를 Cache-Control로(#354). 받은 경로는 asked에.
        cut=k면 본문을 k바이트만 보내고 연결을 끊음(머리글은 전체 길이). no_length면 Content-Length 없이 보내고 닫아 끝을 알림.
        crange(a, z, total)이면 Content-Range를 그 글자로 바꿈(틀린 범위 흉내)"""
        import http.server
        import threading
        srv = self
        self.conns = 0
        self.asked: list[tuple[str, str]] = []  # (경로, If-None-Match)
        self.lock = threading.Lock()

        class H(http.server.BaseHTTPRequestHandler):
            protocol_version = "HTTP/1.1"

            def setup(self):
                super().setup()
                with srv.lock:
                    srv.conns += 1
                self.served = 0

            def do_GET(self):  # noqa: N802
                data, status, extra = body, 200, {}
                with srv.lock:
                    srv.asked.append((self.path, self.headers.get("If-None-Match", "")))
                if etag:
                    extra["ETag"] = etag
                    if self.headers.get("If-None-Match") == etag:
                        data, status = b"", 304
                if cache and cache(self.path):
                    extra["Cache-Control"] = cache(self.path)
                rng = self.headers.get("Range")
                if rng and ranges:
                    a, _, z = rng.removeprefix("bytes=").partition("-")
                    a, z = int(a), int(z) if z else len(body) - 1
                    data, status = body[a:z + 1], 206
                    extra["Content-Range"] = crange(a, z, len(body)) if crange else f"bytes {a}-{z}/{len(body)}"
                self.send_response(status)
                for k, v in extra.items():
                    self.send_header(k, v)
                if not no_length:
                    self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data[:cut] if cut else data)
                self.served += 1
                if cut or no_length:
                    self.close_connection = True
                    return
                if close_after and self.served >= close_after:
                    self.close_connection = True

            def log_message(self, *a):
                pass

        self.httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), H)
        self.base = f"http://127.0.0.1:{self.httpd.server_address[1]}"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()

    def stop(self):
        self.httpd.shutdown()
        self.httpd.server_close()


def test_conn_reuses_one_connection():
    s = _Srv()
    try:
        c = b.Conn(s.base)
        got = [c.fetch(f"/sky/{i}.jpg") for i in range(5)]
        c.close()
        assert all(h["status"] == 200 and h["bytes"] == 1000 and h["g"] == "정적 파일" for h in got)
        assert c.opened[0] == 1 and s.conns == 1  # 요청 5번, 연결 1번(#350)
    finally:
        s.stop()


def test_conn_reconnects_when_server_closed_idle_connection():
    s = _Srv(close_after=1)  # 응답마다 서버가 연결을 닫음
    try:
        c = b.Conn(s.base)
        got = [c.fetch("/api/forecast") for _ in range(3)]
        c.close()
        assert [h["status"] for h in got] == [200, 200, 200]  # 끊긴 연결은 새로 맺어 이어 받음
        assert c.opened[0] == 3
    finally:
        s.stop()


def test_conn_unreachable_is_status_0():
    c = b.Conn("http://127.0.0.1:9", timeout=2)  # 닫힌 포트
    h = c.fetch("/api/forecast")
    assert h["status"] == 0 and not h["ok"] and h["bytes"] == 0


def test_load_page_uses_at_most_6_connections_per_user():
    s = _Srv()
    try:
        paths = ["/"] + [f"/sky/{i}.jpg" for i in range(40)]
        hits, opened = b.load_page(s.base, paths)
        assert len(hits) == 41 and all(h["status"] == 200 for h in hits)
        assert hits[0]["path"] == "/"  # html을 먼저
        assert sorted(h["path"] for h in hits) == sorted(paths)  # 빠짐·겹침 없음
        assert 1 <= opened <= b.CONNS_PER_USER and s.conns == opened  # 요청 41번에 연결은 6개 이하
    finally:
        s.stop()


def test_arrive_counts_connections_per_user():
    s = _Srv()
    try:
        hits, took, opened = b.arrive(s.base, ["/"] + [f"/sky/{i}.jpg" for i in range(12)], 3, 0.0)
        assert len(hits) == 39 and len(took) == 3 and len(opened) == 3
        assert all(1 <= k <= 6 for k in opened) and sum(opened) == s.conns
    finally:
        s.stop()


def test_stream_range_from_offset_and_start_time():
    body = bytes(range(256)) * 1000  # 256,000 바이트
    s = _Srv(body)
    try:
        assert b.track_size(s.base, "/music/a.ogg") == len(body)
        c = b.Conn(s.base)
        r = c.stream("/music/a.ogg", 100_000)
        c.close()
        assert r["status"] == 206 and r["ok"] and r["bytes"] == len(body) - 100_000  # 위치부터 끝까지
        assert 0 <= r["ttfb_ms"] <= r["start_ms"] <= r["ms"]
        short = b.Conn(s.base).stream("/music/a.ogg", len(body) - 10)  # 남은 게 64 KB보다 짧음
        assert short["ok"] and short["bytes"] == 10 and short["start_ms"] == short["ms"]
    finally:
        s.stop()


def test_range_problem_rules():
    assert b.range_problem(206, "bytes 100-999/1000", 100, 900) == ""
    assert b.range_problem(200, "", 100, 1000).startswith("상태 200")
    assert "Content-Range" in b.range_problem(206, "", 100, 900)
    assert "범위" in b.range_problem(206, "bytes 0-999/1000", 100, 1000)  # 요청 위치 무시
    assert "범위" in b.range_problem(206, "bytes 100-499/1000", 100, 400)  # 끝까지가 아님
    assert "받은 양" in b.range_problem(206, "bytes 100-999/1000", 100, 500)  # 중간에 끊김


def test_stream_body_cut_midway_is_error():
    body = b"z" * 300_000
    for kw in ({"cut": 100_000}, {"cut": 100_000, "no_length": True}):  # 길이를 알림 / 닫아서 끝을 알림 — 둘 다 잘림
        s = _Srv(body, **kw)
        try:
            c = b.Conn(s.base)
            r = c.stream("/music/a.ogg", 50_000)
            c.close()
            assert not r["ok"] and r["why"], kw  # 잘린 곡을 성공으로 세지 않음(검토 #351)
            sm = b.radio_summary([r])
            assert sm["errors"] == 1 and sm["full_ms"]["n"] == 0 and sm["bytes_per_listener"] == 0
        finally:
            s.stop()


def test_stream_wrong_content_range_is_error():
    s = _Srv(b"q" * 10_000, crange=lambda a, z, total: f"bytes 0-{z}/{total}")  # 요청 위치를 무시한 척
    try:
        r = b.Conn(s.base).stream("/music/a.ogg", 1_000)
        assert not r["ok"] and "범위" in r["why"]
    finally:
        s.stop()


def test_track_size_stops_without_range():
    import pytest
    s = _Srv(ranges=False)  # Range를 무시하고 200 전체를 줌
    try:
        with pytest.raises(SystemExit):
            b.track_size(s.base, "/music/a.ogg")
    finally:
        s.stop()
    with pytest.raises(SystemExit):
        b.track_size("http://127.0.0.1:9", "/music/a.ogg")  # 곡이 없음·서버 없음


def test_radio_and_summary():
    body = b"y" * 200_000
    s = _Srv(body)
    try:
        rs = b.radio(s.base, "/music/a.ogg", len(body), 4, 0.0)
        assert len(rs) == 4 and all(r["status"] == 206 and r["ok"] for r in rs)
        assert all(len(body) // 10 <= r["bytes"] <= len(body) for r in rs)  # 곡 앞 90% 안 무작위 위치부터 끝까지
        sm = b.radio_summary(rs + [{"status": 0, "ttfb_ms": None, "start_ms": None, "ms": 5.0, "bytes": 0}])
        assert sm["n"] == 5 and sm["errors"] == 1 and sm["full_ms"]["n"] == 4
        assert sm["bytes_per_listener"] == round(sum(r["bytes"] for r in rs) / 4)
    finally:
        s.stop()


def test_radio_track_is_real_catalog_song():
    from pathlib import Path
    root = Path(__file__).resolve().parents[2]
    files = [t["file"] for t in json.loads((root / "web/music/catalog.json").read_text(encoding="utf-8"))["tracks"]]
    assert b.RADIO_TRACK in files  # 화면이 실제로 받는 곡 주소
    assert (root / "web/public" / b.RADIO_TRACK.lstrip("/")).is_file()  # load_stack.sh가 복사할 원본이 저장소에 있음


def _docker(name, cpu, mem):
    return json.dumps({"Name": name, "CPUPerc": cpu, "MemUsage": f"{mem} / 1.9GiB", "MemPerc": "1.0%"})


def test_parse_docker_line_only_this_project():
    assert b.parse_docker_line(_docker("dalmeong-load-room-1", "12.5%", "64MiB"), "dalmeong-load") == ("room", 12.5, 64.0)
    assert b.parse_docker_line(_docker("dalmeong-load-node-exporter-1", "0.1%", "8MiB"), "dalmeong-load")[0] == "node-exporter"
    assert b.parse_docker_line(_docker("dalmeong-room-1", "50%", "64MiB"), "dalmeong-load") is None  # 운영 묶음 이름
    assert b.parse_docker_line("not json", "dalmeong-load") is None


def test_resource_summary_avg_and_max():
    r = b.resource_summary([("room", 10.0, 50.0), ("room", 30.0, 70.0), ("api", 1.0, 100.0)])
    assert r["room"] == {"cpu_avg": 20.0, "cpu_max": 30.0, "mem_avg": 60.0, "mem_max": 70.0, "samples": 2}
    assert r["api"]["samples"] == 1


def test_parse_db_totals_and_top():
    text = "10|5.5|0.55|SELECT * FROM scores\n3|1.5|0.5|INSERT INTO x VALUES ($1)\nbroken line\n"
    d = b.parse_db(text, top=1)
    assert d["calls"] == 13 and d["total_ms"] == 7.0
    assert d["top"] == [{"calls": 10, "total_ms": 5.5, "mean_ms": 0.55, "query": "SELECT * FROM scores"}]
    assert b.parse_db(None) is None


def test_render_has_row_per_step_and_service():
    step = lambda n: {  # noqa: E731
        "users": n,
        "arrive": {"http": b.http_summary([{"g": "api", "status": 200, "ms": 5.0, "bytes": 10}]),
                   "page_ms": b.ms_stats([100.0, 200.0]), "bytes_per_user": 2_000_000, "requests_per_user": 40, "spread_s": 10},
        "hold": {"http": {}, "seconds": 120,
                 "room": {"clients": min(n, 30), "connected_at_end": min(n, 30), "latency_ms": {"p50": 3.0, "p95": 9.0},
                          "snapshots": {"ratio": 0.0}},
                 "refusals": {"refused": max(0, n - 30), "accepted": 0, "p50": 4.0, "p95": 8.0}},
        "resources": {"arrive": {"caddy": {"cpu_avg": 50.0, "cpu_max": 90.0, "mem_avg": 30.0, "mem_max": 40.0}}, "hold": {}},
        "db": {"calls": 12, "total_ms": 3.5, "top": []}, "generator_cores": 0.8}
    text = b.render({"started_utc": "2026-11-25T00:00:00Z", "commit": "abc1234", "cores": 2, "mem_total_mib": 3900,
                     "idle": {"caddy": {"cpu_avg": 0.1, "cpu_max": 0.2, "mem_avg": 20.0, "mem_max": 21.0}},
                     "steps": [step(10), step(100)]})
    assert "| 항목 | 10명 | 100명 |" in text
    assert "| 정원 밖 거절 (거절 / 붙어 버림) | 0 / 0 | 70 / 0 |" in text
    assert "| caddy | 0.1/0.2% · 21 | 50/90% · 40 | 50/90% · 40 |" in text
    assert "| 입장 1명이 받는 양 (MB) | 2 | 2 |" in text
    assert "| 지정 파일 전체 받기 완료 p50 / p95 (ms) | 100 / 200 | 100 / 200 |" in text  # '첫 화면'이라 부르지 않음
    assert "첫 화면" not in text and "입장 끝까지" not in text


def test_render_radio_and_connection_rows():
    def step(n, radio):
        s = {"users": n,
             "arrive": {"http": {}, "page_ms": b.ms_stats([100.0]), "bytes_per_user": 1_000_000, "requests_per_user": 41,
                        "spread_s": 10, "conns_per_user": 5.5, "conns_max": 6},
             "hold": {"http": {}, "seconds": 120, "room": {"clients": n, "connected_at_end": n, "latency_ms": {"p50": 1.0, "p95": 2.0},
                                                         "snapshots": {"ratio": 0.0}},
                      "refusals": {"refused": 0, "accepted": 0, "p50": None, "p95": None}},
             "resources": {"arrive": {}, "hold": {}}, "db": None, "generator_cores": 0.1}
        if radio:
            s["radio"] = {"n": n, "errors": 0, "ttfb_ms": b.ms_stats([3.0]), "start_ms": b.ms_stats([9.0]),
                          "full_ms": b.ms_stats([400.0]), "bytes_per_listener": 2_500_000}
            s["resources"]["radio"] = {"web": {"cpu_avg": 10.0, "cpu_max": 20.0, "mem_avg": 30.0, "mem_max": 40.0}}
        return s
    text = b.render({"started_utc": "x", "steps": [step(10, True), step(30, False)]})
    assert "| 입장 연결 수 / 1명 (평균 · 최대) | 5.5 · 6 | 5.5 · 6 |" in text
    assert "| 소리 시작 근사(앞 64 KB) p50 / p95 (ms) | 9 / 9 | — |" in text
    assert "| 1명이 받는 양 (MB) | 2.5 | — |" in text
    assert "### 서비스별 자원 — 라디오" in text and "| web | — | 10/20% · 40 | — |" in text
    # #343 결과 json(라디오·연결 수 없음)도 그대로 표가 됨
    old = step(10, False)
    del old["arrive"]["conns_per_user"], old["arrive"]["conns_max"]
    old_text = b.render({"started_utc": "x", "steps": [old]})
    assert "라디오" not in old_text and "연결 수" not in old_text


def test_fresh_seconds_rules():
    assert b.fresh_seconds("public, max-age=31536000, immutable") == 31536000
    assert b.fresh_seconds("max-age=0") == 0
    assert b.fresh_seconds("no-cache, max-age=600") == 0  # no-cache면 늘 서버에 물음
    assert b.fresh_seconds("no-store") == 0 and b.fresh_seconds("") == 0 and b.fresh_seconds("public") == 0


def test_revisit_plan_cached_conditional_or_full():
    first = {
        "/assets/app-1a2b.js": {":status": 200, "cache-control": "public, max-age=31536000, immutable", "etag": '"a"'},
        "/sky/m.jpg": {":status": 200, "etag": '"e"', "last-modified": "Wed, 25 Nov 2026 00:00:00 GMT"},
        "/api/forecast": {":status": 200},
        "/images/sky/comets.json": {":status": 404, "cache-control": "max-age=60"},
        "/oops/wait": {":status": 200, "cache-control": "No-Store", "etag": '"w"', "last-modified": "Wed, 25 Nov 2026 00:00:00 GMT"},
    }
    plan = b.revisit_plan(first)
    assert plan["/assets/app-1a2b.js"] is None  # 캐시에서: 요청하지 않음
    assert plan["/sky/m.jpg"] == {"If-None-Match": '"e"', "If-Modified-Since": "Wed, 25 Nov 2026 00:00:00 GMT"}
    assert plan["/api/forecast"] == {}  # 검증할 머리글이 없으면 그냥 다시 받음
    assert plan["/images/sky/comets.json"] == {}  # 처음에 못 받은 것은 캐시에 없음
    assert plan["/oops/wait"] == {}  # no-store는 저장하지 않으므로 ETag가 있어도 조건부 요청 안 함


def test_revisit_plan_fresh_until_max_age_counting_age_header():
    """신선함 = max-age > (받을 때 Age + 받은 뒤 지난 시간). 만료되면 검증자로 조건부, 검증자가 없으면 그냥 다시 받음"""
    first = {
        "/a.js": {":status": 200, "cache-control": "max-age=60", "etag": '"a"', ":received": 1000.0},
        "/b.js": {":status": 200, "cache-control": "max-age=60", "etag": '"b"', "age": "50", ":received": 1000.0},
        "/c.js": {":status": 200, "cache-control": "max-age=60", ":received": 1000.0},
        "/d.js": {":status": 200, "cache-control": "max-age=60", "etag": '"d"', "age": "x", ":received": 1000.0},
    }
    before = b.revisit_plan(first, now=1059.0)  # 받은 뒤 59초: 나이 59 < 60
    assert before["/a.js"] is None and before["/c.js"] is None and before["/d.js"] is None  # Age가 숫자가 아니면 0
    assert before["/b.js"] == {"If-None-Match": '"b"'}  # Age 50 + 59초 = 109 ≥ 60 → 만료
    after = b.revisit_plan(first, now=1060.0)  # 나이 60 = max-age → 만료(신선하려면 나이 < max-age)
    assert after["/a.js"] == {"If-None-Match": '"a"'} and after["/d.js"] == {"If-None-Match": '"d"'}
    assert after["/c.js"] == {}  # 만료됐는데 물을 검증자가 없음
    year = {"/assets/x-1a2b3c4d.js": {":status": 200, "cache-control": "public, max-age=31536000, immutable", ":received": 0.0}}
    assert b.revisit_plan(year, now=3600.0)["/assets/x-1a2b3c4d.js"] is None  # 1년 파일은 측정 한 번(1시간) 안에 만료 안 됨


def test_first_headers_records_received_time():
    s = _Srv(etag='"v1"', cache=lambda p: "max-age=60")
    try:
        t0 = time.monotonic()
        first = b.first_headers(s.base, ["/sky/m.jpg"])
        assert t0 <= first["/sky/m.jpg"][":received"] <= time.monotonic()
        assert b.revisit_plan(first)["/sky/m.jpg"] is None  # 방금 받음: 신선
    finally:
        s.stop()


def test_valid_304_only_for_conditional():
    assert b.valid("/sky/m.jpg", 304, b"", conditional=True)
    assert not b.valid("/sky/m.jpg", 304, b"")  # 조건 없이 304는 비정상


def test_revisit_skips_cached_and_gets_304():
    s = _Srv(etag='"v1"', cache=lambda p: "public, max-age=31536000, immutable" if p.startswith("/assets/") else None)
    try:
        paths = ["/", "/assets/app-1a2b.js", "/assets/app-3c4d.css", "/sky/m.jpg", "/sky/n.jpg"]
        plan = b.revisit_plan(b.first_headers(s.base, paths))
        s.asked.clear()
        hits, took, _ = b.arrive(s.base, paths, 2, 0.0, plan)
        assert sorted(p for p, _ in s.asked) == sorted(["/", "/sky/m.jpg", "/sky/n.jpg"] * 2)  # 해시 붙은 것은 묻지도 않음
        assert all(inm == '"v1"' for _, inm in s.asked)  # 나머지는 조건부
        assert all(h["status"] == 304 and h["ok"] and h["bytes"] == 0 for h in hits)
        r = b.revisit_summary(hits, took, 2, plan, paths)
        assert r["requests_per_user"] == 3 and r["cached_per_user"] == 2 and r["not_modified_per_user"] == 3
        assert r["bytes_per_user"] == 0 and r["bad"] == 0
    finally:
        s.stop()


def test_render_revisit_rows():
    step = {"users": 10,
            "arrive": {"http": {}, "page_ms": b.ms_stats([100.0]), "bytes_per_user": 1_000_000, "requests_per_user": 41, "spread_s": 10},
            "hold": {"http": {}, "seconds": 120, "room": {"clients": 10, "connected_at_end": 10, "latency_ms": {"p50": 1.0, "p95": 2.0},
                                                        "snapshots": {"ratio": 0.0}},
                     "refusals": {"refused": 0, "accepted": 0, "p50": None, "p95": None}},
            "revisit": {"page_ms": b.ms_stats([40.0]), "http": {}, "requests_per_user": 12.0, "bytes_per_user": 250_000,
                        "cached_per_user": 29, "not_modified_per_user": 11.0, "bad": 0},
            "resources": {"arrive": {}, "hold": {}, "revisit": {"web": {"cpu_avg": 1.0, "cpu_max": 2.0, "mem_avg": 3.0, "mem_max": 4.0}}},
            "db": None, "generator_cores": 0.1}
    text = b.render({"started_utc": "x", "steps": [step]})
    assert "| 캐시에서(요청 안 함) / 304 / 1명 | 29 / 11 |" in text
    assert "| 1명이 받는 양 (MB) | 0.25 |" in text and "### 서비스별 자원 — 다시 옴" in text
    del step["revisit"]
    assert "다시 옴" not in b.render({"started_utc": "x", "steps": [step]})  # 예전 결과 json도 그대로 표가 됨
