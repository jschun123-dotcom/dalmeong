// 계약: 프레임 상한(기본 30, 30/60만), 일정한 간격, 탭이 안 보이면 쉬기, 측정값(fps·p95). 기대값은 규칙에서 계산한다.
import { describe, expect, it } from 'vitest';
import {
  FRAME,
  clampDt,
  frameIntervalMs,
  loadFrameSetting,
  normalizeCap,
  paceFrame,
  percentile,
  resumeLevel,
  saveFrameSetting,
  summarizeIntervals,
} from './frame-pacing.js';
import { createFrameLoop } from './frame-loop.js';

/** 화면 주사율 hz로 seconds초 동안 돌려, 그린 시각 목록을 돌려준다. */
function simulate(hz, cap, seconds, jitterMs = 0) {
  const interval = frameIntervalMs(cap);
  const draws = [];
  let last = null;
  for (let i = 0; i < hz * seconds; i++) {
    const t = (i * 1000) / hz + (i % 2 ? jitterMs : -jitterMs);
    const r = paceFrame(t, last, interval);
    last = r.nextLastMs;
    if (r.draw) draws.push(t);
  }
  return draws;
}

describe('상한 값', () => {
  it('기본 30, 허용은 30·60, 그 밖은 30', () => {
    expect(FRAME.defaultCap).toBe(30);
    expect(normalizeCap(60)).toBe(60);
    expect(normalizeCap('60')).toBe(60);
    for (const bad of [undefined, null, '', 'abc', 0, 45, 120, -30]) expect(normalizeCap(bad)).toBe(30);
  });
  it('간격 = 1000/상한', () => {
    expect(frameIntervalMs(30)).toBeCloseTo(1000 / 30, 12);
    expect(frameIntervalMs(60)).toBeCloseTo(1000 / 60, 12);
  });
});

describe('paceFrame', () => {
  const I = 1000 / 30;
  it('처음은 바로 그리고 기준 = 지금', () => {
    expect(paceFrame(5, null, I)).toEqual({ draw: true, nextLastMs: 5 });
  });
  it('간격의 85% 전에는 그리지 않고 기준 유지', () => {
    expect(paceFrame(I * 0.84, 0, I)).toEqual({ draw: false, nextLastMs: 0 });
  });
  it('간격(허용 오차 포함)이 지나면 그리고, 기준은 지난 기준 + 간격(오차가 쌓이지 않음)', () => {
    expect(paceFrame(I * 0.86, 0, I)).toEqual({ draw: true, nextLastMs: I });
    expect(paceFrame(I * 1.3, 0, I)).toEqual({ draw: true, nextLastMs: I });
  });
  it('두 간격 넘게 밀리면 기준을 지금으로(몰아 그리지 않음)', () => {
    expect(paceFrame(I * 5, 0, I)).toEqual({ draw: true, nextLastMs: I * 5 });
  });

  // 주사율별: 10초 동안 그린 수 ≈ 상한 × 10, 간격이 고르게(두 종류 이하)
  for (const [hz, cap] of [[60, 30], [120, 30], [144, 30], [60, 60], [120, 60], [30, 60]]) {
    it(`${hz}Hz 화면, 상한 ${cap} → 평균 ${Math.min(cap, hz)}fps`, () => {
      const draws = simulate(hz, cap, 10);
      const expected = Math.min(cap, hz) * 10;
      expect(Math.abs(draws.length - expected)).toBeLessThanOrEqual(1);
    });
  }
  it('60Hz·상한 30: 화면 주사가 ±1ms 흔들려도 2번에 1번씩 고르게(간격 31~35ms)', () => {
    const draws = simulate(60, 30, 10, 1);
    const gaps = draws.slice(1).map((t, i) => t - draws[i]);
    expect(Math.min(...gaps)).toBeGreaterThan(31);
    expect(Math.max(...gaps)).toBeLessThan(35.4);
  });
});

describe('clampDt', () => {
  it('음수·NaN은 0, 0.1초 상한', () => {
    expect(clampDt(-1)).toBe(0);
    expect(clampDt(NaN)).toBe(0);
    expect(clampDt(0.033)).toBe(0.033);
    expect(clampDt(5)).toBe(FRAME.maxDtSec);
  });
});

describe('측정', () => {
  it('percentile: 1..100의 p95 = 95, 빈 배열은 null, 입력은 그대로', () => {
    const v = Array.from({ length: 100 }, (_, i) => 100 - i);
    expect(percentile(v, 95)).toBe(95);
    expect(v[0]).toBe(100);
    expect(percentile([], 95)).toBeNull();
    expect(percentile([7], 95)).toBe(7);
  });
  it('summarizeIntervals: 간격 33.33ms가 고르면 30fps, 하나가 튀면 p95에 드러남', () => {
    const even = Array(20).fill(1000 / 30);
    expect(summarizeIntervals(even).fps).toBeCloseTo(30, 9);
    const spiky = [...Array(19).fill(1000 / 30), 100];
    expect(summarizeIntervals(spiky).frameMsP95).toBeCloseTo(1000 / 30, 9); // 20개의 p95 = 19번째
    expect(summarizeIntervals([...spiky, 100]).frameMsP95).toBe(100); // 21개: ceil(19.95)=20번째
    expect(summarizeIntervals([])).toEqual({ fps: null, frameMsP95: null });
  });
});

