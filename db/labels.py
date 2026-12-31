"""정답(Kp) 쓰기·읽기 (이슈 #15, ARCH 4-2).

- 정답은 덮어쓰지 않는다. 같은 블록에 새 정답이 오면 새 행으로 쌓는다(개정 이력). 행의 id가 개정 식별자.
- 같은 원본을 다시 받은 것(블록·상태·출처·source_ref가 같음)은 한 번만 쌓는다.
  출처가 다르면 Kp가 같아도 따로 쌓는다(누가 언제 무엇을 줬는지가 이력).
- 가장 좋은 정답 = 뷰 best_labels: definitive > provisional_gfz > provisional_swpc,
  같은 상태면 늦게 받은 것, 받은 시각도 같으면 나중에 쌓인 것.
"""

from __future__ import annotations

from dataclasses import dataclass
from datetime import datetime

from db import dialect

BLOCK_HOURS = 3
STATUSES = ("provisional_swpc", "provisional_gfz", "definitive")


@dataclass(frozen=True)
class Label:
    id: int
    block_start: datetime
    status: str
    source: str
    source_ref: str
    kp: float
    received_at: datetime


def is_block_start(t: datetime) -> bool:
    u = dialect.utc(t)
    return u.hour % BLOCK_HOURS == 0 and (u.minute, u.second, u.microsecond) == (0, 0, 0)


_COLUMNS = "id, block_start, status, source, source_ref, kp, received_at"


def _row(r) -> Label:
    return Label(int(r[0]), dialect.from_db(r[1]), r[2], r[3], r[4], float(r[5]), dialect.from_db(r[6]))


def label_history(conn, block_start: datetime) -> list[Label]:
    """한 블록의 정답 개정 이력 전부, 쌓인 순서대로."""
    cur = conn.cursor()
    cur.execute(
        dialect.q(conn, f"SELECT {_COLUMNS} FROM labels WHERE block_start = ? ORDER BY id"),
        (dialect.ts(conn, block_start),),
    )
    return [_row(r) for r in cur.fetchall()]


def best_label(conn, block_start: datetime) -> Label | None:
    """한 블록의 가장 좋은 정답 1개. 정답이 없으면 None."""
    cur = conn.cursor()
    cur.execute(
        dialect.q(conn, f"SELECT {_COLUMNS} FROM best_labels WHERE block_start = ?"),
        (dialect.ts(conn, block_start),),
    )
    rows = cur.fetchall()
    return _row(rows[0]) if rows else None


def add_label(conn, block_start: datetime, status: str, source: str, source_ref: str,
              kp: float, received_at: datetime) -> int | None:
    """정답 한 개를 이력에 추가하고 새 행의 id를 돌려준다. 같은 원본을 다시 받은 것이면 None.

    source_ref: 원본에서 그 값을 가리키는 표시(원본 파일의 발행·수정 시각 또는 버전, 없으면 원본 행의 해시).
    같은 원본(블록·상태·출처·source_ref)인데 Kp가 다르면 원본 표시가 잘못된 것이므로 ValueError.
    """
    if status not in STATUSES:
        raise ValueError(f"모르는 정답 상태: {status}")
    if not is_block_start(block_start):
        raise ValueError(f"블록 시작 시각이 아님(UTC 0·3·6…시 정각): {block_start}")
    dialect.utc(received_at)

    cur = conn.cursor()
    cur.execute(
        dialect.q(conn, "SELECT kp FROM labels"
                        " WHERE block_start = ? AND status = ? AND source = ? AND source_ref = ?"),
        (dialect.ts(conn, block_start), status, source, source_ref),
    )
    same = cur.fetchone()
    if same is not None:
        if float(same[0]) != float(kp):
            raise ValueError(f"같은 원본({source} {source_ref})인데 Kp가 다름: {same[0]} → {kp}")
        return None

    cur.execute(
        dialect.q(conn, "INSERT INTO labels (block_start, status, source, source_ref, kp, received_at)"
                        " VALUES (?, ?, ?, ?, ?, ?) RETURNING id"),
        (dialect.ts(conn, block_start), status, source, source_ref, float(kp),
         dialect.ts(conn, received_at)),
    )
    new_id = int(cur.fetchone()[0])
    conn.commit()
    return new_id
