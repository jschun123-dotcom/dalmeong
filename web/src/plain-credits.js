// 출처 패널 '쉽게 보기'(#178): 무엇이 실제·계산·연출인지 + 지금 몇 배속인지 짧은 말로. 순수 함수(DOM 없음).
// 기준 문서는 docs/real-vs-staged.md — 항목을 바꾸려면 그 문서를 먼저 고친다. 자세한 출처·라이선스는 패널의 접힌 곳에 그대로.

import { MOON } from './sky-clock.js';

const HOUR_MS = 3_600_000;
const MIN_MS = 60_000;

/**
 * 시간 한 줄. speed = 빨리 감기 배율, synodicMs = 해 한 바퀴(실제), earthTurnMs = 달에서 본 지구 자전(실제).
 * 화면 분 = 실제 시간 ÷ 배율(설정의 '하늘 시계' 줄과 같은 계산).
 */
export function timeLine({ speed, synodicMs, earthTurnMs }) {
  const x = Math.round(speed);
  const sunH = Math.round(synodicMs / HOUR_MS);
  const sunMin = Math.round(synodicMs / speed / MIN_MS);
  const earthMin = Math.round(earthTurnMs / speed / MIN_MS);
  return `지금 하늘은 실제의 ${x}배 — 해 한 바퀴(실제 약 ${sunH}시간)가 ${sunMin}분, 지구 자전이 ${earthMin}분. 지난 ${sunH}시간을 다시 보다 지금에 닿음`;
}

