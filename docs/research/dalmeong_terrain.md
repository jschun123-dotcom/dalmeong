# 조사 — 고요의 바다(아폴로 11호 착륙지) 실제 지형과 사진 (2026-11-19)

- 배경: `docs/decisions/004` — 무대는 고요의 바다 실제 지형. 웹 3D(Three.js)에서 발밑 수십~수백 m가 선명해야 한다.
- 겹치지 않게 한 것: 전역 달 지도(NASA CGI Moon Kit, LOLA ldem_4/16/64, LROC 이용 조건 원문)는 `dalmeong_visuals.md` 1절. 여기서는 **착륙지 주변 고해상도 자료**만 다룬다.
- 표시: `[확인]` 직접 열거나 받아 봄 / `[추론]` 판단 / `미확인`
- 받은 파일: `<임시 폴더>/mp5-data/terrain/horizons_earth_from_a11.txt` (4절 계산 결과). DTM·사진 본체는 받지 않았다(파일 크기는 HTTP HEAD와 PDS 라벨 앞부분만 읽어 확인).
- 착륙 지점 좌표: 0.6741°N, 23.4730°E (4절 계산에 쓴 값. 출처는 2차 자료 기준이라 [추론], DTM 범위·M175124932R 중심 0.63°N 23.47°E와 맞는다).

---

## 1. 고해상도 지형(DEM)

### 1-1. LROC NAC DTM "APOLLO11" — 착륙지 전용 DTM이 있다 [확인]
- 제품 페이지: https://data.lroc.im-ldi.com/lroc/view_rdr/NAC_DTM_APOLLO11 (옛 주소 wms.lroc.asu.edu에서 넘어감)
- README: `https://pds.lroc.im-ldi.com/data/LRO-L-LROC-5-RDR-V1.0/LROLRC_2001/DATA/SDP/NAC_DTM/APOLLO11/NAC_DTM_APOLLO11_README.TXT`
  (실제 파일은 `https://pds.mcp.nasa.gov/data/store/img/lunar_reconnaissance_orbiter/pds4/lroc/lro-l-lroc-5-rdr/LROLRC_2001/DATA/SDP/NAC_DTM/APOLLO11/`로 넘어간다)
- 만든 날 2012-09-17, 원본 스테레오 NAC 영상 M150361817 L/R + M150368601 L/R (2011-01-22 촬영). NASA SVS 4185(아폴로 11 착륙지 비행 영상)가 쓴 "Stereo DEM, 2012-09-17"이 이것이다 [확인].

| 항목 | 값 (README·PDS 라벨 원문) |
|---|---|
| 격자 간격 | "Post spacing in DTM is 2.0 m." / MAP_SCALE = 2.0 m/px |
| 범위 | 위도 0.3146~1.2365°N, 경도 23.3723~23.5115°E → 약 **4.2 km(동서) × 28 km(남북)** |
| 크기(픽셀) | 2111 × 13978, 32bit float (PC_REAL) |
| 투영 | EQUIRECTANGULAR, PLANETOCENTRIC, 반지름 1737.4 km |
| 정확도 | LOLA 대비 RMS 1.81 m(7개 궤도 트랙), SOCET SET 정밀도 0.77 m |
| 형식·크기 | `NAC_DTM_APOLLO11.TIF`(GeoTIFF) **112.7 MB** / `NAC_DTM_APOLLO11_E008N0234.IMG`(PDS) 112.6 MB |
| 같이 있는 것 | 음영기복 `_SHADE.TIF` 28.2 MB, 신뢰도 지도 `_CONF.IMG` 28.1 MB, 경사·컬러 음영 GeoTIFF |

- README가 경고하는 결함: 0.5~1 m 높이 차이의 "Boxes", 스테레오 모델 이음매(최대 약 1 m), 대비가 낮은 곳의 "Faceted" 보간, 노이즈. "Look at the terrain shaded relief and the confidence map to detect these before using the DTM!" → 신뢰도 지도 값 0(NoData)·1(그림자)·3(의심)·4(보간)인 곳은 쓰기 전에 확인해야 한다.
- 착륙 지점은 DTM 안에 있다. 다만 동쪽 끝까지 약 1.2 km, 서쪽 끝까지 약 3.1 km뿐이다 [추론: 경도 차 × 30.3 km/도].
- 이용 조건: LROC 제품 페이지에는 조건 문구가 없다. LROC 이용 조건(`dalmeong_visuals.md` 1-3에서 확인한 원문): "Data products available through the LROC Data Node of the PDS ... are in the public domain." 표기는 "NASA/GSFC/Arizona State University".

