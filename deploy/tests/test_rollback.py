"""롤백 계약 테스트 (이슈 #24, ARCHITECTURE 5-4·6-1·6-3, contracts-1A #24 덧붙임).

서버 스크립트(deploy/rollback.sh·deploy.sh)를 실제로 실행하되 docker·aws·curl·smoke.sh는 가짜로 바꾼다.
가짜 docker는 `compose up` 때 .env를 읽어 "실행 중" 상태(모델 버전·이미지 digest)를 파일에 남긴다.
확인하는 것: 모드별 결과 상태(.env·실행 중·current.json·releases/current), 실패하면 원래대로, main 아닌 ref 차단.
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
WORKFLOW = DEPLOY.parent / ".github" / "workflows" / "rollback.yml"
def _bash4() -> bool:
    if os.name == "nt" or not shutil.which("bash"):
        return False
    r = subprocess.run(["bash", "-c", "echo ${BASH_VERSINFO[0]}"], capture_output=True, text=True)
    return r.returncode == 0 and int(r.stdout.strip() or 0) >= 4


pytestmark = pytest.mark.skipif(not _bash4(), reason="서버 스크립트(bash 4+·심볼릭 링크) — Linux에서 실행(CI)")
SERVICES = ["web", "room", "api", "collector"]

FAKE_DOCKER = r"""#!/usr/bin/env bash
S="$FAKE_STATE"
envget() { grep -E "^$1=" .env | tail -1 | cut -d= -f2-; }
echo "docker $*" >> "$S/calls"
case "$1 $2" in
  "compose exec")   # compose exec -T api python (-c <health> | - <want>)  /  compose exec -T postgres psql(관측소 기록, #85)
    if [ "$4 $5" = "postgres psql" ]; then [ -f "$S/db_fail" ] && { cat >/dev/null; exit 1; }; cat >> "$S/sql"; exit 0; fi
    [ -f "$S/api_down" ] && exit 1
    m="$(cat "$S/api_model")"
    if [ "$6" = -c ]; then echo "$m"
    else cat >/dev/null; [ -f "$S/predict_fail" ] && exit 1; [ "$7" = "$m" ]; fi ;;
  "compose pull")   # 받을 서비스(없으면 전부). ops_pull_fail: 운영 이미지(#195)가 끼면 레지스트리 실패처럼
    a=" ${*:3} "; a="${a// -q / }"
    if [ -f "$S/ops_pull_fail" ] && { [ -z "${a// /}" ] || [[ "$a" =~ \ (node-exporter|prometheus|grafana)\  ]]; }; then
      echo "가짜 docker: grafana 이미지 받기 실패" >&2; exit 1; fi ;;
  "compose config") [ -f "$S/services" ] || exit 9; cat "$S/services" ;;  # #195 운영 서비스 목록
  "compose up")
    m="$(envget MODEL_VERSION)"; { [ -n "$m" ] && [ -f "models/$m/model.onnx" ]; } || m=none
    echo "$m" > "$S/api_model"; rm -f "$S/api_down"
    for s in web room api collector; do envget "IMAGE_${s^^}" > "$S/img_$s"; done
    if [ -f "$S/wrong_digest" ]; then w="$(cat "$S/wrong_digest")"  # 비었으면 늘, 아니면 그 api 이미지일 때만 다른 digest
      if [ -z "$w" ] || [ "$w" = "$(cat "$S/img_api")" ]; then echo "ghcr.io/o/r/api@sha256:other" > "$S/img_api"; fi
    fi ;;
  "compose ps") [ -f "$S/ps_fail" ] && { echo "docker: Cannot connect to the Docker daemon" >&2; exit 1; }
    echo "cid_${@: -1}" ;;   # 마지막 인자 = 서비스 이름(ps -q api, ps -a -q api)
  "inspect --format") echo "img_${4#cid_}" ;;
  "image inspect") cat "$S/$5" ;;
  *) echo "가짜 docker: 모르는 명령 $*" >&2; exit 9 ;;
