"""달 라디오 공용 채널(계약 12절): 지금 곡을 들고 있다가, 곡이 끝나면 예보 단계 묶음에서 다음 곡을 고른다.

- 곡 위치 = 서버 시각 − started_at_ms (화면이 계산). room은 {track_id, started_at_ms, duration_ms}만 알린다.
- 다음 곡 started_at_ms = max(앞 곡 끝 + 3초, 고른 시각) — 곡 사이 3초 쉼.
- 최근 2곡은 피한다(남는 곡이 없으면 최근 1곡만, 그래도 없으면 아무 곡).
- 예보 단계: /forecast의 kp로 잔잔(< 4.00)·활동(< 5.00)·폭풍(≥ 5.00). 예보가 없으면 잔잔.
socket.io·HTTP·시계와는 떨어진 순수 계산이라 시각과 무작위를 주입해 시험한다(test_music.py).
"""
from __future__ import annotations

import json
import math
import random
from dataclasses import dataclass
from pathlib import Path

GAP_MS = 3000  # 곡 사이 쉼
RECENT_AVOID = 2  # 최근 몇 곡을 피하나
CALM, ACTIVE, STORM = "calm", "active", "storm"  # 잔잔·활동·폭풍
STAGES = (CALM, ACTIVE, STORM)
ACTIVE_KP = 4.0  # 오로라 단계 2의 시작(계약 5절)
STORM_KP = 5.0  # storm·G1과 같은 경계(계약 3·5절)

DEFAULT_CATALOG = Path(__file__).resolve().parents[1] / "web/music/catalog.json"


@dataclass(frozen=True)
class Track:
    track_id: str
    duration_ms: int
    stage: str


def stage_from_kp(kp: float) -> str:
    if kp >= STORM_KP:
        return STORM
    if kp >= ACTIVE_KP:
        return ACTIVE
    return CALM


def stage_from_forecast(body: object) -> str:
    """/forecast 응답(계약 3절) → 단계. 이전 예보(P)가 있으면 status가 ok가 아니어도 그 kp(5절과 같음).

    no_model·forecast 없음·형식 오류·kp가 숫자 아님(bool 포함)·NaN이면 잔잔.
    """
    if not isinstance(body, dict) or body.get("status") == "no_model":
        return CALM
    fc = body.get("forecast")
    if not isinstance(fc, dict):
        return CALM
    kp = fc.get("kp")
    if isinstance(kp, bool) or not isinstance(kp, (int, float)) or not math.isfinite(kp):
        return CALM
    return stage_from_kp(float(kp))


def load_catalog(path: Path = DEFAULT_CATALOG) -> list[Track]:
    """곡 묶음 설정 파일. 형식이 틀리면 시작할 때 바로 실패한다(조용히 빈 목록으로 돌지 않게)."""
    raw = json.loads(Path(path).read_text(encoding="utf-8"))
    if isinstance(raw, dict):
        # 구버전 화면용 12절 송출도 같은 데이터에서 가져온다(새 화면은 21절 채널 일정 사용).
        tracks = {t["track_id"]: t for t in raw["tracks"]}
        raw = [{"track_id": key, "duration_ms": tracks[key]["duration_ms"], "stage": CALM} for key in raw["legacy"]]

    tracks = []
    for item in raw:
        tid, dur, stage = item["track_id"], item["duration_ms"], item["stage"]
        if not isinstance(tid, str) or not tid:
            raise ValueError(f"track_id: {tid!r}")
        if isinstance(dur, bool) or not isinstance(dur, int) or dur <= 0:
            raise ValueError(f"duration_ms: {dur!r}")
        if stage not in STAGES:
            raise ValueError(f"stage: {stage!r}")
        tracks.append(Track(tid, dur, stage))
    if not tracks:
        raise ValueError("빈 곡 묶음")
    if len({t.track_id for t in tracks}) != len(tracks):
        raise ValueError("track_id 중복")
    return tracks


def pool_for(catalog: list[Track], stage: str) -> list[Track]:
    """그 단계의 곡. 비어 있으면 잔잔 묶음으로 대신(잔잔도 비면 전체)."""
    return [t for t in catalog if t.stage == stage] or [t for t in catalog if t.stage == CALM] or list(catalog)


def choose(pool: list[Track], recent: list[str], rng: random.Random) -> Track:
    """최근 RECENT_AVOID곡을 피해 무작위. 남는 곡이 없으면 피하는 수를 하나씩 줄인다."""
    for k in range(RECENT_AVOID, -1, -1):
        avoid = set(recent[-k:]) if k else set()
        cand = [t for t in pool if t.track_id not in avoid]
        if cand:
            return rng.choice(cand)
    raise ValueError("빈 곡 묶음")  # pool이 비지 않으면 닿지 않음


class Playlist:
    """공용 채널의 지금 곡. 시작할 때 한 곡을 고르고, advance()가 곡 끝을 넘으면 다음 곡을 고른다."""

    def __init__(self, catalog: list[Track], now_ms: int, stage: str = CALM, rng: random.Random | None = None):
        self.catalog = list(catalog)
        self.rng = rng or random.Random()
        self.recent: list[str] = []
        self._start(choose(pool_for(self.catalog, stage), self.recent, self.rng), now_ms)

    def _start(self, track: Track, started_at_ms: int) -> None:
        self.track = track
        self.started_at_ms = started_at_ms
        self.recent = (self.recent + [track.track_id])[-RECENT_AVOID:]

    @property
    def end_ms(self) -> int:
        return self.started_at_ms + self.track.duration_ms

    def music(self) -> dict:
        """welcome·music 이벤트에 넣는 모양(계약 12절)"""
        return {"track_id": self.track.track_id, "started_at_ms": self.started_at_ms, "duration_ms": self.track.duration_ms}

    def advance(self, now_ms: int, stage: str) -> dict | None:
        """곡이 끝났으면(now ≥ 끝) 다음 곡을 고르고 그 music을 돌려준다. 아니면 None."""
        if now_ms < self.end_ms:
            return None
        nxt = choose(pool_for(self.catalog, stage), self.recent, self.rng)
        self._start(nxt, max(self.end_ms + GAP_MS, now_ms))
        return self.music()
