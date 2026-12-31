"""관측소 기록 만들기 계약 (이슈 #85, contracts-1A 15절, Q115). deploy/model_history.py가 만든 SQL을
마이그레이션한 SQLite에 그대로 넣어 행을 본다(표의 CHECK도 함께). 기대값은 15절 규칙에서 계산한다.
- outcome: retrain.py 결과 그대로, 게이트 자체 오류(판정 없음)는 no_gate, 모르는 값은 error
- gate: 게이트를 돌린 결과(gate_failed·parity_failed·promotable)만 {pass, checks}, pass = 모든 checks[].pass, 불합격이면 checks 있음
- candidate_version: 학습한 실행만, new_blocks: 0 이상 정수만, run_url: https만
"""
from __future__ import annotations

import json
import re
import shutil
import sqlite3
import subprocess
from pathlib import Path

import pytest
import yaml

from deploy import model_history as mh
from deploy.tests.conftest import history_rows

REPO = Path(__file__).resolve().parents[2]
AT = "2026-11-24T02:41:00.000000Z"
FAIL = [{"id": "G1", "pass": True, "reason": "후보 0.9 < 기준선 1.2"}, {"id": "G2", "pass": False, "reason": "후보 1.1 > 운영 1.0"}]
PASS = [{"id": "G1", "pass": True, "reason": "a"}, {"id": "G2", "pass": True, "reason": "b"}, {"id": "G3", "pass": True, "reason": "c"}]


def gate(status: str, passed: bool | None, checks: list | None, **extra) -> dict:
    g = {"status": status, "pass": status == "passed", **extra}
    if passed is not None:
        g["detail"] = {"pass": passed, "checks": checks}
    return g


def run(result: dict, run_id: str = "101", mode: str = "retrain", url: str | None = None) -> dict:
    [row] = history_rows(mh.run_sql(mh.run_row(result, run_id=run_id, mode=mode, at=AT, url=url)))["runs"]
    return row


# ---------- 재학습 한 행 ----------
@pytest.mark.parametrize("outcome, g, want_pass", [
    ("gate_failed", gate("failed", False, FAIL), False),
    ("parity_failed", gate("passed", True, PASS), True),
    ("promotable", gate("passed", True, PASS), True),
])
def test_gated_outcomes_keep_gate_object(outcome, g, want_pass):
    row = run({"outcome": outcome, "version": "v9", "new_blocks": 8, "gate": g})
    assert (row["outcome"], row["candidate_version"], row["new_blocks"]) == (outcome, "v9", 8)
    got = json.loads(row["gate"])
    assert got["pass"] is want_pass and got["pass"] == all(c["pass"] for c in got["checks"])
    assert got == {"pass": want_pass, "checks": g["detail"]["checks"]}


@pytest.mark.parametrize("g", [
    gate("error", None, None, reason="게이트 시간 초과"),          # 게이트 자체 오류: 판정 없음
    gate("error", False, FAIL),                                    # 종료 코드와 JSON이 어긋남
    gate("failed", False, []),                                     # 불합격인데 조건별 결과가 없음
    gate("passed", True, FAIL),                                    # pass가 checks와 다름
    gate("passed", True, [{"id": "G1", "pass": "yes", "reason": "x"}]),  # 모양이 틀림
])
def test_gate_without_valid_verdict_is_no_gate(g):
    row = run({"outcome": "gate_failed", "version": "v9", "gate": g})
    assert (row["outcome"], row["gate"]) == ("no_gate", None)


def test_outcome_and_gate_pass_must_agree():
    """gate_failed인데 합격 판정 / promotable인데 불합격 판정이면 틀린 행을 쓰지 않음 → no_gate"""
    assert run({"outcome": "gate_failed", "version": "v9", "gate": gate("passed", True, PASS)})["outcome"] == "no_gate"
    assert run({"outcome": "promotable", "version": "v9", "gate": gate("failed", False, FAIL)})["outcome"] == "no_gate"


def test_not_trained_has_no_candidate_or_gate():
    row = run({"outcome": "no_new_samples", "version": "v9", "new_blocks": 2})
    assert (row["outcome"], row["candidate_version"], row["new_blocks"], row["gate"]) == ("no_new_samples", None, 2, None)
    row = run({"outcome": "error", "version": "v9", "error": "학습 실패"})
    assert (row["outcome"], row["candidate_version"], row["gate"]) == ("error", None, None)


@pytest.mark.parametrize("result", [{"outcome": "weird"}, {}, {"outcome": None}])
def test_unknown_outcome_is_error(result):
    assert run(result)["outcome"] == "error"