esac
"""

FAKE_AWS = r"""#!/usr/bin/env bash
mode="$(cat "$FAKE_STATE/aws_mode" 2>/dev/null || echo ok)"
if [ "$1 $2" = "s3api head-bucket" ]; then   # 버킷 접근 확인
  [ "$mode" = nobucket ] && { echo 'An error occurred (404) when calling the HeadBucket operation: Not Found' >&2; exit 254; }
  printf '{\n    "BucketRegion": "ap-southeast-2",\n    "AccessPointAlias": false\n}\n'   # 진짜 aws처럼 JSON을 찍음
  exit 0
fi
B="$FAKE_BUCKET"; rec=0; a=()
for x in "${@:3}"; do case "$x" in --recursive) rec=1 ;; --only-show-errors) ;; *) a+=("$x") ;; esac; done
p() { echo "$B/${1#s3://*/}"; }
if [ "${a[1]}" = - ]; then
  case "$mode" in
    nobucket) echo 'fatal error: An error occurred (404) when calling the HeadObject operation: Not Found' >&2; exit 1 ;;
    nosuchbucket) echo 'fatal error: An error occurred (NoSuchBucket) when calling the GetObject operation: The specified bucket does not exist' >&2; exit 1 ;;
    forbidden) echo 'fatal error: An error occurred (403) when calling the HeadObject operation: Forbidden' >&2; exit 1 ;;
    network) echo 'fatal error: Could not connect to the endpoint URL' >&2; exit 1 ;;
  esac
  f="$(p "${a[0]}")"; [ -f "$f" ] || { echo "fatal error: An error occurred (404) when calling the HeadObject operation: Key \"${a[0]##*/}\" does not exist" >&2; exit 1; }
  cat "$f"
