"""재학습 기록과 '게이트 3일 연속 불합격' 판정 (이슈 #23 정의, AGENTS 무한 반복 방지 5).

기록: 버킷 `retrain/history.jsonl` — 실행 하나에 한 줄 JSON
  {"date": "2026-11-24", "run": "123", "mode": "retrain"|"bootstrap", "outcome": …, "gate": "passed"|"failed"|"error"|null,
   "version": …, "promote": "success"|"failure"|"skipped"}
연속 판정(정의):
  - 정기·수동 **retrain** 실행만 센다(bootstrap은 세지 않음).
  - 날짜(UTC)별로 하루를 하나로 본다: 그날 게이트 합격(gate=passed)이 한 번이라도 있으면 '합격한 날',
    아니고 게이트 불합격(gate=failed)이 있으면 '막힌 날'. 그 밖(새 표본 부족 no_new_samples, 게이트 자체 오류, 실행 누락)은
    **세지 않는 날** — 연속을 늘리지도 끊지도 않는다.
  - 연속 = 가장 최근부터 거꾸로 센 '막힌 날'의 수(합격한 날을 만나면 멈춤). 3 이상이면 이슈를 연다.
표준 라이브러리만 쓴다(서버 python3에서 그대로 돈다).

사용:
  python3 -m training.history add <history.jsonl> <result.json> --date 2026-11-24 --run 123 --mode retrain --promote skipped
  python3 -m training.history streak <history.jsonl>      → 숫자 하나 출력
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

ALERT_DAYS = 3


def entry(result: dict, date: str, run: str, mode: str, promote: str) -> dict:
    gate = result.get("gate") or {}
    return {"date": date, "run": str(run), "mode": mode, "outcome": result.get("outcome"),
            "gate": gate.get("status"), "version": result.get("version"), "promote": promote}


def read_lines(text: str) -> list[dict]:
    """깨진 줄은 건너뛴다(기록 하나가 망가져도 판정 전체를 멈추지 않음)."""
    out = []
    for ln in text.splitlines():
        try:
            d = json.loads(ln)
        except ValueError:
            continue
        if isinstance(d, dict):
            out.append(d)
    return out


def day_results(history: list[dict]) -> dict[str, str]:
    """날짜 → 'pass' | 'fail' (세지 않는 날은 빠짐). retrain 실행만."""
    days: dict[str, str] = {}
    for h in history:
        if h.get("mode") != "retrain" or not isinstance(h.get("date"), str):
            continue
        if h.get("gate") == "passed":
            days[h["date"]] = "pass"
        elif h.get("gate") == "failed" and days.get(h["date"]) != "pass":
            days[h["date"]] = "fail"
    return days


def gate_fail_streak(history: list[dict]) -> int:
    n = 0
    for _, r in sorted(day_results(history).items(), reverse=True):
        if r != "fail":
            break
        n += 1
    return n


def main(argv: list[str] | None = None) -> int:
    a = argparse.ArgumentParser()
    sub = a.add_subparsers(dest="cmd", required=True)
    add = sub.add_parser("add")
    add.add_argument("history", type=Path)
    add.add_argument("result", type=Path)
    add.add_argument("--date", required=True)
    add.add_argument("--run", required=True)
    add.add_argument("--mode", required=True, choices=["retrain", "bootstrap"])
    add.add_argument("--promote", required=True, choices=["success", "failure", "skipped"])
    st = sub.add_parser("streak")
    st.add_argument("history", type=Path)
    args = a.parse_args(argv)
    if args.cmd == "add":
        line = entry(json.loads(args.result.read_text(encoding="utf-8")), args.date, args.run, args.mode, args.promote)
        with args.history.open("a", encoding="utf-8") as f:
            f.write(json.dumps(line, ensure_ascii=False) + "\n")
        print(json.dumps(line, ensure_ascii=False))
    else:
        text = args.history.read_text(encoding="utf-8") if args.history.exists() else ""
        print(gate_fail_streak(read_lines(text)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
