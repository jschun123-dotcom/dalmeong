# 달멍 별 지도 재료 조사 (2단계)

- 날짜: 2026-11-19 / 역할: 조사(docs/roles/research.md) / 배경: docs/decisions/005 "별 지도"
- 표시: `[확인]` 직접 연 페이지·원문 / `[추론]` 판단·검색 요약만 / `미확인`
- 겹침: HYG가 CC BY-SA라는 것은 `dalmeong_imagery.md`에 이미 있다. 여기서는 필드와 다른 선택지를 더한다.

## 1. 별 목록 데이터

| 데이터 | 규모 | 쓸 만한 필드 | 라이선스(원문) | 근거 |
|---|---|---|---|---|
| HYG v4.4 (codeberg.org/astronexus/hyg) | 119,614개 CSV(gz). 등급 6.5 이하로 자르면 약 9천 개 [추론] | `proper`(IAU 이름), `ra`·`dec`(J2000), `mag`, `dist`(파섹, 100000 이상이면 거리 모름), `ci`(색지수→색), `spect`, `bf`·`bayer`·`con`, `hip`·`hr`, `x,y,z` | "This work is licensed under a Creative Commons Attribution-ShareAlike 4.0 International License." (v4.0 이후. 이전 판은 CC BY-SA 2.5) | [확인] https://codeberg.org/astronexus/hyg , README: https://codeberg.org/astronexus/hyg/raw/branch/main/data/hyg/README.md |
| Yale Bright Star Catalogue 5판 (VizieR V/50) | 9,110개(맨눈 별 거의 전부) | HR 번호, 좌표, Vmag, B-V, 분광형, 바이어 이름 | 페이지에 라이선스 없음. VizieR 이용 시 인용 문구 요구: "This research has made use of the VizieR catalogue access tool, CDS, Strasbourg, France (DOI: 10.26093/cds/vizier)." | [확인] https://vizier.cfa.harvard.edu/viz-bin/VizieR?-source=V/50 (필드 목록은 ReadMe 미확인) |
| Gaia (ESA) | 18억 개 이상. 밝은 별(1~3등급)은 포화로 약함 [추론] | 좌표, 등급, 시차 | "Gaia data are distributed under the CC BY-NC 3.0 IGO license." → **비영리 조건** | [확인] https://www.cosmos.esa.int/web/gaia-users/license |
| d3-celestial `stars.6.json` | 6등급까지 GeoJSON(id = HIP) | 등급, 색지수, 좌표 | 저장소 "Released under BSD License". 데이터 파일 따로의 라이선스 표기는 없음(원본 XHIP, VizieR V/137D) | [확인] https://github.com/ofrohn/d3-celestial |

- Harvard 원본 BSC 페이지(tdc-www.cfa.harvard.edu)는 인증서 오류로 2번 막혀 미확인.
- CDS VizieR 전체의 라이선스 원문(Rules of usage)도 열지 못함 → 미확인. 검색에서는 "과학적 이용" 중심이라는 요약만 봄 [추론].

## 2. 별자리 선·경계 데이터, 한국어 별자리 이름

| 데이터 | 내용 | 라이선스(원문) | 근거 |
|---|---|---|---|
| IAU 경계 (Davenhall & Leggett, VizieR VI/49) | Delporte(1930) 기반 88개 경계. B1875 원본과 J2000판 | 페이지에 라이선스 없음(VizieR 인용 관례) | [확인] https://dc.g-vo.org/rr/q/lp/custom/CDS.VizieR/VI/49 |
| Stellarium skycultures `western` | `index.json`의 `lines`: 별자리마다 HIP 번호 배열의 경로 목록. 이름은 `common_name` | "Text and data: CC BY-SA / Illustrations: Free Art License" | [확인] https://raw.githubusercontent.com/Stellarium/stellarium-skycultures/master/western/description.md , README |
| Stellarium skycultures `korean` | 천상열차분야지도 기반 전통 별자리 272개 | "GNU GPL v2.0" | [확인] .../korean/description.md |
| d3-celestial `constellations.lines.json`, `bounds.json`, `constellations.json` | 선(IAU 별자리 페이지 + 작성자 수정), 경계(VI/49), 이름 18개 언어 | 저장소 BSD. **한국어(ko) 포함** 확인. 데이터 따로의 라이선스 없음 | [확인] https://raw.githubusercontent.com/ofrohn/d3-celestial/master/readme.md |
| IAU 별자리 페이지 | 88개 이름·약자·차트 | iau.org 페이지 404, ESO 아카이브 502 → 미확인 | 미확인 |

