// [임시] 사진·하늘·별 메타 형식. 정식 계약(사진 메타 형식)은 이슈 H3에서 정하고 그때 이 파일을 바꾼다.
// 지금은 web 안에서만 쓴다. 서버·버킷 경로와 연결하지 않는다.

/** 지구: 저장소에 넣은 히마와리 샘플 (실시간 갱신은 A5) */
export const EARTH_SAMPLE = {
  satellite: 'Himawari-9',
  longitudeDeg: 140.7, // 정지궤도 위치(동경)
  observedAtUtc: '2026-11-18T03:00:00Z',
  source: 'JMA, NOAA/NESDIS, CSU/CIRA', // TCR 최소 크레딧 (docs/research/dalmeong_satellite_terms.md 1-3)
  provider: 'NICT himawari8.nict.go.jp (D531106, 550px 타일)',
  processed: '타일을 이어 붙이거나 JPG로 변환',
  // 사진 너비 대비 지구 원판 지름. 4d 샘플의 가로 중심선에서 잰 값: 2181px / 2200px (2d는 1091/1100)
  diskFraction: 2181 / 2200,
  preview: { url: '/samples/himawari9_20261118T0300Z_2d.jpg', px: 1100 }, // 먼저 보이는 작은 사진
  full: { url: '/samples/himawari9_20261118T0300Z_4d.jpg', px: 2200 }, // 곧 바꾸는 선명한 사진
  tiles: { grid: 8, px: 4400, url: (x, y) => `/samples/himawari9_20261118T0300Z_8d/${x}_${y}.jpg` }, // 확대용
};

/**
 * 은하수(#122): NASA SVS Deep Star Maps 2020의 은하수 층 — 은하 좌표 등장방형 360°, 가운데 = 은하 중심.
 * 밝은(Hipparcos·Tycho) 별을 뺀 판이라 별은 별 목록의 점으로 따로 찍는다(플라네타륨 방식). 별 목록에서 계산한
 * 그림이라 은하 좌표와 맞아 회전 보정이 필요 없다(확인: 같은 지도의 별 포함판 4k에서 fit_panorama.py로
 * 밝은 별 157개를 맞춰 보니 보정 회전 0.007°, 별 위치 오차 중앙값 0.03°).
 * 받는 순서(#99 ④ + #122): 첫 화면 tiny(1024) → 첫 화면 뒤 preview(4096, 면 1024) → full(8192, 면 2048).
 * 시연 화질 A(은하수 면 512)는 medium(2048) 하나. 원본·다시 만들기: web/tools/fetch_sky.mjs, make_milkyway.py
 */
export const SKY_PANORAMA = {
  tiny: '/sky/milkyway_2020_gal_1024.jpg', // 첫 화면용 약 0.08 MB
  medium: '/sky/milkyway_2020_gal_2048.jpg', // 시연 화질 A: 약 0.45 MB
  preview: { url: '/sky/milkyway_2020_gal_4096.jpg', px: 4096 }, // 2.4 MB, 큐브맵 한 면 1024
  full: { url: '/sky/milkyway_2020_gal_8192.jpg', px: 8192 }, // 7.7 MB, 큐브맵 한 면 2048
  url: '/sky/milkyway_2020_gal_8192.jpg', // demo-preset milkyUrl 호환(= full)
  correction: null, // null = 보정 없음
  intensity: 0.2, // 화면 배경 밝기 배율(main.js). JPG를 밝게(GAIN 6) 만들고 화면에서 낮춰 은은하게
  credit: 'NASA/Goddard Space Flight Center Scientific Visualization Studio. Gaia DR2: ESA/Gaia/DPAC', // SVS가 정한 크레딧 문구
  license: '공공 영역(NASA SVS)',
  licenseUrl: 'https://svs.gsfc.nasa.gov/help/',
  link: 'https://svs.gsfc.nasa.gov/4851',
  processed: 'EXR을 JPG로 바꾸고 큐브맵으로 변환·회전',
};

/** 예전 은하수(ESO 사진, 별이 구워져 있음). ?sky=eso 로 #122 전후를 비교할 때만 */
export const SKY_PANORAMA_ESO = {
  tiny: '/sky/eso0932a_1024.jpg',
  medium: '/sky/eso0932a_2048.jpg',
  preview: null,
  full: { url: '/sky/eso0932a_4096.jpg', px: 4096 },
  url: '/sky/eso0932a_4096.jpg',
  correction: 'eso', // sky.js PANORAMA_CORRECTION
  intensity: 0.5,
  credit: 'ESO/S. Brunier', // CC BY 4.0: 크레딧을 바꾸지 말고 잘 보이게
  license: 'CC BY 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by/4.0/',
  link: 'https://www.eso.org/public/images/eso0932a/',
  processed: '6000×3000 원본을 4096×2048(처음엔 1024×512, 시연 화질 A는 2048×1024)로 줄이고 큐브맵으로 변환·회전',
};