@pytest.mark.parametrize("nb, want", [(0, 0), (8, 8), (-1, None), (True, None), ("8", None), (None, None)])
def test_new_blocks_only_non_negative_int(nb, want):
    assert run({"outcome": "no_new_samples", "new_blocks": nb})["new_blocks"] == want


def test_same_run_twice_is_one_row():
    sql = mh.run_sql(mh.run_row({"outcome": "error"}, run_id="5", mode="retrain", at=AT, url=None))
    assert len(history_rows(sql + "\n" + sql)["runs"]) == 1


def test_run_url_only_https(monkeypatch):
    monkeypatch.setenv("GITHUB_SERVER_URL", "https://github.com")
    monkeypatch.setenv("GITHUB_REPOSITORY", "o/r")
    assert mh.run_url("77") == "https://github.com/o/r/actions/runs/77"
    assert mh.run_url("local") is None
    monkeypatch.setenv("GITHUB_SERVER_URL", "javascript:alert(1)//")
    assert mh.run_url("77") is None


def test_db_rejects_non_https_url():
    with pytest.raises(sqlite3.IntegrityError):
        history_rows(mh.run_sql(mh.run_row({"outcome": "error"}, run_id="1", mode="retrain", at=AT, url="javascript:x")))


# ---------- 승격·롤백 한 행 ----------
def test_event_row_and_quotes_in_reason():
    sql = mh.event_sql(mh.event_row(kind="promote", frm="none", to="v1", ok=False,
                                    reason="모델 'v1'로 바꾸기 실패;\n DROP TABLE x --", at=AT, url=None))
    [e] = history_rows(sql)["events"]
    assert (e["kind"], e["from_version"], e["to_version"], e["ok"]) == ("promote", "none", "v1", 0)
    assert e["reason"] == "모델 'v1'로 바꾸기 실패; DROP TABLE x --"  # 글자 그대로, 한 줄로


@pytest.mark.parametrize("kind", ["promote", "rollback", "reconcile", "auto_revert"])
def test_event_kinds(kind):
    [e] = history_rows(mh.event_sql(mh.event_row(kind=kind, frm="v1", to="v2", ok=True, reason="ok", at=AT, url=None)))["events"]
    assert e["kind"] == kind and e["ok"] == 1


def test_unknown_kind_refused():
    with pytest.raises(SystemExit):
        mh.event_row(kind="deploy", frm="v1", to="v2", ok=True, reason="x", at=AT, url=None)


def test_cli_event_prints_one_insert(capsys, monkeypatch):
    for k in ["GITHUB_SERVER_URL", "GITHUB_REPOSITORY", "GITHUB_RUN_ID"]:
        monkeypatch.delenv(k, raising=False)
    assert mh.main(["event", "--kind", "rollback", "--from", "v0.1.1", "--to", "v0.1.0", "--ok", "yes", "--reason", "확인"]) == 0
    [e] = history_rows(capsys.readouterr().out)["events"]
    assert (e["from_version"], e["to_version"], e["run_url"]) == ("v0.1.1", "v0.1.0", None)


# ---------- 예전 버킷 기록 한 번 옮기기 ----------
def test_import_uses_result_json_when_present_and_line_otherwise(tmp_path, monkeypatch):
    monkeypatch.setenv("GITHUB_SERVER_URL", "https://github.com")
    monkeypatch.setenv("GITHUB_REPOSITORY", "o/r")
    (tmp_path / "v9").mkdir()
    (tmp_path / "v9" / "result.json").write_text(json.dumps(
        {"outcome": "gate_failed", "version": "v9", "new_blocks": 6, "gate": gate("failed", False, FAIL)}))
    lines = [
        {"date": "2026-11-21", "run": "11", "mode": "bootstrap", "outcome": "promotable", "gate": "passed", "version": "v1"},
        {"date": "2026-11-22", "run": "12", "mode": "retrain", "outcome": "gate_failed", "gate": "failed", "version": "v9"},
        "깨진 줄",
    ]
    text = "\n".join(x if isinstance(x, str) else json.dumps(x) for x in lines)
    times = {"12": "2026-11-22T18:52:10.000000Z"}
    sql = "\n".join(mh.import_sql(text, tmp_path, run_time=times.get))
    runs = history_rows(sql + "\n" + sql)["runs"]  # 두 번 옮겨도 같은 실행은 한 번
    assert [r["run_id"] for r in runs] == ["11", "12"]
    first, second = runs
    # result.json이 없는 줄: 조건별 게이트 결과를 모르므로 판정 없음(no_gate), 시각은 그 날짜 0시
    assert (first["outcome"], first["gate"], first["at"], first["mode"]) == ("no_gate", None, "2026-11-21T00:00:00.000000Z", "bootstrap")
    # result.json이 있는 줄: 게이트 조건별 결과까지, 시각은 Actions 실행 시각
    assert (second["outcome"], second["new_blocks"], second["at"]) == ("gate_failed", 6, "2026-11-22T18:52:10.000000Z")
    assert json.loads(second["gate"])["checks"] == FAIL
    assert second["run_url"] == "https://github.com/o/r/actions/runs/12"


