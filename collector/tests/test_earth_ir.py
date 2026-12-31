"""적외선 구름 사진 캐시 계약 테스트 (contracts-1A.md 11절, 결정 016).

네트워크 없이 샘플 응답(가짜 fetch)으로 돌린다. 기대값은 계약 문장에서 계산한다.
"""

import io
import json
from datetime import UTC, datetime, timedelta

import pytest
from PIL import Image

from collector import earth_ir as ir

OBSERVED = datetime(2026, 11, 24, 5, 50, tzinfo=UTC)
NOW = datetime(2026, 11, 24, 6, 6, 41, tzinfo=UTC)
NICT_LATEST = b'{"date":"2026-11-24 05:50:00"}'

# 타일마다 다른 투명도 → 붙인 사진의 각 사분면 밝기로 위치·채널 확인. 흰색(L=255)은 모두 같음
ALPHAS = {(0, 0): 40, (1, 0): 100, (0, 1): 160, (1, 1): 220}


def la_png(alpha, size=550, mode="LA") -> bytes:
    out = io.BytesIO()
    if mode == "LA":
        Image.new("LA", (size, size), (255, alpha)).save(out, format="PNG")
    else:
        Image.new("L", (size, size), alpha).save(out, format="PNG")
    return out.getvalue()


class FakeNict:
    def __init__(self, latest=NICT_LATEST, tiles=None, fail_urls=()):
        self.latest = latest
        self.tiles = tiles if tiles is not None else {k: la_png(a) for k, a in ALPHAS.items()}
        self.fail_urls = set(fail_urls)
        self.calls: list[str] = []

    def __call__(self, url: str) -> bytes:
        self.calls.append(url)
        if url in self.fail_urls:
            raise OSError(f"HTTP 404 {url}")
        if url == ir.IR_LATEST_URL:
            return self.latest
        x, y = (int(v) for v in url.removesuffix(".png").split("_")[-2:])
        return self.tiles[(x, y)]


def name_at(t: datetime) -> str:
    return t.strftime("%Y%m%dT%H%M%SZ") + ".jpg"


def put(d, t: datetime):
    (d / name_at(t)).write_bytes(b"jpg")


def recent(d) -> dict:
    return json.loads((d / "recent.json").read_text(encoding="utf-8"))


# ---------- 받기 ----------


def test_urls_follow_nict_full24h_band13_2d_path():
    assert ir.IR_LATEST_URL == "https://himawari8.nict.go.jp/img/FULL_24h/latest.json"
    base = "https://himawari8.nict.go.jp/img/FULL_24h/B13/2d/550/2026/11/24/055000"
    assert {u for _, _, u in ir.tile_urls(OBSERVED)} == {f"{base}_{x}_{y}.png" for x in (0, 1) for y in (0, 1)}


def test_update_writes_grayscale_jpeg_from_tile_alpha(tmp_path):
    assert ir.run_once(FakeNict(), tmp_path, NOW) == "updated"
    with Image.open(tmp_path / "20261124T055000Z.jpg") as img:
        assert img.format == "JPEG"
        assert img.mode == "L"
        assert img.size == (1100, 1100)
        for (x, y), a in ALPHAS.items():
            # 흰색(255)이 아니라 투명도 값이 밝기가 된다. JPEG 손실 허용 ±3
            assert abs(img.getpixel((x * 550 + 275, y * 550 + 275)) - a) <= 3
    assert not list(tmp_path.glob("*.tmp"))


def test_existing_observation_is_not_downloaded_again(tmp_path):
    ir.run_once(FakeNict(), tmp_path, NOW)
    again = FakeNict()
    assert ir.run_once(again, tmp_path, NOW + timedelta(minutes=5)) == "unchanged"
    assert again.calls == [ir.IR_LATEST_URL]


@pytest.mark.parametrize(
    "fake",
    [
        pytest.param(lambda: FakeNict(fail_urls={ir.tile_urls(OBSERVED)[3][2]}), id="타일 하나 실패"),
        pytest.param(lambda: FakeNict(tiles={k: la_png(a, mode="L") for k, a in ALPHAS.items()}), id="투명도 없음"),
        pytest.param(lambda: FakeNict(tiles={k: la_png(a, size=500) for k, a in ALPHAS.items()}), id="크기 다름"),
        pytest.param(lambda: FakeNict(latest=b"<html>"), id="latest 깨짐"),
    ],
)
def test_fetch_failure_keeps_existing_files_and_rewrites_list(tmp_path, fake):
    old = OBSERVED - timedelta(minutes=10)
    put(tmp_path, old)
    assert ir.run_once(fake(), tmp_path, NOW) == "failed"
    assert sorted(p.name for p in tmp_path.iterdir()) == [name_at(old), "recent.json"]
    assert [f["image"] for f in recent(tmp_path)["frames"]] == ["/images/earth/ir/" + name_at(old)]


# ---------- 정리 ----------


def test_cleanup_boundaries(tmp_path):
    keep_24h = NOW - timedelta(hours=24)
    drop_24h1s = NOW - timedelta(hours=24, seconds=1)
    newest = NOW - timedelta(minutes=10)
    for t in (keep_24h, drop_24h1s, newest):
        put(tmp_path, t)
    assert ir.cleanup(tmp_path, NOW) == [name_at(drop_24h1s)]
    assert sorted(p.name for p in tmp_path.iterdir()) == sorted([name_at(keep_24h), name_at(newest)])


