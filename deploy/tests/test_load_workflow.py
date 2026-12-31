"""부하 시험 워크플로(load-test.yml, #34)의 규칙. 실제로 돌리지 않고 파일 모양만 본다(실행은 사람이 Actions에서).

- main 대상 수동 실행만, self-hosted job은 main일 때만 (AGENTS.md 보안, ARCHITECTURE 6-1)
- 서버를 바꾸는 job(restart)만 lightsail-state 그룹·실행 중 취소 안 함, 읽기만 하는 job은 그룹 밖(배포를 막지 않음)
- 가짜 접속은 검사 러너(ci)에서(운영 서버 측정에 섞이지 않게), 입력은 env로만, 가짜 접속 수 상한 30
"""
import json
import os
import re
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

REPO = Path(__file__).resolve().parents[2]
WORKFLOW = REPO / ".github" / "workflows" / "load-test.yml"


BASH = pytest.mark.skipif(os.name == "nt" or not shutil.which("bash"), reason="bash 시험 — Linux에서 실행(CI)")
ENV = {"PATH": "/usr/bin:/bin", "LANG": "C.UTF-8"}


def _guard(**env) -> subprocess.CompletedProcess:
    run = _jobs()["guard"]["steps"][1]["run"]
    return subprocess.run(["bash", "-c", run], env={**ENV, "CLIENTS": "30", "DURATION": "300", "URL": "https://example.org", **env},
                          capture_output=True, text=True, encoding="utf-8")


def _wf() -> dict:
    return yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))


def _jobs() -> dict:
    return _wf()["jobs"]


def _self_hosted(job: dict) -> bool:
    return "self-hosted" in json.dumps(job.get("runs-on"))


def _needs(job: dict) -> list:
    n = job.get("needs", [])
    return [n] if isinstance(n, str) else n


def _reaches_guard(name: str, jobs: dict) -> bool:
    return name == "guard" or any(_reaches_guard(n, jobs) for n in _needs(jobs[name]))


def test_수동_실행만():
    on = _wf()[True]  # yaml은 'on'을 True로 읽는다
    assert set(on) == {"workflow_dispatch"}


def test_guard는_main이_아니면_실패():
    run = _jobs()["guard"]["steps"][0]["run"]
    assert "refs/heads/main" in run and "exit 1" in run


def test_self_hosted_job은_main일_때만_guard_뒤에():
    jobs = _jobs()
    hosted = [n for n, j in jobs.items() if j["runs-on"] == ["self-hosted", "lightsail"]]
    assert set(hosted) == {"restart", "server", "report"}
    for n in hosted:
        assert "github.ref == 'refs/heads/main'" in jobs[n]["if"]
        assert _reaches_guard(n, jobs)


def test_서버를_바꾸는_restart만_lightsail_state():
    jobs = _jobs()
    assert jobs["restart"]["concurrency"] == {"group": "lightsail-state", "cancel-in-progress": False}
    assert "inputs.scenario == 'restart'" in jobs["restart"]["if"]
    for n in ("load", "server", "report", "guard"):
        assert "concurrency" not in jobs[n]  # 읽기만 하는 job이 배포 job을 기다리게 하지 않음


def test_가짜_접속은_검사_러너에서():
    assert _jobs()["load"]["runs-on"] == ["self-hosted", "ci"]
    assert "room_load" in json.dumps(_jobs()["load"]["steps"])


def test_서버_job은_읽기_스크립트만():
    runs = [s["run"] for s in _jobs()["server"]["steps"] if "run" in s]
    assert runs == ['deploy/load_server_stats.sh "$START" "$END" server-stats']
    text = (REPO / "deploy" / "load_server_stats.sh").read_text(encoding="utf-8")
    for bad in ("restart", " rm ", "up -d", "down", "kill", "sudo", ".env"):
        assert bad not in text


def test_입력은_env로만():
    for name, job in _jobs().items():
        for s in job.get("steps", []):
            assert "${{" not in s.get("run", ""), f"{name}: run 안에 식이 직접 들어감"


@BASH
@pytest.mark.parametrize("clients, ok", [("1", True), ("30", True), ("31", False), ("0", False), ("3x", False)])
def test_가짜_접속_수_1에서_30(clients, ok):
    r = _guard(CLIENTS=clients)
    assert (r.returncode == 0) is ok, r.stdout + r.stderr


@BASH
@pytest.mark.parametrize("duration, ok", [("30", True), ("1200", True), ("29", False), ("1201", False)])
def test_유지_초_30에서_1200(duration, ok):
    assert (_guard(DURATION=duration).returncode == 0) is ok


@BASH
@pytest.mark.parametrize("url, ok", [("https://jsc.eta.pyhub.kr", True), ("http://jsc.eta.pyhub.kr", False), ("https://a.kr;echo x", False), ("https://a.kr/path", False)])
def test_주소_형식(url, ok):
    assert (_guard(URL=url).returncode == 0) is ok


@BASH
def test_서버_읽기_스크립트는_시각_형식을_먼저_확인(tmp_path):
    r = subprocess.run(["bash", str(REPO / "deploy" / "load_server_stats.sh"), "10", "5", str(tmp_path / "out")],
                       env=ENV, capture_output=True, text=True, encoding="utf-8")
    assert r.returncode == 1 and re.search("시작 < 끝", r.stdout)
    assert not (tmp_path / "out").exists()  # 확인 전에는 아무것도 만들지 않음
