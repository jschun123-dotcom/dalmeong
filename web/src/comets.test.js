// 혜성 계약(#207, 계약 25절): 위치는 Horizons 표의 보간(표 밖이면 안 그림), 꼬리는 해 반대쪽, 파일이 이상하면 안 그림.
// 기대값은 표·기하에서 직접 계산한다.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { COMETS, cometAt, cometOptionsFromQuery, createComets, earthSunAu, parseComets, tailSamples, tailTipEq } from './comets.js';

const T0 = Date.parse('2026-11-20T00:00:00Z');
const H6 = 6 * 3_600_000;
const row = (i, ra, dec, mag = 13.8, r = 1.98, delta = 1.58) =>
  ({ t: new Date(T0 + i * H6).toISOString().replace('.000Z', 'Z'), ra, dec, mag, r, delta });
const BODY = { fetched_at: '2026-11-21T00:00:00Z', comets: [{ name: 'C/2026 A2 (Bok)', id: 'C/2026 A2', mag: 13.8,
  ephem: [row(0, 318.19038, 41.26764, 13.807), row(2, 318.99333, 40.51916, 13.803), row(1, 318.59286, 40.8935, 13.805)] }] };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const DEG = Math.PI / 180;

describe('파일 읽기', () => {
  it('정상 파일 → 시각 순으로', () => {
    const [c] = parseComets(BODY);
    expect(c.id).toBe('C/2026 A2');
    expect(c.rows.map((r) => r.ms)).toEqual([T0, T0 + H6, T0 + 2 * H6]);
  });
  it('이상한 파일·행은 뺌', () => {
    expect(parseComets(null)).toEqual([]);
    expect(parseComets({ comets: 'x' })).toEqual([]);
    const bad = { comets: [{ name: 'a', ephem: [row(0, 1, 1), { ...row(1, 2, 2), r: 'n.a.' }] }, { ephem: [] }] };
    expect(parseComets(bad)).toEqual([]); // 정상 행이 1개뿐 → 그 혜성 뺌
  });
  it('하늘 밖 위치(적경 0~360° 밖·적위 ±90° 밖)는 그리지 않음 — 경계값은 정상', () => {
    for (const [ra, dec] of [[0, 100], [10, -90.5], [360, 10], [-0.1, 10]]) {
      expect(parseComets({ comets: [{ name: 'x', ephem: [row(0, ra, dec), row(1, ra, dec)] }] })).toEqual([]);
    }
    const edge = parseComets({ comets: [{ name: 'x', ephem: [row(0, 0, 90), row(1, 359.9, -90)] }] });
    expect(edge[0].rows).toHaveLength(2);
    const oneBad = parseComets({ comets: [{ name: 'x', ephem: [row(0, 10, 10), row(1, 10, 95), row(2, 11, 11)] }] });
    expect(oneBad[0].rows.map((r) => r.dec)).toEqual([10, 11]); // 이상한 행만 버림
  });
});

describe('화면 시각의 위치', () => {
  const [c] = parseComets(BODY);
  it('표의 시각에서는 표 값 그대로', () => {
    expect(cometAt(c, T0 + H6).ra).toBeCloseTo(318.59286, 6);
    expect(cometAt(c, T0 + H6).dec).toBeCloseTo(40.8935, 6);
  });
  it('사이는 선형 보간', () => {
    const p = cometAt(c, T0 + H6 / 2);
    expect(p.ra).toBeCloseTo((318.19038 + 318.59286) / 2, 6);
    expect(p.mag).toBeCloseTo((13.807 + 13.805) / 2, 6);
    expect(Math.hypot(...p.dirEq)).toBeCloseTo(1, 12);
    expect(p.dirEq[2]).toBeCloseTo(Math.sin(p.dec * DEG), 12);
  });
  it('적경 359.9° → 0.1°는 0°를 지나 보간', () => {
    const [w] = parseComets({ comets: [{ name: 'w', ephem: [row(0, 359.9, 0), row(1, 0.1, 0)] }] });
    expect(cometAt(w, T0 + H6 / 2).ra).toBeCloseTo(0, 6);
  });
  it('표 밖이면 null(지어내지 않음)', () => {
    expect(cometAt(c, T0 - 1)).toBeNull();
    expect(cometAt(c, T0 + 2 * H6 + 1)).toBeNull();
  });
});

