"""배포 계약 테스트 (이슈 #22, ARCHITECTURE 5-4·5-5·6-3, Codex #96 지적).

deploy/deploy.sh를 실제로 실행하되 docker·aws·smoke.sh·curl은 가짜로 바꾼다.
확인하는 것:
- current.json은 '객체 없음'(404)일 때만 초기 상태. 권한·통신·JSON 오류·이상한 버전·BUCKET 없음·aws 없음은 아무것도 바꾸기 전에 실패
- 같은 태그를 다른 내용으로 덮어쓰지 않음(이전 release 원본 보존), 같은 내용이면 다시 배포 가능
- 실패하면 이전 release(다른 digest)로 실제 복귀
- releases/current는 실제 release 폴더로 따라가짐(상대 링크가 releases/releases/…가 되지 않음)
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
  "compose exec")   # compose exec -T postgres psql = 관측소 기록(#85), 그 밖은 api /health
    if [ "$4 $5" = "postgres psql" ]; then [ -f "$S/db_fail" ] && { cat >/dev/null; exit 1; }; cat >> "$S/sql"; exit 0; fi
    [ -f "$S/api_down" ] && exit 1; cat "$S/api_model" ;;
  "compose ps") [ -f "$S/ps_fail" ] && { echo "docker: Cannot connect to the Docker daemon" >&2; exit 1; }
    case " $* " in *" -a "*) ;; *) [ -f "$S/api_stopped" ] && exit 0 ;; esac   # 멈춘 컨테이너는 -a에서만 보임
    [ -f "$S/api_absent" ] || echo cid_api ;;
  "compose pull")   # 받을 서비스(없으면 전부). ops_pull_fail: 운영 이미지(#195)가 끼면 실패,
    # app_pull_fail: .env의 api 이미지가 거기 적힌 것이고 api가 끼면 실패(새 release만 못 받는 경우)
    a=" ${*:3} "; a="${a// -q / }"; all=0; [ -z "${a// /}" ] && all=1
    if [ -f "$S/ops_pull_fail" ] && { [ $all = 1 ] || [[ "$a" =~ \ (node-exporter|prometheus|grafana)\  ]]; }; then
      echo "가짜 docker: grafana 이미지 받기 실패" >&2; exit 1; fi
    if [ -f "$S/app_pull_fail" ] && [ "$(envget IMAGE_API)" = "$(cat "$S/app_pull_fail")" ] && { [ $all = 1 ] || [[ "$a" == *" api "* ]]; }; then
      echo "가짜 docker: api 이미지 받기 실패" >&2; exit 1; fi ;;
  "compose config") [ -f "$S/services" ] || { echo "가짜 docker: 서비스 목록 없음" >&2; exit 9; }; cat "$S/services" ;;  # #195 운영 서비스
  "compose up")
    [ -f state/deploying ] && echo "$(envget APP_VERSION)" >> "$S/deploying_seen"   # #240: 묶음을 바꾸는 동안 배포 중 표시가 있었나
    m="$(envget MODEL_VERSION)"; echo "${m:-none}" > "$S/api_model"
    for s in web room api collector; do envget "IMAGE_${s^^}" > "$S/img_$s"; done ;;
  *) echo "가짜 docker: 모르는 명령 $*" >&2; exit 9 ;;
esac
"""

# aws s3 cp s3://b/current.json -  → 상태 파일에 따라 내용 / 404 / 403 / 통신 오류
FAKE_AWS = r"""#!/usr/bin/env bash
mode="$(cat "$FAKE_STATE/aws_mode" 2>/dev/null || echo ok)"
echo "aws $*" >> "$FAKE_STATE/calls"
if [ "$1 $2" = "s3 sync" ]; then   # #182 곡: 버킷 music/ → 폴더. 진짜 aws처럼 바뀐 파일만 임시 파일로 받아 이름을 바꿈
  [ -f "$FAKE_STATE/music_fail" ] && { echo 'fatal error: Could not connect to the endpoint URL: "https://b.s3.amazonaws.com/music/"' >&2; exit 1; }
  mkdir -p "$4"
  for f in "$FAKE_BUCKET/music/"*; do [ -f "$f" ] || continue; d="$4/$(basename "$f")"
    cmp -s "$f" "$d" || { cp "$f" "$d.part$$" && mv -f "$d.part$$" "$d"; } || exit 1; done
  exit 0
fi
if [ "$1 $2" = "s3api head-bucket" ]; then   # 버킷 접근 확인. 진짜 aws처럼 성공하면 JSON을 표준 출력에 찍는다
  case "$mode" in
    nobucket) echo 'An error occurred (404) when calling the HeadBucket operation: Not Found' >&2; exit 254 ;;
    *) printf '{\n    "BucketRegion": "ap-southeast-2",\n    "AccessPointAlias": false\n}\n'; exit 0 ;;
  esac
fi
case "$mode" in
  nobucket) echo 'fatal error: An error occurred (404) when calling the HeadObject operation: Not Found' >&2; exit 1 ;;
  nosuchbucket) echo 'fatal error: An error occurred (NoSuchBucket) when calling the GetObject operation: The specified bucket does not exist' >&2; exit 1 ;;
  ok) cat "$FAKE_BUCKET/current.json" ;;
  missing) echo 'fatal error: An error occurred (404) when calling the HeadObject operation: Key "current.json" does not exist' >&2; exit 1 ;;
  forbidden) echo 'fatal error: An error occurred (403) when calling the HeadObject operation: Forbidden' >&2; exit 1 ;;
  network) echo 'fatal error: Could not connect to the endpoint URL: "https://b.s3.amazonaws.com/current.json"' >&2; exit 1 ;;
esac
"""

