// #187: 돌아가는 지구 공의 자료 고르기 — 계약 20-1·20-3(schema 2 월별)·10절 모양, 화면 시각 규칙(사이 섞기·최신 유지·오래된 곳 바탕만)
import { describe, expect, it } from 'vitest';
import { TRACK, createMapSwitch, dayMapFor, framesFrom, keepFor, parseBase, trackAt } from './earth-globe-data.js';

const H = 3_600_000;
const mm = (m) => String(m).padStart(2, '0');
// 계약 20-3(#194 최종): schema 2, Blue Marble 2004년 1~12월 + Black Marble(month null)
const base = {
  schema: 2,
  maps: [
    ...Array.from({ length: 12 }, (_, i) => ({
      file: `/earth/base/blue-marble-${mm(i + 1)}.jpg`, month: i + 1, time: `2004-${mm(i + 1)}`, role: 'day side land and ocean color', source: 'NASA Blue Marble Next Generation',
    })),
    { file: '/earth/base/black-marble.jpg', month: null, role: 'night side city lights', source: 'NASA Black Marble 2016' },
  ],
  credit: 'NASA',
};

describe('바탕 지도(계약 20-3 schema 2)', () => {
  it('월별 12장은 낮, 밤 불빛은 따로(낮에 섞이지 않음)', () => {
    const b = parseBase(base);
    expect(b.day).toHaveLength(12);
    expect(b.day.map((d) => d.month)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]);
    expect(b.night).toBe('/earth/base/black-marble.jpg');
  });
  it('화면 시각의 달(UTC) 파일: 11/21 → 11월, 11/30 23:59 KST(= 14:59 UTC) → 11월, 12/1 00:00 UTC → 12월', () => {
    const b = parseBase(base);
    expect(dayMapFor(b, Date.UTC(2026, 10, 21))).toBe('/earth/base/blue-marble-11.jpg');
    expect(dayMapFor(b, Date.UTC(2026, 10, 30, 14, 59))).toBe('/earth/base/blue-marble-11.jpg');
    expect(dayMapFor(b, Date.UTC(2026, 11, 1))).toBe('/earth/base/blue-marble-12.jpg');
  });
  it('예전 schema 1(월 없는 한 장)도 읽음, 그 장을 씀', () => {
    const b = parseBase({ schema: 1, maps: [{ file: '/earth/base/blue-marble.jpg', role: 'day side land and ocean color' }, base.maps[12]] });
    expect(dayMapFor(b, Date.UTC(2026, 10, 21))).toBe('/earth/base/blue-marble.jpg');
  });
  it('낮 바탕이 없거나 형식이 틀리면 null(→ 히마와리 원판으로 대체)', () => {
    expect(parseBase({ schema: 2, maps: [base.maps[12]] })).toBeNull();
    expect(parseBase({ schema: 3, maps: base.maps })).toBeNull();
    expect(parseBase(null)).toBeNull();
    expect(parseBase({ schema: 2, maps: [{ file: 'http://x/a.jpg', role: 'day', month: 1 }] })).toBeNull();
  });
});

describe('월별 바탕 바꾸기(받는 중 / 보이는 것)', () => {
  it('새 달이면 받기 시작, 받는 중에는 다시 요청하지 않음, 다 받으면 보임', () => {
    const s = createMapSwitch('/m11');
    expect(s.request('/m11', 0)).toBeNull();
    expect(s.request('/m12', 0)).toBe('/m12');
    expect(s.request('/m12', 1)).toBeNull();
    expect(s.shown).toBe('/m11');
    expect(s.settle('/m12', true, 2)).toBe(true);
    expect(s.shown).toBe('/m12');
  });
  it('실패하면 보이는 것은 그대로, 30초 뒤 다시 요청', () => {
    const s = createMapSwitch('/m11');
    s.request('/m12', 0);
    expect(s.settle('/m12', false, 1000)).toBe(false);
    expect(s.shown).toBe('/m11');
    expect(s.request('/m12', 20_000)).toBeNull();
    expect(s.request('/m12', 31_001)).toBe('/m12');
  });
  it('늦게 온 예전 요청은 버림(그사이 다른 달을 원하거나 보이던 달로 돌아감)', () => {
    const s = createMapSwitch('/m11');
    s.request('/m12', 0);
    s.request('/m01', 1);
    expect(s.settle('/m12', true, 2)).toBe(false);
    expect(s.settle('/m01', true, 3)).toBe(true);
    s.request('/m02', 4);
    expect(s.request('/m01', 5)).toBeNull(); // 보이는 달로 돌아감 → 받는 중이던 2월은 버림
    expect(s.settle('/m02', true, 6)).toBe(false);
    expect(s.shown).toBe('/m01');
  });
});

describe('구름·히마와리 목록', () => {
  const json = {
    schema: 1,
    frames: [
      { observed_at: '2026-11-21T02:00:00Z', image: '/images/earth/global/b.jpg' },
      { observed_at: '2026-11-21T01:00:00Z', image: '/images/earth/global/a.jpg' },
      { observed_at: '2026-11-21T01:00:00Z', image: '/images/earth/global/a2.jpg' },
      { observed_at: '2026-11-21T03:00:00', image: '/images/earth/global/c.jpg' },
      { observed_at: '2026-11-21T04:00:00Z', image: '/elsewhere/d.jpg' },
    ],
  };
  it('오래된 순, 같은 시각 한 번, 시각·주소가 틀린 장은 뺌', () => {
    expect(framesFrom(json, '/images/earth/global/').map((f) => f.url)).toEqual(['/images/earth/global/a.jpg', '/images/earth/global/b.jpg']);
  });
  it('목록이 깨지면 빈 목록(구름 없이 바탕만)', () => {
    expect(framesFrom({ schema: 1 }, '/images/')).toEqual([]);
    expect(framesFrom('x', '/images/')).toEqual([]);
  });
});

describe('화면 시각의 사진 고르기', () => {
  const t0 = Date.UTC(2026, 10, 21);
  const frames = [0, 1, 2, 3].map((i) => ({ t: t0 + i * H, url: `${i}` }));
  it('사이: 앞뒤 두 장을 시각 비율로', () => {
    expect(trackAt(frames, t0 + 1.25 * H)).toEqual({ a: 1, b: 2, mix: 0.25, w: 1 });
    expect(trackAt(frames, t0 + H)).toEqual({ a: 1, b: 2, mix: 0, w: 1 });
  });
  it('가장 최근 뒤(수집 지연): 그 장 유지, 3시간 넘으면 겹 뺌', () => {
    expect(trackAt(frames, t0 + 3.6 * H)).toEqual({ a: 3, b: 3, mix: 0, w: 1 });
    expect(trackAt(frames, t0 + 3 * H + TRACK.holdAfterMs + 1).w).toBe(0);
  });
  it('가장 오래된 앞: 30분에 걸쳐 바탕으로, 그 앞은 바탕만', () => {
    expect(trackAt(frames, t0 - 15 * 60_000).w).toBeCloseTo(0.5, 9);
    expect(trackAt(frames, t0 - H).w).toBe(0);
  });
  it('사진이 없으면 null, 들고 있을 장 = 지금 두 장 + 다음 두 장(끝에서 멈춤)', () => {
    expect(trackAt([], t0)).toBeNull();
    expect(keepFor(trackAt(frames, t0 + 0.5 * H), 4)).toEqual([0, 1, 2, 3]);
    expect(keepFor(trackAt(frames, t0 + 2.5 * H), 4)).toEqual([2, 3]);
    expect(keepFor(null, 4)).toEqual([]);
  });
});