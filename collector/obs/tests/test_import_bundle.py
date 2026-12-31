"""임시 수집기 묶음 옮기기 계약 (이슈 #128).

- 네 폴더의 원본을 정식 수집기와 같은 읽기 함수로 넣는다(같은 원본 → 같은 행)
- 관측값: 이미 DB에 있는 분은 건너뛰고 DB 값을 그대로 둔다. 묶음 안에서 겹친 분은 먼저 받은 파일 값 하나만
- 정답: 덮어쓰지 않고 이력으로 쌓는다(이미 있던 행은 그대로, 가장 좋은 정답은 늦게 받은 것)
- 형식 오류 파일은 그 파일만 건너뛰고 목록에 남김, 나머지는 들어감, 종료 코드 1
- 다시 돌려도 늘지 않음
기대값은 샘플 원본을 sources 함수로 읽은 결과(규칙)에서 계산한다.
"""

import gzip
import json
import shutil
from datetime import UTC, datetime

import pytest

from collector.obs import sources, store
from collector.obs.import_bundle import BundleError, import_bundle, main
from db import dialect
from db.labels import best_label, label_history
from db.tests.conftest import backend, conn  # noqa: F401  (fixture: SQLite + 있으면 Postgres)

from .test_run import SAMPLES

T_FILE = datetime(2026, 11, 19, 8, 28, tzinfo=UTC)
SAMPLE = {"plasma": ("swpc/rtsw_wind_1m", "rtsw_wind_1m.json"), "mag": ("swpc/rtsw_mag_1m", "rtsw_mag_1m.json"),
          "kp_swpc": ("swpc/noaa_planetary_k_index", "noaa-planetary-k-index.json"),
          "kp_gfz": ("gfz/kp_ap_nowcast", "Kp_ap_nowcast.txt")}


def put(root, kind, t=T_FILE, body=None, name=None):
    folder, sample = SAMPLE[kind]
    ext = "txt" if kind == "kp_gfz" else "json"
    p = root / folder / f"{t:%Y%m%d}" / (name or f"{t:%Y%m%dT%H%M}Z.{ext}.gz")
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(gzip.compress(body if body is not None else (SAMPLES / sample).read_bytes()))
    return p


def filler(root, *keep):
    """keep 밖의 필수 폴더에 이름만 맞는 빈 원본(형식 오류로 건너뜀, DB 영향 없음) — 한 종류만 보는 시험용"""
    early = T_FILE.replace(hour=0)
    for kind in SAMPLE:
        if kind not in keep:
            put(root, kind, early, b"[]")


def full_bundle(root):
    for kind in SAMPLE:
        put(root, kind)


def expected_obs(kind):
    return sources.parse_solar_wind(kind, (SAMPLES / SAMPLE[kind][1]).read_bytes())


def expected_kp(kind, now=T_FILE):
    parse = sources.parse_kp_swpc if kind == "kp_swpc" else sources.parse_kp_gfz
    return parse((SAMPLES / SAMPLE[kind][1]).read_bytes(), now)


def count(conn, table, where="1=1", args=()):
    cur = conn.cursor()
    cur.execute(dialect.q(conn, f"SELECT COUNT(*) FROM {table} WHERE {where}"), args)
    return cur.fetchone()[0]


def obs_row(conn, kind, o):
    cur = conn.cursor()
    cur.execute(dialect.q(conn, "SELECT speed_kms, density_cc, bz_gsm_nt, bt_nt, fetched_at FROM observations"
                                " WHERE kind = ? AND satellite = ? AND observed_at = ?"),
                (kind, o.satellite, dialect.ts(conn, o.observed_at)))
    r = cur.fetchone()
    return tuple(r[:4]), dialect.from_db(r[4])


def test_넣기_정식_수집기와_같은_읽기(conn, tmp_path):
    full_bundle(tmp_path)
    r = import_bundle(conn, tmp_path)
    assert r.errors == []
    for kind in ("plasma", "mag"):
        rows = expected_obs(kind)
        assert rows, "샘플에 active 행이 있어야 시험이 뜻이 있음"
        assert r.added[kind] == len(rows) == count(conn, "observations", "kind = ?", (kind,))
        _, fetched = obs_row(conn, kind, rows[0])
        assert fetched == T_FILE  # fetched_at = 받은 시각(파일 이름)
    assert r.added["kp_swpc"] == len(expected_kp("kp_swpc")) > 0
    assert r.added["kp_gfz"] == len(expected_kp("kp_gfz")) > 0
    assert count(conn, "labels") == r.added["kp_swpc"] + r.added["kp_gfz"]
    v = expected_kp("kp_swpc")[0]
    h = label_history(conn, v.block_start)
    assert any(x.source_ref.startswith("euclid:swpc/noaa_planetary_k_index/") and x.received_at == T_FILE for x in h)


