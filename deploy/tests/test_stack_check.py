"""CI compose 확인(stack_check.sh) 시작 순서 (#348).

취소된 실행은 끝 정리(trap의 down -v)가 끊겨 이 폴더 묶음의 DB 볼륨을 남긴다. 다음 실행은 새 비밀번호로
.env를 만들므로 남은 볼륨에 접속이 거절된다(PR #345 images 실패). 그래서:
- 운영 서버 보호 검사(다른 폴더의 dalmeong 묶음이면 멈춤)가 먼저
- 그다음 같은 묶음 정리(down -v, 볼륨까지)
- 그 뒤에야 띄우기(up)
실제로 남은 볼륨이 있어도 통과하는지는 CI images job이 본다.
"""

from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "stack_check.sh"


def _code_lines() -> list[str]:
    return [ln.strip() for ln in SCRIPT.read_text(encoding="utf-8").splitlines()
            if ln.strip() and not ln.strip().startswith("#")]


def _first(lines: list[str], pred) -> int:
    return next(i for i, ln in enumerate(lines) if pred(ln))


def test_cleanup_after_guard_before_first_up():
    lines = _code_lines()
    guard = _first(lines, lambda ln: "운영 서버에서는 실행하지 않음" in ln and "exit 1" in ln)
    cleanup = _first(lines, lambda ln: ln.startswith("docker compose down") and "-v" in ln.split())
    first_up = _first(lines, lambda ln: ln.startswith("docker compose up"))
    assert guard < cleanup < first_up


def test_cleanup_failure_is_not_hidden():
    """정리가 실패하면 남은 볼륨으로 같은 실패가 되풀이되므로 숨기지 않는다(set -e로 멈춤)."""
    lines = _code_lines()
    cleanup = lines[_first(lines, lambda ln: ln.startswith("docker compose down") and "-v" in ln.split())]
    assert "|| true" not in cleanup


def test_cleanup_failure_stops_before_up(tmp_path):
    """동작으로 확인(Codex #349 지적): 시작 정리(down -v)가 실패하면 스크립트가 비정상 종료하고 up을 부르지 않는다."""
    import os
    import shutil
    import subprocess

    bash = shutil.which("bash")
    if bash is None:
        import pytest
        pytest.skip("bash 없음")
    work = tmp_path / "deploy"
    work.mkdir()
    shutil.copy(SCRIPT, work / "stack_check.sh")  # 저장소 deploy/에 .env를 만들지 않게 복사본으로
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    calls = tmp_path / "calls.txt"
    fake = bin_dir / "docker"
    fake.write_text(
        "#!/usr/bin/env bash\n"
        f'echo "$*" >> "{calls.as_posix()}"\n'
        'case "$1 $2" in\n'
        '  "ps "*) exit 0;;\n'            # 다른 폴더 dalmeong 묶음 없음
        '  "compose down") exit 1;;\n'   # 시작 정리 실패
        "esac\n"
        "exit 0\n",
        encoding="utf-8",
    )
    fake.chmod(0o755)
    env = {**os.environ, "PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}"}
    r = subprocess.run([bash, str(work / "stack_check.sh"), "w", "r", "a", "c"],
                       env=env, capture_output=True, text=True, timeout=30)
    assert r.returncode != 0
    seen = calls.read_text(encoding="utf-8").splitlines()
    assert any(s.startswith("compose down") for s in seen)
    assert not any(s.startswith("compose up") for s in seen)