FAKE_CURL = '#!/usr/bin/env bash\necho \'{"collector":{"state":"fresh"}}\'\n'
# 서비스별 확인 대역: 실패 표시가 있으면 실패, 아니면 실행 중 모델이 기대와 같아야 통과. 받은 COMPOSE_DIR을 남긴다
FAKE_SMOKE = ('#!/usr/bin/env bash\necho "$COMPOSE_DIR" > "$FAKE_STATE/smoke_compose_dir"\n'
              # #240: 확인 때는 묶음 바꾸기가 끝났으므로 배포 중 표시가 없어야 함(있었으면 기록)
              '[ -f "$COMPOSE_DIR/state/deploying" ] && echo x >> "$FAKE_STATE/deploying_at_smoke"\n'
              # smoke_fail_api에 적힌 api 이미지가 실행 중일 때만 실패(새 release만 실패시키기)
              '[ -f "$FAKE_STATE/smoke_fail_api" ] && [ "$(cat "$FAKE_STATE/smoke_fail_api")" = "$(cat "$FAKE_STATE/img_api")" ] && exit 1\n'
              '[ -f "$FAKE_STATE/smoke_fail" ] && exit 1\n[ "$EXPECT_MODEL" = "$(cat "$FAKE_STATE/api_model")" ]\n')

# 맥 등 GNU sed가 없는 곳에서 deploy.sh의 `sed -i "s|^K=.*|K=V|" .env`만 흉내(CI 리눅스는 진짜 sed)
FAKE_SED = r"""#!/usr/bin/env python3
import re, sys
assert sys.argv[1] == "-i", sys.argv
expr, path = sys.argv[2], sys.argv[3]
_, pat, rep, _ = expr.split("|")
text = open(path).read()
open(path, "w").write(re.sub(pat, rep.replace("\\", "\\\\"), text, flags=re.M))
"""


def _exe(path: Path, text: str) -> None:
    path.write_text(text, newline="\n")
    path.chmod(0o755)


def _gnu_sed() -> bool:
    r = subprocess.run(["sed", "--version"], capture_output=True, text=True)
    return r.returncode == 0 and "GNU" in r.stdout


def digest(tag: str, s: str) -> str:
    return f"ghcr.io/o/r/{s}@sha256:{hashlib.sha256(f'{tag}/{s}'.encode()).hexdigest()}"


