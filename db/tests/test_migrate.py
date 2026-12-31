"""마이그레이션은 추가만 한다, 롤백한 이전 릴리스가 새 스키마에서 동작한다 (이슈 #15, ARCH 6-3, 과제 필수 5)."""

import logging
import shutil

import pytest

from db.labels import add_label, best_label, label_history
from db.migrate import MIGRATIONS_DIR, MigrationError, check_additive, load_migrations, migrate
from db.tests.conftest import utc

TABLES = {"observations", "labels", "predictions", "scores", "collector_runs"}


def copy_first_release(dest):
    """실제 0001만 복사한 폴더. 규칙 시험은 "0001만 있는 릴리스"에 0002~를 붙여 본다
    (실제 0002 이후가 늘어나도 시험의 번호가 겹치지 않게, #19에서 0002 추가)."""
    dest.mkdir()
    shutil.copy(MIGRATIONS_DIR / "0001_init.sql", dest)
    return dest


@pytest.fixture
def mdir(tmp_path):
    """실제 0001을 복사한 임시 폴더(파일을 바꿔 보는 시험용)."""
    return copy_first_release(tmp_path / "migrations")


def test_real_migrations_follow_rules():
    """저장소의 마이그레이션 파일 전부가 규칙(이름, 번호 빈틈 없음, 허용 문장만)을 지킨다."""
    assert [m.version for m in load_migrations()][0] == "0001"


def test_fresh_db_gets_all_tables_and_view_and_rerun_does_nothing(backend):
    conn = backend.connect()
    assert migrate(conn) == [m.version for m in load_migrations()]
    assert TABLES <= backend.names(conn, "table")
    assert "best_labels" in backend.names(conn, "view")
    assert migrate(conn) == []


def test_changed_applied_file_is_refused(backend, mdir):
    conn = backend.connect()
    migrate(conn, mdir)
    f = mdir / "0001_init.sql"
    f.write_text(f.read_text() + "\nCREATE TABLE extra (x INTEGER);\n")
    with pytest.raises(MigrationError, match="바뀜"):
        migrate(conn, mdir)


def test_deleted_middle_file_is_refused_not_treated_as_rollback(backend, mdir):
    """가운데 파일을 지우면 번호에 빈틈이 생겨 멈춘다(롤백으로 보지 않음)."""
    conn = backend.connect()
    for n in (2, 3):
        (mdir / f"000{n}_more.sql").write_text(f"CREATE TABLE extra{n} (x INTEGER);\n")
    migrate(conn, mdir)
    (mdir / "0002_more.sql").unlink()
    with pytest.raises(MigrationError, match="빈틈"):
        migrate(conn, mdir)


def test_replaced_file_with_same_number_is_refused(backend, mdir):
    """지우고 같은 번호로 다른 내용을 넣어도 해시가 달라 멈춘다."""
    conn = backend.connect()
    (mdir / "0002_more.sql").write_text("CREATE TABLE extra (x INTEGER);\n")
    migrate(conn, mdir)
    (mdir / "0002_more.sql").unlink()
    (mdir / "0002_other.sql").write_text("CREATE TABLE other (x INTEGER);\n")
    with pytest.raises(MigrationError, match="바뀜"):
        migrate(conn, mdir)


# --- 롤백: 새 스키마에서 이전 릴리스가 동작 (Codex 검토 2, 과제 필수 5) --------

@pytest.fixture
def new_release(tmp_path):
    """다음 릴리스가 추가할 법한 변경: 기존 표에 열 추가 + 새 표 + 새 색인."""
    d = copy_first_release(tmp_path / "new")
    (d / "0002_next_release.sql").write_text(
        "ALTER TABLE labels ADD COLUMN note TEXT;\n"
        "ALTER TABLE predictions ADD COLUMN feature_set TEXT NOT NULL DEFAULT 'v1';\n"
        "CREATE TABLE model_runs (id __ID__, started_at TIMESTAMPTZ NOT NULL);\n"
        "CREATE INDEX labels_by_received ON labels (received_at);\n"
    )
    return d


def test_old_release_on_newer_schema_passes_and_works(backend, mdir, new_release, caplog):
    """새 릴리스가 0002를 적용한 뒤 이전 릴리스(0001만 앎)로 롤백해도 시작·쓰기·읽기가 된다."""
    conn = backend.connect()
    assert migrate(conn, new_release) == ["0001", "0002"]

    with caplog.at_level(logging.WARNING, logger="db.migrate"):
        assert migrate(conn, mdir) == []  # 이전 릴리스의 파일(0001만)
    assert "더 새 스키마" in caplog.text

    # 이전 릴리스의 쓰기·읽기
    block = utc(2026, 11, 24, 6)
    add_label(conn, block, "provisional_swpc", "noaa_swpc", "f1", 4.0, utc(2026, 11, 24, 9, 30))
    add_label(conn, block, "definitive", "gfz_definitive", "v1", 4.333, utc(2026, 12, 15))
    assert best_label(conn, block).kp == 4.333
    assert len(label_history(conn, block)) == 2
    backend.run(conn,
                "INSERT INTO predictions (target_start, issued_at, status, reason)"
                " VALUES (?, ?, 'input_missing', 'kp_prev 없음')",
                ("2026-11-24T06:00:00.000000Z", "2026-11-24T06:10:00.000000Z"))
    assert backend.run(conn, "SELECT feature_set FROM predictions") == [("v1",)]

    # 다시 새 릴리스로 올라가도 할 일 없음
    assert migrate(conn, new_release) == []


