"""DB마다 다른 처리를 한 곳에 모은다 (이슈 #15, Codex 검토 6).

표 정의·조회·계약 시험은 공통이고, 다른 것은 이 파일의 세 가지뿐이다.
1. 자동 번호 열: 마이그레이션 파일에 `__ID__`라고 쓰면 DB에 맞는 정의로 바꾼다.
2. 자리표시자: 코드는 `?`로 쓰고, postgres(psycopg)에는 `%s`로 바꿔 보낸다.
3. 시각 값: SQLite에는 고정 길이 UTC 문자열(글자 순서 = 시간 순서), postgres에는 datetime을 넘긴다.
"""

from __future__ import annotations

import sqlite3
from datetime import UTC, datetime

SQLITE = "sqlite"
POSTGRES = "postgres"

ID_COLUMN = {
    SQLITE: "INTEGER PRIMARY KEY AUTOINCREMENT",
    POSTGRES: "BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY",
}

# 마이크로초까지 남긴다: 같은 초에 받은 개정도 구분되게 (Codex 검토 1)
TS_FORMAT = "%Y-%m-%dT%H:%M:%S.%fZ"


def name(conn) -> str:
    return SQLITE if isinstance(conn, sqlite3.Connection) else POSTGRES


def render(sql: str, dialect: str) -> str:
    return sql.replace("__ID__", ID_COLUMN[dialect])


def q(conn, text: str) -> str:
    return text if name(conn) == SQLITE else text.replace("?", "%s")


def utc(t: datetime) -> datetime:
    """시간대가 있는 datetime만 받는다(시간대 없는 값은 UTC인지 알 수 없어 거부)."""
    if t.tzinfo is None:
        raise ValueError("시간대 없는 datetime은 받지 않음 (UTC로 넣기)")
    return t.astimezone(UTC)


def to_text(t: datetime) -> str:
    return utc(t).strftime(TS_FORMAT)


def ts(conn, t: datetime):
    """쿼리에 넘길 시각 값."""
    return to_text(t) if name(conn) == SQLITE else utc(t)


def from_db(value) -> datetime:
    """postgres는 datetime, SQLite는 넣은 문자열을 돌려준다."""
    if isinstance(value, datetime):
        return value.astimezone(UTC)
    return datetime.strptime(value, TS_FORMAT).replace(tzinfo=UTC)
