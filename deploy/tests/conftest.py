"""서버 스크립트 시험은 서버와 같은 파이썬으로 돈다 (이슈 #159).

서버(Amazon Linux 2023)의 `python3`는 3.9.25다. 테스트가 돌리는 bash 서버 스크립트 속 `python3`가
CI 러너의 새 파이썬(3.12+)을 쓰면 3.10 이상 전용 기능(`datetime.UTC` 등)을 놓친다.
그래서 Linux에서는 `PATH` 맨 앞에 `python3` → 파이썬 3.9(uv가 관리하는 것) 링크를 둔다.
uv로 3.9를 못 찾으면 받는다(`uv python install 3.9`). CI에서 끝내 못 구하면 실패, 로컬이면 그대로 둔다.
"""
from __future__ import annotations

import os
import shutil
import subprocess
from pathlib import Path

import pytest

SERVER_PYTHON = "3.9"


def history_rows(sql: str) -> dict:
    """관측소 기록(#85): 서버 스크립트가 psql로 넣은 SQL을 마이그레이션한 SQLite에 그대로 넣고 두 표를 읽는다.
    표의 CHECK(종류·결과·https)도 함께 확인된다. 반환: {"runs": [dict…], "events": [dict…]}(넣은 순서)"""
    from db.migrate import connect_sqlite, migrate

    conn = connect_sqlite(":memory:")
    migrate(conn)
    conn.executescript(sql)
    out = {}
    for table, key in [("model_runs", "runs"), ("model_events", "events")]:
        cur = conn.execute(f"SELECT * FROM {table} ORDER BY id")
        cols = [c[0] for c in cur.description]
        out[key] = [dict(zip(cols, r, strict=True)) for r in cur.fetchall()]
    conn.close()
    return out


def find_python39() -> str | None:
    """uv가 관리하는 파이썬 3.9 실행 파일 경로. 없으면 받아 본다."""
    uv = shutil.which("uv")
    if not uv:
        return None
    for cmd in (["python", "find", SERVER_PYTHON], ["python", "install", SERVER_PYTHON]):
        r = subprocess.run([uv, *cmd], capture_output=True, text=True)
        if cmd[1] == "install" and r.returncode == 0:
            r = subprocess.run([uv, "python", "find", SERVER_PYTHON], capture_output=True, text=True)
        path = r.stdout.strip().splitlines()[-1] if r.returncode == 0 and r.stdout.strip() else ""
        if path and Path(path).exists():
            return path
    return None


@pytest.fixture(scope="session")
def python39() -> str | None:
    path = find_python39()
    if path is None and os.environ.get("CI"):
        pytest.fail("CI에서 파이썬 3.9를 구하지 못함(uv python install 3.9) — 서버 파이썬과 같은 판으로 시험해야 함")
    return path


@pytest.fixture(scope="session", autouse=True)
def server_python_on_path(python39, tmp_path_factory):
    """Linux에서만: 테스트가 돌리는 서버 스크립트의 `python3`를 3.9로."""
    if os.name == "nt" or python39 is None:
        yield None
        return
    shim = tmp_path_factory.mktemp("server-python")
    (shim / "python3").symlink_to(python39)
    old = os.environ["PATH"]
    os.environ["PATH"] = f"{shim}{os.pathsep}{old}"
    try:
        yield shim
    finally:
        os.environ["PATH"] = old