class Box:
    """가짜 서버: release v0.1.1 배포됨(current → v0.1.1), 모델 v1, 버킷 current.json = v1."""

    def __init__(self, tmp: Path):
        self.tmp = tmp
        self.src, self.srv, self.bucket, self.state, self.bin = (tmp / n for n in ["src", "srv", "bucket", "state", "bin"])
        for d in [self.src, self.srv, self.bucket, self.state, self.bin]:
            d.mkdir()
        for f in [*DEPLOY.glob("*.sh"), DEPLOY / "model_history.py", DEPLOY / "smoke_checks.py"]:  # lib.sh가 생겨도(#24), 관측소 기록(#85)도 같이 복사
            _exe(self.src / f.name, f.read_text(encoding="utf-8"))
        _exe(self.src / "smoke.sh", FAKE_SMOKE)
        (self.src / "compose.yml").write_text("# compose new\n")
        (self.src / "Caddyfile").write_text("# caddy new\n")
        _exe(self.bin / "docker", FAKE_DOCKER)
        _exe(self.bin / "aws", FAKE_AWS)
        _exe(self.bin / "curl", FAKE_CURL)
        if not _gnu_sed():
            _exe(self.bin / "sed", FAKE_SED)
        self.add_release("v0.1.1")
        (self.srv / "releases" / "current").symlink_to("v0.1.1", target_is_directory=True)
        shutil.copy(self.srv / "releases/v0.1.1/compose.yml", self.srv / "compose.yml")
        shutil.copy(self.srv / "releases/v0.1.1/Caddyfile", self.srv / "Caddyfile")
        (self.bucket / "current.json").write_text(json.dumps({"version": "v1"}))
        lines = ["SITE_ADDRESS=example.test", "POSTGRES_PASSWORD=x", "BUCKET=b",
                 *[f"IMAGE_{s.upper()}={digest('v0.1.1', s)}" for s in SERVICES], "APP_VERSION=v0.1.1", "MODEL_VERSION=v1"]
        (self.srv / ".env").write_text("\n".join(lines) + "\n")
        (self.state / "api_model").write_text("v1\n")
        for s in SERVICES:
            (self.state / f"img_{s}").write_text(digest("v0.1.1", s) + "\n")

    def add_release(self, tag: str) -> None:
        r = self.srv / "releases" / tag
        r.mkdir(parents=True)
        (r / "release.json").write_text(json.dumps({"tag": tag, **{s: digest(tag, s) for s in SERVICES}}))
        (r / "compose.yml").write_text(f"# compose {tag}\n")
        (r / "Caddyfile").write_text(f"# caddy {tag}\n")

    def release_json(self, tag: str, salt: str = "") -> Path:
        p = self.tmp / f"release-{hashlib.sha256((tag + salt).encode()).hexdigest()[:8]}.json"
        p.write_text(json.dumps({"tag": tag, **{s: digest(tag + salt, s) for s in SERVICES}}))
        return p

    def flag(self, name: str, text: str = "") -> None:
        (self.state / name).write_text(text)

    def run(self, rel: Path, extra_env: dict | None = None, path: str | None = None) -> subprocess.CompletedProcess:
        env = {**os.environ, "PATH": path or f"{self.bin}:{os.environ['PATH']}", "SRV": str(self.srv),
               "FAKE_STATE": str(self.state), "FAKE_BUCKET": str(self.bucket), **(extra_env or {})}
        return subprocess.run(["bash", str(self.src / "deploy.sh"), str(rel)], env=env, capture_output=True, text=True, timeout=60)

    # 관찰
    def env(self, key: str) -> str:
        return [ln.split("=", 1)[1] for ln in (self.srv / ".env").read_text().splitlines() if ln.startswith(key + "=")][-1]

    def calls(self) -> str:
        p = self.state / "calls"
        return p.read_text() if p.exists() else ""

    def current(self) -> Path:
        return (self.srv / "releases" / "current").resolve()


@pytest.fixture
def box(tmp_path):
    return Box(tmp_path)


def untouched(box: Box, before_env: str) -> None:
    assert (box.srv / ".env").read_text() == before_env
    assert "compose up" not in box.calls() and "compose pull" not in box.calls()
    assert not (box.srv / "releases" / "v0.2.0").exists()
    assert box.current() == (box.srv / "releases" / "v0.1.1").resolve()


# ---------- 정상 ----------
def test_새_태그_배포_성공과_current_링크가_실제_release로(box):
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode == 0, r.stderr
    assert box.env("IMAGE_API") == digest("v0.2.0", "api")
    assert os.readlink(box.srv / "releases" / "current") == "v0.2.0"
    assert json.loads((box.srv / "releases/current/release.json").read_text())["tag"] == "v0.2.0"  # 링크를 실제로 따라감
    assert (box.state / "smoke_compose_dir").read_text().strip() == str(box.srv)  # smoke가 서버 compose를 봄


def test_예전_모양_링크도_이전_release로_읽음(box):
    cur = box.srv / "releases" / "current"
    cur.unlink()
    cur.symlink_to("releases/v0.1.1")  # 예전 deploy.sh가 만든 (끊어진) 모양
    box.flag("smoke_fail_api", digest("v0.2.0", "api"))
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0 and "v0.1.1로 자동 복귀" in r.stderr
    assert box.env("IMAGE_API") == digest("v0.1.1", "api")


# ---------- current.json: 객체 없음만 초기 상태 ----------
def test_current_json_없음_404는_초기_상태로_통과(box):
    box.flag("aws_mode", "missing")
    (box.srv / ".env").write_text((box.srv / ".env").read_text().replace("MODEL_VERSION=v1", "MODEL_VERSION="))
    box.flag("api_absent")
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode == 0, r.stderr
    assert "초기 상태" in r.stdout
    # head-bucket이 찍는 JSON이 pointer에 섞이지 않음(Codex 3차)
    assert "current.json=none\n" in r.stdout and "BucketRegion" not in r.stdout


@pytest.mark.parametrize("mode,why", [("forbidden", "403"), ("network", "connect"),
                                      ("nobucket", "접근할 수 없음"), ("nosuchbucket", "NoSuchBucket")])
