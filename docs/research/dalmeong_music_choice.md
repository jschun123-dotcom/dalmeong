# 조사 — 공용 채널 곡 묶음과 "내 음악" 채널을 어떻게 할까 (2026-11-21)

- 조사 세션: EUCLID 서브에이전트. 찾고 정리만 했다. 판단은 사람이 한다. 파일은 내려받지 않았다.
- 표시: **[확인]** 이번 세션에서 직접 연 페이지에 그렇게 적혀 있음(링크를 바로 옆에) / **[추론]** 조사자 판단 / **미확인** 1차 자료를 못 열었거나 못 찾음. "검색 요약"은 검색 결과 요약만 보고 페이지는 못 연 것이다(미확인으로 센다).
- 겹치지 않게 앞 조사는 링크만 건다: 클래식 PD/CC 곡 dalmeong_music.md, 한국 작곡 저작권(사후 70년, 1962년 이전 사망자 PD)·YouTube 임베드 약관 일부 dalmeong_music2.md 0절·2절, 단계별 묶음 dalmeong_music_tiers.md, 앰비언트 dalmeong_music_ambient.md.

## 0. 사람용 요약

- **공용 채널**은 "우리 서버에 파일을 올려 모두에게 같은 시각에 튼다"가 가능한 길이 **자유 이용 녹음뿐**이다. 상업 서비스(YouTube·Spotify·Apple)는 여러 사람에게 한 곡을 같이 틀거나 다른 소리와 섞는 것을 막거나, 막는지 말이 없다.
  1. **래그타임 묶음** — 조플린(1917년 사망, 어디서나 PD)을 요즘 사람이 녹음해 Commons에 CC로 올린 파일. 음질이 가장 좋고 곡이 많다(Commons 검색 114개).
  2. **1920년대 재즈·댄스밴드 묶음** — 1925년까지 발행된 미국 녹음(미국에서 2026년 현재 PD). 다만 78rpm 잡음이 있고, **작곡가가 1962년 이후 죽었으면 한국에서 작곡 저작권이 남아** 곡마다 확인해야 한다.
  3. **지금 쓰는 클래식 묶음 유지**(앞 조사). 크루너·옛 팝 묶음은 1925년까지 녹음이 적어 48분을 못 채울 것 같다.
- **내 음악(개인 채널)**:
  1. **YouTube 임베드** — 화면에 200×200 이상으로 보이게, 본인이 눌러 재생. 광고가 나올 수 있고, 소리를 Web Audio로 가져올 수 없다.
  2. **내 기기 파일 열기** — 사용자가 자기 MP3를 브라우저에서 열어 자기만 듣기. 서버에 안 올리면 약관 문제가 없고 시각화·음량 섞기가 된다(추론).
  3. **Spotify·Apple Music은 추천하지 않음** — Spotify 정책은 "게임을 만들지 말 것", "다른 소리와 섞지 말 것"을, Apple은 "다른 콘텐츠와 동기화 금지"를 적어 두었다.

## 1. 비교 표

