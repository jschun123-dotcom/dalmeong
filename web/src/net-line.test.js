import { describe, expect, it } from 'vitest';
import { CHECK_MS, FAIL_AFTER, createLatest, createLatestReport, createNetLine, createNetState } from './net-line.js';
import { BAND_TEXT, bandText, createConnBand } from './conn-band.js';

function fakeEl() {
  const cls = new Set();
  return { textContent: '', classList: { toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), contains: (c) => cls.has(c) } };
}

function fakeTimers() {
  const jobs = [];
  return {
    jobs,
    setTimer: (fn, ms) => { const j = { fn, ms, done: false }; jobs.push(j); return j; },
    clearTimer: (j) => { j.done = true; },
    /** 다음 확인을 시작만 하고(답을 기다리지 않음) 그 약속을 돌려줌 */
    startNext() {
      const j = jobs.find((x) => !x.done);
      j.done = true;
      return j.fn();
    },
    async runNext() {
      await this.startNext();
    },
    pending: () => jobs.filter((x) => !x.done).length,
  };
}

/** 답을 나중에 정하는 확인 */
function deferredCheck() {
  const waiting = [];
  return {
    check: () => new Promise((resolve) => waiting.push(resolve)),
    answer: (ok) => waiting.shift()(ok),
  };
}

describe('net-line (#196 힐링 공간 안 api 끊김 → 연결 띠)', () => {
  it('두 번 연달아 실패해야 보이고, 한 번 성공하면 숨김', () => {
    expect(FAIL_AFTER).toBe(2);
    const s = createNetState();
    expect(s.report(false)).toBe(false);
    expect(s.report(false)).toBe(true);
    expect(s.report(false)).toBe(true);
    expect(s.report(true)).toBe(false);
    expect(s.report(false)).toBe(false); // 다시 처음부터 셈
  });

  it('평소(성공)에는 확인 요청을 하지 않음', () => {
    const t = fakeTimers();
    const line = createNetLine(() => {}, { check: async () => true, ...t });
    line.report(true);
    expect(t.pending()).toBe(0);
    expect(line.shown).toBe(false);
  });

  it('예보 실패 → 15초마다 health 확인 → 또 실패하면 보임 → 돌아오면 숨기고 확인 멈춤', async () => {
    const t = fakeTimers();
    const seen = [];
    let up = false;
    const line = createNetLine((s) => seen.push(s), { check: async () => up, ...t });
    line.report(false);
    expect(line.shown).toBe(false);
    expect(t.pending()).toBe(1);
    expect(t.jobs[0].ms).toBe(CHECK_MS);
    await t.runNext(); // health 실패 → 두 번째 실패
    expect(line.shown).toBe(true);
    expect(seen.at(-1)).toBe(true);
    expect(t.pending()).toBe(1); // 계속 확인
    up = true;
    await t.runNext();
    expect(line.shown).toBe(false);
    expect(seen.at(-1)).toBe(false);
    expect(t.pending()).toBe(0);
  });

  it('확인 중에 예보가 먼저 성공해도 숨기고 남은 확인을 지움', () => {
    const t = fakeTimers();
    const line = createNetLine(() => {}, { check: async () => false, ...t });
    line.report(false);
    line.report(false);
    expect(line.shown).toBe(true);
    expect(t.pending()).toBe(1); // 확인은 하나만 걸림(겹치지 않음)
    line.report(true);
    expect(line.shown).toBe(false);
    expect(t.pending()).toBe(0);
  });

  it('health 확인을 기다리는 사이 예보가 성공하면, 늦게 온 실패는 버림(다시 보이거나 확인이 걸리지 않음)', async () => {
    const t = fakeTimers();
    const d = deferredCheck();
    const line = createNetLine(() => {}, { check: d.check, ...t });
    line.report(false); // 실패 1 → 확인 예약
    const inFlight = t.startNext(); // health 요청이 가는 중
    line.report(true); // 그사이 예보 성공
    d.answer(false); // 늦게 온 실패
    await inFlight;
    expect(line.shown).toBe(false);
    expect(t.pending()).toBe(0); // 확인 타이머를 다시 만들지 않음
    line.report(false); // 실패 횟수도 늘지 않았음: 한 번 실패로는 아직 안 보임
    expect(line.shown).toBe(false);
  });

  it('health 확인을 기다리는 사이 예보가 실패하면 확인은 하나만 다시 걸리고 늦은 답은 버림', async () => {
    const t = fakeTimers();
    const d = deferredCheck();
    const line = createNetLine(() => {}, { check: d.check, ...t });
    line.report(false);
    const inFlight = t.startNext();
    line.report(false); // 예보 실패(2번째) → 보임, 새 확인 하나
    expect(line.shown).toBe(true);
    expect(t.pending()).toBe(1);
    d.answer(true); // 늦게 온 성공은 지난 일
    await inFlight;
    expect(line.shown).toBe(true);
    expect(t.pending()).toBe(1);
  });
});

