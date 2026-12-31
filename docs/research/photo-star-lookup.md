# 망원 사진 속 별 묻는 곳 (#391)

**정하려는 것**: `?hips=1` 망원 사진 속 별(그린 별 목록에 없는 별)을 누르면 번호·밝기(등급)·거리를 보여 주려고, 브라우저가 직접 물을 바깥 천문 목록을 고름.
조사 2026-11-27(mp5-extra, kit:research 순서). 1차 자료와 직접 요청한 결과만 [확인]. 요청은 조사 전체에서 15번 남짓(일반 클라이언트 이름). **법률 자문 아님.**

## 결론 3줄
1. **묻는 곳은 됨**: CDS VizieR 거울(CfA, `vizier.cfa.harvard.edu`)에 Gaia DR3(I/355/gaiadr3)와 Bailer-Jones 거리(I/352/gedr3dis)를 **한 번의 원뿔 검색**으로 물으면 약 2초에 번호·G등급·시차·거리(pc)가 옴, `Access-Control-Allow-Origin: *`, 가입·키 없음 [확인].
2. **멈춘 이유**: 거리를 주는 목록은 Gaia(와 Gaia 시차로 만든 Bailer-Jones)뿐인데, **Gaia 자료는 CC BY-NC 3.0 IGO(상업 이용 금지)** [확인]. 맡긴 지시의 "이용 조건이 상업을 막으면 구현하지 말고 멈춤"에 해당 → 구현하지 않음.
3. **참고**: 같은 조건(CC BY-NC 3.0 IGO, ESA)이 이미 화면의 별 전부(Hipparcos)에 걸려 있고, `?hips=1` 사진(DSS2)은 CC BY-NC-SA 4.0 → 이 기능이 **새로 더하는 제한은 없음** [추론: 두 라이선스 문구 비교]. 사람 11/25 결정("후원 안 받음, 붙이기 전에 권리자에 문의")과 같은 묶음으로 둘 수 있는지가 정할 것.

## 확인한 것
| # | 내용 | 표시 | 출처 |
|---|---|---|---|
| 1 | CDS 본 VizieR(`vizier.cds.unistra.fr/viz-bin/asu-tsv`)는 **404 "Page unavailable — CDS"**(11/18 사이버 보안 사고 공지와 같은 쪽) | [확인] (11/27 00:18 KST 요청 1번) | 직접 요청 |
| 2 | CfA 거울 `vizier.cfa.harvard.edu`: 200, `Content-Type: text/tab-separated-values`, `Access-Control-Allow-Origin: *`, 응답 약 2.3초 | [확인] (요청 4번) | 직접 요청 |
| 3 | 다른 거울: idia.ac.za 200·CORS `*`이지만 15초 / nao.ac.jp·iucaa.in·china-vo.org 15초 안에 응답 없음 / inasan.ru 연결 실패 | [확인] (각 1번) | 직접 요청 |
| 4 | 한 요청에 두 목록: `-source=I/355/gaiadr3 I/352/gedr3dis`, `-c=<ra> <dec>`, `-c.rs=<초>`, `-out=Source,Gmag,Plx,e_Plx,rgeo`, `-out.add=_r`, `-sort=_r` → 표 둘(같은 `Source` 번호로 잇기) | [확인] | 직접 요청 |
| 5 | 칸 뜻(응답 머리글 원문): `Source` "Unique source identifier (source_id)", `Gmag` "G-band mean magnitude (phot_g_mean_mag)", `Plx` "Parallax" (mas), `Dist` "Distance from GSP-Phot … (distance_gspphot)" (pc), `rgeo` "Median of the geometric distance posterior (r_med_geo)" (pc), I/352 `Source` "identical to the Gaia-EDR3 source_id" | [확인] | 응답 `#Column` 줄 |
| 6 | 좌표 기준: "ICRS, at Epoch=J2016.0" — DSS 사진은 1975~1999년 건판이라 고유운동이 큰 별은 조금 어긋날 수 있음 | [확인] / 어긋남 크기 미확인 | 응답 머리글, `docs/real-vs-staged.md` 3절 |
| 7 | 여러 개: 은하 중심 쪽(270°, −25°) 반지름 15″에 Gaia 별 21개(G 14.8~21.1), 시차 없는 별·**음수 시차**도 있음, Bailer-Jones 거리는 시차가 있는 별만 | [확인] | 직접 요청 |
| 8 | 빈 칸: 플레이아데스 근처(56.75°, 24.12°) 10″ 안 별 하나(G 20.97)는 시차·거리 없음 | [확인] | 직접 요청 |
| 9 | CDS 약관: 쓰기 무료·가입 없음, **자료마다 그 자료의 라이선스를 따름**, DOI와 "CDS/VizieR"를 적을 것, 로고만 상업 사용 금지 | [확인] | https://cds.unistra.fr/legals/ |
| 10 | 응답이 가리키는 라이선스 주소 `rights_uri=https://cds.unistra.fr/vizier-org/licences_vizier.html` → 지금 404 | [확인] / 내용 미확인 | 응답 `#INFO`, 직접 요청 |
| 11 | **Gaia: "Gaia data are distributed under the CC BY-NC 3.0 IGO license."** | [확인] | https://www.cosmos.esa.int/web/gaia-users/license |
| 12 | ESA 과학 자료실 조건: "open and free to use … subject to proper acknowledgment", "Prior to any commercial use … including any use or application that directly or indirectly generates a financial gain, a detailed request for authorisation/licence shall be made" (data.licences@esa.int), 출처 줄 "Credit: ESA, Gaia DPAC" | [확인] | https://www.cosmos.esa.int/web/esdc/terms-and-conditions |
| 13 | 요청 한도·자동 접근 규칙: CDS 약관에 수 한도 없음(CDS API를 "automatic interaction"으로 정의만), ASU 문서에서 한도 글을 찾지 못함 | 미확인 | #9, https://vizier.cfa.harvard.edu/vizier/doc/asu-summary.htx |
| 14 | 비영리 아닌 대안(거리 없음): 2MASS·Pan-STARRS 등은 등급·번호만 있고 거리 없음, 이용 조건은 이번에 확인 못 함 | 미확인 | — |
| 15 | **거리 목록(Bailer-Jones et al. 2021, I/352): "licensed under the Creative Commons Attribution 4.0 License"** → Bailer-Jones et al. 2021 거리, CC BY 4.0. 인용 2021AJ....161..147B | [확인] (11/27, Codex 라이선스 확인 뒤 다시 열어 봄) | https://dc.g-vo.org/tableinfo/gedr3dist.main |

