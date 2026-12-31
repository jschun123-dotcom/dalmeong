"""DB → live.csv 계약 (이슈 #23, ARCH 4-1 학습 정의). 기대값은 손 계산.

- 태양풍: 예보 발행과 같은 규칙(직전 180분 평균, 유효 90분 미만 결측)
- 한 블록 전 Kp·목표: 가장 좋은 정답(definitive > provisional_gfz > provisional_swpc)
- 형식: 기반 묶음과 같은 열 → read_csv로 그대로 읽힌다
"""
from datetime import UTC, datetime, timedelta

import numpy as np

from collector.obs.sources import Observation
from collector.obs.store import save_observations
from db.labels import add_label
from db.tests.conftest import backend, conn  # noqa: F401
from training import export
from training.build_base import read_csv

T = datetime(2026, 11, 24, 6, tzinfo=UTC)
H3 = timedelta(hours=3)


def label(conn, block, status, kp, ref="r"):
    source = {"provisional_swpc": "noaa_swpc", "provisional_gfz": "gfz_nowcast", "definitive": "gfz_definitive"}[status]
    add_label(conn, block, status, source, ref, kp, block + timedelta(hours=4))


def test_export_rows_hand_computed(backend, conn):
    prev = T - H3
    save_observations(conn, [Observation("plasma", "SOLAR1", prev + timedelta(minutes=i),
                                         speed_kms=400.0 if i < 90 else 500.0, density_cc=5.0) for i in range(180)], T)
    save_observations(conn, [Observation("mag", "SOLAR1", prev + timedelta(minutes=i), bz_gsm_nt=-2.0, bt_nt=4.0)
                             for i in range(89)], T)  # 89분 → 결측
    label(conn, T - 2 * H3, "provisional_swpc", 2.0)
    label(conn, T - 2 * H3, "provisional_gfz", 2.333)   # 학습 입력은 더 좋은 정답(GFZ)
    label(conn, T, "provisional_swpc", 3.667)          # 목표
    label(conn, T + H3, "provisional_swpc", 4.0)       # 관측 없는 블록: 태양풍 모두 결측, kp_prev 없음
    r = export.export_rows(conn)
    assert r["t"].astype("datetime64[h]").astype(str).tolist() == [
        "2026-11-24T00", "2026-11-24T06", "2026-11-24T09"]  # 정답이 있는 블록 전부 (00시는 kp_prev 블록 자신)
    i = 1
    assert (r["v"][i], r["n"][i]) == (450.0, 5.0)
    assert np.isnan(r["bz_gsm"][i]) and np.isnan(r["bt"][i])
    assert r["kp_prev"][i] == np.float32(2.333) and r["kp_prev_status"][i] == "provisional_gfz"
    assert r["kp_target"][i] == np.float32(3.667) and r["kp_target_status"][i] == "provisional_swpc"
    assert np.isnan(r["v"][2]) and np.isnan(r["kp_prev"][2]) and r["kp_prev_status"][2] == ""


def test_export_file_reads_back_with_base_reader(backend, conn, tmp_path):
    if backend.kind != "sqlite":
        return  # 파일 형식만 보는 시험: DB 하나면 충분
    label(conn, T, "definitive", 5.0)
    db = tmp_path / "x.sqlite"
    import sqlite3
    conn.backup(sqlite3.connect(db))
    export.main(str(db), str(tmp_path / "out"))
    d = read_csv(tmp_path / "out" / "live.csv")
    assert d["t"].astype(str).tolist() == ["2026-11-24T06"] and d["kp_target"][0] == 5.0
    assert (tmp_path / "out" / "live_manifest.json").exists()
