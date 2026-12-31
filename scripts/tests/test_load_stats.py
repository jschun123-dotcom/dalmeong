"""부하 시험 숫자 계산 계약 (#34, docs/contracts-1A.md 7절). 기대값은 규칙에서 계산한다."""
import pytest

from scripts.load import stats


# ---- 놓친 스냅샷: 연결 구간마다 (마지막 − 첫 + 1) − 받은 개수 ----
def test_계약_예시_seq_10_11_13이면_놓친_1개():
    assert stats.missed([[10, 11, 13]]) == {"expected": 4, "received": 3, "missed": 1, "ratio": 0.25}


def test_빠짐_없으면_0():
    assert stats.missed([[0, 1, 2, 3]])["missed"] == 0


def test_seq가_줄면_서버_재시작_새_구간():
    # 5,6,8 (놓침 1) | 재시작 0,1,2 (놓침 0) — 재시작 사이를 놓친 것으로 세지 않음
    m = stats.missed([[5, 6, 8, 0, 1, 2]])
    assert (m["expected"], m["received"], m["missed"]) == (4 + 3, 6, 1)


def test_끊겼다_다시_붙은_사이는_놓친_것이_아님():
    # 첫 연결 0~4, 재접속 뒤 20~24: 구간이 따로라 5~19는 세지 않음(재접속 시간으로 따로 잰다)
    assert stats.missed([[0, 1, 2, 3, 4], [20, 21, 22, 23, 24]])["missed"] == 0


def test_같은_seq가_두_번_와도_한_번만():
    assert stats.missed([[1, 2, 2, 3]]) == {"expected": 3, "received": 3, "missed": 0, "ratio": 0.0}


def test_받은_것이_없으면_비율_0():
    assert stats.missed([[], []])["expected"] == 0
    assert stats.missed([])["ratio"] == 0.0


# ---- 백분위(가장 가까운 순위) ----
def test_백분위_1부터_100():
    v = list(range(1, 101))
    assert (stats.percentile(v, 50), stats.percentile(v, 95), stats.percentile(v, 99), stats.percentile(v, 100)) == (50, 95, 99, 100)


def test_백분위_순서와_상관없음_하나뿐이면_그_값():
    assert stats.percentile([30, 10, 20], 50) == 20
    assert stats.percentile([7], 99) == 7
    assert stats.percentile([], 95) is None


@pytest.mark.parametrize("q", [0, -1, 101])
def test_백분위_범위_밖은_오류(q):
    with pytest.raises(ValueError):
        stats.percentile([1, 2], q)


# ---- 시계 차이와 지연 ----
def test_시계_차이는_RTT가_가장_짧은_ping으로():
    # 서버 시계가 내 것보다 1000 ms 앞섬. 짧은 ping(RTT 20): 0 → 서버 1010 → 20, 긴 ping(RTT 200)은 버림
    pings = [(0, 1010, 20), (100, 1300, 300)]
    assert stats.clock_offset(pings) == 1000
    assert stats.clock_offset([]) is None


def test_방송_지연은_받은_시각_더하기_차이_빼기_ts():
    # 내 시각 50에 받음, 차이 +1000 → 서버 시각 1050, 보낸 ts 1020 → 30 ms
    assert stats.latencies([(50, 1020), (150, 1100)], 1000) == [30, 50]


# ---- 스냅샷 간격 100 ± 20 ms ----
def test_간격_경계():
    # 간격 100(안), 120(경계 안), 121(밖), 79(밖) → 밖 2/4
    assert stats.late_interval_ratio([0, 100, 220, 341, 420]) == 0.5
    assert stats.late_interval_ratio([0]) == 0.0


# ---- 요약과 합격 줄 ----
def _client(seqs, base_ts=0, recv_delay=30, offset=1000, connected=True, disconnects=(), reconnects=()):
    conn = [{"seq": s, "ts": base_ts + s * 100, "t": base_ts + s * 100 + recv_delay - offset} for s in seqs]
    return {"connected": connected, "refused": None, "connections": [conn], "pings": [(0, offset + 10, 20)],
            "disconnects": list(disconnects), "reconnects_s": list(reconnects)}


def test_요약_숫자():
    s = stats.summarize([_client(range(10)), _client([0, 1, 3])])
    assert s["clients"] == 2 and s["connected_at_end"] == 2
    assert s["latency_ms"]["p95"] == 30  # 모두 30 ms 늦게 받음
    assert s["snapshots"]["missed"] == 1
    assert s["late_interval_ratio"] == 0.5  # 둘째 접속: 간격 100, 200 → 밖 1/2
    assert s["rtt_ms"]["p50"] == 20


def test_합격_전원_통과():
    rows = stats.judge(stats.summarize([_client(range(200)) for _ in range(3)]))
    assert [r["ok"] for r in rows] == [True, True, True]


