"""태양 사진 약 4일·10분 칸 캐시 계약 테스트 (계약 13절, 20절에서 4일·10분 칸으로 — #187 최종 사양, 결정 018).
기대값은 규칙(4일·10분 칸 ±5분·기준 = 가장 최근·덜 찬 날은 6시간 안에 다시 읽지 않음)에서 계산한다."""

import json
from datetime import UTC, datetime, timedelta

from collector import sun_image as s

JPEG = b"\xff\xd8\xff" + b"\0" * 20_000
NOW = datetime(2026, 11, 24, 6, 5, tzinfo=UTC)
NEWEST = datetime(2026, 11, 24, 5, 50, tzinfo=UTC)
TODAY = datetime(2026, 11, 24, tzinfo=UTC)


def every_10min(start, end):
    out, t = [], start
    while t <= end:
        out.append(t)
        t += timedelta(minutes=10)
    return out


class FakeSdo:
    """SDO 날짜 폴더 목록과 사진을 흉내. 요청한 주소를 기록한다."""

    def __init__(self, times, broken=(), fail_listing=False, times304=()):
        self.times = sorted(times)
        self.broken = set(broken)
        self.fail_listing = fail_listing
        self.calls = []
        self.by_day = {}  # 날짜 폴더 주소 → 파일 이름들
        self.by_url = {}  # 사진 주소 → 시각
        for t in self.times:
            name = f"{t:%Y%m%d_%H%M%S}_1024_0193.jpg"
            self.by_day.setdefault(self.day_url(t), []).append(name)
            self.by_url[self.day_url(t) + name] = t
        for t in sorted(times304):  # 같은 날짜 폴더에 304Å도 섞여 있음(실제 SDO 목록과 같게, #245)
            name = f"{t:%Y%m%d_%H%M%S}_1024_0304.jpg"
            self.by_day.setdefault(self.day_url(t), []).append(name)
            self.by_url[self.day_url(t) + name] = t

    def day_url(self, t):
        return f"{s.SDO_BASE}/{t:%Y/%m/%d}/"

    def __call__(self, url):
        self.calls.append(url)
        if url.endswith("/"):
            if self.fail_listing:
                raise OSError("down")
            names = self.by_day.get(url)
            if not names:
                raise OSError("404")
            return "".join(f'<a href="{n}">{n}</a>' for n in names).encode()
        t = self.by_url.get(url)
        if t is None:
            raise OSError("404")
        return b"<html>error</html>" if t in self.broken else JPEG

    def image_calls(self):
        return [c for c in self.calls if c.endswith(".jpg")]

    def listing_calls(self):
        return [c for c in self.calls if c.endswith("/")]


def day_url(d):
    return f"{s.SDO_BASE}/{d:%Y/%m/%d}/"


def names(tmp_path):
    return sorted(p.name for p in tmp_path.iterdir() if p.name.endswith(".jpg"))


def on_day(tmp_path, d):
    return [n for n in names(tmp_path) if n.startswith(f"{d:%Y%m%d}T")]


# ---- 고르기 ----
DAYS = s.WINDOW.days  # 4
PER_DAY = 24 * 6  # 10분 칸 하루 144개
FULL = DAYS * PER_DAY + 1  # 기준 − 4일 ~ 기준, 양 끝 포함 10분 칸 577개(기준 05:50이 칸 위라 기준도 그 안에 있음)
WEEK = every_10min(NEWEST - timedelta(days=DAYS + 1), NEWEST)  # 원천: 5일치 10분 간격


def test_window_4_days_slot_10min_tolerance_5min():
    assert s.WINDOW == timedelta(days=4)  # 결정 018: 해 한 바퀴 = 실제 약 59시간 + 여유
    assert s.SLOT == timedelta(minutes=10)  # 사람 추가 확정 11/21
    assert s.TOLERANCE == timedelta(minutes=5)
    assert FULL == 577


