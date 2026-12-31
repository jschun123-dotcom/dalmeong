"""매일 DB 백업 워크플로의 계약 (이슈 #25, AGENTS.md 보안·ARCHITECTURE 6-1).

서버에서 실제로 도는지는 Actions 실행 링크로 확인한다. 여기서는 러너 규칙만 본다:
- 트리거는 schedule(main)과 workflow_dispatch뿐 (PR·push로 운영 러너(lightsail) job이 시작되지 않음)
- 운영 러너(lightsail) job은 main일 때만, 검사 러너(ci) guard를 거친 뒤에만
- 운영 러너(lightsail) job은 concurrency lightsail-state, 실행 중 취소 안 함
- 백업 스크립트는 올리기가 끝난 뒤에만 오래된 백업을 지운다
"""

from __future__ import annotations

from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github" / "workflows" / "backup.yml"
SCRIPT = ROOT / "deploy" / "backup.sh"


def load() -> dict:
    doc = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))
    # YAML 1.1에서 `on:` 키는 True로 읽힌다
    doc["on"] = doc.pop(True, doc.get("on"))
    return doc


def self_hosted_jobs(doc: dict) -> dict:
    return {k: j for k, j in doc["jobs"].items() if k != "guard"}  # guard(검사 러너)를 뺀 서버 일 job


def test_triggers_are_schedule_and_manual_only():
    on = load()["on"]
    assert set(on) == {"schedule", "workflow_dispatch"}
    assert len(on["schedule"]) == 1  # 하루 한 번
    minute, hour, dom, month, dow = on["schedule"][0]["cron"].split()
    assert (dom, month, dow) == ("*", "*", "*")
    assert minute.isdigit() and hour.isdigit()


def test_self_hosted_job_only_on_main_after_guard():
    doc = load()
    jobs = self_hosted_jobs(doc)
    assert list(jobs) == ["backup"]
    job = jobs["backup"]
    assert job["if"] == "github.ref == 'refs/heads/main'"
    guard = doc["jobs"][job["needs"]]
    assert guard["runs-on"] == ["self-hosted", "ci"]
    guard_script = guard["steps"][0]["run"]
    assert "refs/heads/main" in guard_script and "exit 1" in guard_script


def test_self_hosted_job_in_lightsail_state_group_not_cancelled():
    job = self_hosted_jobs(load())["backup"]
    assert job["concurrency"] == {
        "group": "lightsail-state",
        "cancel-in-progress": False,
    }


def test_no_secrets_or_inputs_in_workflow():
    text = WORKFLOW.read_text(encoding="utf-8")
    assert "secrets." not in text
    assert "inputs." not in text


def test_script_keeps_14_and_uses_region_from_env():
    """결정 017: Q80 보관 14개, Q81 .env의 AWS_DEFAULT_REGION을 aws 명령보다 먼저 내보냄."""
    text = SCRIPT.read_text(encoding="utf-8")
    assert 'KEEP="${BACKUP_KEEP:-14}"' in text
    lines = text.splitlines()
    export = next(
        i
        for i, line in enumerate(lines)
        if line.startswith("export AWS_DEFAULT_REGION=")
    )
    first_aws = next(
        i for i, line in enumerate(lines) if line.lstrip().startswith("aws ")
    )
    assert export < first_aws


def test_env_example_has_bucket_keys_without_secrets():
    env = (ROOT / "deploy" / "server.env.example").read_text(encoding="utf-8")
    keys = dict(
        line.split("=", 1)
        for line in env.splitlines()
        if line and not line.startswith("#")
    )
    assert keys["BUCKET"] == ""
    assert keys["AWS_DEFAULT_REGION"] == "ap-southeast-2"
    assert keys["POSTGRES_PASSWORD"] == ""
    # main의 배포·운영 키도 유지: 백업 예시로 덮어써 Grafana 설정을 잃지 않는다.
    required = {
        "SITE_ADDRESS", "POSTGRES_PASSWORD", "BUCKET", "AWS_DEFAULT_REGION",
        "IMAGE_WEB", "IMAGE_ROOM", "IMAGE_API", "IMAGE_COLLECTOR", "APP_VERSION",
        "MODEL_VERSION", "GRAFANA_ADMIN_PASSWORD", "GRAFANA_DB_PASSWORD",
        "OPS_USER", "OPS_PASSWORD_HASH", "GRAFANA_ROOT_URL",
    }
    assert required <= keys.keys()
    assignments = [line for line in env.splitlines() if line and not line.startswith("#")]
    assert len(keys) == len(assignments), "중복 설정 키 없음"
    for key in ("GRAFANA_ADMIN_PASSWORD", "GRAFANA_DB_PASSWORD", "OPS_PASSWORD_HASH"):
        assert keys[key] == ""


def test_script_deletes_old_backups_only_after_upload():
    lines = SCRIPT.read_text(encoding="utf-8").splitlines()
    first = lambda needle: next(i for i, line in enumerate(lines) if needle in line)
    restore = first("pg_restore")
    upload = first("aws s3 cp")
    delete = first("aws s3 rm")
    assert first("pg_dump") < restore < upload < delete
    assert SCRIPT.read_text(encoding="utf-8").startswith("#!/usr/bin/env bash\n")
    assert "set -euo pipefail" in lines