def test_권한_통신_오류는_바꾸기_전에_실패(box, mode, why):
    box.flag("aws_mode", mode)
    before = (box.srv / ".env").read_text()
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0 and why in r.stderr and "바꾸지 않음" in r.stderr
    untouched(box, before)


@pytest.mark.parametrize("body", ["not json", "{}", '{"version": "../x"}', '{"version": 3}', '{"version": "none"}'])
def test_JSON_오류_이상한_버전은_실패(box, body):
    (box.bucket / "current.json").write_text(body)
    before = (box.srv / ".env").read_text()
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0 and "current.json" in r.stderr
    untouched(box, before)


def test_BUCKET_없음은_실패(box):
    env = (box.srv / ".env").read_text().replace("BUCKET=b\n", "")
    (box.srv / ".env").write_text(env)
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0 and "BUCKET" in r.stderr
    untouched(box, env)


def test_aws_없음은_실패(box):
    # 가짜 bin에서 aws를 빼고, 시스템 명령은 aws만 뺀 링크 폴더로 준다
    # (Amazon Linux 2023 검사 러너는 /usr/bin/aws가 기본으로 있어 /usr/bin을 그대로 주면 '없음'이 안 됨, #278)
    (box.bin / "aws").unlink()
    sysbin = box.tmp / "sysbin-no-aws"
    sysbin.mkdir()
    for d in ("/usr/bin", "/bin"):
        for p in Path(d).iterdir():
            if p.name != "aws" and not os.path.lexists(sysbin / p.name):  # /bin이 /usr/bin 링크인 경우 겹침
                (sysbin / p.name).symlink_to(p)
    before = (box.srv / ".env").read_text()
    r = box.run(box.release_json("v0.2.0"), path=f"{box.bin}:{sysbin}")
    assert r.returncode != 0 and "aws" in r.stderr
    untouched(box, before)


# ---------- 같은 태그: 시도별 보존 ----------
def test_같은_태그를_다른_내용으로_다시_배포하면_r2에_따로_두고_원본_보존(box):
    original = (box.srv / "releases/v0.1.1/release.json").read_text()
    r = box.run(box.release_json("v0.1.1", salt="-rebuilt"))  # 수동 실행이 다시 빌드해 digest가 다름
    assert r.returncode == 0, r.stderr
    assert (box.srv / "releases/v0.1.1/release.json").read_text() == original
    assert os.readlink(box.srv / "releases" / "current") == "v0.1.1-r2"
    assert json.loads((box.srv / "releases/current/release.json").read_text())["api"] == digest("v0.1.1-rebuilt", "api")
    assert "deployed v0.1.1-r2" in (box.srv / "releases/history.log").read_text()


def test_같은_태그_같은_내용은_그_폴더로_다시_배포(box):
    for f in ["compose.yml", "Caddyfile"]:
        shutil.copy(box.srv / "releases/v0.1.1" / f, box.src / f)
    rel = box.tmp / "same.json"
    shutil.copy(box.srv / "releases/v0.1.1/release.json", rel)
    r = box.run(rel)
    assert r.returncode == 0, r.stderr
    assert "그대로 다시 배포" in r.stdout and not (box.srv / "releases/v0.1.1-r2").exists()


# ---------- 실패 → 이전 release(다른 digest)로 복귀 ----------
def test_실패하면_다른_digest의_이전_release로_복귀(box):
    box.flag("smoke_fail_api", digest("v0.2.0", "api"))  # 새 release일 때만 확인 실패
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0 and "v0.1.1로 자동 복귀" in r.stderr
    for s in SERVICES:
        assert box.env(f"IMAGE_{s.upper()}") == digest("v0.1.1", s)
        assert (box.state / f"img_{s}").read_text().strip() == digest("v0.1.1", s)
    assert (box.srv / "compose.yml").read_text() == "# compose v0.1.1\n"
    assert box.current() == (box.srv / "releases" / "v0.1.1").resolve()
    assert (box.srv / "releases/v0.2.0/release.json").exists()  # 실패한 release 기록은 남음(다시 쓰지 않음)


def events(box: Box) -> list[dict]:
    p = box.state / "sql"
    return history_rows(p.read_text() if p.exists() else "")["events"]


def test_자동_복귀는_관측소에_한_행으로_기록(box):
    """#85·Q118: 이전 = 실패한 새 release, 대상 = 돌아간 release, ok = 복귀 성공"""
    box.flag("smoke_fail_api", digest("v0.2.0", "api"))
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0
    [e] = events(box)
    assert (e["kind"], e["from_version"], e["to_version"], e["ok"]) == ("auto_revert", "v0.2.0", "v0.1.1", 1)
    assert "서비스별 확인 실패" in e["reason"]


