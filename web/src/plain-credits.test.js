// #178 출처 패널 '쉽게 보기': 시간 한 줄은 배율과 실제 주기에서 계산(설정 '하늘 시계'와 같은 식), 목록은 docs/real-vs-staged.md 기준.
import { describe, expect, it } from 'vitest';
import { earthSupply, kstShort, photoItem, plainGroups, timeLine, windItem } from './plain-credits.js';
import { readFileSync } from 'node:fs';
import { shownTakenIso } from './sun-list.js';
import { MOON, SKY_DEFAULTS, orbitFor, realEarthDeg } from './sky-clock.js';

const H = 3_600_000;
const fifth = orbitFor(MOON.realKm / 5);
const base = { distanceKm: MOON.realKm / 5, earthRealDeg: 9.5, earthDeg: 20, speed: 95, jumpGravity: 0.65, lunarG: 1.62 };
const staged = (g) => g.find((x) => x.kind === 'staged').items;

describe('시간 한 줄', () => {
  it('기본 95배: 해 한 바퀴 실제 시간과 화면 분 = 실제 ÷ 95', () => {
    const t = timeLine({ speed: SKY_DEFAULTS.speed, ...fifth });
    expect(SKY_DEFAULTS.speed).toBe(95);
    const sunH = Math.round(fifth.synodicMs / H);
    expect(t).toContain('실제의 95배');
    expect(t).toContain(`실제 약 ${sunH}시간`);
    expect(t).toContain(`${Math.round(fifth.synodicMs / 95 / 60_000)}분`);
    expect(t).toContain(`지구 자전이 ${Math.round(fifth.earthTurnMs / 95 / 60_000)}분`);
  });
  it('배율을 바꾸면 분도 따라 바뀜(2배 빠르면 대략 절반)', () => {
    const t = timeLine({ speed: 190, ...fifth });
    expect(t).toContain('실제의 190배');
    expect(t).toContain(`${Math.round(fifth.synodicMs / 190 / 60_000)}분`);
  });
  it('한 줄(줄바꿈 없음)', () => {
    expect(timeLine({ speed: 95, ...fifth })).not.toMatch(/\n/);
  });
});

describe('세 칸 목록', () => {
  it('실제·계산·연출 순서, 칸마다 항목 있음', () => {
    const g = plainGroups(base);
    expect(g.map((x) => x.kind)).toEqual(['real', 'calc', 'staged']);
    for (const x of g) expect(x.items.length).toBeGreaterThan(0);
  });
  it('연출에 달 거리 1/5·지구 크기 실제→화면·빨리 감기 배율이 지금 값으로', () => {
    const s = staged(plainGroups({ ...base, earthRealDeg: realEarthDeg(MOON.realKm / 5) })).join(' ');
    expect(s).toContain('1/5에');
    expect(s).toContain(`실제 ${realEarthDeg(MOON.realKm / 5).toFixed(1)}°를 20.0°로`);
    expect(s).toContain('빨리 감기 95배');
  });
  it('거리가 1/3이면 1/3, 6만 km면 소수 한 자리', () => {
    expect(staged(plainGroups({ ...base, distanceKm: MOON.realKm / 3 })).join(' ')).toContain('1/3에');
    expect(staged(plainGroups({ ...base, distanceKm: 60_000 })).join(' ')).toContain('1/6.4에');
  });
  it('점프 중력 돔일 때만 점프 연출 줄(진짜 달 중력과 함께)', () => {
    expect(staged(plainGroups(base)).join(' ')).toContain('점프 중력 0.65 m/s²(진짜 달은 1.62)');
    expect(staged(plainGroups({ ...base, jumpGravity: null })).join(' ')).not.toContain('점프');
  });
  it('병합된 PR(#238·#249·#252)의 연출은 늘 보임(옛 PENDING 없음)', () => {
    const s = staged(plainGroups(base)).join(' ');
    for (const t of ['분사 둥실', '망원 속 행성 크기', '일식 가림 크기', '우리 달 그림자']) expect(s).toContain(t);
  });
  it('docs/real-vs-staged.md 1·2절의 연출이 모두 짧은 말에 있음(PR #290 어긋남 목록)', () => {
    const s = staged(plainGroups(base)).join(' ');
    for (const t of ['별자리 선·이름·반짝임', '유성·번개', '번개 시각', '혜성 밝기·꼬리 길이', '플레어 때 밝아짐', '해 둘레 번짐',
      '망원 해 일렁임만 약 300배', '내 별 반짝임', '크기 비교 그림', 'AI 음성', '달 라디오·헬멧 LED 색', '흔들림(돔 중력', '탐사 조형물', '하늘 일러스트']) {
      expect(s).toContain(t);
    }
  });
  it('망원 하늘 DSS 사진은 보일 때만: 실제 칸에 건판 연도·지금 아님, 연출 칸에 다시 펴 붙임', () => {
    const off = plainGroups(base).map((g) => g.items.join(' ')).join(' ');
    expect(off).not.toContain('DSS2');
    expect(off).not.toContain('다시 펴 붙임');
    const on = Object.fromEntries(plainGroups(base, { hips: true }).map((g) => [g.kind, g.items.join(' ')]));
    expect(on.real).toContain('망원 하늘 사진(DSS2, 1975~1999년 건판 — 지금 아님)');
    expect(on.staged).toContain('하늘 구에 다시 펴 붙임');
  });
  it('main.js에 옛 PENDING·기능 파일 목록이 남지 않고, 보이는 상태로 넘김', () => {
    const main = readFileSync(new URL('./main.js', import.meta.url), 'utf8');
    expect(main).not.toContain('PLAIN_FEATURES');
    expect(main).toMatch(/hips: !!hipsSky\?\.showing\(\)/);
  });

});

