// 계약(결정 016): 태양 7일치(168장)를 다 들고 있지 않는다 — 들고 있는 사진은 늘 몇 장(≤ 3 + 미리 받기),
// 화면에 쓸 두 장이 아직 안 받아졌으면 빈 사진 대신 직전 장면을 둔다.
import { describe, expect, it } from 'vitest';
import { framesToFetch, pairReady } from './frame-cache.js';
import { LAPSE, blendAt, clockAt, clockPlan, sortFrames, spanHours } from './timelapse.js';

const week = sortFrames(Array.from({ length: 168 }, (_, i) => ({
  url: `/s/${i}.jpg`, observedAtUtc: new Date(Date.UTC(2026, 10, 13) + i * 3_600_000).toISOString().replace('.000Z', 'Z'),
})));

describe('framesToFetch', () => {
  it('재생 중: 섞는 두 장 + 다음 한 장 + 미리 받을 3장', () => {
    expect(framesToFetch({ a: 10, b: 11 }, 'play', 168)).toEqual([10, 11, 12, 13, 14, 15]);
  });
  it('끝 근처에서는 있는 장까지만, 지금·돌아감에는 마지막과 처음만', () => {
    expect(framesToFetch({ a: 165, b: 166 }, 'play', 168)).toEqual([165, 166, 167]);
    expect(framesToFetch({ a: 167, b: 167 }, 'hold', 168)).toEqual([0, 167]);
    expect(framesToFetch({ a: 167, b: 0 }, 'return', 168)).toEqual([0, 1, 167]);
  });
  it('7일 한 바퀴(하루 10초) 내내 들고 있는 사진은 6장 이하', () => {
    const plan = clockPlan(spanHours(week), { secPerHour: LAPSE.sun.secPerHour });
    let most = 0;
    for (let t = 0; t < plan.loopSec; t += 1 / 30) {
      const c = clockAt(plan, t);
      most = Math.max(most, framesToFetch(blendAt(week, c), c.phase, week.length).length);
    }
    expect(most).toBeLessThanOrEqual(6);
  });
});

describe('pairReady', () => {
  it('두 장 모두 받아졌을 때만 true', () => {
    const ready = new Set([3, 4]);
    expect(pairReady({ a: 3, b: 4 }, (i) => ready.has(i))).toBe(true);
    expect(pairReady({ a: 4, b: 5 }, (i) => ready.has(i))).toBe(false);
    expect(pairReady(null, () => true)).toBe(false);
  });
});
