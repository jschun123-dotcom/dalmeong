"""파싱 계약 (이슈 #19): 저장해 둔 실제 응답으로, 네트워크·DB 없이.

기대값은 구현이 아니라 규칙에서 계산한다.
- 태양풍: `active`가 true인 행만, 값은 원본 그대로(없으면 None).
- 정답 Kp: 끝난 블록(시작 + 3시간 <= 지금)만. GFZ는 D=1 → definitive, D=0 → provisional_gfz, -1은 결측.
- 파일 모양이 다르면 그 파일 전체가 ParseError.
샘플은 2026-11-19 08:28 UTC에 받았다(samples/).
"""

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

from collector.obs.sources import ParseError, parse_kp_gfz, parse_kp_swpc, parse_solar_wind, parse_time

SAMPLES = Path(__file__).parent / "samples"
RECEIVED = datetime(2026, 11, 19, 8, 28, tzinfo=UTC)


def sample(name: str) -> bytes:
    return (SAMPLES / name).read_bytes()


def utc(*a) -> datetime:
    return datetime(*a, tzinfo=UTC)


# --- 태양풍 ---------------------------------------------------------------

@pytest.mark.parametrize("kind, file, fields", [
    ("plasma", "rtsw_wind_1m.json", ("proton_speed", "proton_density")),
    ("mag", "rtsw_mag_1m.json", ("bz_gsm", "bt")),
])
def test_solar_wind_keeps_only_active_rows_with_original_values(kind, file, fields):
    raw = json.loads(sample(file))
    expected = [(r["source"], parse_time(r["time_tag"]), r[fields[0]], r[fields[1]])
                for r in raw if r["active"] is True]
    assert expected and len(expected) < len(raw)  # 샘플에 비활성 위성이 섞여 있어야 의미 있는 시험

    rows = parse_solar_wind(kind, sample(file))

    if kind == "plasma":
        got = [(o.satellite, o.observed_at, o.speed_kms, o.density_cc) for o in rows]
        assert all(o.bz_gsm_nt is None and o.bt_nt is None for o in rows)
    else:
        got = [(o.satellite, o.observed_at, o.bz_gsm_nt, o.bt_nt) for o in rows]
        assert all(o.speed_kms is None and o.density_cc is None for o in rows)
    assert got == expected
    assert {o.kind for o in rows} == {kind}


def test_active_row_with_missing_values_is_kept_as_none():
    """active 위성이 그 분에 값을 못 냈으면(null) 행은 남기고 값만 None(결측도 기록)."""
    rows = parse_solar_wind("plasma", sample("rtsw_wind_1m.json"))
    gap = [o for o in rows if o.observed_at == utc(2026, 11, 19, 2, 41)]
    assert len(gap) == 1 and gap[0].speed_kms is None and gap[0].density_cc is None


@pytest.mark.parametrize("active", [False, None, "true", 1])
def test_only_literal_true_counts_as_active(active):
    body = json.dumps([{"time_tag": "2026-11-19T06:00:00", "active": active, "source": "ACE",
                        "proton_speed": 400.0, "proton_density": 3.0}]).encode()
    assert parse_solar_wind("plasma", body) == []


@pytest.mark.parametrize("body", [
    b"not json",
    b'{"time_tag": "2026-11-19T06:00:00"}',                                   # 목록이 아님
    b'[["time_tag", "active"]]',                                              # 객체가 아님
    b'[{"time_tag": "2026-11-19T06:00:00", "active": true, "source": "SOLAR1", "proton_speed": 400}]',  # 필드 없음
    b'[{"time_tag": "2026-11-19T06:00:00", "active": true, "source": "SOLAR1",'
    b' "proton_speed": "fast", "proton_density": 3}]',                        # 숫자가 아님
    b'[{"time_tag": "yesterday", "active": true, "source": "SOLAR1", "proton_speed": 1, "proton_density": 3}]',
    b'[{"time_tag": "2026-11-19T06:00:00", "active": true, "source": "", "proton_speed": 1, "proton_density": 3}]',
])
def test_malformed_solar_wind_file_fails_as_a_whole(body):
    with pytest.raises(ParseError):
        parse_solar_wind("plasma", body)


@pytest.mark.parametrize("text", ["2026-11-19T06:36:00", "2026-11-19 06:36:00", "2026-11-19T06:36:00Z",
                                  "2026-11-19T15:36:00+09:00"])
def test_time_tags_are_utc(text):
    assert parse_time(text) == utc(2026, 11, 19, 6, 36)


# --- SWPC 관측 Kp ---------------------------------------------------------

def test_swpc_kp_all_ended_blocks_as_provisional_swpc():
    raw = json.loads(sample("noaa-planetary-k-index.json"))
    expected = [(parse_time(r["time_tag"]), float(r["Kp"])) for r in raw]

    got = parse_kp_swpc(sample("noaa-planetary-k-index.json"), RECEIVED)

    assert [(v.block_start, v.kp) for v in got] == expected
    assert {(v.status, v.source) for v in got} == {("provisional_swpc", "noaa_swpc")}


def test_swpc_kp_block_still_running_is_skipped():
    """03:00 블록은 06:00에 끝난다: 05:59에는 빼고, 06:00 정각부터 넣는다(경계)."""
    body = sample("noaa-planetary-k-index.json")
    last = utc(2026, 11, 19, 3)
    assert last not in {v.block_start for v in parse_kp_swpc(body, utc(2026, 11, 19, 5, 59))}
    assert last in {v.block_start for v in parse_kp_swpc(body, utc(2026, 11, 19, 6))}


