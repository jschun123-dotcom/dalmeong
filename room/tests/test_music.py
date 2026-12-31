"""공용 음악 채널 계약(docs/contracts-1A.md 12절): 곡 이어 고르기·3초 쉼·최근 2곡 회피·예보 단계.

시각(ms)과 무작위(random.Random)를 주입해 경계를 정확히 맞춘다. 기대값은 12절 표에서 계산한다.
"""
import json
import random
from pathlib import Path

import pytest

from room import music as m

A, B, C, D = (m.Track(t, 100_000, m.CALM) for t in "ABCD")


def _pl(catalog, now=0, seed=1, stage=m.CALM):
    return m.Playlist(catalog, now, stage, random.Random(seed))


# --- 곡 끝·3초 쉼 -------------------------------------------------------------

def test_before_end_keeps_track_at_end_picks_next_after_3s_gap():
    pl = _pl([A, B], now=1_000)
    first = pl.music()
    end = first["started_at_ms"] + first["duration_ms"]
    assert pl.advance(end - 1, m.CALM) is None  # E − 1 ms: 그대로
    assert pl.music() == first
    nxt = pl.advance(end, m.CALM)  # E: 다음 곡
    assert nxt is not None and nxt == pl.music()
    assert nxt["started_at_ms"] == end + 3000


def test_late_pick_starts_at_pick_time():
    pl = _pl([A, B], now=0)
    late = pl.end_ms + 10_000  # 끝 + 10초에 처음 확인(쉼 3초보다 늦음)
    assert pl.advance(late, m.CALM)["started_at_ms"] == late


def test_music_shape():
    mu = _pl([A]).music()
    assert set(mu) == {"track_id", "started_at_ms", "duration_ms"}
    assert mu == {"track_id": "A", "started_at_ms": 0, "duration_ms": 100_000}


# --- 최근 2곡 회피 ------------------------------------------------------------

@pytest.mark.parametrize("seed", range(30))
def test_four_tracks_never_repeat_last_two(seed):
    pl = _pl([A, B, C, D], seed=seed)
    played = [pl.music()["track_id"]]
    for _ in range(40):
        played.append(pl.advance(pl.end_ms, m.CALM)["track_id"])
    for i in range(2, len(played)):
        assert played[i] not in (played[i - 1], played[i - 2])


def test_choose_avoids_recent_two():
    rng = random.Random(0)
    got = {m.choose([A, B, C, D], ["A", "B"], rng).track_id for _ in range(200)}
    assert got == {"C", "D"}


def test_two_tracks_falls_back_to_avoid_last_one():
    # 묶음 2곡, 최근 A·B(마지막 B) → A
    assert all(m.choose([A, B], ["A", "B"], random.Random(s)).track_id == "A" for s in range(20))


def test_two_tracks_alternate():
    pl = _pl([A, B], seed=3)
    played = [pl.music()["track_id"]] + [pl.advance(pl.end_ms, m.CALM)["track_id"] for _ in range(6)]
    assert all(x != y for x, y in zip(played, played[1:]))


def test_single_track_repeats():
    pl = _pl([A])
    assert pl.advance(pl.end_ms, m.CALM)["track_id"] == "A"


# --- 단계 묶음 ---------------------------------------------------------------

def test_stage_pool_and_empty_stage_falls_back_to_calm():
    s1, s2 = m.Track("S1", 1, m.STORM), m.Track("S2", 1, m.STORM)
    cat = [A, B, s1, s2]
    assert {t.track_id for t in m.pool_for(cat, m.STORM)} == {"S1", "S2"}
    assert {t.track_id for t in m.pool_for(cat, m.ACTIVE)} == {"A", "B"}  # 활동 비었음 → 잔잔
    pl = _pl(cat, stage=m.STORM)
    assert pl.music()["track_id"] in {"S1", "S2"}
    assert pl.advance(pl.end_ms, m.CALM)["track_id"] in {"A", "B"}  # 곡 끝에 바뀐 단계로 고름


@pytest.mark.parametrize(
    ("kp", "stage"),
    [(0.0, m.CALM), (3.99, m.CALM), (4.0, m.ACTIVE), (4.99, m.ACTIVE), (5.0, m.STORM), (9.0, m.STORM)],
)
def test_stage_from_kp_boundaries(kp, stage):
    assert m.stage_from_forecast({"status": "ok", "forecast": {"kp": kp}}) == stage


@pytest.mark.parametrize(
    "body",
    [
        None,
        "x",
        {"status": "no_model", "model_version": "none", "forecast": None},
        {"status": "no_model", "forecast": {"kp": 6.0}},  # no_model이 먼저
        {"status": "issuing", "forecast": None},
        {"status": "ok", "forecast": {"kp": None}},
        {"status": "ok", "forecast": {"kp": "6"}},
        {"status": "ok", "forecast": {"kp": True}},
        {"status": "ok", "forecast": {"kp": float("nan")}},
        {"status": "ok", "forecast": {}},
    ],
)
def test_no_forecast_or_bad_shape_is_calm(body):
    assert m.stage_from_forecast(body) == m.CALM


def test_expired_with_previous_forecast_uses_its_kp():
    assert m.stage_from_forecast({"status": "expired", "forecast": {"kp": 5.33}}) == m.STORM


# --- 곡 묶음 파일 -------------------------------------------------------------

def test_default_catalog_two_calm_tracks():
    cat = m.load_catalog()
    assert [t.track_id for t in cat] == ["clair-de-lune-goedhart-2011", "borodin-notturno-musopen-2012"]
    assert all(t.stage == m.CALM and t.duration_ms > 0 for t in cat)


def test_default_catalog_tracks_are_all_in_web_tracks_json():
    """12절: room이 고르는 곡은 화면 tracks.json에 있어야 한다 — 없으면 그 곡 동안 공용 음악이 조용함(#202 Q111 버그)."""
    web = Path(__file__).resolve().parents[2] / "web" / "music" / "catalog.json"
    web_tracks = {t["track_id"]: t for t in json.loads(web.read_text(encoding="utf-8"))["tracks"]}
    for t in m.load_catalog():
        assert t.track_id in web_tracks, t.track_id
        assert t.duration_ms == web_tracks[t.track_id]["duration_ms"], t.track_id


@pytest.mark.parametrize(
    "items",
    [
        [],
        [{"track_id": "a", "duration_ms": 0, "stage": "calm"}],
        [{"track_id": "a", "duration_ms": True, "stage": "calm"}],
        [{"track_id": "a", "duration_ms": 1, "stage": "loud"}],
        [{"track_id": "", "duration_ms": 1, "stage": "calm"}],
        [{"track_id": "a", "duration_ms": 1, "stage": "calm"}] * 2,
    ],
)
def test_bad_catalog_fails_at_start(tmp_path, items):
    p = tmp_path / "c.json"
    p.write_text(json.dumps(items), encoding="utf-8")
    with pytest.raises(ValueError):
        m.load_catalog(p)
