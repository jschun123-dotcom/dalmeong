"""api가 DB에서 읽는 것 (읽기만 한다). 연결은 요청마다 열고 닫는다(ARCH 10: 연결 작게).

- 선택 예보 P와 "블록 t의 입력 부족 기록": predictions 표 (#15, contracts-1A 3절)
- 마지막 수집 성공 시각: collector_runs 표 — **#19가 마이그레이션으로 추가**한다(사람 결정, 이슈 #18).
  api가 기대하는 모양: `collector_runs(id, finished_at TIMESTAMPTZ NOT NULL, ok BOOLEAN NOT NULL, ...)`,
  회차마다 한 행, 성공이면 ok=TRUE. 표가 아직 없으면 "기록 없음"으로 본다.
"""

from __future__ import annotations

import contextlib
import logging
import os
import sqlite3
from datetime import datetime, timedelta

from api import observatory as obs
from api.forecast import Issued
from db import dialect
from db.migrate import connect

log = logging.getLogger(__name__)


class NoDatabase(RuntimeError):
    pass


@contextlib.contextmanager
def connection(url: str | None):
    if not url:
        raise NoDatabase("DATABASE_URL이 없음")
    conn = connect(url)
    try:
        yield conn
    finally:
        conn.close()


def database_url() -> str | None:
    return os.environ.get("DATABASE_URL") or None


def latest_issued(conn, now: datetime) -> Issued | None:
    """target_start ≤ now인 발행 예보 중 target_start 큰 것 → issued_at 큰 것 → id 큰 것."""
    cur = conn.cursor()
    cur.execute(
        dialect.q(conn, "SELECT id, target_start, issued_at, kp, model_version FROM predictions"
                        " WHERE status = 'issued' AND target_start <= ?"
                        " ORDER BY target_start DESC, issued_at DESC, id DESC LIMIT 1"),
        (dialect.ts(conn, now),),
    )
    r = cur.fetchone()
    if r is None:
        return None
    return Issued(int(r[0]), dialect.from_db(r[1]), dialect.from_db(r[2]), float(r[3]), r[4])


def input_missing_in_block(conn, block: datetime) -> bool:
    cur = conn.cursor()
    cur.execute(
        dialect.q(conn, "SELECT 1 FROM predictions WHERE status = 'input_missing' AND target_start = ? LIMIT 1"),
        (dialect.ts(conn, block),),
    )
    return cur.fetchone() is not None


def issued_between(conn, frm: datetime, to: datetime) -> list[obs.Issued]:
    """관측소(15절): target_start가 [frm, to)인 발행 예보 전부(블록마다 고르는 일은 api/observatory.py)."""
    cur = conn.cursor()
    cur.execute(
        dialect.q(conn, "SELECT id, target_start, issued_at, kp FROM predictions"
                        " WHERE status = 'issued' AND target_start >= ? AND target_start < ?"),
        (dialect.ts(conn, frm), dialect.ts(conn, to)),
    )
    return [obs.Issued(int(r[0]), dialect.from_db(r[1]), dialect.from_db(r[2]), float(r[3])) for r in cur.fetchall()]


def best_labels_between(conn, frm: datetime, to: datetime) -> list[obs.Label]:
    """관측소(15절): block_start가 [frm, to)인 best_labels(블록마다 가장 좋은 정답 한 행)."""
    cur = conn.cursor()
    cur.execute(
        dialect.q(conn, "SELECT block_start, kp, status FROM best_labels WHERE block_start >= ? AND block_start < ?"),
        (dialect.ts(conn, frm), dialect.ts(conn, to)),
    )
    return [obs.Label(dialect.from_db(r[0]), float(r[1]), r[2]) for r in cur.fetchall()]


UNDEFINED_TABLE = "42P01"  # PostgreSQL SQLSTATE: 표 없음


def missing_table(e: Exception) -> bool:
    """표가 아직 없다는 오류만(PostgreSQL 42P01, SQLite 'no such table'). 권한·쿼리·시간 초과 등은 아님"""
    if getattr(e, "sqlstate", None) == UNDEFINED_TABLE:
        return True
    return isinstance(e, sqlite3.OperationalError) and str(e).startswith("no such table")