@pytest.mark.parametrize("row", [
    {"time_tag": "2026-11-19T00:00:00", "Kp": 9.5},     # 범위 밖
    {"time_tag": "2026-11-19T00:00:00", "Kp": -0.1},
    {"time_tag": "2026-11-19T01:00:00", "Kp": 2.0},     # 블록 시작이 아님
    {"time_tag": "2026-11-19T00:00:00"},                # Kp 없음
])
def test_malformed_swpc_kp_fails_as_a_whole(row):
    body = json.dumps([{"time_tag": "2026-11-18T21:00:00", "Kp": 1.0}, row]).encode()
    with pytest.raises(ParseError):
        parse_kp_swpc(body, RECEIVED)


# --- GFZ nowcast ----------------------------------------------------------

def _gfz_rows(text: str):
    """샘플 파일을 규칙대로 직접 읽는다(시험의 기대값): 머리말 제외, (시각, Kp, D)."""
    for line in text.splitlines():
        if line.strip() and not line.startswith("#"):
            p = line.split()
            yield utc(int(p[0]), int(p[1]), int(p[2]), int(float(p[3]))), float(p[7]), int(p[9])


def test_gfz_definitive_and_nowcast_ended_blocks_without_missing():
    text = sample("Kp_ap_nowcast.txt").decode()
    status = {1: ("definitive", "gfz_definitive"), 0: ("provisional_gfz", "gfz_nowcast")}
    expected = [(t, *status[d], kp) for t, kp, d in _gfz_rows(text)
                if kp != -1 and t.timestamp() + 3 * 3600 <= RECEIVED.timestamp()]

    got = parse_kp_gfz(sample("Kp_ap_nowcast.txt"), RECEIVED)

    assert [(v.block_start, v.status, v.source, v.kp) for v in got] == expected
    assert {v.status for v in got} == {"definitive", "provisional_gfz"}  # 샘플에 경계가 있음
    assert all(v.kp != -1 for v in got)


def test_gfz_running_block_is_skipped_until_it_ends():
    """06:00 블록(값 1.000)은 08:28에는 진행 중 → 빼고, 09:00에는 넣는다."""
    body = sample("Kp_ap_nowcast.txt")
    six = utc(2026, 11, 19, 6)
    assert six not in {v.block_start for v in parse_kp_gfz(body, RECEIVED)}
    assert [v.kp for v in parse_kp_gfz(body, utc(2026, 11, 19, 9)) if v.block_start == six] == [1.0]


@pytest.mark.parametrize("line", [
    "2026 11 19 00.0 01.50 34656.00000 34656.06250  5.000   48",            # 열 부족
    "2026 11 19 00.0 01.50 34656.00000 34656.06250  5.000   48 2",          # 모르는 D
    "2026 11 19 01.0 02.50 34656.04167 34656.10417  5.000   48 0",          # 블록 시작이 아님
    "2026 11 19 00.0 01.50 34656.00000 34656.06250  9.333  400 0",          # 범위 밖
    "2026 13 19 00.0 01.50 34656.00000 34656.06250  5.000   48 0",          # 없는 날짜
    "2026 11 19 00.0 01.50 34656.00000 34656.06250  five    48 0",
])
def test_malformed_gfz_line_fails_the_whole_file(line):
    body = ("# header\n2026 11 18 21.0 22.50 34655.87500 34655.93750  1.667    6 0\n" + line + "\n").encode()
    with pytest.raises(ParseError):
        parse_kp_gfz(body, RECEIVED)


# --- Codex 검토(PR #53, 검토 SHA 37ea909) ------------------------------------

def test_non_finite_solar_wind_values_become_missing():
    body = (b'[{"time_tag":"2026-11-19T08:00:00","active":true,"source":"SOLAR1",'
            b'"proton_speed":NaN,"proton_density":1e999},'
            b'{"time_tag":"2026-11-19T08:01:00","active":true,"source":"SOLAR1",'
            b'"proton_speed":-Infinity,"proton_density":4.5}]')
    rows = parse_solar_wind("plasma", body)
    assert [(r.speed_kms, r.density_cc) for r in rows] == [(None, None), (None, 4.5)]
    mag = parse_solar_wind("mag", b'[{"time_tag":"2026-11-19T08:00:00","active":true,"source":"SOLAR1",'
                                  b'"bz_gsm":Infinity,"bt":3.0}]')
    assert [(r.bz_gsm_nt, r.bt_nt) for r in mag] == [(None, 3.0)]


@pytest.mark.parametrize("kp", [b"NaN", b"Infinity", b"1e999"])
def test_non_finite_kp_fails_the_file(kp):
    with pytest.raises(ParseError):
        parse_kp_swpc(b'[{"time_tag":"2026-11-19T00:00:00","Kp":' + kp + b"}]", RECEIVED)


def test_no_data_rows_fail_but_filtered_to_zero_is_fine():
    with pytest.raises(ParseError):
        parse_solar_wind("plasma", b"[]")
    with pytest.raises(ParseError):
        parse_kp_gfz(b"# header only\n", RECEIVED)
    # 행은 있지만 규칙으로 걸러져 0건: 정상
    assert parse_solar_wind("plasma", b'[{"time_tag":"2026-11-19T08:00:00","active":false,"source":"ACE",'
                                      b'"proton_speed":400,"proton_density":5}]') == []
    assert parse_kp_swpc(b'[{"time_tag":"2026-11-19T06:00:00","Kp":2.0}]', RECEIVED) == []  # 진행 중 블록뿐
    assert parse_kp_gfz(b"2026 11 19 09.0 10.50 34656.37500 34656.43750 -1.000   -1 0\n", RECEIVED) == []
