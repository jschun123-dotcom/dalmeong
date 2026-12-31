"""음원 버킷 workflow와 전송 계약. AWS·curl 대역만 사용, 실제 키·서버·네트워크 접근 없음."""
from pathlib import Path
import hashlib
import json
import os
import shutil
import subprocess
import sys

import pytest
import yaml

ROOT = Path(__file__).resolve().parents[2]
BASH = shutil.which("bash") if os.name != "nt" else "C:/Program Files/Git/bin/bash.exe"
SONG = b"OggSfixture-recording"
SHA = hashlib.sha256(SONG).hexdigest()


def test_music_workflow_main_guard_and_serial_state():
    doc = yaml.safe_load((ROOT / ".github/workflows/music.yml").read_text(encoding="utf-8"))
    assert set(doc.get("on", doc.get(True))) == {"workflow_dispatch"}
    jobs = doc["jobs"]
    assert jobs["guard"]["runs-on"] == ["self-hosted", "ci"]  # 판정은 검사 러너(#278)
    guard = jobs["guard"]["steps"][0]
    assert guard["env"] == {"REF": "${{ github.ref }}"}
    assert "refs/heads/main" in guard["run"] and "exit 1" in guard["run"]
    job = jobs["upload"]
    assert job["needs"] == "guard"
    assert job["if"] == "github.ref == 'refs/heads/main'"
    assert job["runs-on"] == ["self-hosted", "lightsail"]
    assert job["concurrency"] == {"group": "lightsail-state", "cancel-in-progress": False}
    assert job["steps"][-1]["run"] == "deploy/music_upload.sh web/music/catalog.json"


@pytest.fixture
def upload_box(tmp_path):
    if not BASH or not Path(BASH).is_file():
        pytest.skip("기존 Bash 없음(설치 안 함)")
    src = tmp_path / "deploy"
    src.mkdir()
    shutil.copyfile(ROOT / "deploy/music_upload.sh", src / "music_upload.sh")
    (src / "lib.sh").write_text("envget() { echo fixture-bucket; }\nfail() { echo \"$*\" >&2; exit 1; }\n", encoding="utf-8")
    tools = tmp_path / "bin"
    tools.mkdir()
    scripts = {
        "aws": r'''#!/usr/bin/env bash
printf '%s\n' "$*" >> "$EVENTS"
if [ "$1" = s3api ]; then
  if [ -n "${HAVE_HASH:-}" ]; then echo "$HAVE_HASH"; exit 0; fi
  exit 1
fi
[ "${UPLOAD_FAIL:-0}" = 0 ] || exit 9
''',
        "curl": r'''#!/usr/bin/env bash
printf 'download\n' >> "$EVENTS"
while [ "$#" -gt 0 ]; do
  if [ "$1" = -o ]; then shift; out="$1"; fi
  shift
done
if [ "${HTML_BODY:-0}" = 1 ]; then printf '<html>error' > "$out"; else printf 'OggSfixture-recording' > "$out"; fi
''',
        "sleep": "#!/usr/bin/env bash\nexit 0\n",
        "python3": r'''#!/usr/bin/env bash
args=()
for arg in "$@"; do
  if command -v cygpath >/dev/null && [[ "$arg" == /* ]]; then arg="$(cygpath -w "$arg")"; fi
  args+=("$arg")
done
exec "$MUSIC_TEST_PYTHON" "${args[@]}"
''',
    }
    for name, text in scripts.items():
        f = tools / name
        f.write_text(text, encoding="utf-8", newline="\n")
        f.chmod(0o755)
    events = tmp_path / "events"
    summary = tmp_path / "summary"
    manifest = tmp_path / "catalog.json"
    # 알려진 해시와 첫 업로드 해시 미기록 두 경우를 같은 흐름으로 검증한다.
    def run(sha=SHA, raw=None, **extra):
        manifest.write_text(raw if raw is not None else json.dumps({"tracks": [{"track_id": "fixture", "file": "/music/fixture.ogg", "sha256": sha, "download_url": "https://example.invalid/fixture.ogg"}]}), encoding="utf-8")
        env = {**os.environ, "PATH": str(tools) + os.pathsep + os.environ["PATH"], "SRV": tmp_path.as_posix(), "TMPDIR": tmp_path.as_posix(), "EVENTS": events.as_posix(), "GITHUB_STEP_SUMMARY": summary.as_posix(), "MUSIC_TEST_PYTHON": sys.executable.replace("\\", "/"), **extra}
        bootstrap = 'tools="$1"; if command -v cygpath >/dev/null; then tools="$(cygpath -u "$tools")"; fi; export PATH="$tools:$PATH"; exec bash "$2" "$3"'
        result = subprocess.run([BASH, "-c", bootstrap, "upload-test", tools.as_posix(), (src / "music_upload.sh").as_posix(), manifest.as_posix()], env=env, capture_output=True, encoding="utf-8", errors="replace", timeout=20)
        log = events.read_text(encoding="utf-8") if events.exists() else ""
        return result, log, summary
    return run


