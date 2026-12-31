# HiPS 하늘 지도로 망원 확대 사진 (#242 조사)
**정하려는 것**: 망원으로 당길 때 DSS2 컬러 HiPS 타일을 브라우저가 거울 서버에서 직접 받아 붙이는 방식이 가능한가(조건·계산·부담)
**볼 범위**: IVOA HiPS 1.0 표준, CDS MocServer·CDS 홈 거울 목록, STScI DSS 이용 조건, 거울 서버 응답 머리글(요청 몇 번), HEALPix 자바스크립트 구현 상위 3개 · 조사일 2026-11-25

## 답 (결론 3줄)
1. **됨**: DSS2 컬러 타일은 거울 5곳에서 받아지고, 모두 `Access-Control-Allow-Origin: *` — 브라우저가 직접 받아 붙일 수 있음 [확인]. CDS 본 서버 타일·hips2fits는 지금도 404(사이버 보안 사고) [확인].
2. **조건**: 비영리·교육 이용 허용(DSS, CC BY-NC-SA 4.0) + 출처 표기, 거울은 `unclonable`이라 **통째 복사(우리 버킷) 금지·볼 때만 받기**, 표준이 클라이언트 캐시를 강하게 권장 [확인]. 요청 수 한도는 1차 자료에 없음(미확인).
3. **부담**: 화면 픽셀에 맞춰 단계를 고르면 어느 배율이든 화면당 타일 약 6~24장(장당 평균 약 67 KB, 약 0.4~1.6 MB) [추론]. 가장 깊은 단계(9)가 또렷한 한계는 **약 ×190**(세로 1080픽셀), 그 위 ×400까지는 같은 타일을 늘려 봄 [추론].