def test_지연_p95가_기준과_같으면_불합격():
    s = stats.summarize([_client(range(200), recv_delay=200)])
    row = next(r for r in stats.judge(s) if "지연" in r["name"])
    assert (row["value"], row["ok"]) == (200, False)


def test_놓친_비율_1퍼센트면_불합격_미만이면_합격():
    one_pct = list(range(100))
    one_pct.remove(50)  # 100개 중 1개 놓침 = 0.01
    row = lambda s: next(r for r in stats.judge(s) if "놓친" in r["name"])  # noqa: E731
    assert row(stats.summarize([_client(one_pct)]))["ok"] is False
    under = list(range(200))
    under.remove(50)  # 200개 중 1개 = 0.005
    assert row(stats.summarize([_client(under)]))["ok"] is True


def test_못_잰_값은_불합격():
    rows = stats.judge(stats.summarize([{"connected": False, "connections": []}]))
    assert not any(r["ok"] for r in rows)


def test_끊김이_있으면_재접속_줄이_생김_15초_경계():
    ok = stats.judge(stats.summarize([_client(range(200), disconnects=["transport close"], reconnects=[15.0])]))
    names = {r["name"]: r for r in ok}
    assert names["끊긴 뒤 모두 다시 붙음"]["ok"] and names["가장 긴 재접속 (초)"]["ok"]
    late = stats.judge(stats.summarize([_client(range(200), disconnects=["x"], reconnects=[15.01])]))
    assert next(r for r in late if "재접속" in r["name"])["ok"] is False


def test_끊긴_뒤_못_돌아오면_불합격():
    s = stats.summarize([_client(range(200), connected=False, disconnects=["transport close"])])
    assert s["never_back"] == 1
    assert next(r for r in stats.judge(s) if r["name"] == "끊긴 뒤 모두 다시 붙음")["ok"] is False


@pytest.mark.parametrize("overflow, ok", [
    ({"refused": True, "message": "room full"}, True),
    ({"refused": True, "message": "Connection error"}, False),  # 다른 이유로 거절된 것은 상한 확인이 아님
    ({"refused": False, "message": "붙어 버림"}, False),
])
def test_상한_넘는_접속(overflow, ok):
    rows = stats.judge(stats.summarize([_client(range(200))]), overflow=overflow)
    assert rows[-1]["name"] == "상한 넘는 접속 거절" and rows[-1]["ok"] is ok


def test_상한_확인을_건너뛰면_줄이_없음():
    rows = stats.judge(stats.summarize([_client(range(200))]), overflow={"skipped": True})
    assert all(r["name"] != "상한 넘는 접속 거절" for r in rows)


# ---- docker stats 글자 ----
def test_크기_글자():
    assert stats.parse_size("123.4MiB") == pytest.approx(123.4 * 2**20)
    assert stats.parse_size("1.5GB") == 1.5e9
    assert stats.parse_size("0B") == 0
    with pytest.raises(ValueError):
        stats.parse_size("12 parsecs")


def test_docker_stats_줄():
    rows = [{"Name": "dalmeong-room-1", "CPUPerc": "12.50%", "MemUsage": "64MiB / 1GiB", "MemPerc": "6.25%"}]
    assert stats.docker_stats(rows) == {"dalmeong-room-1": {"cpu_pct": 12.5, "mem_mib": 64.0, "mem_pct": 6.25, "limit_mib": 1024.0}}


# ---- 서버 자원(Prometheus 구간) ----
def _prom(*values):
    return {"status": "success", "data": {"result": [{"values": [[i * 15, str(v)] for i, v in enumerate(values)]}]}}


def test_prometheus_구간_최소_최대():
    assert stats.prom_range(_prom(3, 1, 2)) == {"min": 1.0, "max": 3.0, "n": 3}
    assert stats.prom_range(_prom("NaN", 5)) == {"min": 5.0, "max": 5.0, "n": 1}  # NaN은 뺌


@pytest.mark.parametrize("resp", [{}, {"status": "error"}, _prom(), None])
def test_prometheus_값이_없거나_실패면_None(resp):
    assert stats.prom_range(resp) is None


def test_서버_요약():
    gib = 2**30
    s = stats.server_summary(
        {"mem_avail": _prom(0.6 * gib, 0.5 * gib), "mem_total": _prom(2 * gib), "cpu_busy": _prom(10, 42.25), "room_clients": _prom(0, 30)},
        [],
    )
    assert s == {"mem_avail_min_mib": 512, "mem_avail_min_pct": 25.0, "cpu_busy_max_pct": 42.2, "room_clients_max": 30, "containers_after": {}}


def test_서버_요약_못_읽으면_None():
    s = stats.server_summary({}, [])
    assert s["mem_avail_min_mib"] is None and s["cpu_busy_max_pct"] is None
