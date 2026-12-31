"""모델 자동화 서버 스크립트 계약 테스트 (이슈 #23, ARCHITECTURE 5-4·5-5, AGENTS 보안·무한 반복 방지 5).

서버 스크립트(promote.sh·model_export.sh·model_record.sh)를 실제로 실행하되 docker·aws·curl·smoke.sh는 가짜로 바꾼다
(test_rollback.py와 같은 방식). 확인하는 것:
- 승격: 5-4 순서(상태 일치·current.json 재확인 → 버킷 업로드 → .env → api → 확인 → current.json), 실패하면 원래대로
- bootstrap: datasets/base/가 없으면 해시 확인 뒤 올리고 다시 받아 확인, 있으면 확인만. 첫 승격이 current.json을 처음 만듦
- 기록: 버킷 retrain/history.jsonl에 한 줄, 연속 일수 출력
- 워크플로: schedule·main 대상 수동만, 서버 job은 운영 러너(lightsail)·lightsail-state·취소 안 함, 입력은 env로만
"""
import hashlib
import json
import os
import shutil
import subprocess
from pathlib import Path

import pytest

from deploy.tests.conftest import history_rows

DEPLOY = Path(__file__).resolve().parents[1]
REPO = DEPLOY.parent
WORKFLOW = REPO / ".github" / "workflows" / "model.yml"


def _bash4() -> bool:
    if os.name == "nt" or not shutil.which("bash"):
        return False
    r = subprocess.run(["bash", "-c", "echo ${BASH_VERSINFO[0]}"], capture_output=True, text=True)
    return r.returncode == 0 and int(r.stdout.strip() or 0) >= 4


bash = pytest.mark.skipif(not _bash4(), reason="서버 스크립트(bash 4+·심볼릭 링크) — Linux에서 실행(CI)")
SERVICES = ["web", "room", "api", "collector"]
VERSION = "2026-11-20-r5-1"  # 워크플로가 export에 넘기는 이번 실행의 후보 버전

FAKE_DOCKER = r"""#!/usr/bin/env bash
S="$FAKE_STATE"
envget() { grep -E "^$1=" .env | tail -1 | cut -d= -f2-; }
echo "docker $*" >> "$S/calls"
case "$1 $2" in
  "compose exec")   # compose exec -T api python (-c <health> | - <want>)  /  compose exec -T postgres pg_dump …
    if [ "$4 $5" = "postgres psql" ]; then [ -f "$S/db_fail" ] && { cat >/dev/null; exit 1; }; cat >> "$S/sql"; exit 0; fi  # 관측소 기록(#85)
    if [ "$4" = postgres ]; then [ -f "$S/dump_fail" ] && exit 1; echo "PGDMP-fake"; exit 0; fi
    [ -f "$S/api_down" ] && exit 1
    m="$(cat "$S/api_model")"
    if [ "$6" = -c ]; then echo "$m"
    else cat >/dev/null; [ -f "$S/predict_fail" ] && exit 1; [ "$7" = "$m" ]; fi ;;
  "compose up")
    m="$(envget MODEL_VERSION)"; { [ -n "$m" ] && [ -f "models/$m/model.onnx" ]; } || m=none
    echo "$m" > "$S/api_model"; rm -f "$S/api_down" ;;
  "compose ps") [ -f "$S/no_api" ] && exit 0; echo "cid_${@: -1}" ;;
  *) echo "가짜 docker: 모르는 명령 $*" >&2; exit 9 ;;
esac
"""

# s3 경로 = $FAKE_BUCKET 아래 파일. cp <s3> - / cp - <s3> / cp <s3> <파일> / cp --recursive <s3> <폴더>
FAKE_AWS = r"""#!/usr/bin/env bash
if [ "$1 $2" = "s3api head-bucket" ]; then echo '{"BucketRegion": "x"}'; exit 0; fi
B="$FAKE_BUCKET"; rec=0; a=()
for x in "${@:3}"; do case "$x" in --recursive) rec=1 ;; --only-show-errors) ;; *) a+=("$x") ;; esac; done
p() { echo "$B/${1#s3://*/}"; }
echo "aws ${a[*]}" >> "$FAKE_STATE/aws_calls"
nokey() { echo "fatal error: An error occurred (404) when calling the HeadObject operation: Key \"$1\" does not exist" >&2; exit 1; }
if [ "${a[0]}" = - ]; then
  [ -f "$FAKE_STATE/put_fail" ] && { cat >/dev/null; exit 1; }
  f="$(p "${a[1]}")"; mkdir -p "$(dirname "$f")"; cat > "$f"
  [ -f "$FAKE_STATE/corrupt_put" ] && [[ "${a[1]}" == *features_targets.csv ]] && echo corrupt >> "$f"; exit 0
elif [ "$rec" = 1 ]; then [ -d "$(p "${a[0]}")" ] || exit 1; mkdir -p "${a[1]}"; cp -r "$(p "${a[0]}")"/. "${a[1]}"
elif [ "${a[1]}" = - ]; then f="$(p "${a[0]}")"; [ -f "$f" ] || nokey "${a[0]}"; cat "$f"
else f="$(p "${a[0]}")"; [ -f "$f" ] || nokey "${a[0]}"; cp "$f" "${a[1]}"; fi
"""