def test_다시_돌려도_늘지_않음(conn, tmp_path):
    full_bundle(tmp_path)
    import_bundle(conn, tmp_path)
    before = (count(conn, "observations"), count(conn, "labels"))
    r = import_bundle(conn, tmp_path)
    assert (count(conn, "observations"), count(conn, "labels")) == before
    assert sum(r.added.values()) == 0
    assert r.skipped["plasma"] == len(expected_obs("plasma"))


def test_묶음_안에서_겹친_분은_먼저_받은_값_하나(conn, tmp_path):
    put(tmp_path, "plasma")
    later = T_FILE.replace(minute=38)
    rows = json.loads((SAMPLES / "rtsw_wind_1m.json").read_bytes())
    for row in rows:
        if isinstance(row.get("proton_speed"), (int, float)):
            row["proton_speed"] += 100  # 나중 판에서 값이 바뀐 경우
    put(tmp_path, "plasma", later, json.dumps(rows).encode())
    filler(tmp_path, "plasma")
    r = import_bundle(conn, tmp_path)
    exp = expected_obs("plasma")
    assert r.added["plasma"] == len(exp) == count(conn, "observations")
    vals, fetched = obs_row(conn, "plasma", exp[0])
    assert fetched == T_FILE and vals[0] == exp[0].speed_kms


def test_이미_DB에_있는_분은_건너뛰고_값을_그대로(conn, tmp_path):
    exp = expected_obs("plasma")
    official = datetime(2026, 11, 19, 9, 0, tzinfo=UTC)
    changed = [sources.Observation(o.kind, o.satellite, o.observed_at, (o.speed_kms or 0) + 1, o.density_cc)
               if i == 0 else o for i, o in enumerate(exp)]
    store.save_observations(conn, changed, official)  # 정식 수집기가 먼저 넣은 값(첫 분만 다름)
    put(tmp_path, "plasma")
    filler(tmp_path, "plasma")
    r = import_bundle(conn, tmp_path)
    assert r.added["plasma"] == 0
    assert r.skipped["plasma"] == len(exp)
    assert r.differ["plasma"] == 1  # 겹친 구간에서 값이 다른 분의 수
    vals, fetched = obs_row(conn, "plasma", exp[0])
    assert fetched == official and vals[0] == changed[0].speed_kms  # 덮어쓰지 않음


def test_정답은_덮어쓰지_않고_이력으로(conn, tmp_path):
    v = expected_kp("kp_swpc")[-1]
    official_at = datetime(2026, 11, 20, 0, 0, tzinfo=UTC)
    other = 9.0 if v.kp != 9.0 else 0.0
    store.save_labels(conn, [sources.KpValue(v.block_start, v.status, v.source, other)], "last-modified:x", official_at)
    put(tmp_path, "kp_swpc")
    filler(tmp_path, "kp_swpc")
    import_bundle(conn, tmp_path)
    h = label_history(conn, v.block_start)
    assert [(x.kp, x.source_ref) for x in h if x.source == v.source][0] == (other, "last-modified:x")  # 있던 행 그대로
    assert any(x.kp == v.kp and x.source_ref.startswith("euclid:") for x in h)  # 옮긴 값은 이력으로 더해짐
    best = best_label(conn, v.block_start)
    assert (best.kp, best.received_at) == (other, official_at)  # 늦게 받은 정식 값이 그대로 가장 좋은 정답


def test_형식_오류는_그_파일만_건너뜀(conn, tmp_path, capsys):
    full_bundle(tmp_path)
    t2 = T_FILE.replace(minute=48)
    bad_gzip = tmp_path / "swpc/rtsw_mag_1m/20261119" / f"{t2:%Y%m%dT%H%M}Z.json.gz"
    bad_gzip.write_bytes(b"not gzip")
    put(tmp_path, "kp_swpc", t2, b'{"not": "a list"}')
    put(tmp_path, "plasma", name="latest.json.gz")
    (tmp_path / "himawari").mkdir()
    (tmp_path / "himawari" / "x.png").write_bytes(b"png")  # 네 폴더 밖은 보지 않음
    r = import_bundle(conn, tmp_path)
    assert len(r.errors) == 3
    assert any("rtsw_mag_1m" in e for e in r.errors) and any("latest.json.gz" in e for e in r.errors)
    assert r.added["plasma"] == len(expected_obs("plasma"))  # 나머지는 들어감
    assert r.added["mag"] == len(expected_obs("mag"))


