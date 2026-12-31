"""지구 사진 캐시 계약 테스트 (contracts-1A.md 6절, 이슈 #21).

네트워크 없이 샘플 응답(가짜 fetch)으로 돌린다. 기대값은 계약 문장에서 계산한다.
"""

import io
import json
from datetime import UTC, datetime, timedelta

import pytest
from PIL import Image, JpegImagePlugin

from collector import earth_image as ei

OBSERVED = datetime(2026, 11, 24, 5, 50, tzinfo=UTC)
NOW = datetime(2026, 11, 24, 6, 6, 41, tzinfo=UTC)
NICT_LATEST = b'{"date":"2026-11-24 05:50:00","file":"PI_H09_20261124_0550_TRC_FLDK_R10_PGPFD.png"}'

# 타일마다 다른 색 → 붙인 사진의 각 사분면 색으로 위치를 확인
COLORS = {(0, 0): (255, 0, 0), (1, 0): (0, 255, 0), (0, 1): (0, 0, 255), (1, 1): (255, 255, 0)}


def png(color, size=550) -> bytes:
    out = io.BytesIO()
    Image.new("RGB", (size, size), color).save(out, format="PNG")
    return out.getvalue()


class FakeNict:
    """샘플 응답을 돌려주는 fetch. 받은 주소를 기록한다."""

    def __init__(self, latest=NICT_LATEST, tiles=None, fail_urls=()):
        self.latest = latest
        self.tiles = tiles if tiles is not None else {k: png(c) for k, c in COLORS.items()}
        self.fail_urls = set(fail_urls)
        self.calls: list[str] = []

    def __call__(self, url: str) -> bytes:
        self.calls.append(url)
        if url in self.fail_urls:
            raise OSError(f"HTTP 404 {url}")
        if url == ei.LATEST_URL:
            return self.latest
        x, y = (int(v) for v in url.removesuffix(".png").split("_")[-2:])
        return self.tiles[(x, y)]


def name_at(t: datetime) -> str:
    return t.strftime("%Y%m%dT%H%M%SZ") + ".jpg"


def write_latest_pointing(d, name):
    (d / "latest.json").write_text(json.dumps({"image": "/images/earth/" + name}))


# ---------- 받기·메타 ----------


def test_tile_urls_follow_nict_2d_path():
    urls = {u for _, _, u in ei.tile_urls(OBSERVED)}
    base = "https://himawari8.nict.go.jp/img/D531106/2d/550/2026/11/24/055000"
    assert urls == {f"{base}_{x}_{y}.png" for x in (0, 1) for y in (0, 1)}


def test_update_writes_contract_meta_and_joined_image(tmp_path):
    assert ei.run_once(FakeNict(), tmp_path, NOW) == "updated"

    meta = json.loads((tmp_path / "latest.json").read_text())
    assert meta == {
        "schema": 1,
        "satellite": "Himawari-9",
        "product": "True Color Reproduction",
        "observed_at": "2026-11-24T05:50:00Z",
        "fetched_at": "2026-11-24T06:06:41Z",
        "image": "/images/earth/20261124T055000Z.jpg",
        "width": 1100,
        "height": 1100,
        "source": {
            "name": "Meteorological Satellite Center of JMA",
            "url": "https://www.data.jma.go.jp/mscweb/data/himawari/",
            "via": "NICT himawari8.nict.go.jp",
        },
        "credit": "JMA, NOAA/NESDIS, CSU/CIRA",
        "edited": True,
        "edits": ["tiles joined", "resized", "mapped onto a 3D sphere"],
    }

    with Image.open(tmp_path / "20261124T055000Z.jpg") as img:
        assert img.format == "JPEG"  # 계약 18절(결정 017 Q77): PNG → JPEG
        assert JpegImagePlugin.get_sampling(img) == 0  # 색 4:4:4(색 정보를 줄이지 않음)
        assert img.size == (1100, 1100)
        # 타일 x_y는 (x열, y행) → 각 사분면 가운데 색(품질 95라 단색은 거의 그대로, ±2 안)
        for (x, y), color in COLORS.items():
            got = img.getpixel((x * 550 + 275, y * 550 + 275))[:3]
            assert all(abs(g - c) <= 2 for g, c in zip(got, color)), (got, color)
    assert not list(tmp_path.glob("*.tmp"))


def test_same_observation_is_not_downloaded_again(tmp_path):
    ei.run_once(FakeNict(), tmp_path, NOW)
    again = FakeNict()
    assert ei.run_once(again, tmp_path, NOW + timedelta(minutes=10)) == "unchanged"
    assert again.calls == [ei.LATEST_URL]  # 타일은 받지 않음
    assert json.loads((tmp_path / "latest.json").read_text())["fetched_at"] == "2026-11-24T06:06:41Z"