### 1-2. SLDEM2015 (LOLA + 가구야 TC 합본) — 넓은 주변·지평선용 [확인]
- https://pgda.gsfc.nasa.gov/products/54 / 받는 곳 http://imbrium.mit.edu/DATA/SLDEM2015/
- 512 ppd(적도에서 약 59 m/px), 60°S~60°N. TC DEM의 실제 수평 해상도는 페이지 기준 "about 60 - 100 m".
- 형식: FLOAT IMG(타일 512·256 ppd), JPEG2000(전역 512 ppd 포함).
- 이 지역 타일: `SLDEM2015_512_00N_30N_000_045_FLOAT.IMG` **1,415,577,600 바이트(약 1.35 GB)** [확인: 디렉터리 목록]. 필요한 곳은 몇 km 범위라 대부분 버린다.
- 이용 조건(원문): "If using this dataset, please cite the following paper:" Barker et al. 2016, Icarus 273, 346-355.

### 1-3. 그 외
- LOLA GDR 전역 격자(ldem_4~64)는 `dalmeong_visuals.md` 1-1·1-2. 64 ppd ≈ 474 m/px라 발밑 지형에는 너무 거칠다 [추론].
- 가구야 TC DTM 원본(약 10 m급)은 열어 보지 않음 → 미확인.

---

## 2. 실제 표면 사진(정사영상)

### 2-1. DTM과 짝인 정사영상 [확인]
| 파일 | 해상도 | 크기(픽셀) | 형식·크기 |
|---|---|---|---|
| `NAC_DTM_APOLLO11_M150361817_50CM.IMG` | 0.5 m/px | 8440 × 55908 | PDS IMG, 16bit 정수, **900 MB** |
| `NAC_DTM_APOLLO11_M150368601_50CM.IMG` | 0.5 m/px | 같음 | 900 MB |
| `NAC_DTM_APOLLO11_M150361817_2M.IMG` | 2 m/px | — | 56.3 MB |
| `NAC_DTM_APOLLO11_M150368601_2M` | 2 m/px | — | 미확인(같은 크기로 추정) |

- DTM과 같은 투영·범위라 **높이맵과 픽셀 단위로 정확히 겹친다**. README: "These orthophotos do not include scale and offset information." → 밝기 값은 직접 늘려야 한다.
- 원본 영상 M150361817L의 원래 해상도 0.477 m/px, 고도 38.7 km [확인]. 입사각(그림자 길이)은 페이지에서 못 읽음 → 미확인.