def test_자동_복귀_시연도_기록되고_이유에_시연이라고(box):
    box.add_release("v0.1.0")
    r = box.run(box.release_json("v0.1.0"), extra_env={"SIMULATE_FAILURE": "1"})
    assert r.returncode != 0
    [e] = events(box)
    assert (e["kind"], e["to_version"], e["ok"]) == ("auto_revert", "v0.1.1", 1) and "시연" in e["reason"]


def test_자동_복귀도_실패하면_ok_false로_기록(box):
    box.flag("smoke_fail")  # 새 release도 이전 release도 확인 실패
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0 and "자동 복귀도 실패" in r.stderr
    [e] = events(box)
    assert (e["kind"], e["ok"]) == ("auto_revert", 0) and "사람이 확인" in e["reason"]


def test_기록이_실패해도_자동_복귀는_그대로(box):
    box.flag("db_fail")
    box.flag("smoke_fail_api", digest("v0.2.0", "api"))
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0 and "v0.1.1로 자동 복귀" in r.stderr
    assert box.current() == (box.srv / "releases" / "v0.1.1").resolve()
    for s in SERVICES:
        assert (box.state / f"img_{s}").read_text().strip() == digest("v0.1.1", s)
    assert "관측소 기록을 DB에 넣지 못함" in r.stderr


def test_성공한_배포는_기록하지_않음(box):
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode == 0, r.stderr
    assert events(box) == []


def test_이상한_태그는_거부(box):
    before = (box.srv / ".env").read_text()
    r = box.run(box.release_json("../x"))
    assert r.returncode != 0 and "태그 이름" in r.stderr
    untouched(box, before)


def test_자동_복귀_시연_절차_SIMULATE_FAILURE로_다른_digest의_v0_1_1로_돌아옴(box):
    # PR 본문 시연: 지금 v0.1.1에서 tag=v0.1.0 + simulate_failure → v0.1.0을 올렸다가 확인 실패 → v0.1.1로 복귀
    box.add_release("v0.1.0")
    r = box.run(box.release_json("v0.1.0"), extra_env={"SIMULATE_FAILURE": "1"})
    assert r.returncode != 0 and "v0.1.1로 자동 복귀" in r.stderr
    for s in SERVICES:
        assert (box.state / f"img_{s}").read_text().strip() == digest("v0.1.1", s)
    assert digest("v0.1.0", "api") != digest("v0.1.1", "api")
    assert "compose up" in box.calls() and box.calls().count("compose up") >= 4  # 올렸다가 다시 올림
    assert box.current() == (box.srv / "releases" / "v0.1.1").resolve()


# ---------- 실행 중 모델: 컨테이너 없음과 확인 실패를 구분 ----------
def test_api_컨테이너가_없으면_첫_배포로_통과(box):
    box.flag("api_absent")
    box.flag("api_down")  # exec도 안 됨 — 그래도 컨테이너가 없으니 '(api 없음)'
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode == 0, r.stderr
    assert "(api 없음)" in r.stdout


def test_api는_있는데_health를_못_읽으면_바꾸기_전에_실패(box):
    box.flag("api_down")
    before = (box.srv / ".env").read_text()
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0 and "/health를 읽지 못함" in r.stderr
    untouched(box, before)


# ---------- server.env.example 그대로 준비한 첫 배포 ----------
def test_예시_파일대로_준비하면_첫_배포가_됨(box):
    example = (DEPLOY / "server.env.example").read_text(encoding="utf-8")
    keys = [ln.split("=", 1)[0] for ln in example.splitlines() if ln and not ln.startswith("#")]
    assert "BUCKET" in keys  # 필수 키가 예시에 있음(Codex 2차 P1)
    filled = {"POSTGRES_PASSWORD": "x", "BUCKET": "b"}  # 사람이 채우는 값
    lines = [f"{k}={filled[k]}" if k in filled else ln
             for ln in example.splitlines() if ln and not ln.startswith("#") for k in [ln.split("=", 1)[0]]]
    shutil.rmtree(box.srv / "releases")
    (box.srv / ".env").write_text("\n".join(lines) + "\n")
    (box.bucket / "current.json").unlink()  # 첫 배포: 버킷은 있고 current.json만 없음
    box.flag("aws_mode", "missing")
    box.flag("api_absent")
    r = box.run(box.release_json("v0.1.0"))
    assert r.returncode == 0, r.stderr
    assert os.readlink(box.srv / "releases" / "current") == "v0.1.0"
    assert box.env("IMAGE_API") == digest("v0.1.0", "api")


def test_docker_compose_ps가_실패하면_api_없음으로_보지_않고_멈춤(box):
    box.flag("ps_fail")
    before = (box.srv / ".env").read_text()
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0 and "compose ps 실패" in r.stderr
    untouched(box, before)