def test_same_observation_downloaded_again_when_image_file_is_missing(tmp_path):
    # 메타는 남았는데 사진 파일만 없어짐 → 같은 관측 사진을 다시 받아 채운다
    ei.run_once(FakeNict(), tmp_path, NOW)
    (tmp_path / "20261124T055000Z.jpg").unlink()
    again = FakeNict()
    later = NOW + timedelta(minutes=10)
    assert ei.run_once(again, tmp_path, later) == "updated"
    assert len(again.calls) == 1 + 4  # latest.json + 타일 4장
    with Image.open(tmp_path / "20261124T055000Z.jpg") as img:
        assert img.size == (1100, 1100)
    meta = json.loads((tmp_path / "latest.json").read_text())
    assert meta["image"] == "/images/earth/20261124T055000Z.jpg"
    assert meta["fetched_at"] == ei.iso_z(later)


def test_meta_is_replaced_only_after_new_image_is_complete(tmp_path, monkeypatch):
    # latest.json이 바뀌는 순간, 그것이 가리키는 사진은 이미 완성된 1100×1100 JPEG여야 한다 (계약 6절 순서)
    ei.run_once(FakeNict(), tmp_path, NOW)
    seen = []
    real_replace = ei.os.replace

    def replace(src, dst):
        if str(dst).endswith("latest.json"):
            new_meta = json.loads(open(src, "rb").read())
            target = tmp_path / new_meta["image"].removeprefix("/images/earth/")
            with Image.open(target) as img:
                img.load()  # 끝까지 읽혀야 완성
                seen.append((target.name, img.size))
        return real_replace(src, dst)

    monkeypatch.setattr(ei.os, "replace", replace)
    newer = FakeNict(latest=b'{"date":"2026-11-24 06:00:00"}')
    assert ei.run_once(newer, tmp_path, NOW + timedelta(minutes=10)) == "updated"
    assert seen == [("20261124T060000Z.jpg", (1100, 1100))]


@pytest.mark.parametrize("fail_on", ["20261124T060000Z.jpg", "latest.json"], ids=["사진 교체 실패", "메타 교체 실패"])
def test_write_failure_keeps_previous_image_and_meta(tmp_path, monkeypatch, fail_on):
    ei.run_once(FakeNict(), tmp_path, NOW)
    old_png = (tmp_path / "20261124T055000Z.jpg").read_bytes()
    old_meta = (tmp_path / "latest.json").read_bytes()
    real_replace = ei.os.replace

    def replace(src, dst):
        if str(dst).endswith(fail_on):
            raise OSError(f"교체 실패 {dst}")
        return real_replace(src, dst)

    monkeypatch.setattr(ei.os, "replace", replace)
    newer = FakeNict(latest=b'{"date":"2026-11-24 06:00:00"}')
    assert ei.run_once(newer, tmp_path, NOW + timedelta(minutes=10)) == "failed"
    assert (tmp_path / "latest.json").read_bytes() == old_meta
    assert (tmp_path / "20261124T055000Z.jpg").read_bytes() == old_png
    assert not list(tmp_path.glob("*.tmp"))  # 반쯤 쓴 임시 파일을 남기지 않음


def test_new_observation_replaces_latest(tmp_path):
    ei.run_once(FakeNict(), tmp_path, NOW)
    newer = FakeNict(latest=b'{"date":"2026-11-24 06:00:00"}')
    assert ei.run_once(newer, tmp_path, NOW + timedelta(minutes=10)) == "updated"
    meta = json.loads((tmp_path / "latest.json").read_text())
    assert meta["image"] == "/images/earth/20261124T060000Z.jpg"
    assert (tmp_path / "20261124T055000Z.jpg").exists()  # 24시간 안이라 이전 사진도 남음


# ---------- 실패하면 마지막 사진 유지 ----------

BAD_SOURCES = {
    "nict json 깨짐": FakeNict(latest=b"{not json"),
    "nict date 없음": FakeNict(latest=b'{"file":"x.png"}'),
    "nict date 형식 다름": FakeNict(latest=b'{"date":"2026-11-24T06:00:00Z"}'),
    "타일 404": FakeNict(
        latest=b'{"date":"2026-11-24 06:00:00"}',
        fail_urls=["https://himawari8.nict.go.jp/img/D531106/2d/550/2026/11/24/060000_1_1.png"],
    ),
    "타일 크기 다름": FakeNict(
        latest=b'{"date":"2026-11-24 06:00:00"}',
        tiles={k: png(c, size=500) for k, c in COLORS.items()},
    ),
    "타일이 그림 아님": FakeNict(
        latest=b'{"date":"2026-11-24 06:00:00"}', tiles={k: b"<html>error</html>" for k in COLORS}
    ),
}


