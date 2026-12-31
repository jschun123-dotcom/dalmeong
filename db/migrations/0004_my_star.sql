-- 0004: '내 별' 고른 사람 수 (이슈 #241, 결정 018 사람 11/22 오후 "DB에 숫자만", contracts-1A 24절)
--
-- 누가 골랐는지·내가 붙인 이름은 남기지 않는다(이름은 그 사람 브라우저에만). 대상 열쇠마다 숫자 하나.
-- 쓰는 쪽: api `POST /my-star`(고르면 +1, 바꾸면 이전 것 −1, 0 아래로 안 감). 읽는 쪽: `GET /my-star`.
-- 추가만 한다: 0001과 같은 규칙(db/migrate.py).
CREATE TABLE my_star_counts (
    star_key  TEXT    NOT NULL PRIMARY KEY,           -- 'hip:번호'(Hipparcos) 또는 하늘 명소 키(m31 등)
    n         INTEGER NOT NULL DEFAULT 0 CHECK (n >= 0)
);
