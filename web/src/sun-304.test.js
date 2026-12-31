// 망원 해 304Å·플레어 둘레 밝아짐 계약(#245, 계약 27절). 기대값은 규칙(파장·폴더·곧은 오르내림·로그 세기)에서 계산한다.
import { describe, expect, it } from 'vitest';
import { RETRY_MS, SUN304, createSun304Cache, flareGlowAt, flareGlowFromQuery, flareScale, parseSun304, step304, use304, want304 } from './sun-304.js';

const NOW = Date.parse('2026-11-24T06:05:00Z');
const list = (over = {}) => ({
  schema: 1, instrument: 'SDO/AIA', wavelength_a: 304, interval_minutes: 60, disk_fraction: 0.79,
  frames: [
    { observed_at: '2026-11-24T04:00:00Z', image: '/images/sun/304/20261124T040000Z.jpg' },
    { observed_at: '2026-11-24T05:00:00Z', image: '/images/sun/304/20261124T050000Z.jpg' },
  ],
  ...over,
});

describe('304Å 목록 읽기', () => {
  it('정상 → 두 장, 304/ 폴더 주소 그대로', () => {
    const got = parseSun304(list(), NOW);
    expect(got.frames.map((f) => f.url)).toEqual(['/images/sun/304/20261124T040000Z.jpg', '/images/sun/304/20261124T050000Z.jpg']);
    expect(got.meta.wavelengthA).toBe(304);
  });
  it('파장이 304가 아니거나(193 목록을 잘못 줌) 형식이 틀리면 null → 망원도 193Å 그대로', () => {
    expect(parseSun304(list({ wavelength_a: 193 }), NOW)).toBeNull();
    expect(parseSun304(list({ wavelength_a: undefined }), NOW)).toBeNull();
    expect(parseSun304(list({ schema: 2 }), NOW)).toBeNull();
    expect(parseSun304(null, NOW)).toBeNull();
  });
  it('304/ 폴더 밖 사진은 뺌 — 남은 장이 2장 미만이면 null', () => {
    const one = list();
    one.frames[0].image = '/images/sun/20261124T040000Z.jpg';
    expect(parseSun304(one, NOW)).toBeNull();
  });
  it('섞인 목록: 304/ 밖 최신 사진은 빼고, 남은 304Å 최신이 7일 넘었으면 null(Codex 96d1c5d 지적 1)', () => {
    const mixed = list({ frames: [
      { observed_at: '2026-11-16T04:00:00Z', image: '/images/sun/304/20261116T040000Z.jpg' },
      { observed_at: '2026-11-16T05:00:00Z', image: '/images/sun/304/20261116T050000Z.jpg' },
      { observed_at: '2026-11-24T05:00:00Z', image: '/images/sun/20261124T050000Z.jpg' }, // 193Å 최신
    ] });
    expect(parseSun304(mixed, NOW)).toBeNull(); // 304Å 최신 11/16 05:00 → 8일 1시간 전
    mixed.frames[1].observed_at = '2026-11-17T07:00:00Z'; // 304Å 최신이 7일 안(6일 23시간 5분 전)
    expect(parseSun304(mixed, NOW).frames.map((f) => f.url)).toEqual(['/images/sun/304/20261116T040000Z.jpg', '/images/sun/304/20261116T050000Z.jpg']);
  });
  it('마지막 사진이 7일 넘게 지났으면 null(193Å 목록과 같은 규칙)', () => {
    expect(parseSun304(list(), NOW + 8 * 86_400_000)).toBeNull();
  });
});

describe('193Å → 304Å 천천히 바뀜', () => {
  it('easeSec초에 0 → 1, 돌아갈 때도 같은 속도, 범위 안', () => {
    expect(step304(0, true, SUN304.easeSec / 2)).toBeCloseTo(0.5, 12);
    expect(step304(0.5, true, SUN304.easeSec)).toBe(1);
    expect(step304(1, false, SUN304.easeSec / 4)).toBeCloseTo(0.75, 12);
    expect(step304(0.1, false, 10)).toBe(0);
    expect(step304(0.3, true, -1)).toBe(0.3); // 거꾸로 가는 시간은 무시
    expect(SUN304.easeSec).toBeGreaterThanOrEqual(1); // 갑작스러운 변화 없이(결정 008)
  });
});