@pytest.mark.parametrize("source", BAD_SOURCES.values(), ids=BAD_SOURCES.keys())
def test_failure_keeps_last_image_and_meta(tmp_path, source):
    ei.run_once(FakeNict(), tmp_path, NOW)
    # recent.json은 받기 실패 회차에도 다시 쓰므로(계약 10절, generated_at이 바뀜) 사진·latest.json만 비교
    before = {p.name: p.read_bytes() for p in tmp_path.iterdir() if p.name != "recent.json"}

    assert ei.run_once(source, tmp_path, NOW + timedelta(minutes=10)) == "failed"

    after = {p.name: p.read_bytes() for p in tmp_path.iterdir() if p.name != "recent.json"}
    assert after == before


def test_failure_with_no_previous_image_writes_nothing(tmp_path):
    assert ei.run_once(FakeNict(latest=b"{not json"), tmp_path, NOW) == "failed"
    assert list(tmp_path.iterdir()) == []


# ---------- 24시간 보관 ----------


def test_cleanup_removes_only_unreferenced_files_older_than_24h(tmp_path):
    now = NOW
    current = name_at(now - timedelta(minutes=16))
    files = {
        "25h": name_at(now - timedelta(hours=25)),
        "24h+1s": name_at(now - timedelta(hours=24, seconds=1)),
        "24h": name_at(now - timedelta(hours=24)),
        "23h": name_at(now - timedelta(hours=23)),
    }
    for name in [current, *files.values()]:
        (tmp_path / name).write_bytes(b"png")
    (tmp_path / "notes.txt").write_bytes(b"x")  # 사진 이름 형식이 아닌 파일은 건드리지 않음
    write_latest_pointing(tmp_path, current)

    removed = ei.cleanup(tmp_path, now)

    assert sorted(removed) == sorted([files["25h"], files["24h+1s"]])
    left = {p.name for p in tmp_path.iterdir()}
    assert left == {current, files["24h"], files["23h"], "notes.txt", "latest.json"}


def test_cleanup_keeps_referenced_image_after_30h_outage(tmp_path):
    last = name_at(NOW - timedelta(hours=30))
    older = name_at(NOW - timedelta(hours=31))
    for name in (last, older):
        (tmp_path / name).write_bytes(b"png")
    write_latest_pointing(tmp_path, last)

    assert ei.cleanup(tmp_path, NOW) == [older]
    assert (tmp_path / last).exists()


@pytest.mark.parametrize(
    "latest",
    [None, b"{broken", b'{"schema":1}', b'{"image":42}', b'{"image":"/elsewhere/20261124T055000Z.jpg"}'],
    ids=["없음", "JSON 깨짐", "image 없음", "image 숫자", "image 경로 다름"],
)
def test_cleanup_deletes_nothing_when_latest_unreadable(tmp_path, latest):
    old = name_at(NOW - timedelta(hours=48))
    (tmp_path / old).write_bytes(b"png")
    if latest is not None:
        (tmp_path / "latest.json").write_bytes(latest)

    assert ei.cleanup(tmp_path, NOW) == []
    assert (tmp_path / old).exists()


def test_run_once_cleans_up_even_when_fetch_fails(tmp_path):
    current = name_at(NOW - timedelta(hours=30))
    stale = name_at(NOW - timedelta(hours=26))
    for name in (current, stale):
        (tmp_path / name).write_bytes(b"png")
    write_latest_pointing(tmp_path, current)

    assert ei.run_once(FakeNict(latest=b"{not json"), tmp_path, NOW) == "failed"
    assert {p.name for p in tmp_path.iterdir()} == {current, "latest.json", "recent.json"}
    # 정리 뒤에 목록을 쓰므로 지운 사진은 목록에 없다(계약 10절)
    assert frame_names(tmp_path) == [current]


# ---------- 정리 오류가 반복 수집을 멈추지 않음 ----------