def test_멈춘_api_컨테이너는_없음이_아님(box):
    box.flag("api_stopped")  # ps(-a 없이)에는 안 보이고 -a에만 보임, /health는 못 읽음
    box.flag("api_down")
    before = (box.srv / ".env").read_text()
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0 and "/health를 읽지 못함" in r.stderr
    untouched(box, before)


def test_첫_배포는_compose_yml이_없어도_api_없음으로_통과(box):
    # v0.1.0 실제 첫 배포에서 발견: 서버 폴더에 compose.yml이 없으면 docker compose ps가 실패한다
    (box.srv / "compose.yml").unlink()
    box.flag("ps_fail")  # compose 파일이 없을 때의 ps 실패를 흉내
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode == 0, r.stderr
    assert "(api 없음" in r.stdout


# ---------- 운영 설정 폴더(#195, deploy/ops): release마다 같이, 롤백하면 그때 것으로 ----------
def _ops(dirpath: Path, text: str) -> None:
    (dirpath / "ops").mkdir(parents=True, exist_ok=True)
    (dirpath / "ops" / "prometheus.yml").write_text(text)


def test_ops_폴더도_release에_복사되고_서버에_놓임(box):
    _ops(box.src, "# prom new\n")
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode == 0, r.stderr
    assert (box.srv / "releases/v0.2.0/ops/prometheus.yml").read_text() == "# prom new\n"
    assert (box.srv / "ops/prometheus.yml").read_text() == "# prom new\n"


def test_같은_태그라도_ops가_다르면_r2에_따로(box):
    for f in ["compose.yml", "Caddyfile"]:
        shutil.copy(box.srv / "releases/v0.1.1" / f, box.src / f)
    _ops(box.src, "# prom changed\n")  # v0.1.1에는 ops가 없음
    rel = box.tmp / "same.json"
    shutil.copy(box.srv / "releases/v0.1.1/release.json", rel)
    r = box.run(rel)
    assert r.returncode == 0, r.stderr
    assert (box.srv / "releases/v0.1.1-r2/ops/prometheus.yml").exists()
    assert not (box.srv / "releases/v0.1.1/ops").exists()  # 원본 보존


def test_ops_없는_예전_release로_자동_복귀하면_서버_ops도_지움(box):
    _ops(box.src, "# prom new\n")
    box.flag("smoke_fail_api", digest("v0.2.0", "api"))
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0 and "v0.1.1로 자동 복귀" in r.stderr
    assert not (box.srv / "ops").exists()


def test_운영_지표가_없는_compose면_건너뛰고_배포는_성공(box):
    r = box.run(box.release_json("v0.2.0"))  # 가짜 compose config는 서비스 목록을 못 줌 = 운영 지표 없음
    assert r.returncode == 0, r.stderr
    assert "운영 지표가 없음" in r.stdout


# ---------- 운영 화면(#195 ②): Grafana·/ops 스킨 페이지 ----------
OPS_SERVICES = "postgres\nmigrate\napi\nroom\nweb\ncollector\ncaddy\nnode-exporter\nprometheus\ngrafana\n"
GOOD_PW = "abcDEF123456xyz"


def _with_grafana(box, pw: str | None = GOOD_PW) -> None:
    box.flag("services", OPS_SERVICES)
    if pw is not None:
        with (box.srv / ".env").open("a") as f:
            f.write(f"GRAFANA_DB_PASSWORD={pw}\n")


def _sql(box) -> str:
    p = box.state / "sql"
    return p.read_text() if p.exists() else ""


def test_ops_폴더는_지우지_않고_안만_바꿈_caddy가_붙잡은_폴더가_그대로(box):
    # caddy는 ops 폴더를 통째로 연결해 둔다. 폴더를 새로 만들면 실행 중 caddy는 지워진 옛 폴더를 계속 본다
    _ops(box.srv, "# prom old\n")
    (box.srv / "ops" / "stale.txt").write_text("old")
    before = (box.srv / "ops").stat().st_ino
    _ops(box.src, "# prom new\n")
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode == 0, r.stderr
    assert (box.srv / "ops").stat().st_ino == before
    assert (box.srv / "ops/prometheus.yml").read_text() == "# prom new\n"
    assert not (box.srv / "ops/stale.txt").exists()  # release에 없는 파일은 남기지 않음


def test_운영_서비스는_설정을_다시_읽도록_새로_만들고_DB_읽기_사용자를_준비(box):
    _ops(box.src, "# prom new\n")
    _with_grafana(box)
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode == 0, r.stderr
    assert "compose up -d --force-recreate node-exporter prometheus grafana" in box.calls()
    sql = _sql(box)
    assert "CREATE ROLE grafana_reader" in sql and f"PASSWORD '{GOOD_PW}'" in sql
    assert "default_transaction_read_only = on" in sql
    assert "GRANT SELECT ON observations, labels, best_labels, predictions, scores, collector_runs, model_runs, model_events" in sql
    assert "GRANT INSERT" not in sql and "GRANT ALL" not in sql
    assert GOOD_PW not in r.stdout + r.stderr  # 비밀번호는 표준 입력으로만