## 찾은 것
| # | 항목 | 내용 | 표시 | 출처 |
|---|---|---|---|---|
| 1 | 거울 목록 찾는 공식 방법 | CDS MocServer 기록에 `hips_service_url`·`_1`~`_5`와 각 `hips_status`: alasky(master clonableOnce), alaskybis(mirror clonableOnce), casda.csiro.au, irsa.ipac.caltech.edu, skies.esac.esa.int, stpubdata.s3(MAST) — 거울 넷은 `public mirror unclonable`. MocServer 자체는 오늘 응답함(200) | [확인] | `https://alasky.cds.unistra.fr/MocServer/query?ID=CDS/P/DSS2/color&get=record` (11/25 요청 1번) |
| 2 | CDS가 알리는 대체 서버 | CDS 홈 "HiPS surveys — Links to alternative servers": DSS 컬러는 skies.esac.esa.int, stpubdata.s3(MAST), casda.csiro.au, hips.china-vo.org, healpix.ias.u-psud.fr. 홈 공지(11/18) "cybersecurity incident … Aladin image surveys … degraded" | [확인] | https://cds.unistra.fr/ (11/25) |
| 3 | 거울 응답 (타일 `Norder3/Dir0/Npix300.jpg`) | ESA·CASDA·IRSA·MAST S3·u-psud 모두 200 image/jpeg 33,396 B(같은 파일), 모두 `Access-Control-Allow-Origin: *`. CASDA만 `Cache-Control: public, max-age=14400`, u-psud는 ETag·Last-Modified. alasky 타일 404, alaskybis 접속 안 됨 | [확인] | 각 서버 HEAD 1번씩 (11/25) |
| 4 | 타일 사양 | `hips_order = 9`, `hips_tile_width = 512`, `hips_tile_format = jpeg`, `hips_frame = equatorial`, `hips_pixel_scale = 2.236E-4`(도 = 0.80″) | [확인] | `https://healpix.ias.u-psud.fr/CDS_P_DSS2_color/properties` (11/25). MocServer 기록은 `hips_pixel_scale = 0.229`로 다름 — 단위 설명 없음(미확인), 계산(Norder 18 픽셀 = 0.805″)은 거울 값과 맞음 |
| 5 | `hips_status` 뜻 | 형식 "(private/public) (master/mirror/partial) (clonable/unclonable/clonableOnce)". 거울 절: 복사는 "`hips_status = clonable`"일 때만, 복사본은 "`mirror`"로 표시하고 "If the hips_status was originally clonableOnce it must replace it by unclonable to avoid a new copy from this mirror". 즉 `unclonable` = **그 서버에서 HiPS를 복사해 가지 말 것**(보기·받기는 됨) | [확인] | IVOA HiPS 1.0 REC 4.4.1·거울 절, https://www.ivoa.net/documents/HiPS/20170519/REC-HIPS-1.0-20170519.doc |
| 6 | 요청 예절 | "In the case of remote HiPS access, it is strongly recommended that the client implement a cache mechanism to minimize load on the HiPS servers." 요청 수 한도·자동 접근 규칙은 표준·CDS 법적 고지·STScI 페이지 어디에도 없음 | [확인] / 한도는 미확인 | HiPS 1.0 원격 접근 절; https://cds.unistra.fr/legals/ ; 거울 서버별 이용 조건 페이지는 안 찾아봄 |
| 7 | 이용 조건 | DSS: "may be used freely for all scientific, educational, and non-profit purposes including … software applications, and websites", "CC BY-NC-SA 4.0", "forbids the for-profit use". 컬러 DSS도 원 건판 권리 유지. CDS: 데이터는 "must be cited … at least … CDS/Aladin". MocServer `hips_license = ODbL-1.0`, `obs_copyright = Digitized Sky Survey - STScI/NASA, Colored & Healpixed by CDS` | [확인] | http://archive.stsci.edu/dss/copyright.html ; https://cds.unistra.fr/legals/ ; #1 |
| 8 | 타일 번호 | NESTED만("HiPS must use the NESTED numbering scheme only"), 경로 `NorderK/DirD/NpixN.jpg`, "D=(N/10000)*10000 (integer division)", 자식 = N·4 ~ N·4+3, 512 타일 = HEALPix 9단계 아래 셀 묶음, JPEG는 "top->down" 줄 순서, `equatorial` = ICRS | [확인] | HiPS 1.0 4.1·4.2.1·4.4.1 |
| 9 | 적경·적위 → Npix 계산식 | 표준은 HEALPix 논문(Górski 외 2005, ApJ 622, 759)을 참조. 구면 → NESTED 번호 식은 그 논문 | [확인](참조 관계) / 식 자체는 논문을 이번에 안 엶 | HiPS 1.0 참고문헌 |
| 10 | 타일 안 픽셀 방향 (x,y ↔ 하위 셀) | 표준 본문에 식 없음(그림 4만). Aladin Lite 소스가 기준 구현이지만 이번에 해당 줄을 못 읽음 | 미확인 | HiPS 1.0 4.2.1; https://github.com/cds-astro/aladin-lite |
| 11 | JS 구현 후보 | ① `@hscmap/healpix` 1.4.12 **MIT**, healpy와 대조 테스트, NESTED·RING·꼭짓점, **norder ≤ 15 한계** ② `aladin-lite` 3.9.4 **LGPL-3.0**(HiPS 보기 전체, Rust/WASM — 우리 three.js 하늘과 겹침) ③ `healpix`(substack) BSD 1.0.0 / `healpixjs` 이중 라이선스(상업 구분) | [확인] (npm·GitHub 라이선스 표기) | `npm view`, `gh api repos/...` (11/25) |
| 12 | 망원 배율 범위 | 망원 = 시야 10° 미만, 최대 기본 시야의 1/400. 기본 세로 시야는 가로 75°에서 화면비로(16:9면 약 46.7° → ×400 = 0.117°) | [확인](코드) / 46.7°는 [추론] 계산 | web/src/look.js `fovMinDeg`·`teleMaxZoom`, main.js `verticalFovDeg(H_FOV_DEG)`, sea-waves.js `hFovDeg: 75` |
| 13 | 지금 별 카드 사진 | CDS hips2fits 256×256·0.25° → 실패하면 SkyView DSS2 Red(흑백) | [확인](코드) | web/src/my-star.js `hipsPhotoUrl`·`skyViewPhotoUrl` |

## 배율별 단계·타일 수 (계산, [추론])
식: 타일 각 θ_K = √(4π/(12·4^K)) = 58.6°/2^K, 타일 픽셀 = θ_K/512. 단계 K = 타일 픽셀 ≤ 화면 픽셀(시야/세로 1080)이 되는 가장 작은 K(최대 9). 화면당 타일 ≈ ⌈시야·16/9 / θ_K + 1⌉ × ⌈시야/θ_K + 1⌉. 장당 크기 = `hips_estsize`(281,238,744 KB) ÷ `hips_nb_tiles`(4,194,301) ≈ 67 KB 평균(받아 본 한 장은 33 KB).