/** 돔 바깥 땅(#42): 고요의 바다 아폴로 11 착륙지 LROC NAC 높이(DTM)·정사영상. 받기·자르기는 scripts/terrain_a11.py */
export const MOON_TERRAIN = {
  label: '실제 지형(LROC), 배치는 연출',
  what: '고요의 바다 아폴로 11호 착륙지 주변 2.4 km — 높이 2 m 간격(4 m로 줄임)·사진 0.5 m(약 1.2 m로 줄임)',
  credit: 'NASA/GSFC/Arizona State University',
  license: 'public domain',
  link: 'https://data.lroc.im-ldi.com/lroc/view_rdr/NAC_DTM_APOLLO11',
  staged: '돔 바깥 땅의 위치·방향, 넓은 기울기(약 1.3 %) 빼기, 돔 가장자리 이음, 돔 안 언덕·해변은 같은 사진 질감을 접어 이어 붙임',
};

/** 별: ESA Hipparcos 주 목록 (8.0등급까지 41,057개, #122) */
export const STAR_CATALOG = {
  url: '/stars/hip_v80.json',
  credit: 'ESA', // 이용 조건: "Credit: ESA"
  name: 'Hipparcos Catalogue (ESA 1997)',
  license: 'CC BY-NC 3.0 IGO',
  licenseUrl: 'https://creativecommons.org/licenses/by-nc/3.0/igo/',
  link: 'https://www.cosmos.esa.int/web/hipparcos/catalogues',
  limitMag: 8.0,
};

/**
 * 내 별(#241, #295): 고를 수 있는 별 목록(Hipparcos 8.0등급까지 — 하늘에 그리는 별 전부, 번호·시차) + IAU 공식 별 이름 + 카드의 그 자리 실제 관측 사진(DSS2, CDS hips2fits로 그때 잘라 받음)
 */
export const MY_STAR_SOURCES = {
  list: { url: '/stars/my_stars.json', credit: 'ESA, Hipparcos Catalogue (ESA 1997)', link: 'https://www.cosmos.esa.int/web/hipparcos/catalogues', license: 'CC BY-NC 3.0 IGO', licenseUrl: 'https://creativecommons.org/licenses/by-nc/3.0/igo/' },
  names: { credit: 'IAU WGSN, IAU Catalog of Star Names', link: 'https://www.iau.org/public/themes/naming_stars/', license: 'CC BY', licenseUrl: 'https://www.pas.rochester.edu/~emamajek/WGSN/IAU-CSN.txt' },
  // #295 1차 자료 확인(11/23): STScI 'DSS … educational, and non-profit purposes … CC BY-NC-SA 4.0', 'Color DSS Images … retain the data rights of all the original plates'
  // (https://archive.stsci.edu/dss/copyright.html). CDS HiPS 기록(MocServer ID=CDS/P/DSS2/color): obs_copyright 'Digitized Sky Survey - STScI/NASA, Colored & Healpixed by CDS', hips_license ODbL-1.0
  // #295 CDS가 안 되면(11/23 404) NASA SkyView DSS2 Red: 'Data taken by ROE, AAO, and CalTech, Compression and distribution by Space Telescope Science Institute',
  // Copyright → STScI copyright.html(같은 CC BY-NC-SA 4.0) (https://skyview.gsfc.nasa.gov/current/cgi/survey.pl?survey=dss2r)
  photo2: { credit: 'DSS2 빨강(ROE·AAO·Caltech 건판, STScI — CC BY-NC-SA 4.0), NASA SkyView(GSFC HEASARC)로 잘라 받음', link: 'https://skyview.gsfc.nasa.gov/current/cgi/survey.pl?survey=dss2r', service: 'https://skyview.gsfc.nasa.gov/' },
  photo: { credit: 'DSS2 컬러(STScI/NASA, Palomar·UK Schmidt — 비영리·교육 이용, CC BY-NC-SA 4.0), 색 입히기·HiPS CDS(ODbL-1.0), CDS hips2fits로 잘라 받음', link: 'https://archive.stsci.edu/dss/copyright.html', service: 'https://alasky.cds.unistra.fr/hips-image-services/hips2fits' },
};