FAKE_CURL = '#!/usr/bin/env bash\necho \'{"collector":{"state":"fresh"}}\'\n'
FAKE_SMOKE = ('#!/usr/bin/env bash\n[ -f "$FAKE_STATE/smoke_fail" ] && exit 1\n'
              '[ "$EXPECT_MODEL" = "$(cat "$FAKE_STATE/api_model")" ]\n')


def _exe(path: Path, text: str) -> None:
    path.write_text(text, newline="\n")
    path.chmod(0o755)


API11 = "ghcr.io/o/r/api@sha256:api11"  # 가짜 서버의 실행 중 release(v0.1.1) api digest


def model_files(d: Path, version: str, onnx: bytes, sha: str | None = None, outcome: str = "promotable",
                api_image: str | None = API11) -> Path:
    d.mkdir(parents=True, exist_ok=True)
    (d / "model.onnx").write_bytes(onnx)
    card = {"version": version, "onnx_sha256": sha or hashlib.sha256(onnx).hexdigest()}
    if api_image is not None:
        card["parity"] = {"passed": True, "api": "checked", "api_image": api_image}
    (d / "model.json").write_text(json.dumps(card))
    (d / "result.json").write_text(json.dumps({"outcome": outcome, "version": version, "gate": {"status": "passed"}}))
    return d


class Env:
    """가짜 서버: release v0.1.1 실행 중, 모델 v1(지금)·current.json = v1. first=True면 모델·current.json 없음(첫 배포 직후)."""

    def __init__(self, tmp: Path, first: bool = False):
        self.tmp = tmp
        self.src, self.srv, self.bucket, self.state, self.bin = (tmp / n for n in ["repo/deploy", "srv", "bucket", "state", "bin"])
        for d in [self.src, self.srv, self.bucket, self.state, self.bin]:
            d.mkdir(parents=True)
        for f in ["lib.sh", "promote.sh", "model_export.sh", "model_record.sh", "model_history.py"]:
            _exe(self.src / f, (DEPLOY / f).read_text(encoding="utf-8"))
        _exe(self.src / "smoke.sh", FAKE_SMOKE)
        (tmp / "repo/training").mkdir()
        for f in ["history.py", "__init__.py"]:
            shutil.copy(REPO / "training" / f, tmp / "repo/training" / f)
        self.base = b"t,v\n1,2\n"
        (tmp / "repo/training/base_manifest.json").write_text(json.dumps({"sha256": hashlib.sha256(self.base).hexdigest()}))
        _exe(self.bin / "docker", FAKE_DOCKER)
        _exe(self.bin / "aws", FAKE_AWS)
        _exe(self.bin / "curl", FAKE_CURL)
        r = self.srv / "releases" / "v0.1.1"
        r.mkdir(parents=True)
        (r / "release.json").write_text(json.dumps({"tag": "v0.1.1", **{s: f"ghcr.io/o/r/{s}@sha256:{s}11" for s in SERVICES}}))
        (self.srv / "releases" / "current").symlink_to("v0.1.1", target_is_directory=True)
        (self.srv / "compose.yml").write_text("# compose\n")
        lines = ["SITE_ADDRESS=example.test", "POSTGRES_PASSWORD=x", "BUCKET=b", "APP_VERSION=v0.1.1"]
        if first:
            lines.append("MODEL_VERSION=")
            (self.state / "api_model").write_text("none\n")
        else:
            lines.append("MODEL_VERSION=v1")
            model_files(self.bucket / "models" / "v1", "v1", b"onnx-v1")
            model_files(self.srv / "models" / "v1", "v1", b"onnx-v1")
            (self.bucket / "current.json").write_text(json.dumps({"version": "v1"}))
            (self.state / "api_model").write_text("v1\n")
            self.put_base()
        (self.srv / ".env").write_text("\n".join(lines) + "\n")

    def put_base(self, body: bytes | None = None) -> None:
        d = self.bucket / "datasets" / "base"
        d.mkdir(parents=True, exist_ok=True)
        (d / "features_targets.csv").write_bytes(self.base if body is None else body)

    def flag(self, name: str) -> None:
        (self.state / name).touch()

    def run(self, script: str, *args: str, cwd: Path | None = None, extra: dict | None = None) -> subprocess.CompletedProcess:
        env = {**os.environ, "PATH": f"{self.bin}:{os.environ['PATH']}", "SRV": str(self.srv),
               "FAKE_STATE": str(self.state), "FAKE_BUCKET": str(self.bucket), "CHECK_SLEEP": "0", "GITHUB_RUN_ID": "77",
               "VERSION": VERSION, **(extra or {})}
        return subprocess.run(["bash", str(self.src / script), *args], env=env, capture_output=True, text=True,
                              timeout=60, cwd=cwd or self.tmp)

    def env(self, key: str) -> str:
        return [ln.split("=", 1)[1] for ln in (self.srv / ".env").read_text().splitlines() if ln.startswith(key + "=")][-1]

    def api(self) -> str:
        return (self.state / "api_model").read_text().strip()

    def pointer(self) -> dict | None:
        p = self.bucket / "current.json"
        return json.loads(p.read_text()) if p.exists() else None

    def three(self) -> tuple:
        p = self.pointer()
        return (self.env("MODEL_VERSION") or "none", self.api(), p and p["version"])

    def calls(self) -> str:
        p = self.state / "calls"
        return p.read_text() if p.exists() else ""


