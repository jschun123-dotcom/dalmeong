// 유성·번개 계약(#207, 계약 26절): 화면 시각이 기록의 시각을 지날 때만, 지구 앞쪽의 밤인 곳에만 그린다.
// 기대값은 좌표 규칙(지구 고정 → 항성시 회전 → 원판 축)에서 직접 계산한다.
import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EARTH_RADIUS_KM, gmstDeg } from './sky-clock.js';
import {
  SKY_EVENTS, createSkyEvents, crossed, eventView, latLonToEcef, meteorTrack, parseLightning, parseMeteors, skyEventOptionsFromQuery,
} from './sky-events.js';

const T = Date.parse('2026-11-22T16:31:57Z');
// 관측자가 적도 +x 쪽에서 봄: 원판 동 = +y, 북 = +z, 관측자 쪽 = +x
const BASIS = { east: [0, 1, 0], north: [0, 0, 1], toObs: [1, 0, 0] };
const SUN_BEHIND = [-1, 0, 0]; // 해가 지구 뒤 → 보이는 면이 밤
const SUN_FRONT = [1, 0, 0];
/** 그 시각 적도 방향 lonEqDeg(적경)의 자리가 되는 경도 */
const lonFor = (ms, raDeg) => ((raDeg - gmstDeg(ms) + 540) % 360) - 180;
const FIELDS = ['id', 't', 'lat0', 'lon0', 'h0', 'lat1', 'lon1', 'h1', 'mag'];
const met = (id, t, lat, lon) => [id, t, lat, lon, 100, lat + 0.1, lon, 85, -1];

describe('좌표', () => {
  it('위경도·높이 → 지구 고정 벡터', () => {
    expect(latLonToEcef(0, 0)).toEqual([1, 0, 0]);
    latLonToEcef(90, 45).forEach((c, i) => expect(c).toBeCloseTo([0, 0, 1][i], 12));
    expect(Math.hypot(...latLonToEcef(10, 20, 100))).toBeCloseTo(1 + 100 / EARTH_RADIUS_KM, 12);
  });
  it('관측자 쪽 밤이면 보이고, 낮·지구 뒤는 안 보임, 뒤라도 원판 밖(가장자리 너머)은 보임', () => {
    const front = latLonToEcef(0, lonFor(T, 0));
    const v = eventView(front, T, BASIS, SUN_BEHIND);
    expect(v.visible).toBe(true);
    expect(v.disc[2]).toBeCloseTo(1, 9);
    expect(eventView(front, T, BASIS, SUN_FRONT).visible).toBe(false); // 낮
    expect(eventView(latLonToEcef(0, lonFor(T, 180)), T, { ...BASIS }, SUN_FRONT).visible).toBe(false); // 지구 뒤(그쪽은 밤)
    // 지구 뒤쪽 높이 300 km·원판 가장자리 너머(|xy| > 1) — 북극 위 높은 곳
    const limb = latLonToEcef(85, lonFor(T, 180), 3000);
    const lv = eventView(limb, T, BASIS, [0, 0, -1]);
    expect(Math.hypot(lv.disc[0], lv.disc[1])).toBeGreaterThan(1);
    expect(lv.visible).toBe(true);
  });
});

describe('파일 읽기', () => {
  it('유성: 열 이름으로, 시각 순, 이상하면 []', () => {
    const m = parseMeteors({ fields: FIELDS, meteors: [met('b', '2026-11-22T17:00:00Z', 1, 2), met('a', '2026-11-22T16:31:57Z', 38.9, 130.2), ['x', 'bad']] });
    expect(m.map((x) => x.ms)).toEqual([T, Date.parse('2026-11-22T17:00:00Z')]);
    expect(m[0].a).toEqual([38.9, 130.2, 100]);
    expect(parseMeteors({ fields: ['t'], meteors: [] })).toEqual([]);
    expect(parseMeteors(null)).toEqual([]);
  });
  it('번개: 칸의 플래시를 10분에 고르게 폄', () => {
    const f = parseLightning({ buckets: { '2026-11-22T18:00:00Z': [[10, -60], [20, -70]], bad: [[1, 1]] } });
    const t0 = Date.parse('2026-11-22T18:00:00Z');
    expect(f.map((x) => x.ms - t0)).toEqual([150_000, 450_000]);
    expect(parseLightning({ buckets: [] })).toEqual([]);
  });
});

describe('화면 시각이 지날 때만', () => {
  const list = [{ ms: 10 }, { ms: 20 }, { ms: 30 }];
  it('(이전, 지금] 사이', () => {
    expect(crossed(list, 10, 30).map((x) => x.ms)).toEqual([20, 30]);
    expect(crossed(list, 9, 10).map((x) => x.ms)).toEqual([10]);
  });
  it('뒤로 가거나 크게 뛰면 건너뜀(한꺼번에 쏟아지지 않게)', () => {
    expect(crossed(list, 30, 10)).toEqual([]);
    expect(crossed(list, 0, 31, 20)).toEqual([]);
  });
});