/** 'YYYY-MM-DDTHH:mm…Z' → '11/18 12:00 KST'(한국 시각) */
export function kstShort(iso) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const d = new Date(t + 9 * 3_600_000);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} KST`;
}

/**
 * 사진 한 줄(공급 상태에 따라, 계약의 샘플 구분과 같게). s = { live, atUtc } | null(아직 모름).
 * live = 그 시각 실제 사진, 아니면 저장소 샘플(촬영 시각 표시 — 지금 아님). s = { off: 문구 }면 그 사진을 지금 쓰지 않음(문구 그대로)
 */
export function photoItem(name, liveText, s) {
  if (!s) return `${name}(실제 사진)`;
  if (s.off) return `${name}(${s.off})`;
  if (s.live) return `${name}(${liveText})`;
  const at = kstShort(s.atUtc);
  return `${name}(샘플 사진${at ? `, ${at} 촬영` : ''} — 지금 아님)`;
}

/**
 * 지구 사진 공급 상태(#250 Codex a61cac3): 지금 실제로 그리는 자료별로 따로.
 * - 지구 공(globe)이 넘겨받았으면: 구름 = 전 지구 구름 겹(수집기 목록, 저장소 샘플 없음)을 지금 얹었는가(cloudW > 0),
 *   보이는 면 = 히마와리 겹을 얹었는가(himW > 0), 아니면 바탕 지도. 구름·히마와리를 서로 대신 말하지 않음
 * - 아니면: 히마와리 원판 사진 한 장(구름·보이는 면이 한 사진) — photo = { live, atUtc }
 * 반환: { clouds, face }(지구 공) | photo(원판 한 장) | null(모름)
 */
export function earthSupply({ globe = null, photo = null } = {}) {
  if (globe) {
    return {
      clouds: globe.cloudW > 0 ? { live: true } : { off: '지금 시각 사진 없음 — 안 그림' },
      face: globe.himW > 0 ? { live: true } : { off: '바탕 지도 — 진짜지만 과거 합성' },
    };
  }
  return photo;
}

/**
 * 태양풍 줄(계약 17절): source = windSource() 값('real'·'real-no-bz'·'none'·'option'·'replay') | null(아직 모름).
 * 실제 관측일 때만 '실제' 칸, 관측 없음·통신 실패·다시 보기·주소 옵션이면 '연출' 칸에 대표 값으로(#250 Codex 15f14af ②)
 */
const WIND_WHY = { none: '지금 관측 없음', option: '주소 옵션', replay: '지난 폭풍 다시 보기' };
export function windItem(source) {
  if (source === 'real') return { kind: 'real', text: '태양풍(실제 관측)' };
  if (source === 'real-no-bz') return { kind: 'real', text: '태양풍(속도·밀도 실제 관측, 자기장 방향은 관측 없어 0으로)' };
  if (source == null) return { kind: 'real', text: '태양풍(실제 관측, 없으면 대표 값)' };
  return { kind: 'staged', text: `태양풍(예보 단계의 대표 값 — ${WIND_WHY[source] ?? WIND_WHY.none})` };
}

/**
 * 세 칸 목록. v = { distanceKm, earthRealDeg, earthDeg, speed, jumpGravity(중력 돔이 아니면 null), lunarG },
 * supply = { earth, sun } 사진 공급 상태(photoItem의 s) + wind(windItem의 source) + hips(망원 하늘 DSS 사진이 지금 보이는가, ?hips=1 시험판).
 * 반환: [{ kind, label, items: [문구] }]. 연출 줄은 docs/real-vs-staged.md 1·2절 순서대로 짧게(#385)
 */
export function plainGroups(v, supply = {}) {
  const divText = (MOON.realKm / v.distanceKm).toFixed(1).replace(/\.0$/, '');
  const staged = [
    // 1절 하늘과 시간
    `달 자리(진짜 달을 실제 거리의 1/${divText}에 둔 상상)`,
    `지구 크기(실제 ${v.earthRealDeg.toFixed(1)}°를 ${v.earthDeg.toFixed(1)}°로 — 실제 지구는 더 멀리)`,
    '망원 속 행성 크기(같은 배율로 키움, 넓게 볼 땐 실제 점)',
    '별자리 선·이름·반짝임',
    '밤 밝기(눈이 밤에 적응한 만큼)',
    `빨리 감기 ${Math.round(v.speed)}배(망원 해 일렁임만 약 300배)`,
    '유성·번개가 남는 시간·밝기, 번개 시각(10분 안에 고르게)',
    '내 별 반짝임·색 바꾸기, 크기 비교 그림',
    '일식 가림 크기·붉은 고리 두께, 우리 달 그림자(상상의 달)',
    '혜성 밝기·꼬리 길이',
    // 2절 쉼터와 연출
    '돔 안 바다·언덕·모래사장, 크레이터·탐사 조형물 놓은 자리',
    '오로라 높이·밝기, 태양풍 빛·자기장 막',
    '해 둘레 번짐, 플레어 때 밝아짐',
    '분사 둥실(아폴로 우주복엔 없는 장치)',
  ];
  if (v.jumpGravity != null) staged.push(`점프 중력 ${v.jumpGravity} m/s²(진짜 달은 ${v.lunarG})`);
  staged.push(
    '앉을 것과 흔들림(돔 중력으로)',
    '예보 방송 목소리(AI 음성)',
    '달 라디오·헬멧 LED 색',
    '헬멧 테두리 모양',
    '하늘 일러스트 보기(설정, 기본 끔)',
  );
  if (supply.hips) staged.push('망원 하늘 사진을 하늘 구에 다시 펴 붙임');
  const wind = windItem(supply.wind);
  if (wind.kind === 'staged') staged.push(wind.text);
  return [
    {
      kind: 'real',
      label: '실제 사진·측정',
      items: [
        ...(supply.earth?.clouds
          ? [photoItem('지구 구름', '그 시각 위성 사진', supply.earth.clouds), photoItem('지구 보이는 면', '그 시각 히마와리 사진', supply.earth.face)]
          : [photoItem('지구 구름·보이는 면', '그 시각 위성 사진', supply.earth)]),
        photoItem('해', '그 시각 SDO 사진', supply.sun),
        '별·은하수·행성·하늘 명소의 자리, 명소 사진',
        '유성·번개·혜성의 자리(실제 기록·JPL)',
        ...(supply.hips ? ['망원 하늘 사진(DSS2, 1975~1999년 건판 — 지금 아님)'] : []),
        '오로라 세기(실제 관측 Kp, 확정 전 최근 몇 시간은 모델 예보)',
        ...(wind.kind === 'real' ? [wind.text] : []),
        '우주 날씨 소리(실제 녹음)',
        '돔 바깥 땅(실제 달 높이 자료)',
        '지구 땅·바다 색과 밤 불빛(진짜지만 과거 합성)',
      ],
    },
    {
      kind: 'calc',
      label: '계산',
      items: [
        '해·별·행성이 있는 자리와 낮밤(천체력)',
        '달 공전·지구 위상·자전(물리 법칙)',
        '오로라 자리(그 Kp로)',
        '바다 분위기(우리 모델 예보, 매일 다시 학습)',
        `바다 물결(진짜 달 중력 ${v.lunarG})`,
      ],
    },
    { kind: 'staged', label: '연출', items: staged },
  ];
}
