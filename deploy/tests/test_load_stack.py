"""측정 스택 정리(#350, 검토 #351): deploy/load_stack.sh가 어디서 멈춰도 자기가 만든 임시 파일만 지우고, 원래 있던 곡은 남기는가.
가짜 docker·uv로 돌린다(컨테이너를 띄우지 않음). bash 4+ 서버 스크립트라 Linux(CI)에서만."""
import os
import shutil
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
TRACK = "borodin_notturno_musopen.ogg"


def _bash4() -> bool:
    if os.name == "nt" or not shutil.which("bash"):
        return False
    r = subprocess.run(["bash", "-c", "echo ${BASH_VERSINFO[0]}"], capture_output=True, text=True)
    return r.stdout.strip().isdigit() and int(r.stdout.strip()) >= 4


pytestmark = pytest.mark.skipif(not _bash4(), reason="서버 스크립트(bash 4+) — Linux에서 실행(CI)")


def _sandbox(tmp_path: Path, uv_exit: int):
    """저장소 모양 복사본(deploy/load_stack.sh + 곡 원본) + 가짜 docker(부른 것 기록)·uv(uv_exit로 끝남)"""
    d = tmp_path / "repo" / "deploy"
    d.mkdir(parents=True)
    shutil.copy(ROOT / "deploy" / "load_stack.sh", d / "load_stack.sh")
    (d / "compose.yml").write_text("services: {}\n")
    src = tmp_path / "repo" / "web" / "public" / "music"
    src.mkdir(parents=True)
    (src / TRACK).write_bytes(b"song")
    bin_ = tmp_path / "bin"
    bin_.mkdir()
    log = tmp_path / "docker.log"
    (bin_ / "docker").write_text(f'#!/usr/bin/env bash\necho "$*" >> "{log}"\nexit 0\n')
    (bin_ / "uv").write_text(f"#!/usr/bin/env bash\nexit {uv_exit}\n")
    (bin_ / "curl").write_text("#!/usr/bin/env bash\nexit 0\n")
    for f in bin_.iterdir():
        f.chmod(0o755)
    tmpdir = tmp_path / "tmp"
    tmpdir.mkdir()
    env = {**os.environ, "PATH": f"{bin_}:{os.environ['PATH']}", "TMPDIR": str(tmpdir)}
    return d, tmpdir, log, env


def _run(d: Path, env: dict):
    return subprocess.run(["bash", str(d / "load_stack.sh"), "w", "r", "a", "c", "--steps", "1"], env=env,
                          capture_output=True, text=True, timeout=60)


def _left(d: Path, tmpdir: Path) -> list[str]:
    return [p.name for p in [d / ".env.load", *tmpdir.glob("dalmeong-load-photos.*")] if p.exists()]


def test_existing_track_is_kept_and_temps_cleaned(tmp_path):
    d, tmpdir, log, env = _sandbox(tmp_path, uv_exit=0)
    (d / "music").mkdir()
    (d / "music" / TRACK).write_bytes(b"keep")  # 측정이 만든 게 아닌 곡
    r = _run(d, env)
    assert r.returncode != 0 and "이미 있음" in r.stderr
    assert (d / "music" / TRACK).read_bytes() == b"keep"  # 원래 곡은 그대로
    assert _left(d, tmpdir) == []  # 앞에서 만든 환경 파일·사진 폴더는 지움(검토 #351)


def test_failure_after_copy_removes_copied_track(tmp_path):
    d, tmpdir, log, env = _sandbox(tmp_path, uv_exit=1)  # 사진 만들기(uv)에서 실패
    r = _run(d, env)
    assert r.returncode != 0
    assert not (d / "music" / TRACK).exists()  # 측정이 복사한 곡은 지움
    assert _left(d, tmpdir) == []
    assert "down -v" in log.read_text()  # 측정 묶음도 내림


def test_success_removes_everything(tmp_path):
    d, tmpdir, log, env = _sandbox(tmp_path, uv_exit=0)
    r = _run(d, env)
    assert r.returncode == 0, r.stderr
    assert not (d / "music" / TRACK).exists() and _left(d, tmpdir) == []
    assert "-p dalmeong-load" in log.read_text()  # 운영 묶음(dalmeong)이 아닌 측정 묶음