/**
 * DSS 사진 출처 묶음(#385): 망원 하늘 HiPS 시험판(hips.js)과 내 별 카드 사진(MY_STAR_SOURCES.photo)이 같은 DSS2라 한 곳에.
 * 조건·근거: docs/research/dss-noncommercial.md. 영어 문구는 아래 1차 자료 원문 그대로(11/26 다시 열어 옮김) — 고치지 않는다.
 * - ack: STScI 'Mission Acknowledgements' DSS 절의 출처 문단 4개("selected from the following as appropriate" — 컬러 DSS는 건판 셋을 모두 쓰므로 4개 다)
 * - holders: STScI 'DSS Copyright Holders'(건판 종류별 저작권 고지), 컬러 DSS는 "retain the data rights of all the original plates"
 * - asIs: CC BY-NC-SA 4.0 3(a)(1)(A)(iv) "a notice that refers to the disclaimer of warranties" → 5절
 */
export const DSS_CREDIT = {
  ackUrl: 'https://archive.stsci.edu/publishing/mission-acknowledgements',
  copyrightUrl: 'https://archive.stsci.edu/dss/copyright.html',
  license: { name: 'CC BY-NC-SA 4.0', url: 'https://creativecommons.org/licenses/by-nc-sa/4.0/' },
  legalUrl: 'https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode.en',
  use: '과학·교육·비영리 이용만 허락된 자료 — 달멍은 무료, 광고·결제·후원 없음',
  asIs: '권리자는 있는 그대로(as-is) 제공하며 보증하지 않음(라이선스 5절)',
  previous: 'Colored & Healpixed by CDS', // 앞선 가공(CDS가 색 입히고 HiPS로 나눔) — HiPS properties obs_copyright 원문
  holders: [
    { plates: '남반구 1993년 전(UK Schmidt)', text: 'copyright (c) 1976-1993, jointly by the UK SERC/PPARC (formerly Science and Engineering Research Council/Particle Physics and Astronomy Research Council, and currently the Science and Technology Facilities Council), and are distributed herein by agreement. All Rights Reserved. Represented by the Wide Field Astronomy Unit at the Royal Observatory Edinburgh (ROE).' },
    { plates: '남반구 1993년부터(Second Epoch Survey)', text: 'copyright (c) 1993-2004 by the Anglo-Australian Observatory Board, and are distributed herein by agreement.' },
    { plates: '북반구 POSS-II', text: 'copyright (c) 1993-2003 by the California Institute of Technology and are distributed herein by agreement.' },
    { plates: '그 밖(북반구 POSS-I/Quick-V 등)', text: 'copyright (c) 1984-2004 by the Association of Universities for Research in Astronomy, Inc.' },
  ],
  ack: [
    'The Digitized Sky Survey was produced at the Space Telescope Science Institute under U.S. Government grant NAG W–2166. The images of these surveys are based on photographic data obtained using the Oschin Schmidt Telescope on Palomar Mountain and the UK Schmidt Telescope. The plates were processed into the present compressed digital form with the permission of these institutions.',
    'The National Geographic Society – Palomar Observatory Sky Atlas (POSS-I) was made by the California Institute of Technology with grants from the National Geographic Society.',
    'The Second Palomar Observatory Sky Survey (POSS-II) was made by the California Institute of Technology with funds from the National Science Foundation, NASA, the National Geographic Society, the Sloan Foundation, the Samuel Oschin Foundation, and the Eastman Kodak Corporation. The Oschin Schmidt Telescope is operated by the California Institute of Technology and Palomar Observatory.',
    'The UK Schmidt Telescope was operated by the Royal Observatory Edinburgh, with funding from the UK Science and Engineering Research Council (later the UK Particle Physics and Astronomy Research Council), until 1988 June, and thereafter by the Anglo-Australian Observatory. The blue plates of the southern Sky Atlas and its Equatorial Extension (together known as the SERC-J), the near-IR plates (SERC-I), as well as the Equatorial Red (ER), and the Second Epoch [red] Survey (SES) were all taken with the UK Schmidt telescope at the AAO.',
  ],
};

/** 예전 별 목록(6.5등급까지 8,789개). ?sky=eso 비교용 */
export const STAR_CATALOG_V65 = { ...STAR_CATALOG, url: '/stars/hip_v65.json', limitMag: 6.5 };

