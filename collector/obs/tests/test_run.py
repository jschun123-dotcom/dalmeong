"""수집 회차 계약 (이슈 #19 완료 조건, contracts-1A 8절).

- 회차마다 collector_runs에 한 행. 원본 4개를 모두 받아 저장하면 ok = TRUE.
- "마지막 수집 성공 시각" = ok = TRUE 중 가장 늦은 finished_at (api `/health`가 읽음, #18).
  → 성공한 회차는 이 값을 갱신하고, 실패한 회차는 갱신하지 않는다.
- 304(바뀐 것 없음)는 성공. 판 정보(ETag/Last-Modified)는 저장까지 끝난 원본만 기억한다.
- 같은 파일을 다시 받아도 관측·정답이 늘지 않는다. 정답은 값이 바뀔 때만 새 개정.
네트워크 없이: fetch를 저장해 둔 샘플을 돌려주는 가짜로 바꾼다. DB는 db/tests의 backend(SQLite, 있으면 Postgres).
"""

import json
from datetime import UTC, datetime, timedelta
from pathlib import Path

import pytest

from collector.obs import run as runmod
from collector.obs import sources, store
from collector.obs.run import Response, Validators, run_once
from db import dialect
from db.labels import label_history
from db.tests.conftest import backend, conn  # noqa: F401  (fixture: SQLite + 있으면 Postgres)

SAMPLES = Path(__file__).parent / "samples"
FILES = {"plasma": "rtsw_wind_1m.json", "mag": "rtsw_mag_1m.json",
         "kp_swpc": "noaa-planetary-k-index.json", "kp_gfz": "Kp_ap_nowcast.txt"}
T0 = datetime(2026, 11, 19, 8, 28, tzinfo=UTC)
NAME_OF = {url: name for name, url in sources.URLS.items()}


def ok_response(name: str, version: str = "v1") -> Response:
    return Response(200, (SAMPLES / FILES[name]).read_bytes(), etag=f'"{name}-{version}"',
                    last_modified=f"Thu, 19 Nov 2026 08:2{version[-1]}:00 GMT")


class FakeFetch:
    """원본 이름 → Response 또는 던질 예외. 받은 판 정보를 기록한다."""

    def __init__(self, answers: dict):
        self.answers = answers
        self.sent: dict[str, dict] = {}

    def __call__(self, url, validators):
        name = NAME_OF[url]
        self.sent[name] = dict(validators)
        a = self.answers[name]
        if isinstance(a, Exception):
            raise a
        return a


def all_ok(version="v1") -> dict:
    return {n: ok_response(n, version) for n in FILES}


def at(t):
    return lambda: t


def last_success(backend, conn):
    """api `/health`가 읽는 값(contracts-1A 8절)."""
    v = backend.run(conn, "SELECT MAX(finished_at) FROM collector_runs WHERE ok = TRUE")[0][0]
    return None if v is None else dialect.from_db(v)


def runs(backend, conn):
    return [(dialect.from_db(t), bool(ok)) for t, ok in
            backend.run(conn, "SELECT finished_at, ok FROM collector_runs ORDER BY id")]


def count(backend, conn, table):
    return backend.run(conn, f"SELECT COUNT(*) FROM {table}")[0][0]


def active_rows(name):
    return sum(1 for r in json.loads((SAMPLES / FILES[name]).read_bytes()) if r["active"] is True)


# --- 성공 시각: 성공은 갱신, 실패는 갱신 안 함 -------------------------------

def test_first_successful_run_records_success_time_and_saves_all(backend, conn):
    assert last_success(backend, conn) is None

    assert run_once(conn, FakeFetch(all_ok()), clock=at(T0)) is True

    assert runs(backend, conn) == [(T0, True)]
    assert last_success(backend, conn) == T0
    assert count(backend, conn, "observations") == active_rows("plasma") + active_rows("mag")
    want_labels = (len(sources.parse_kp_swpc(ok_response("kp_swpc").body, T0))
                   + len(sources.parse_kp_gfz(ok_response("kp_gfz").body, T0)))
    assert count(backend, conn, "labels") == want_labels


@pytest.mark.parametrize("broken", ["plasma", "mag"])  # 성공 기준 = 태양풍 두 원본 (결정 017 Q51)
def test_failed_run_keeps_previous_success_time(backend, conn, broken):
    run_once(conn, FakeFetch(all_ok()), clock=at(T0))
    later = T0 + timedelta(minutes=5)
    answers = all_ok("v2")
    answers[broken] = OSError("연결 끊김")

    assert run_once(conn, FakeFetch(answers), clock=at(later)) is False

    assert runs(backend, conn) == [(T0, True), (later, False)]
    assert last_success(backend, conn) == T0  # 갱신되지 않음


