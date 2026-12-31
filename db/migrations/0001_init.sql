-- 0001: 관측·정답·예보·채점 표 4개 (이슈 #15, ARCHITECTURE 3·4절, contracts-1A 3절)
--
-- 규칙
-- - 추가만 한다: 이 파일은 적용된 뒤 고치지 않는다. 바꿀 것이 있으면 0002_... 새 파일을 만든다(ARCH 6-3).
--   허용 문장: CREATE TABLE / CREATE [UNIQUE] INDEX / CREATE VIEW / ALTER TABLE ... ADD COLUMN (db/migrate.py)
-- - postgres(운영)와 SQLite(테스트) 공통 문법. 다른 것은 자동 번호 `__ID__` 하나(db/dialect.py).
-- - 시각은 모두 UTC. 블록은 3시간 [00,03) [03,06) ... 이고, 블록은 시작 시각으로 가리킨다.
--   (블록 경계 맞춤은 쓰는 쪽에서 검사한다: 두 DB의 시각 함수가 달라서)

-- 관측값: NOAA SWPC 실시간 태양풍 1분 값. 파일 두 개(plasma: 속도·밀도 / mag: Bz·Bt)를 그대로 쌓는다.
-- 같은 분을 다시 받으면 키가 같으므로 넣지 않는다(INSERT ... ON CONFLICT DO NOTHING).
CREATE TABLE observations (
    kind         TEXT             NOT NULL CHECK (kind IN ('plasma', 'mag')),
    satellite    TEXT             NOT NULL,          -- NOAA 파일의 source (예: DSCOVR, ACE)
    observed_at  TIMESTAMPTZ      NOT NULL,          -- 1분 값의 시각
    active       BOOLEAN          NOT NULL,          -- 그 시각 운영 위성인지 (입력은 active만 씀, ARCH 4-1)
    speed_kms    DOUBLE PRECISION,
    density_cc   DOUBLE PRECISION,
    bz_gsm_nt    DOUBLE PRECISION,
    bt_nt        DOUBLE PRECISION,
    fetched_at   TIMESTAMPTZ      NOT NULL,
    PRIMARY KEY (kind, satellite, observed_at),
    CHECK (
        (kind = 'plasma' AND bz_gsm_nt IS NULL AND bt_nt IS NULL)
        OR (kind = 'mag' AND speed_kms IS NULL AND density_cc IS NULL)
    )
);

-- 정답(Kp): 덮어쓰지 않고 개정 이력으로 쌓는다(ARCH 4-2). 한 블록에 여러 행이 생긴다.
-- id = 개정 식별자(쌓인 순서). 같은 초에 받은 개정도 구분된다.
-- source_ref = 원본에서 그 값을 가리키는 표시(원본 파일의 발행·수정 시각 또는 버전, 없으면 원본 행의 해시).
--   같은 (블록, 상태, 출처, source_ref)는 같은 원본을 다시 받은 것이므로 한 번만 쌓는다.
--   출처가 다르면 Kp가 같아도 따로 쌓는다.
CREATE TABLE labels (
    id           __ID__,
    block_start  TIMESTAMPTZ      NOT NULL,
    status       TEXT             NOT NULL
                 CHECK (status IN ('provisional_swpc', 'provisional_gfz', 'definitive')),
    source       TEXT             NOT NULL,          -- 받은 곳 (예: noaa_swpc, gfz_nowcast, gfz_definitive)
    source_ref   TEXT             NOT NULL,
    kp           DOUBLE PRECISION NOT NULL CHECK (kp >= 0 AND kp <= 9),
    received_at  TIMESTAMPTZ      NOT NULL,
    UNIQUE (block_start, status, source, source_ref),
    UNIQUE (id, block_start)                         -- 채점이 "같은 블록의 정답"만 가리키게(scores 외래 키)
);

-- 블록마다 가장 믿을 만한 정답 1개: definitive > provisional_gfz > provisional_swpc,
-- 같은 상태가 여러 번 왔으면 가장 늦게 받은 것, 받은 시각도 같으면 나중에 쌓인 것(id).
CREATE VIEW best_labels AS
SELECT id, block_start, status, source, source_ref, kp, received_at
FROM (
    SELECT id, block_start, status, source, source_ref, kp, received_at,
           ROW_NUMBER() OVER (
               PARTITION BY block_start
               ORDER BY CASE status
                            WHEN 'definitive'      THEN 3
                            WHEN 'provisional_gfz' THEN 2
                            ELSE 1
                        END DESC,
                        received_at DESC,
                        id DESC
           ) AS rank_in_block
    FROM labels
) ranked
WHERE rank_in_block = 1;

-- 예보 발행 기록: 발행한 것(issued)과 "입력 부족"으로 못 낸 시도(input_missing)를 함께 쌓는다.
-- /forecast의 input_missing 상태가 이 기록을 본다(contracts-1A 3절).
-- 같은 블록에 발행이 여러 개일 수 있다: /forecast는 issued_at 큰 것, 같으면 id 큰 것을 고른다(contracts-1A 3절).
-- 사용한 입력값을 그대로 저장해 나중에 같은 입력으로 재현·채점한다(ARCH 4-1).
CREATE TABLE predictions (
    id              __ID__,
    target_start    TIMESTAMPTZ      NOT NULL,       -- 대상 블록 [target_start, +3h)
    issued_at       TIMESTAMPTZ      NOT NULL,       -- 발행(또는 시도) 시각
    status          TEXT             NOT NULL CHECK (status IN ('issued', 'input_missing')),
    model_version   TEXT,
    kp              DOUBLE PRECISION,                -- 모델 원래 출력(자르지 않음, /predict와 같음)
    speed_kms       DOUBLE PRECISION,                -- 입력 5개: /predict와 같은 이름, 태양풍 4개는 결측 허용
    density_cc      DOUBLE PRECISION,
    bz_gsm_nt       DOUBLE PRECISION,
    bt_nt           DOUBLE PRECISION,
    kp_prev         DOUBLE PRECISION,
    kp_prev_source  TEXT,                            -- 입력 Kp의 출처(서빙은 SWPC 추정값, ARCH 4-1)
    reason          TEXT,                            -- input_missing일 때 이유
    CHECK (issued_at >= target_start),
    CHECK (
        (status = 'issued' AND kp IS NOT NULL AND model_version IS NOT NULL
                           AND kp_prev IS NOT NULL AND kp_prev_source IS NOT NULL)
        OR (status = 'input_missing' AND kp IS NULL AND reason IS NOT NULL)
    ),
    UNIQUE (id, target_start, status)                -- 채점이 "같은 블록의 발행 예보"만 가리키게
);

-- /forecast가 "now 이전 대상 중 가장 최근"과 "블록 t의 입력 부족 기록"을 찾는 조회용
CREATE INDEX predictions_by_target ON predictions (target_start, issued_at);

-- 채점: 발행 예보 1개와 정답 개정판 1개의 짝. 더 나은 정답이 오면 덮어쓰지 않고 새 행을 쌓는다.
-- 외래 키에 target_start와 prediction_status를 함께 넣어 DB가 직접 막는다:
--   다른 블록의 정답과 짝짓기, input_missing 시도를 채점하기 (Codex 검토 5)
CREATE TABLE scores (
    id                 __ID__,
    prediction_id      BIGINT           NOT NULL,
    prediction_status  TEXT             NOT NULL CHECK (prediction_status = 'issued'),
    label_id           BIGINT           NOT NULL,
    target_start       TIMESTAMPTZ      NOT NULL,
    predicted_kp       DOUBLE PRECISION NOT NULL,
    label_kp           DOUBLE PRECISION NOT NULL,
    abs_error          DOUBLE PRECISION NOT NULL CHECK (abs_error >= 0),
    scored_at          TIMESTAMPTZ      NOT NULL,
    UNIQUE (prediction_id, label_id),
    FOREIGN KEY (prediction_id, target_start, prediction_status)
        REFERENCES predictions (id, target_start, status),
    FOREIGN KEY (label_id, target_start)
        REFERENCES labels (id, block_start)
);