@pytest.fixture
def box(tmp_path):
    return Env(tmp_path)


@pytest.fixture
def first(tmp_path):
    return Env(tmp_path, first=True)


# ---------- 승격 (5-4) ----------
@bash
def test_promote_uploads_switches_and_writes_pointer(box):
    cand = model_files(box.tmp / "cand", "v2", b"onnx-v2")
    r = box.run("promote.sh", str(cand), "v1")
    assert r.returncode == 0, r.stderr
    assert box.three() == ("v2", "v2", "v2")
    p = box.pointer()
    assert p["by"] == "promote" and p["onnx_sha256"] == hashlib.sha256(b"onnx-v2").hexdigest()
    assert (box.bucket / "models/v2/model.onnx").read_bytes() == b"onnx-v2"  # 버킷에 올린 그 파일
    assert (box.srv / "models/v2/model.onnx").read_bytes() == b"onnx-v2"     # 버킷에서 받아 서버로
    assert "api 이미지 일치" in r.stdout
    log = (box.srv / "releases/history.log").read_text()
    assert "promote start v2 (before .env=v1 running=v1 current.json=v1)" in log and "promote model v1 -> v2" in log


@bash
def test_promote_order_upload_before_env_and_pointer_last(box):
    cand = model_files(box.tmp / "cand", "v2", b"onnx-v2")
    r = box.run("promote.sh", str(cand), "v1")
    assert r.returncode == 0, r.stderr
    aws = (box.state / "aws_calls").read_text().splitlines()
    up = next(i for i, ln in enumerate(aws) if ln.startswith("aws - s3://b/models/v2/model.onnx"))
    ptr = next(i for i, ln in enumerate(aws) if ln.startswith("aws - s3://b/current.json"))
    assert up < ptr and ptr == len(aws) - 2  # current.json 갱신 뒤에는 끝난 상태 확인(읽기)만


@bash
def test_promote_stops_when_pointer_changed_since_gate(box):
    cand = model_files(box.tmp / "cand", "v2", b"onnx-v2")
    before = (box.srv / ".env").read_text()
    r = box.run("promote.sh", str(cand), "v0")  # 게이트는 v0과 비교했는데 지금 current.json = v1
    assert r.returncode != 0 and "그사이 바뀜" in r.stderr
    assert (box.srv / ".env").read_text() == before and not (box.bucket / "models/v2").exists()


