"""측정 스택용 사진 목록·사진 만들기 (#332 검토 반영). 검사 러너의 측정 스택에는 수집기가 받은 사진이 없어
사진 목록이 404였다 → 화면이 받는 사진 전송 부하가 빠졌다. 계약 모양 그대로 목록을 만들고, 사진 파일은 저장소의 실제 사진을 복사한다.
    uv run python -m scripts.load.fake_photos <나갈 폴더>   → <폴더>/earth/recent.json … (deploy/load_stack.sh가 images 볼륨에 복사)

| 목록 (계약) | 칸 | 장 수 | 파일 내용(크기 대신) |
|---|---|---|---|
| /images/earth/recent.json (10절) | 10분, 24시간 | 145 | web/public/samples/himawari9_…_2d.jpg (1100 px, 약 0.33 MB) |
| /images/earth/global/recent.json (20-1) | 1시간, 4일 | 97 | web/public/earth/base/blue-marble-01.jpg (2048×1024, 약 0.2 MB) |
| /images/sun/recent.json (13·20-2) | 10분, 4일 | 577 | web/public/sun/aia0193_…_512.jpg (512 px, 약 0.05 MB — 실제 1024 원본보다 작음) |
"""
from __future__ import annotations

import json
import shutil
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PUB = ROOT / "web" / "public"
MIN = 60


def _iso(t: int) -> str:
    return time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(t))


def _stamp(t: int) -> str:
    return time.strftime("%Y%m%dT%H%M%SZ", time.gmtime(t))


def frame_times(now: int, step_min: int, hours: int, lag_min: int) -> list[int]:
    """지금 − lag(수집 지연)을 step 칸으로 내린 시각이 마지막, 그보다 hours시간 전(포함)까지 오래된 순"""
    step = step_min * MIN
    last = (now - lag_min * MIN) // step * step
    n = hours * 60 // step_min
    return [last - k * step for k in range(n, -1, -1)]


LISTS = {
    # 폴더: (칸 분, 시간, 수집 지연 분, 복사할 실제 사진, 목록 머리)
    "earth": (10, 24, 40, PUB / "samples" / "himawari9_20261118T0300Z_2d.jpg",
              {"schema": 1, "satellite": "Himawari-9", "product": "True Color Reproduction", "window_hours": 24,
               "width": 1100, "height": 1100, "credit": "JMA, NOAA/NESDIS, CSU/CIRA", "note": "load test copy"}),
    "earth/global": (60, 96, 40, PUB / "earth" / "base" / "blue-marble-01.jpg",
                     {"schema": 1, "product": "NOAA GMGSI longwave infrared", "window_hours": 96, "interval_minutes": 60,
                      "width": 2048, "height": 1024, "note": "load test copy"}),
    "sun": (10, 96, 20, PUB / "sun" / "aia0193_20261119T012853Z_512.jpg",
            {"schema": 1, "instrument": "SDO/AIA", "note": "load test copy"}),
}


def make(out: Path, now: int | None = None, copy=shutil.copyfile) -> dict[str, int]:
    """out 아래에 목록·사진을 만든다 → 목록마다 장 수. copy(원본, 대상): 시험에서는 작은 파일로 바꿔 씀(실제는 약 100 MB)"""
    now = int(time.time()) if now is None else now
    counts = {}
    for folder, (step, hours, lag, src, head) in LISTS.items():
        d = out / folder
        d.mkdir(parents=True, exist_ok=True)
        frames = []
        for t in frame_times(now, step, hours, lag):
            name = f"{_stamp(t)}.jpg"
            copy(src, d / name)
            frames.append({"observed_at": _iso(t), "image": f"/images/{folder}/{name}"})
        (d / "recent.json").write_text(json.dumps({**head, "generated_at": _iso(now), "frames": frames}), encoding="utf-8")
        counts[folder] = len(frames)
    return counts


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit("사용: python -m scripts.load.fake_photos <나갈 폴더>")
    print(make(Path(sys.argv[1])))
