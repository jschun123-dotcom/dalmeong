"""러너 규칙 (#278, ARCHITECTURE 6-1, AGENTS.md 보안).

- 모든 job은 검사 러너 `[self-hosted, ci]` 아니면 운영 러너 `[self-hosted, lightsail]` 둘 중 하나(호스팅 러너·다른 이름표 없음)
- PR·브랜치 push(main 포함)로 시작하는 워크플로는 job 전부 검사 러너
- 검사 러너 job은 어느 워크플로든 쓰기 권한·비밀값 없음(PR 코드가 남긴 프로세스가 있을 수 있음 — Codex 7e6b54f 지적 1)
- 그 밖의 워크플로(`v*` 태그 push·schedule·workflow_dispatch만): 판정 job(guard·verify)은 검사 러너, 나머지는 운영 러너.
  운영 러너 job은 검사 러너의 판정을 needs로 거치고, job `if`에 ref 조건(main, 태그 배포는 v* 태그)도 둔다
  (if는 GitHub 서버가 평가 — 판정이 속아도 비main ref는 운영 러너에 안 감)
  — main에 없는 코드가 운영 러너에 닿기 전에 막힘(Codex bf33304 지적 1)
- compose 확인(stack_check.sh)은 운영 러너에서 돌지 않는다(묶음 이름 dalmeong이 같아 down -v가 운영 볼륨을 지움)
"""

import re
from pathlib import Path

import pytest

yaml = pytest.importorskip("yaml")

WORKFLOWS = Path(__file__).resolve().parents[2] / ".github" / "workflows"
CI = ["self-hosted", "ci"]
SERVER = ["self-hosted", "lightsail"]


def _load(path: Path) -> tuple[dict, dict]:
    wf = yaml.safe_load(path.read_text(encoding="utf-8"))
    on = wf.get("on", wf.get(True))  # YAML 1.1은 on을 True로 읽음
    return (on if isinstance(on, dict) else {k: None for k in ([on] if isinstance(on, str) else on)}), wf["jobs"]


def _starts_from_code_change(on: dict) -> bool:
    """PR이나 브랜치 push(main 포함)로 시작하나 — 태그만 받는 push는 아님."""
    if "pull_request" in on or "pull_request_target" in on:
        return True
    push = on.get("push", False)
    if push is False:
        return False
    return not (isinstance(push, dict) and "tags" in push and "branches" not in push)


ALL = sorted(WORKFLOWS.glob("*.yml"))
# 신뢰 이벤트 워크플로에서 판정이 아닌데 검사 러너에 두는 job(사람 11/23).
# 부하 시험의 가짜 접속은 운영 서버와 다른 인스턴스에서 해야 서버 측정값에 부하 만드는 쪽의 CPU·메모리가 섞이지 않는다.
# 비밀값·쓰기 권한이 없고(위 검사 그대로 적용) 서버를 바꾸지 않으며 guard 뒤에서만 돈다.
CI_EXCEPTIONS = {("load-test.yml", "load")}


def test_found_workflows():
    assert {p.name for p in ALL} >= {"ci.yml", "deploy.yml", "model.yml", "rollback.yml", "backup.yml"}


@pytest.mark.parametrize("path", ALL, ids=lambda p: p.name)
def test_every_job_is_ci_or_server_runner(path):
    _, jobs = _load(path)
    for name, job in jobs.items():
        assert job["runs-on"] in (CI, SERVER), f"{path.name}:{name} runs-on={job['runs-on']}"


def _writes(perms) -> list[str]:
    if perms in ("write-all",):
        return ["write-all"]
    return [k for k, v in (perms or {}).items() if v == "write"] if isinstance(perms, dict) else []


@pytest.mark.parametrize("path", ALL, ids=lambda p: p.name)
def test_ci_runner_jobs_have_no_write_or_secrets(path):
    wf = yaml.safe_load(path.read_text(encoding="utf-8"))
    for name, job in wf["jobs"].items():
        if job["runs-on"] != CI:
            continue
        assert "permissions" in wf and not _writes(wf["permissions"]), path.name  # 기본(쓰기 포함) 권한 금지
        assert not _writes(job.get("permissions")), f"{path.name}:{name} 쓰기 권한"
        assert "secrets." not in yaml.safe_dump(job), f"{path.name}:{name} 비밀값"


