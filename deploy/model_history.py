"""관측소 기록 한 행을 SQL로 만든다 (이슈 #85, contracts-1A 15절, Q115 "가"). 서버 python3(3.9)·표준 라이브러리만.

서버 스크립트가 표준 출력의 SQL을 `docker compose exec -T postgres psql`로 넣는다(lib.sh db_record). api는 읽기만 한다.
  python3 deploy/model_history.py run <result.json> --mode retrain --run-id 123        → model_runs 한 행
  python3 deploy/model_history.py event --kind promote --from v1 --to v2 --ok yes --reason "…"  → model_events 한 행
  python3 deploy/model_history.py import <history.jsonl> --results <폴더>             → 예전 버킷 기록을 한 번 옮김
run_url은 Actions 환경 변수(GITHUB_SERVER_URL·GITHUB_REPOSITORY·GITHUB_RUN_ID)로 만든다(https만, 없으면 NULL).
옮기기의 Actions 토큰은 표준 입력으로만 받는다(--token-stdin, AGENTS 보안).

result.json(training/retrain.py) → model_runs:
  - outcome: retrain.py의 no_new_samples·gate_failed·parity_failed·promotable, train job 예외는 error.
    게이트 자체 오류(gate.status = error, 조건별 결과 없음)는 15절의 no_gate — 게이트 판정이 없었다는 뜻.
  - gate: 게이트를 돌린 결과(gate_failed·parity_failed·promotable)만 #17 출력 그대로 {pass, checks}, 나머지는 NULL.
    pass가 모든 checks[].pass와 다르거나, 불합격인데 checks가 비었거나, outcome과 pass가 어긋나면 no_gate로 본다(틀린 행을 쓰지 않음).
  - candidate_version: 학습한 실행만(no_new_samples·error는 NULL). new_blocks: 0 이상 정수만.
"""
from __future__ import annotations

import argparse
import datetime
import json
import os
import sys
import urllib.request
from pathlib import Path
from typing import Optional

GATED = ("gate_failed", "parity_failed", "promotable")
OUTCOMES = ("no_new_samples", "no_gate", "gate_failed", "parity_failed", "promotable", "error")
KINDS = ("promote", "rollback", "reconcile", "auto_revert")  # auto_revert: 배포 자동 복귀(Q118)
TS = "%Y-%m-%dT%H:%M:%S.%fZ"  # db/dialect.py TS_FORMAT과 같게(SQLite 시험도 같은 SQL을 읽음)


def now_text() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime(TS)


def run_url(run_id: Optional[str] = None) -> Optional[str]:
    server = os.environ.get("GITHUB_SERVER_URL", "")
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    rid = run_id if run_id is not None else os.environ.get("GITHUB_RUN_ID", "")
    if not (server.startswith("https://") and repo and str(rid).isdigit()):
        return None
    return f"{server}/{repo}/actions/runs/{rid}"


def gate_object(gate: object) -> Optional[dict]:
    """result.json의 gate(run_gate 출력) → {pass, checks}. 판정이 없거나 규칙과 어긋나면 None"""
    if not isinstance(gate, dict) or gate.get("status") not in ("passed", "failed"):
        return None
    d = gate.get("detail")
    if not isinstance(d, dict) or not isinstance(d.get("pass"), bool) or not isinstance(d.get("checks"), list):
        return None
    checks = []
    for c in d["checks"]:
        if not (isinstance(c, dict) and isinstance(c.get("id"), str) and isinstance(c.get("pass"), bool)
                and isinstance(c.get("reason"), str)):
            return None
        checks.append({"id": c["id"], "pass": c["pass"], "reason": c["reason"]})
    passed = d["pass"]
    if passed != all(c["pass"] for c in checks) or (not passed and not checks):
        return None
    if passed != (gate["status"] == "passed"):
        return None
    return {"pass": passed, "checks": checks}


def run_row(result: dict, *, run_id: str, mode: str, at: str, url: Optional[str]) -> dict:
    outcome = result.get("outcome")
    if outcome not in OUTCOMES:
        outcome = "error"
    gate = None
    if outcome in GATED:
        gate = gate_object(result.get("gate"))
        # 게이트 판정이 없거나(게이트 자체 오류) 결과와 어긋나면 no_gate: gate_failed는 불합격, 나머지 둘은 합격이어야 함
        if gate is None or gate["pass"] != (outcome != "gate_failed"):
            outcome, gate = "no_gate", None
    trained = outcome not in ("no_new_samples", "error")
    nb = result.get("new_blocks")
    return {
        "run_id": str(run_id),
        "at": at,
        "mode": mode if mode in ("retrain", "bootstrap") else "retrain",
        "outcome": outcome,
        "candidate_version": result.get("version") if trained and isinstance(result.get("version"), str) else None,
        "new_blocks": nb if isinstance(nb, int) and not isinstance(nb, bool) and nb >= 0 else None,
        "gate": None if gate is None else json.dumps(gate, ensure_ascii=False),
        "run_url": url,
    }