def test_DB_비밀번호가_없으면_읽기_사용자를_만들지_않고_배포는_성공(box):
    _ops(box.src, "# prom new\n")
    _with_grafana(box, pw=None)
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode == 0, r.stderr
    assert "grafana_reader" not in _sql(box)
    assert "GRAFANA_DB_PASSWORD 없음" in r.stdout


@pytest.mark.parametrize("pw", ["short1", "abc'; DROP ROLE x; --", "한글비밀번호입니다1234"])
def test_DB_비밀번호가_영문_숫자_12자_이상이_아니면_SQL을_보내지_않음(box, pw):
    _ops(box.src, "# prom new\n")
    _with_grafana(box, pw=pw)
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode == 0, r.stderr  # 운영 화면 문제로 배포를 실패시키지 않음
    assert "grafana_reader" not in _sql(box)
    assert "읽기 전용 사용자 준비 실패" in r.stderr


def test_DB_읽기_사용자_준비가_실패해도_배포는_성공(box):
    _ops(box.src, "# prom new\n")
    _with_grafana(box)
    box.flag("db_fail")
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode == 0, r.stderr
    assert "읽기 전용 사용자 준비 실패" in r.stderr


# ---------- 이미지 받기: 앱과 운영 지표를 따로(#195, Codex 0c42e1d ④) — 과제 필수 배포 경로를 운영 화면이 막지 않음 ----------
def test_운영_이미지를_못_받아도_앱_배포는_성공(box):
    _ops(box.src, "# prom new\n")
    _with_grafana(box)
    box.flag("ops_pull_fail")
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode == 0, r.stderr
    assert box.current() == (box.srv / "releases/v0.2.0").resolve()
    assert box.env("IMAGE_API") == digest("v0.2.0", "api")
    assert "운영 지표 이미지(node-exporter prometheus grafana) 받기 실패" in r.stderr
    assert "docker compose pull -q postgres migrate api room web collector caddy\n" in box.calls()


def test_앱_이미지를_못_받으면_배포는_실패하고_이전_release로(box):
    box.flag("app_pull_fail", digest("v0.2.0", "api"))
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0 and "v0.1.1로 자동 복귀" in r.stderr
    assert box.env("IMAGE_API") == digest("v0.1.1", "api")


# ---------- 곡 파일(#182, Codex 828da76 높음): release마다 확인된 곡 사본, 자동 복귀는 버킷 없이 ----------
MUSIC_COMPOSE = "# compose music\nservices:\n  web:\n    volumes:\n      - ./music:/srv/music:ro\n"
OLD_SONG, NEW_SONG = b"OggS-old-recording", b"OggS-new-recording"


def _music(box: Box, body: bytes, name: str = "a.ogg") -> Path:
    """버킷 music/<name>을 body로 두고 그 해시의 곡 목록을 만든다. 배포할 compose에 곡 연결을 넣음"""
    (box.bucket / "music").mkdir(exist_ok=True)
    (box.bucket / "music" / name).write_bytes(body)
    sha = hashlib.sha256(body).hexdigest()
    cat = box.tmp / f"catalog-{sha[:8]}.json"
    cat.write_text(json.dumps({"tracks": [{"file": f"/music/{name}", "sha256": sha}]}))
    (box.src / "compose.yml").write_text(MUSIC_COMPOSE)
    return cat


def _deploy_with_music(box: Box, tag: str, body: bytes) -> subprocess.CompletedProcess:
    return box.run(box.release_json(tag), {"MUSIC_CATALOG": str(_music(box, body)), "CHECK_SLEEP": "0"})


def test_곡은_release마다_확인된_사본으로_두고_서버_music을_그것으로(box):
    r = _deploy_with_music(box, "v0.2.0", OLD_SONG)
    assert r.returncode == 0, r.stderr
    assert (box.srv / "releases/v0.2.0/music/a.ogg").read_bytes() == OLD_SONG
    assert (box.srv / "music/a.ogg").read_bytes() == OLD_SONG
    assert not (box.srv / "releases/v0.2.0/.music.tmp").exists()


