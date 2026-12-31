"""ISS 궤도 요소 캐시 계약 (#207, contracts-1A 23절).

- 받은 OMM 한 건을 /images/sky/iss.json으로(필요한 필드 + 받은 시각·에포크·출처)
- 이상한 응답(JSON 아님·여러 건·다른 위성·숫자 범위 밖)은 기존 파일을 그대로 둠
- 에포크가 같으면 다시 쓰지 않음, 2시간에 한 번만 요청(실패해도 다음 주기까지)
네트워크 없이: 11/23 실제 응답을 그대로 적은 샘플.
"""

import json
from datetime import UTC, datetime, timedelta

import pytest

from collector import sky_iss
from collector.loop import ImageSchedule, images_tick

SAMPLE = [{"OBJECT_NAME": "ISS (ZARYA)", "OBJECT_ID": "1998-067A", "EPOCH": "2026-11-22T05:40:03.767808",
           "MEAN_MOTION": 15.49547653, "ECCENTRICITY": 0.0007389, "INCLINATION": 51.6321, "RA_OF_ASC_NODE": 237.9544,
           "ARG_OF_PERICENTER": 52.6758, "MEAN_ANOMALY": 307.4903, "EPHEMERIS_TYPE": 0, "CLASSIFICATION_TYPE": "U",
           "NORAD_CAT_ID": 25544, "ELEMENT_SET_NO": 999, "REV_AT_EPOCH": 59625, "BSTAR": 0.00018668,
           "MEAN_MOTION_DOT": 0.00010051, "MEAN_MOTION_DDOT": 0}]
NOW = datetime(2026, 11, 22, 18, 0, tzinfo=UTC)


def raw(rows=None, **change):
    rows = rows if rows is not None else [{**SAMPLE[0], **change}]
    return json.dumps(rows).encode()


def test_받은_궤도_요소를_iss_json으로(tmp_path):
    assert sky_iss.run_once(lambda url: raw(), tmp_path, NOW) == "updated"
    body = json.loads((tmp_path / "iss.json").read_text(encoding="utf-8"))
    assert body["fetched_at"] == "2026-11-22T18:00:00Z" and body["epoch"] == "2026-11-22T05:40:03Z"
    assert body["omm"]["NORAD_CAT_ID"] == 25544 and body["omm"]["MEAN_MOTION"] == 15.49547653
    assert body["omm"]["EPOCH"] == SAMPLE[0]["EPOCH"]  # 화면 계산(json2satrec)은 원래 글자 그대로
    assert "CLASSIFICATION_TYPE" not in body["omm"]  # 필요한 필드만
    assert body["source"].startswith("CelesTrak") and "MIT" in body["calc"]


def test_요청은_celestrak_org_ISS_한_건(tmp_path):
    seen = []
    sky_iss.run_once(lambda url: seen.append(url) or raw(), tmp_path, NOW)
    assert seen == ["https://celestrak.org/NORAD/elements/gp.php?CATNR=25544&FORMAT=json"]


@pytest.mark.parametrize("bad", [
    b"GP data has not updated since your last successful download",  # 규칙 안내 글
    raw(rows=[]), raw(rows=SAMPLE * 2),
    raw(NORAD_CAT_ID=25338),
    raw(MEAN_MOTION=1.0027),  # 정지궤도 같은 값
    raw(INCLINATION="51.6"), raw(BSTAR=float("nan")) .replace(b"NaN", b"1e999"),
    raw(EPOCH="어제"), raw(NORAD_CAT_ID=True),
    raw(EPOCH="2026-11-22"), raw(EPOCH="2026-W47-7"), raw(EPOCH="2026-W47-7T05:40:03"),  # 날짜만·주차 날짜(Codex 734c7b8 ②)
])
def test_이상한_응답은_기존_파일_그대로(tmp_path, bad):
    sky_iss.run_once(lambda url: raw(), tmp_path, NOW)
    before = (tmp_path / "iss.json").read_bytes()
    assert sky_iss.run_once(lambda url: bad, tmp_path, NOW + timedelta(hours=2)) == "bad"
    assert (tmp_path / "iss.json").read_bytes() == before


