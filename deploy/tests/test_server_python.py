"""서버에서 도는 파이썬은 3.9에서 돌아야 한다 (이슈 #159).

서버(Amazon Linux 2023) `python3` = 3.9.25. 운영 러너(self-hosted, lightsail)가 서버에서 돌리는 파이썬은 셋:
- `deploy/*.sh` 속 조각(`python3 - … <<'PY'` 여기 문서, `python3 -c '…'`)
- 운영 러너(lightsail) job의 `run:` 속 여기 문서(model.yml·deploy.yml·rollback.yml)
- 서버 스크립트가 부르는 파일: `deploy/smoke_checks.py`, `training/history.py`(model_record.sh), `deploy/model_history.py`(관측소 기록 #85)
확인: ① 위 조각을 모두 찾음 ② 3.10·3.11 이상 전용 이름이 없음 ③ 진짜 파이썬 3.9로 컴파일됨
④ (Linux) 다른 서버 스크립트 시험이 쓰는 `python3`가 3.9(conftest.py) — 그 시험들이 조각을 실제로 실행한다.
"""
from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import textwrap
from pathlib import Path

import pytest
import yaml

DEPLOY = Path(__file__).resolve().parents[1]
REPO = DEPLOY.parent
WORKFLOWS = REPO / ".github" / "workflows"
SERVER_FILES = [DEPLOY / "smoke_checks.py", REPO / "training" / "history.py", DEPLOY / "model_history.py"]

HEREDOC = re.compile(r"python3\b[^\n]*<<-?'(\w+)'[^\n]*\n(.*?)\n[ \t]*\1[ \t]*$", re.S | re.M)
DASH_C = re.compile(r"python3\s+-c\s+'([^']*)'")

# 3.10 이상에만 있는 것(3.9에서 AttributeError·ImportError·SyntaxError). 문법은 ③ 컴파일이 잡는다.
NEWER_ONLY = {
    r"\bdatetime\.UTC\b": "datetime.UTC(3.11) → datetime.timezone.utc",
    r"from\s+datetime\s+import\s+[^\n]*\bUTC\b": "datetime.UTC(3.11) → timezone.utc",
    r"\bimport\s+tomllib\b": "tomllib(3.11)",
    r"\bzip\([^)]*\bstrict\s*=": "zip(strict=)(3.10)",
    r"\bExceptionGroup\b": "ExceptionGroup(3.11)",
    r"\bfrom\s+typing\s+import\s+[^\n]*\b(Self|TypeAlias|ParamSpec)\b": "typing 새 이름(3.10+)",
    r"\.bit_count\(\)": "int.bit_count(3.10)",
}


def _self_hosted_runs(path: Path) -> list[str]:
    wf = yaml.safe_load(path.read_text(encoding="utf-8"))
    out = []
    for job in (wf.get("jobs") or {}).values():
        if "lightsail" not in json.dumps(job.get("runs-on")):
            continue
        out += [s["run"] for s in job.get("steps", []) if "run" in s]
    return out


def server_snippets() -> dict[str, str]:
    """{어디: 파이썬 소스}"""
    found: dict[str, str] = {}
    texts = [(p.relative_to(REPO).as_posix(), p.read_text(encoding="utf-8")) for p in sorted(DEPLOY.glob("*.sh"))]
    for wf in sorted(WORKFLOWS.glob("*.yml")):
        texts += [(f"{wf.relative_to(REPO).as_posix()} run#{i}", run) for i, run in enumerate(_self_hosted_runs(wf))]
    for where, text in texts:
        for i, m in enumerate(HEREDOC.finditer(text)):
            found[f"{where} 여기문서#{i}"] = textwrap.dedent(m.group(2))
        for i, m in enumerate(DASH_C.finditer(text)):
            found[f"{where} -c#{i}"] = textwrap.dedent(m.group(1)).strip("\n")
    for p in SERVER_FILES:
        found[p.relative_to(REPO).as_posix()] = p.read_text(encoding="utf-8")
    return found


SNIPPETS = server_snippets()


def test_finds_server_snippets():
    # 이슈 #159에서 실패한 두 곳(버킷 current.json 쓰기, export.json 쓰기)과 model.yml export 출력이 반드시 잡혀야 한다
    joined = "\n".join(SNIPPETS)
    assert any(k.startswith("deploy/lib.sh 여기문서") and "updated_at" in v for k, v in SNIPPETS.items())
    assert any(k.startswith("deploy/model_export.sh 여기문서") and "exported_at" in v for k, v in SNIPPETS.items())
    assert ".github/workflows/model.yml run#" in joined
    assert any(k.startswith("deploy/smoke.sh") for k in SNIPPETS)
    assert len(SNIPPETS) >= 12, sorted(SNIPPETS)


@pytest.mark.parametrize("where", sorted(SNIPPETS))
def test_no_python310_plus_only_names(where):
    src = SNIPPETS[where]
    bad = [why for pat, why in NEWER_ONLY.items() if re.search(pat, src)]
    assert bad == [], f"{where}: 서버 파이썬 3.9에 없음 — {bad}"


COMPILE_ALL = """
import json, sys
bad = {}
for where, src in json.load(sys.stdin).items():
    try:
        compile(src, where, "exec")
    except SyntaxError as e:
        bad[where] = f"{e.lineno}: {e.msg}"
print(json.dumps({"version": list(sys.version_info[:2]), "bad": bad}, ensure_ascii=False))
"""


def test_all_server_python_compiles_on_39(python39):
    if python39 is None:
        pytest.skip("파이썬 3.9 없음(uv 없음) — CI에서는 conftest가 실패시킴")
    r = subprocess.run([python39, "-I", "-c", COMPILE_ALL], input=json.dumps(SNIPPETS), capture_output=True,
                       text=True, encoding="utf-8")
    assert r.returncode == 0, r.stderr
    out = json.loads(r.stdout)
    assert out["version"] == [3, 9]
    assert out["bad"] == {}


@pytest.mark.skipif(os.name == "nt" or not shutil.which("bash"), reason="서버 스크립트 시험은 Linux에서(CI)")
def test_server_script_tests_use_python39(python39):
    if python39 is None:
        pytest.skip("파이썬 3.9 없음(uv 없음) — CI에서는 conftest가 실패시킴")
    r = subprocess.run(["bash", "-c", "python3 -c 'import sys; print(sys.version_info[:2])'"],
                       capture_output=True, text=True)
    assert r.stdout.strip() == "(3, 9)", "test_model·test_rollback·test_deploy의 python3가 서버와 같은 3.9여야 함"