def test_select_5days_every_10min_gives_577_slots():
    got = s.select(WEEK)
    assert len(got) == FULL
    assert got[0] == datetime(2026, 11, 20, 5, 50, tzinfo=UTC)  # 기준 05:50 − 4일 = 11/20 05:50(칸 위, 포함)
    assert got[-2] == datetime(2026, 11, 24, 5, 40, tzinfo=UTC)
    assert got[-1] == NEWEST
    assert got == sorted(got)


def test_select_newest_off_slot_boundary_and_newest_once():
    newest = datetime(2026, 11, 24, 6, 3, tzinfo=UTC)  # 칸 위가 아닌 기준
    times = every_10min(datetime(2026, 11, 20, 5, 0, tzinfo=UTC), datetime(2026, 11, 24, 6, 0, tzinfo=UTC)) + [newest]
    got = s.select(times)
    assert got[0] == datetime(2026, 11, 20, 6, 10, tzinfo=UTC)  # 기준 − 4일 = 06:03 → 첫 칸 06:10(06:00은 창 밖)
    assert got[-2] == datetime(2026, 11, 24, 6, 0, tzinfo=UTC)
    assert got.count(newest) == 1
    slots = (DAYS * PER_DAY - 1) + 1  # 11/20 06:10 ~ 11/24 06:00: 4일 − 10분 구간, 양 끝 포함 576칸
    assert len(got) == slots + 1  # + 기준


def test_select_tolerance_5min():
    newest = datetime(2026, 11, 24, 12, 0, tzinfo=UTC)
    on_edge = datetime(2026, 11, 24, 10, 25, tzinfo=UTC)  # 10:20 칸에서 정확히 5분 → 그 칸 사진
    assert s.select([on_edge, newest]) == [on_edge, newest]
    a = datetime(2026, 11, 24, 10, 1, tzinfo=UTC)  # 10:00 칸(1분)
    b = datetime(2026, 11, 24, 10, 4, tzinfo=UTC)  # 10:00 칸은 a에 지고, 10:10 칸에서는 6분 → 어느 칸도 아님
    assert s.select([a, b, newest]) == [a, newest]


def test_select_tie_takes_earlier_and_empty():
    newest = datetime(2026, 11, 24, 12, 0, tzinfo=UTC)
    a = datetime(2026, 11, 24, 9, 57, tzinfo=UTC)  # 10:00 칸에서 3분, 09:50 칸에서 7분
    b = datetime(2026, 11, 24, 10, 3, tzinfo=UTC)  # 10:00 칸에서 3분, 10:10 칸에서 7분
    assert s.select([a, b, newest]) == [a, newest]
    assert s.select([]) == []


def test_select_is_stable_when_newest_moves():
    """칸 기준이라 한 시간 뒤 회차도 지난 시간의 같은 사진을 고른다(다시 받지 않음)."""
    times = every_10min(NEWEST - timedelta(days=DAYS + 1), NEWEST + timedelta(hours=1))
    before = set(s.select([t for t in times if t <= NEWEST]))
    after = set(s.select(times))
    pushed_out = set(every_10min(datetime(2026, 11, 20, 5, 50, tzinfo=UTC), datetime(2026, 11, 20, 6, 40, tzinfo=UTC)))
    assert before - after == pushed_out  # 4일 밖으로 밀려난 한 시간치 6장만 빠짐
    assert after - before == set(every_10min(datetime(2026, 11, 24, 6, 0, tzinfo=UTC), NEWEST + timedelta(hours=1)))


# ---- 날짜 목록(오늘 + 덜 찬 날, 6시간 안에 읽은 날은 건너뜀) ----

def test_list_days_empty_folder_lists_today_and_4_days_newest_first():
    days = s.list_days([], NOW)
    assert days == [TODAY - timedelta(days=k) for k in range(DAYS + 1)]  # 11/24 ~ 11/20, 새 날부터
    assert len(days) <= s.LIST_DAYS_PER_RUN


def test_list_days_full_folder_lists_only_today():
    assert s.list_days(s.select(WEEK), NOW) == [TODAY]


