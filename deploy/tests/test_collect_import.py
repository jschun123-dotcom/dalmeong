"""임시 수집기 자료 옮기기 워크플로·서버 스크립트 규칙 (이슈 #128).

워크플로는 파일 모양만 본다(실제 실행은 병합 뒤 Actions 버튼). 서버 스크립트는 잘못된 입력을 아무것도 하기 전에 거르는지만 본다.
"""
import os
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

from deploy.release_asset import pick_asset

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github" / "workflows" / "collect-import.yml"


def _wf() -> dict:
    return yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))


def test_main_대상_수동_실행만():
    wf = _wf()
    on = wf.get("on", wf.get(True))  # yaml에서 on은 True로 읽힘
    assert list(on) == ["workflow_dispatch"]
    guard = wf["jobs"]["guard"]
    assert guard["runs-on"] == ["self-hosted", "ci"] and "refs/heads/main" in guard["steps"][0]["run"]
    job = wf["jobs"]["import"]
    assert job["needs"] == "guard" and job["if"] == "github.ref == 'refs/heads/main'"


def test_서버_job은_lightsail_state_순서대로_취소_안_함():
    job = _wf()["jobs"]["import"]
    assert job["runs-on"] == ["self-hosted", "lightsail"]
    assert job["concurrency"] == {"group": "lightsail-state", "cancel-in-progress": False}
    assert job["permissions"] == {"contents": "read"}


def test_입력은_env로만_토큰은_stdin으로만():
    for name, job in _wf()["jobs"].items():
        for st in job["steps"]:
            assert "${{" not in st.get("run", ""), (name, st.get("name"))
    run = _wf()["jobs"]["import"]["steps"][-1]["run"]
    assert run.startswith("printf '%s\\n' \"$TOKEN\" |")


def test_넣기_전에_배포된_이미지의_모듈부터_확인():
    sh = (ROOT / "deploy" / "collect_import.sh").read_text(encoding="utf-8")
    check = sh.index('"$PY" -c "import collector.obs.import_bundle, psycopg"')
    run = sh.index('"$PY" -m collector.obs.import_bundle /import')
    assert check < run and "v* 태그를 먼저 배포" in sh[check:run]


def test_컨테이너_안_실행은_이미지의_venv_python으로():
    # 의존성(psycopg)은 /app/.venv에만 있음 — 시스템 python이면 ModuleNotFoundError(run 45180221453). compose의 migrate와 같은 실행 파일
    sh = (ROOT / "deploy" / "collect_import.sh").read_text(encoding="utf-8")
    compose = yaml.safe_load((ROOT / "deploy" / "compose.yml").read_text(encoding="utf-8"))
    venv_py = compose["services"]["migrate"]["command"][0]
    assert "PY=" + venv_py + "\n" in sh
    runs = [ln for ln in sh.replace("\\\n", " ").splitlines() if ln.lstrip().startswith("docker compose run")]
    assert len(runs) == 2
    for ln in runs:
        after = ln.split(" collector ", 1)[1].split()
        assert after[0] == '"$PY"', ln


def test_tar_gz_자산은_정확히_하나():
    one = {"assets": [{"name": "a.tar.gz", "url": "u"}, {"name": "notes.txt"}]}
    assert pick_asset(one)["name"] == "a.tar.gz"
    for bad in ({"assets": []}, {"assets": [{"name": "a.tar.gz"}, {"name": "b.tar.gz"}]}):
        with pytest.raises(SystemExit):
            pick_asset(bad)


def _bash4() -> bool:
    if os.name == "nt" or not shutil.which("bash"):
        return False
    r = subprocess.run(["bash", "-c", "echo ${BASH_VERSINFO[0]}"], capture_output=True, text=True)
    return r.stdout.strip().isdigit() and int(r.stdout) >= 4


@pytest.mark.skipif(not _bash4(), reason="서버 스크립트(bash 4+) — Linux에서 실행(CI)")
@pytest.mark.parametrize("tag,sha,why", [
    ("v0.9.0", "a" * 64, "data-로 시작"),  # 배포 태그 모양은 받지 않음
    ("data-1;rm", "a" * 64, "data-로 시작"),
    ("data-128", "A" * 64, "sha256"),
    ("data-128", "a" * 63, "sha256"),
])
def test_잘못된_입력은_아무것도_하기_전에_실패(tmp_path, tag, sha, why):
    env = {**os.environ, "TAG": tag, "SHA256": sha, "GITHUB_REPOSITORY": "o/r", "SRV": str(tmp_path / "없음")}
    r = subprocess.run(["bash", str(ROOT / "deploy" / "collect_import.sh")], input="tok\n", env=env,
                       capture_output=True, text=True)
    assert r.returncode == 1 and why in r.stderr
