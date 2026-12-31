"""부하 시험 숫자 계산 (#34). 소켓 없이 시험할 수 있게 계산만 모음 — 접속은 room_load.py.

기준: docs/contracts-1A.md 7절(결정 006)
- 방송 지연 = 받은 시각 + 시계 차이 − ts_ms → p50/p95/p99
- 놓친 스냅샷 = 연결 구간마다 (마지막 seq − 첫 seq + 1) − 받은 개수. seq가 줄면 서버 재시작 → 새 구간
- 스냅샷 간격(ts_ms 차이)이 100 ± 20 ms 밖인 비율 = 서버가 밀렸는지
- RTT는 ping ack로 따로(시계 차이 영향 없음)
합격 기준 값은 제안일 뿐 — 확정은 사람(#34).
"""
from __future__ import annotations

import math
import re

SNAPSHOT_MS = 100
SNAPSHOT_SLACK_MS = 20

# 제안 기준(#34 본문 예시·계약 7절 후보). 사람이 정하면 이 값만 바꾼다
DEFAULT_CRITERIA = {
    "p95_latency_ms": 200.0,  # 방송 지연 p95 미만
    "missed_ratio": 0.01,  # 놓친 스냅샷 비율 미만
    "max_reconnect_s": 15.0,  # 끊긴 뒤 다시 붙기까지 가장 긴 시간 이하(배포·재시작 중)
}


def percentile(values: list[float], q: float) -> float | None:
    """가장 가까운 순위(nearest-rank): 정렬해서 ceil(q/100 × n)번째. 값이 없으면 None."""
    if not values:
        return None
    if not 0 < q <= 100:
        raise ValueError("q는 0 초과 100 이하")
    s = sorted(values)
    return s[max(1, math.ceil(q / 100 * len(s))) - 1]


def split_restarts(seqs: list[int]) -> list[list[int]]:
    """한 연결에서 받은 seq를 서버 재시작(seq가 줄어듦) 기준으로 나눈다. 같은 seq가 다시 오면 한 번만 센다."""
    parts: list[list[int]] = []
    for s in seqs:
        if not parts or s < parts[-1][-1]:
            parts.append([s])
        elif s != parts[-1][-1]:
            parts[-1].append(s)
    return parts


def missed(connections: list[list[int]]) -> dict:
    """connections = 연결 구간마다 받은 seq 목록. 끊겨 있던 동안의 seq는 놓친 것으로 세지 않는다(재접속 시간으로 따로)."""
    expected = got = 0
    for seqs in connections:
        for part in split_restarts(seqs):
            expected += part[-1] - part[0] + 1
            got += len(part)
    return {"expected": expected, "received": got, "missed": expected - got, "ratio": (expected - got) / expected if expected else 0.0}


def clock_offset(pings: list[tuple[float, float, float]]) -> float | None:
    """pings = (보낸 내 시각 ms, ack의 server_ms, 받은 내 시각 ms). RTT가 가장 짧은 것으로 offset ≈ server_ms − (t0 + RTT/2).
    내 시각 + offset = 서버 시각."""
    if not pings:
        return None
    t0, srv, t1 = min(pings, key=lambda p: p[2] - p[0])
    return srv - (t0 + (t1 - t0) / 2)


def latencies(recv: list[tuple[float, int]], offset: float) -> list[float]:
    """recv = (받은 내 시각 ms, ts_ms) → 방송 지연 ms 목록"""
    return [t + offset - ts for t, ts in recv]


def late_interval_ratio(ts_list: list[int]) -> float:
    """한 구간 안 연속 스냅샷의 ts_ms 간격이 100 ± 20 ms 밖인 비율(간격이 없으면 0)"""
    gaps = [b - a for a, b in zip(ts_list, ts_list[1:])]
    if not gaps:
        return 0.0
    return sum(abs(g - SNAPSHOT_MS) > SNAPSHOT_SLACK_MS for g in gaps) / len(gaps)


def _ms_stats(values: list[float]) -> dict:
    r = lambda v: None if v is None else round(v, 1)  # noqa: E731
    return {"n": len(values), "p50": r(percentile(values, 50)), "p95": r(percentile(values, 95)),
            "p99": r(percentile(values, 99)), "max": r(max(values) if values else None)}


def summarize(clients: list[dict]) -> dict:
    """clients = room_load.py가 모은 가짜 접속마다의 기록:
    {connected: bool(끝날 때), refused: str|None, connections: [[{t, seq, ts}…], …], pings: [(t0, srv, t1)…],
     reconnects_s: [초…], disconnects: [이유…]}
    시계 차이는 가짜 접속마다 따로 잰다(같은 기계라도 ping 시점이 달라 오차를 줄이려고)."""
    lat: list[float] = []
    rtt: list[float] = []
    seq_lists: list[list[int]] = []
    late: list[float] = []
    reconnects: list[float] = []
    for c in clients:
        off = clock_offset(c.get("pings", []))
        rtt += [t1 - t0 for t0, _, t1 in c.get("pings", [])]
        for conn in c.get("connections", []):
            seq_lists.append([r["seq"] for r in conn])
            if off is not None:
                lat += latencies([(r["t"], r["ts"]) for r in conn], off)
            for part_ts in _ts_parts(conn):
                late.append(late_interval_ratio(part_ts))
        reconnects += c.get("reconnects_s", [])
    return {
        "clients": len(clients),
        "connected_at_end": sum(bool(c.get("connected")) for c in clients),
        "refused": sum(bool(c.get("refused")) for c in clients),
        "latency_ms": _ms_stats(lat),
        "rtt_ms": _ms_stats(rtt),
        "snapshots": missed(seq_lists),
        "late_interval_ratio": round(max(late), 4) if late else 0.0,
        "disconnects": sum(len(c.get("disconnects", [])) for c in clients),
        "reconnects": len(reconnects),
        "max_reconnect_s": round(max(reconnects), 2) if reconnects else None,
        "never_back": sum(1 for c in clients if c.get("disconnects") and not c.get("connected")),
    }


