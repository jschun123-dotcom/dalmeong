"""DB 계약 시험의 공통 준비 (Codex 검토 6: 공통 계약 시험과 DB별 처리 분리).

같은 시험을 두 DB에서 돌린다.
- sqlite: 언제나 (Docker 없음, AGENTS.md 테스트 규칙)
- postgres: 환경 변수 DB_TEST_POSTGRES_URL이 있을 때. GitHub Actions의 서비스 컨테이너(db-postgres.yml)가 준다.
  DB_TEST_REQUIRE_POSTGRES=1이면 URL이 없을 때 건너뛰지 않고 실패한다(CI에서 조용히 빠지지 않게).

DB마다 다른 것은 이 파일의 Backend와 db/dialect.py에만 둔다. 시험 본문은 DB를 모른다.
"""

from __future__ import annotations

import contextlib
import os
import sqlite3
import uuid
from datetime import UTC, datetime

import pytest

from db import dialect
from db.migrate import connect_sqlite

PG_URL = os.environ.get("DB_TEST_POSTGRES_URL")
REQUIRE_PG = os.environ.get("DB_TEST_REQUIRE_POSTGRES") == "1"


class Backend:
    """시험이 쓰는 DB 하나. 새 빈 DB(또는 postgres의 새 스키마)를 만들어 준다."""

    def __init__(self, kind: str):
        self.kind = kind
        self._conns = []
        if kind == dialect.SQLITE:
            self.IntegrityError = sqlite3.IntegrityError
        else:
            import psycopg

            self.IntegrityError = psycopg.errors.IntegrityError

    def connect(self):
        if self.kind == dialect.SQLITE:
            conn = connect_sqlite()
        else:
            import psycopg

            conn = psycopg.connect(PG_URL)
            schema = f"t_{uuid.uuid4().hex[:12]}"  # 시험마다 따로: 서로 섞이지 않게
            conn.execute(f"CREATE SCHEMA {schema}")
            conn.execute(f"SET search_path TO {schema}")
            conn.commit()
            conn._test_schema = schema
        self._conns.append(conn)
        return conn

    def close(self):
        for conn in self._conns:
            if self.kind == dialect.POSTGRES:
                conn.rollback()
                conn.execute(f"DROP SCHEMA {conn._test_schema} CASCADE")  # 시험 정리용
                conn.commit()
            conn.close()

    # --- 시험 본문에서 쓰는 도구 ---------------------------------------

    def run(self, conn, sql: str, params=()):
        """한 문장 실행 + commit. 시각 문자열("...Z")은 DB에 맞는 값으로 바꿔 넘긴다."""
        cur = conn.cursor()
        cur.execute(dialect.q(conn, sql), tuple(self._param(conn, p) for p in params))
        rows = cur.fetchall() if cur.description else None
        conn.commit()
        return rows

    def _param(self, conn, p):
        if isinstance(p, str) and len(p) >= 20 and p.endswith("Z") and p[4] == "-" and p[10] == "T":
            return dialect.ts(conn, datetime.fromisoformat(p))
        return p

    @contextlib.contextmanager
    def refused(self, conn):
        """DB 제약에 막혀야 하는 문장. 막힌 뒤 트랜잭션을 되돌린다(postgres는 실패한 트랜잭션을 못 이어 씀)."""
        with pytest.raises(self.IntegrityError):
            yield
        conn.rollback()

    def names(self, conn, kind: str) -> set[str]:
        """kind: 'table' 또는 'view'"""
        if self.kind == dialect.SQLITE:
            rows = conn.execute("SELECT name FROM sqlite_master WHERE type = ?", (kind,)).fetchall()
        else:
            rows = conn.execute(
                "SELECT table_name FROM information_schema.tables"
                " WHERE table_schema = current_schema() AND table_type = %s",
                ("BASE TABLE" if kind == "table" else "VIEW",),
            ).fetchall()
            conn.commit()
        return {r[0] for r in rows}


def _kinds():
    kinds = [dialect.SQLITE]
    if PG_URL:
        kinds.append(dialect.POSTGRES)
    elif REQUIRE_PG:
        raise RuntimeError("DB_TEST_REQUIRE_POSTGRES=1인데 DB_TEST_POSTGRES_URL이 없음")
    return kinds


@pytest.fixture(params=_kinds())
def backend(request):
    b = Backend(request.param)
    yield b
    b.close()


@pytest.fixture
def conn(backend):
    """마이그레이션을 마친 빈 DB."""
    from db.migrate import migrate

    c = backend.connect()
    migrate(c)
    return c


def utc(*args) -> datetime:
    return datetime(*args, tzinfo=UTC)