한국어 별자리 이름 출처:
- 한국천문연구원(KASI) 천문우주지식정보: 별자리마다 한국어 이름·학명·약자·주요 별(고유명, 밝기, 색, 거리) 표가 있음. 예: 안드로메다자리 / Andromeda / And. 88개 한눈 목록 페이지는 찾지 못함. 사이트 하단 "All Rights Reserved" → 자료를 그대로 옮기기는 어렵고 이름 대조용 [확인] https://astro.kasi.re.kr/learning/pageView/5352
- 한국어 위키백과 "별자리 목록": 주소가 404로 열지 못함 → 미확인.
- Stellarium western의 한국어 번역(`po/ko.po`)은 설명문 7개만 번역돼 있고 별자리별 이름은 없음 [확인].
- [추론] 별자리 이름(예: "물병자리") 자체는 사실 정보라 짧은 대조표는 직접 만들 수 있지만, 판단은 사람이 한다.

## 3. 별 이름

| 출처 | 내용 | 라이선스·조건 | 근거 |
|---|---|---|---|
| IAU WGSN 별 이름 목록(IAU-CSN) | 2016년 첫 227개 이후 계속 추가. 표 열: 이름, Designation, HIP, Bayer, 별자리, 기원, 언어, 채택일, RA, DEC, mag. 최근 채택일 2026-10-15 | "IAU-star names are free to use." 어원 설명·이미지는 "CC BY normally, with a few exceptions that are CC0" | [확인] https://exopla.net/star-names/modern-iau-star-names (페이지가 길어 총 개수는 끝까지 못 읽음), https://en.wikipedia.org/wiki/IAU_Working_Group_on_Star_Names |
| cyschneck/iau-star-names | 위 목록을 CSV로 모은 비공식 사본, 2026-07-07 갱신 | MIT | [확인] https://github.com/cyschneck/iau-star-names |
| HYG `proper` 열 | IAU 이름 목록에서 가져온 이름 | CC BY-SA 4.0 | [확인] (1절) |
| d3-celestial `starnames.json` | 별 이름 17개 언어, 한국어 포함 | BSD(데이터 따로 표기 없음) | [확인] |

- 총 개수: 위키백과 스냅샷 기준 652개(2026-10)라는 검색 요약만 봄 → [추론].
- 한국어 별 이름: 직녀성 = 베가. 한국어 위키백과 "견우와 직녀" 문서는 알타이르가 현대에 견우성으로 잘못 알려졌고 원래 견우성은 다비흐라고 적음 (서브에이전트 확인) https://ko.wikipedia.org/wiki/견우와_직녀 . 공식 한국어 고유명 목록(예: 시리우스→천랑성)은 찾지 못함 → 미확인.

## 4. 영화·소설에 나온 실제 별·별자리 후보 20개

모두 위키백과 등 해당 페이지를 직접 열어 확인(별도 표시 제외). 작품 내용은 설정 한 줄만 적는다.

