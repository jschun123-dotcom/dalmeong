"""기반 묶음의 원자료를 받는다 (커밋하지 않음). 받은 파일마다 sha256을 sources.json에 남긴다.

사용: uv run --group train python -m training.fetch_base incoming/base_raw

- 태양풍: AMDA HAPI `omni-hour-all` (CDAWeb OMNI2_H0_MRG1HR 시간값), 1995~2025 한 해씩
  열 순서: 시각, |B|(F), Bx·By·Bz(GSE), 밀도, 속도, Kp 코드
  (NASA SPDF는 euclid에서 연결 거부라 AMDA를 쓴다, 스파이크 REPORT §1)
- Kp: GFZ `Kp_ap_since_1932.txt` (CC BY 4.0, Matzka et al. 2021). 매일 갱신되므로 이 파일 해시는 받을 때마다 다르다.
  묶음의 식별값은 원자료 해시가 아니라 만든 묶음 파일의 해시(base_manifest.json)다.
"""
import hashlib
import json
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

AMDA = ("https://amda.irap.omp.eu/service/hapi/data?id=omni-hour-all"
        "&time.min={y}-01-01T00:00:00Z&time.max={y1}-01-01T00:00:00Z"
        "&parameters=omni_imf_mag,omni_imf,omni_sw_n,omni_sw_v,omni_kp")
GFZ = "https://kp.gfz.de/app/files/Kp_ap_since_1932.txt"
YEARS = range(1995, 2026)
UA = "mp5-training/0.1 (research use)"


def sha256(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def get(url: str, dest: Path) -> dict:
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=120) as r:
        data = r.read()
    if not data or data.lstrip()[:1] == b"{":  # HAPI 오류는 JSON으로 온다
        raise RuntimeError(f"빈 응답 또는 오류 응답: {url}\n{data[:300]!r}")
    dest.write_bytes(data)
    return {"file": dest.name, "url": url, "bytes": len(data), "sha256": sha256(dest)}


def main(out: str) -> None:
    outd = Path(out)
    outd.mkdir(parents=True, exist_ok=True)
    sources = []
    for y in YEARS:
        sources.append(get(AMDA.format(y=y, y1=y + 1), outd / f"omni_hour_{y}.csv"))
        print(sources[-1]["file"], sources[-1]["bytes"], flush=True)
        time.sleep(1)  # 공용 서버에 연달아 몰아치지 않게
    sources.append(get(GFZ, outd / "Kp_ap_since_1932.txt"))
    print(sources[-1]["file"], sources[-1]["bytes"])
    meta = {"fetched_at": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"), "sources": sources}
    (outd / "sources.json").write_text(json.dumps(meta, indent=1, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main(sys.argv[1])