@bash
def test_promote_stops_when_api_image_changed_since_parity(box):
    # 학습하는 동안 태그 배포로 api가 v0.1.2가 됨 → parity를 한 이미지(v0.1.1)와 다름 → 승격 안 함(Codex 4456862 P1)
    r2 = box.srv / "releases" / "v0.1.2"
    r2.mkdir()
    (r2 / "release.json").write_text(json.dumps({"tag": "v0.1.2", **{s: f"ghcr.io/o/r/{s}@sha256:{s}12" for s in SERVICES}}))
    (box.srv / "releases" / "current").unlink()
    (box.srv / "releases" / "current").symlink_to("v0.1.2", target_is_directory=True)
    cand = model_files(box.tmp / "cand", "v2", b"onnx-v2")
    before = (box.srv / ".env").read_text()
    r = box.run("promote.sh", str(cand), "v1")
    assert r.returncode != 0 and "이미지 바뀜 — 다시 실행" in r.stderr
    assert (box.srv / ".env").read_text() == before and box.three() == ("v1", "v1", "v1")
    assert not (box.bucket / "models/v2").exists() and "compose up" not in box.calls()


@bash
def test_promote_needs_parity_api_image_in_card(box):
    cand = model_files(box.tmp / "cand", "v2", b"onnx-v2", api_image=None)  # --predict-url로만 확인한 후보
    r = box.run("promote.sh", str(cand), "v1")
    assert r.returncode != 0 and "parity를 한 api 이미지가 없음" in r.stderr
    assert not (box.bucket / "models/v2").exists()


@bash
def test_promote_refuses_state_mismatch(box):
    (box.state / "api_model").write_text("v9\n")
    cand = model_files(box.tmp / "cand", "v2", b"onnx-v2")
    r = box.run("promote.sh", str(cand), "v1")
    assert r.returncode != 0 and "reconcile" in r.stderr
    assert not (box.bucket / "models/v2").exists()


@bash
@pytest.mark.parametrize("make, why", [
    (lambda t: model_files(t / "c", "v2", b"onnx-v2", sha="0" * 64), "해시"),
    (lambda t: model_files(t / "c", "v2", b"onnx-v2", outcome="gate_failed"), "promotable"),
    (lambda t: model_files(t / "c", "../x", b"onnx"), "이름"),
    (lambda t: model_files(t / "c", "v1", b"onnx-v1"), "이미 운영 중"),
])
def test_promote_rejects_bad_candidate_before_changes(box, make, why):
    cand = make(box.tmp)
    before = (box.srv / ".env").read_text()
    r = box.run("promote.sh", str(cand), "v1")
    assert r.returncode != 0 and why in r.stderr
    assert (box.srv / ".env").read_text() == before and box.three() == ("v1", "v1", "v1")
    assert "compose up" not in box.calls()


@bash
def test_promote_never_overwrites_existing_bucket_version(box):
    model_files(box.bucket / "models" / "v2", "v2", b"other")
    cand = model_files(box.tmp / "cand", "v2", b"onnx-v2")
    r = box.run("promote.sh", str(cand), "v1")
    assert r.returncode != 0 and "덮어쓰지 않음" in r.stderr
    assert (box.bucket / "models/v2/model.onnx").read_bytes() == b"other"


@bash
@pytest.mark.parametrize("flag", ["predict_fail", "smoke_fail"])
def test_promote_failure_reverts_env_and_api_keeps_pointer(box, flag):
    box.flag(flag)
    cand = model_files(box.tmp / "cand", "v2", b"onnx-v2")
    r = box.run("promote.sh", str(cand), "v1")
    assert r.returncode != 0 and "v1으로 돌아옴" in r.stderr
    assert box.three() == ("v1", "v1", "v1")
    assert "promote model -> v2 failed, back to v1" in (box.srv / "releases/history.log").read_text()


@bash
def test_bootstrap_promote_creates_first_pointer(first):
    cand = model_files(first.tmp / "cand", "m1", b"onnx-m1")
    assert first.three() == ("none", "none", None)
    r = first.run("promote.sh", str(cand), "none")
    assert r.returncode == 0, r.stderr
    assert first.three() == ("m1", "m1", "m1")
    assert first.pointer()["by"] == "promote"  # contracts-1A 16절의 값 그대로
    assert "promote start m1 (before .env=none running=none current.json=none)" in (first.srv / "releases/history.log").read_text()


