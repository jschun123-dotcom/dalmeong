# 조사 12 — 달멍 위성 지구 사진 이용 조건 (2026-11-19)

- 조사 세션: EUCLID. 읽고 정리만 했으며, 판단은 사람이 한다.
- 근거: 서브에이전트 두 개(Himawari / GK-2A)가 WebFetch로 직접 연 페이지의 원문만 인용했다.
  - **[검색]**: 검색 결과 요약에서만 본 내용이다.
  - **미확인**: 열어 본 페이지에서 확인하지 못한 내용이다.
  - **(추론)**: 조사자의 판단이다.
- 앞선 조사: `dalmeong_imagery.md` 1-1, 1-3절(엔드포인트, 해상도, 실측 지연).
- 전제: 비상업 개인 학습 프로젝트다. 서버가 10분마다 한 장을 받아 캐시하고, 크기를 바꿔 3D 구에 입힌다. 출처와 촬영 시각을 화면에 표시한다.

---

## 1. 일본 Himawari-9 (JMA / NICT)

### 1-1. JMA MSC 웹사이트 이용 약관
- 약관: https://www.data.jma.go.jp/mscweb/en/general/note.html (TCR 페이지가 링크하는 약관)
- 재사용과 가공이 허용된다: "may be freely used, copied, publicly transmitted, translated or otherwise modified on condition that the user complies"
- 상업 이용도 허용된다: "Commercial use of Content is also permitted."
- 출처 표기는 의무다: "The user must cite the source when using the Content."
  - 표기 예: "Source: Meteorological Satellite Center of JMA website (URL of relevant page)"
- 가공했으면 그 사실을 적어야 한다: "If you have edited the Content for use, you must include a statement expressing that the Content has been edited"
  - 예: `Based on "Chart/picture names" (Japan Meteorological Agency) (URL…)`
- 일본 정부가 만든 것처럼 보이게 하면 안 된다: "may be misconstrued as having been created by the Government of Japan"
- 그 밖의 제한
  - "The use of Content may be restricted by the Meteorological Service Act"
  - 로고는 이 약관 대상이 아니다.
  - 제3자 권리는 이용자가 처리해야 한다.
- 본청 약관(https://www.jma.go.jp/jma/en/copyright.html)은 "Public Data License (Version 1.0)"을 기준으로 하고, 가공 표시 조항은 위와 같다.
- 자동·주기적 접근과 호출 제한에 대한 조항: 없음 / 미확인

### 1-2. NICT 실시간 웹 (himawari8.nict.go.jp)
- himawari8.nict.go.jp, `/ja/himawari8-image.htm`, himawari.asia
  - 모두 JS로 그려지는 페이지라 일반 가져오기 본문에 약관·크레딧·접근 제한 문구가 없었다.
  - **NICT 자체의 이용·인용 조건, 크레딧 문구, 자동 다운로드 허용 여부, 호출 제한은 모두 미확인이다.**
- `https://himawari8.nict.go.jp/robots.txt`는 **HTTP 404**로, 파일이 없다.
- NICT 테스트베드 소개(https://testbed.nict.go.jp/dccs/)
  - 지연: "日本域は15分以内、全球は30分以内"
  - 이용 정책은 "時空間データGISプラットフォーム利用規約"을 보라고만 되어 있다. 규약 본문은 열지 못했다(미확인).
  - [검색] 이 규약에 편집·가공 사실을 명기하라는 조항이 있다고 한다.
- JMA 배포기관 안내(https://www.data.jma.go.jp/sat_info/himawari/orgnization.html)
  - NICT를 4개 배포 기관의 하나로 적고 있다.
  - "この４機関から入手されたデータ及びそれを加工して得られたプロダクトについては営利目的の利用を原則として禁じます。"
    - 영리 목적이면 気象業務支援センター(JMBSC)에서 받으라고 안내한다.
    - 달멍은 비영리라 이 금지에 해당하지 않는다(추론).
  - 謝辞 요청: "研究成果などを公開される際には、謝辞の記載をお願いします。"

### 1-3. True Color Reproduction(TCR) 출처 표기
- 확인한 페이지: https://www.data.jma.go.jp/mscweb/data/himawari/ , https://www.jma.go.jp/jma/jma-eng/satellite/introduction/TCR.html
- "All usage of True Color Reproduction (TCR) imagery provided here is subject to the Terms of Use for the MSC/JMA website."
- 원칙적으로 다음 세 가지를 함께 적는다: "The content of 1), 2) and 3) below should also be included with any usage of such TCR imagery."
  - 1) 기술 설명(CIRA 소프트웨어를 썼다는 내용)
  - 2) 감사 문구
  - 3) 참고문헌 2편: Miller et al. (2016) BAMS doi:10.1175/BAMS-D-15-00154.1, Murata et al. (2018) JMSJ doi:10.2151/jmsj.2018-049