def test_list_days_small_gap_is_ok_big_gap_is_listed():
    local = s.select(WEEK)
    day = datetime(2026, 11, 22, tzinfo=UTC)
    six_missing = [t for t in local if not (day + timedelta(hours=3) <= t <= day + timedelta(hours=3, minutes=50))]
    assert len(local) - len(six_missing) == s.GAP_OK == 6
    assert s.list_days(six_missing, NOW) == [TODAY]  # GAP_OK = 6장(1시간치)까지는 다 찬 날
    seven_missing = [t for t in local if not (day + timedelta(hours=3) <= t <= day + timedelta(hours=4))]
    assert s.list_days(seven_missing, NOW) == [TODAY, day]


def test_expected_hours_counts_10min_slots_in_window_part_of_day():
    start = NOW - s.WINDOW  # 11/20 06:05
    assert s.expected_hours(datetime(2026, 11, 20, tzinfo=UTC), start, NOW) == 107  # 06:10 ~ 23:50
    assert s.expected_hours(datetime(2026, 11, 22, tzinfo=UTC), start, NOW) == PER_DAY
    assert s.expected_hours(TODAY, start, NOW) == 37  # 00:00 ~ 06:00
    assert s.expected_hours(datetime(2026, 11, 19, tzinfo=UTC), start, NOW) == 0


def test_list_days_skips_days_read_within_6_hours():
    d23 = datetime(2026, 11, 23, tzinfo=UTC)
    checked = {"2026-11-23": NOW - timedelta(hours=5, minutes=59)}
    assert d23 not in s.list_days([], NOW, checked)
    checked = {"2026-11-23": NOW - s.RELIST_AFTER}
    assert d23 in s.list_days([], NOW, checked)
    assert s.RELIST_AFTER == timedelta(hours=6)


def test_list_days_unread_days_first_then_least_recently_read(monkeypatch):
    monkeypatch.setattr(s, "LIST_DAYS_PER_RUN", 3)
    checked = {"2026-11-23": NOW - timedelta(hours=7), "2026-11-22": NOW - timedelta(hours=9)}
    # 안 읽은 날(21·20, 새 날부터)이 먼저 → 자리가 2개라 21·20
    assert s.list_days([], NOW, checked) == [TODAY, datetime(2026, 11, 21, tzinfo=UTC), datetime(2026, 11, 20, tzinfo=UTC)]
    checked.update({"2026-11-21": NOW - timedelta(hours=8), "2026-11-20": NOW - timedelta(hours=10)})
    # 모두 읽어 봤으면 오래전에 읽은 날부터: 20(10시간 전) → 22(9시간 전)
    assert s.list_days([], NOW, checked) == [TODAY, datetime(2026, 11, 20, tzinfo=UTC), datetime(2026, 11, 22, tzinfo=UTC)]


# ---- 한 회차 ----

def test_first_run_fills_4_days_newest_first_then_only_today(tmp_path):
    sdo = FakeSdo(WEEK)
    assert s.run_once(sdo, tmp_path, NOW) == "updated"
    assert sdo.listing_calls() == [day_url(TODAY - timedelta(days=k)) for k in range(DAYS + 1)]  # 오늘 + 4일, 새 날부터
    assert sdo.image_calls()[0].endswith("20261124_055000_1024_0193.jpg")  # 지금 사진 먼저
    assert len(names(tmp_path)) == FULL
    sdo = FakeSdo(WEEK)
    assert s.run_once(sdo, tmp_path, NOW) == "unchanged"
    assert sdo.listing_calls() == [day_url(TODAY)]  # 다 차면 오늘만
    recent = json.loads((tmp_path / "recent.json").read_text())
    assert recent["schema"] == 1 and recent["instrument"] == "SDO/AIA" and recent["wavelength_a"] == 193
    assert recent["window_hours"] == 96 and recent["interval_minutes"] == 10
    assert recent["generated_at"] == "2026-11-24T06:05:00Z"
    assert len(recent["frames"]) == FULL
    assert recent["frames"][-1] == {"observed_at": "2026-11-24T05:50:00Z", "image": "/images/sun/20261124T055000Z.jpg"}
    assert recent["frames"][0]["observed_at"] == "2026-11-20T05:50:00Z"
    assert all(f["image"].startswith("/images/sun/") for f in recent["frames"])
    assert recent["credit"] == "Courtesy of NASA/SDO and the AIA science team"
    assert not list(tmp_path.glob("*.tmp"))