@bash
def test_bootstrap_promote_needs_deployed_api(first):
    first.flag("no_api")  # 첫 v* 배포 전(compose ps에 api 없음)
    cand = model_files(first.tmp / "cand", "m1", b"onnx-m1")
    r = first.run("promote.sh", str(cand), "none")
    assert r.returncode != 0 and "첫 v* 태그 배포" in r.stderr
    assert first.pointer() is None


# ---------- 내보내기·bootstrap (5·5-5) ----------
@bash
def test_export_retrain_writes_model_dump_and_api_image(box):
    r = box.run("model_export.sh", "retrain", str(box.tmp / "ex"))
    assert r.returncode == 0, r.stderr
    e = json.loads((box.tmp / "ex/export.json").read_text())
    assert e["mode"] == "retrain" and e["pointer"] == "v1" and e["skip"] is None
    assert e["api_image"] == "ghcr.io/o/r/api@sha256:api11"  # 실행 중 release의 api digest로 parity
    assert e["base_sha256"] == hashlib.sha256(box.base).hexdigest()
    assert (box.tmp / "ex/current/model.onnx").read_bytes() == b"onnx-v1"
    assert (box.tmp / "ex/db.dump").read_text().startswith("PGDMP")
    assert box.three() == ("v1", "v1", "v1") and "compose up" not in box.calls()  # 서버는 바꾸지 않음
    # 내보낸 재료를 버킷 datasets/<버전>/에도 보존(승격 여부와 상관없이, Codex 4456862 P2)
    assert e["version"] == VERSION
    assert (box.bucket / f"datasets/{VERSION}/db.dump").read_text().startswith("PGDMP")
    assert json.loads((box.bucket / f"datasets/{VERSION}/export.json").read_text())["pointer"] == "v1"


@bash
@pytest.mark.parametrize("version", ["", "../x", "none"])
def test_export_needs_safe_version(box, version):
    r = box.run("model_export.sh", "retrain", str(box.tmp / "ex"), extra={"VERSION": version})
    assert r.returncode != 0 and "VERSION" in r.stderr
    assert not (box.bucket / "x").exists() and not (box.bucket / "datasets" / "none").exists()


@bash
def test_export_retrain_before_bootstrap_skips(first):
    r = first.run("model_export.sh", "retrain", str(first.tmp / "ex"))
    assert r.returncode == 0, r.stderr
    assert json.loads((first.tmp / "ex/export.json").read_text())["skip"] == "bootstrap_needed"


@bash
def test_export_bootstrap_uploads_base_and_verifies_hash(first):
    built = first.tmp / "built"
    built.mkdir()
    (built / "features_targets.csv").write_bytes(first.base)
    r = first.run("model_export.sh", "bootstrap", str(first.tmp / "ex"), str(built))
    assert r.returncode == 0, r.stderr
    assert (first.bucket / "datasets/base/features_targets.csv").read_bytes() == first.base
    assert (first.bucket / "datasets/base/base_manifest.json").exists()
    assert "기반 묶음 식별값 일치" in r.stdout and "올리기" in r.stdout
    e = json.loads((first.tmp / "ex/export.json").read_text())
    assert e["pointer"] == "none" and e["base_sha256"] == hashlib.sha256(first.base).hexdigest()
    assert not (first.tmp / "ex/current").exists() and not (first.tmp / "ex/db.dump").exists()


@bash
def test_export_bootstrap_with_existing_base_only_checks(first):
    first.put_base()
    r = first.run("model_export.sh", "bootstrap", str(first.tmp / "ex"))
    assert r.returncode == 0, r.stderr
    assert "있음 → 식별값만 확인" in r.stdout
    assert "base_manifest.json" not in (first.state / "aws_calls").read_text()  # 올리지 않음


@bash
def test_export_bootstrap_refuses_wrong_built_bundle(first):
    built = first.tmp / "built"
    built.mkdir()
    (built / "features_targets.csv").write_bytes(b"different")
    r = first.run("model_export.sh", "bootstrap", str(first.tmp / "ex"), str(built))
    assert r.returncode != 0 and "올리지 않음" in r.stderr
    assert not (first.bucket / "datasets/base").exists()


@bash
def test_export_bootstrap_detects_corrupted_upload(first):
    first.flag("corrupt_put")  # 올린 뒤 다시 받아 보니 다름
    built = first.tmp / "built"
    built.mkdir()
    (built / "features_targets.csv").write_bytes(first.base)
    r = first.run("model_export.sh", "bootstrap", str(first.tmp / "ex"), str(built))
    assert r.returncode != 0 and "sha256" in r.stderr


