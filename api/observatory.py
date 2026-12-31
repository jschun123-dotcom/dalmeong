"""관측소 `GET /observatory` 응답 만들기 (contracts-1A 15절, #85). DB를 모르는 순수 계산 — 계약 테스트 대상.

- series: 지금 블록 바로 앞까지 7일 = 3시간 블록 정확히 56개, 오래된 것부터, 빠진 블록 없음(값이 없으면 null).
  forecast_kp = 그 블록의 발행 예보 중 issued_at 큰 것 → id 큰 것(3절 선택 규칙), 3절 표시 규칙(0~9 자르기 → 소수 2자리 ROUND_HALF_UP).
  actual_kp·actual_status = best_labels의 Kp(같은 표시 규칙)와 상태, 없으면 둘 다 null.
- retrains·events: DB model_runs·model_events(0003, Q115 — 서버 스크립트가 쓰고 api는 읽기만). 최근 것부터 14개·20개.
  model.since = 지금 버전이 된 기록(ok)의 at, 모르거나 none이면 null.
"""

from __future__ import annotations

import json
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import datetime, timedelta

from api.forecast import BLOCK, block_start, display_kp, iso

DAYS = 7
N_BLOCKS = DAYS * 24 // 3  # 56
MAX_RETRAINS = 14
MAX_EVENTS = 20
GATED = ("gate_failed", "parity_failed", "promotable")


@dataclass(frozen=True)
class Issued:
    """발행 예보 한 행(predictions, status='issued')."""
    id: int
    target_start: datetime
    issued_at: datetime
    kp: float  # 모델 원래 출력(자르지 않음)


@dataclass(frozen=True)
class Label:
    """best_labels 한 행(블록마다 가장 좋은 정답)."""
    block_start: datetime
    kp: float
    status: str


@dataclass(frozen=True)
class Run:
    """model_runs 한 행(재학습 실행 하나)."""
    at: datetime
    outcome: str
    candidate_version: str | None
    new_blocks: int | None
    gate: str | None  # JSON {pass, checks}
    run_url: str | None


@dataclass(frozen=True)
class Event:
    """model_events 한 행(승격·되돌리기·reconcile 시도 하나)."""
    at: datetime
    kind: str
    from_version: str
    to_version: str
    ok: bool
    reason: str
    run_url: str | None


def _url(u: str | None) -> str | None:
    return u if isinstance(u, str) and u.startswith("https://") else None


def retrain_item(r: Run) -> dict:
    """15절 retrains[] 한 칸. gate는 게이트를 돌린 결과(gate_failed·parity_failed·promotable)만 객체 — 쓰는 쪽
    (deploy/model_history.py)이 규칙을 지켜 넣지만, JSON이 깨졌으면 게이트 판정이 없던 것(no_gate)으로 보인다"""
    gate = None
    if r.outcome in GATED and r.gate:
        try:
            gate = json.loads(r.gate)
        except ValueError:
            gate = None
    outcome = r.outcome if gate is not None or r.outcome not in GATED else "no_gate"
    return {"at": iso(r.at), "outcome": outcome, "candidate_version": r.candidate_version,
            "new_blocks": r.new_blocks, "gate": gate if outcome in GATED else None, "run_url": _url(r.run_url)}


def event_item(e: Event) -> dict:
    return {"at": iso(e.at), "kind": e.kind, "from_version": e.from_version, "to_version": e.to_version,
            "ok": e.ok, "reason": e.reason, "run_url": _url(e.run_url)}


def series_range(now: datetime) -> tuple[datetime, datetime]:
    """(from, to): to = now가 속한 블록의 시작(그 블록은 넣지 않음), from = to − 7일."""
    to = block_start(now)
    return to - timedelta(days=DAYS), to


def series(now: datetime, issued: Iterable[Issued], labels: Iterable[Label]) -> dict:
    frm, to = series_range(now)
    best: dict[datetime, Issued] = {}
    for p in issued:
        cur = best.get(p.target_start)
        if cur is None or (p.issued_at, p.id) > (cur.issued_at, cur.id):
            best[p.target_start] = p
    actual = {lb.block_start: lb for lb in labels}
    blocks = []
    for i in range(N_BLOCKS):
        t = frm + i * BLOCK
        p = best.get(t)
        lb = actual.get(t)
        blocks.append({
            "target_start": iso(t),
            "forecast_kp": float(display_kp(p.kp)) if p is not None else None,
            "actual_kp": float(display_kp(lb.kp)) if lb is not None else None,
            "actual_status": lb.status if lb is not None else None,
        })
    return {"from": iso(frm), "to": iso(to), "blocks": blocks}


def body(now: datetime, model_version: str, issued: Iterable[Issued], labels: Iterable[Label],
         runs: Iterable[Run] = (), events: Iterable[Event] = (), since: datetime | None = None) -> dict:
    """runs·events는 최근 것부터(store가 at·id 내림차순으로 읽음), 상한까지만"""
    return {
        "now": iso(now),
        "model": {"version": model_version, "since": iso(since) if since and model_version != "none" else None},
        "series": series(now, issued, labels),
        "retrains": [retrain_item(r) for r in list(runs)[:MAX_RETRAINS]],
        "events": [event_item(e) for e in list(events)[:MAX_EVENTS]],
    }