@pytest.mark.parametrize("broken", ["kp_swpc", "kp_gfz"])
def test_kp_source_failure_is_recorded_but_run_still_succeeds(backend, conn, broken):
    """결정 017 Q51: 지수 하나가 멈춰도 성공 시각은 앞으로 간다. 실패는 detail에 남는다(Q52)."""
    run_once(conn, FakeFetch(all_ok()), clock=at(T0))
    later = T0 + timedelta(minutes=5)
    answers = all_ok("v2")
    answers[broken] = OSError("연결 끊김")
    assert run_once(conn, FakeFetch(answers), clock=at(later)) is True
    assert last_success(backend, conn) == later
    detail = backend.run(conn, "SELECT detail FROM collector_runs ORDER BY id DESC LIMIT 1")[0][0]
    assert f"{broken}=실패(OSError" in detail


def test_failure_with_no_previous_success_leaves_no_success_time(backend, conn):
    answers = all_ok()
    answers["plasma"] = TimeoutError()
    assert run_once(conn, FakeFetch(answers), clock=at(T0)) is False
    assert runs(backend, conn) == [(T0, False)]
    assert last_success(backend, conn) is None


def test_next_successful_run_moves_success_time_forward(backend, conn):
    run_once(conn, FakeFetch(all_ok()), clock=at(T0))
    later = T0 + timedelta(minutes=5)
    assert run_once(conn, FakeFetch(all_ok("v2")), clock=at(later)) is True
    assert last_success(backend, conn) == later


@pytest.mark.parametrize("bad", [
    Response(200, b"<html>maintenance</html>"),     # 깨진 파일
    Response(200, b""),                             # 빈 응답
    Response(500, b"error"),                        # 200·304가 아님
])
def test_bad_response_is_a_failure_and_saves_nothing_from_that_source(backend, conn, bad):
    answers = all_ok()
    answers["plasma"] = bad
    assert run_once(conn, FakeFetch(answers), clock=at(T0)) is False
    assert last_success(backend, conn) is None
    plasma = backend.run(conn, "SELECT COUNT(*) FROM observations WHERE kind = 'plasma'")[0][0]
    assert plasma == 0
    assert count(backend, conn, "observations") == active_rows("mag")  # 다른 원본은 그래도 저장


# --- 304와 판 정보 -------------------------------------------------------

def test_not_modified_counts_as_success_and_adds_nothing(backend, conn):
    v = Validators(None)
    run_once(conn, FakeFetch(all_ok()), v, clock=at(T0))
    before = count(backend, conn, "observations"), count(backend, conn, "labels")
    later = T0 + timedelta(minutes=5)
    fake = FakeFetch({n: Response(304) for n in FILES})

    assert run_once(conn, fake, v, clock=at(later)) is True

    assert last_success(backend, conn) == later
    assert (count(backend, conn, "observations"), count(backend, conn, "labels")) == before
    # 지난번 판을 보냈다(조건부 요청)
    assert fake.sent["plasma"] == {"etag": '"plasma-v1"', "last_modified": "Thu, 19 Nov 2026 08:21:00 GMT"}


def test_validators_are_not_remembered_when_parse_fails(conn):
    v = Validators(None)
    answers = all_ok()
    answers["plasma"] = Response(200, b"garbage", etag='"plasma-bad"')
    run_once(conn, FakeFetch(answers), v, clock=at(T0))
    assert v.get("plasma") == {}                  # 다음 회차에 조건 없이 다시 받음
    assert v.get("mag")["etag"] == '"mag-v1"'


def test_validators_are_not_remembered_when_saving_fails(conn, monkeypatch):
    v = Validators(None)

    def broken_save(*a, **k):
        raise RuntimeError("DB 쓰기 실패")

    monkeypatch.setattr(store, "save_observations", broken_save)
    assert run_once(conn, FakeFetch(all_ok()), v, clock=at(T0)) is False
    assert v.get("plasma") == {} and v.get("mag") == {}


def test_validators_persist_in_state_file(tmp_path, conn):
    path = tmp_path / "obs_validators.json"
    run_once(conn, FakeFetch(all_ok()), Validators(path), clock=at(T0))
    again = Validators(path)
    assert again.get("mag") == {"etag": '"mag-v1"', "last_modified": "Thu, 19 Nov 2026 08:21:00 GMT"}


def test_broken_state_file_is_ignored(tmp_path):
    path = tmp_path / "obs_validators.json"
    path.write_text("{not json")
    assert Validators(path).get("plasma") == {}


# --- 다시 받은 파일·바뀐 값 -------------------------------------------------