@bash
def test_export_bucket_base_hash_mismatch_fails(box):
    box.put_base(b"tampered")
    r = box.run("model_export.sh", "retrain", str(box.tmp / "ex"))
    assert r.returncode != 0 and "base_manifest" in r.stderr


@bash
def test_export_bootstrap_refused_when_model_exists(box):
    r = box.run("model_export.sh", "bootstrap", str(box.tmp / "ex"))
    assert r.returncode != 0 and "처음 한 번만" in r.stderr


@bash
def test_export_retrain_without_bucket_base_fails(box):
    shutil.rmtree(box.bucket / "datasets")
    r = box.run("model_export.sh", "retrain", str(box.tmp / "ex"))
    assert r.returncode != 0 and "bootstrap을 먼저" in r.stderr


# ---------- 기록 ----------
@bash
def test_record_appends_history_and_prints_streak(box):
    hist = box.bucket / "retrain" / "history.jsonl"
    hist.parent.mkdir()
    hist.write_text("".join(json.dumps({"date": d, "mode": "retrain", "gate": "failed"}) + "\n"
                            for d in ["2000-01-01", "2000-01-02"]))  # 앞선 두 날 막힘
    cand = cand_dir(box.tmp, {"outcome": "gate_failed", "version": "v9", "gate": {"status": "failed"}})
    r = box.run("model_record.sh", str(cand), "retrain", "skipped")  # 오늘(UTC)도 막힘
    assert r.returncode == 0, r.stderr
    assert r.stdout.strip().splitlines()[-1] == "3"
    lines = hist.read_text().splitlines()
    assert len(lines) == 3
    last = json.loads(lines[-1])
    assert last["run"] == "77" and last["gate"] == "failed" and last["promote"] == "skipped" and last["mode"] == "retrain"


def cand_dir(tmp: Path, result: dict, live: bool = True) -> Path:
    c = tmp / "cand"
    c.mkdir()
    (c / "result.json").write_text(json.dumps(result))
    (c / "split.json").write_text('{"test": ["2020-01-01T00", "2026-01-01T00"]}')
    if "gate" in result:
        (c / "eval.json").write_text('{"first_model": false}')
    if live:
        (c / "live").mkdir()
        (c / "live/live.csv").write_text("t\n1\n")
        (c / "live/live_manifest.json").write_text('{"rows": 1}')
    return c


@bash
def test_record_first_run_creates_history(box):
    cand = cand_dir(box.tmp, {"outcome": "promotable", "version": "v2", "gate": {"status": "passed"}})
    r = box.run("model_record.sh", str(cand), "retrain", "success")
    assert r.returncode == 0, r.stderr
    assert r.stdout.strip().splitlines()[-1] == "0"
    assert len((box.bucket / "retrain/history.jsonl").read_text().splitlines()) == 1


@bash
def test_record_keeps_training_data_even_when_gate_failed(box):
    # 게이트 불합격 실행의 학습 자료도 버킷에(아티팩트는 기간 제한, Codex 4456862 P2)
    cand = cand_dir(box.tmp, {"outcome": "gate_failed", "version": "v9", "gate": {"status": "failed"}})
    r = box.run("model_record.sh", str(cand), "retrain", "skipped")
    assert r.returncode == 0, r.stderr
    d = box.bucket / "datasets/v9"
    assert sorted(p.name for p in d.iterdir()) == ["eval.json", "files.sha256", "live.csv", "live_manifest.json",
                                                    "result.json", "split.json"]
    sums = dict(reversed(ln.split("  ")) for ln in (d / "files.sha256").read_text().splitlines())
    assert sums["live.csv"] == hashlib.sha256(b"t\n1\n").hexdigest()
    assert set(sums) == {"eval.json", "live.csv", "live_manifest.json", "result.json", "split.json"}


@bash
def test_record_train_error_is_recorded_but_not_counted(box):
    # 학습·평가 예외 → train job이 outcome=error 결과를 만들어 올림 → 기록은 남고, 게이트 연속에는 세지 않음
    cand = cand_dir(box.tmp, {"outcome": "error", "version": "v9", "error": "학습 실패"}, live=False)
    r = box.run("model_record.sh", str(cand), "retrain", "skipped")
    assert r.returncode == 0, r.stderr
    last = json.loads((box.bucket / "retrain/history.jsonl").read_text().splitlines()[-1])
    assert last["outcome"] == "error" and last["gate"] is None
    assert r.stdout.strip().splitlines()[-1] == "0"
    assert (box.bucket / "datasets/v9/result.json").exists()