def fill(tmp_path, times, now=NOW):
    for _ in range(10):
        if s.run_once(FakeSdo(times), tmp_path, now) == "unchanged":
            return


def test_next_hour_lists_only_today_downloads_new_slots_and_drops_old(tmp_path):
    times = every_10min(NEWEST - timedelta(days=DAYS + 1), NEWEST + timedelta(hours=1))
    fill(tmp_path, [t for t in times if t <= NEWEST])
    sdo = FakeSdo(times)
    assert s.run_once(sdo, tmp_path, NOW + timedelta(hours=1)) == "updated"
    assert sdo.listing_calls() == [day_url(TODAY)]
    got = sorted(c.rsplit("/", 1)[1] for c in sdo.image_calls())
    assert got == [f"20261124_06{m}000_1024_0193.jpg" for m in range(6)]  # 06:00 ~ 06:50 새 칸 6장
    left = names(tmp_path)
    assert "20261124T055000Z.jpg" in left  # 지난 회차의 '지금'도 10분 칸 위라 남음
    assert "20261120T064000Z.jpg" not in left and "20261120T055000Z.jpg" not in left  # 4일 밖
    assert len(left) == FULL


def test_unchanged_run_downloads_nothing(tmp_path):
    fill(tmp_path, WEEK)
    sdo = FakeSdo(WEEK)
    assert s.run_once(sdo, tmp_path, NOW) == "unchanged"
    assert sdo.image_calls() == []


def test_listing_failure_keeps_photos_and_rewrites_recent(tmp_path):
    fill(tmp_path, WEEK)
    (tmp_path / "recent.json").unlink()
    assert s.run_once(FakeSdo(WEEK, fail_listing=True), tmp_path, NOW + timedelta(hours=1)) == "failed"
    assert len(names(tmp_path)) == FULL
    assert len(json.loads((tmp_path / "recent.json").read_text())["frames"]) == FULL


def test_non_jpeg_response_is_skipped_not_saved(tmp_path):
    times = every_10min(NEWEST - timedelta(hours=3), NEWEST)
    bad = datetime(2026, 11, 24, 4, 0, tzinfo=UTC)
    s.run_once(FakeSdo(times, broken=[bad]), tmp_path, NOW)
    assert "20261124T040000Z.jpg" not in names(tmp_path)
    assert "20261124T030000Z.jpg" in names(tmp_path)


def test_budget_stops_downloads_keeps_newest_and_writes_recent(tmp_path):
    sdo = FakeSdo(WEEK)
    ticks = iter(range(0, 10_000))
    assert s.run_once(sdo, tmp_path, NOW, budget_s=5, clock=lambda: next(ticks)) == "partial"
    left = names(tmp_path)
    assert 0 < len(left) < FULL
    assert "20261124T055000Z.jpg" in left  # 새것부터 받으므로 지금 사진은 있다
    frames = json.loads((tmp_path / "recent.json").read_text())["frames"]
    assert [f["image"].rsplit("/", 1)[1] for f in frames] == left


def test_files_outside_name_rule_are_left_alone(tmp_path):
    odd = ["note.txt", "20261301T000000Z.jpg", "20261124T041500Z.jpg.tmp"]  # .tmp는 받을 사진의 임시 이름과 겹치지 않는 시각
    for n in odd:
        (tmp_path / n).write_bytes(b"x")
    s.run_once(FakeSdo(every_10min(NEWEST - timedelta(hours=2), NEWEST)), tmp_path, NOW)
    for n in odd:
        assert (tmp_path / n).exists()
    frames = json.loads((tmp_path / "recent.json").read_text())["frames"]
    assert all("2026130" not in f["image"] for f in frames)


def test_empty_folder_and_no_listing_gives_empty_frames(tmp_path):
    assert s.run_once(FakeSdo([], fail_listing=True), tmp_path, NOW) == "failed"
    assert json.loads((tmp_path / "recent.json").read_text())["frames"] == []