| 방법 | 공용 채널 가능? | 개인 채널 가능? | 로그인/유료 | 동기화 | 광고 | 약관 위험 | 구현 난이도 | Web Audio(시각화·음량 섞기) |
|---|---|---|---|---|---|---|---|---|
| Commons PD·CC 녹음을 우리 버킷에서 재생 | **예** | 예 | 없음 | 우리 서버 시각으로 가능 | 없음 | 낮음(곡마다 태그·작곡가 확인) | 낮음 | **됨**(같은 출처로 받으면) |
| Internet Archive Great 78 직접 사용 | 비추천 | 비추천 | 없음 | 가능 | 없음 | 중간(아카이브가 "연구·교육·개인 학습용"이라 적음, 소송 이력) | 낮음 | 됨 |
| LoC National Jukebox | 아니오(스트리밍 전용으로 알려짐, 미확인) | 아니오 | 없음 | — | 없음 | 높음 | — | — |
| FMA "Historic" | 곡마다 | 곡마다 | 없음 | 가능 | 없음 | 곡마다 | 낮음 | 됨 |
| YouTube IFrame 임베드 | 비추천(각자 플레이어는 가능, 추론) | **예** | 선택(로그인 안 해도 재생) | seekTo로 기술상 가능, 정책은 말 없음 | **나올 수 있음** | 중간(숨김·배경 재생·덮개 금지) | 중간 | **안 됨**(교차 출처 iframe, 추론) |
| 내 기기 파일 열기 | 아니오 | **예** | 없음 | 본인만 | 없음 | 낮음(서버에 안 올릴 때, 추론) | 낮음 | 됨 |
| Spotify Web Playback SDK | 아니오 | 형식상 가능하나 비추천 | Premium + 개발 모드 5명 | 정책상 위험 | 없음 | **높음**(게임·섞기·다수 청취 금지) | 높음 | 안 됨(추론) |
| Apple MusicKit JS | 아니오 | 형식상 가능하나 비추천 | Apple Music 구독 | **금지**(다른 콘텐츠와 동기화) | 없음 | 높음 | 높음 | 안 됨(추론) |
| YouTube Music | 아니오 | 아니오(공식 API 못 찾음) | — | — | — | 비공식 라이브러리뿐 | — | — |
| 멜론 | 아니오 | 아니오(공식 API 못 찾음) | — | — | — | — | — | — |

## 2. (a) 작곡과 녹음이 모두 자유로운 재즈·옛 팝

