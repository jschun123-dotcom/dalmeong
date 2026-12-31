// 실제 플레어 표시(#89) 계약: M급 이상 거르기, 타임랩스 시각 → 플레어, 문구, 글자 전환이 툭 바뀌지 않음.
// 기대값은 규칙에서 계산한다(GOES 등급 = 글자 기준 세기 × 숫자, KST = UTC + 9시간).
import { describe, expect, it } from 'vitest';
import {
  FLARE, classFlux, createLabelState, flareAt, flareText, holdMsFor, isMajor, parseFlares, shownTime, stepLabel,
} from './flares.js';
import { LAPSE } from './timelapse.js';

const H = 3_600_000;
const row = (max_class, max_time, begin_time = max_time, extra = {}) => ({ max_class, max_time, begin_time, ...extra });

describe('등급', () => {
  it('세기 = 글자 기준 × 숫자', () => {
    expect(classFlux('M2.4')).toBeCloseTo(2.4e-5, 15);
    expect(classFlux('X1')).toBeCloseTo(1e-4, 15);
    expect(classFlux('C9.9')).toBeCloseTo(9.9e-6, 15);
  });
  it('M1.0 이상만: C9.9 / M1.0 / X2.1', () => {
    expect(isMajor('C9.9')).toBe(false);
    expect(isMajor('M1.0')).toBe(true);
    expect(isMajor('X2.1')).toBe(true);
  });
  it('깨진 등급은 아님', () => {
    for (const bad of [null, '', 'M', 'Q1.0', 'm1.0', 5]) expect(isMajor(bad)).toBe(false);
  });
});

describe('parseFlares', () => {
  it('SWPC 7일 JSON에서 M급 이상만, 정점 시각 순', () => {
    const got = parseFlares([
      row('M2.4', '2026-11-19T13:24:00Z', '2026-11-19T13:14:00Z', { max_xrlong: 2.4e-5 }),
      row('C5.0', '2026-11-18T01:00:00Z'),
      row('M1.1', '2026-11-17T15:49:00Z', '2026-11-17T15:39:00Z'),
    ]);
    expect(got.map((f) => f.cls)).toEqual(['M1.1', 'M2.4']);
    expect(got[1]).toEqual({ cls: 'M2.4', flux: 2.4e-5, beginT: Date.parse('2026-11-19T13:14:00Z'), maxT: Date.parse('2026-11-19T13:24:00Z'), endT: NaN });
  });
  it('#245 끝 시각(end_time)도 읽음, Unk·Z 없음은 NaN', () => {
    const got = parseFlares([
      row('M1.0', '2026-11-19T13:24:00Z', '2026-11-19T13:14:00Z', { end_time: '2026-11-19T13:40:00Z' }),
      row('M1.0', '2026-11-19T15:24:00Z', '2026-11-19T15:14:00Z', { end_time: 'Unk' }),
    ]);
    expect(got[0].endT).toBe(Date.parse('2026-11-19T13:40:00Z'));
    expect(got[1].endT).toBeNaN();
  });
  it('정점 시각이 없거나(Unk) Z가 없으면 뺌, 같은 시작 시각은 한 번', () => {
    const got = parseFlares([
      row('M3.0', 'Unk'),
      row('M3.0', '2026-11-19T13:24:00'),
      row('M1.5', '2026-11-19T10:00:00Z', '2026-11-19T09:50:00Z'),
      row('M1.5', '2026-11-19T10:00:00Z', '2026-11-19T09:50:00Z'),
    ]);
    expect(got).toHaveLength(1);
  });
  it('배열이 아니면 빈 목록', () => {
    expect(parseFlares(null)).toEqual([]);
    expect(parseFlares({})).toEqual([]);
  });
});

