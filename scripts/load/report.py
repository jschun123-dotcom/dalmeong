"""부하 시험 결과 한 장(#34): room_load.py 결과 JSON + 서버 자원(load_server_stats.sh가 받은 것) → 마크다운 표.

사용: uv run python -m scripts.load.report <load.json> [<서버 폴더>]  → 표를 출력, 합격 기준이 안 맞으면 종료 코드 1
"""
from __future__ import annotations

import json
import sys
from pathlib import Path

from scripts.load import stats
from scripts.load.room_load import table


def read_server(folder: Path) -> dict | None:
    if not folder.is_dir():
        return None
    prom = {}
    for p in folder.glob("prom_*.json"):
        try:
            prom[p.stem.removeprefix("prom_")] = json.loads(p.read_text(encoding="utf-8"))
        except json.JSONDecodeError:
            prom[p.stem.removeprefix("prom_")] = {}
    dock = folder / "docker_stats.jsonl"
    rows = [json.loads(line) for line in dock.read_text(encoding="utf-8").splitlines() if line.strip()] if dock.exists() else []
    return stats.server_summary(prom, rows)


def render(load: dict, server: dict | None) -> str:
    s = load["summary"]
    lat, rtt, snap = s["latency_ms"], s["rtt_ms"], s["snapshots"]
    out = [
        f'## room 부하 시험 — {load["label"]} ({load["started_utc"]} ~ {load["ended_utc"]})',
        f'가짜 접속 {load["clients"]}명 · 유지 {load["duration_s"]:g}초 · 재접속 대기 최대 {load["reconnect_delay_max_s"]:g}초(시험용, 화면은 10초)',
        "",
        table(load["rows"]),
        "",
        "| 숫자 | p50 | p95 | p99 | 최대 | 개수 |",
        "|---|---|---|---|---|---|",
        f'| 방송 지연 ms | {lat["p50"]} | {lat["p95"]} | {lat["p99"]} | {lat["max"]} | {lat["n"]} |',
        f'| ping RTT ms | {rtt["p50"]} | {rtt["p95"]} | {rtt["p99"]} | {rtt["max"]} | {rtt["n"]} |',
        "",
        f'스냅샷 {snap["received"]}/{snap["expected"]} 받음(놓침 {snap["missed"]}) · 간격 100±20 ms 밖 최대 {s["late_interval_ratio"]:.1%}'
        f' · 끊김 {s["disconnects"]} · 재접속 {s["reconnects"]}(최대 {s["max_reconnect_s"]}초) · 못 돌아옴 {s["never_back"]}',
    ]
    if load.get("overflow"):
        out.append(f'상한 확인: {load["overflow"]}')
    if server is None:
        out += ["", "서버 자원: 읽지 못함"]
    else:
        out += ["", "| 서버 자원(시험 동안, Prometheus 30초 간격) | 값 |", "|---|---|",
                f'| 메모리 여유 가장 적을 때 | {server["mem_avail_min_mib"]} MiB ({server["mem_avail_min_pct"]}%) |',
                f'| CPU 가장 높을 때 | {server["cpu_busy_max_pct"]}% |',
                f'| room 접속 수 최대 | {server["room_clients_max"]} |']
        if server["containers_after"]:
            out += ["", "| 컨테이너(끝난 뒤) | CPU % | 메모리 MiB | 한도 대비 % |", "|---|---|---|---|"]
            out += [f'| {n} | {c["cpu_pct"]} | {c["mem_mib"]} | {c["mem_pct"]} |' for n, c in sorted(server["containers_after"].items())]
    return "\n".join(out)


def main(argv: list[str] | None = None) -> int:
    argv = sys.argv[1:] if argv is None else argv
    load = json.loads(Path(argv[0]).read_text(encoding="utf-8"))
    server = read_server(Path(argv[1])) if len(argv) > 1 else None
    print(render(load, server))
    return 0 if load["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
