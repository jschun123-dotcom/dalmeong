-- 0003: 재학습·승격·롤백 기록 (이슈 #85, contracts-1A 15절 — Q115 사람 결정 "가")
--
-- 관측소 `GET /observatory`(api)가 읽기만 한다. 쓰는 쪽은 서버에서 도는 self-hosted job뿐:
--   model_runs  : model.yml record job(deploy/model_record.sh)이 재학습 실행 한 번에 한 행
--   model_events: deploy/promote.sh·deploy/rollback.sh가 승격·되돌리기·reconcile 시도 한 번에 한 행(실패한 시도도),
--                 deploy/deploy.sh가 배포 실패 뒤 자동 복귀 한 번에 한 행(auto_revert, Q118)
-- 행은 deploy/model_history.py가 만들고 `docker compose exec postgres psql`로 넣는다.
-- 추가만 한다: 0001과 같은 규칙(db/migrate.py).
CREATE TABLE model_runs (
    id                 __ID__,
    run_id             TEXT        NOT NULL,          -- GitHub Actions 실행 번호(같은 실행을 두 번 넣지 않게)
    at                 TIMESTAMPTZ NOT NULL,          -- 기록한 시각(UTC)
    mode               TEXT        NOT NULL CHECK (mode IN ('retrain', 'bootstrap')),
    outcome            TEXT        NOT NULL
                       CHECK (outcome IN ('no_new_samples', 'no_gate', 'gate_failed', 'parity_failed', 'promotable', 'error')),
    candidate_version  TEXT,                          -- 학습하지 않았으면 NULL
    new_blocks         INTEGER     CHECK (new_blocks IS NULL OR new_blocks >= 0),
    gate               TEXT,                          -- 게이트 출력 JSON {pass, checks:[{id, pass, reason}]}, 게이트를 안 돌렸으면 NULL
    run_url            TEXT        CHECK (run_url IS NULL OR run_url LIKE 'https://%'),
    UNIQUE (run_id)
);

CREATE TABLE model_events (
    id            __ID__,
    at            TIMESTAMPTZ NOT NULL,
    kind          TEXT        NOT NULL CHECK (kind IN ('promote', 'rollback', 'reconcile', 'auto_revert')),
    from_version  TEXT        NOT NULL,               -- 모델 버전(none 가능). 이미지 되돌리기·자동 복귀는 release 이름(v* 태그)
    to_version    TEXT        NOT NULL,
    ok            BOOLEAN     NOT NULL,
    reason        TEXT        NOT NULL,               -- 짧은 한국어 한 줄
    run_url       TEXT        CHECK (run_url IS NULL OR run_url LIKE 'https://%')
);

-- api가 "최근 것부터 N개"를 읽는 조회용
CREATE INDEX model_runs_by_at ON model_runs (at, id);
CREATE INDEX model_events_by_at ON model_events (at, id);