def test_main_형식_오류가_있으면_종료_코드_1(tmp_path, capsys):
    from db.migrate import connect, migrate

    db_path = str(tmp_path / "t.db")
    c = connect(db_path)
    migrate(c)
    c.close()
    bundle = tmp_path / "b"
    full_bundle(bundle)
    assert main(["x", str(bundle), db_path]) == 0
    put(bundle, "mag", name="broken.json.gz")
    assert main(["x", str(bundle), db_path]) == 1
    out = capsys.readouterr().out
    assert "형식 오류로 건너뛴 파일: 1개" in out and "broken.json.gz" in out


def kp_body(block: datetime, kp: float, extra=()) -> bytes:
    rows = [{"time_tag": f"{t:%Y-%m-%dT%H:%M:%S}", "Kp": k, "a_running": 0, "station_count": 8} for t, k in [(block, kp), *extra]]
    return json.dumps(rows).encode()


def test_값이_여러_번_바뀐_정답과_늦은_정식_정답_두_번_실행해도_이력_그대로(conn, tmp_path):
    # Codex 검토 6492acb ③: 같은 블록이 묶음 안에서 2 → 3 → 2로 바뀌고, 그 사이 정식 수집기가 더 늦게 4를 받음
    block = datetime(2026, 11, 19, 3, 0, tzinfo=UTC)
    for minute, kp in [(10, 2.0), (20, 3.0), (30, 2.0)]:
        put(tmp_path, "kp_swpc", T_FILE.replace(minute=minute), kp_body(block, kp))
    filler(tmp_path, "kp_swpc")
    official_at = datetime(2026, 11, 20, 0, 0, tzinfo=UTC)
    store.save_labels(conn, [sources.KpValue(block, "provisional_swpc", "noaa_swpc", 4.0)], "last-modified:x", official_at)
    official = label_history(conn, block)

    import_bundle(conn, tmp_path)
    after_first = label_history(conn, block)
    assert [x.kp for x in after_first] == [4.0, 2.0, 3.0, 2.0]  # 바뀔 때마다 한 행, 정식 값 뒤에 이력으로
    assert after_first[0] == official[0]  # 있던 행(id·값·받은 시각) 그대로
    assert {x.source_ref for x in after_first[1:]} == {f"euclid:swpc/noaa_planetary_k_index/20261119/20261119T08{m}Z.json.gz"
                                                     for m in (10, 20, 30)}
    assert best_label(conn, block).received_at == official_at  # 가장 좋은 정답 = 늦게 받은 정식 값

    r = import_bundle(conn, tmp_path)  # 두 번째 실행
    assert label_history(conn, block) == after_first  # 늘지도 바뀌지도 않음
    assert count(conn, "labels") == 4 and r.added["kp_swpc"] == 0
    assert best_label(conn, block).kp == 4.0


@pytest.mark.parametrize("make,why", [
    (lambda root: None, "묶음 폴더가 없음"),  # 잘못된 루트(없는 폴더)
    (lambda root: root.mkdir(), "필수 폴더 없음"),  # 빈 묶음
    (lambda root: (full_bundle(root), shutil.rmtree(root / "gfz")), "필수 폴더 없음"),  # 네 폴더 중 하나 빠짐
    (lambda root: (full_bundle(root), shutil.rmtree(root / "swpc/rtsw_mag_1m"),
                   (root / "swpc/rtsw_mag_1m").mkdir(), put(root, "mag", name="latest.json.gz")), "유효한 파일"),
])
def test_쓸_수_없는_묶음은_아무것도_넣지_않고_실패(conn, tmp_path, make, why):
    root = tmp_path / "data"
    make(root)
    with pytest.raises(BundleError, match=why):
        import_bundle(conn, root)
    assert count(conn, "observations") == 0 and count(conn, "labels") == 0


def test_main_쓸_수_없는_묶음이면_종료_코드_2(tmp_path, capsys):
    from db.migrate import connect, migrate

    db_path = str(tmp_path / "t.db")
    c = connect(db_path)
    migrate(c)
    c.close()
    assert main(["x", str(tmp_path / "없음"), db_path]) == 2
    assert "아무것도 넣지 않음" in capsys.readouterr().err