### 2-1. 미국 녹음 PD 기준
- [확인] 1972년 2월 15일 전 녹음은 "발행 후 95년"에 더해 추가 기간이 붙는다. 1923년 전 발행분은 추가 기간이 2021년 12월 31일에 끝나고, 1923~1946년 발행분은 95년 뒤 5년, 1947~1956년은 15년, 나머지는 2067년 2월 15일까지. — [copyright.gov MMA 안내](https://www.copyright.gov/music-modernization/pre1972-soundrecordings/)
- [추론] 1923~1946년 발행분은 95+5=100년. 기간은 해 끝까지 가므로 **2026년 현재 1925년까지 발행된 녹음이 미국 PD**, 2027년 1월 1일에 1926년분이 풀린다.
- [확인] Commons도 같은 기준을 쓴다: "published before January 1, 1926" + 17 U.S.C. § 1401. — [Charleston (1925) 파일](https://commons.wikimedia.org/wiki/File:Charleston_(1925)_-_Edison_51542-R.ogg)
- 주의: **녹음 발행 연도**와 **작곡 저작권**은 따로다. 작곡은 한국 기준 "1962년 이전 사망"이어야 한다(→ dalmeong_music2.md 0절).

### 2-2. 한국 녹음(저작인접권) 기준 — 대부분 미확인
- 미확인: 현행 저작권법 제86조 원문. law.go.kr과 KLRI 영문판을 열었지만 조문 본문이 화면에 나오지 않았다([law.go.kr 제86조](https://www.law.go.kr/법령/저작권법/제86조), [KLRI](https://elaw.klri.re.kr/kor_service/lawView.do?hseq=2691&lang=ENG)). 국가법령정보센터 표시로 현행법은 "시행 2026. 10. 29., 법률 제21595호"[확인, 같은 law.go.kr 페이지].
- 미확인(검색 요약): 1987년 7월 1일 전 공표 음반은 1987년법 부칙에 따라 1957년 구법 기간을 따르고, 이미 끝난 권리는 되살리지 않는다는 대법원 판례 요지. 판례 PDF([scourt](https://www.scourt.go.kr/sjudge/1462166269050_141749.pdf))는 받았지만 읽지 못했다.
- 미확인(검색 요약): 1987.7.1~1994.6.30에 생긴 인접권 중 20년이 지나 소멸한 것을 2011년 개정 부칙이 회복시켰다는 헌재 2012헌마770. 페이지가 403.
- 미확인: 외국(미국) 옛 녹음이 TRIPS 가입 뒤 한국에서 소급 보호되는지.
- [추론] 1920년대 미국 녹음은 한국 구법 기간(30년 안팎)으로 이미 끝났을 가능성이 높다. 하지만 1차 자료로 확인하지 못했으므로 **"미국 PD, 한국은 미확인"**으로 적어 두고, 발표에서는 "미국 PD 녹음 + 한국에서 작곡 PD"라고만 말하는 편이 안전하다. 한국저작권위원회 상담(전화·온라인)으로 한 번 묻는 것을 권한다.

### 2-3. 출처별 상태
- **Wikimedia Commons**
  - [확인] "jazz 1923" 오디오 검색이 39건. King Oliver「Krooked Blues」(1923), Original Memphis Five「Tin Roof Blues」, California Ramblers「Louisville」(1923), Harry Raderman「The Japanese Sandman」(1920), Eddie Cantor「Margie」(1921) 등. — [Commons 검색 API](https://commons.wikimedia.org/w/api.php?action=query&list=search&srsearch=jazz+1923+filetype:audio&srnamespace=6&srlimit=30&format=json)
  - [확인] 「Krooked Blues」: PD-US(1926년 전 발행), 2:55, 134kbps ogg. 다만 출처가 **YouTube 영상**이고 "License review needed"·"not yet been reviewed" 표시가 있으며 작곡가 표기가 없다. — [파일 페이지](https://commons.wikimedia.org/wiki/File:King_Oliver%27s_Creole_Jazz_Band--_%22Krooked_Blues%22_(1923).ogg)
  - [확인] 「Charleston」(1925, Golden Gate Orchestra): 녹음 PD-US, 작곡 James P. Johnson(1955 사망)·작사 Cecil Mack(1944 사망), 출처 Internet Archive, 4:08, 130kbps, PD Mark 1.0. — [파일 페이지](https://commons.wikimedia.org/wiki/File:Charleston_(1925)_-_Edison_51542-R.ogg)
  - [확인] "Joplin rag" 오디오 검색 114건. — [Commons 검색 API](https://commons.wikimedia.org/w/api.php?action=query&list=search&srsearch=Joplin+rag+filetype:audio&srnamespace=6&srlimit=30&format=json)
  - [확인] 예: 「Gladiolus Rag」 — 작곡 PD-1923, 연주는 업로더 자작 **CC BY-SA 3.0**, 3:22, 179kbps ogg. 연주자 이름·녹음 연도는 페이지에 없다. — [파일 페이지](https://commons.wikimedia.org/wiki/File:Scott_Joplin_-_Gladiolus_Rag_(1907).ogg)
  - [확인] 크루너·폭스트롯(1924·1925) 검색은 4건뿐. — [Commons 검색 API](https://commons.wikimedia.org/w/api.php?action=query&list=search&srsearch=crooner+OR+%22fox+trot%22+1924+OR+1925+filetype:audio&srnamespace=6&srlimit=30&format=json)
- **Internet Archive Great 78 (georgeblood 컬렉션)**
  - [확인] 컬렉션 설명: "made available for use in research, teaching, and private study only", "Copyrights that may exist in these materials have not been transferred to the Internet Archive." 라이선스 URL 없음. — [메타데이터](https://archive.org/metadata/georgeblood/metadata)
  - [확인] 주제 jazz·1920~1925년 항목이 223건(주제 태그가 붙은 것만). — [검색 API](https://archive.org/advancedsearch.php?q=collection%3Ageorgeblood+AND+subject%3Ajazz+AND+year%3A%5B1920+TO+1925%5D&fl%5B%5D=identifier&fl%5B%5D=title&fl%5B%5D=year&fl%5B%5D=licenseurl&rows=15&output=json)
  - [확인, 2차 출처] UMG·Sony 등이 2023년 8월 소송, 2025년 9월 15일 비공개 합의로 기각. 소송 뒤 수천 개 녹음이 내려갔다. — [TorrentFreak](https://torrentfreak.com/internet-archive-vs-music-labels-693m-copyright-battle-ends-with-confidential-settlement/)
  - [추론] 1925년까지 녹음은 아카이브 문구와 상관없이 미국에서 PD다. 그래도 아카이브 파일을 직접 퍼 오기보다 **Commons에 이미 PD 태그가 붙은 사본**을 쓰는 편이 설명하기 쉽다.
- **LoC National Jukebox**: loc.gov 페이지가 모두 403. 미확인(검색 요약): Sony가 1925년 전 카탈로그를 무료·**스트리밍 전용**으로 허락, 권리는 Sony가 보유. [추론] 1925년 전 녹음은 이제 미국 PD라도, 이 사이트 파일은 내려받아 쓰는 용도가 아니므로 제외.
- **Free Music Archive "Historic"**: [확인] 1,483곡이나 목록에 연도·라이선스가 안 나오고, 첫 쪽은 요즘 사람이 만든 "vintage" 풍 곡이다. — [FMA Historic](https://freemusicarchive.org/genre/Old-Time__Historic/). [추론] 옛 녹음 원본 출처로는 약하고, "옛 느낌 새 곡"(CC BY) 보충용.
- **Musopen**: 이번에 열지 않았다(앞 조사에서 403). [추론] 클래식 위주라 재즈 묶음에는 거의 없다.

### 2-4. 묶음별 48분 추정 (곡당 약 3분 → 16곡 이상 필요)

| 묶음 | 48분 가능? | 음질 | 라이선스 | 걸리는 점 |
|---|---|---|---|---|
| 래그타임(조플린 등, 요즘 녹음) | **가능**[추론: Commons 114건 중 조플린 곡만 20개 넘게 보임] | 좋음(디지털 녹음, 179kbps 예) | CC BY-SA·CC0 섞임 → 곡마다 표시 | 템포가 경쾌함. "느긋한가?"(결정 008·011) — 느린 곡(Solace, Gladiolus, Weeping Willow 등)만 고르기[추론] |
| 1920년대 재즈·댄스밴드(≤1925 녹음) | **아마 가능**[추론: Commons 39건 중 1920년대 재즈 약 18개, IA 223건+] | 78rpm 잡음·좁은 대역·모노·3분 내외 | PD-US / PD Mark | 작곡가 사망 1962년 이후면 한국 작곡 저작권 남음(예: Kid Ory·Louis Armstrong 작곡 곡)[추론]. 검토 안 된 파일·YouTube 출처 파일 있음 |
| 크루너·옛 팝 | **어려움**[추론] | 위와 같음 | PD-US | 크루너 시대는 전기 녹음(1925 이후)부터라 PD 범위에 거의 없음. Commons 검색 4건 |

- [추론] 78rpm 잡음은 "옛 라디오" 분위기로 살릴 수도, 거슬릴 수도 있다. PD 녹음은 잡음 제거·음량 맞춤을 해도 문제없다. CC BY-SA 녹음을 고치면 고친 파일도 같은 라이선스로 표시해야 한다.

## 3. (b) YouTube 임베드 (IFrame Player API)

앞 조사(dalmeong_music2.md 2절)의 금지 항목(오디오 분리, 배경 재생, 플레이어 변경)과 200×200 규칙은 다시 적지 않는다. 새로 본 것만:

- [확인] 플레이어 앞에 덮개·틀·다른 화면 요소를 놓으면 안 된다: "You must not display overlays, frames, or other visual elements in front of any part of a YouTube embedded player". — [Required Minimum Functionality](https://developers.google.com/youtube/terms/required-minimum-functionality)
- [확인] 자동재생은 플레이어가 반 넘게 보일 때만, 한 화면에 자동재생 플레이어는 하나만. — 같은 페이지
- [확인] 광고를 고치거나 막으면 안 된다(III.I.5), 임베드 시청에 돈을 받거나(III.F.3.a) 시청 보상을 주면 안 된다(III.F.3.c). — [Developer Policies](https://developers.google.com/youtube/terms/developer-policies)
- [확인] 임베드 영상에도 건너뛸 수 있는/없는 광고가 나올 수 있고, 수익은 YouTube와 영상 주인만 받으며, 임베드에서만 광고를 끄는 방법은 없다. — [Ads on embedded videos](https://support.google.com/youtube/answer/132596?hl=en)
- 미확인: **Premium 로그인 시 임베드 광고가 사라지는지.** Premium 안내 페이지는 "Ad-free videos are supported across all devices and platforms with access to YouTube"라고만 하고 다른 사이트 임베드는 말하지 않는다[확인, [Premium benefits](https://support.google.com/youtube/answer/6308116?hl=en)]. [추론] 브라우저에서 YouTube에 로그인돼 있고 서드파티 쿠키가 막히지 않았다면 광고가 빠질 수 있지만 보장되지 않는다 → 이 PC에서 직접 확인 필요.
- **여러 사람 동기화**
  - [확인] API에 `seekTo`, `getCurrentTime`, `setVolume`, `mute`가 있다. 자동재생이 막히면 `onAutoplayBlocked` 이벤트가 온다(사용자 조작 없이 소리 있는 재생 등). — [IFrame API](https://developers.google.com/youtube/iframe_api_reference)
  - [확인] Developer Policies와 RMF 어디에도 여러 사용자 동기 재생에 대한 조항이 없다(두 페이지에서 찾음).
  - [추론] 각자 자기 화면에 보이는 플레이어로 재생하고 우리 서버는 "몇 초부터"만 알려 주는 방식은 금지 조항에 직접 걸리지 않는다. 하지만 광고가 사람마다 다르게 끼어 박자가 어긋나므로 **공용 채널에는 맞지 않다.**
- **Web Audio**: [추론] iframe은 youtube.com 출처라 우리 페이지의 Web Audio로 소리를 가져올 수 없다(같은 출처 정책). 게다가 오디오 분리·변경은 정책 III.I.7로 금지. 음량은 `setVolume`으로만, 시각화(소리 막대)는 불가 → 가짜 애니메이션으로 대신.
- [추론] 헬멧 화면 안 "통신 모니터" 패널(200×200 이상, 아무것도 덮지 않음)이 가장 무난. 패널을 접으면 재생도 멈춰야 한다(배경 재생 금지).

## 4. (c) 로그인 음악 서비스

### Spotify Web Playback SDK
- [확인] Premium 필요(모바일 전용 Premium 제외), 주요 브라우저 지원, "must not be used in commercial projects without Spotify's prior written approval". — [Web Playback SDK](https://developer.spotify.com/documentation/web-playback-sdk)
- [확인] Developer Policy 금지 항목: III.2 "Do not create a game, including trivia quizzes", III.4 "you can't create an application which plays content from a single source to several simultaneous listeners" 및 비대화형 웹캐스팅 금지, III.6 녹음을 영상 매체와 동기화 금지, III.7 "Do not permit any device or system to segue, mix, re-mix, or overlap any Spotify Content with any other audio content". — [Developer Policy](https://developer.spotify.com/policy)
- [확인] 2026-02-11부터 새 개발 모드 Client ID는 개발자 Premium 필요, Client ID당 승인 사용자 **5명**, 개발자당 Client ID 1개. 3월 9일부터 기존 앱에도 적용(엔드포인트 변경만 연기). — [Spotify 블로그 2026-02-06](https://developer.spotify.com/blog/2026-02-06-update-on-developer-access-and-platform-security)
- [확인] 2026-07-23: 개발자 계정당 Client ID 25개로 늘림, 할당량은 계정 단위로 합산. 사용자 수 제한 변경은 언급 없음. — [Spotify 블로그 2026-07-23](https://developer.spotify.com/blog/2026-07-23-web-api-quota-updates)
- 미확인(검색 요약): 확장 할당량 조건(2025년 기준 법인·월 25만 활성 사용자 등). 해당 2025년 글은 열지 않았다.
- [추론] 달멍은 게임이고, 우주 효과음과 섞이고, 방 단위로 같이 듣는 구조라 III.2·III.7·III.4에 정면으로 걸린다. 발표 데모(5명)로도 권하지 않는다.

### Apple MusicKit JS
- [확인] 브라우저에서 Apple Music 재생 가능, 재생 전 구독 여부 확인·체험 가입 안내 권장, 개발자 토큰 서명용 키 필요. — [MusicKit](https://developer.apple.com/musickit/)
- [확인] Apple Developer Program License Agreement 3.3.6(D): 사용자가 재생을 시작하고 재생·일시정지·건너뛰기 같은 표준 조작이 있어야 함, "MusicKit Content cannot be synchronized with any other content", 내려받기·수정 금지, Apple Music 접근으로 간접 수익(광고 등) 금지. — [ADPLA](https://developer.apple.com/support/terms/apple-developer-program-license-agreement/)
- 미확인: 미리듣기 길이, 연 회비 등 Developer Program 가입이 필수인지(문서가 암시만 함).
- [추론] "다른 콘텐츠와 동기화 금지"가 3D 장면·효과음과 같이 트는 것까지 뜻하는지 애매하다. 구독자가 적은 한국 청중 기준으로도 이득이 작다.

### YouTube Music · 멜론
- [확인] 찾은 YouTube Music 라이브러리는 비공식: "This project is not supported nor endorsed by Google". — [ytmusicapi](https://ytmusicapi.readthedocs.io/en/stable/)
- 미확인: YouTube Music 전용 공식 재생 API. 찾지 못했다. [추론] 같은 곡을 YouTube 임베드(3절)로 트는 것이 유일한 공식 길이다.
- 미확인: 멜론 공개 API. 카카오·멜론 공식 개발자 문서를 찾지 못했고, 검색에는 비공식 스크래핑 라이브러리만 나왔다. [추론] 쓰지 않는다.

## 5. 추천 정리 (판단은 사람이)

- 공용 채널: ① 래그타임(요즘 CC 녹음, 느린 곡만) ② 1920년대 재즈·댄스밴드(≤1925, Commons PD 태그 + 작곡가 1962년 이전 사망만) ③ 기존 클래식 묶음. 파일은 버킷에 두고 같은 출처로 내보내 Web Audio 시각화·헬멧 필터를 그대로 쓴다.
- 내 음악: ① YouTube 임베드 패널(보이게, 눌러서 재생, 동기화 안 함) ② 내 기기 파일 열기(브라우저 안에서만, 서버에 안 올림) ③ Spotify·Apple은 넣지 않음 — 발표에서 "약관 때문에 뺐다"고 한 줄로 설명할 수 있다.

## 6. 확인 못 한 것
- 한국 저작권법 제86조·부칙 원문, 1987년 전 외국 음반의 한국 내 상태(law.go.kr 본문 안 열림, 판례 PDF 못 읽음, 헌재 페이지 403)
- LoC National Jukebox 이용 조건(loc.gov 403)
- YouTube Premium 로그인 시 임베드 광고 제거 여부(공식 문구 없음)
- Spotify 확장 할당량의 현재 조건, Apple Developer Program 필수 여부·미리듣기 길이
- Commons 1920년대 재즈 파일 하나하나의 작곡가·검토 상태(두 개만 열어 봄), 실제 합계 길이
- Musopen 사이트(이번에 열지 않음)

## 7. 정해야 할 것
- Q: 공용 채널에 78rpm 잡음 있는 1920년대 녹음을 넣을까, 래그타임·클래식처럼 깨끗한 녹음만 쓸까?
- Q: 한국 녹음 기간이 미확인인 채로 "미국 PD 녹음"을 써도 될까, 한국저작권위원회에 먼저 물어볼까?
- Q: CC BY-SA 녹음을 고쳐(잡음 제거·길이 자르기) 쓸 때 크레딧 화면에 라이선스를 어떻게 보일까?
- Q: "내 음악"을 YouTube 패널로 할 때 광고가 나오는 것을 받아들일까, 아니면 내 기기 파일 열기만 할까?
- Q: Spotify·Apple을 빼는 것으로 확정할까?