def test_import_cli_reads_token_only_from_stdin(tmp_path, monkeypatch, capsys):
    seen = []
    monkeypatch.setattr(mh, "github_run_time", lambda rid, token="": seen.append(token) or None)
    hist = tmp_path / "h.jsonl"
    hist.write_text(json.dumps({"date": "2026-11-21", "run": "11", "mode": "retrain", "outcome": "error", "version": "v1"}) + "\n")
    monkeypatch.setattr("sys.stdin", __import__("io").StringIO("tok-123\n"))
    assert mh.main(["import", str(hist), "--results", str(tmp_path), "--token-stdin"]) == 0
    assert seen == ["tok-123"]
    assert len(history_rows(capsys.readouterr().out)["runs"]) == 1


# ---------- 옮기기 워크플로 (AGENTS 보안, ARCH 6-1) ----------
def test_import_workflow_is_main_only_manual_and_serialized():
    wf = yaml.safe_load((REPO / ".github/workflows/observatory-import.yml").read_text(encoding="utf-8"))
    on = wf.get("on", wf.get(True))
    assert set(on) == {"workflow_dispatch"}  # push·PR·태그로는 시작하지 않음
    jobs = wf["jobs"]
    assert jobs["guard"]["runs-on"] == ["self-hosted", "ci"]
    assert "refs/heads/main" in jobs["guard"]["steps"][0]["run"] and "exit 1" in jobs["guard"]["steps"][0]["run"]
    imp = jobs["import"]
    assert "lightsail" in imp["runs-on"] and imp["needs"] == "guard" and "refs/heads/main" in imp["if"]
    assert imp["concurrency"] == {"group": "lightsail-state", "cancel-in-progress": False}
    for j in jobs.values():
        for st in j["steps"]:
            assert "${{" not in st.get("run", ""), st  # 입력·토큰은 env로만, 토큰은 stdin으로 넘김
    step = imp["steps"][-1]
    assert "GITHUB_TOKEN" not in step.get("env", {}) and "| deploy/model_history_import.sh" in step["run"]


# ---------- 워크플로가 바로 실행하는 서버 스크립트는 실행 권한이 있어야 (Codex 291125e P1) ----------
# 러너는 Linux checkout이라 Git 모드 100644인 파일을 `deploy/x.sh`로 부르면 Permission denied. `bash deploy/x.sh`면 괜찮음
DIRECT = re.compile(r"(?:^|[\s|;&(])((?:deploy|scripts)/[\w./-]+\.sh)\b")


def direct_calls() -> dict[str, list[str]]:
    """워크플로 run 안에서 bash 없이 바로 부르는 스크립트 → [워크플로 파일]"""
    found: dict[str, list[str]] = {}
    for wf in sorted((REPO / ".github/workflows").glob("*.yml")):
        doc = yaml.safe_load(wf.read_text(encoding="utf-8"))
        for job in (doc.get("jobs") or {}).values():
            for st in job.get("steps", []):
                for line in st.get("run", "").splitlines():
                    for m in DIRECT.finditer(line):
                        if re.search(rf"\b(bash|sh)\s+{re.escape(m.group(1))}", line):
                            continue
                        found.setdefault(m.group(1), []).append(wf.name)
    return found


def test_workflows_call_server_scripts_that_are_executable_in_git():
    calls = direct_calls()
    assert "deploy/model_history_import.sh" in calls  # 관측소 옮기기 job이 바로 부르는 경로를 실제로 봄
    assert "deploy/rollback.sh" in calls and "deploy/promote.sh" in calls
    git = shutil.which("git")
    if git is None:
        pytest.skip("git 없음")
    r = subprocess.run([git, "ls-files", "-s", *calls], cwd=REPO, capture_output=True, text=True)
    if r.returncode != 0:  # 예: Windows git worktree를 WSL에서 읽음. CI(보통 checkout)에서는 읽힘
        pytest.skip(f"git이 이 저장소를 읽지 못함: {r.stderr.strip()[:120]}")
    modes = {ln.split()[-1]: ln.split()[0] for ln in r.stdout.splitlines()}
    for path, where in calls.items():
        assert modes.get(path) == "100755", f"{path}({', '.join(where)}): Git 모드 {modes.get(path)} — 러너에서 Permission denied"