def test_에포크가_같으면_다시_쓰지_않음_새_에포크면_바꿈(tmp_path):
    sky_iss.run_once(lambda url: raw(), tmp_path, NOW)
    assert sky_iss.run_once(lambda url: raw(), tmp_path, NOW + timedelta(hours=2)) == "same"
    assert json.loads((tmp_path / "iss.json").read_text(encoding="utf-8"))["fetched_at"] == "2026-11-22T18:00:00Z"
    assert sky_iss.run_once(lambda url: raw(EPOCH="2026-11-22T17:00:00.000000"), tmp_path, NOW + timedelta(hours=4)) == "updated"
    assert json.loads((tmp_path / "iss.json").read_text(encoding="utf-8"))["epoch"] == "2026-11-22T17:00:00Z"


@pytest.mark.parametrize("drift_s", [0, 7])  # 바퀴 시작이 조금씩 밀려도
def test_2시간에_한_번만_실패해도_다음_주기까지(tmp_path, drift_s):
    # 수집기 일정(5분마다 확인) + run_once의 상태 파일이 함께 2시간 규칙을 지킴
    s, calls = ImageSchedule(), []

    def failing(url):
        calls.append(len(ticks))
        raise OSError("연결 끊김")

    ticks = []
    for k in range(0, 49):  # 5분 바퀴로 4시간
        now = NOW + timedelta(minutes=5 * k, seconds=drift_s * k)
        ticks.append(now)
        images_tick(now, s, {"sky_iss": lambda t: sky_iss.run_once(failing, tmp_path / "sky", t, tmp_path / "state")})
    asked = [ticks[i - 1] - NOW for i in calls]
    assert asked[0] == timedelta(0) and len(asked) == 3
    assert all(timedelta(hours=2) <= b - a < timedelta(hours=2, minutes=6) for a, b in zip(asked, asked[1:]))


def test_마지막_요청_시각을_남겨_다시_떠도_2시간_안엔_요청_안_함(tmp_path):
    # Codex 검토 2a0d975 ③: 실패한 요청도 세고, 컨테이너 재시작(메모리 일정 초기화) 뒤에도 지킴
    state, sky, calls = tmp_path / "state", tmp_path / "sky", []

    def failing(url):
        calls.append(url)
        raise OSError("연결 끊김")

    with pytest.raises(OSError):
        sky_iss.run_once(failing, sky, NOW, state)
    assert len(calls) == 1
    for later in (timedelta(minutes=5), timedelta(hours=1), timedelta(hours=1, minutes=59),  # 다시 뜬 수집기의 첫 바퀴들
                  timedelta(hours=1, minutes=59, seconds=30), timedelta(hours=1, minutes=59, seconds=59)):  # 경계(734c7b8 ①)
        assert sky_iss.run_once(failing, sky, NOW + later, state) == "wait"
    assert len(calls) == 1
    assert sky_iss.run_once(lambda url: calls.append(url) or raw(), sky, NOW + timedelta(hours=2), state) == "updated"
    assert len(calls) == 2
    assert sky_iss.run_once(lambda url: calls.append(url) or raw(), sky, NOW + timedelta(hours=3), state) == "wait"


@pytest.mark.parametrize("before", [
    [timedelta(minutes=10), timedelta(0)],  # 첫 바퀴는 앞 사진 받기가 10분, 다음은 바로
    [timedelta(minutes=3), timedelta(0), timedelta(minutes=1), timedelta(0)],
])
def test_실제_요청_간격은_앞선_작업_시간이_달라도_2시간_이상(tmp_path, before):
    # Codex 검토 1a6919e: 바퀴 시작 시각(now)이 아니라 요청 직전 실제 시각으로 간격을 재고 남김.
    # 5분 바퀴로 6시간, 바퀴마다 앞 작업(사진 받기)이 before를 돌아가며 걸림 → 실제 요청 시각끼리 2시간 이상
    s, real_asks = ImageSchedule(), []
    clock_now = [NOW]

    def fetch(url):
        real_asks.append(clock_now[0])
        return raw()

    for k in range(0, 73):
        start = NOW + timedelta(minutes=5 * k)
        clock_now[0] = start + before[k % len(before)]  # 앞 작업이 끝난 뒤의 실제 시각
        images_tick(start, s, {"sky_iss": lambda t: sky_iss.run_once(fetch, tmp_path / "sky", t, tmp_path / "state",
                                                                     clock=lambda: clock_now[0])})
    assert len(real_asks) >= 2
    assert all(b - a >= timedelta(hours=2) for a, b in zip(real_asks, real_asks[1:]))
    saved = datetime.fromisoformat((tmp_path / "state" / sky_iss.STATE_FILE).read_text(encoding="ascii"))
    assert saved == real_asks[-1]  # 남긴 시각 = 실제 요청 시각
