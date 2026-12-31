// 계약 29절(#177) 화면 쪽: 목록 읽기(못 쓰면 null → 4일 타임랩스 그대로, 틀린 장만 뺌), 재생(두 장 섞기, 한 바퀴 이음,
// 다음 장이 없으면 기다림 — 빈 사진·건너뛰기 없이), 들고 있는 장은 몇 장만
import { describe, expect, it } from 'vitest';
import { LIVE, createLiveFeed, createLivePlayer, liveHold, liveStatus, livePair, parseSunLive, stepLivePos } from './sun-live.js';
import { createSun304Cache } from './sun-304.js';

const T0 = Date.parse('2026-11-23T12:02:00Z');
const NOW = Date.parse('2026-11-23T14:15:00Z');
const frame = (k) => {
  const iso = new Date(T0 + k * 120_000).toISOString().replace('.000', '');
  return { observed_at: iso, image: `/images/sun/live/${iso.replace(/[-:]/g, '')}.jpg` };
};
const doc = (n = 30, extra = {}) => ({ schema: 1, instrument: 'SDO/AIA', wavelength_a: 193, frames: Array.from({ length: n }, (_, k) => frame(k)), ...extra });

describe('live.json 읽기', () => {
  it('오래된 순 [{url, t}]', () => {
    const got = parseSunLive(doc(), NOW);
    expect(got).toHaveLength(30);
    expect(got[0]).toEqual({ url: frame(0).image, t: T0 });
    expect(got.every((f, i) => i === 0 || f.t > got[i - 1].t)).toBe(true);
  });
  it('목록 전체를 못 쓰면 null', () => {
    for (const bad of [null, {}, doc(30, { schema: 2 }), doc(30, { instrument: 'X' }), doc(30, { wavelength_a: 304 }), doc(30, { frames: {} })]) {
      expect(parseSunLive(bad, NOW)).toBeNull();
    }
  });
  it('틀린 장(Z 없음·다른 폴더)만 뺌, 남은 장이 minFrames 미만이면 null', () => {
    const d = doc(12);
    d.frames[0] = { ...d.frames[0], observed_at: '2026-11-23T12:02:00' };
    d.frames[1] = { ...d.frames[1], image: '/images/sun/20261123T120400Z.jpg' };
    expect(parseSunLive(d, NOW)).toHaveLength(10);
    d.frames[2] = { ...d.frames[2], image: 'https://x/y.jpg' };
    expect(LIVE.minFrames).toBe(10);
    expect(parseSunLive(d, NOW)).toBeNull();
  });
  it('마지막 장이 6시간 넘게 지났으면 null, 6시간 안이면 그대로', () => {
    const last = T0 + 29 * 120_000;
    expect(parseSunLive(doc(), last + LIVE.maxAgeMs)).toHaveLength(30);
    expect(parseSunLive(doc(), last + LIVE.maxAgeMs + 1000)).toBeNull();
  });
});