def test_cleanup_keeps_newest_after_long_outage(tmp_path):
    newest = NOW - timedelta(hours=30)
    put(tmp_path, newest)
    put(tmp_path, newest - timedelta(minutes=10))
    assert ir.cleanup(tmp_path, NOW) == [name_at(newest - timedelta(minutes=10))]
    assert (tmp_path / name_at(newest)).exists()


def test_cleanup_ignores_other_files(tmp_path):
    (tmp_path / "recent.json").write_text("{}")
    (tmp_path / "20261101T000000Z.jpg.tmp").write_bytes(b"x")
    (tmp_path / "note.txt").write_text("x")
    put(tmp_path, NOW)
    assert ir.cleanup(tmp_path, NOW) == []
    assert len(list(tmp_path.iterdir())) == 4


# ---------- 목록 ----------


def test_recent_lists_every_10_minutes_for_24_hours(tmp_path):
    # 최신 05:50, 10분마다 25시간치 → 23일 05:50 ~ 24일 05:50 = 145장
    for k in range(25 * 6 + 1):
        put(tmp_path, OBSERVED - timedelta(minutes=10 * k))
    data = ir.build_recent(tmp_path, NOW)
    frames = data["frames"]
    assert len(frames) == 145
    assert frames[0] == {"observed_at": "2026-11-23T05:50:00Z", "image": "/images/earth/ir/20261123T055000Z.jpg"}
    assert frames[-1]["observed_at"] == "2026-11-24T05:50:00Z"
    assert [f["observed_at"] for f in frames] == sorted(f["observed_at"] for f in frames)


def test_recent_excludes_older_than_window_and_keeps_gaps(tmp_path):
    put(tmp_path, OBSERVED)
    put(tmp_path, OBSERVED - timedelta(minutes=20))  # 10분 전 장은 빠짐
    put(tmp_path, OBSERVED - timedelta(hours=24, minutes=10))  # 창 밖
    (tmp_path / (name_at(OBSERVED) + ".tmp")).write_bytes(b"x")
    (tmp_path / "20261124T055000Z.png").write_bytes(b"x")  # 이름 규칙 밖(.png)
    assert [f["observed_at"] for f in ir.build_recent(tmp_path, NOW)["frames"]] == [
        "2026-11-24T05:30:00Z",
        "2026-11-24T05:50:00Z",
    ]


def test_recent_empty_folder(tmp_path):
    assert ir.build_recent(tmp_path, NOW)["frames"] == []


def test_recent_meta_fields(tmp_path):
    ir.run_once(FakeNict(), tmp_path, NOW)
    data = recent(tmp_path)
    frames = data.pop("frames")
    assert frames == [{"observed_at": "2026-11-24T05:50:00Z", "image": "/images/earth/ir/20261124T055000Z.jpg"}]
    assert data == {
        "schema": 1,
        "satellite": "Himawari-9",
        "product": "Infrared Band 13 (10.4 µm)",
        "band": 13,
        "generated_at": "2026-11-24T06:06:41Z",
        "window_hours": 24,
        "interval_minutes": 10,
        "width": 1100,
        "height": 1100,
        "pixel": "grayscale, brighter = colder cloud top",
        "source": {
            "name": "Meteorological Satellite Center of JMA",
            "url": "https://www.data.jma.go.jp/mscweb/data/himawari/",
            "via": "NICT himawari8.nict.go.jp",
        },
        "credit": "JMA",
        "edited": True,
        "edits": [
            "tiles joined",
            "layer opacity taken as grayscale",
            "resized",
            "overlaid on true color image",
            "mapped onto a 3D sphere",
        ],
    }


def test_run_once_cleans_before_listing(tmp_path):
    # 23일 06:00: 기준(05:50)으로는 24시간 창 안이지만 지금(06:06:41)보다 24시간 넘음 → 정리로 지워지고 목록에도 없음
    stale = datetime(2026, 11, 23, 6, 0, tzinfo=UTC)
    put(tmp_path, stale)
    ir.run_once(FakeNict(), tmp_path, NOW)
    assert not (tmp_path / name_at(stale)).exists()
    assert [f["observed_at"] for f in recent(tmp_path)["frames"]] == ["2026-11-24T05:50:00Z"]


def test_impossible_date_filename_does_not_break_cleanup_or_list(tmp_path):
    # 이름 규칙(숫자 자리)은 맞지만 13월 → 그 파일만 건너뛰고 정리·목록은 계속(Codex 검토 8496b05)
    bad = "20261301T000000Z.jpg"
    (tmp_path / bad).write_bytes(b"x")
    stale = NOW - timedelta(hours=25)
    put(tmp_path, stale)
    assert ir.run_once(FakeNict(), tmp_path, NOW) == "updated"
    assert not (tmp_path / name_at(stale)).exists()  # 정리는 됨
    assert (tmp_path / bad).exists()  # 이상한 파일은 건드리지 않음
    assert [f["observed_at"] for f in recent(tmp_path)["frames"]] == ["2026-11-24T05:50:00Z"]