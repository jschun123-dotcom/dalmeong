"""배포 build의 '같은 커밋의 ci 성공 확인' 단계(deploy.yml)를 그대로 돌려 본다 (#288).

ci.yml은 문서만 바뀐 커밋(docs/**, **/*.md)에서 돌지 않으므로, 태그 커밋이 문서만 바꿨으면 부모로 거슬러 올라가
ci 성공을 찾아야 한다. 파일 이름이 한글이어도(git이 따옴표·8진수로 감싸 출력하는 경로) 같아야 한다.
gh는 가짜(성공 기록이 있는 커밋 목록만 1), git은 임시 저장소.
"""
import os
import shutil
import subprocess
from pathlib import Path

import pytest
import yaml

WORKFLOW = Path(__file__).resolve().parents[2] / ".github" / "workflows" / "deploy.yml"
STEP = "같은 커밋의 ci(check·images) 성공 확인"

pytestmark = pytest.mark.skipif(os.name == "nt" or not shutil.which("bash"), reason="bash·GNU grep — Linux에서 실행(CI)")

FAKE_GH = """#!/usr/bin/env bash
# gh api repos/R/actions/workflows/ci.yml/runs?head_sha=<c>&... --jq .total_count
sha="${2#*head_sha=}"; sha="${sha%%&*}"
if grep -qx "$sha" "$OK_SHAS"; then echo 1; else echo 0; fi
"""


def _script() -> str:
    build = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))["jobs"]["build"]
    [step] = [s for s in build["steps"] if s.get("name", "").startswith(STEP)]
    return step["run"]


def _git(repo: Path, *args: str) -> str:
    return subprocess.run(["git", "-C", str(repo), *args], check=True, capture_output=True, text=True).stdout.strip()


def _commit(repo: Path, path: str, text: str) -> str:
    f = repo / path
    f.parent.mkdir(parents=True, exist_ok=True)
    f.write_text(text, encoding="utf-8")
    _git(repo, "add", "-A")
    _git(repo, "-c", "user.name=t", "-c", "user.email=t@t", "commit", "-q", "-m", path)
    return _git(repo, "rev-parse", "HEAD")


@pytest.fixture
def repo(tmp_path):
    r = tmp_path / "repo"
    r.mkdir()
    _git(r, "init", "-q")
    return r


def _run(repo: Path, tmp_path: Path, sha: str, ok: list[str]) -> subprocess.CompletedProcess:
    bin_ = tmp_path / "bin"
    bin_.mkdir(exist_ok=True)
    (bin_ / "gh").write_text(FAKE_GH)
    (bin_ / "gh").chmod(0o755)
    (tmp_path / "ok").write_text("".join(s + "\n" for s in ok))
    env = {**os.environ, "PATH": f"{bin_}:{os.environ['PATH']}", "OK_SHAS": str(tmp_path / "ok"),
           "REPO": "o/r", "SHA": sha}
    return subprocess.run(["bash", "-e", "-c", _script()], cwd=repo, env=env, capture_output=True, text=True, timeout=30)


def test_ci가_성공한_커밋은_바로_통과(repo, tmp_path):
    code = _commit(repo, "web/a.js", "1")
    r = _run(repo, tmp_path, code, [code])
    assert r.returncode == 0 and f"ci 성공: {code}" in r.stdout


@pytest.mark.parametrize("doc", ["docs/decisions/018-11월21일-새벽-질문-답-묶음.md", "docs/plan.md", "README.md", "web/설명서.md"])
def test_문서만_바뀐_태그_커밋은_부모의_ci_성공으로_통과(repo, tmp_path, doc):
    code = _commit(repo, "web/a.js", "1")
    tag = _commit(repo, doc, "기록")
    r = _run(repo, tmp_path, tag, [code])
    assert r.returncode == 0, r.stderr
    assert f"ci 성공: {code}" in r.stdout


def test_문서만_바뀐_커밋이_여럿_이어져도_거슬러_올라감(repo, tmp_path):
    code = _commit(repo, "room/a.py", "1")
    _commit(repo, "docs/한글 기록.md", "1")
    tag = _commit(repo, "docs/결정.md", "2")
    assert _run(repo, tmp_path, tag, [code]).returncode == 0


def test_코드가_바뀐_커밋에_ci_성공이_없으면_중단(repo, tmp_path):
    code = _commit(repo, "web/a.js", "1")
    tag = _commit(repo, "web/한글이름.js", "2")
    r = _run(repo, tmp_path, tag, [code])  # 부모는 성공이지만 태그 커밋 자체가 코드 변경
    assert r.returncode != 0 and "성공 기록이 없음" in r.stderr


def test_문서와_코드가_함께_바뀌면_문서만으로_보지_않음(repo, tmp_path):
    code = _commit(repo, "web/a.js", "1")
    (repo / "docs").mkdir()
    (repo / "docs/기록.md").write_text("x", encoding="utf-8")
    tag = _commit(repo, "web/b.js", "2")
    r = _run(repo, tmp_path, tag, [code])
    assert r.returncode != 0 and "성공 기록이 없음" in r.stderr