@pytest.mark.parametrize("path", ALL, ids=lambda p: p.name)
def test_code_change_workflows_only_on_ci_runner(path):
    on, jobs = _load(path)
    if _starts_from_code_change(on):
        for name, job in jobs.items():
            assert job["runs-on"] == CI, f"{path.name}:{name} PR·브랜치 push인데 {job['runs-on']}"


def _needs(job) -> list[str]:
    n = job.get("needs", [])
    return [n] if isinstance(n, str) else list(n)


@pytest.mark.parametrize("path", ALL, ids=lambda p: p.name)
def test_trusted_event_workflows_gate_on_ci_before_server(path):
    on, jobs = _load(path)
    if _starts_from_code_change(on):
        return
    assert set(on) <= {"push", "schedule", "workflow_dispatch"}, path.name
    if "push" in on:
        assert set(on["push"]) == {"tags"} and all(t.startswith("v") for t in on["push"]["tags"]), path.name
    for name, job in jobs.items():
        if (path.name, name) in CI_EXCEPTIONS:
            assert job["runs-on"] == CI and "guard" in _needs(job), f"{path.name}:{name} 예외도 검사 러너·guard 뒤"
            continue
        if job["runs-on"] == CI:
            assert name in {"guard", "verify"}, f"{path.name}:{name} 신뢰 이벤트 워크플로의 검사 러너 job은 판정만"
            assert not _needs(job), f"{path.name}:{name} 판정은 맨 앞"
            continue
        seen, todo = set(), _needs(job)
        while todo:
            n = todo.pop()
            if n not in seen:
                seen.add(n)
                todo += _needs(jobs[n])
        gated = any(jobs[n]["runs-on"] == CI for n in seen)
        has_gate = any(j["runs-on"] == CI for j in jobs.values())
        assert gated or not has_gate, f"{path.name}:{name} 운영 러너 job이 판정(검사 러너)을 거치지 않음"
        # 검사 러너가 판정을 '성공'으로 속여도 ref가 main·v* 태그가 아니면 GitHub 서버가 job을 거름(Codex 36368d7)
        cond = str(job.get("if", ""))
        assert "github.ref == 'refs/heads/main'" in cond, f"{path.name}:{name} job if에 main ref 조건 없음"
        if "push" in on:
            assert gated, f"{path.name}:{name} 태그 배포는 verify(main 포함 확인)를 거쳐야 함"
            assert "startsWith(github.ref, 'refs/tags/v')" in cond and "github.event_name == 'push'" in cond, name


def test_deploy_build_requires_ci_success_for_same_commit():
    wf = yaml.safe_load((WORKFLOWS / "deploy.yml").read_text(encoding="utf-8"))
    build = wf["jobs"]["build"]
    assert build["needs"] == "verify" and build["permissions"]["actions"] == "read"
    steps = [st.get("run", "") for st in build["steps"]]
    i = next(k for k, r in enumerate(steps) if "actions/workflows/ci.yml/runs" in r)
    # 성공 판정은 응답의 conclusion으로(#357: status=success 조회 조건은 색인 지연 때 0건), 모든 페이지 합계
    urls = re.findall(r'gh api "([^"]*actions/workflows/ci\.yml/runs[^"]*)"', steps[i])
    assert urls and all("status=" not in u and "event=push" in u for u in urls)
    assert 'select(.conclusion == "success")' in steps[i] and "--paginate" in steps[i] and "exit 1" in steps[i]
    assert i < next(k for k, r in enumerate(steps) if "docker build" in r)  # 빌드 전에


@pytest.mark.parametrize("path", ALL, ids=lambda p: p.name)
def test_stack_check_never_on_server_runner(path):
    _, jobs = _load(path)
    for name, job in jobs.items():
        if job["runs-on"] == SERVER:
            assert "stack_check" not in yaml.safe_dump(job), f"{path.name}:{name}"


def test_ci_workflows_run_on_ci_runner():
    for name in ("ci.yml", "db-postgres.yml"):
        on, jobs = _load(WORKFLOWS / name)
        assert "pull_request" in on
        assert all(j["runs-on"] == CI for j in jobs.values()), name