describe('재생', () => {
  const all = () => true;
  it('두 장 섞기, 마지막 → 처음도 섞어 이음', () => {
    expect(livePair(2.25, 30)).toEqual({ a: 2, b: 3, mix: 0.25 });
    expect(livePair(29.5, 30)).toEqual({ a: 29, b: 0, mix: 0.5 });
    expect(livePair(30.5, 30)).toEqual({ a: 0, b: 1, mix: 0.5 });
  });
  it(`loopSec(${LIVE.loopSec}초)에 한 바퀴`, () => {
    let pos = 0;
    const dt = 1 / 30;
    const steps = Math.round(LIVE.loopSec / dt);
    for (let i = 0; i < steps - 3; i++) pos = stepLivePos(pos, dt, 30, all);
    expect(pos).toBeGreaterThan(29.5); // 한 바퀴 거의 다
    for (let i = 0; i < 6; i++) pos = stepLivePos(pos, dt, 30, all);
    expect(pos).toBeLessThan(1); // 한 바퀴 돌아 처음
  });
  it('지금 두 장이 없으면 움직이지 않고, 다음 칸의 장이 없으면 그 앞에서 기다림', () => {
    expect(stepLivePos(3.4, 1, 30, (i) => i !== 4)).toBe(3);
    const ready = (i) => i <= 5; // 6번 아직
    const p = stepLivePos(4.9, 1, 30, ready);
    expect(p).toBeGreaterThan(4.9);
    expect(p).toBeLessThan(5);
    expect(stepLivePos(p, 1, 30, (i) => i <= 6)).toBeGreaterThan(5); // 받아지면 다시 감
    expect(stepLivePos(4.5, 10, 30, all)).toBeLessThan(6); // 오래 멈췄다 와도 한 걸음에 한 칸까지만(건너뛰지 않음)
  });
  it('들고 있는 장: 지금 두 장 + 앞으로 lookahead장, 한 바퀴 넘으면 처음으로', () => {
    expect(liveHold(3.5, 30, 2)).toEqual([3, 4, 5, 6]);
    expect(liveHold(28.2, 30, 2)).toEqual([28, 29, 0, 1]);
    expect(liveHold(0, 3, 5)).toEqual([0, 1, 2]); // 장 수보다 많이 들지 않음
  });
});

// Codex 92468ba ②: 다음 사진이 404(수집기 정리와 엇갈림)여도 재생이 멈추지 않고, 계속 실패하면 4일 타임랩스로(on = false)
describe('재생기 + 사진 들고 있기(404 연동)', async () => {
  const { createSun304Cache } = await import('./sun-304.js');
  const { createLivePlayer } = await import('./sun-live.js');
  /** 가짜 사진 받기: missing에 든 주소는 실패(404), 나머지는 바로 성공 */
  function setup(n, missing = new Set()) {
    const calls = [];
    const store = createSun304Cache({
      load: (url, ok, fail) => { calls.push(url); (missing.has(url) ? fail : ok)(); return { url }; },
      dispose: () => {},
      now: () => 0,
    });
    const player = createLivePlayer(store);
    const frames = Array.from({ length: n }, (_, k) => ({ url: `/images/sun/live/${k}.jpg`, t: T0 + k * 120_000 }));
    player.setFrames(frames);
    return { player, store, frames, calls };
  }
  const run = (player, sec, dt = 1 / 30) => {
    let r;
    for (let t = 0; t < sec; t += dt) r = player.step(dt, true);
    return r;
  };

  it('모두 있으면 한 바퀴 돌며 두 장을 계속 바꿈', () => {
    const { player } = setup(30);
    const seen = new Set();
    for (let t = 0; t < LIVE.loopSec; t += 1 / 30) { const r = player.step(1 / 30, true); if (r.show) seen.add(r.show.a); }
    expect(seen.size).toBe(30);
    expect(player.step(1 / 30, true).on).toBe(true);
  });

  it('가운데 한 장이 404면 그 장을 빼고 계속 돎(멈추지 않음), 목록 다시 받기 요청', () => {
    const { player } = setup(30, new Set(['/images/sun/live/5.jpg']));
    let asked = false;
    const seen = new Set();
    for (let t = 0; t < LIVE.loopSec * 1.5; t += 1 / 30) {
      const r = player.step(1 / 30, true);
      asked ||= r.needList;
      if (r.show) seen.add(r.show.a);
    }
    expect(asked).toBe(true);
    expect(player.frames).toHaveLength(29);
    expect(seen.has('/images/sun/live/5.jpg')).toBe(false);
    expect(seen.has('/images/sun/live/6.jpg') && seen.has('/images/sun/live/29.jpg')).toBe(true); // 5번 뒤로도 감
    expect(player.step(1 / 30, true).on).toBe(true);
  });

  it('너무 많이 실패하면(남은 장 < minFrames) 목록을 버림 → on = false(4일 타임랩스로)', () => {
    const missing = new Set(Array.from({ length: 25 }, (_, k) => `/images/sun/live/${k + 3}.jpg`));
    const { player } = setup(30, missing);
    const r = run(player, LIVE.loopSec);
    expect(player.frames).toBeNull();
    expect(r.on).toBe(false); // sun.js가 2.5초에 걸쳐 겹치기를 내림(지금 두 장은 그동안만 들고 있음)
    player.release(true);
    expect(player.step(1 / 30, true)).toEqual({ show: null, on: false, needList: false });
  });

  it('망원이 아니면 받지도 바꾸지도 않음', () => {
    const { player, calls } = setup(30);
    expect(player.step(1 / 30, false)).toEqual({ show: null, on: false, needList: false });
    expect(calls).toHaveLength(0);
  });
});

