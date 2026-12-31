"""수집한 값을 DB에 쌓는다 (이슈 #19). 표는 #15(0001)와 0002_collector_runs.

- 관측값: 같은 (kind, 위성, 시각)은 이미 있으면 넣지 않는다(파일이 24시간 겹쳐 오므로).
- 정답: 덮어쓰지 않고 개정 이력으로(ARCH 4-2, db.labels.add_label).
  같은 블록·상태·출처의 **가장 최근 값과 Kp가 같으면** 새 개정이 아니므로 쌓지 않는다.
  값이 바뀌었을 때만 새 행을 쌓고, source_ref에는 그 값을 처음 본 파일의 판(Last-Modified/ETag)을 적는다.
  (파일은 몇 분마다 새 판이 나오지만 대부분의 블록 값은 그대로라, 판마다 쌓으면 같은 값이 수백 번 쌓인다.)
- 수집 기록: 한 회차에 한 행 `collector_runs(finished_at, ok, detail)` (contracts-1A 8절).
"""

from __future__ import annotations

from datetime import datetime

from collector.obs.sources import KpValue, Observation
from db import dialect
from db.labels import add_label


def save_observations(conn, rows: list[Observation], fetched_at: datetime) -> int:
    """새로 넣은 행 수를 돌려준다. 한 트랜잭션."""
    cur = conn.cursor()
    sql = dialect.q(conn, "INSERT INTO observations"
                          " (kind, satellite, observed_at, active, speed_kms, density_cc, bz_gsm_nt, bt_nt, fetched_at)"
                          " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
                          " ON CONFLICT (kind, satellite, observed_at) DO NOTHING")
    added = 0
    try:
        for r in rows:
            cur.execute(sql, (r.kind, r.satellite, dialect.ts(conn, r.observed_at), True,
                              r.speed_kms, r.density_cc, r.bz_gsm_nt, r.bt_nt, dialect.ts(conn, fetched_at)))
            added += cur.rowcount
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    return added


def _latest_kp(conn, v: KpValue) -> float | None:
    cur = conn.cursor()
    cur.execute(
        dialect.q(conn, "SELECT kp FROM labels WHERE block_start = ? AND status = ? AND source = ?"
                        " ORDER BY id DESC LIMIT 1"),
        (dialect.ts(conn, v.block_start), v.status, v.source),
    )
    r = cur.fetchone()
    return None if r is None else float(r[0])


def save_labels(conn, values: list[KpValue], source_ref: str, received_at: datetime) -> int:
    """값이 바뀐(또는 처음 온) 블록만 개정으로 쌓고, 쌓은 수를 돌려준다."""
    added = 0
    for v in values:
        if _latest_kp(conn, v) == v.kp:
            continue
        if add_label(conn, v.block_start, v.status, v.source, source_ref, v.kp, received_at) is not None:
            added += 1
    return added


def record_run(conn, finished_at: datetime, ok: bool, detail: str) -> None:
    cur = conn.cursor()
    cur.execute(
        dialect.q(conn, "INSERT INTO collector_runs (finished_at, ok, detail) VALUES (?, ?, ?)"),
        (dialect.ts(conn, finished_at), ok, detail),
    )
    conn.commit()