- 세 가지를 다 적기 어려우면 최소 표기가 있다: "In cases where the inclusion of 1), 2) and 3) above is impractical, the following three organization names … should be listed as a minimum."
  - **JMA, NOAA/NESDIS, CSU/CIRA**

### 1-4. 다른 공식 경로
- NOAA AWS 오픈데이터(https://registry.opendata.aws/noaa-himawari/)
  - 버킷: `noaa-himawari9`, 전구 "10 minutes for Full Disk"
  - 조건: "NOAA and JMA request attribution for the use or dissemination of unaltered data." / "not permissible to state or imply endorsement by or affiliation with NOAA or JMA."
  - L1b 밴드 데이터라서 트루컬러 이미지는 직접 합성해야 한다.
- JMBSC(영리용)와 JAXA P-Tree(등록 후 FTP)는 JMA 안내 페이지에만 나온다. 각 사이트는 열지 않았다(미확인).

---

## 2. 한국 천리안 2A호 GK-2A (NMSC)

### 2-1. 공공누리 유형
- 저작권 정책: https://nmsc.kma.go.kr/homepage/html/base/cmm/selectPage.do?page=static.etc.copyrightProtectionPolicy
  - 제1유형 문구: "자유이용이 가능한 자료는 '공공저작물 자유이용허락 표시 기준(공공누리, KOGL) 제1유형'을 부착하여 개방하고 있으므로"
  - 다른 유형도 있다: "공공누리 제1유형 외, 제2유형, 제3유형, 제4유형이 부착된 자료는 해당 유형의 이용 제한사항을 확인하여"
  - 출처 표시 의무: "자유이용의 경우, 이용자께서는 반드시 저작물의 출처를 구체적으로 표시하여야 합니다."
  - 센터가 권리를 전부 갖지 않은 자료: "무단 변경, 복재ㆍ배포ㆍ개작 등의 이용은 금지되며"
  - 링크를 걸면 이 정책 페이지에도 링크하라는 요청이 있다(페이지 요약으로 확인).
- 영상 뷰어 페이지(`.../satellite/viewer/selectSatViewer.do?dataType=operSat`)
  - 하단에 "OPEN 공공누리 공공저작물 자유이용허락" 마크가 있지만 **몇 유형인지는 적혀 있지 않다.**
  - 같은 곳에 "COPYRIGHT © NMSC ALL RIGHTS RESERVED."도 있다.
  - → **위성영상의 공공누리 유형: 미확인.**
- NMSC가 정한 출처 문구 예시와 이용약관 페이지: 찾지 못함(미확인).

### 2-2. 자동 수집과 재배포
- `https://nmsc.kma.go.kr/robots.txt`는 NMSC 오류 페이지("에러가 발생하였습니다.")를 돌려준다. 확인 불가.
- 자동 수집을 다룬 문구는 이메일 주소 수집 거부("본사이트에 게시된 이메일 주소가 자동 수집되는 것을 거부하며")뿐이다. 웹 크롤링 전반을 금지하는 문구는 없다.
- 뷰어가 쓰는 비공식 엔드포인트(`selectSatViewer.do`)에 대한 언급은 없다. 호출 제한: 미확인.

### 2-3. 공식 API·오픈데이터 경로
- **공공데이터포털 "기상청_위성영상 조회서비스"**: https://www.data.go.kr/data/15058167/openapi.do
  - 조건: "이용허락범위 제한 없음", 무료. 메타데이터 페이지(https://www.data.go.kr/biz/dcat/metadata/15058167.do)의 dct:rights도 같다.
  - 파라미터: `sat=G2`, `data=rgbt`(트루컬러), `area=fd`(전구), `time=YYYYMMDD`, `dataType=JSON|XML`
  - 응답: 이미지가 아니라 이미지 파일명 배열(`satImgC-file`), 시각은 UTC. 갱신은 "실시간".
  - 트래픽 제한과 해상도: 미확인
  - 인증키가 필요하다는 것은 [검색]으로만 확인했다.
  - 파일명이 가리키는 이미지 주소의 형식은 실제 호출로 확인해야 한다(미확인).
- **기상청 API허브**: https://apihub.kma.go.kr/
  - "위성" 메뉴가 있다. 회원가입이 필요하고, "연락처를 등록하지 않으면 API 이용이 불가능합니다."라는 안내가 있다.
  - 위성 API 목록은 WebFetch로 내용을 가져오지 못했다.
  - `sat_file_list.php?help=1`은 HTTP 401을 돌려준다. 인증키가 필요한 것으로 보인다(추론).
  - 엔드포인트 이름(`sat_file_list.php`, `sat_file_down2.php`)은 제3자 라이브러리 문서에서만 봤고 공식 명세는 아니다.
  - 호출 한도와 라이선스: 미확인
- [검색] NMSC 구 Open API가 API허브로 옮겨지고 있다.
- [검색] 기상자료개방포털에서 NetCDF를 대용량 신청해 FTP로 받는 경로가 있다.

---

## 3. 가공(크기 조정, 3D 구에 입히기) 허용 여부

| 원천 | 가공 | 근거 | 조건 |
|---|---|---|---|
| JMA/MSC (TCR) | **허용** | "otherwise modified" | 출처 표기 + 가공 사실 명기 + TCR 최소 크레딧 |
| NICT 실시간 웹 | 미확인 | NICT 규약 본문을 열지 못함 | 가공 프로덕트도 영리 이용 금지 (JMA 안내) |
| NOAA AWS Himawari | 허용으로 보임(추론) | 출처 표기 요청은 "unaltered data"에 대한 것 | 보증·제휴를 암시하지 않을 것 |
| NMSC 웹 영상 | 유형에 따라 다름, 미확인 | 공공누리 1·2유형은 변경 가능, 3·4유형은 "형식의 변경"도 금지 (https://www.kogl.or.kr/info/license.do) | 영상의 유형부터 확인해야 함 |
| data.go.kr 위성영상 API | 제한 문구 없음 | "이용허락범위 제한 없음" | 출처 표시 (추론) |

- Himawari 화면 표기 예(추론): `Himawari-9 True Color Reproduction: JMA, NOAA/NESDIS, CSU/CIRA — Source: JMA MSC (URL), image via NICT; resized and mapped onto a 3D globe`
- GK-2A 화면 표기 예(추론, NMSC가 지정한 문구 아님): `출처: 기상청 국가기상위성센터(천리안위성 2A호), 관측 시각 UTC/KST, 크기 조정·구면 매핑`

---

## 4. 판단 재료 표

| 항목 | Himawari-9 (NICT 웹) | GK-2A (data.go.kr API → NMSC 이미지) |
|---|---|---|
| 이용 조건 문서 | JMA/MSC 약관 확인(가공·상업 허용). NICT 자체 조건 미확인 | NMSC: 제1유형이라고만 함, 영상 유형 미확인. data.go.kr: "제한 없음" |
| 출처 표기 | JMA, NOAA/NESDIS, CSU/CIRA + 가공 명기 | "구체적" 출처 표시. 정해진 문구 없음 |
| 공식 경로 | 없음. NICT 이미지 주소는 공개되어 있지만 API 문서를 못 찾음. AWS는 L1b라 직접 합성해야 함 | **있음**: data.go.kr API(파일명 목록), API허브(인증키) |
| 인증 | 필요 없음 | 인증키 필요([검색], API허브는 401 실측) |
| 해상도 | 550px 타일(그보다 큰 해상도는 미확인) | PNG 1375×1409 (조사 7) |
| 지연 | 실측 약 14~18분, NICT 표기 "30분 이내" | 실측 약 14분 (조사 7) |
| 덮는 지역 | 동아시아·오세아니아·서태평양 | 동아시아 |
| robots.txt | 404(없음) | 오류 페이지(확인 불가) |
| 호출 제한 | 미확인 | 미확인 |
| 위험 | NICT 조건 미확인. 비공식 경로라 예고 없이 바뀔 수 있음 | 영상 공공누리 유형 미확인. API 응답이 파일명뿐이라 이미지 주소 확인이 필요함. 키 발급 절차 |

## 5. 남은 확인 (사람 판단용)
- NICT 時空間データGISプラットフォーム利用規約 본문 (문의처 tb-info@ml.nict.go.jp는 [검색])
- NMSC 위성영상의 공공누리 유형 (NMSC 문의)
- data.go.kr API에 실제 키로 호출: 응답 파일명 → 이미지 URL, 트래픽 한도