def test_verified_audio_upload_and_hash_summary(upload_box):
    result, log, summary = upload_box()
    assert result.returncode == 0, result.stderr
    assert "download" in log and "s3 cp" in log
    assert f"sha256={SHA}" in log
    assert SHA in summary.read_text(encoding="utf-8")


def test_existing_same_hash_skips_download(upload_box):
    result, log, _ = upload_box(HAVE_HASH=SHA)
    assert result.returncode == 0, result.stderr
    assert "download" not in log and "s3 cp" not in log


def test_unknown_hash_records_first_verified_audio(upload_box):
    result, log, summary = upload_box(sha=None)
    assert result.returncode == 0, result.stderr
    assert SHA in summary.read_text(encoding="utf-8")
    assert f"sha256={SHA}" in log


def test_wrong_hash_does_not_upload(upload_box):
    result, log, _ = upload_box(sha="0" * 64)
    assert result.returncode != 0
    assert "s3 cp" not in log


def test_html_body_does_not_upload_even_without_recorded_hash(upload_box):
    result, log, _ = upload_box(sha=None, HTML_BODY="1")
    assert result.returncode != 0
    assert "s3 cp" not in log


def test_upload_failure_is_job_failure(upload_box):
    result, _, _ = upload_box(UPLOAD_FAIL="1")
    assert result.returncode != 0


def test_bad_catalog_fails_before_any_bucket_operation(upload_box):
    result, log, _ = upload_box(raw="not json")
    assert result.returncode != 0
    assert log == ""


def test_room_image_includes_only_shared_music_catalog():
    dockerfile = (ROOT / "room/Dockerfile").read_text(encoding="utf-8")
    ignore = (ROOT / ".dockerignore").read_text(encoding="utf-8").splitlines()
    assert "COPY web/music/catalog.json ./web/music/catalog.json" in dockerfile
    assert "!web/music/catalog.json" in ignore
    assert "web" not in ignore  # 부모 통째 제외로 카탈로그 COPY를 막지 않음
    assert "public/music" in (ROOT / "web/.dockerignore").read_text(encoding="utf-8").splitlines()


@pytest.mark.parametrize("music_volume,aws_fail,expected", [(False, True, 0), (True, False, 0), (True, True, 1)])
def test_release_syncs_bucket_only_for_music_volume(tmp_path, music_volume, aws_fail, expected):
    if not BASH or not Path(BASH).is_file():
        pytest.skip("기존 Bash 없음(설치 안 함)")
    release = tmp_path / "release"
    release.mkdir()
    (release / "compose.yml").write_text("./music:/srv/music:ro" if music_volume else "old release", encoding="utf-8")
    (release / "Caddyfile").write_text("fixture", encoding="utf-8")
    (release / "music_catalog.json").write_text('{"tracks": []}', encoding="utf-8")  # 곡 확인(music_ok)은 대역
    # 실제 apply_release를 실행하되 외부 명령·설정 쓰기는 대역으로만 확인.
    script = r'''
set -euo pipefail
. "$1"
envget() { echo fixture; }
envset() { :; }
relget() { echo fixture; }
start_ops() { :; }
music_ok() { :; }
aws() { echo "AWS $*"; return "$FAKE_AWS_RC"; }
docker() { echo "DOCKER $*"; }
APP_SERVICES="web room api collector"
apply_release "$2"
'''
    result = subprocess.run([BASH, "-c", script, "release-test", (ROOT / "deploy/lib.sh").as_posix(), release.as_posix()], cwd=tmp_path, env={**os.environ, "FAKE_AWS_RC": "7" if aws_fail else "0"}, capture_output=True, encoding="utf-8", errors="replace", timeout=10)
    assert result.returncode == expected, result.stderr
    assert ("AWS s3 sync" in result.stdout) == music_volume
    assert ("DOCKER compose pull" in result.stdout) == (expected == 0)
