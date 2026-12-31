"""'내 별' 고른 사람 수 (#241, contracts-1A 24절). DB에는 대상마다 숫자 하나만(누가 골랐는지 남기지 않음).

- 열쇠: 별 = 'hip:번호'(Hipparcos 1~120416), 은하·성운·성단 = 하늘 명소 키(web/src/sky-objects.js LANDMARKS와 같게)
- 고르기: 새 대상 +1, 이전 대상(prev) −1(0 아래로 안 감), 같은 대상을 다시 고르면 그대로
- 선점 없음: 여럿이 같은 별을 골라도 됨
- 그만두기(#295, 계약 28절 덧붙임): key 없이 prev만 −1(0 아래로 안 감)
"""

from __future__ import annotations

import re

from db import dialect

HIP_MAX = 120416  # Hipparcos 주 목록 마지막 번호
LANDMARK_KEYS = frozenset({"m31", "m42", "m45", "m13", "lmc", "smc"})
_HIP = re.compile(r"hip:([1-9][0-9]{0,5})")  # fullmatch로만 씀(끝 줄바꿈 거부, PR #257 검토)


def valid_key(key: object) -> bool:
    if not isinstance(key, str):
        return False
    if key in LANDMARK_KEYS:
        return True
    m = _HIP.fullmatch(key)
    return bool(m) and int(m.group(1)) <= HIP_MAX


def count(conn, key: str) -> int:
    row = conn.execute(dialect.q(conn, "SELECT n FROM my_star_counts WHERE star_key = ?"), (key,)).fetchone()
    return int(row[0]) if row else 0


def pick(conn, key: str, prev: str | None) -> int:
    """key를 고름(prev에서 바꿈). 한 트랜잭션. 돌려주는 값 = 고른 뒤 key의 수."""
    if prev != key:
        conn.execute(dialect.q(conn, "INSERT INTO my_star_counts (star_key, n) VALUES (?, 1)"
                                     " ON CONFLICT (star_key) DO UPDATE SET n = my_star_counts.n + 1"), (key,))
        if prev is not None:
            conn.execute(dialect.q(conn, "UPDATE my_star_counts SET n = n - 1 WHERE star_key = ? AND n > 0"), (prev,))
    conn.commit()
    return count(conn, key)


def cancel(conn, prev: str) -> None:
    """내 별 그만두기: prev −1(0 아래로 안 감), 다른 대상은 그대로. 한 트랜잭션."""
    conn.execute(dialect.q(conn, "UPDATE my_star_counts SET n = n - 1 WHERE star_key = ? AND n > 0"), (prev,))
    conn.commit()
