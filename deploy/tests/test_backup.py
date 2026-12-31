"""DB 백업 계약 테스트 (이슈 #25, Codex 검토 1/2 지적 두 개).

서버 스크립트 deploy/backup.sh를 실제로 실행하되 docker(postgres 명령)·aws는 가짜로 바꾼다.
확인하는 것: ① 되살린 DB의 표별 줄 수를 pg_dump 때 원본 줄 수와 견줘 다르면 실패(버킷에 안 올림),
백업 사이 원본이 바뀌면 다시(최대 3번) ② 버킷 목록 조회 실패는 실패, 파일이 없는 것만 허용, 오래된 백업 정리.
"""
import os
import shutil
import subprocess
from pathlib import Path

import pytest

DEPLOY = Path(__file__).resolve().parents[1]


def _bash4() -> bool:
    if os.name == "nt" or not shutil.which("bash"):
        return False
    r = subprocess.run(["bash", "-c", "echo ${BASH_VERSINFO[0]}"], capture_output=True, text=True)
    return r.returncode == 0 and int(r.stdout.strip() or 0) >= 4


pytestmark = pytest.mark.skipif(not _bash4(), reason="서버 스크립트(bash 4+) — Linux에서 실행(CI)")

SOURCE = "events\t12\nkp\t340\n"

# 원본 줄 수: state/source.tsv(늘 같음) 또는 state/source.seq(부를 때마다 다음 덩어리, '---'로 나눔)
# 되살린 DB 줄 수: state/restored.tsv가 있으면 그것, 없으면 마지막으로 백업한 원본 줄 수(정상)
FAKE_DOCKER = r"""#!/usr/bin/env bash
set -euo pipefail
S="$FAKE_STATE"
[ "$1 $2 $3 $4" = "compose exec -T postgres" ] || { echo "가짜 docker: 모르는 명령 $*" >&2; exit 2; }
shift 4
cmd="$1"; shift
db=""; prev=""
for a in "$@"; do [ "$prev" = -d ] && db="$a"; prev="$a"; done
case "$cmd" in
  psql)
    if [ "$db" = dalmeong ]; then
      if [ -f "$S/source.seq" ]; then
        n=$(cat "$S/calls" 2>/dev/null || echo 0); echo $((n + 1)) > "$S/calls"
        awk -v want="$n" 'BEGIN{RS="---\n"} NR-1==want{printf "%s", $0; found=1} END{if(!found) exit 1}' "$S/source.seq" \
          || awk 'BEGIN{RS="---\n"} {last=$0} END{printf "%s", last}' "$S/source.seq"
      else cat "$S/source.tsv"; fi
    else
      if [ -f "$S/restored.tsv" ]; then cat "$S/restored.tsv"; else cat "$S/dumped.tsv"; fi
    fi ;;
  pg_dump)
    # 백업 시점의 원본 = 바로 앞에 센 원본(정상 흐름)
    if [ -f "$S/source.seq" ]; then
      n=$(cat "$S/calls"); awk -v want="$((n - 1))" 'BEGIN{RS="---\n"} NR-1==want{printf "%s", $0}' "$S/source.seq" > "$S/dumped.tsv"
    else cp "$S/source.tsv" "$S/dumped.tsv"; fi
    echo "PGDMP-fake" ;;
  pg_restore) cat > /dev/null ;;
  dropdb|createdb) ;;
  *) echo "가짜 docker: 모르는 postgres 명령 $cmd" >&2; exit 2 ;;
esac
"""

# 버킷 = 폴더 $FAKE_BUCKET. state/list_fail이 있으면 목록 조회가 권한 오류로 실패
FAKE_AWS = r"""#!/usr/bin/env bash
set -euo pipefail
B="$FAKE_BUCKET"
key() { echo "${1#s3://*/}"; }
case "$1 $2" in
  "s3 cp") src="${@: -2:1}"; dst="$(key "${@: -1}")"; mkdir -p "$B/$(dirname "$dst")"; cp "$src" "$B/$dst" ;;
  "s3 ls") [ -e "$B/$(key "${@: -1}")" ] ;;
  "s3 rm") rm -f "$B/$(key "${@: -1}")" ;;
  "s3api list-objects-v2")
    if [ -f "$FAKE_STATE/list_fail" ]; then echo "An error occurred (AccessDenied) when calling the ListObjectsV2 operation" >&2; exit 254; fi
    ks=$(cd "$B" && find backups -type f 2>/dev/null | sort | paste -sd $'\t' -)
    if [ -n "$ks" ]; then echo "$ks"; else echo None; fi ;;
  *) echo "가짜 aws: 모르는 명령 $*" >&2; exit 2 ;;
esac
"""


def _exe(p: Path, text: str) -> None:
    p.write_text(text, encoding="utf-8", newline="\n")
    p.chmod(0o755)


