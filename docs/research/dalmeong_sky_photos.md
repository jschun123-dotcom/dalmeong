# 행성 지도·하늘 명소 사진 출처 (#179) — 2026-11-21 수집(mp5-max 하위 에이전트)

쓰는 곳: web/public/planets·landmarks, 메타는 web/src/sources.js(PLANET_MAPS·SKY_LANDMARK_PHOTOS). 북쪽 기울기 2° 안(M31 1.9°·SMC 1.8°·M13 1.2°)은 화면에서 무시.

표시: [확인] 원 페이지·API 메타데이터를 직접 열어 봄 / [추론] 계산·관찰로 추정 / 미확인.
라이선스 공통 근거:
- ESA/Hubble: https://esahubble.org/copyright/ — "Creative Commons Attribution 4.0 International license … reproduced without fee provided they are clearly and visibly credited." [확인]
- ESO: https://www.eso.org/public/copyright/ — 같은 CC BY 4.0 문구 [확인]
- NASA/USGS/PDS 자료: 미국 정부 저작물(퍼블릭 도메인). Commons 메타데이터 "Public domain" [확인]
- 모든 처리는 macOS `sips` 또는 Pillow(Lanczos 축소, JPEG q85). 크기·자르기 외 색 보정은 하지 않음(토성 예외 아래).

## A. 행성 지도 (등장방형 2:1, 1024×512)

### mercury_1024.jpg — 수성
| 항목 | 내용 |
|---|---|
| 원본 페이지 | https://commons.wikimedia.org/wiki/File:Mercury_MESSENGER_MDIS_Basemap_BDR_Mosaic_Global_32ppd.jpg (원출처 USGS: https://astrogeology.usgs.gov/search/map/Mercury/Messenger/Global/Mercury_MESSENGER_MDIS_Basemap_BDR_Mosaic_Global_166m) [확인] |
| 받은 파일 | https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c8/Mercury_MESSENGER_MDIS_Basemap_BDR_Mosaic_Global_32ppd.jpg/3840px-Mercury_MESSENGER_MDIS_Basemap_BDR_Mosaic_Global_32ppd.jpg (Commons 축소본 3840×1920) |
| 크레딧 | NASA / Johns Hopkins University Applied Physics Laboratory / Carnegie Institution of Washington, MESSENGER MDIS; mosaic: PDS / Applied Coherent Technology Corp., via USGS Astrogeology (Commons 작성자란: "Planetary Data System, Applied Coherent Technology Corporation" [확인]; NASA/JHUAPL/CIW 표기는 관례 [추론]) |
| 라이선스 | Public domain (AttributionRequired: false) [확인] |
| 원본 크기 → 최종 | 11520×5760 [확인] → 1024×512 (회색조 1채널 JPEG) |
| 내용·처리 | 750 nm 단색 반사율 모자이크(BDR) — 실제 수성의 회색에 가까움. 3색(MD3Color)·강조색은 사람 눈 색이 아니어서 고르지 않음 [확인: Commons 설명]. 경도 중앙 0°, 왼쪽 −180°E → 오른쪽 +180°E [추론: 칼로리스 분지가 약 157°E·34°N 자리에 보임]. 극 가장자리에 줄무늬 약간 있음. |

### mars_1024.jpg — 화성
| 항목 | 내용 |
|---|---|
| 원본 페이지 | https://commons.wikimedia.org/wiki/File:Mars_Viking_MDIM21_ClrMosaic_1km.jpg (원출처 USGS: https://astrogeology.usgs.gov/search/details/Mars/Viking/MDIM21/Mars_Viking_MDIM21_ClrMosaic_global_232m/cub) [확인] |
| 받은 파일 | https://thumb.wikimedia.org/wikipedia/commons/thumb/1/1f/Mars_Viking_MDIM21_ClrMosaic_1km.jpg/3840px-Mars_Viking_MDIM21_ClrMosaic_1km.jpg |
| 크레딧 | NASA / JPL / USGS (Viking MDIM 2.1 colorized mosaic, NASA Ames) [확인] |
| 라이선스 | Public domain [확인] |
| 원본 크기 → 최종 | 21339×10670 [확인] → 1024×512 |
| 내용·처리 | 바이킹 컬러 모자이크를 흑백 MDIM 2.1 위에 입힌 것(색은 바이킹 궤도선 컬러, "근사 실제색") [확인: 설명]. 경도 중앙 0°, −180→+180°E [추론: 매리너스 협곡 위치]. 축소만. |