| # | 별/별자리 | 작품 | 어떻게 나오나 | 출처 | 표시 |
|---|---|---|---|---|---|
| 1 | 타우 세티 | 프로젝트 헤일메리 (소설 2021, 영화 2026) | 근처 별들 중 이 별만 미생물 영향을 안 받아 조사하러 간다 | https://en.wikipedia.org/wiki/Project_Hail_Mary | [확인] |
| 2 | 타우 세티 | 빼앗긴 자들 (르 귄, 1974) | 무대인 쌍둥이 행성이 이 별을 돈다 | https://en.wikipedia.org/wiki/The_Dispossessed | [확인] |
| 3 | 베가 | 콘택트 (소설 1985, 영화 1997) | 소수 전파 신호가 베가 쪽에서 온다 | https://en.wikipedia.org/wiki/Contact_(1997_American_film) | [확인] |
| 4 | 알파 센타우리 | 삼체 (소설 2008) | 외계 행성 트리솔라리스가 이 별 시스템을 돈다 | https://en.wikipedia.org/wiki/The_Three-Body_Problem_(novel) | [확인] |
| 5 | 알파 센타우리 A | 아바타 (2009) | 판도라의 모행성이 이 별을 돈다 | https://en.wikipedia.org/wiki/Pandora_(Avatar) | [확인] |
| 6 | 알파 센타우리 | 유랑지구 (2019) | 지구를 이 별 쪽으로 옮긴다 | https://en.wikipedia.org/wiki/The_Wandering_Earth | [확인] |
| 7 | 베텔게우스 | 은하수를 여행하는 히치하이커를 위한 안내서 (1979~) | 포드 프리펙트가 베텔게우스 근처 출신 | https://en.wikipedia.org/wiki/Ford_Prefect_(character) | [확인] |
| 8 | 카노푸스 | 듄 (소설 1965, 영화 2021·2024) | 행성 아라키스의 공식 명칭이 "Canopus III" | https://en.wikipedia.org/wiki/Arrakis | [확인] |
| 9 | 아크투루스 | 아크투루스로의 여행 (소설 1920) | 아크투루스를 도는 행성으로 간다(작품에선 쌍성) | https://en.wikipedia.org/wiki/A_Voyage_to_Arcturus | [확인] |
| 10 | 시리우스 | 미크로메가스 (볼테르, 1752) | 주인공이 시리우스 행성에서 온다 | https://en.wikipedia.org/wiki/Micromégas | [확인] |
| 11 | 시리우스 | 해리 포터 (1997~) | 시리우스 블랙의 이름이 이 별에서 옴, 검은 개로 변신 | https://en.wikipedia.org/wiki/Sirius_Black | [확인] |
| 12 | 백조자리 61 | 중력의 임무 (할 클레멘트, 1953) | 이 별의 동반 천체 관측이 무대 행성의 착상 | https://en.wikipedia.org/wiki/61_Cygni | [확인] |
| 13 | 알타이르 | 금지된 행성 (1956) | 무대가 행성 Altair IV | https://en.wikipedia.org/wiki/Forbidden_Planet | [확인](분류로 확인) |
| 14 | 에리다누스자리 40 A | 스타 트렉 (1966~) | 스팍의 고향 벌칸이 이 별을 돈다(설정집 기준) | https://en.wikipedia.org/wiki/Vulcan_(Star_Trek) | [확인] |
| 15 | 북극성 | 폴라리스 (러브크래프트, 1920) | 북극성이 화자를 지켜보는 눈처럼 그려짐 | https://en.wikipedia.org/wiki/Polaris_(short_story) | [확인] |
| 16 | 오리온자리(벨트) | 맨 인 블랙 (1997) | "Orion's Belt" 단서가 고양이 목걸이를 가리키는 말장난 | https://en.wikipedia.org/wiki/Men_in_Black_(1997_film) | [확인] |
| 17 | 백조자리(북십자) | 은하철도의 밤 (미야자와 겐지, 1934) | 은하 열차가 북십자를 지난다 | https://en.wikipedia.org/wiki/Night_on_the_Galactic_Railroad | [확인] |
| 18 | 전갈자리·남십자자리 | 은하철도의 밤 | 열차 여행 중 등장 | 위와 같음 | [확인] |
| 19 | 북두칠성(큰곰자리) | 북두의 권 (1983) | 주인공 가슴 흉터 7개가 북두칠성 모양 | https://en.wikipedia.org/wiki/Fist_of_the_North_Star | [확인] |
| 20 | 플레이아데스 | 세븐 시스터즈 시리즈 (루신다 라일리, 2014~) | 플레이아데스 신화 바탕 | https://www.panmacmillan.com/blogs/fiction/lucinda-riley-seven-sisters-characters-books-about | 신화 바탕 [확인], 자매-별 이름 대응 [추론] |
| 예비 | 88개 별자리 | 세인트 세이야 (1985) | 갑옷이 수호 별자리를 본뜸 | https://en.wikipedia.org/wiki/Saint_Seiya | [확인] |
| 예비 | 그물자리 제타 | 에이리언 (1979) | LV-426이 이 계에 있다는 설정으로 알려짐 | 페이지에서 못 찾음 | [추론] |

- 한국 작품은 찾지 못함. 견우와 직녀(베가·알타이르 설화)는 작품이 아니라 설화라 별도 분류가 필요 [추론].
- 바너드 별, 리겔, 알데바란, 안타레스는 등장 작품을 확인하지 못해 뺐음.

## 5. Three.js 별 지도·별자리 선·별 고르기 예제