def test_partial_run_is_backfilled_by_next_run_without_waiting_6_hours(tmp_path):
    """예산으로 도중에 멈춘 날은 원천 탓이 아니므로 '읽어 봄'으로 남기지 않는다 → 같은 시각의 다음 회차가 바로 이어 받는다."""
    ticks = iter(range(0, 10_000))
    s.run_once(FakeSdo(WEEK), tmp_path, NOW, budget_s=5, clock=lambda: next(ticks))
    fill(tmp_path, WEEK)
    assert len(names(tmp_path)) == FULL


# ---- Codex 643004d ②: 원천에 영영 빠진 사진이 있는 최근 날이 오래된 날 채우기를 막지 않음 ----

def test_permanent_gap_on_recent_day_does_not_block_older_days(tmp_path, monkeypatch):
    monkeypatch.setattr(s, "LIST_DAYS_PER_RUN", 2)  # 오늘 + 하루만 읽게 해 자리 다툼을 만든다
    d23 = datetime(2026, 11, 23, tzinfo=UTC)
    source = [t for t in WEEK if not (d23 + timedelta(hours=6) <= t < d23 + timedelta(hours=18))]  # 23일 12시간이 원천에 없음
    listed = []
    for _ in range(5):  # 같은 시각(6시간 안)에 회차를 거듭
        sdo = FakeSdo(source)
        s.run_once(sdo, tmp_path, NOW)
        listed.append(sdo.listing_calls()[1:])
    assert listed[:4] == [[day_url(TODAY - timedelta(days=k))] for k in range(1, 5)]  # 23 → 22 → 21 → 20, 23일을 다시 읽지 않음
    assert listed[4] == []  # 덜 찬 23일도 6시간 안이라 오늘만
    assert len(on_day(tmp_path, datetime(2026, 11, 22, tzinfo=UTC))) == PER_DAY
    assert len(on_day(tmp_path, datetime(2026, 11, 21, tzinfo=UTC))) == PER_DAY
    assert len(on_day(tmp_path, datetime(2026, 11, 20, tzinfo=UTC))) == 109  # 05:50 ~ 23:50
    assert len(on_day(tmp_path, d23)) == PER_DAY - 72  # 원천에 있는 만큼만
    later = NOW + s.RELIST_AFTER  # 6시간 뒤에는 23일을 다시 읽어 본다
    sdo = FakeSdo(source)
    s.run_once(sdo, tmp_path, later)
    assert day_url(d23) in sdo.listing_calls()


def test_broken_checked_file_is_ignored_and_rewritten(tmp_path):
    for bad in ["{not json", "[1, 2]", '{"2026-11-23": 5}', '{"2026-11-23": "yesterday"}',
                '{"2026-11-23": "2026-11-23T05:00:00"}',  # 시간대 없음(Codex 854e787 ②): UTC now와 비교하다 TypeError 나던 것
                '{"2026-11-23": "2026-11-23T05:00:00+09:00"}', '{"x": "2026-11-23T05:00:00Z"}']:
        (tmp_path / s.CHECKED_FILE).write_text(bad)
        sdo = FakeSdo(WEEK)
        assert s.run_once(sdo, tmp_path, NOW) in ("updated", "unchanged")
        raw = json.loads((tmp_path / s.CHECKED_FILE).read_text())
        assert raw["2026-11-24"] == "2026-11-24T06:05:00Z"
        for f in tmp_path.glob("*.jpg"):
            f.unlink()
    assert s.load_checked(tmp_path, NOW)["2026-11-24"] == NOW


# ---- 304Å(#245, 계약 27절): 같은 규칙, 1시간 칸 ±30분, 폴더·주소 따로 ----
def every_hour(start, end, minute=0):
    out, t = [], start.replace(minute=minute)
    while t <= end:
        out.append(t)
        t += timedelta(hours=1)
    return out


def test_304_channel_values():
    assert (s.CH304.wavelength_a, s.CH304.slot, s.CH304.tolerance, s.CH304.url_prefix) == (
        304, timedelta(hours=1), timedelta(minutes=30), "/images/sun/304/")
    assert (s.CH193.wavelength_a, s.CH193.slot, s.CH193.tolerance) == (193, timedelta(minutes=10), timedelta(minutes=5))