elif [ "${a[0]}" = - ]; then [ -f "$FAKE_STATE/put_fail" ] && { cat >/dev/null; exit 1; }; cat > "$(p "${a[1]}")"
elif [ "$rec" = 1 ]; then [ -d "$(p "${a[0]}")" ] || exit 1; mkdir -p "${a[1]}"; cp -r "$(p "${a[0]}")"/. "${a[1]}"
else exit 9; fi
"""

FAKE_CURL = '#!/usr/bin/env bash\necho \'{"collector":{"state":"fresh"}}\'\n'
# 서비스별 확인 대역: 실행 중 모델이 기대 모델과 같아야 통과(smoke.sh의 EXPECT_MODEL 계약)
FAKE_SMOKE = ('#!/usr/bin/env bash\necho "$COMPOSE_DIR" > "$FAKE_STATE/smoke_compose_dir"\n'
              '[ -f "$FAKE_STATE/smoke_fail" ] && exit 1\n[ "$EXPECT_MODEL" = "$(cat "$FAKE_STATE/api_model")" ]\n')


def _exe(path: Path, text: str) -> None:
    path.write_text(text, newline="\n")
    path.chmod(0o755)


def digest(tag: str, s: str) -> str:
    return f"ghcr.io/o/r/{s}@sha256:{hashlib.sha256(f'{tag}/{s}'.encode()).hexdigest()}"


def put_model(root: Path, version: str, onnx: bytes, sha: str | None = None) -> None:
    d = root / "models" / version
    d.mkdir(parents=True)
    (d / "model.onnx").write_bytes(onnx)
    (d / "model.json").write_text(json.dumps(
        {"version": version, "onnx_sha256": sha or hashlib.sha256(onnx).hexdigest()}))


class Env:
    """가짜 서버: release v0.1.0·v0.1.1(지금), 모델 v1(지금)·버킷에 v1·v2, current.json = v1."""

    def __init__(self, tmp: Path):
        self.tmp = tmp
        self.src, self.srv, self.bucket, self.state, self.bin = (tmp / n for n in ["src", "srv", "bucket", "state", "bin"])
        for d in [self.src, self.srv, self.bucket, self.state, self.bin]:
            d.mkdir()
        for f in ["lib.sh", "rollback.sh", "deploy.sh", "model_history.py", "smoke_checks.py"]:
            _exe(self.src / f, (DEPLOY / f).read_text(encoding="utf-8"))
        _exe(self.src / "smoke.sh", FAKE_SMOKE)
        _exe(self.bin / "docker", FAKE_DOCKER)
        _exe(self.bin / "aws", FAKE_AWS)
        _exe(self.bin / "curl", FAKE_CURL)
        for tag in ["v0.1.0", "v0.1.1"]:
            r = self.srv / "releases" / tag
            r.mkdir(parents=True)
            (r / "release.json").write_text(json.dumps({"tag": tag, "model_format": 1, **{s: digest(tag, s) for s in SERVICES}}))
            (r / "compose.yml").write_text(f"# compose {tag}\n")
            (r / "Caddyfile").write_text(f"# caddy {tag}\n")
        (self.srv / "releases" / "current").symlink_to("v0.1.1", target_is_directory=True)  # deploy.sh와 같은 모양(태그 이름만)
        shutil.copy(self.srv / "releases/v0.1.1/compose.yml", self.srv / "compose.yml")
        shutil.copy(self.srv / "releases/v0.1.1/Caddyfile", self.srv / "Caddyfile")
        put_model(self.bucket, "v1", b"onnx-v1")
        put_model(self.bucket, "v2", b"onnx-v2")
        put_model(self.srv, "v1", b"onnx-v1")
        self.set_pointer("v1")
        lines = ["SITE_ADDRESS=example.test", "POSTGRES_PASSWORD=x", "BUCKET=b",
                 *[f"IMAGE_{s.upper()}={digest('v0.1.1', s)}" for s in SERVICES], "APP_VERSION=v0.1.1", "MODEL_VERSION=v1"]
        (self.srv / ".env").write_text("\n".join(lines) + "\n")
        self.running("v1", "v0.1.1")

    def running(self, model: str, tag: str) -> None:
        (self.state / "api_model").write_text(model + "\n")
        for s in SERVICES:
            (self.state / f"img_{s}").write_text(digest(tag, s) + "\n")

    def set_pointer(self, version: str) -> None:
        (self.bucket / "current.json").write_text(json.dumps({"version": version}))

    def flag(self, name: str) -> None:
        (self.state / name).touch()

    def run(self, script: str, *args: str) -> subprocess.CompletedProcess:
        env = {**os.environ, "PATH": f"{self.bin}:{os.environ['PATH']}", "SRV": str(self.srv),
               "FAKE_STATE": str(self.state), "FAKE_BUCKET": str(self.bucket), "CHECK_SLEEP": "0"}
        return subprocess.run(["bash", str(self.src / script), *args], env=env, capture_output=True, text=True, timeout=60)

    # 관찰
    def env(self, key: str) -> str:
        vals = [ln.split("=", 1)[1] for ln in (self.srv / ".env").read_text().splitlines() if ln.startswith(key + "=")]
        return vals[-1]

    def api(self) -> str:
        return (self.state / "api_model").read_text().strip()

    def pointer(self) -> dict | None:
        p = self.bucket / "current.json"
        return json.loads(p.read_text()) if p.exists() else None

    def current_release(self) -> str:
        """releases/current를 실제로 따라가(끊어진 링크면 실패) release.json의 태그"""
        cur = self.srv / "releases" / "current"
        tag = json.loads((cur / "release.json").read_text())["tag"]
        assert cur.resolve() == (self.srv / "releases" / tag).resolve()
        return f"releases/{tag}"


@pytest.fixture
def box(tmp_path):
    return Env(tmp_path)


def three(box: Env) -> tuple:
    p = box.pointer()
    return (box.env("MODEL_VERSION") or "none", box.api(), p and p["version"])


# ---------- image ----------
def test_image_rollback_restores_digests_and_compose(box):
    r = box.run("rollback.sh", "image", "v0.1.0")
    assert r.returncode == 0, r.stderr
    for s in SERVICES:
        assert box.env(f"IMAGE_{s.upper()}") == digest("v0.1.0", s)
        assert (box.state / f"img_{s}").read_text().strip() == digest("v0.1.0", s)
    assert (box.srv / "compose.yml").read_text() == "# compose v0.1.0\n"
    assert (box.srv / "Caddyfile").read_text() == "# caddy v0.1.0\n"
    assert box.current_release() == "releases/v0.1.0"
    assert box.env("APP_VERSION") == "v0.1.0"
    assert three(box) == ("v1", "v1", "v1")  # 모델은 그대로
    assert "rollback image v0.1.1 -> v0.1.0" in (box.srv / "releases/history.log").read_text()


def test_image_unknown_tag_changes_nothing(box):
    before = (box.srv / ".env").read_text()
    r = box.run("rollback.sh", "image", "v9.9.9")
    assert r.returncode != 0 and "기록 없음" in r.stderr
    assert (box.srv / ".env").read_text() == before
    assert not (box.state / "calls").exists() or "compose up" not in (box.state / "calls").read_text()


def test_image_digest_mismatch_returns_to_previous_release(box):
    (box.state / "wrong_digest").write_text(digest("v0.1.0", "api"))  # 되돌릴 release의 이미지만 틀리게 뜸
    r = box.run("rollback.sh", "image", "v0.1.0")
    assert r.returncode != 0 and "v0.1.1로 돌아옴" in r.stderr
    assert box.env("IMAGE_WEB") == digest("v0.1.1", "web")
    assert (box.srv / "compose.yml").read_text() == "# compose v0.1.1\n"
    assert box.current_release() == "releases/v0.1.1"


def test_image_digest_still_wrong_after_revert_is_not_reported_as_returned(box):
    box.flag("wrong_digest")  # 복귀한 뒤에도 실행 중 digest가 다름(Codex #121 P2)
    r = box.run("rollback.sh", "image", "v0.1.0")
    assert r.returncode != 0 and "사람이 확인" in r.stderr and "돌아옴" not in r.stderr
    assert "ALSO FAILED" in (box.srv / "releases/history.log").read_text()


def test_image_rollback_runs_internal_checks_through_smoke(box):
    # image 모드도 서비스별 확인(smoke.sh: 내부 /predict·room 연결 포함, #94)을 서버 compose 폴더로 부른다
    r = box.run("rollback.sh", "image", "v0.1.0")
    assert r.returncode == 0, r.stderr
    assert (box.state / "smoke_compose_dir").read_text().strip() == str(box.srv)


def test_image_rollback_succeeds_even_if_ops_image_pull_fails(box):
    # #195(Codex 0c42e1d ④): 운영 지표 이미지를 못 받아도 롤백(과제 필수 5)은 성공, 경고만
    (box.state / "services").write_text("postgres\nmigrate\napi\nroom\nweb\ncollector\ncaddy\nnode-exporter\nprometheus\ngrafana\n")
    box.flag("ops_pull_fail")
    r = box.run("rollback.sh", "image", "v0.1.0")
    assert r.returncode == 0, r.stderr
    assert box.current_release() == "releases/v0.1.0"
    assert box.env("IMAGE_API") == digest("v0.1.0", "api")
    assert "운영 지표 이미지(node-exporter prometheus grafana) 받기 실패" in r.stderr


def test_image_service_check_failure_returns_and_fails(box):
    box.flag("smoke_fail")
    r = box.run("rollback.sh", "image", "v0.1.0")
    assert r.returncode != 0  # 원래 release 복귀의 확인도 실패 → 사람 확인
    assert "사람이 확인" in r.stderr
    assert box.current_release() == "releases/v0.1.1"


def test_image_refuses_when_state_mismatch(box):
    box.set_pointer("v2")  # .env v1 ≠ current.json v2
    before = (box.srv / ".env").read_text()
    r = box.run("rollback.sh", "image", "v0.1.0")
    assert r.returncode != 0 and "reconcile" in r.stderr
    assert (box.srv / ".env").read_text() == before


# ---------- model ----------
def test_model_rollback_switches_all_three(box):
    r = box.run("rollback.sh", "model", "v2")
    assert r.returncode == 0, r.stderr
    assert three(box) == ("v2", "v2", "v2")
    p = box.pointer()
    assert p["onnx_sha256"] == hashlib.sha256(b"onnx-v2").hexdigest() and p["by"] == "rollback:model"
    assert p["updated_at"].endswith("Z")
    assert (box.srv / "models/v2/model.onnx").read_bytes() == b"onnx-v2"
    assert box.env("IMAGE_API") == digest("v0.1.1", "api")  # 이미지는 그대로


def test_model_hash_mismatch_is_not_used(box):
    shutil.rmtree(box.bucket / "models/v2")
    put_model(box.bucket, "v2", b"onnx-v2", sha="0" * 64)
    r = box.run("rollback.sh", "model", "v2")
    assert r.returncode != 0 and "해시" in r.stderr
    assert three(box) == ("v1", "v1", "v1")
    assert not (box.srv / "models/v2").exists()


def test_model_missing_in_bucket(box):
    r = box.run("rollback.sh", "model", "v7")
    assert r.returncode != 0
    assert three(box) == ("v1", "v1", "v1")


@pytest.mark.parametrize("flag", ["put_fail", "predict_fail", "smoke_fail"])
def test_model_failure_reverts_env_and_api_keeps_pointer(box, flag):
    box.flag(flag)
    r = box.run("rollback.sh", "model", "v2")
    assert r.returncode != 0
    assert three(box) == ("v1", "v1", "v1")
    assert "back to v1" in (box.srv / "releases/history.log").read_text()


def test_model_refuses_when_state_mismatch(box):
    (box.state / "api_model").write_text("v2\n")  # 실행 중만 다름
    r = box.run("rollback.sh", "model", "v2")
    assert r.returncode != 0 and "reconcile" in r.stderr
    assert box.env("MODEL_VERSION") == "v1" and box.pointer() == {"version": "v1"}


# ---------- 관측소 기록 (#85, contracts-1A 15절, Q115): 성공·실패 모두 model_events 한 행 ----------
def events(box: Env) -> list[dict]:
    p = box.state / "sql"
    return history_rows(p.read_text() if p.exists() else "")["events"]


def test_image_rollback_records_release_names(box):
    r = box.run("rollback.sh", "image", "v0.1.0")
    assert r.returncode == 0, r.stderr
    [e] = events(box)
    assert (e["kind"], e["from_version"], e["to_version"], e["ok"]) == ("rollback", "v0.1.1", "v0.1.0", 1)


def test_model_rollback_records_event(box):
    r = box.run("rollback.sh", "model", "v2")
    assert r.returncode == 0, r.stderr
    [e] = events(box)
    assert (e["kind"], e["from_version"], e["to_version"], e["ok"]) == ("rollback", "v1", "v2", 1)


def test_failed_model_rollback_is_recorded_with_reason(box):
    box.flag("smoke_fail")
    r = box.run("rollback.sh", "model", "v2")
    assert r.returncode != 0
    [e] = events(box)
    assert (e["kind"], e["to_version"], e["ok"]) == ("rollback", "v2", 0) and "v1으로 돌아옴" in e["reason"]


def test_reconcile_records_resolved_target(box):
    box.set_pointer("v2")
    r = box.run("rollback.sh", "reconcile")
    assert r.returncode == 0, r.stderr
    [e] = events(box)
    assert (e["kind"], e["from_version"], e["to_version"], e["ok"]) == ("reconcile", "v1", "v2", 1)


def test_db_record_failure_does_not_change_rollback_result(box):
    box.flag("db_fail")
    r = box.run("rollback.sh", "model", "v2")
    assert r.returncode == 0, r.stderr
    assert three(box) == ("v2", "v2", "v2")


# ---------- reconcile ----------
def test_reconcile_defaults_to_pointer(box):
    box.set_pointer("v2")  # 승격이 포인터만 바꾸고 멈춘 것 같은 어긋남
    r = box.run("rollback.sh", "reconcile")
    assert r.returncode == 0, r.stderr
    assert three(box) == ("v2", "v2", "v2")
    assert box.pointer()["by"] == "rollback:reconcile"


def test_reconcile_explicit_version_even_if_api_differs(box):
    (box.state / "api_model").write_text("v2\n")
    r = box.run("rollback.sh", "reconcile", "v1")
    assert r.returncode == 0, r.stderr
    assert three(box) == ("v1", "v1", "v1")


def test_reconcile_without_pointer_goes_to_no_model(box):
    (box.bucket / "current.json").unlink()
    r = box.run("rollback.sh", "reconcile")
    assert r.returncode == 0, r.stderr
    assert three(box) == ("none", "none", None)  # 포인터는 만들지 않는다(처음 만드는 것은 bootstrap, ARCH 5-5)


def test_reconcile_to_none_refused_while_pointer_exists(box):
    r = box.run("rollback.sh", "reconcile", "none")
    assert r.returncode != 0
    assert three(box) == ("v1", "v1", "v1")


# ---------- current.json: 객체 없음만 none (Codex #121 P1) ----------
@pytest.mark.parametrize("mode", ["forbidden", "network", "nobucket", "nosuchbucket"])
@pytest.mark.parametrize("args", [["image", "v0.1.0"], ["model", "v2"], ["reconcile"]])
def test_pointer_read_error_changes_nothing(box, mode, args):
    (box.state / "aws_mode").write_text(mode)
    before = (box.srv / ".env").read_text()
    r = box.run("rollback.sh", *args)
    assert r.returncode != 0 and ("current.json" in r.stderr or "버킷" in r.stderr)
    assert (box.srv / ".env").read_text() == before
    assert "compose up" not in ((box.state / "calls").read_text() if (box.state / "calls").exists() else "")
    assert box.current_release() == "releases/v0.1.1"


@pytest.mark.parametrize("body", ['{"version": "../../etc"}', '{"version": "a/b"}', "not json", '{"version": 2}'])
def test_bad_pointer_is_never_used_as_path(box, body):
    (box.bucket / "current.json").write_text(body)
    before = (box.srv / ".env").read_text()
    r = box.run("rollback.sh", "reconcile")
    assert r.returncode != 0
    assert (box.srv / ".env").read_text() == before
    assert sorted(p.name for p in (box.srv / "models").iterdir()) == ["v1"]  # 다른 경로에 아무것도 만들지 않음


def test_missing_bucket_setting_fails_before_changes(box):
    env = (box.srv / ".env").read_text().replace("BUCKET=b\n", "")
    (box.srv / ".env").write_text(env)
    r = box.run("rollback.sh", "image", "v0.1.0")
    assert r.returncode != 0 and "BUCKET" in r.stderr
    assert (box.srv / ".env").read_text() == env


# ---------- 실행 중 모델: 컨테이너는 있는데 /health 실패 ≠ 컨테이너 없음 (Codex #121 2차 P2) ----------
@pytest.mark.parametrize("args", [["image", "v0.1.0"], ["model", "v2"]])
def test_api_health_failure_is_not_treated_as_absent(box, args):
    box.flag("api_down")  # compose ps에는 api가 있음, exec(/health)만 실패
    before = (box.srv / ".env").read_text()
    r = box.run("rollback.sh", *args)
    assert r.returncode != 0 and "/health를 읽지 못함" in r.stderr
    assert (box.srv / ".env").read_text() == before
    assert box.current_release() == "releases/v0.1.1"


@pytest.mark.parametrize("args", [["image", "v0.1.0"], ["model", "v2"]])
def test_compose_ps_failure_is_not_treated_as_absent(box, args):
    box.flag("ps_fail")
    before = (box.srv / ".env").read_text()
    r = box.run("rollback.sh", *args)
    assert r.returncode != 0 and "compose ps 실패" in r.stderr
    assert (box.srv / ".env").read_text() == before


def test_reconcile_without_pointer_ignores_head_bucket_output(box):
    # current.json 없음 → head-bucket 성공(JSON 출력) → pointer는 정확히 none
    (box.bucket / "current.json").unlink()
    r = box.run("rollback.sh", "reconcile")
    assert r.returncode == 0, r.stderr
    assert "current.json=none\n" in r.stdout and "BucketRegion" not in r.stdout


# ---------- 입력 ----------
@pytest.mark.parametrize("args", [["image", "../v0.1.0"], ["model", "a/b"], ["model"], ["image"], ["db", "v1"], ["model", "none"]])
def test_bad_input_changes_nothing(box, args):
    before = (box.srv / ".env").read_text()
    r = box.run("rollback.sh", *args)
    assert r.returncode != 0
    assert (box.srv / ".env").read_text() == before and three(box) == ("v1", "v1", "v1")


# ---------- deploy.sh가 lib.sh로 옮긴 뒤에도 같은 흐름 ----------
def test_deploy_still_deploys_and_records(box):
    rel = box.tmp / "release.json"
    rel.write_text(json.dumps({"tag": "v0.2.0", "model_format": 1, **{s: digest("v0.2.0", s) for s in SERVICES}}))
    for f in ["compose.yml", "Caddyfile"]:
        (box.src / f).write_text(f"# {f} v0.2.0\n")
    r = box.run("deploy.sh", str(rel))
    assert r.returncode == 0, r.stderr
    assert box.current_release() == "releases/v0.2.0"
    assert box.env("IMAGE_API") == digest("v0.2.0", "api")
    assert (box.srv / "releases/v0.2.0/release.json").exists()


# ---------- 워크플로 (AGENTS 보안, ARCH 6-1·6-3) ----------
def test_workflow_main_only_and_lightsail_state():
    yaml = pytest.importorskip("yaml")
    wf = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))
    on = wf.get("on", wf.get(True))  # YAML 1.1에서 on: 이 True로 읽힘
    assert set(on) == {"workflow_dispatch"}  # push·PR·schedule로는 시작하지 않음
    guard, job = wf["jobs"]["guard"], wf["jobs"]["rollback"]
    assert guard["runs-on"] == ["self-hosted", "ci"]
    assert "refs/heads/main" in guard["steps"][0]["run"] and "exit 1" in guard["steps"][0]["run"]
    assert "lightsail" in job["runs-on"] and job["needs"] == "guard"
    assert job["if"] == "github.ref == 'refs/heads/main'"
    assert job["concurrency"] == {"group": "lightsail-state", "cancel-in-progress": False}
    for j in wf["jobs"].values():  # 입력은 env로만: run 안에 ${{ }}를 넣지 않음
        for st in j["steps"]:
            assert "${{" not in st.get("run", ""), st


# ---------- 곡 파일(#182, Codex 828da76 높음): 롤백은 그 release의 확인된 곡 사본으로, 버킷 없이 ----------
MUSIC_COMPOSE = "# compose v0.1.0 music\nservices:\n  web:\n    volumes:\n      - ./music:/srv/music:ro\n"


def _music_release(box: Env, tag: str, body: bytes, copy: bool = True) -> None:
    """release <tag>를 곡 연결이 있는 compose·곡 목록(body의 해시)·확인된 곡 사본으로 만든다"""
    r = box.srv / "releases" / tag
    (r / "compose.yml").write_text(MUSIC_COMPOSE)
    (r / "music_catalog.json").write_text(json.dumps({"tracks": [{"file": "/music/a.ogg", "sha256": hashlib.sha256(body).hexdigest()}]}))
    if copy:
        (r / "music").mkdir()
        (r / "music" / "a.ogg").write_bytes(body)


def test_image_rollback_uses_release_music_copy_without_bucket_music_even_if_changed(box):
    # 이미지 롤백의 상태 일치 검사는 원래대로 current.json을 읽음(5-4). 곡은 버킷을 보지 않아야 함:
    # 가짜 aws는 s3 sync를 받으면 실패하고, 버킷의 같은 경로 곡은 새 녹음으로 바뀌어 있음
    _music_release(box, "v0.1.0", b"OggS-old")
    (box.bucket / "music").mkdir()
    (box.bucket / "music" / "a.ogg").write_bytes(b"OggS-new")
    r = box.run("rollback.sh", "image", "v0.1.0")
    assert r.returncode == 0, r.stderr
    assert box.current_release() == "releases/v0.1.0"
    assert (box.srv / "music" / "a.ogg").read_bytes() == b"OggS-old"


def test_image_rollback_without_music_copy_and_bucket_down_returns_to_previous(box):
    _music_release(box, "v0.1.0", b"OggS-old", copy=False)
    r = box.run("rollback.sh", "image", "v0.1.0")  # 사본이 없으면 버킷에서 받아야 하는데 받을 수 없음
    assert r.returncode != 0 and "v0.1.1로 돌아옴" in r.stderr, r.stderr
    assert box.current_release() == "releases/v0.1.1"
    assert box.env("IMAGE_API") == digest("v0.1.1", "api")