class Box:
    def __init__(self, tmp: Path):
        self.srv, self.state, self.bucket, self.bin = (tmp / n for n in ["srv", "state", "bucket", "bin"])
        for d in [self.srv, self.state, self.bucket, self.bin]:
            d.mkdir()
        _exe(self.bin / "docker", FAKE_DOCKER)
        _exe(self.bin / "aws", FAKE_AWS)
        (self.srv / ".env").write_text("BUCKET=b\nAWS_DEFAULT_REGION=ap-southeast-2\n")
        (self.state / "source.tsv").write_text(SOURCE)

    def old_backups(self, n: int) -> list[str]:
        d = self.bucket / "backups"
        d.mkdir(exist_ok=True)
        names = [f"dalmeong-202601{i + 1:02d}T000000Z" for i in range(n)]
        for b in names:
            (d / f"{b}.dump").write_text("old")
            (d / f"{b}.counts.tsv").write_text("old")
        return names

    def dumps(self) -> list[str]:
        d = self.bucket / "backups"
        return sorted(p.name for p in d.glob("*.dump")) if d.exists() else []

    def run(self, **env) -> subprocess.CompletedProcess:
        e = {**os.environ, "PATH": f"{self.bin}:{os.environ['PATH']}", "SRV": str(self.srv),
             "FAKE_STATE": str(self.state), "FAKE_BUCKET": str(self.bucket), **env}
        return subprocess.run(["bash", str(DEPLOY / "backup.sh")], env=e, capture_output=True, text=True, timeout=60)


@pytest.fixture
def box(tmp_path):
    return Box(tmp_path)


# ---------- ① 원본 줄 수와 견주기 ----------
def test_ok_uploads_dump_and_counts_equal_to_source(box):
    r = box.run()
    assert r.returncode == 0, r.stderr
    [dump] = box.dumps()
    counts = (box.bucket / "backups" / dump.replace(".dump", ".counts.tsv")).read_text()
    assert counts == SOURCE


def test_restored_counts_differ_from_source_fails_and_uploads_nothing(box):
    (box.state / "restored.tsv").write_text("events\t12\nkp\t339\n")  # 한 줄 빠짐
    r = box.run()
    assert r.returncode != 0
    assert "원본과 다름" in r.stderr
    assert box.dumps() == []


def test_restored_missing_table_fails(box):
    (box.state / "restored.tsv").write_text("kp\t340\n")
    r = box.run()
    assert r.returncode != 0 and "원본과 다름" in r.stderr
    assert box.dumps() == []


def test_source_changed_once_during_dump_retries_then_ok(box):
    # 1차: 앞 12/340 → 뒤 13/340(바뀜) / 2차: 앞뒤 13/340 → 그 백업을 씀
    (box.state / "source.tsv").unlink()
    (box.state / "source.seq").write_text("events\t12\nkp\t340\n---\nevents\t13\nkp\t340\n---\nevents\t13\nkp\t340\n---\nevents\t13\nkp\t340\n")
    r = box.run()
    assert r.returncode == 0, r.stderr
    assert "다시" in r.stdout
    [dump] = box.dumps()
    assert (box.bucket / "backups" / dump.replace(".dump", ".counts.tsv")).read_text() == "events\t13\nkp\t340\n"


def test_source_keeps_changing_fails_after_three(box):
    (box.state / "source.tsv").unlink()
    (box.state / "source.seq").write_text("---\n".join(f"events\t{i}\n" for i in range(10)))
    r = box.run()
    assert r.returncode != 0 and "3번" in r.stderr
    assert box.dumps() == []


# ---------- ② 목록 조회 ----------
def test_list_failure_fails_and_keeps_old_backups(box):
    old = box.old_backups(15)
    (box.state / "list_fail").touch()
    r = box.run(BACKUP_KEEP="14")
    assert r.returncode != 0
    assert "목록을 읽지 못함" in r.stderr
    assert all(f"{b}.dump" in box.dumps() for b in old)  # 하나도 안 지움


def test_empty_bucket_is_ok(box):
    r = box.run()
    assert r.returncode == 0, r.stderr
    assert len(box.dumps()) == 1


def test_prunes_to_keep_oldest_first_and_ignores_other_names(box):
    old = box.old_backups(4)
    (box.bucket / "backups" / "note.txt").write_text("x")
    r = box.run(BACKUP_KEEP="3")
    assert r.returncode == 0, r.stderr
    left = box.dumps()
    assert len(left) == 3
    assert f"{old[0]}.dump" not in left and f"{old[1]}.dump" not in left
    assert not (box.bucket / "backups" / f"{old[0]}.counts.tsv").exists()
    assert (box.bucket / "backups" / "note.txt").exists()