describe('장면', () => {
  afterEach(() => vi.unstubAllGlobals());
  const frame = (ms, sunEq = SUN_BEHIND) => ({ ms, basis: BASIS, sunEq });
  const body = { fields: FIELDS, meteors: [met('a', '2026-11-22T16:31:57Z', 0, lonFor(T, 0))] };
  const stub = (meteors, ok = true) => vi.stubGlobal('fetch', vi.fn(async (url) => ({
    ok, json: async () => (url.includes('meteors') ? meteors : { buckets: {} }),
  })));
  it('#281: 지나는 프레임부터 유성은 2프레임만 깜빡(첫 프레임이 더 밝음), 그다음 프레임에 사라짐', async () => {
    stub(body);
    const ev = createSkyEvents({ radius: 10 });
    await ev.refresh();
    ev.update(0.016, frame(T - 1000));
    expect(ev.points.visible).toBe(false);
    const bright = () => Math.max(...ev.points.geometry.attributes.color.array.slice(0, 12));
    ev.update(0.016, frame(T + 1000));
    expect(ev.stats().shown.meteors).toBe(1);
    expect(ev.points.visible).toBe(true);
    const first = bright();
    ev.update(0.016, frame(T + 1016));
    expect(ev.points.visible).toBe(true);
    expect(bright()).toBeLessThan(first);
    ev.update(0.016, frame(T + 1032));
    expect(ev.points.visible).toBe(false);
  });
  it('#281: 프레임 수로 세므로 느린 화면(한 프레임 0.1초)에서도 한 번은 보임', async () => {
    stub(body);
    const ev = createSkyEvents({ radius: 10 });
    await ev.refresh();
    ev.update(0.1, frame(T - 1000));
    ev.update(0.1, frame(T + 1000));
    expect(ev.points.visible).toBe(true);
    expect(SKY_EVENTS.meteorFrames).toBe(2);
    expect(SKY_EVENTS.flashFrames).toBe(1);
  });
  it('낮 쪽·크게 뛴 시각·파일 없음이면 안 그림', async () => {
    stub(body);
    const day = createSkyEvents({ radius: 10 });
    await day.refresh();
    day.update(0.016, frame(T - 1000, SUN_FRONT));
    day.update(0.1, frame(T + 1000, SUN_FRONT));
    expect(day.stats().shown.meteors).toBe(0);
    const jump = createSkyEvents({ radius: 10 });
    await jump.refresh();
    jump.update(0.016, frame(T - 3_600_000));
    jump.update(0.1, frame(T + 1000));
    expect(jump.stats().shown.meteors).toBe(0);
    stub(body, false);
    const none = createSkyEvents({ radius: 10 });
    await none.refresh();
    none.update(0.016, frame(T - 1000));
    none.update(0.1, frame(T + 1000));
    expect(none.stats()).toMatchObject({ meteors: 0, shown: { meteors: 0 } });
  });
  // PR #256 검토 1: 점은 지구 고정 좌표 — 자전을 따라 원판 위에서 움직이고, 지구 뒤로 넘어가면 꺼짐
  it('살아 있는 동안 자전을 따라 자리가 옮겨 가고, 지구 뒤로 가면 꺼짐', async () => {
    stub(body);
    const ev = createSkyEvents({ radius: 10 });
    await ev.refresh();
    ev.update(0.016, frame(T - 1000));
    ev.update(0.01, frame(T));
    const pos = () => Array.from(ev.points.geometry.attributes.position.array.slice(0, 3));
    const x0 = pos()[0]; // 원판 x = 동쪽
    ev.update(0.01, frame(T + 600_000)); // 화면 10분 뒤(자전 2.5°) — 동쪽으로 옮겨 감
    const x1 = pos()[0];
    expect(x1).toBeGreaterThan(x0 + 10 * Math.sin(2 * Math.PI / 180));
    const back = 6 * 3_600_000; // 화면 6시간 뒤 — 자전 90°로 원판 가장자리 너머 뒤쪽(가려짐). 큰 점프가 아니게 조금씩
    for (let t = 600_000; t <= back; t += 600_000) ev.update(0.0001, frame(T + t));
    expect(ev.points.geometry.drawRange.count).toBe(0);
    expect(ev.points.visible).toBe(false);
  });
  // PR #256 세 번째 검토 ①: 밤낮 경계에 걸친 궤적은 통째로 버리지 않고 밤 쪽 점만 그림
  it('밤낮 경계를 걸치는 유성: 띄우고 밤 쪽 점만 그림', async () => {
    // 원판 한가운데(적경 0°)를 서→동으로 지나는 궤적, 해는 동쪽(+y) — 서쪽 절반은 밤, 동쪽 절반은 낮
    const cross = { fields: FIELDS, meteors: [['x', '2026-11-22T16:31:57Z', 0, lonFor(T, -3), 100, 0, lonFor(T, 3), 85, -1]] };
    stub(cross);
    const ev = createSkyEvents({ radius: 10 });
    await ev.refresh();
    ev.update(0.016, frame(T - 1000, [0, 1, 0]));
    ev.update(0.01, frame(T, [0, 1, 0]));
    expect(ev.stats().shown.meteors).toBe(1);
    const n = ev.points.geometry.drawRange.count;
    expect(n).toBeGreaterThan(0);
    expect(n).toBeLessThan(SKY_EVENTS.meteorPoints);
    const xs = Array.from(ev.points.geometry.attributes.position.array.slice(0, n * 3)).filter((_, i) => i % 3 === 0);
    for (const x of xs) expect(x).toBeLessThan(0); // 원판 x = 동쪽 — 그린 점은 모두 서쪽(밤)
  });
  it('출처 패널이 번개 표본 시각 펼치기를 연출로 밝힘', () => {
    const main = readFileSync(new URL('./main.js', import.meta.url), 'utf8');
    expect(main).toMatch(/번개 = NOAA GOES-19 GLM[^']*20초 표본을 그 10분에 고르게 펼친 시각은 연출/);
  });
  it('밤에서 낮 쪽으로 넘어가면(해 방향이 바뀜) 그 프레임에 꺼짐', async () => {
    stub(body);
    const ev = createSkyEvents({ radius: 10 });
    await ev.refresh();
    ev.update(0.016, frame(T - 1000));
    ev.update(0.01, frame(T));
    expect(ev.points.visible).toBe(true);
    ev.update(0.01, frame(T + 1000, SUN_FRONT));
    expect(ev.points.visible).toBe(false);
  });
  // PR #256 검토 2: 되감기·30분 넘는 점프면 보이던 것도 바로 지움
  it.each([['되감기', -60_000], ['큰 점프', SKY_EVENTS.maxJumpMs + 60_000]])('%s면 보이던 유성도 바로 사라짐', async (_, d) => {
    stub(body);
    const ev = createSkyEvents({ radius: 10 });
    await ev.refresh();
    ev.update(0.016, frame(T - 1000));
    ev.update(0.01, frame(T));
    expect(ev.stats().live).toBe(1);
    ev.update(0.01, frame(T + d));
    expect(ev.stats().live).toBe(0);
    expect(ev.points.visible).toBe(false);
  });
  it('주소 옵션 ?flashk=', () => {
    expect(skyEventOptionsFromQuery('?flashk=2')).toEqual({ brightness: 2 });
    expect(skyEventOptionsFromQuery('?flashk=9')).toEqual({ brightness: SKY_EVENTS.brightness });
    expect(skyEventOptionsFromQuery('')).toEqual({ brightness: SKY_EVENTS.brightness });
  });
  it('#281 사람 11/23: 기본은 아주 약하게(밝기 배율 0.3 이하·점 2px 이하, 예전 1·2.5px)', () => {
    expect(SKY_EVENTS.brightness).toBeLessThanOrEqual(0.3);
    expect(SKY_EVENTS.brightness).toBeGreaterThan(0);
    expect(SKY_EVENTS.sizePx).toBeLessThanOrEqual(2);
  });
});

describe('유성 궤적 보간', () => {
  const lonOf = (p) => Math.atan2(p[1], p[0]) / (Math.PI / 180);
  const latOf = (p) => Math.asin(p[2] / Math.hypot(...p)) / (Math.PI / 180);
  const hOf = (p) => (Math.hypot(...p) - 1) * EARTH_RADIUS_KM;
  it('날짜변경선 179.9° → −179.9°: 짧은 쪽(경도 ±180° 근처)으로 지남', () => {
    const t = meteorTrack([10, 179.9, 100], [10, -179.9, 80], 5);
    expect(t).toHaveLength(5);
    for (const p of t) expect(Math.abs(lonOf(p))).toBeGreaterThan(179.8);
    expect(lonOf(t[0])).toBeCloseTo(179.9, 6);
    expect(lonOf(t[4])).toBeCloseTo(-179.9, 6);
  });
  it('끝점은 기록 그대로, 높이는 선형', () => {
    const t = meteorTrack([30, 120, 100], [31, 121, 80], 3);
    expect(latOf(t[0])).toBeCloseTo(30, 6);
    expect(latOf(t[2])).toBeCloseTo(31, 6);
    expect(lonOf(t[2])).toBeCloseTo(121, 6);
    expect(hOf(t[0])).toBeCloseTo(100, 6);
    expect(hOf(t[1])).toBeCloseTo(90, 6);
    expect(hOf(t[2])).toBeCloseTo(80, 6);
  });
});
