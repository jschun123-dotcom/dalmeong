"""api 계약 시험의 공통 준비. Docker·네트워크 없이 돈다.

- 작은 ONNX 모델: training/train.py의 fit·to_onnx로 만든다(입력 이름 X 계약이 학습 쪽과 같은지도 함께 확인).
- DB: 마이그레이션한 SQLite 파일. collector_runs는 #19가 추가할 표로, 여기서는 api가 기대하는 모양으로 만든다.
"""

from __future__ import annotations

from datetime import UTC, datetime

import numpy as np
import pytest
from fastapi.testclient import TestClient

from api import model as model_mod
from api.main import create_app
from db import dialect
from db.migrate import connect_sqlite, migrate

VERSION = "2026-11-23-01"

# #19가 마이그레이션(0002)으로 만드는 표 (api/store.py 설명과 같은 모양). 0002가 이미 만들었으면 그대로 둔다
COLLECTOR_RUNS_SQL = ("CREATE TABLE IF NOT EXISTS collector_runs (id INTEGER PRIMARY KEY AUTOINCREMENT,"
                      " finished_at TIMESTAMPTZ NOT NULL, ok BOOLEAN NOT NULL, detail TEXT)")


def utc(*args) -> datetime:
    return datetime(*args, tzinfo=UTC)


def at(text: str) -> datetime:
    """"2026-11-24T06:10:12Z" → datetime"""
    return datetime.fromisoformat(text)


@pytest.fixture(scope="session")
def onnx_bytes() -> bytes:
    from training import train

    rng = np.random.default_rng(0)
    X = np.column_stack([rng.uniform(300, 800, 400), rng.uniform(1, 20, 400), rng.uniform(-20, 20, 400),
                         rng.uniform(1, 30, 400), rng.uniform(0, 9, 400)]).astype(np.float32)
    X[::7, 0] = np.nan  # 결측 처리 경로도 학습되게
    y = (0.8 * X[:, 4] - 0.05 * np.nan_to_num(X[:, 2])).astype(np.float32)
    params = dict(train.HGB_PARAMS, max_iter=20)
    return train.to_onnx(train.fit(X, y, params))


@pytest.fixture
def model_dir(tmp_path, onnx_bytes):
    d = tmp_path / "models"
    (d / VERSION).mkdir(parents=True)
    (d / VERSION / "model.onnx").write_bytes(onnx_bytes)
    return d


@pytest.fixture
def model(model_dir):
    m = model_mod.load(str(model_dir), VERSION)
    assert m is not None
    return m


class DB:
    """시험용 SQLite 파일 DB. 행 넣기 도구."""

    def __init__(self, path):
        self.url = str(path)
        conn = connect_sqlite(self.url)
        migrate(conn)
        conn.close()

    def run(self, sql, params=()):
        conn = connect_sqlite(self.url)
        conn.execute(sql, params)
        conn.commit()
        conn.close()

    def issued(self, target_start: str, issued_at: str, kp: float, model_version: str = VERSION):
        self.run("INSERT INTO predictions (target_start, issued_at, status, model_version, kp,"
                 " speed_kms, density_cc, bz_gsm_nt, bt_nt, kp_prev, kp_prev_source)"
                 " VALUES (?, ?, 'issued', ?, ?, 450, 5, -2, 6, 2.33, 'noaa_swpc')",
                 (dialect.to_text(at(target_start)), dialect.to_text(at(issued_at)), model_version, kp))

    def input_missing(self, target_start: str, issued_at: str):
        self.run("INSERT INTO predictions (target_start, issued_at, status, reason)"
                 " VALUES (?, ?, 'input_missing', 'kp_prev 없음')",
                 (dialect.to_text(at(target_start)), dialect.to_text(at(issued_at))))

    def collector_table(self):
        self.run(COLLECTOR_RUNS_SQL)

    def collector_run(self, finished_at: str, ok: bool):
        self.run("INSERT INTO collector_runs (finished_at, ok) VALUES (?, ?)",
                 (dialect.to_text(at(finished_at)), ok))


@pytest.fixture
def db(tmp_path):
    return DB(tmp_path / "test.sqlite")


class Clock:
    def __init__(self, now: datetime):
        self.now = now

    def __call__(self) -> datetime:
        return self.now

    def set(self, text: str):
        self.now = at(text)


@pytest.fixture
def clock():
    return Clock(utc(2026, 11, 24, 6, 12, 3))


@pytest.fixture
def client(model, db, clock):
    """모델 있음 + DB 있음."""
    return TestClient(create_app(model, database_url=lambda: db.url, clock=clock))


@pytest.fixture
def client_no_model(db, clock):
    return TestClient(create_app(None, load_model=False, database_url=lambda: db.url, clock=clock))