| 이름 | 보여 주는 것 | 데이터 | 라이선스 | 마지막 커밋 | 근거 |
|---|---|---|---|---|---|
| three.js 공식 `webgl_interactive_raycasting_points` | Points 피킹(threshold 0.1, 약 3.8만 점) | 코드로 만든 격자 | MIT | 2026-05 | [확인] https://github.com/mrdoob/three.js/blob/dev/examples/webgl_interactive_raycasting_points.html |
| three.js 공식 `webgl_interactive_points` | 마우스 올린 점 키우기(셰이더 size 속성) | 박스 꼭짓점 | MIT | 활발 | [확인] |
| three-starmap (mathiasbno) | 맨눈 별 약 8,913개, 색지수 색, 등급 크기, 88개 별자리 선 | HYG + 별자리 선(BSC 번호) | **LICENSE 없음** → 코드 복사 불가, 방식만 참고 | 2023-09 | [확인] https://github.com/mathiasbno/three-starmap |
| astrocadre | Angular+three.js 성도: 별·라벨·별자리 선·경계·이름 검색 | 자체 변환 JSON | MIT | 2023-12 | [확인] https://github.com/atelechev/astrocadre |
| Threejs-VR-Hipparcos | 별 11.9만 개 3D·VR | HYG | MIT | 2020-07 | [확인] https://github.com/Physicslibrary/Threejs-VR-Hipparcos |
| Celestiary | three.js 우주 시뮬레이터, 별 10.6만, 별자리 89 | 명시 없음 | **LICENSE 없음** | 2026-11 | [확인] https://github.com/pablo-mayrgundter/celestiary |
| Stellarium Web Engine | WebGL 천체투영관 엔진 | Gaia 등 | **AGPL-3.0** (서버 제공해도 소스 공개 의무) | 2026-11 | [확인] https://github.com/Stellarium/stellarium-web-engine |
| d3-celestial (Three.js 아님) | 성도, 데이터 GeoJSON 형식 참고용 | 2절 | BSD-3-Clause | 2022-07 | [확인] |

Points 레이캐스트 주의점 [확인, 근거 https://threejs.org/docs/pages/Raycaster.html , https://raw.githubusercontent.com/mrdoob/three.js/dev/src/objects/Points.js]:
1. `raycaster.params.Points.threshold`는 **월드 단위**, 기본값 1. 천구 반지름에 맞춰 정해야 한다.
2. 가속 구조 없이 모든 점을 CPU에서 하나씩 검사한다. 카메라가 천구 안에 있으면 bounding sphere로 걸러지지 않으므로, 수천 개면 클릭할 때만 검사하는 편이 낫다 [추론].
3. 결과의 `index`가 별 번호, 여러 개 맞으면 `distanceToRay`가 가장 작은 것을 고른다. threshold는 객체 scale로 나뉜다.
4. 화면의 점 크기(`PointsMaterial.size`, `sizeAttenuation`)와 클릭 범위는 무관하다. 밝은 별을 크게 그려도 클릭 범위는 같다.

## 범위 밖 발견
- Gaia 데이터는 CC BY-NC(비영리)라, HYG(CC BY-SA)·Yale BSC와 조건이 다르다.

## 판단 재료 요약 (판단은 사람이)

| 선택지 | 장점 | 단점 |
|---|---|---|
| A. HYG에서 등급 6.5 이하만 잘라 씀 | 이름·거리·색지수가 한 파일에, HIP·HR 번호로 별자리 선과 연결 쉬움 | CC BY-SA 4.0: 잘라 만든 데이터 파일도 같은 조건으로 공개·출처 표기 필요 |
| B. Yale BSC(VizieR V/50) + IAU 이름 목록(free to use) | 9천 개 규모가 딱 맞음, 동일조건 의무 없음 | 거리 필드 없음(시차 별도 필요), VizieR 이용 조건 원문 미확인, 이름을 직접 합쳐야 함 |
| C. d3-celestial 데이터(BSD) 묶음 | 별·선·경계·한국어 이름이 GeoJSON으로 이미 정리됨 | 데이터 자체의 라이선스가 따로 적혀 있지 않음(원 출처 조건 불명확), 2022년 이후 갱신 없음 |
| 별자리 선: Stellarium western | HIP 번호 배열이라 붙이기 쉬움, 출처 분명 | CC BY-SA |
| 별자리 선: d3-celestial | 경계까지 함께, BSD | 위와 같은 불명확성 |
| 피킹 코드 | 공식 예제(MIT)만으로 충분 [추론] | — |

- 이야기 거리 20개는 모두 해외 작품. 한국 작품을 넣으려면 추가 조사가 필요하다.

## 확인 못 한 것
- Harvard BSC 원본 페이지(인증서 오류 2회), CDS VizieR 이용 규칙 원문, IAU 별자리 공식 페이지(404·502), 한국어 위키백과 별자리 목록(404).
- WGSN 목록의 정확한 총 개수, 한국어 고유 별 이름의 공식 목록.
