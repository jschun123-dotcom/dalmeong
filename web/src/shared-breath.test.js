// 계약(결정 017 Q76): 같은 서버 시각이면 모두 같은 숨 위상. 기준은 시계라 누가 들고 나도(시작 시각·보정 이력이 달라도)
// 같은 위상으로 모이고, 보정값이 바뀌어도 숨이 튀지 않는다. 기대값은 규칙(서버 ms mod 10 s)에서 계산.
import { describe, expect, it } from 'vitest';
import {
  BREATH_FOLLOW_TAU_S,
  BREATH_PERIOD_S,
  breathSecAt,
  breathWave,
  createBreathClock,
  phaseDiff,
  stepBreathClock,
} from './shared-breath.js';

const T = Date.parse('2026-11-24T06:00:03.250Z'); // 10초 경계에서 3.25초 지남
const FRAME = 1 / 60;

describe('breathSecAt / breathWave', () => {
  it('숨 주기는 10초(결정 011)', () => expect(BREATH_PERIOD_S).toBe(10));
  it('서버 시각 mod 10초: 알려진 시각의 위상', () => {
    expect(breathSecAt(T)).toBeCloseTo(3.25, 9);
    expect(breathSecAt(T + 10000)).toBeCloseTo(3.25, 9);
    expect(breathSecAt(T + 6750)).toBeCloseTo(0, 9); // 경계
    expect(breathSecAt(-2500)).toBeCloseTo(7.5, 9); // 음수도 0~10
  });
  it('같은 서버 시각이면 누구든(사람·브라우저와 무관) 같은 숨 단계', () => {
    const people = [1, 2, 7, 15].map(() => breathWave(breathSecAt(T)));
    for (const b of people) expect(b).toBe(people[0]);
  });
  it('숨 단계: 0초 0, 2.5초 최고(1), 7.5초 최저(−1)', () => {
    expect(breathWave(0)).toBeCloseTo(0, 12);
    expect(breathWave(2.5)).toBeCloseTo(1, 12);
    expect(breathWave(7.5)).toBeCloseTo(-1, 12);
  });
  it('phaseDiff는 가까운 쪽 (−5, 5]', () => {
    expect(phaseDiff(9.5, 0.5)).toBeCloseTo(1, 12);
    expect(phaseDiff(0.5, 9.5)).toBeCloseTo(-1, 12);
    expect(phaseDiff(0, 5)).toBeCloseTo(5, 12);
  });
});

describe('stepBreathClock', () => {
  /** 실제로 serverMs가 흐를 때 frames 프레임 진행. offsetAt(i) = 그 프레임의 시각 보정 오차(ms) */
  function run(clock, serverMs0, frames, offsetAt = () => 0, log) {
    let s = serverMs0;
    for (let i = 0; i < frames; i++) {
      s += FRAME * 1000;
      const before = clock.sec;
      stepBreathClock(clock, breathSecAt(s + offsetAt(i)), FRAME);
      if (before !== null) log?.push(phaseDiff(before, clock.sec));
    }
    return s;
  }

  it('처음 한 번은 바로 서버 위상', () => {
    const c = createBreathClock();
    expect(stepBreathClock(c, breathSecAt(T), FRAME)).toBeCloseTo(3.25, 9);
  });
  it('들어온 시각이 다른 두 사람도 같은 순간엔 같은 위상(늦게 온 사람이 기준을 흔들지 않음)', () => {
    const a = createBreathClock();
    const end = run(a, T, 600); // 10초 먼저 와 있음
    const b = createBreathClock();
    stepBreathClock(b, breathSecAt(end), FRAME); // 지금 들어옴
    expect(phaseDiff(a.sec, b.sec)).toBeCloseTo(0, 4); // 0.0001초 안
    run(a, end, 300);
    run(b, end, 300);
    expect(phaseDiff(a.sec, b.sec)).toBeCloseTo(0, 4);
  });
  it('시각 보정이 1초 바뀌어도 숨이 튀지 않고(한 프레임 진행이 정상의 1.3배 이하) 천천히 새 위상으로 모임', () => {
    const c = createBreathClock();
    const log = [];
    const end = run(c, T, 60 * 30, (i) => (i < 60 ? 0 : 1000), log); // 1초 뒤 보정 +1초
    for (const d of log) {
      expect(d).toBeGreaterThan(0); // 거꾸로 가지 않음
      expect(d).toBeLessThanOrEqual(FRAME * (1 + 1 / BREATH_FOLLOW_TAU_S) + 1e-9);
    }
    expect(phaseDiff(c.sec, breathSecAt(end + 1000))).toBeCloseTo(0, 2); // 30초 뒤엔 새 위상
  });
  it('dt가 0·음수·NaN이면 그대로', () => {
    const c = createBreathClock();
    stepBreathClock(c, 3, FRAME);
    for (const dt of [0, -1, NaN]) stepBreathClock(c, 8, dt);
    expect(c.sec).toBe(3);
  });
});