describe('conn-band (#196 사람 11/21: 끊김 한 줄을 연결 띠와 합침)', () => {
  it('room 문구가 먼저, room이 괜찮을 때만 api 문구, 둘 다 괜찮으면 숨김', () => {
    expect(bandText({ room: null, api: false })).toBe(null);
    expect(bandText({ room: null, api: true })).toBe(BAND_TEXT.api);
    expect(bandText({ room: 'reconnecting', api: true })).toBe(BAND_TEXT.reconnecting);
    expect(bandText({ room: 'full', api: false })).toBe(BAND_TEXT.full);
  });

  it('띠 하나에서 바뀌고, 숨길 때 글자는 그대로 두어 사라지는 동안 바뀌지 않음', () => {
    const el = fakeEl();
    const band = createConnBand(el);
    band.setApi(true);
    expect(el.classList.contains('show')).toBe(true);
    expect(el.textContent).toBe(BAND_TEXT.api);
    band.setRoom('reconnecting');
    expect(el.textContent).toBe(BAND_TEXT.reconnecting);
    band.setRoom(null);
    expect(el.textContent).toBe(BAND_TEXT.api); // room이 돌아와도 api가 아직 끊겼으면 api 문구
    band.setApi(false);
    expect(el.classList.contains('show')).toBe(false);
    expect(el.textContent).toBe(BAND_TEXT.api);
  });
});


// Codex 57ef562(#200 3차)·f1eab10: 예보 요청 두 개가 역순으로 끝나도 최신 결과의 알림·재확인이 유지됨.
// main.js refreshForecast가 실제로 쓰는 createLatestReport를 지연 Promise로 검사한다.
describe('겹친 예보 요청은 마지막 것만 연결 띠에 (Codex 57ef562·f1eab10)', () => {
  /** 답을 나중에 정하는 예보 요청 */
  function deferredFetch() {
    let resolve;
    const p = new Promise((r) => { resolve = r; });
    return { request: () => p, answer: (res) => resolve(res) };
  }

  it('isLatest: 마지막으로 받은 번호만 true', () => {
    const l = createLatest();
    const a = l.begin();
    expect(l.isLatest(a)).toBe(true);
    const b = l.begin();
    expect(l.isLatest(a)).toBe(false);
    expect(l.isLatest(b)).toBe(true);
  });

  it('끊김 알림이 떠 있을 때: 최신 요청 실패 뒤 예전 요청 성공이 늦게 와도 알림과 재확인이 그대로', async () => {
    const t = fakeTimers();
    const line = createNetLine(() => {}, { check: async () => false, ...t });
    line.report(false);
    line.report(false);
    expect(line.shown).toBe(true);
    const req = createLatestReport((ok) => line.report(ok));
    const older = deferredFetch();
    const newer = deferredFetch();
    const r1 = req.fetch(older.request);
    const r2 = req.fetch(newer.request);
    newer.answer(null); // 최신: 실패
    expect(await r2).toEqual({ res: null, isLatest: true });
    older.answer({ ok: 1 }); // 예전: 성공(늦게 도착)
    expect(await r1).toEqual({ res: { ok: 1 }, isLatest: false });
    expect(line.shown).toBe(true);
    expect(t.pending()).toBe(1); // health 재확인도 살아 있음
  });

  it('처음 실패 때: 예전 성공이 늦게 와도 재확인이 남아 있어 다음 확인 실패로 알림이 뜸', async () => {
    const t = fakeTimers();
    const line = createNetLine(() => {}, { check: async () => false, ...t });
    const req = createLatestReport((ok) => line.report(ok));
    const older = deferredFetch();
    const newer = deferredFetch();
    const r1 = req.fetch(older.request);
    const r2 = req.fetch(newer.request);
    newer.answer(null);
    await r2;
    older.answer({ ok: 1 });
    await r1;
    expect(line.shown).toBe(false); // 아직 한 번 실패
    expect(t.pending()).toBe(1);
    await t.runNext(); // health도 실패 → 두 번 연달아
    expect(line.shown).toBe(true);
  });

  it('순서대로 끝나면 둘 다 반영(최신 성공이면 알림 내림)', async () => {
    const t = fakeTimers();
    const line = createNetLine(() => {}, { check: async () => false, ...t });
    line.report(false);
    line.report(false);
    const req = createLatestReport((ok) => line.report(ok));
    expect(await req.fetch(async () => null)).toEqual({ res: null, isLatest: true });
    expect(await req.fetch(async () => ({ ok: 1 }))).toEqual({ res: { ok: 1 }, isLatest: true });
    expect(line.shown).toBe(false);
    expect(t.pending()).toBe(0);
  });

  it('skip(가짜 응답으로 바꿈) 뒤에 도착한 실시간 답은 연결 띠에 알리지 않음', async () => {
    const reports = [];
    const req = createLatestReport((ok) => reports.push(ok));
    const live = deferredFetch();
    const r = req.fetch(live.request);
    req.skip();
    live.answer(null);
    expect(await r).toEqual({ res: null, isLatest: false });
    expect(reports).toEqual([]);
  });
});