## 총괄 판단 (11/27 00:40쯤, 이슈 #391 댓글)
- Gaia(CC BY-NC 3.0 IGO)는 이미 쓰는 Hipparcos·DSS2와 같은 비영리 묶음이라 진행. 출처 'Gaia DR3 (ESA/Gaia/DPAC), CDS/VizieR' 표시. 큰 변경 아님(가입·키·비용 없음)

## 구현 (#391 PR) — 아래 설계안에서 바뀐 것
- 같은 자리: 2″ 고정 → **묻는 반지름의 1/4(최소 2″)**, 반지름은 앞 답의 1.25배까지 같은 것으로 — 2″는 ×80에서 화면 1픽셀(약 3.7″)보다 작고, 배율이 천천히 멈추는 동안 반지름이 조금씩 바뀌어 헤드리스 점검에서 같은 자리를 다시 물었음 [확인: 점검 2·3회차]
- 6초 제한은 거울 하나가 아니라 모든 거울을 합친 시간. 200이어도 VizieR 응답이 아니면(오류 쪽 HTML) 다음 거울
- 출처 줄에 Gaia VizieR DOI `doi:10.26093/cds/vizier.1355`(응답 머리글 `citation`), Bailer-Jones는 응답 머리글 `cites=bibcode:2021AJ....161..147B`
- 헤드리스 대조(11/27, ×80, 5곳): 카드의 번호·G등급·pc가 번호로 따로 물은 목록 원본과 모두 같음, 응답 1.8~3.1초(CfA)

## 구현한다면 (조사 때 설계안, [추론])
- 켜는 곳: `?hips=1` + 망원 + 누른 자리 가까이 잠글 대상(행성·명소·그린 별)이 없을 때만. 누른 화면 자리 → 적경·적위
- 반지름: 화면 약 12픽셀을 각도로(×100이면 약 30″), 2″~60″로 자름. 여러 개면 **가장 밝은 별**(사진에 보이는 얼룩), "가까이 N개 더" 한 줄
- 한 번만: 같은 자리(약 2″ 안)는 기억, 누를 때만, 앞 요청이 끝나기 전 새로 누르면 앞 것을 취소. 6초 넘으면 "목록이 답하지 않아요"
- 보이는 값: "Gaia DR3 번호", "G 15.81등급(목록 값)", 거리 "약 4,920광년(목록 1,509 pc → 광년은 계산)", 시차 없음·음수면 "거리: 목록에 없음"
- 출처 패널: "Gaia DR3(ESA/Gaia/DPAC, CC BY-NC 3.0 IGO) · Bailer-Jones et al. 2021 거리, CC BY 4.0(#15) · CDS/VizieR(CfA 거울)"
- 사실 표시: 사진은 1975~1999년, 목록 좌표는 2016년 → 실제와 다른 것 목록 3절에 한 줄