@bash
def test_record_rejects_unsafe_version(box):
    cand = cand_dir(box.tmp, {"outcome": "error", "version": "../../x"}, live=False)
    r = box.run("model_record.sh", str(cand), "retrain", "skipped")
    assert r.returncode != 0 and "이름" in r.stderr
    assert not (box.bucket / "retrain/history.jsonl").exists()


# ---------- 관측소 기록 (#85, contracts-1A 15절, Q115): 서버 스크립트가 DB에 한 행 ----------
def sql_rows(box: Env) -> dict:
    p = box.state / "sql"
    return history_rows(p.read_text() if p.exists() else "")


GATE_CHECKS = [{"id": "G1", "pass": True, "reason": "후보 0.9 < 기준선 1.2"}, {"id": "G2", "pass": False, "reason": "후보 1.1 > 운영 1.0 + 0.05"}]


@bash
def test_promote_records_event_on_success(box):
    cand = model_files(box.tmp / "cand", "v2", b"onnx-v2")
    r = box.run("promote.sh", str(cand), "v1", extra={"GITHUB_SERVER_URL": "https://github.com", "GITHUB_REPOSITORY": "o/r"})
    assert r.returncode == 0, r.stderr
    [e] = sql_rows(box)["events"]
    assert (e["kind"], e["from_version"], e["to_version"], e["ok"]) == ("promote", "v1", "v2", 1)
    assert e["run_url"] == "https://github.com/o/r/actions/runs/77" and e["reason"]


@bash
@pytest.mark.parametrize("flag", ["predict_fail", "smoke_fail"])
def test_promote_records_failed_attempt_with_reason(box, flag):
    """실패한 승격 시도도 ok = false로(자동 복귀를 보이기 위해, Q70). 이유 = 실패 문구"""
    box.flag(flag)
    cand = model_files(box.tmp / "cand", "v2", b"onnx-v2")
    r = box.run("promote.sh", str(cand), "v1")
    assert r.returncode != 0
    [e] = sql_rows(box)["events"]
    assert (e["kind"], e["from_version"], e["to_version"], e["ok"]) == ("promote", "v1", "v2", 0)
    assert "v1으로 돌아옴" in e["reason"]


@bash
def test_promote_refused_before_changes_is_recorded(box):
    cand = model_files(box.tmp / "cand", "v2", b"onnx-v2")
    r = box.run("promote.sh", str(cand), "v0")  # current.json이 그사이 바뀜 → 아무것도 안 바꾸고 멈춤
    assert r.returncode != 0
    [e] = sql_rows(box)["events"]
    assert e["ok"] == 0 and e["to_version"] == "v2" and "그사이 바뀜" in e["reason"]


@bash
def test_record_failure_does_not_change_promote_result(box):
    """DB 기록이 안 돼도 승격 결과는 그대로(경고만)"""
    box.flag("db_fail")
    cand = model_files(box.tmp / "cand", "v2", b"onnx-v2")
    r = box.run("promote.sh", str(cand), "v1")
    assert r.returncode == 0, r.stderr
    assert box.three() == ("v2", "v2", "v2")
    assert "관측소 기록을 DB에 넣지 못함" in r.stderr


@bash
def test_record_writes_model_run_row(box):
    result = {"outcome": "gate_failed", "version": "v9", "new_blocks": 8,
              "gate": {"status": "failed", "pass": False, "detail": {"pass": False, "checks": GATE_CHECKS}}}
    cand = cand_dir(box.tmp, result)
    r = box.run("model_record.sh", str(cand), "retrain", "skipped")
    assert r.returncode == 0, r.stderr
    assert r.stdout.strip().splitlines()[-1] == "1"  # 마지막 줄은 여전히 연속 일수(model.yml이 읽음)
    [run] = sql_rows(box)["runs"]
    assert (run["run_id"], run["mode"], run["outcome"], run["candidate_version"], run["new_blocks"]) == \
           ("77", "retrain", "gate_failed", "v9", 8)
    assert json.loads(run["gate"]) == {"pass": False, "checks": GATE_CHECKS}