// #177 '서버 v0.12.0에서 1인칭 망원으로 해를 봐도 안 움직임'(사람 11/24 03:4x) 점검: 조건 → 목록 받기 → 재생 진행을 한 줄로
describe('망원 일렁임 통합: 조건 만족 → 목록 받기 → 재생 진행', () => {
  const NOW = Date.parse('2026-11-23T18:34:13Z');
  // 11/24 03:3x 서버 live.json과 같은 모양: 30장, 2분 칸, 마지막 장이 약 1시간 전
  const serverList = () => ({
    schema: 1, instrument: 'SDO/AIA', wavelength_a: 193, window_minutes: 60, interval_minutes: 2,
    frames: Array.from({ length: 30 }, (_, i) => {
      const t = Date.parse('2026-11-23T16:33:53Z') + i * 2 * 60_000;
      const iso = new Date(t).toISOString().replace('.000', '');
      return { observed_at: iso, image: `/images/sun/live/${iso.replace(/[-:]/g, '')}.jpg` };
    }),
  });
  function setup(list = serverList()) {
    const loads = []; // 사진 받기(three.js TextureLoader 대신): 부를 때마다 끝내기 함수를 쌓음
    const store = createSun304Cache({ load: (url, ok) => { loads.push({ url, ok }); return { url }; }, dispose() {} });
    const player = createLivePlayer(store);
    let t = 0;
    const asked = [];
    const feed = createLiveFeed({ player, fetchJson: async (url) => { asked.push(url); return list; }, now: () => NOW, clock: () => t });
    const finishLoads = () => { while (loads.length) loads.shift().ok(); };
    /** sec초 동안 30fps로 돌리며 사진은 바로 받아짐. 보인 두 장의 앞 장 주소를 모음 */
    const run = (sec, want = true) => {
      const shown = new Set();
      let last = null;
      for (let i = 0; i < sec * 30; i++) {
        t += 1000 / 30;
        last = feed.step(1 / 30, want);
        finishLoads();
        if (last.show) shown.add(last.show.a);
      }
      return { shown, last };
    };
    return { feed, player, asked, run, advance: (ms) => { t += ms; } };
  }

  it('조건이 아니면(넓게 보기·해가 화면 밖) 목록을 받지 않고 겹치지 않음', async () => {
    const { asked, run } = setup();
    const { last } = run(3, false);
    expect(asked).toEqual([]);
    expect(last.on).toBe(false);
  });
  it('조건이 되면 /images/sun/live/live.json을 한 번 받고, 사진을 받아 재생 자리가 앞으로 감(12초에 30장)', async () => {
    const { feed, player, asked, run } = setup();
    run(0.1);
    await feed.loading;
    expect(asked).toEqual([LIVE.url]);
    expect(player.frames).toHaveLength(30);
    const { shown, last } = run(6);
    expect(last.on).toBe(true);
    expect(player.pos).toBeGreaterThan(10); // 6초 × 30장/12초 = 15칸 언저리(사진 받기 한두 프레임 늦음)
    expect(shown.size).toBeGreaterThanOrEqual(10);
    expect([...shown].every((u) => u.startsWith(LIVE.prefix))).toBe(true);
    expect(asked).toHaveLength(1); // 10분 안에는 다시 받지 않음
  });
  it('10분 지나면 목록을 다시 받음(망원으로 보는 동안)', async () => {
    const { feed, asked, run, advance } = setup();
    run(0.1);
    await feed.loading;
    advance(LIVE.refreshMs + 1);
    run(0.1);
    await feed.loading;
    expect(asked).toHaveLength(2);
  });
  it('목록이 계약과 다르면(사진 주소가 다른 폴더) 재생하지 않음 → 4일 타임랩스 그대로', async () => {
    const bad = serverList();
    bad.frames = bad.frames.map((f) => ({ ...f, image: f.image.replace('/images/sun/live/', '/sun/live/') }));
    const { feed, player, run } = setup(bad);
    run(0.1);
    await feed.loading;
    expect(player.frames).toBeNull();
    expect(run(2).last.on).toBe(false);
  });
});