def test_cleanup_skips_file_that_cannot_be_deleted(tmp_path, monkeypatch):
    current = name_at(NOW - timedelta(minutes=16))
    locked = name_at(NOW - timedelta(hours=26))
    stale = name_at(NOW - timedelta(hours=25))
    for name in (current, locked, stale):
        (tmp_path / name).write_bytes(b"png")
    write_latest_pointing(tmp_path, current)

    real_unlink = type(tmp_path).unlink

    def unlink(self, *args, **kwargs):
        if self.name == locked:
            raise PermissionError(f"삭제 거부 {self.name}")
        return real_unlink(self, *args, **kwargs)

    monkeypatch.setattr(type(tmp_path), "unlink", unlink)

    assert ei.cleanup(tmp_path, NOW) == [stale]  # 지우지 못한 것은 결과에 넣지 않음
    assert {p.name for p in tmp_path.iterdir()} == {current, locked, "latest.json"}


def test_run_once_survives_cleanup_error_and_next_run_works(tmp_path, monkeypatch):
    def broken_cleanup(image_dir, now):
        raise OSError("디렉터리 읽기 실패")

    monkeypatch.setattr(ei, "cleanup", broken_cleanup)
    assert ei.run_once(FakeNict(), tmp_path, NOW) == "updated"  # 예외가 밖으로 나가지 않음
    assert json.loads((tmp_path / "latest.json").read_text())["image"] == "/images/earth/20261124T055000Z.jpg"

    newer = FakeNict(latest=b'{"date":"2026-11-24 06:00:00"}')
    assert ei.run_once(newer, tmp_path, NOW + timedelta(minutes=10)) == "updated"  # 다음 회차도 돈다


# ---------- 최근 24시간 목록 recent.json (계약 10절) ----------


def frame_names(d) -> list[str]:
    return [f["image"].removeprefix("/images/earth/") for f in json.loads((d / "recent.json").read_text())["frames"]]


def make_photos(d, names, newest):
    for name in names:
        (d / name).write_bytes(b"png")
    write_latest_pointing(d, newest)


def test_recent_every_10min_for_25h_gives_all_10min_in_24h(tmp_path):
    # #43(결정 018 Q137): 히마와리 10분 사진을 모두 씀 — 23일 05:50(정확히 24시간 전) ~ 24일 05:50 = 145장
    base = datetime(2026, 11, 24, 5, 50, tzinfo=UTC)
    every10 = [name_at(base - timedelta(minutes=10 * i)) for i in range(25 * 6)]  # 25시간치
    make_photos(tmp_path, every10, name_at(base))

    assert ei.write_recent(tmp_path, NOW) is True

    want = sorted(name_at(base - timedelta(minutes=10 * i)) for i in range(24 * 6 + 1))
    assert frame_names(tmp_path) == want
    recent = json.loads((tmp_path / "recent.json").read_text())
    assert len(recent["frames"]) == 145
    assert recent["frames"][0]["observed_at"] == "2026-11-23T05:50:00Z"
    assert recent["frames"][-1]["observed_at"] == "2026-11-24T05:50:00Z"


def test_recent_meta_fields_match_latest_contract(tmp_path):
    ei.run_once(FakeNict(), tmp_path, NOW)
    recent = json.loads((tmp_path / "recent.json").read_text())
    latest = json.loads((tmp_path / "latest.json").read_text())

    assert recent["schema"] == 1
    assert recent["generated_at"] == "2026-11-24T06:06:41Z"
    assert recent["window_hours"] == 24
    for key in ("satellite", "product", "width", "height", "source", "credit", "edited", "edits"):
        assert recent[key] == latest[key], key  # 출처·가공 문구는 latest.json과 같은 값
    assert recent["frames"] == [{"observed_at": latest["observed_at"], "image": latest["image"]}]


def test_recent_includes_exact_24h_boundary_and_newest_once(tmp_path):
    base = datetime(2026, 11, 24, 6, tzinfo=UTC)
    names = sorted(name_at(base - timedelta(minutes=10 * i)) for i in range(24 * 6 + 1))  # 23일 06:00(정확히 24시간 전) ~ 24일 06:00
    make_photos(tmp_path, names, name_at(base))

    ei.write_recent(tmp_path, NOW)

    assert frame_names(tmp_path) == names  # 145장, 기준 06:00은 한 번만


