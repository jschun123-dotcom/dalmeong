"""DB 마이그레이션: db/migrations/NNNN_이름.sql을 번호 순서로 한 번씩만 적용한다 (이슈 #15).

규칙 (ARCH 6-3 "DB는 되돌릴 수 없는 변경을 하지 않는다")
- 허용 문장만 쓴다: CREATE TABLE / CREATE [UNIQUE] INDEX / CREATE VIEW / ALTER TABLE ... ADD COLUMN.
  그 밖의 문장(지우기·고치기·이름 바꾸기·트리거 등)은 쓰는 방식과 관계없이 거부한다.
  ADD COLUMN에 NOT NULL을 쓰려면 DEFAULT가 있어야 한다: 열을 모르는 이전 릴리스의 INSERT가 계속 되도록.
- 적용한 파일의 내용이 바뀌면(해시가 다르면) 멈춘다. 고치지 말고 새 파일을 추가한다.
- 파일 하나는 한 트랜잭션: 중간에 실패하면 그 파일의 변경과 적용 기록이 함께 없던 일이 된다.

롤백(과제 필수 5): 이전 릴리스로 되돌리면 코드의 파일보다 DB가 더 새 버전일 수 있다.
- DB에 코드보다 **높은 번호**만 더 있으면 → "DB가 더 새 스키마"로 보고 아무것도 하지 않고 통과
  (추가만 했으므로 이전 코드가 그대로 동작한다).
- 가운데 파일을 지우면 번호 빈틈 검사에서, 같은 번호를 다른 내용으로 바꾸면 해시 검사에서 멈춘다.
- 한계: **마지막** 파일을 지운 것은 롤백과 구분할 수 없다(둘 다 "DB가 더 새 버전"). 파일 삭제는 PR 검토가 막는다.

실행: `python -m db.migrate <sqlite 경로 | postgresql://...>`
"""

from __future__ import annotations

import hashlib
import logging
import re
import sqlite3
import sys
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

from db import dialect

log = logging.getLogger(__name__)

MIGRATIONS_DIR = Path(__file__).parent / "migrations"
FILE_PATTERN = re.compile(r"^(\d{4})_[a-z0-9_]+\.sql$")

_NAME = r"[a-z_][a-z0-9_]*"
ALLOWED = [
    re.compile(rf"CREATE TABLE {_NAME} \(.*\)", re.IGNORECASE | re.DOTALL),
    re.compile(rf"CREATE (UNIQUE )?INDEX {_NAME} ON {_NAME} \(.*", re.IGNORECASE | re.DOTALL),
    re.compile(rf"CREATE VIEW {_NAME} AS SELECT .*", re.IGNORECASE | re.DOTALL),
    re.compile(rf"ALTER TABLE {_NAME} ADD COLUMN {_NAME} [^,]+", re.IGNORECASE | re.DOTALL),
]
# 허용 문장 안에도 들어가면 안 되는 말 (예: 외래 키의 ON DELETE CASCADE)
FORBIDDEN_WORDS = re.compile(r"\b(DROP|DELETE|UPDATE|TRUNCATE|RENAME|REPLACE|TRIGGER)\b", re.IGNORECASE)


class MigrationError(Exception):
    pass


@dataclass(frozen=True)
class Migration:
    version: str  # "0001"
    name: str  # 파일 이름
    sql: str  # 파일 그대로(해시 대상). DB에 보낼 때 dialect.render

    @property
    def checksum(self) -> str:
        return hashlib.sha256(self.sql.encode("utf-8")).hexdigest()


def statements(sql: str) -> list[str]:
    """주석을 빼고 문장으로 나눈 뒤 공백을 한 칸으로 줄인다."""
    no_comments = re.sub(r"/\*.*?\*/", " ", sql, flags=re.DOTALL)
    no_comments = re.sub(r"--[^\n]*", " ", no_comments)
    parts = (re.sub(r"\s+", " ", p).strip() for p in no_comments.split(";"))
    return [p for p in parts if p]


def check_additive(sql: str) -> None:
    """허용 문장만 있는지 검사한다. 어기면 MigrationError."""
    for stmt in statements(sql):
        if not any(p.fullmatch(stmt) for p in ALLOWED):
            raise MigrationError(f"추가만 허용, 허용하지 않는 문장: {stmt[:80]}")
        word = FORBIDDEN_WORDS.search(stmt)
        if word:
            raise MigrationError(f"추가만 허용, '{word.group(0)}' 사용 금지: {stmt[:80]}")
        if stmt.upper().startswith("ALTER TABLE"):
            upper = stmt.upper()
            if "NOT NULL" in upper and "DEFAULT" not in upper:
                raise MigrationError(f"추가만 허용, NOT NULL 열은 DEFAULT 필요(이전 릴리스 호환): {stmt[:80]}")