// #177 아침 점검용 __dalmeong.stats().sun.live: 조건·목록·사진·재생을 각각 참/거짓, why = 맨 처음 막힌 단계
describe('해 일렁임 상태(stats)', () => {
  const base = { firstPerson: true, telescope: true, sunOffDeg: 1, nearLimitDeg: 33, list: 'ok', frames: 30, loaded: 4, pos: 7.234, on: true, amt: 1 };
  it('모두 되면 재생 중, 값은 그대로 보임(기본 빠르기·대비)', () => {
    expect(liveStatus(base)).toMatchObject({
      conditions: { firstPerson: true, telescope: true, sunNearCenter: true },
      listed: true, frames: 30, loaded: 4, pos: 7.23, playing: true, why: '재생 중', loopSec: LIVE.loopSec, contrast: 1,
    });
  });
  it.each([
    [{ firstPerson: false }, '1인칭이 아님'],
    [{ telescope: false }, '망원 배율이 아님(휠로 더 당기기)'],
    [{ sunOffDeg: 40 }, '해가 화면 가운데에서 멂'],
    [{ list: 'never' }, '목록을 아직 안 받음'],
    [{ list: 'pending' }, '목록 받는 중'],
    [{ list: 'none' }, '목록을 못 받음·쓸 수 없음(404·형식·10장 미만·6시간 넘음)'],
    [{ loaded: 1 }, '사진을 받는 중'],
    [{ on: false }, '겹치기 준비 중'],
  ])('%o → %s', (change, why) => {
    const s = liveStatus({ ...base, ...change });
    expect(s.why).toBe(why);
  });
  it('조건은 각각 참/거짓: 해와 가운데 거리가 문턱과 같으면 멂, 모르면(NaN) 거짓·null', () => {
    expect(liveStatus({ ...base, sunOffDeg: 33 }).conditions.sunNearCenter).toBe(false);
    const s = liveStatus({ ...base, sunOffDeg: NaN });
    expect([s.conditions.sunNearCenter, s.sunOffDeg]).toEqual([false, null]);
    expect(liveStatus({ ...base, amt: 0.3 }).playing).toBe(false); // 나타나는 중(2.5초)
  });
  it('목록 상태: 안 받음 → 받는 중 → 씀 / 못 씀', async () => {
    const store = createSun304Cache({ load: (url, ok) => { ok(); return { url }; }, dispose() {} });
    const mk = (fetchJson) => createLiveFeed({ player: createLivePlayer(store), fetchJson, now: () => Date.parse('2026-11-23T18:34:13Z'), clock: () => 0 });
    const good = mk(async () => ({ schema: 1, instrument: 'SDO/AIA', wavelength_a: 193, frames: Array.from({ length: 12 }, (_, i) => ({ observed_at: `2026-11-23T17:${String(10 + i).padStart(2, '0')}:00Z`, image: `/images/sun/live/${i}.jpg` })) }));
    expect(good.list).toBe('never');
    good.step(0.03, true);
    expect(good.list).toBe('pending');
    await good.loading;
    expect(good.list).toBe('ok');
    const bad = mk(async () => { throw new Error('404'); });
    bad.step(0.03, true);
    await bad.loading;
    expect(bad.list).toBe('none');
  });
  it('대비·빠르기 기본값은 그대로(대비 1 = 사진 그대로, 한 바퀴 12초)', () => {
    expect(LIVE.contrast).toBe(1);
    expect(LIVE.loopSec).toBe(12);
  });
});