def test_same_files_again_add_no_rows(backend, conn):
    run_once(conn, FakeFetch(all_ok("v1")), clock=at(T0))
    before = count(backend, conn, "observations"), count(backend, conn, "labels")
    # 새 판(다른 ETag)이지만 내용은 같다: 관측은 이미 있는 분, 정답은 값이 그대로
    assert run_once(conn, FakeFetch(all_ok("v2")), clock=at(T0 + timedelta(minutes=5))) is True
    assert (count(backend, conn, "observations"), count(backend, conn, "labels")) == before


def test_changed_kp_adds_one_revision_and_keeps_the_old_one(backend, conn):
    run_once(conn, FakeFetch(all_ok("v1")), clock=at(T0))
    block = datetime(2026, 11, 19, 3, tzinfo=UTC)
    rows = json.loads(ok_response("kp_swpc").body)
    for r in rows:
        if r["time_tag"] == "2026-11-19T03:00:00":
            r["Kp"] = 3.0
    answers = all_ok("v2")
    answers["kp_swpc"] = Response(200, json.dumps(rows).encode(), etag='"kp-v2"',
                                  last_modified="Thu, 19 Nov 2026 08:40:00 GMT")
    before = count(backend, conn, "labels")

    run_once(conn, FakeFetch(answers), clock=at(T0 + timedelta(minutes=5)))

    assert count(backend, conn, "labels") == before + 1
    swpc = [(h.kp, h.source_ref) for h in label_history(conn, block) if h.source == "noaa_swpc"]
    assert swpc == [(2.67, "last-modified:Thu, 19 Nov 2026 08:21:00 GMT"),
                    (3.0, "last-modified:Thu, 19 Nov 2026 08:40:00 GMT")]


def test_inactive_satellites_never_reach_the_db(backend, conn):
    run_once(conn, FakeFetch(all_ok()), clock=at(T0))
    sats = {r[0] for r in backend.run(conn, "SELECT DISTINCT satellite FROM observations")}
    actives = {r["source"] for n in ("plasma", "mag")
               for r in json.loads((SAMPLES / FILES[n]).read_bytes()) if r["active"] is True}
    assert sats == actives
    assert {bool(r[0]) for r in backend.run(conn, "SELECT DISTINCT active FROM observations")} == {True}


# --- 실행 진입점 ----------------------------------------------------------

def test_main_without_db_target_exits_2(monkeypatch, capsys):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    assert runmod.main(["collector.obs"]) == 2


# --- Codex 검토(PR #53, 검토 SHA 37ea909) 회귀 시험 ---------------------------

class ConditionalFetch(FakeFetch):
    """판 정보를 보내면 304(파일이 그대로), 안 보내면 전체 본문 — 실제 서버처럼."""

    def __call__(self, url, validators):
        name = NAME_OF[url]
        self.sent[name] = dict(validators)
        return Response(304) if validators.get("etag") else ok_response(name)


def test_kp_block_ending_after_fetch_is_saved_even_if_file_unchanged(backend, conn):
    # 샘플 GFZ 파일의 06:00 블록(Kp 1.000, D=0)은 08:28에는 진행 중이라 빼고, 09:00에 끝난다.
    block = datetime(2026, 11, 19, 6, tzinfo=UTC)
    v, fake = Validators(None), ConditionalFetch({})
    assert run_once(conn, fake, v, clock=at(T0)) is True
    assert [lb.kp for lb in label_history(conn, block)] == []
    assert run_once(conn, fake, v, clock=at(datetime(2026, 11, 19, 9, 1, tzinfo=UTC))) is True
    assert [(lb.status, lb.kp) for lb in label_history(conn, block)] == [("provisional_gfz", 1.0)]
    assert fake.sent["kp_gfz"] == {} and fake.sent["kp_swpc"] == {}   # Kp는 조건부 요청 안 함
    assert fake.sent["plasma"]["etag"] == '"plasma-v1"'                # 태양풍은 그대로 조건부


@pytest.mark.parametrize("name, body, run_ok", [
    ("plasma", b"[]", False),
    ("mag", b"[]", False),
    ("kp_swpc", b"[]", True),   # Kp 원본: 실패로 기록하지만 회차 성공은 태양풍이 정함(결정 017 Q51)
    ("kp_gfz", b"# YYYY MM DD hh.h hh._m days days_m Kp ap D\n#\n", True),
])
def test_source_with_no_data_rows_is_a_failure(backend, conn, name, body, run_ok):
    answers = all_ok()
    answers[name] = Response(200, body)
    assert run_once(conn, FakeFetch(answers), clock=at(T0)) is run_ok
    detail = backend.run(conn, "SELECT detail FROM collector_runs")[0][0]
    assert f"{name}=실패(ParseError" in detail
    if not run_ok:
        assert last_success(backend, conn) is None  # 태양풍 자료가 없으면 성공 시각을 만들지 않는다