describe('사진 공급 상태(Codex 0151195 ①): 샘플이면 샘플·촬영 시각', () => {
  const real = (g) => g.find((x) => x.kind === 'real').items.join(' ');
  it('지금 사진이면 그 시각, 샘플이면 샘플 + 촬영 시각(KST) + 지금 아님', () => {
    const live = real(plainGroups(base, { earth: { live: true }, sun: { live: true } }));
    expect(live).toContain('지구 구름·보이는 면(그 시각 위성 사진)');
    expect(live).toContain('해(그 시각 SDO 사진)');
    expect(live).not.toContain('샘플');
    const sample = real(plainGroups(base, {
      earth: { live: false, atUtc: '2026-11-18T03:00:00Z' }, sun: { live: false, atUtc: '2026-11-17T23:58:00Z' },
    }));
    expect(sample).toContain('지구 구름·보이는 면(샘플 사진, 11/18 12:00 KST 촬영 — 지금 아님)');
    expect(sample).toContain('해(샘플 사진, 11/18 08:58 KST 촬영 — 지금 아님)');
    expect(sample).not.toContain('그 시각');
  });
  it('아직 모르면 그 시각이라고 하지 않음', () => {
    const g = real(plainGroups(base));
    expect(g).not.toContain('그 시각');
    expect(photoItem('해', '그 시각 SDO 사진', null)).toBe('해(실제 사진)');
  });
  it('KST 변환: UTC + 9시간, 날짜 넘어감', () => {
    expect(kstShort('2026-11-30T20:05:00Z')).toBe('12/1 05:05 KST');
    expect(kstShort('x')).toBe('');
  });
});

describe('오로라 실제·예보 구분(Codex 0151195 ②)', () => {
  it('실제 칸에 관측 Kp와 최근 구간 모델 예보를 함께, 계산 칸은 실제라고 하지 않음', () => {
    const g = plainGroups(base);
    const real = g.find((x) => x.kind === 'real').items.find((t) => t.startsWith('오로라'));
    expect(real).toContain('실제 관측 Kp');
    expect(real).toContain('모델 예보');
    const calc = g.find((x) => x.kind === 'calc').items.find((t) => t.startsWith('오로라'));
    expect(calc).not.toContain('실제');
  });
});