def test_newer_db_but_this_code_has_unapplied_file_is_refused(backend, mdir, new_release):
    """DB가 더 새 버전인데 이 코드의 파일 중 적용 안 된 번호가 있으면 순서가 어긋난 것."""
    conn = backend.connect()
    (new_release / "0003_more.sql").write_text("CREATE TABLE more (x INTEGER);\n")
    migrate(conn, new_release)  # DB: 0001~0003
    # 다른 갈래의 코드: 0001 + 다른 0002 — 0002 해시가 달라 멈춤
    (mdir / "0002_other_branch.sql").write_text("CREATE TABLE other (x INTEGER);\n")
    with pytest.raises(MigrationError):
        migrate(conn, mdir)


def test_add_column_migration_is_allowed_and_keeps_rows(backend, mdir):
    conn = backend.connect()
    migrate(conn, mdir)
    add_label(conn, utc(2026, 11, 24, 6), "definitive", "gfz", "v1", 2.0, utc(2026, 12, 1))
    (mdir / "0002_label_note.sql").write_text("ALTER TABLE labels ADD COLUMN note TEXT;\n")
    assert migrate(conn, mdir) == ["0002"]
    assert backend.run(conn, "SELECT kp, note FROM labels") == [(2.0, None)]


# --- "추가만" 검사: 허용 문장 기준 (Codex 검토 3) ---------------------------

@pytest.mark.parametrize(
    "sql",
    [
        "DROP TABLE scores;",
        "DELETE FROM labels;",
        "UPDATE labels SET kp = 0;",
        "TRUNCATE labels;",
        "INSERT INTO labels (kp) VALUES (1);",
        "ALTER TABLE labels RENAME TO old_labels;",
        "ALTER TABLE labels RENAME COLUMN kp TO kp_value;",
        "ALTER TABLE labels DROP COLUMN source;",
        "ALTER TABLE labels ALTER COLUMN kp TYPE TEXT;",
        "ALTER TABLE labels ALTER kp TYPE TEXT;",  # COLUMN 생략형
        "ALTER TABLE labels DROP source;",  # COLUMN 생략형
        "ALTER TABLE labels ADD COLUMN x TEXT, DROP COLUMN source;",  # 한 문장에 여러 동작
        "ALTER/**/TABLE labels DROP COLUMN source;",  # 주석 삽입형
        "DROP/* 지우기 */TABLE scores;",
        "ALTER TABLE labels -- 주석\n DROP COLUMN source;",
        "ALTER TABLE labels ADD COLUMN x TEXT NOT NULL;",  # DEFAULT 없는 NOT NULL: 이전 릴리스 INSERT가 깨짐
        "ALTER TABLE labels ADD x TEXT;",  # COLUMN 생략 추가도 허용 문장 아님
        "ALTER TABLE labels ADD CONSTRAINT c CHECK (kp < 5);",  # 기존 행·이전 릴리스 쓰기를 거부할 수 있음
        "CREATE OR REPLACE VIEW best_labels AS SELECT 1;",
        "CREATE TRIGGER t AFTER INSERT ON labels BEGIN SELECT 1; END;",
        "CREATE TABLE t (x INTEGER REFERENCES labels (id) ON DELETE CASCADE);",
        "drop index predictions_by_target;",  # 소문자도
        "BEGIN; CREATE TABLE t (x INTEGER); COMMIT;",
    ],
)
def test_destructive_or_unlisted_statements_are_refused(backend, mdir, sql):
    (mdir / "0002_bad.sql").write_text(sql + "\n")
    conn = backend.connect()
    with pytest.raises(MigrationError, match="추가만"):
        migrate(conn, mdir)
    # 검사에서 멈추므로 0001도 적용되지 않는다(파일 전체를 먼저 검사)
    assert "labels" not in backend.names(conn, "table")


@pytest.mark.parametrize(
    "sql",
    [
        "CREATE TABLE extra (x INTEGER);",
        "create unique index extra_x on labels (source, kp);",
        "CREATE VIEW v AS SELECT kp FROM labels;",
        "ALTER TABLE labels ADD COLUMN note TEXT;",
        "ALTER TABLE labels ADD COLUMN n INTEGER NOT NULL DEFAULT 0;",
        "-- 지우지(DROP) 않는다\nCREATE TABLE extra (x INTEGER);",  # 주석의 금지어는 괜찮다
    ],
)
def test_additive_statements_are_allowed(sql):
    check_additive(sql)


@pytest.mark.parametrize("name", ["0003_gap.sql", "2_short.sql", "0002-dash.sql"])
def test_bad_file_names_or_gaps_are_refused(backend, mdir, name):
    (mdir / name).write_text("CREATE TABLE extra (x INTEGER);\n")
    with pytest.raises(MigrationError):
        migrate(backend.connect(), mdir)


def test_failed_migration_leaves_nothing_behind(backend, mdir):
    conn = backend.connect()
    migrate(conn, mdir)
    (mdir / "0002_broken.sql").write_text(
        "CREATE TABLE half (x INTEGER);\nCREATE TABLE labels (x INTEGER);\n"  # 두 번째 문장 실패
    )
    with pytest.raises(Exception):
        migrate(conn, mdir)
    assert "half" not in backend.names(conn, "table")
    assert backend.run(conn, "SELECT version FROM schema_migrations") == [("0001",)]