/** 우주 날씨 소리(#49): Van Allen Probes EMFISIS가 녹음한 자기권 플라즈마파(코러스·휘슬러)를 들리는 소리로 옮긴 것 */
export const SPACE_SOUND = {
  chorus: { url: '/space/vap_chorus.mp3', original: 'https://www.nasa.gov/wp-content/uploads/2017/07/chorus.mp3' },
  whistler: { url: '/space/vap_whistler.mp3', original: 'https://www.nasa.gov/wp-content/uploads/2017/07/whistler.mp3' },
  credit: 'NASA/University of Iowa', // 원문 표기 "Credits: NASA/University of Iowa"
  mission: 'Van Allen Probes EMFISIS',
  link: 'https://www.nasa.gov/missions/mms/nasa-listens-in-as-electrons-whistle-while-they-work/',
  terms: 'https://www.nasa.gov/nasa-brand-center/images-and-media/', // NASA 미디어는 일반적으로 미국 저작권 대상 아님, 출처 표시
  processed: '원본 MP3 그대로, 겹쳐 이어 틀기·음량만 조절',
};

/** 예보 방송 목소리(#181, 사람 11/23): 미리 만든 AI 음성 파일 — 단계마다 하나(3개, 시각은 읽지 않음).
 *  잔잔 Aoede(밝고 부드럽게), 활동·폭풍 Umbriel(조금 차분하고 무게 있게), 활동은 1.1배로 빠르게 고친 파일. 파일이 없거나 못 틀면 브라우저 음성 */
export const WEATHER_VOICE_FILES = {
  base: '/voice/', // web/public/voice/<calm|active|storm>.mp3
  credit: 'AI 음성(Google Gemini TTS, 잔잔 Aoede / 활동·폭풍 Umbriel)',
  model: 'gemini-3.8-flash-lite-tts',
  terms: 'https://aistudio.google.com/docs/terms', // 생성물 소유 주장 없음(docs/research/dalmeong_tts.md)
};

/** CME(#49): SOHO LASCO C2 코로나그래프, 2024-05-09 10:00 UT — 2024년 5월 G5 폭풍 무렵(활동 영역 3664에서 CME가 잇달아 나가던 날, 사진 속 왼쪽 밝은 덩어리가 CME 중 하나인지는 [미확인]) */
export const LASCO_CME = {
  url: '/space/lasco_c2_20240509T1000Z_1024.jpg',
  observedAtUtc: '2024-05-09T10:00:00Z',
  original: 'https://soho.nascom.nasa.gov/data/REPROCESSING/Completed/2024/c2/20240509/20240509_1000_c2_1024.jpg',
  credit: 'SOHO (ESA & NASA)', // 이용 조건: 교육·비상업 이용은 허락 없이, 출처 표시("SOHO (ESA & NASA)"도 허용)
  terms: 'https://soho.nascom.nasa.gov/data/summary/copyright.html',
  processed: '원본 1024px를 JPEG 85로 다시 저장, 가림판 안쪽·모서리·시각 글자는 화면에서 가림, 밝기만 써서 흰빛으로',
};

/**
 * 행성 사진 지도(#179): 등장방형(경도 360° × 위도 180°), 망원으로 그 행성 근처를 볼 때 처음 받음. 금성은 보이는 빛에서 무늬가 거의 없어 단색(지도 없음).
 * 원본·처리: docs/research/dalmeong_sky_photos.md
 */
export const PLANET_MAPS = {
  mercury: { url: '/planets/mercury_1024.jpg', credit: 'NASA/JHUAPL/CIW MESSENGER MDIS, 모자이크 PDS/Applied Coherent Technology (USGS)', license: '공공 영역', licenseUrl: 'https://commons.wikimedia.org/wiki/Category:MESSENGER_images', link: 'https://astrogeology.usgs.gov/search/map/mercury_messenger_mdis_basemap_bdr_mosaic_global_166m' },
  mars: { url: '/planets/mars_1024.jpg', credit: 'NASA/JPL/USGS Viking MDIM2.1', license: '공공 영역', licenseUrl: 'https://www.usgs.gov/information-policies-and-instructions/copyrights-and-credits', link: 'https://astrogeology.usgs.gov/search/map/mars_viking_mdim21_clrmosaic_global_232m' },
  jupiter: { url: '/planets/jupiter_1024.jpg', credit: 'NASA/JPL/Space Science Institute (Cassini, PIA07782, 2000년)', license: '공공 영역', licenseUrl: 'https://www.jpl.nasa.gov/jpl-image-use-policy/', link: 'https://science.nasa.gov/photojournal/cassinis-best-maps-of-jupiter-cylindrical-map' },
  saturn: { url: '/planets/saturn_1024.jpg', credit: 'NASA/JPL-Caltech/SSI (Cassini ISS 전구 지도 2011-08-11, Li et al. 2023, 관측 없는 띠는 위아래 값으로 메움)', license: '공공 영역(NASA PDS)', licenseUrl: 'https://www.jpl.nasa.gov/jpl-image-use-policy/', link: 'https://pds-atmospheres.nmsu.edu/data_and_services/atmospheres_data/Cassini/sat_global_map.html' },
};