describe('태양풍 실제·대표 값 구분(Codex 15f14af ②, 계약 17절)', () => {
  const items = (wind) => Object.fromEntries(plainGroups(base, { wind }).map((g) => [g.kind, g.items.join('|')]));
  it('실제 관측일 때만 실제 칸', () => {
    expect(items('real').real).toContain('태양풍(실제 관측)');
    expect(items('real').staged).not.toContain('태양풍(');
    expect(items('real-no-bz').real).toContain('속도·밀도 실제 관측');
  });
  it('관측 없음·통신 실패·다시 보기·주소 옵션이면 연출 칸에 대표 값, 실제 칸에는 없음', () => {
    for (const [src, why] of [['none', '지금 관측 없음'], ['replay', '지난 폭풍 다시 보기'], ['option', '주소 옵션']]) {
      const g = items(src);
      expect(g.real).not.toContain('태양풍(');
      expect(g.staged).toContain(`태양풍(예보 단계의 대표 값 — ${why})`);
    }
    expect(windItem('뭔가').text).toContain('지금 관측 없음');
  });
});

describe('해 샘플 촬영 시각 = 지금 보이는 사진(Codex 15f14af ①)', () => {
  const frames = [{ t: Date.UTC(2026, 10, 18, 0) }, { t: Date.UTC(2026, 10, 18, 1) }, { t: Date.UTC(2026, 10, 18, 2) }];
  it('돌려 보는 중이면 표시 중인 칸의 시각', () => {
    expect(shownTakenIso(frames, 0)).toBe('2026-11-18T00:00:00.000Z');
    expect(shownTakenIso(frames, 1)).toBe('2026-11-18T01:00:00.000Z');
    expect(photoItem('해', 'x', { live: false, atUtc: shownTakenIso(frames, 1) })).toContain('11/18 10:00 KST 촬영');
  });
  it('아직 표시 전이면 마지막 칸, 목록이 없으면 null', () => {
    expect(shownTakenIso(frames, -1)).toBe('2026-11-18T02:00:00.000Z');
    expect(shownTakenIso([], 0)).toBeNull();
  });
});

describe('지구 사진은 그리는 자료별로(Codex a61cac3)', () => {
  const real = (earth) => plainGroups(base, { earth }).find((x) => x.kind === 'real').items.join(' | ');
  const livePhoto = { live: true, atUtc: null };
  it('지구 공: 최신 히마와리는 얹었고 구름 겹은 없음 → 구름을 그 시각이라고 하지 않음(섞인 경우)', () => {
    const t = real(earthSupply({ globe: { cloudW: 0, himW: 1 }, photo: livePhoto }));
    expect(t).toContain('지구 구름(지금 시각 사진 없음 — 안 그림)');
    expect(t).toContain('지구 보이는 면(그 시각 히마와리 사진)');
    expect(t).not.toContain('지구 구름(그 시각');
    expect(t).not.toContain('지구 구름·보이는 면');
  });
  it('지구 공: 구름 겹만 있고 히마와리는 없음 → 보이는 면은 바탕 지도', () => {
    const t = real(earthSupply({ globe: { cloudW: 0.6, himW: 0 }, photo: { live: false, atUtc: '2026-11-18T03:00:00Z' } }));
    expect(t).toContain('지구 구름(그 시각 위성 사진)');
    expect(t).toContain('지구 보이는 면(바탕 지도 — 진짜지만 과거 합성)');
    expect(t).not.toContain('샘플'); // 지구 공일 때 원판 샘플 사진은 쓰지 않음
  });
  it('지구 공 전: 원판 사진 한 장 — 샘플이면 샘플·촬영 시각', () => {
    const t = real(earthSupply({ photo: { live: false, atUtc: '2026-11-18T03:00:00Z' } }));
    expect(t).toContain('지구 구름·보이는 면(샘플 사진, 11/18 12:00 KST 촬영 — 지금 아님)');
    expect(earthSupply({})).toBeNull();
  });
  it('main.js가 지구 공의 구름·히마와리 겹 세기로 상태를 만듦(OR로 묶지 않음)', () => {
    const main = readFileSync(new URL('./main.js', import.meta.url), 'utf8');
    expect(main).toMatch(/earth: earthSupply\(\{ globe: g && \{ cloudW: g\.cloudW, himW: g\.himW \}/);
    expect(main).not.toMatch(/globe\.counts\.clouds > 0\) \|\| earthPhoto\.live/);
  });
});