def test_listing_takes_only_its_own_wavelength():
    html = '<a href="20261124_050000_1024_0193.jpg"></a><a href="20261124_050400_1024_0304.jpg"></a>'
    assert list(s.parse_listing(html, "u/")) == [datetime(2026, 11, 24, 5, 0, tzinfo=UTC)]
    assert s.parse_listing(html, "u/", s.CH304) == {datetime(2026, 11, 24, 5, 4, tzinfo=UTC): "u/20261124_050400_1024_0304.jpg"}


def test_304_select_hourly_4_days_97_slots():
    newest = datetime(2026, 11, 24, 5, 0, tzinfo=UTC)
    src = every_10min(newest - timedelta(days=5), newest)  # 10분마다 있어도 정각 한 장씩만
    got = s.select(src, s.CH304)
    assert len(got) == DAYS * 24 + 1 and got[0] == newest - timedelta(days=DAYS) and got[-1] == newest
    assert all(t.minute == 0 for t in got)


def test_304_select_tolerance_30min():
    newest = datetime(2026, 11, 24, 5, 0, tzinfo=UTC)
    in30 = datetime(2026, 11, 24, 2, 30, tzinfo=UTC)  # 02시 칸에서 30분 → 02시 칸(같은 거리 03시 칸보다 이른 쪽)
    assert s.select([in30, newest], s.CH304) == [in30, newest]
    # 31분 떨어진 사진만 있는 칸은 비움: 12:31은 12시 칸에서 31분이지만 13시 칸에서 29분 → 13시 칸 사진
    assert s.select([datetime(2026, 11, 23, 12, 31, tzinfo=UTC), newest], s.CH304)[0].minute == 31
    # 기준 − 4일 칸보다 이른 사진은 칸 안이어도 뺌(창 밖)
    assert s.select([newest - timedelta(days=4, minutes=1), newest], s.CH304) == [newest]


def test_304_expected_slots_per_day_is_hours():
    day = TODAY - timedelta(days=1)
    assert s.expected_hours(day, day - timedelta(days=9), NOW, s.CH304) == 24
    assert s.expected_hours(day, day + timedelta(hours=5, minutes=1), NOW, s.CH304) == 18  # 06:00 ~ 23:00


def test_304_run_once_own_folder_url_prefix_and_193_untouched(tmp_path):
    newest = datetime(2026, 11, 24, 5, 0, tzinfo=UTC)
    fake = FakeSdo(every_10min(newest - timedelta(days=5), newest), times304=every_hour(newest - timedelta(days=5), newest, 4))
    d304 = tmp_path / "304"
    assert s.run_once(fake, d304, NOW, ch=s.CH304) == "updated"
    got = sorted(p.name for p in d304.iterdir() if p.name.endswith(".jpg"))
    # 기준 = 04:04, 창 = 4일 전 04:04 이후 → 05:00 칸 ~ 04:00 칸(04:04가 그 칸 사진) = 96장. 모두 정각 + 4분 사진(±30분 안)
    assert len(got) == DAYS * 24 and all(n[11:13] == "04" for n in got)
    assert all(c.endswith("_0304.jpg") for c in fake.image_calls())
    recent = json.loads((d304 / "recent.json").read_text(encoding="utf-8"))
    assert recent["wavelength_a"] == 304 and recent["interval_minutes"] == 60 and recent["instrument"] == "SDO/AIA"
    assert all(f["image"].startswith("/images/sun/304/") for f in recent["frames"]) and len(recent["frames"]) == DAYS * 24
    # 193Å 회차는 바로 위 폴더(/images/sun)에서 304/ 하위 폴더를 건드리지 않음
    assert s.run_once(fake, tmp_path, NOW) == "updated"
    assert len([p for p in d304.iterdir() if p.name.endswith(".jpg")]) == DAYS * 24
    r193 = json.loads((tmp_path / "recent.json").read_text(encoding="utf-8"))
    assert r193["wavelength_a"] == 193 and not any("304" in f["image"].split("/")[3] for f in r193["frames"])
