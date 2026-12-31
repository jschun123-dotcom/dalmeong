"""`python -m collector.forecast [DB 주소]` — 예보 발행 한 번 + 채점 한 번 (이슈 #20).

DB 주소가 없으면 DATABASE_URL. api 주소는 API_URL(기본 http://api:8000, 도커 내부망).
언제 돌릴지(블록 경계 10분 뒤 = 00:10, 03:10 … UTC)는 배포(#22)의 일정이 정한다. 여기는 한 번만 돌고 끝난다.
종료 코드: 0 = 발행·입력 부족 기록·모델 없음·할 일 없음, 1 = 그 밖의 실패.
"""

import logging
import os
import sys
from datetime import UTC, datetime

from collector.forecast.issue import issue_once, make_http_predict
from collector.forecast.score import score_pending
from db.migrate import connect


def main(argv: list[str]) -> int:
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    target = argv[1] if len(argv) > 1 else os.environ.get("DATABASE_URL")
    if not target:
        print("사용법: python -m collector.forecast <sqlite 경로 | postgresql://...> (또는 DATABASE_URL)",
              file=sys.stderr)
        return 2
    predict = make_http_predict(os.environ.get("API_URL", "http://api:8000"))
    conn = connect(target)
    try:
        r = issue_once(conn, datetime.now(UTC), predict)
        logging.info("발행 결과: %s %s", r.status, r.reason)
        logging.info("채점: %d건", score_pending(conn, datetime.now(UTC)))
        return 0
    except Exception:
        logging.exception("예보 발행·채점 실패")
        return 1
    finally:
        conn.close()


sys.exit(main(sys.argv))