@bash
def test_record_db_failure_keeps_bucket_history_and_streak(box):
    box.flag("db_fail")
    cand = cand_dir(box.tmp, {"outcome": "error", "version": "v9"}, live=False)
    r = box.run("model_record.sh", str(cand), "retrain", "skipped")
    assert r.returncode == 0, r.stderr
    assert r.stdout.strip().splitlines()[-1] == "0"
    assert len((box.bucket / "retrain/history.jsonl").read_text().splitlines()) == 1


# ---------- 워크플로 (AGENTS 보안, ARCH 6-1·6-3) ----------
def test_jobs_after_optional_base_do_not_inherit_its_skip():
    """#282: base는 bootstrap 때만 돌아 보통 skipped. 상태 함수(always() 등)가 없는 if는 GitHub가 success() &&를 붙여
    조상 중 skipped가 있으면 건너뜀 → base 뒤(조상에 base가 있는) job은 모두 if가 always()로 시작해야 재학습이 돎."""
    yaml = pytest.importorskip("yaml")
    jobs = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))["jobs"]
    needs = {n: ([j["needs"]] if isinstance(j.get("needs"), str) else j.get("needs", [])) for n, j in jobs.items()}

    def ancestors(n):
        out = set()
        for p in needs[n]:
            out |= {p} | ancestors(p)
        return out

    after_base = [n for n in jobs if "base" in ancestors(n)]
    assert set(after_base) >= {"export", "train", "promote", "record", "alert"}
    for n in after_base:
        assert str(jobs[n].get("if", "")).startswith("always() && "), n
    # always()로 바꿔도 train 실패·취소면 승격하지 않음(예전 암묵 success()가 하던 보호)
    assert "needs.train.result == 'success'" in jobs["promote"]["if"]


def test_workflow_triggers_and_server_jobs():
    yaml = pytest.importorskip("yaml")
    wf = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))
    on = wf.get("on", wf.get(True))
    assert set(on) == {"schedule", "workflow_dispatch"}  # push·PR로는 시작하지 않음
    assert set(on["workflow_dispatch"]["inputs"]["mode"]["options"]) == {"retrain", "bootstrap"}
    jobs = wf["jobs"]
    guard = jobs["guard"]
    assert guard["runs-on"] == ["self-hosted", "ci"]  # 판정은 검사 러너(Codex bf33304)
    assert "refs/heads/main" in guard["steps"][0]["run"] and "exit 1" in guard["steps"][0]["run"]
    assert all(j["runs-on"] == ["self-hosted", "lightsail"] for n, j in jobs.items() if n != "guard")  # 쓰기·운영(#278)
    server = {n: j for n, j in jobs.items() if "concurrency" in j}  # 서버 상태를 바꾸는 job
    assert set(server) == {"export", "promote", "record"}
    for name, j in server.items():
        assert j["concurrency"] == {"group": "lightsail-state", "cancel-in-progress": False}, name
        assert "refs/heads/main" in j["if"], name  # guard가 막지만 서버 job에서 한 번 더
    assert "guard" in jobs["export"]["needs"]
    assert "concurrency" not in jobs["train"] and "concurrency" not in jobs["base"]
    assert "promotable" in jobs["promote"]["if"]
    # train이 실패해도 결과를 남기고 기록(Codex 4456862 P2): 실패용 결과 단계 + 아티팩트는 늘 + record는 failure도 받음
    steps = jobs["train"]["steps"]
    assert any(s.get("if") == "failure()" and "outcome" in s.get("run", "") for s in steps)
    assert all(s.get("if") == "always()" for s in steps if s.get("with", {}).get("name") == "candidate")
    assert "needs.train.result == 'failure'" in jobs["record"]["if"]
    assert "--api-image" in "".join(s.get("run", "") for s in jobs["train"]["steps"])  # parity는 실제 api 이미지로
    for j in jobs.values():  # 입력은 env로만: run 안에 ${{ }}를 넣지 않음
        for st in j["steps"]:
            assert "${{" not in st.get("run", ""), st


def test_train_restore_skips_owner_and_privileges():
    """#284: 운영 DB 스냅샷의 역할 GRANT(예: 대시보드 grafana_reader)는 학습용 임시 DB에 그 역할이 없어 복원이 실패함 → 소유자·권한 복원 안 함"""
    yaml = pytest.importorskip("yaml")
    steps = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))["jobs"]["train"]["steps"]
    restore = [s["run"] for s in steps if "pg_restore" in s.get("run", "")]
    assert len(restore) == 1
    assert "--no-owner" in restore[0] and "--no-privileges" in restore[0] and "--exit-on-error" in restore[0]