/**
 * 카드에만 쓰는 행성 사진(#249 Codex 7b15c13 ①): 천왕성·해왕성은 보이는 빛에서 무늬가 거의 없어 행성 원반은 단색으로 그리고,
 * 정보 카드에는 보이저 2호가 가까이서 찍은 실제 사진을 보여 줌. 512px로 줄임
 */
export const PLANET_CARD_PHOTOS = {
  uranus: { url: '/planets/uranus_card_512.jpg', credit: 'NASA/JPL-Caltech (보이저 2호, 1986년, PIA18182)', license: '공공 영역', licenseUrl: 'https://www.jpl.nasa.gov/jpl-image-use-policy/', link: 'https://images.nasa.gov/details/PIA18182' },
  neptune: { url: '/planets/neptune_card_512.jpg', credit: 'NASA/JPL (보이저 2호, 1989년, PIA01492 — 대비·푸른빛이 강조된 사진, 실제 색은 천왕성처럼 옅은 청록에 가까움)', license: '공공 영역', licenseUrl: 'https://www.jpl.nasa.gov/jpl-image-use-policy/', link: 'https://images.nasa.gov/details/PIA01492' },
};

/**
 * 하늘 명소 사진(#179): 실제 망원경 사진. fovDeg = 사진의 실제 시야(가로, 세로 °), center = 사진 가운데(적경·적위 °), 북쪽 위·동쪽 왼쪽
 * (북쪽 기울기 2° 안은 무시). floor = 사진 바탕 하늘빛(빼서 하늘이 밝아지지 않게), gain = 밝기. 망원으로 그 근처를 볼 때 처음 받음
 */
const BY4 = { license: 'CC BY 4.0', licenseUrl: 'https://creativecommons.org/licenses/by/4.0/' };
export const SKY_LANDMARK_PHOTOS = {
  m31: { url: '/landmarks/m31_1024.jpg', fovDeg: [6.03, 3.9], gain: 0.5, center: [10.7525, 41.2597], credit: 'ESA/Hubble & Digitized Sky Survey 2. Acknowledgment: Davide De Martin (ESA/Hubble)', link: 'https://esahubble.org/images/heic1112f/', ...BY4 },
  m42: { url: '/landmarks/m42_1024.jpg', fovDeg: [0.59, 0.57], center: [83.8221, -5.3911], credit: 'ESO/Igor Chekalin', link: 'https://www.eso.org/public/images/eso1103a/', ...BY4 },
  m45: { url: '/landmarks/m45_1024.jpg', fovDeg: [1.36, 0.98], center: [56.7125, 24.0667], credit: 'NASA, ESA, AURA/Caltech, Palomar Observatory', link: 'https://commons.wikimedia.org/wiki/File:Pleiades_large.jpg', license: '공공 영역', licenseUrl: 'https://commons.wikimedia.org/wiki/File:Pleiades_large.jpg' },
  m13: { url: '/landmarks/m13_1024.jpg', fovDeg: [0.5, 0.5], center: [250.4208, 36.46], credit: 'ESA/Hubble, Digitized Sky Survey 2. Acknowledgement: D. De Martin', link: 'https://esahubble.org/images/heic2108b/', ...BY4 },
  lmc: { url: '/landmarks/lmc_1024.jpg', fovDeg: [12, 9], center: [81.3625, -69.5667], credit: 'Zdeněk Bardon/ESO', link: 'https://www.eso.org/public/images/magellan-ch17-bardon-cc/', ...BY4 },
  smc: { url: '/landmarks/smc_1024.jpg', fovDeg: [3.71, 3.86], center: [14.9167, -72.5811], credit: 'ESA/Hubble and Digitized Sky Survey 2. Acknowledgement: Davide De Martin', link: 'https://esahubble.org/images/heic0603d/', ...BY4 },
};