def _ts_parts(conn: list[dict]) -> list[list[int]]:
    parts: list[list[int]] = []
    last = None
    for r in conn:
        if last is None or r["seq"] < last:
            parts.append([])
        if r["seq"] != last:
            parts[-1].append(r["ts"])
        last = r["seq"]
    return parts


def judge(summary: dict, criteria: dict | None = None, overflow: dict | None = None) -> list[dict]:
    """합격 줄 목록 [{name, ok, value, limit}]. 값이 없으면(잴 수 없었으면) 불합격으로 본다."""
    c = {**DEFAULT_CRITERIA, **(criteria or {})}
    p95 = summary["latency_ms"]["p95"]
    rows = [
        {"name": "모두 접속(끝날 때)", "ok": summary["connected_at_end"] == summary["clients"],
         "value": f'{summary["connected_at_end"]}/{summary["clients"]}', "limit": "전원"},
        {"name": "방송 지연 p95 (ms)", "ok": p95 is not None and p95 < c["p95_latency_ms"], "value": p95, "limit": f'< {c["p95_latency_ms"]:g}'},
        {"name": "놓친 스냅샷 비율", "ok": summary["snapshots"]["expected"] > 0 and summary["snapshots"]["ratio"] < c["missed_ratio"],
         "value": round(summary["snapshots"]["ratio"], 4), "limit": f'< {c["missed_ratio"]:g}'},
    ]
    if summary["reconnects"] or summary["disconnects"]:
        mr = summary["max_reconnect_s"]
        rows.append({"name": "끊긴 뒤 모두 다시 붙음", "ok": summary["never_back"] == 0, "value": summary["never_back"], "limit": "0"})
        rows.append({"name": "가장 긴 재접속 (초)", "ok": mr is not None and mr <= c["max_reconnect_s"], "value": mr, "limit": f'≤ {c["max_reconnect_s"]:g}'})
    if overflow is not None and not overflow.get("skipped"):
        rows.append({"name": "상한 넘는 접속 거절", "ok": bool(overflow.get("refused")) and "room full" in str(overflow.get("message", "")),
                     "value": overflow.get("message"), "limit": "room full"})
    return rows


_SIZE = re.compile(r"^\s*([\d.]+)\s*([KMGT]?i?B)\s*$")
_UNIT = {"B": 1, "KB": 1e3, "MB": 1e6, "GB": 1e9, "TB": 1e12, "KiB": 2**10, "MiB": 2**20, "GiB": 2**30, "TiB": 2**40}


def parse_size(text: str) -> float:
    """docker stats 크기 글자 → 바이트. 예) '123.4MiB' → 129394278.4, '1.5GB' → 1.5e9"""
    m = _SIZE.match(text)
    if not m or m.group(2) not in _UNIT:
        raise ValueError(f"크기 글자가 이상함: {text!r}")
    return float(m.group(1)) * _UNIT[m.group(2)]


def docker_stats(rows: list[dict]) -> dict:
    """`docker stats --no-stream --format '{{json .}}'` 줄들 → 컨테이너 이름마다 CPU %·메모리(MiB)·한도 대비 %."""
    out = {}
    for r in rows:
        used, limit = (s.strip() for s in r["MemUsage"].split("/"))
        out[r["Name"]] = {"cpu_pct": float(r["CPUPerc"].rstrip("%")), "mem_mib": round(parse_size(used) / 2**20, 1),
                          "mem_pct": float(r["MemPerc"].rstrip("%")), "limit_mib": round(parse_size(limit) / 2**20, 1)}
    return out


def prom_range(resp: dict) -> dict | None:
    """Prometheus query_range 응답 → 모든 시계열 값의 {min, max, n}. 값이 없거나 실패 응답이면 None."""
    if not isinstance(resp, dict) or resp.get("status") != "success":
        return None
    vals = [float(v) for series in resp.get("data", {}).get("result", []) for _, v in series.get("values", [])]
    vals = [v for v in vals if math.isfinite(v)]
    return {"min": min(vals), "max": max(vals), "n": len(vals)} if vals else None


def server_summary(prom: dict[str, dict], docker_rows: list[dict]) -> dict:
    """서버 자원 요약: 메모리 여유 가장 적을 때(MiB·%), CPU 가장 높을 때(%), room 접속 수 최대, 끝난 뒤 컨테이너별."""
    avail, total = prom_range(prom.get("mem_avail", {})), prom_range(prom.get("mem_total", {}))
    cpu, clients = prom_range(prom.get("cpu_busy", {})), prom_range(prom.get("room_clients", {}))
    return {
        "mem_avail_min_mib": round(avail["min"] / 2**20) if avail else None,
        "mem_avail_min_pct": round(100 * avail["min"] / total["max"], 1) if avail and total else None,
        "cpu_busy_max_pct": round(cpu["max"], 1) if cpu else None,
        "room_clients_max": int(clients["max"]) if clients else None,
        "containers_after": docker_stats(docker_rows),
    }