def test_버킷_장애로_새_배포가_실패해도_이전_release_곡_사본으로_자동_복귀(box):
    assert _deploy_with_music(box, "v0.2.0", OLD_SONG).returncode == 0
    (box.state / "calls").unlink()
    box.flag("music_fail")  # 버킷 통신 장애
    r = _deploy_with_music(box, "v0.3.0", NEW_SONG)
    assert r.returncode != 0 and "v0.2.0로 자동 복귀" in r.stderr, r.stderr
    assert box.current() == (box.srv / "releases" / "v0.2.0").resolve()
    assert box.env("IMAGE_API") == digest("v0.2.0", "api")
    assert (box.srv / "music/a.ogg").read_bytes() == OLD_SONG
    assert not (box.srv / "releases/v0.3.0/music").exists()  # 확인 못 한 곡은 사본이 되지 않음
    assert box.calls().count("aws s3 sync") == 1  # 새 release에서 한 번뿐 — 복귀는 버킷을 보지 않음
    [e] = events(box)
    assert (e["kind"], e["from_version"], e["to_version"], e["ok"]) == ("auto_revert", "v0.3.0", "v0.2.0", 1)


def test_같은_경로_곡이_바뀐_뒤에도_자동_복귀는_이전_release의_곡으로(box):
    assert _deploy_with_music(box, "v0.2.0", OLD_SONG).returncode == 0
    box.flag("smoke_fail_api", digest("v0.3.0", "api"))  # 새 release만 확인 실패
    r = _deploy_with_music(box, "v0.3.0", NEW_SONG)  # 버킷 music/a.ogg가 새 녹음으로 바뀜
    assert r.returncode != 0 and "v0.2.0로 자동 복귀" in r.stderr, r.stderr
    assert (box.srv / "music/a.ogg").read_bytes() == OLD_SONG
    assert (box.srv / "releases/v0.2.0/music/a.ogg").read_bytes() == OLD_SONG  # 하드 링크로 깔았어도 사본은 그대로
    assert (box.srv / "releases/v0.3.0/music/a.ogg").read_bytes() == NEW_SONG


def test_버킷_곡이_곡_목록_해시와_다르면_사본을_만들지_않고_배포_실패(box):
    assert _deploy_with_music(box, "v0.2.0", OLD_SONG).returncode == 0
    cat = _music(box, NEW_SONG)
    (box.bucket / "music/a.ogg").write_bytes(b"OggS-tampered")
    r = box.run(box.release_json("v0.3.0"), {"MUSIC_CATALOG": str(cat), "CHECK_SLEEP": "0"})
    assert r.returncode != 0 and "v0.2.0로 자동 복귀" in r.stderr, r.stderr
    assert not (box.srv / "releases/v0.3.0/music").exists()
    assert (box.srv / "music/a.ogg").read_bytes() == OLD_SONG

# ---------- 배포 중 표시(#240, Codex bf89e63 지적 2): 실제 apply_release 성공·실패 경로에서 생기고 지워지는지 ----------
def seen_deploying(box: Box) -> list[str]:
    p = box.state / "deploying_seen"
    return p.read_text().split() if p.exists() else []


def test_배포_중_표시는_묶음을_바꾸는_동안만_있고_성공하면_지움(box):
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode == 0, r.stderr
    assert "v0.2.0" in seen_deploying(box)  # docker compose up 때 state/deploying이 있었음
    assert not (box.state / "deploying_at_smoke").exists()  # apply_release가 끝나며 바로 지움(trap을 기다리지 않음)
    assert (box.srv / "state").is_dir() and not (box.srv / "state/deploying").exists()


def test_배포_뒤_확인이_실패해_자동_복귀해도_표시는_지움(box):
    box.flag("smoke_fail_api", digest("v0.2.0", "api"))
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0 and "v0.1.1로 자동 복귀" in r.stderr
    assert {"v0.2.0", "v0.1.1"} <= set(seen_deploying(box))  # 새 release 적용·복귀 적용 모두 표시 중
    assert not (box.state / "deploying_at_smoke").exists()
    assert not (box.srv / "state/deploying").exists()


def test_적용_자체가_실패해도_표시는_지움(box):
    box.flag("app_pull_fail", digest("v0.2.0", "api"))
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0
    assert not (box.srv / "state/deploying").exists()


def test_적용_전에_멈춰도_남은_표시를_지움(box):
    # 지난번 배포가 중간에 끊겨 남은 표시: 이번 배포가 바꾸기 전에 실패해도(trap EXIT) 지워 평소 문구로
    (box.srv / "state").mkdir()
    (box.srv / "state/deploying").write_text("")
    box.flag("aws_mode", "forbidden")
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode != 0 and "compose up" not in box.calls()
    assert not (box.srv / "state/deploying").exists()


def test_표시를_못_써도_배포는_성공(box):
    (box.srv / "state").write_text("폴더 자리에 파일")  # mkdir·touch 실패
    r = box.run(box.release_json("v0.2.0"))
    assert r.returncode == 0, r.stderr
    assert "배포 중 표시(state/deploying)를 못 씀" in r.stderr
    assert box.current() == (box.srv / "releases/v0.2.0").resolve()

