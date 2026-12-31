"""유성·번개 캐시 계약(26절, #207). 네트워크 없이 가짜 fetch로."""

import io
import json
from datetime import UTC, datetime, timedelta

import h5py
import numpy as np
import pytest

from collector import sky_lightning as sl
from collector import sky_meteors as sm

NOW = datetime(2026, 11, 22, 18, 47, tzinfo=UTC)

# ── 유성(GMN) ──
# 실제 머리글 열 이름 순서를 줄인 꼴: 이름으로 찾으므로 위치가 달라도 됨
HEAD = "#  Unique trajectory;  Beginning ;  Beginning ;  LatBeg ; +/- ; LonBeg ; +/- ; HtBeg ; LatEnd ; LonEnd ; HtEnd ; Peak ; Peak Ht"


def gmn(*rows):
    lines = ["# Summary generated on 2026-11-22", HEAD, "# units", "# ----"]
    for rid, t, lat0, lon0, h0, lat1, lon1, h1, mag in rows:
        lines.append(f"{rid}; 2461366.18; {t}; {lat0}; 0.1; {lon0}; 0.1; {h0}; {lat1}; {lon1}; {h1}; {mag}; 90.0")
    return "\n".join(lines).encode()


ROW_A = ("A", "2026-11-22 16:31:57.733017", 38.881, 130.203, 95.2, 38.802, 130.19, 84.0, -0.7)
ROW_B = ("B", "2026-11-22 10:00:00.000000", -33.5, 250.0, 110.0, -33.4, 250.1, 90.0, 1.2)


def test_parse_gmn_by_column_names():
    rows = sm.parse_gmn(gmn(ROW_A, ROW_B).decode())
    assert rows[0] == ["A", "2026-11-22T16:31:57Z", 38.881, 130.203, 95.2, 38.802, 130.19, 84.0, -0.7]
    assert rows[1][3] == -110.0 and rows[1][6] == pytest.approx(-109.9)  # 경도 250° → −110°(−180~180)


@pytest.mark.parametrize("bad", [("C", "어제", 1, 1, 90, 1, 1, 80, 0), ("D", "2026-11-22 10:00:00", 95, 1, 90, 1, 1, 80, 0),
                                 ("E", "2026-11-22 10:00:00", 1, 1, 80, 1, 1, 90, 0),  # 끝이 시작보다 높음
                                 ("F", "2026-11-22 10:00:00", "nan", 1, 90, 1, 1, 80, 0)])
def test_parse_gmn_skips_bad_rows(bad):
    assert [r[0] for r in sm.parse_gmn(gmn(ROW_A, bad).decode())] == ["A"]


def test_parse_gmn_not_gmn():
    with pytest.raises(sm.BadData):
        sm.parse_gmn("<html>maintenance</html>")


def test_meteors_merge_keep_72h_sorted(tmp_path):
    old_row = ["OLD", "2026-11-19T18:00:00Z", 1, 1, 90, 1, 1, 80, 0]  # 72시간 넘음 → 버림
    keep_row = ["K", "2026-11-21T00:00:00Z", 1, 1, 90, 1, 1, 80, 0]
    a_old = ["A", "2026-11-22T16:31:57Z", 0, 0, 90, 0, 0, 80, 5]  # 같은 id → 새 값
    (tmp_path / "meteors.json").write_text(json.dumps({"fields": sm.FIELDS, "meteors": [old_row, keep_row, a_old]}))
    assert sm.run_once(lambda url: gmn(ROW_A, ROW_B), tmp_path, NOW) == "updated"
    body = json.loads((tmp_path / "meteors.json").read_text(encoding="utf-8"))
    assert [r[0] for r in body["meteors"]] == ["K", "B", "A"]
    assert body["meteors"][2][8] == -0.7 and body["fields"] == sm.FIELDS
    assert body["license"] == "CC BY 4.0" and body["fetched_at"] == "2026-11-22T18:47:00Z"


@pytest.mark.parametrize("raw", [b"<html>down</html>", gmn()])
def test_meteors_bad_keeps_old_file(tmp_path, raw):
    (tmp_path / "meteors.json").write_bytes(b"old")
    assert sm.run_once(lambda url: raw, tmp_path, NOW) == "bad"
    assert (tmp_path / "meteors.json").read_bytes() == b"old"


# ── 번개(GLM) ──
def nc(lat, lon) -> bytes:
    buf = io.BytesIO()
    with h5py.File(buf, "w") as f:
        f["flash_lat"] = np.array(lat, dtype=np.float32)
        f["flash_lon"] = np.array(lon, dtype=np.float32)
    return buf.getvalue()


# 실제 GLM(GOES-19 LCFA)과 같은 모양: int16, _Unsigned="true", scale_factor·add_offset, _FillValue −1
GLM_SCALE = 0.00203128
LAT_OFF, LON_OFF = -66.56, -141.56


