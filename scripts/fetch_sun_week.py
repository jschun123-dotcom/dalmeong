"""태양 최근 약 4일·10분 칸 사진(#187 결정 018로 7일 → 4일)을 개발 서버용 폴더에 받기 (#12, 결정 016, 계약 13절).

실제 서비스는 collector(`collector/sun_image.py`)가 1시간마다 `/images/sun/`에 받는다. 이 스크립트는 같은 코드로
한 회차만 돌려 `web/public/images/sun/`에 둔다 → 개발 서버도 같은 주소(`/images/sun/recent.json`)를 읽는다.
`npm run dev`가 켜질 때 자동으로 부른다(web/tools/predev-sun.mjs). 이미 받은 사진은 건너뛰고, 처음엔 약 24MB.

실행: python scripts/fetch_sun_week.py [--budget-s 90]   (표준 라이브러리만 씀, git에는 넣지 않음)
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

from collector import sun_image  # noqa: E402

if __name__ == "__main__":
    args = sys.argv[1:]
    if "--dir" not in args:
        args = ["--dir", str(ROOT / "web" / "public" / "images" / "sun"), *args]
    try:
        code = sun_image.main(["--once", *args])
    finally:
        if "--budget-s" not in args:  # 뒤에서 이어 받기가 끝남 → 개발 서버가 다음에 켤 때 다시 받을 수 있게 잠금 풀기
            (Path(args[args.index("--dir") + 1]) / ".fetching").unlink(missing_ok=True)
    raise SystemExit(code)