### 2-2. 착륙 흔적이 가장 잘 보이는 영상: M175124932R [확인]
- https://lroc.im-ldi.com/posts/484 ("A Stark Beauty All Its Own", 2012-03-07)
- 2011-11-05 촬영, 고도 약 24 km, **0.40 m/px**, 52,224 × 5,064 픽셀, 입사각 41°, 중심 0.63°N 23.47°E.
- 보이는 것(원문 요약): 착륙선(LM) 주변·레이저 반사경(LRRR)·지진계(PSEP)로 가는 어두운 발자국 길, Little West 크레이터로 다녀온 길, 버린 LRRR 덮개.
- 받는 곳: CDR `pds.lroc.im-ldi.com/data/LRO-L-LROC-3-CDR-V1.0/LROLRC_1009/DATA/SCI/2011309/NAC/M175124932RC.IMG`, 미리보기 피라미드 TIFF `.../EXTRAS/BROWSE/2011309/M175124932RC_pyr.tif`(손실 압축).
- 주의: CDR은 **지도 투영이 안 된** 카메라 원본 기하라 DTM에 바로 겹치지 않는다. 겹치려면 ISIS 등으로 정사보정해야 한다 [추론]. 크기도 미확인.
- 웹페이지의 특집 이미지는 "copyrighted"(교육용 허가 없이 가능, 표기 필요). PDS 원본은 public domain (`dalmeong_visuals.md` 1-3).
- 참고 영상: NASA SVS 4185 아폴로 11 착륙지 비행 영상(MP4 4K 59.7 MB ~ 360p 4 MB), 표기 "NASA's Scientific Visualization Studio" [확인 https://svs.gsfc.nasa.gov/4185].

---

## 3. 웹용으로 자르고 줄이기

### 3-1. GDAL 명령 예 [GDAL 옵션 뜻은 확인, 명령 자체는 실행 안 함 — 추론]
옵션 확인: https://gdal.org/en/stable/programs/gdal_translate.html (`-projwin` "corners given in georeferenced coordinates", `-projwin_srs` "the SRS in which to interpret the coordinates", `-scale`, `-outsize`, `-r`, `-ot`)

```bash
# 0) 정보와 높이 범위
gdalinfo -stats NAC_DTM_APOLLO11.TIF

# 1) 착륙선 중심 1 km × 1 km 자르기 (1 km ≈ 0.03298°, 반 = 0.01649°)
#    순서: 왼쪽 위 경도·위도, 오른쪽 아래 경도·위도
gdal_translate -projwin_srs "+proj=longlat +R=1737400 +no_defs" \
  -projwin 23.4565 0.6906 23.4895 0.6576 \
  NAC_DTM_APOLLO11.TIF a11_dtm_1km.tif          # 500×500 float32 ≈ 1 MB

# 2) 16bit 높이맵 PNG (min/max는 0단계 결과에서 넣고, 화면 쪽 displacementScale용으로 따로 기록)
gdal_translate -ot UInt16 -scale <min> <max> 0 65535 \
  -outsize 513 513 -r bilinear -of PNG a11_dtm_1km.tif a11_height_1km.png

# 3) 같은 범위 정사영상 0.5 m → 8bit → 2048 px
gdal_translate -projwin_srs "+proj=longlat +R=1737400 +no_defs" \
  -projwin 23.4565 0.6906 23.4895 0.6576 \
  -ot Byte -scale -outsize 2048 2048 -r lanczos \
  NAC_DTM_APOLLO11_M150361817_50CM.IMG a11_ortho_1km.png
#   그다음 JPG/WebP로 압축 (gdal_translate -of JPEG -co QUALITY=85 또는 cwebp)

# 4) DTM 가장자리 NoData 메우기(필요할 때)
gdal_fillnodata a11_dtm_1km.tif a11_dtm_1km_filled.tif
```
- PNG 드라이버 원문: "All pixel types other than 16bit unsigned will be written as eight bit." → 16bit 높이맵은 `-ot UInt16`이 꼭 필요하다 [확인 https://gdal.org/en/stable/drivers/raster/png.html].
- 513(=512+1)은 Three.js `PlaneGeometry(…, 512, 512)` 정점 수와 맞추기 위한 값 [추론].
- Three.js 텍스처 로더는 PNG를 8bit로 읽는 경우가 많아, 16bit 높이맵은 직접 디코딩하거나 빌드 때 정점 높이(float 배열·glTF)로 바꾸는 편이 확실하다 [추론, 미검증].

### 3-2. 결과 크기 예상 [추론]
| 결과물 | 픽셀 | 예상 크기 |
|---|---|---|
| 높이맵 1 km (2 m 간격) | 513² 16bit PNG | 0.3~0.6 MB |
| 높이맵 2 km × 2 km | 1025² 16bit PNG | 1~2 MB |
| 정사영상 1 km (0.5 m) | 2048² 회색 JPG/WebP | 0.8~2 MB |
| 주변 5 km 지평선용 (SLDEM 59 m) | 약 85² | 수십 KB |
- 16bit 높이 단계: 높이 범위가 30 m면 0.5 mm 간격 → 정밀도는 남는다.
- 지평선 거리: 눈높이 1.7 m에서 √(2·1737.4 km·1.7 m) ≈ **2.4 km**. 착륙선에서 DTM 동쪽 끝(1.2 km)이 지평선보다 가깝다 → 동쪽은 SLDEM 같은 거친 지형을 이어 붙이거나 안개·돔으로 가려야 한다.
- 2 m 격자는 발밑 1 m 이하(돌, 발자국) 굴곡이 없다. 가까운 질감은 0.5 m 정사영상 + 반복 디테일 텍스처·노멀맵으로 채우는 방식이 일반적 (`dalmeong_visuals.md` 1-5와 같은 결론).
- 정사영상에는 촬영 시각의 그림자가 구워져 있다. Three.js에서 태양 방향을 바꾸면 그림자가 두 겹으로 보일 수 있다.

---

## 4. 이 지역에서 본 지구

### 4-1. JPL Horizons 계산 [확인 — API로 직접 계산]
- 관측 위치: 달 표면 23.473°E, 0.6741°N (`CENTER='coord@301'`), 대상 지구(399), 2026-11-20 ~ 2027-11-20 하루 간격 366개. 결과 파일은 위 "받은 파일".

| 항목 | 값 |
|---|---|
| 고도(지평선 위 각도) | 58.0° ~ 73.7°, 평균 **65.9°** |
| 방위(북=0°, 동=90°) | 254.0° ~ 291.7°, 평균 **270.3°(정서쪽)** |
| 거리 | 355,000 ~ 405,000 km → 겉보기 지름 **약 1.8° ~ 2.1°** (보름달의 약 3.5~4배) [계산] |
| 움직임 | 뜨거나 지지 않는다. 약 한 달 주기로 위 범위 안에서 작은 고리를 그린다(칭동). 예: 11/25 방위 254° 고도 64°, 12/2 방위 278° 고도 73° |

### 4-2. 무대 구도에 주는 의미 [추론]
- **지구는 서쪽 하늘 높이(약 66°) 떠 있다.** 정면(수평)을 보는 카메라는 세로 시야 50~60°라 위쪽 끝이 약 25~30°에서 끝나므로 **지구가 화면에 안 들어온다.** 고개를 크게 들거나, 서쪽을 보며 카메라를 약 40~60° 올린 구도가 필요하다.
- 지구가 항상 거의 같은 자리에 있으므로 "고개를 들면 그 자리에 있다"(004)는 실제와 맞다. 무대의 기준 방향을 서쪽으로 잡으면 된다.
- **바다 반사 위치**: 잔잔한 수면에 비친 상은 같은 방위, 수평선 아래 같은 각도에 생긴다. 고도 66°의 지구는 수평선 아래 66°, 즉 **발 앞 약 0.8 m(서쪽)** 수면에 비친다(눈높이 1.7 m ÷ tan66°). 004의 "발 앞은 파도, 멀리 갈수록 잔잔해져 하늘이 비친다"와 맞지 않는다 — 먼 수면은 지평선 근처의 낮은 하늘(별·은하수)을 비추고, 지구 반사는 발밑 파도 쪽에 떨어진다.
- 지구의 위상은 달 표면의 낮·밤과 반대다. 이 지역이 밤일 때 지구가 밝게 차 있어(지구빛) 지면을 비춘다 — 밤 장면에서 지구가 주 광원 역할을 할 수 있다.
- 태양의 고도·방위는 이번 질문 밖이라 계산하지 않았다(같은 Horizons 방법으로 `COMMAND='10'`이면 된다).

---

## 판단 재료 요약 (판단은 사람이 함)

| 선택지 | 장점 | 단점 |
|---|---|---|
| A. LROC NAC DTM 2 m + 정사영상 0.5 m, 착륙선 중심 1~2 km 크롭 | 실제 착륙지, 높이맵·사진이 정확히 겹침, public domain, 웹 결과 수 MB | 원본 받기 1 GB 이상, DTM 결함 확인 필요, 동쪽 1.2 km에서 끝남, 구운 그림자 |
| B. A + 바깥은 SLDEM2015(59 m)로 지평선까지 | 지평선까지 실제 지형 | 타일 1.35 GB, 두 자료의 이음매 처리 |
| C. 정사영상 대신 M175124932R(0.4 m, 발자국 보임) | 발자국·착륙선 흔적이 가장 선명 | 투영 안 된 원본이라 ISIS 정사보정이 필요(난도 높음) |
| D. 지형 모양만 DTM, 질감은 반복 텍스처 | 조명 자유, 용량 작음 | "실제 사진"이라고 말하기 어렵다 |

- 지구 구도: (1) 서쪽을 보며 카메라를 올린 고정 구도 (2) 자유 시점 + 처음엔 지구 쪽을 보게 (3) 반사를 중시하면 004의 파도/잔잔함 배치를 다시 볼 필요.

범위 밖 발견: NASA SVS 4185 비행 영상이 이 DTM으로 착륙지를 3D로 렌더링한 선례다 — 발표 때 "같은 자료"라는 근거로 쓸 수 있다.

## 출처
- LROC NAC DTM APOLLO11: https://data.lroc.im-ldi.com/lroc/view_rdr/NAC_DTM_APOLLO11 , README(위 주소), PDS 라벨(HEAD·Range 요청으로 확인)
- M175124932R: https://lroc.im-ldi.com/posts/484 , https://data.lroc.im-ldi.com/lroc/view_lroc/LRO-L-LROC-2-EDR-V1.0/M175124932RE
- SLDEM2015: https://pgda.gsfc.nasa.gov/products/54 , http://imbrium.mit.edu/DATA/SLDEM2015/TILES/FLOAT_IMG/
- NASA SVS 4185: https://svs.gsfc.nasa.gov/4185
- GDAL: https://gdal.org/en/stable/programs/gdal_translate.html , https://gdal.org/en/stable/drivers/raster/png.html
- JPL Horizons API: https://ssd.jpl.nasa.gov/api/horizons.api