def event_row(*, kind: str, frm: str, to: str, ok: bool, reason: str, at: str, url: Optional[str]) -> dict:
    if kind not in KINDS:
        raise SystemExit(f"kind는 {KINDS} 중 하나: {kind!r}")
    reason = " ".join(str(reason).split())[:200] or ("성공" if ok else "실패")  # 짧은 한 줄
    return {"at": at, "kind": kind, "from_version": frm or "none", "to_version": to or "none", "ok": ok,
            "reason": reason, "run_url": url}


def literal(v: object) -> str:
    """SQL 값. 글자는 작은따옴표를 두 번 써서 감싼다(PostgreSQL standard_conforming_strings·SQLite 같은 규칙)"""
    if v is None:
        return "NULL"
    if isinstance(v, bool):
        return "TRUE" if v else "FALSE"
    if isinstance(v, int):
        return str(v)
    return "'" + str(v).replace("\x00", "").replace("'", "''") + "'"


def insert(table: str, row: dict, conflict: Optional[str] = None) -> str:
    cols = ", ".join(row)
    vals = ", ".join(literal(v) for v in row.values())
    tail = f" ON CONFLICT ({conflict}) DO NOTHING" if conflict else ""
    return f"INSERT INTO {table} ({cols}) VALUES ({vals}){tail};"


def run_sql(row: dict) -> str:
    return insert("model_runs", row, conflict="run_id")  # 같은 실행을 다시 넣어도 한 행


def event_sql(row: dict) -> str:
    return insert("model_events", row)


def github_run_time(run_id: str, token: str = "") -> Optional[str]:
    """예전 기록 옮기기: 실행이 끝난 시각(Actions API updated_at). 토큰(stdin으로 받음)·네트워크가 없으면 None"""
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    api = os.environ.get("GITHUB_API_URL", "https://api.github.com")
    if not (token and repo and str(run_id).isdigit()):
        return None
    req = urllib.request.Request(f"{api}/repos/{repo}/actions/runs/{run_id}",
                                 headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json"})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            t = json.loads(r.read().decode("utf-8")).get("updated_at")
        return datetime.datetime.strptime(t, "%Y-%m-%dT%H:%M:%SZ").strftime(TS)
    except Exception:  # noqa: BLE001 — 시각을 못 구하면 날짜 0시로(아래)
        return None


def import_sql(history_text: str, results: Path, run_time=github_run_time) -> list[str]:
    """버킷 retrain/history.jsonl(한 줄 = 실행 하나) → model_runs. 같은 실행의 result.json(datasets/<버전>/)이
    있으면 그것으로(게이트 조건별 결과까지), 없으면 줄에 있는 outcome만으로. 시각은 Actions 실행 시각, 못 구하면 그 날짜 0시(UTC)"""
    out = []
    for ln in history_text.splitlines():
        try:
            h = json.loads(ln)
        except ValueError:
            continue
        if not isinstance(h, dict) or not h.get("run") or not isinstance(h.get("date"), str):
            continue
        version = h.get("version")
        rpath = results / str(version) / "result.json"
        result = None
        if isinstance(version, str) and rpath.is_file():
            try:
                result = json.loads(rpath.read_text(encoding="utf-8"))
            except ValueError:
                result = None
        if not isinstance(result, dict):
            result = {"outcome": h.get("outcome"), "version": version}
        at = run_time(str(h["run"])) or f"{h['date']}T00:00:00.000000Z"
        row = run_row(result, run_id=str(h["run"]), mode=str(h.get("mode")), at=at, url=run_url(str(h["run"])))
        out.append(run_sql(row))
    return out


def main(argv: Optional[list] = None) -> int:
    a = argparse.ArgumentParser()
    sub = a.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run")
    r.add_argument("result", type=Path)
    r.add_argument("--mode", required=True)
    r.add_argument("--run-id", default=os.environ.get("GITHUB_RUN_ID", "local"))
    r.add_argument("--at")
    e = sub.add_parser("event")
    e.add_argument("--kind", required=True)
    e.add_argument("--from", dest="frm", default="none")
    e.add_argument("--to", required=True)
    e.add_argument("--ok", required=True, choices=["yes", "no"])
    e.add_argument("--reason", required=True)
    e.add_argument("--at")
    i = sub.add_parser("import")
    i.add_argument("history", type=Path)
    i.add_argument("--results", required=True, type=Path)
    i.add_argument("--token-stdin", action="store_true", help="표준 입력 첫 줄 = Actions 토큰(실행 시각 읽기)")
    args = a.parse_args(argv)
    if args.cmd == "run":
        try:
            result = json.loads(args.result.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            result = {"outcome": "error"}
        row = run_row(result if isinstance(result, dict) else {"outcome": "error"}, run_id=args.run_id,
                      mode=args.mode, at=args.at or now_text(), url=run_url(args.run_id))
        print(run_sql(row))
    elif args.cmd == "event":
        print(event_sql(event_row(kind=args.kind, frm=args.frm, to=args.to, ok=args.ok == "yes", reason=args.reason,
                                  at=args.at or now_text(), url=run_url())))
    else:
        text = args.history.read_text(encoding="utf-8") if args.history.exists() else ""
        token = sys.stdin.readline().strip() if args.token_stdin else ""
        for s in import_sql(text, args.results, run_time=lambda rid: github_run_time(rid, token)):
            print(s)
    return 0


if __name__ == "__main__":
    sys.exit(main())