describe('타임랩스 시각 → 플레어', () => {
  const flares = parseFlares([
    row('M2.4', '2026-11-19T13:24:00Z'),
    row('M1.1', '2026-11-19T13:59:00Z'),
    row('M1.7', '2026-11-17T21:39:00Z'),
  ]);
  const t = (iso) => Date.parse(iso);
  const hold = holdMsFor(LAPSE.sun.secPerHour); // 하루 10초 → 화면 6초 = 실제 14.4시간

  it('머무는 창 = 화면 6초를 실제 시간으로', () => {
    expect(hold).toBe(Math.round((FLARE.showSec / LAPSE.sun.secPerHour) * H));
    expect(Number.isInteger(hold)).toBe(true);
    expect(hold / H).toBeCloseTo(14.4, 9);
    expect(holdMsFor(0)).toBe(0);
  });
  it('정점 1분 전 없음 / 정점에 보임 / 창 끝까지 / 창 지나면 없음', () => {
    const peak = t('2026-11-17T21:39:00Z');
    expect(flareAt(flares, peak - 60_000, hold)).toBe(null);
    expect(flareAt(flares, peak, hold).cls).toBe('M1.7');
    expect(flareAt(flares, peak + hold, hold).cls).toBe('M1.7');
    expect(flareAt(flares, peak + hold + 1, hold)).toBe(null);
  });
  it('가까이 붙은 두 플레어: 창 안에서 가장 강한 것(M2.4)이 계속 — 글자가 툭 바뀌지 않음', () => {
    expect(flareAt(flares, t('2026-11-19T13:30:00Z'), hold).cls).toBe('M2.4');
    expect(flareAt(flares, t('2026-11-19T14:10:00Z'), hold).cls).toBe('M2.4'); // M1.1 정점 뒤에도
  });
  it('보여 주는 시각을 모르면(돌아가는 중) 없음', () => {
    expect(flareAt(flares, NaN, hold)).toBe(null);
  });
});

describe('shownTime', () => {
  const latest = Date.parse('2026-11-20T00:00:00Z');
  it('재생 중 = 가장 최근 − hoursAgo, 지금에 머묾 = 가장 최근, 돌아가는 중 = 모름', () => {
    expect(shownTime(latest, { phase: 'play', hoursAgo: 10.5 })).toBe(latest - 10.5 * H);
    expect(shownTime(latest, { phase: 'hold', hoursAgo: 0 })).toBe(latest);
    expect(shownTime(latest, { phase: 'return', hoursAgo: 0, ret: 0.3 })).toBeNaN();
  });
});

describe('flareText', () => {
  it("'M2.4 플레어 · 11/19 22:24 KST' (정점 13:24 UTC + 9시간)", () => {
    expect(flareText({ cls: 'M2.4', maxT: Date.parse('2026-11-19T13:24:00Z') })).toBe('M2.4 플레어 · 11/19 22:24 KST');
  });
  it('KST로 날짜가 넘어감: 11/19 15:05 UTC → 11/20 00:05', () => {
    expect(flareText({ cls: 'X1.2', maxT: Date.parse('2026-11-19T15:05:00Z') })).toBe('X1.2 플레어 · 11/20 00:05 KST');
  });
});

describe('글자 전환(느긋하게)', () => {
  it('없음 → 글자: 바로 나타남(CSS가 2초에 걸쳐)', () => {
    const s = createLabelState();
    stepLabel(s, 'A', 0.016);
    expect(s).toMatchObject({ text: 'A', visible: true });
  });
  it('보이는 중 다른 글자: 먼저 2초 사라진 뒤 바뀌어 나타남(툭 바뀌지 않음)', () => {
    const s = createLabelState();
    stepLabel(s, 'A', 0.016);
    stepLabel(s, 'B', 0.016);
    expect(s).toMatchObject({ text: 'A', visible: false });
    stepLabel(s, 'B', FLARE.fadeSec - 0.1);
    expect(s).toMatchObject({ text: 'A', visible: false });
    stepLabel(s, 'B', 0.2);
    expect(s).toMatchObject({ text: 'B', visible: true });
  });
  it('글자 → 없음: 사라짐, 글자는 사라지는 동안 그대로', () => {
    const s = createLabelState();
    stepLabel(s, 'A', 0.016);
    stepLabel(s, '', 0.016);
    expect(s).toMatchObject({ text: 'A', visible: false });
    stepLabel(s, '', FLARE.fadeSec);
    expect(s).toMatchObject({ text: '', visible: false });
  });
});
