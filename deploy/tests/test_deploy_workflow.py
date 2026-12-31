"""배포 워크플로(deploy.yml)의 규칙: 실행 이름에 태그, 성공했을 때만 릴리스, 릴리스는 호스팅 러너·최소 권한 (#22).

워크플로를 실제로 돌리지 않고 파일 모양만 본다(실제 실행은 태그 push 때 Actions).
"""
from pathlib import Path

import yaml

WORKFLOW = Path(__file__).resolve().parents[2] / ".github" / "workflows" / "deploy.yml"


def _wf() -> dict:
    return yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))


def test_run_name_shows_tag():
    run_name = _wf()["run-name"]
    assert run_name.startswith("배포 ")
    assert "github.ref_name" in run_name and "inputs.tag" in run_name  # push는 태그 이름, 수동은 입력한 태그


def test_tag_message_goes_to_summary():
    verify = _wf()["jobs"]["verify"]
    step = next(s for s in verify["steps"] if s.get("id") == "msg")
    assert "contents:subject" in step["run"] and "GITHUB_STEP_SUMMARY" in step["run"]
    assert verify["outputs"]["msg"] == "${{ steps.msg.outputs.msg }}"


def test_release_only_after_successful_deploy_on_server_runner():
    wf = _wf()
    assert wf["permissions"] == {"contents": "read"}  # 기본은 읽기만
    job = wf["jobs"]["release"]
    assert job["needs"] == ["verify", "deploy"]
    # 배포 실패·건너뜀이면 실행 안 됨: if에 상태 함수가 없으면 GitHub이 success()를 붙임(ref 조건만 있음, #278)
    assert not any(f in job.get("if", "") for f in ("always()", "failure()", "cancelled()", "success()"))
    assert job["runs-on"] == ["self-hosted", "lightsail"]  # 쓰기 권한 — 신뢰 이벤트만 받는 운영 러너(#278)
    assert job["permissions"] == {"contents": "write"}  # 릴리스에 필요한 것만
    run = job["steps"][-1]["run"]
    assert "--generate-notes" in run and "--notes-start-tag" in run and "--verify-tag" in run
    assert "--with-token" in run  # 토큰은 stdin으로만


def test_inputs_only_through_env():
    for name, job in _wf()["jobs"].items():
        for st in job["steps"]:
            assert "${{" not in st.get("run", ""), (name, st.get("name"))