def test_recent_excludes_older_than_24h_newer_than_newest_and_other_files(tmp_path):
    base = datetime(2026, 11, 24, 5, 50, tzinfo=UTC)
    inside = name_at(datetime(2026, 11, 24, 5, tzinfo=UTC))
    too_old = name_at(base - timedelta(hours=24, minutes=50))  # 23일 05:00 = 24시간 50분 전 (정리 전)
    newer = name_at(datetime(2026, 11, 24, 6, tzinfo=UTC))  # 기준보다 새 파일(교체 중)
    ten = name_at(datetime(2026, 11, 24, 5, 40, tzinfo=UTC))  # 10분 칸 → 들어감(#43)
    off_slot = name_at(datetime(2026, 11, 24, 5, 45, tzinfo=UTC))  # 10분 칸 밖 → 뺌
    make_photos(tmp_path, [inside, too_old, newer, ten, off_slot, name_at(base)], name_at(base))
    for other in (name_at(datetime(2026, 11, 24, 4, tzinfo=UTC)) + ".tmp", "notes.txt", "20261124T0400Z.png"):
        (tmp_path / other).write_bytes(b"x")

    ei.write_recent(tmp_path, NOW)

    assert frame_names(tmp_path) == [inside, ten, name_at(base)]


def test_recent_skips_missing_slot(tmp_path):
    base = datetime(2026, 11, 24, 5, 50, tzinfo=UTC)
    slots = sorted(name_at(base - timedelta(minutes=10 * i)) for i in range(24 * 6 + 1))
    missing = slots.pop(10)
    make_photos(tmp_path, slots, name_at(base))

    ei.write_recent(tmp_path, NOW)

    assert missing not in frame_names(tmp_path)
    assert frame_names(tmp_path) == slots  # 그 칸만 비고 144장
    assert len(slots) == 144


def test_recent_empty_when_newest_file_missing(tmp_path):
    other = name_at(datetime(2026, 11, 24, 5, tzinfo=UTC))
    (tmp_path / other).write_bytes(b"png")
    write_latest_pointing(tmp_path, name_at(datetime(2026, 11, 24, 5, 50, tzinfo=UTC)))  # 가리키는 파일 없음

    assert ei.write_recent(tmp_path, NOW) is True
    assert json.loads((tmp_path / "recent.json").read_text())["frames"] == []


@pytest.mark.parametrize("latest", [None, b"{broken", b'{"image":42}'], ids=["없음", "JSON 깨짐", "image 숫자"])
def test_recent_untouched_when_latest_unreadable(tmp_path, latest):
    (tmp_path / "recent.json").write_bytes(b"old list")
    (tmp_path / name_at(datetime(2026, 11, 24, 5, tzinfo=UTC))).write_bytes(b"png")
    if latest is not None:
        (tmp_path / "latest.json").write_bytes(latest)

    assert ei.write_recent(tmp_path, NOW) is False
    assert (tmp_path / "recent.json").read_bytes() == b"old list"


def test_run_once_survives_recent_write_error(tmp_path, monkeypatch):
    def broken(image_dir, now):
        raise OSError("디스크 가득")

    monkeypatch.setattr(ei, "write_recent", broken)
    assert ei.run_once(FakeNict(), tmp_path, NOW) == "updated"  # 목록 실패가 수집을 멈추지 않음
    assert (tmp_path / "latest.json").exists()

def test_impossible_date_filename_does_not_break_cleanup_or_recent(tmp_path):
    # 이름 규칙(숫자 자리)은 맞지만 13월 → 그 파일만 건너뛰고 정리·recent.json은 계속(Codex 검토 8496b05)
    bad = "20261301T000000Z.jpg"
    (tmp_path / bad).write_bytes(b"png")
    stale = name_at(NOW - timedelta(hours=25))
    hourly = name_at(datetime(2026, 11, 24, 5, 0, tzinfo=UTC))
    for name in (stale, hourly):
        (tmp_path / name).write_bytes(b"png")
    assert ei.run_once(FakeNict(), tmp_path, NOW) == "updated"
    assert not (tmp_path / stale).exists()
    assert (tmp_path / bad).exists()
    frames = json.loads((tmp_path / "recent.json").read_text())["frames"]
    assert [f["observed_at"] for f in frames] == ["2026-11-24T05:00:00Z", "2026-11-24T05:50:00Z"]


def test_latest_pointing_to_impossible_date_is_treated_as_unreadable(tmp_path):
    write_latest_pointing(tmp_path, "20261301T000000Z.jpg")
    old = name_at(NOW - timedelta(hours=30))
    (tmp_path / old).write_bytes(b"png")
    assert ei.read_latest_image(tmp_path) is None
    assert ei.cleanup(tmp_path, NOW) == []  # 못 읽으면 아무것도 지우지 않음(6절)
    assert ei.build_recent(tmp_path, NOW) is None

def test_old_png_names_are_outside_name_rule(tmp_path):
    """계약 18절: 이름 규칙은 .jpg. 예전 .png 파일은 사진으로 보지 않는다(목록·정리에서 빠짐)."""
    assert ei.valid_name("20261124T055000Z.jpg")
    assert not ei.valid_name("20261124T055000Z.png")