def load_migrations(directory: Path = MIGRATIONS_DIR) -> list[Migration]:
    """파일을 읽고 규칙을 검사한다: 이름 형식, 번호가 0001부터 빈틈없이, 허용 문장만."""
    migrations = []
    for path in sorted(directory.glob("*.sql")):
        match = FILE_PATTERN.match(path.name)
        if not match:
            raise MigrationError(f"파일 이름 형식이 아님 (NNNN_이름.sql): {path.name}")
        sql = path.read_text(encoding="utf-8")
        try:
            check_additive(sql)
        except MigrationError as e:
            raise MigrationError(f"{path.name}: {e}") from None
        migrations.append(Migration(match.group(1), path.name, sql))

    expected = [f"{i:04d}" for i in range(1, len(migrations) + 1)]
    actual = [m.version for m in migrations]
    if actual != expected:
        raise MigrationError(f"번호가 0001부터 빈틈없이 이어져야 함: {actual}")
    return migrations


def _applied(conn) -> dict[str, str]:
    cur = conn.cursor()
    cur.execute(
        "CREATE TABLE IF NOT EXISTS schema_migrations ("
        " version TEXT PRIMARY KEY,"
        " name TEXT NOT NULL,"
        " checksum TEXT NOT NULL,"
        " applied_at TEXT NOT NULL)"
    )
    conn.commit()
    cur.execute("SELECT version, checksum FROM schema_migrations")
    return dict(cur.fetchall())


def _apply_one(conn, m: Migration) -> None:
    now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")
    sql = dialect.render(m.sql, dialect.name(conn))
    if dialect.name(conn) == dialect.SQLITE:
        # sqlite3는 여러 문장을 executescript로만 돌린다(자리표시자 없음).
        # 넣는 값은 파일 이름 규칙·sha256·시각이라 따옴표가 들어갈 수 없다.
        script = (
            "BEGIN;\n" + sql + "\n;\n"
            "INSERT INTO schema_migrations (version, name, checksum, applied_at) "
            f"VALUES ('{m.version}', '{m.name}', '{m.checksum}', '{now}');\n"
            "COMMIT;"
        )
        try:
            conn.executescript(script)
        except Exception:
            if conn.in_transaction:
                conn.execute("ROLLBACK")
            raise
        return
    # postgres: DDL도 트랜잭션 안에서 되돌릴 수 있다.
    try:
        cur = conn.cursor()
        cur.execute(sql)
        cur.execute(
            "INSERT INTO schema_migrations (version, name, checksum, applied_at)"
            " VALUES (%s, %s, %s, %s)",
            (m.version, m.name, m.checksum, now),
        )
        conn.commit()
    except Exception:
        conn.rollback()
        raise


def migrate(conn, directory: Path = MIGRATIONS_DIR) -> list[str]:
    """아직 적용하지 않은 파일만 적용하고, 새로 적용한 번호 목록을 돌려준다."""
    migrations = load_migrations(directory)
    applied = _applied(conn)
    known = {m.version: m for m in migrations}
    latest = migrations[-1].version if migrations else "0000"

    unknown = sorted(set(applied) - set(known))
    deleted = [v for v in unknown if v <= latest]
    if deleted:
        raise MigrationError(f"DB에는 적용됐는데 파일이 없음(파일을 지우면 안 됨): {deleted}")
    for v, checksum in applied.items():
        if v in known and known[v].checksum != checksum:
            raise MigrationError(f"{known[v].name}: 적용한 뒤 내용이 바뀜. 고치지 말고 새 파일을 추가")

    newer = [v for v in unknown if v > latest]
    if newer:
        # 롤백된 이전 릴리스: 코드의 파일은 모두 적용돼 있어야 하고, 더 할 일은 없다.
        not_applied = [m.version for m in migrations if m.version not in applied]
        if not_applied:
            raise MigrationError(f"DB가 더 새 버전 {newer}인데 이 코드의 {not_applied}가 적용 안 됨(순서 어긋남)")
        log.warning("DB가 이 코드보다 더 새 스키마(%s). 추가만 했으므로 그대로 동작, 적용할 것 없음", newer)
        return []

    done = []
    for m in migrations:
        if m.version not in applied:
            _apply_one(conn, m)
            done.append(m.version)
    return done


def connect_sqlite(path: str = ":memory:") -> sqlite3.Connection:
    """테스트·로컬용 SQLite 연결. 외래 키 검사는 SQLite에서 연결마다 켜야 한다."""
    conn = sqlite3.connect(path)
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def connect(target: str):
    if target.startswith(("postgresql://", "postgres://")):
        import psycopg

        return psycopg.connect(target)
    return connect_sqlite(target)


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("사용법: python -m db.migrate <sqlite 경로 | postgresql://...>")
    logging.basicConfig(level=logging.INFO)
    print("적용:", migrate(connect(sys.argv[1])) or "없음(이미 최신)")
