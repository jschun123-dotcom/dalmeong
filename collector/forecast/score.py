"""채점: 발행한 예보와 그 블록의 정답을 맞춰 본다 (이슈 #20, ARCHITECTURE 3·5-1, 표는 #15 scores).

- 발행 예보(status = issued) 하나와 그 대상 블록의 **가장 좋은 정답**(best_labels) 하나를 짝으로 한 행.
- 더 나은 정답(SWPC → GFZ nowcast → 확정)이 오면 덮어쓰지 않고 새 짝을 쌓는다. 같은 짝은 한 번만.
- predicted_kp = 모델 원래 출력(predictions.kp, 자르지 않음). abs_error = |predicted_kp − label_kp|.
- 운영 성능을 보는 기록이고 게이트가 아니다(ARCH 5-1).
"""

from __future__ import annotations

from datetime import datetime

from db import dialect


def score_pending(conn, now: datetime) -> int:
    """아직 짝이 없는 (발행 예보, 지금의 가장 좋은 정답)을 채점해 쌓고, 쌓은 수를 돌려준다."""
    cur = conn.cursor()
    cur.execute(
        "SELECT p.id, p.target_start, p.kp, b.id, b.kp FROM predictions p"
        " JOIN best_labels b ON b.block_start = p.target_start"
        " WHERE p.status = 'issued' AND NOT EXISTS"
        " (SELECT 1 FROM scores s WHERE s.prediction_id = p.id AND s.label_id = b.id)"
        " ORDER BY p.id"
    )
    pending = cur.fetchall()
    sql = dialect.q(conn, "INSERT INTO scores (prediction_id, prediction_status, label_id, target_start,"
                          " predicted_kp, label_kp, abs_error, scored_at) VALUES (?, 'issued', ?, ?, ?, ?, ?, ?)")
    try:
        for pid, target, pkp, lid, lkp in pending:
            cur.execute(sql, (pid, lid, dialect.ts(conn, dialect.from_db(target)), pkp, lkp,
                              abs(float(pkp) - float(lkp)), dialect.ts(conn, now)))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    return len(pending)