describe('꼬리 방향 = 해 반대쪽', () => {
  const sun = [1, 0, 0];
  it('해 반대편 혜성: 꼬리 끝도 같은 방향(정면으로 보여 짧음)', () => {
    const tip = tailTipEq({ dirEq: [-1, 0, 0], delta: 1, r: 2 }, sun, 0.05);
    expect(dot(tip, [-1, 0, 0])).toBeCloseTo(1, 9);
  });
  it('해와 90° 혜성: 꼬리 끝이 해에서 멀어지는 쪽, 각길이는 기하대로', () => {
    // 관측자→혜성 (0,1,0)·1 AU, 해 (1,0,0)·1 AU → r = √2, 해→혜성 = (−1,1)/√2
    const tip = tailTipEq({ dirEq: [0, 1, 0], delta: 1, r: Math.SQRT2 }, sun, 0.1);
    expect(tip[0]).toBeLessThan(0);
    const exp = [0 - 0.1 / Math.SQRT2, 1 + 0.1 / Math.SQRT2, 0];
    const el = Math.hypot(...exp);
    expect(tip[0]).toBeCloseTo(exp[0] / el, 9);
    expect(tip[1]).toBeCloseTo(exp[1] / el, 9);
  });
  it('근이 둘(모두 양수): 실제 해 거리에 가까운 근을 씀 — 해 (1,0)·혜성 (1.2,0.2) AU', () => {
    // 관측자 원점, 해 = (1,0,0)·1 AU, 혜성 = (1.2,0.2,0) → r = |(0.2,0.2)| = √0.08, 해→혜성 = (1,1)/√2
    const c = [1.2, 0.2, 0];
    const delta = Math.hypot(...c);
    const tail = 0.1;
    const tip = tailTipEq({ dirEq: c.map((x) => x / delta), delta, r: Math.hypot(0.2, 0.2) }, sun, tail, 1);
    const exp = [1.2 + tail / Math.SQRT2, 0.2 + tail / Math.SQRT2, 0];
    const el = Math.hypot(...exp);
    expect(tip[0]).toBeCloseTo(exp[0] / el, 9);
    expect(tip[1]).toBeCloseTo(exp[1] / el, 9);
  });
  it('지구–해 거리: 1월 초 근일점 약 0.983, 7월 초 원일점 약 1.017 AU', () => {
    expect(earthSunAu(Date.UTC(2026, 0, 3))).toBeCloseTo(0.9833, 3);
    expect(earthSunAu(Date.UTC(2026, 6, 6))).toBeCloseTo(1.0167, 3);
  });
  it('꼬리 점: 머리에서 끝으로, 끝으로 갈수록 흐림', () => {
    const s = tailSamples([0, 1, 0], [0, 0.99, 0.141], 4);
    expect(s).toHaveLength(4);
    expect(s.map((x) => x.k)).toEqual([...s.map((x) => x.k)].sort((a, b) => b - a));
    expect(s[3].k).toBe(0);
  });
});

describe('주소 옵션(연출 값 비교)', () => {
  it('기본·범위 안·범위 밖', () => {
    expect(cometOptionsFromQuery('')).toEqual({ showMag: COMETS.showMag, tailAu: COMETS.tailAu });
    expect(cometOptionsFromQuery('?cometmag=2&comettail=0.2')).toEqual({ showMag: 2, tailAu: 0.2 });
    expect(cometOptionsFromQuery('?cometmag=99&comettail=x')).toEqual({ showMag: COMETS.showMag, tailAu: COMETS.tailAu });
  });
});

describe('장면: 파일이 없거나 못 읽으면 안 그림, 정상이면 다시', () => {
  afterEach(() => vi.unstubAllGlobals());
  // 북쪽 하늘 위(장면 y = 적도 z)로 보이게: eqToScene = 적도 (x,y,z) → 장면 (x, z, y)
  const eqToScene = [[1, 0, 0], [0, 0, 1], [0, 1, 0]];
  const frame = { ms: T0 + H6, eqToScene, sunEq: [1, 0, 0] };
  const ok = () => vi.fn(async () => ({ ok: true, json: async () => BODY }));
  it.each([
    ['404', vi.fn(async () => ({ ok: false, json: async () => ({}) }))],
    ['통신 실패', vi.fn(async () => { throw new Error('down'); })],
    ['이상한 내용', vi.fn(async () => ({ ok: true, json: async () => ({ comets: 1 }) }))],
  ])('%s → 안 그림 → 정상 응답 뒤 다시', async (_, bad) => {
    const c = createComets({ radius: 100, pixelRatio: 1 });
    vi.stubGlobal('fetch', ok());
    await c.refresh();
    c.update(5, frame);
    expect(c.points.visible).toBe(true);
    expect(c.stats().shown).toEqual([{ id: 'C/2026 A2', mag: 13.8 }]);
    vi.stubGlobal('fetch', bad);
    await c.refresh();
    c.update(0.016, frame);
    expect(c.points.visible).toBe(false);
    vi.stubGlobal('fetch', ok());
    await c.refresh();
    c.update(5, frame);
    expect(c.points.visible).toBe(true);
  });
  it('지평선 아래·표 밖이면 안 그림', async () => {
    const c = createComets({ radius: 100, pixelRatio: 1 });
    vi.stubGlobal('fetch', ok());
    await c.refresh();
    c.update(5, { ...frame, eqToScene: [[1, 0, 0], [0, 0, -1], [0, 1, 0]] }); // 적위 +40° → 장면 아래
    expect(c.points.visible).toBe(false);
    c.update(5, { ...frame, ms: T0 + 3 * H6 });
    expect(c.points.visible).toBe(false);
  });
  it('#281: 넓게 볼 때(scope 0)는 숨김, 망원 때 fadeSec초에 걸쳐 나타나고 넓게 돌아가면 같은 빠르기로 사라짐', async () => {
    const c = createComets({ radius: 100, pixelRatio: 1 });
    vi.stubGlobal('fetch', ok());
    await c.refresh();
    c.update(5, { ...frame, scope: 0 });
    expect(c.points.visible).toBe(false);
    c.update(COMETS.fadeSec / 2, { ...frame, scope: 0.5 });
    expect(c.stats().fade).toBeCloseTo(0.5, 2); // 한 번에 켜지지 않음
    c.update(COMETS.fadeSec, { ...frame, scope: 0.5 });
    expect(c.stats().fade).toBe(1);
    c.update(COMETS.fadeSec / 4, { ...frame, scope: 0 });
    expect(c.stats().fade).toBeCloseTo(0.75, 2); // 한 번에 꺼지지 않음
    expect(c.points.visible).toBe(true);
    c.update(COMETS.fadeSec, { ...frame, scope: 0 });
    expect(c.points.visible).toBe(false);
  });
});