def _rows_or_empty(conn, sql: str, params: tuple, what: str) -> list:
    """관측소 기록 표(0003 마이그레이션, Q115)를 읽는다. **표가 아직 없을 때만**(마이그레이션 전) 빈 목록.
    그 밖의 오류(권한·쿼리·시간 초과·연결 끊김)는 그대로 올려 /observatory가 503 — "기록 없음"으로 감추지 않음(Codex 291125e P2)"""
    cur = conn.cursor()
    try:
        cur.execute(dialect.q(conn, sql), params)
    except Exception as e:
        if not missing_table(e):
            raise
        log.warning("%s 표가 아직 없음(마이그레이션 전): %s", what, e)
        conn.rollback()
        return []
    return cur.fetchall()


def recent_runs(conn, limit: int = obs.MAX_RETRAINS) -> list[obs.Run]:
    rows = _rows_or_empty(conn, "SELECT at, outcome, candidate_version, new_blocks, gate, run_url FROM model_runs"
                                " ORDER BY at DESC, id DESC LIMIT ?", (limit,), "model_runs")
    return [obs.Run(dialect.from_db(r[0]), r[1], r[2], None if r[3] is None else int(r[3]), r[4], r[5]) for r in rows]


def recent_events(conn, limit: int = obs.MAX_EVENTS) -> list[obs.Event]:
    rows = _rows_or_empty(conn, "SELECT at, kind, from_version, to_version, ok, reason, run_url FROM model_events"
                                " ORDER BY at DESC, id DESC LIMIT ?", (limit,), "model_events")
    return [obs.Event(dialect.from_db(r[0]), r[1], r[2], r[3], bool(r[4]), r[5], r[6]) for r in rows]


def model_since(conn, version: str) -> datetime | None:
    """지금 버전이 된 기록(ok)의 가장 늦은 시각(15절 model.since). none이거나 기록이 없으면 None"""
    if version == "none":
        return None
    rows = _rows_or_empty(conn, "SELECT MAX(at) FROM model_events WHERE ok = ? AND to_version = ?",
                          (True, version), "model_events")
    return dialect.from_db(rows[0][0]) if rows and rows[0][0] is not None else None


def last_collect_success(conn) -> datetime | None:
    """collector_runs의 ok=TRUE 중 가장 늦은 finished_at. 표가 없거나 기록이 없으면 None."""
    cur = conn.cursor()
    try:
        cur.execute(dialect.q(conn, "SELECT MAX(finished_at) FROM collector_runs WHERE ok = ?"), (True,))
    except Exception as e:  # #19 마이그레이션 전: 표 없음
        log.warning("collector_runs를 읽지 못함: %s", e)
        conn.rollback()
        return None
    r = cur.fetchone()
    return dialect.from_db(r[0]) if r and r[0] is not None else None


SOLAR_WIND_WINDOW_S = 3600  # 이보다 오래된 관측은 "지금 태양풍"으로 쓰지 않는다(계약 17절)


def latest_solar_wind(conn, now: datetime) -> dict | None:
    """운영 위성(active)의 최근 1시간 안 마지막 plasma(속도·밀도 둘 다 있음) + 같은 1시간 안 마지막 mag의 Bz.

    plasma가 없으면 None(화면은 단계의 대표 값). Bz가 없으면 bz_gsm_nt = None.
    """
    since = now - timedelta(seconds=SOLAR_WIND_WINDOW_S)
    cur = conn.cursor()
    cur.execute(
        dialect.q(conn, "SELECT observed_at, satellite, speed_kms, density_cc FROM observations"
                        " WHERE kind = 'plasma' AND active = ? AND observed_at > ? AND observed_at <= ?"
                        " AND speed_kms IS NOT NULL AND density_cc IS NOT NULL"
                        " ORDER BY observed_at DESC LIMIT 1"),
        (True, dialect.ts(conn, since), dialect.ts(conn, now)),
    )
    r = cur.fetchone()
    if r is None:
        return None
    cur.execute(
        dialect.q(conn, "SELECT bz_gsm_nt FROM observations"
                        " WHERE kind = 'mag' AND active = ? AND observed_at > ? AND observed_at <= ?"
                        " AND bz_gsm_nt IS NOT NULL ORDER BY observed_at DESC LIMIT 1"),
        (True, dialect.ts(conn, since), dialect.ts(conn, now)),
    )
    m = cur.fetchone()
    return {"observed_at": dialect.from_db(r[0]), "satellite": r[1], "speed_kms": float(r[2]),
            "density_cc": float(r[3]), "bz_gsm_nt": None if m is None else float(m[0])}
