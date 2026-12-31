# collector

관측·정답 수집, 3시간마다 예보 발행, 위성 사진 받기 (ARCHITECTURE 3절).

서버에서는 collector 컨테이너 하나(`python -m collector.loop`)가 **두 스레드**로 돈다: 관측·예보 5분 바퀴와, 일정이 된 사진을 받는 5분 바퀴. 서로 따로라 사진 서버가 느려도 관측·예보 주기가 밀리지 않고, 한쪽이 실패해도 다른 쪽은 계속 돈다(Q101). 사진 일정:
지구 실사·적외선 10분, 태양 10분(한 번에 최대 120초, 처음 4일치는 다음 바퀴에 이어서), 전 지구 구름 20분(한 번에 최대 100초, 처음 4일치 97장은 여러 바퀴에 나눠). 사진은 DB와 따로 돌아 DB가 안 돼도 계속 받는다(#21).
폴더는 compose의 `EARTH_IMAGE_DIR`·`SUN_IMAGE_DIR`(images 볼륨, caddy가 `/images/`로 줌).

## 지구 사진 캐시 (`earth_image.py`, #21 · 계약 `docs/contracts-1A.md` 6절)

- 10분마다 NICT 히마와리 최신 관측 시각을 보고, 새것이면 2d 타일 4장을 붙여 `<관측시각>.jpg`(1100×1100, JPEG 품질 95·색 4:4:4, 계약 18절)로 저장한 뒤 `latest.json`을 바꾼다.
- 24시간 지난 사진은 지우되, `latest.json`이 가리키는 사진은 남긴다. 받기에 실패하면 기존 사진·`latest.json`을 그대로 둔다.
- 매 회차 끝(정리 다음)에 `recent.json`을 바꾼다: 최근 24시간 매시 정각 사진 + 지금 사진, 최대 25장, 오래된 순(계약 10절). 지구 타임랩스(#43)가 읽는다.
- 적외선 구름(`earth_ir.py`, 계약 11절, 결정 016): 같은 회차에 NICT 히마와리 밴드 13(10.4 µm) 타일의 투명도를 1100×1100 흑백 JPEG로 붙여 `ir/<관측시각>.jpg`에 두고, 24시간 지난 것은 지우며(가장 최근 1장은 남김) `ir/recent.json`(최근 24시간 전부, 10분 간격)을 바꾼다. 지구 타임랩스가 구름만 흐르게 겹친다.
- 따로 실행(개발용): `EARTH_IMAGE_DIR=/images/earth uv run python -m collector.earth_image` (기본 폴더 `/images/earth`, caddy가 `/images/earth/`로 준다)
- 테스트: `uv run pytest collector` (네트워크 없이 샘플 응답으로)

## 태양 사진 약 4일·10분 캐시 (`sun_image.py`, #12 · 계약 13절·20절 · 결정 016 → 결정 018)

- 10분마다 SDO AIA 193Å browse 1024px 사진을 받아 `<관측시각>.jpg`로 두고, 최근 4일의 10분 칸(±5분)마다 가까운 사진 + 지금 사진(최대 577장, 약 76MB)만 남긴다. 날짜 목록(하루 약 1.6MB)은 오늘 + 덜 찬 날만, 덜 찬 지난 날은 6시간에 한 번(`list_checked.json`). 매 회차 끝에 `recent.json`을 바꾼다. 태양 타임랩스가 읽는다.
- 따로 실행(개발용): `SUN_IMAGE_DIR=/images/sun uv run python -m collector.sun_image` (한 번만: `--once`, 시간 제한: `--budget-s 30`). 서버에서는 위 collector.loop가 부른다.
- 개발 PC: `cd web && npm run dev`가 켜기 전에 `scripts/fetch_sun_week.py`로 한 번 받는다(`web/public/images/sun/`, git 제외). 건너뛰기 `DALMEONG_SKIP_SUN_FETCH=1`.
- 테스트: `uv run pytest collector` (네트워크 없이 흉내 낸 SDO 목록으로)

## 전 지구 구름 약 4일 캐시 (`earth_global.py`, #187 · 계약 20절 · 결정 018)

- 달에서 보면 지구가 23.93시간에 한 번 자전해 모든 경도가 보이므로, 히마와리 한 면이 아니라 NOAA GMGSI(정지궤도 5대 합성) **장파 적외선 전 지구 지도**를 매시 받는다(공개 S3 `noaa-gmgsi-pds`, 계정 없음, 관측 뒤 약 35~40분).
- 원본(netCDF4, 약 7 MB, 메르카토르 간격 ±72.7°)을 2048×1024 **등장방형** 흑백 JPEG(약 275 KB)로 바꿔 `<관측시각>.jpg`로 두고 최근 4일(97칸)을 남긴다. 값은 원본 그대로(밝을수록 차가움), ±72.7° 밖·품질 표시가 0이 아닌 칸은 0. 매 회차 끝에 `global/recent.json`을 바꾼다.
- 용량: 이미지 볼륨에 약 27 MB(+ 태양 약 76 MB). 처음 4일치 받기 약 0.7 GB(한 번), 그 뒤 하루 약 170 MB.
- 바탕 지도(Blue Marble 2004년 월별 12장·Black Marble 2016)는 수집기가 아니라 저장소 정적 파일 `web/public/earth/base/`(`python scripts/fetch_earth_base.py`로 한 번).

## 임시 수집기 자료 옮기기 (`obs/import_bundle.py`, #128 — 한 번 쓰는 도구)

- euclid `~/mp5-collect`(11/19~)의 태양풍·Kp 원본을 `scripts/collect_bundle.sh`가 묶어 사전 릴리스(`data-…`)로 올리고, `collect-import` 워크플로(main 대상 수동 실행, self-hosted)가 collector 이미지로 한 번 넣는다.
- 읽기는 정식 수집기와 같은 함수. 이미 DB에 있는 분은 건너뛰고(겹친 분은 값이 같은지 세어 표로), 정답은 덮어쓰지 않고 이력(`source_ref = euclid:<경로>`). 형식 오류 파일만 건너뛰고 종료 코드 1. 다시 돌려도 늘지 않음.
- 따로 실행(개발용): `uv run python -m collector.obs.import_bundle <풀어 둔 폴더> <sqlite 경로>`