def nc_packed(lat, lon) -> bytes:
    def pack(vals, off):
        u = np.array([65535 if v is None else round((v - off) / GLM_SCALE) for v in vals], dtype=np.uint16)
        return u.view(np.int16)  # 16비트 부호 정수로 저장(큰 값은 음수로 보임)

    buf = io.BytesIO()
    with h5py.File(buf, "w") as f:
        for name, vals, off in (("flash_lat", lat, LAT_OFF), ("flash_lon", lon, LON_OFF)):
            d = f.create_dataset(name, data=pack(vals, off))
            d.attrs["_Unsigned"] = np.bytes_(b"true")
            d.attrs["scale_factor"] = np.array([GLM_SCALE], dtype=np.float32)
            d.attrs["add_offset"] = np.array([off], dtype=np.float32)
            d.attrs["_FillValue"] = np.array([-1], dtype=np.int16)
    return buf.getvalue()


def test_read_flashes_unpacks_glm_integers():
    # 10.04°N·60°W(저장값 37711 > 32767 → int16 음수), 20°S·100°W, 채움값 한 칸은 뺌
    raw = nc_packed([10.04, -20.0, None], [-60.0, -100.0, -100.0])
    assert sl.read_flashes(raw) == [[10.0, -60.0], [-20.0, -100.0]]


def key(t: datetime) -> str:
    return f"GLM-L2-LCFA/{t:%Y/%j/%H}/OR_GLM-L2-LCFA_G19_s{t:%Y%j%H%M%S}0_e{t:%Y%j%H%M%S}2_c{t:%Y%j%H%M%S}4.nc"


def s3_world(starts, flashes=None, fail_list=False):
    """starts: 버킷에 있는 20초 파일 시작 시각들."""
    calls = []

    def fetch(url):
        calls.append(url)
        if "list-type=2" in url:
            if fail_list:
                raise OSError("down")
            prefix = url.split("prefix=")[1]
            return ("<ListBucketResult>" + "".join(f"<Key>{key(t)}</Key>" for t in starts if key(t).startswith(prefix))
                    + "</ListBucketResult>").encode()
        return flashes or nc([10.0, -20.04], [-60.0, -100.06])
    return fetch, calls


def test_parse_listing_start_time():
    t = datetime(2026, 11, 22, 18, 0, 20, tzinfo=UTC)
    assert sl.parse_listing(f"<Key>{key(t)}</Key><Key>other</Key>".encode()) == {t: key(t)}


def test_read_flashes_rounded_and_checked():
    assert sl.read_flashes(nc([10.04, 95.0, -20.06], [-60.0, 0.0, -100.04])) == [[10.0, -60.0], [-20.1, -100.0]]
    with pytest.raises(sl.BadData):
        sl.read_flashes(b"not hdf5")


def test_thin_even_spacing():
    assert sl.thin(list(range(10)), 5) == [0, 2, 4, 6, 8]
    assert sl.thin([1, 2], 5) == [1, 2]


def test_lightning_fills_last_hour_one_file_per_bucket(tmp_path):
    # 18:47 → 지금 칸(18:40)은 빼고 17:40~18:30 여섯 칸, 칸마다 첫 파일(시작 20초 늦은 것도 있음)
    starts = [datetime(2026, 11, 22, 17, 40, tzinfo=UTC) + timedelta(seconds=20 * k) for k in range(3 * 66)]
    fetch, calls = s3_world(starts)
    assert sl.run_once(fetch, tmp_path, NOW) == "updated"
    body = json.loads((tmp_path / "lightning.json").read_text(encoding="utf-8"))
    assert list(body["buckets"]) == [f"2026-11-22T{h}:{m}0:00Z" for h, m in
                                     [("17", 4), ("17", 5), ("18", 0), ("18", 1), ("18", 2), ("18", 3)]]
    assert body["buckets"]["2026-11-22T18:00:00Z"] == [[10.0, -60.0], [-20.0, -100.1]]
    files = [u for u in calls if "list-type" not in u]
    assert sorted(u.rsplit('/', 1)[1] for u in files) == sorted(key(starts[i * 30]).rsplit('/', 1)[1] for i in range(6))  # 칸마다 첫 파일 하나
    calls.clear()
    assert sl.run_once(fetch, tmp_path, NOW + timedelta(minutes=2)) == "same" and calls == []  # 같은 칸 안: 채울 칸 없음 → 요청 없음


def test_lightning_keeps_60h_and_thins(tmp_path):
    old = {"2026-11-20T06:40:00Z": [[1, 1]], "2026-11-20T06:50:00Z": [[2, 2]]}  # 60시간 경계: 06:47 이후만
    (tmp_path / "lightning.json").write_text(json.dumps({"buckets": old}))
    starts = [datetime(2026, 11, 22, 18, 30, tzinfo=UTC)]
    fetch, _ = s3_world(starts, flashes=nc(list(range(80)), [0.0] * 80))
    assert sl.run_once(fetch, tmp_path, NOW) == "updated"
    b = json.loads((tmp_path / "lightning.json").read_text(encoding="utf-8"))["buckets"]
    assert list(b) == ["2026-11-20T06:50:00Z", "2026-11-22T18:30:00Z"]
    assert len(b["2026-11-22T18:30:00Z"]) == sl.PER_BUCKET


def test_lightning_list_failure_keeps_file(tmp_path):
    (tmp_path / "lightning.json").write_bytes(b"old")
    fetch, _ = s3_world([], fail_list=True)
    assert sl.run_once(fetch, tmp_path, NOW) == "bad"
    assert (tmp_path / "lightning.json").read_bytes() == b"old"