| 시야 | 배율(16:9) | 단계 K | 타일 한 변 | 타일 픽셀 | 화면 픽셀 | 화면당 타일 | 받는 양 |
|---|---|---|---|---|---|---|---|
| 10° | ×4.7 | 4 | 3.7° | 25.8″ | 33.3″ | ~24 | ~1.6 MB |
| 5° | ×9 | 5 | 1.8° | 12.9″ | 16.7″ | ~24 | ~1.6 MB |
| 2° | ×23 | 6 | 55′ | 6.4″ | 6.7″ | ~20 | ~1.3 MB |
| 1° | ×47 | 7 | 27′ | 3.2″ | 3.3″ | ~20 | ~1.3 MB |
| 0.5° | ×93 | 8 | 14′ | 1.6″ | 1.7″ | ~20 | ~1.3 MB |
| 0.24° | ×193 | 9 | 6.9′ | 0.81″ | 0.80″ | ~20 | ~1.3 MB |
| 0.117° | ×400 | 9 | 6.9′ | 0.81″ | 0.39″ | ~9 | ~0.6 MB |
- 지금 은하수 8192 판은 픽셀 약 158″ → 망원 구간(10° 미만) 전체에서 HiPS가 더 또렷함.
- GPU: 512² RGBA 한 장 ≈ 1 MB → 화면 24장 + 바로 앞 단계 남김 = 약 50 MB 이하. 저사양 fps 영향은 재 봐야 앎(측정 필요).
- 당기는 동안(시야가 바뀌는 중)에는 받지 않고 멈춘 뒤 받으면, 한 사람이 망원 한 번 쓸 때 몇 MB 수준.

## 내 별 카드 사진을 같은 타일로 (④)
- 카드 256픽셀·0.25° = 3.5″/픽셀 → K=7(3.2″) 타일이면 충분, 별이 타일 경계에 있으면 최대 4장(약 270 KB) [추론].
- 타일은 HEALPix 마름모 모양·기울기라 **정사각형 카드로 다시 그리기(재투영)** 가 필요 — 카드 픽셀마다 적경·적위 → K+9 = 16단계 번호가 필요한데 `@hscmap/healpix`는 15까지 [확인 #11] → K=6(6.4″, 약 1.8배 늘림)으로 쓰거나 논문 식을 직접 구현 [추론].
- 가능은 하나 카드 쪽이 하늘보다 손이 더 감 → 하늘 시험판 뒤 다음 이슈로.

## 안 될 때 대안 (⑤, 결정 018)
- 거울이 모두 막히거나 fps가 목표(낮음 30fps) 아래면: HiPS 없이 지금 사진(은하수 8192·명소 사진)이 또렷한 배율까지만 확대 — #244 `zoom-limit.js` 방식 그대로.
- HiPS를 켜도 ×190 위는 사진이 늘어나 보임 → 하늘 바탕만 보는 곳은 ×190에서 멈추고, 행성(×400 필요, Q130)은 그대로 두는 안. 사람 결정 필요 없음(사진이 또렷한 배율까지라는 018과 같음) [추론].

## 시험판 범위 제안 (`?hips=1`일 때만)
- 망원 구간(시야 10° 미만)에서만, 단계 K는 위 식, 시점이 약 0.5초 멈춘 뒤 받기, 동시 요청 4개 이하
- 거울 순서 고정 목록(ESA → CASDA → IRSA → MAST S3 → u-psud), 실패하면 다음, 다 실패하면 지금 하늘 그대로
- 메모리 캐시(약 64장) + 브라우저 HTTP 캐시, 새 타일은 1~2초에 걸쳐 서서히(힐링 원칙)
- 출처 패널에 "DSS2 컬러(STScI/NASA, CDS HiPS) · 받은 서버 이름" + **라이선스 이름과 링크**(CC BY-NC-SA 4.0, https://creativecommons.org/licenses/by-nc-sa/4.0/) + **가공 표시**("하늘 구에 다시 펴서 붙임(재투영), 밝기 조정") — CC BY-NC-SA가 요구하는 표시(라이선스 고지·변경 사실)
- 먼저 할 일: 타일 안 픽셀 방향(#10 미확인)을 **밝은 별 몇 개의 Hipparcos 위치와 타일 속 별 위치 대조 테스트**로 확인한 뒤 화면 붙이기
- 측정: 이 PC '낮음'에서 망원 ×50·×190 fps 전·후(mp5-measure)

## 결정에 쓰려면
- 더 확인할 것: 타일 안 픽셀 방향(Aladin Lite 소스 또는 대조 테스트), 거울 서버별 이용 조건 페이지(ESA·CASDA·IRSA·MAST), HEALPix 논문 식
- 측정: 시험판 fps·받는 양(실측)
- 큰 변경 해당 여부: 가입 없는 공개 서버를 브라우저가 읽기만 → 새 서비스 가입·비용 아님 [추론], 지금도 CDS·SkyView를 같은 방식으로 씀
- 새 이슈 후보: ① `?hips=1` 망원 하늘 타일 시험판 ② 내 별 카드 사진을 거울 타일(컬러)로 ③ HiPS 켰을 때 하늘 바탕 확대 한계 ×190
