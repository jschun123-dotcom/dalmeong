-- 0002: 수집기 실행 기록 (이슈 #19, contracts-1A 8절 — Q18 사람 결정)
--
-- 수집기는 한 번 돌 때마다 한 행을 쓴다. 성공이면 ok = TRUE.
-- api `/health`는 ok = TRUE 중 가장 늦은 finished_at을 "마지막 수집 성공 시각"으로 읽는다(#18),
-- 배포 확인은 그 값이 10분 이내인지 본다(#22).
-- 추가만 한다: 0001과 같은 규칙(db/migrate.py).
CREATE TABLE collector_runs (
    id           __ID__,
    finished_at  TIMESTAMPTZ  NOT NULL,             -- 이 회차가 끝난 시각(UTC)
    ok           BOOLEAN      NOT NULL,             -- 태양풍 두 원본을 받아 저장했으면 TRUE (결정 017 Q51)
    detail       TEXT                               -- 원본별 결과 한 줄(실패 이유 확인용, 계약 밖)
);

-- api가 "ok = TRUE 중 최신"을 찾는 조회용
CREATE INDEX collector_runs_by_ok ON collector_runs (ok, finished_at);