describe('플레어 둘레 밝아짐(연출, GOES 실제 기록 시각)', () => {
  const T = Date.parse('2026-11-19T13:14:00Z');
  const MIN = 60_000;
  const f = (flux, end = 26) => ({ flux, beginT: T, maxT: T + 10 * MIN, endT: end === null ? NaN : T + end * MIN });
  it('세기 배율: M1 = 0.5, X1 = 1, 그 사이는 로그, X 넘으면 1, M 미만은 0', () => {
    expect(flareScale(1e-5)).toBe(0.5);
    expect(flareScale(1e-4)).toBe(1);
    expect(flareScale(Math.sqrt(1e-5 * 1e-4))).toBeCloseTo(0.75, 12);
    expect(flareScale(5e-4)).toBe(1);
    expect(flareScale(9e-6)).toBe(0);
    expect(flareScale(NaN)).toBe(0);
  });
  it('시작 0 → 정점 최대 → 끝 0, 곧게', () => {
    const x = [f(1e-4)];
    expect(flareGlowAt(x, T - 1)).toBe(0);
    expect(flareGlowAt(x, T)).toBe(0);
    expect(flareGlowAt(x, T + 5 * MIN)).toBeCloseTo(0.5, 12);
    expect(flareGlowAt(x, T + 10 * MIN)).toBe(1);
    expect(flareGlowAt(x, T + 18 * MIN)).toBeCloseTo(0.5, 12); // 정점 10분 ~ 끝 26분의 가운데
    expect(flareGlowAt(x, T + 26 * MIN)).toBe(0);
    expect(flareGlowAt(x, T + 27 * MIN)).toBe(0);
  });
  it('끝 시각이 없으면 정점 + 오르기 × 2(최소 10분), 여러 개면 큰 것', () => {
    expect(flareGlowAt([f(1e-5, null)], T + 20 * MIN)).toBeCloseTo(0.5 * 0.5, 12); // 끝 = 30분, 20분은 내려가기 가운데
    const quick = { flux: 1e-4, beginT: T, maxT: T + MIN, endT: NaN }; // 오르기 1분 → 끝은 정점 + 10분
    expect(flareGlowAt([quick], T + 6 * MIN)).toBeCloseTo(0.5, 12);
    expect(flareGlowAt([f(1e-5), f(1e-4)], T + 10 * MIN)).toBe(1);
  });
  it('시각이 숫자가 아니거나 목록이 없으면 0', () => {
    expect(flareGlowAt([f(1e-4)], NaN)).toBe(0);
    expect(flareGlowAt(null, T)).toBe(0);
  });
  it('?flareglow=0~1, 범위 밖·숫자 아님은 기본값', () => {
    expect(flareGlowFromQuery('?flareglow=0')).toBe(0);
    expect(flareGlowFromQuery('?flareglow=1')).toBe(1);
    for (const q of ['', '?flareglow=', '?flareglow=1.1', '?flareglow=-0.1', '?flareglow=x']) expect(flareGlowFromQuery(q)).toBe(SUN304.glow);
  });
});

// Codex baec6e2 지적 1·2: 목록이 없거나 무효(7일 넘음)면 304Å를 버리고 193Å로, 못 받은 사진은 지웠다가 다시 요청
function fakeStore() {
  let t = 0;
  const calls = [];
  const disposed = [];
  const store = createSun304Cache({
    load: (url, ok, fail) => { const h = { url }; calls.push({ url, ok, fail, h }); return h; },
    dispose: (h) => disposed.push(h.url),
    now: () => t,
  });
  return { store, calls, disposed, advance: (ms) => { t += ms; } };
}
const urls = list().frames.map((f) => f.image);
/** 섞는 양을 secs초 동안 0.1초씩 */
const run = (amt, want, secs) => { for (let i = 0; i < secs * 10; i++) amt = step304(amt, want, 0.1); return amt; };