describe('resumeLevel', () => {
  it('0초 0, 끝 1, 절반 0.5, 단조 증가', () => {
    expect(resumeLevel(0)).toBe(0);
    expect(resumeLevel(FRAME.resumeSec)).toBe(1);
    expect(resumeLevel(FRAME.resumeSec * 2)).toBe(1);
    expect(resumeLevel(FRAME.resumeSec / 2)).toBeCloseTo(0.5, 12);
    expect(resumeLevel(0.3)).toBeLessThan(resumeLevel(0.6));
  });
});

describe('설정 저장', () => {
  const mem = () => {
    const m = new Map();
    return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)) };
  };
  it('기본은 30fps·표시 끔, 저장한 값이 돌아옴, 깨진 값·저장소 없음은 기본', () => {
    const s = mem();
    expect(loadFrameSetting(s)).toEqual({ cap: 30, meter: false });
    saveFrameSetting(s, { cap: 60, meter: true });
    expect(loadFrameSetting(s)).toEqual({ cap: 60, meter: true });
    s.setItem('dalmeong.frame', '{망가짐');
    expect(loadFrameSetting(s)).toEqual({ cap: 30, meter: false });
    expect(loadFrameSetting(undefined)).toEqual({ cap: 30, meter: false });
    const throwing = { getItem: () => { throw new Error('막힘'); }, setItem: () => { throw new Error('막힘'); } };
    expect(loadFrameSetting(throwing)).toEqual({ cap: 30, meter: false });
    expect(() => saveFrameSetting(throwing, { cap: 60 })).not.toThrow();
  });
});

describe('createFrameLoop: 탭이 안 보이면 쉬고, 돌아오면 이어서', () => {
  function setup() {
    let loopFn = null;
    const renderer = { setAnimationLoop: (fn) => { loopFn = fn; } };
    const handlers = [];
    const doc = { hidden: false, addEventListener: (_, fn) => handlers.push(fn), removeEventListener() {} };
    let clock = 0;
    const calls = [];
    const loop = createFrameLoop({ renderer, doc, cap: 30, now: () => clock, draw: (dt, el) => calls.push({ dt, el }) });
    const frame = (t) => { clock = t; loopFn?.(t); };
    const setHidden = (h, t) => { clock = t; doc.hidden = h; handlers.forEach((fn) => fn()); };
    return { loop, frame, setHidden, calls, running: () => loopFn != null };
  }

  it('60Hz에서 상한 30이면 두 번에 한 번 그리고, 첫 dt는 0', () => {
    const { frame, calls, loop } = setup();
    for (let i = 0; i <= 60; i++) frame((i * 1000) / 60);
    expect(calls.length).toBe(31);
    expect(calls[0].dt).toBe(0);
    expect(calls[1].dt).toBeCloseTo(1 / 30, 9);
    expect(loop.stats().fps).toBeCloseTo(30, 6);
    expect(loop.stats().cap).toBe(30);
  });

  it('숨기면 루프를 떼어 그리지 않고, 돌아오면 dt 0부터·장면 시간은 쉰 만큼 건너뛰지 않음', () => {
    const { frame, setHidden, calls, running, loop } = setup();
    for (let i = 0; i <= 30; i++) frame((i * 1000) / 30); // 1초
    const elBefore = calls.at(-1).el;
    setHidden(true, 1000);
    expect(running()).toBe(false);
    expect(loop.stats().paused).toBe(true);
    expect(loop.resumeLevel()).toBe(0);
    frame(30_000); // 떼었으므로 아무 일 없음
    const n = calls.length;
    setHidden(false, 60_000);
    expect(running()).toBe(true);
    frame(60_000);
    expect(calls.length).toBe(n + 1);
    expect(calls.at(-1).dt).toBe(0);
    expect(calls.at(-1).el).toBeCloseTo(elBefore, 9);
    expect(loop.resumeLevel()).toBe(0); // 돌아온 순간 0 → 천천히 1
    frame(60_000 + 1000 / 30);
    expect(calls.at(-1).dt).toBeCloseTo(1 / 30, 9);
    expect(loop.stats().fps).toBeCloseTo(30, 6); // 쉰 시간은 측정에 섞이지 않음
  });

  it('setCap(60)이면 60Hz에서 매번 그림', () => {
    const { frame, calls, loop } = setup();
    loop.setCap(60);
    for (let i = 0; i < 60; i++) frame((i * 1000) / 60);
    expect(calls.length).toBe(60);
  });
});