### jupiter_1024.jpg — 목성
| 항목 | 내용 |
|---|---|
| 원본 페이지 | https://science.nasa.gov/photojournal/cassinis-best-maps-of-jupiter-cylindrical-map (구 https://photojournal.jpl.nasa.gov/catalog/PIA07782) [확인], Commons: https://commons.wikimedia.org/wiki/File:Jupiter_Cylindrical_Map_-_Dec_2000_PIA07782.jpg [확인] |
| 받은 파일 | https://upload.wikimedia.org/wikipedia/commons/1/1e/Jupiter_Cylindrical_Map_-_Dec_2000_PIA07782.jpg |
| 크레딧 | NASA/JPL/Space Science Institute [확인] |
| 라이선스 | Public domain [확인: Commons]; NASA 페이지에는 별도 문구 없음 |
| 원본 크기 → 최종 | 3601×1801 [확인] → 1024×512 |
| 내용·처리 | 2000-12-11~12 카시니 협각 카메라 컬러 지도, 행성중심 위도·경도 등간격 원통 도법 [확인]. 극 부근 위아래 끝은 회색으로 채워진 띠(관측 없음). 경도 방향·시작점은 미확인. 축소만. |

### saturn_1024.jpg — 토성 (주의: 보간 포함)
| 항목 | 내용 |
|---|---|
| 원본 페이지 | https://pds-atmospheres.nmsu.edu/data_and_services/atmospheres_data/Cassini/sat_global_map.html [확인] (번들: https://atmos.nmsu.edu/PDS/data/PDS4/co_iss_global-maps/) |
| 받은 파일 | https://atmos.nmsu.edu/PDS/data/PDS4/co_iss_global-maps/data_derived/Cassini_ISS_RGB_Saturn_global_color_map_original.fits (+ 라벨 .xml) |
| 크레딧 | NASA/JPL-Caltech/Space Science Institute (Cassini ISS); 지도: Li, West, Jiang, Knowles (2023), Cassini ISS Global Maps of Jupiter and Saturn Bundle, NASA PDS, doi:10.17189/rkkb-6y30 [확인: 인용 문구] |
| 라이선스 | NASA PDS 자료 — 퍼블릭 도메인 [추론: NASA 자료, 페이지는 JPL image policy로 연결만 함] |
| 원본 크기 → 최종 | 3601×1801×3밴드 float [확인: FITS 헤더] → 1024×512 |
| 내용·처리 | 2011-08-11 카시니 RGB 필터 컬러 지도, Equirectangular, 행성중심 위도, 서경 360°(왼쪽)→0°(오른쪽) [확인: 라벨·헤더]. 값(0~255)을 그대로 8비트로 씀(색 늘이기 없음). **관측 없는 띠를 위도 방향 선형 보간으로 채움**: 남위 약 5~17°(고리 그림자), 적도 ±0.5°, 남위 79°~남극, 북위 82°~북극(가장자리 값 연장) — 행마다 50% 넘게 빈 곳 기준 [확인: 처리 스크립트 출력]. 보간한 곳은 실제 사진이 아님(극 부근 세로 줄무늬가 그 흔적). 북위 약 30~35°의 소용돌이 띠는 2010~11년 대폭풍(Great White Spot) 흔적이라 평소 토성 모습과 다름 [추론]. 남북 방향은 브라우즈 그림과 고리 그림자(태양이 북위 10.7°라 그림자는 남반구) 위치로 맞춤 [확인/추론]. |
| 다른 후보 | Hubble OPAL 2019 컬러 지도(https://archive.stsci.edu/hlsps/opal/cycle26/saturn/, 1800×900)는 위도 −8°~+90°만 있어 탈락 [확인] |

## B. 심우주 사진 (긴 변 1024)

모두 동쪽이 왼쪽(하늘을 올려다본 방향)이라고 가정 — 출처 페이지는 북쪽 각도만 줌 [추론].

| 파일 | 원본 페이지 [확인] | 받은 파일 | 크레딧(그대로 표기) | 라이선스 | 원본 → 최종 px | 최종 시야(가로×세로) | 방향 | 중심 | 처리 |
|---|---|---|---|---|---|---|---|---|---|
| m31_1024.jpg | https://esahubble.org/images/heic1112f/ | https://cdn.esahubble.org/archives/images/publicationjpg/heic1112f.jpg | ESA/Hubble & Digitized Sky Survey 2. Acknowledgment: Davide De Martin (ESA/Hubble) [확인] | CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ [확인] | 21299×13775(원본) / 4000×2587(받은 것) → 1024×662 | 6.03°×3.90° (361.93′×234.08′) [확인] | 북쪽이 수직에서 왼쪽으로 1.9° [확인] | RA 0h43m00.6s, Dec +41°15′35″ (M31 핵에서 약 3′) [확인] | 축소만 |
| m42_1024.jpg | https://www.eso.org/public/images/eso1103a/ | https://cdn.eso.org/images/screen/eso1103a.jpg | ESO/Igor Chekalin [확인] | CC BY 4.0 [확인: ESO 저작권 페이지 / 이 이미지 개별 표기는 추론] | 8948×8597(원본) / 1280×1230(받은 것) → 1024×984 | 0.59°×0.57° (35.49′×34.10′) [확인] | 북쪽 위(0.0°) [확인] | RA 5h35m17.3s, Dec −5°23′28″ = 트라페지움 [확인] | 축소만. **주의**: 밝은 중심부(M42+M43)만 담김. 1° 전체 DSS 사진(eso1304c)은 M42가 위쪽 끝에 잘려 탈락 [확인] |
| m45_1024.jpg | https://commons.wikimedia.org/wiki/File:Pleiades_large.jpg (원출처 HubbleSite STScI-2004-20) [확인] | https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4e/Pleiades_large.jpg/3840px-Pleiades_large.jpg | NASA, ESA, AURA/Caltech, Palomar Observatory [확인] | Public domain [확인: Commons] | 4877×3515 → 1024×738 | 약 1.36°×0.98° (81.7′×58.8′) [추론: 알키오네–엘렉트라–아틀라스 별 위치로 축척 계산] | 북쪽 위, 동쪽 왼쪽 [추론: 같은 계산] | 약 RA 3h46m51s, Dec +24°04′ [추론] | 축소만. 페이지에 시야 표기 없음. 성단 전체(~2°)보다 좁아 주요 7별 중심부 |
| lmc_1024.jpg | https://www.eso.org/public/images/magellan-ch17-bardon-cc/ | https://cdn.eso.org/images/large/magellan-ch17-bardon-cc.jpg | Zdeněk Bardon/ESO [확인] | CC BY 4.0 [확인: ESO 저작권 페이지 / 이 이미지 개별은 추론("-cc" 표시)] | 2848×1881 → 1024×768 | 12.0°×9.0° [추론: 원본 1387.68′×916.51′[확인]에서 잘라 계산] | 북쪽 위(원본 "북쪽이 오른쪽으로 64°"[확인]를 반시계 64° 돌려 맞춤) [추론] | 원본 중심 RA 5h25m27s, Dec −69°34′ [확인] 그대로 | 64° 회전 후 가운데 12°×9° 자르기, 축소. 같은 시리즈 DSS2(eso1021c·heic1011c)는 3~4°로 LMC 일부만이라 탈락, 전체 사진 eso1021d는 글자 주석이 있어 탈락 |
| smc_1024.jpg | https://esahubble.org/images/heic0603d/ | https://cdn.esahubble.org/archives/images/publicationjpg/heic0603d.jpg | ESA/Hubble and Digitized Sky Survey 2. Acknowledgement: Davide De Martin [확인] | CC BY 4.0 [확인] | 13096×13616(원본) / 3847×4000(받은 것) → 985×1024 | 3.71°×3.86° (222.60′×231.44′) [확인] | 원본은 남쪽이 위(북쪽이 왼쪽으로 178.2°)[확인] → 180° 돌려 북쪽이 오른쪽으로 1.8° [추론] | RA 0h59m40s, Dec −72°34′52″ [확인] | 180° 회전, 축소. SMC 전체(~5°×3°) 중 날개 끝 일부 잘릴 수 있음 |
| m13_1024.jpg | https://esahubble.org/images/heic2108b/ | https://cdn.esahubble.org/archives/images/large/heic2108b.jpg | ESA/Hubble, Digitized Sky Survey 2. Acknowledgement: D. De Martin [확인] | CC BY 4.0 [확인] | 10141×10824 → 가운데 1778×1778 자르기 → 1024×1024 | 0.50°×0.50° (30′×30′) [추론: 원본 171.07′×182.59′[확인]에서 계산] | 북쪽이 왼쪽으로 1.2° [확인] | M13 중심 RA 16h41m41s, Dec +36°27.6′ [추론: 원본 중심 16h41m42.9s +36°26′58″[확인]에서 위치 보정] | 자르기·축소. 원본 페이지 설명문에 "M3"라는 오타가 있으나 좌표는 M13 [확인] |

## 확인 못 한 것
- 목성 지도의 경도 시작점·방향 (미확인).
- 토성 보간 부분은 실제 관측이 아님 — 앱에서 "보간" 표기 필요 여부는 사람이 정할 일.
- 동쪽-왼쪽(뒤집힘 없음) 가정은 각 페이지에 명시 없음 [추론].
- M42는 요청한 ~1° 전체가 아니라 0.59° 중심부.