describe('304Å 목록이 없거나 무효면 193Å로 돌아감(지적 1)', () => {
  it('보이던 중 새 목록이 7일 넘어 무효 → 목록 비움 → 화면 시각 두 장 없음 → 2.5초에 걸쳐 0(193Å), 그 전엔 갑자기 안 바뀜', () => {
    const { store } = fakeStore();
    store.setList(parseSun304(list(), NOW).frames);
    expect(store.frames).toHaveLength(2);
    const pair = urls;
    expect(want304({ a: urls[0], b: urls[1] }, pair, store.failed)).toBe(true);
    store.setList(parseSun304(list(), NOW + 8 * 86_400_000)); // null
    expect(store.frames).toEqual([]);
    const want = want304(null, pair, store.failed);
    expect(want).toBe(false);
    expect(run(1, want, 1)).toBeGreaterThan(0.5); // 1초 뒤에도 아직(천천히)
    expect(run(1, want, SUN304.easeSec)).toBe(0);
  });
  it('목록을 못 받음(null) → 비움, 다시 정상 목록 → 다시 두 장', () => {
    const { store } = fakeStore();
    store.setList(parseSun304(list(), NOW).frames);
    store.setList(null);
    expect(store.frames).toEqual([]);
    store.setList(parseSun304(list(), NOW).frames);
    expect(store.frames.map((f) => f.url)).toEqual(urls);
  });
});

describe('304Å 사진 못 받음 → 지우고 다시 요청(지적 2)', () => {
  it('실패한 장은 들고 있지 않고, RETRY_MS 안에는 다시 요청하지 않으며, 지나면 다시 요청 → 받으면 준비됨', () => {
    const { store, calls, disposed, advance } = fakeStore();
    store.hold(urls);
    expect(calls.map((c) => c.url)).toEqual(urls);
    calls[0].fail();
    calls[1].ok();
    expect(store.failed(urls[0])).toBe(true);
    expect(store.held()).toEqual([urls[1]]);
    expect(disposed).toEqual([urls[0]]);
    store.hold(urls);
    expect(calls).toHaveLength(2); // 아직 다시 요청 안 함
    advance(RETRY_MS);
    store.hold(urls);
    expect(calls).toHaveLength(3);
    expect(calls[2].url).toBe(urls[0]);
    calls[2].ok();
    expect(store.ready(urls[0])).toBe(true);
    expect(store.failed(urls[0])).toBe(false);
  });
  it('화면 시각의 두 장 중 하나를 못 받았으면 예전 두 장을 붙잡지 않고 193Å로(섞는 양 0으로)', () => {
    const { store, calls } = fakeStore();
    const oldPair = ['/images/sun/304/old1.jpg', '/images/sun/304/old2.jpg'];
    store.hold([...urls, ...oldPair]);
    calls[0].fail();
    const want = want304({ a: urls[0], b: urls[1] }, oldPair, store.failed);
    expect(want).toBe(false);
    expect(run(1, want, SUN304.easeSec)).toBe(0);
  });
  it('버린 뒤에 늦게 온 완료·실패 알림은 무시', () => {
    const { store, calls } = fakeStore();
    store.hold(urls);
    store.hold([]);
    calls[0].ok();
    calls[1].fail();
    expect(store.held()).toEqual([]);
    expect(store.failed(urls[1])).toBe(false);
  });
});

describe('망원 304Å 꺼 둠(#281, 사람 11/23: 193Å 하나로)', () => {
  it('기본은 꺼 둠', () => {
    expect(SUN304.enabled).toBe(false);
    expect(use304('')).toBe(false);
    expect(use304('?tune=1')).toBe(false);
  });
  it('?sun304=1일 때만 켬(비교용)', () => {
    expect(use304('?sun304=1')).toBe(true);
    expect(use304('?sun304=0')).toBe(false);
    expect(use304('?sun304=yes')).toBe(false);
  });
  it('켜 둔 설정이면 주소 옵션 없이도 켬', () => {
    expect(use304('', true)).toBe(true);
  });
});
