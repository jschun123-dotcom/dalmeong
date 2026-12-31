// #69 계약: 땅에서는 즉시 반응, 공중 조향 비율, 점프 궤적(중력값 → 체공 시간), 경사에서 땅에 붙음.
import { describe, expect, it } from 'vitest';
import { JUMP_PRESETS, MOTION, createMotionState, jumpPeak, jumpSpeed, parseJump, stepMotion } from './motion.js';
import { LUNAR_G } from './sea-waves.js';

const DT = 1 / 60;
const FREE = { polygon: [[-1e4, -1e4], [1e4, -1e4], [1e4, 1e4], [-1e4, 1e4]], slowZone: 3 }; // 가장자리 없는 넓은 범위
const run = (s, input, sec, opt = {}) => {
  for (let t = 0; t < sec - 1e-9; t += DT) stepMotion(s, input, opt.yaw ?? 0, DT, { area: FREE, ...opt });
  return s;
};
const speed = (s) => Math.hypot(s.vx, s.vz);

describe('주소로 점프 세 가지 비교 (결정 018 끝, 사람 11/22)', () => {
  it('없거나 다른 값이면 기본 = 중력 돔(옛 ?g=0.5도 이제 기본)', () => {
    for (const q of ['', undefined, '?jump=', '?avatar=0.8', '?jump=high', '?jump=hard', '?g=0.5', '?jump=Young'])
      expect(parseJump(q)).toBe('dome');
  });
  it('?jump=young → 존 영 힘껏 뛴 점프, ?jump=normal → 경례 점프', () => {
    expect(parseJump('?jump=young')).toBe('young');
    expect(parseJump('?avatar=1&jump=young')).toBe('young');
    expect(parseJump('?jump=normal')).toBe('normal');
    expect(parseJump('?avatar=1&jump=normal')).toBe('normal');
  });
});

describe('점프 궤적 (규칙: v₀ = g·T/2, 최고 높이 = v₀²/2g = gT²/8)', () => {
  // 중력 돔: 높이 0.73 m(존 영 0.69와 예전 돔 0.77의 중간)를 체공 3.0초로 → g = 8h/T² ≈ 0.65(소수 둘째 자리)
  it('기본은 중력 돔(연출): g ≈ 8·0.73/3² = 0.65 m/s², 체공 3.0초 → 0.975 m/s·최고 약 0.73 m', () => {
    expect(MOTION.gravity).toBe(Number(((8 * 0.73) / 3 ** 2).toFixed(2)));
    expect(MOTION.gravity).not.toBe(LUNAR_G); // 바다 물결은 진짜 달 중력 그대로
    expect(MOTION.airTimeSec).toBe(3.0);
    expect(jumpSpeed()).toBeCloseTo((0.65 * 3.0) / 2, 9);
    expect(jumpPeak()).toBeCloseTo((0.65 * 3.0 ** 2) / 8, 9);
    expect(Math.abs(jumpPeak() - 0.73)).toBeLessThan(0.005);
    expect(jumpPeak()).toBeGreaterThan(jumpPeak(LUNAR_G, 1.85)); // 존 영보다 높고
    expect(jumpPeak()).toBeLessThan(jumpPeak(0.5, 3.5)); // 예전 돔보다 낮음
  });
  // 아폴로 16 기록(ALSJ): 힘껏 뛴 점프 체공 1.85초·0.69 m(170:21), 경례 점프 1.45초·0.42 m
  it('?jump=young: 진짜 달 중력 1.62, 존 영이 힘껏 뛴 점프 1.85초 → 1.50 m/s·0.69 m', () => {
    const { gravity, airTimeSec } = JUMP_PRESETS.young;
    expect(gravity).toBe(LUNAR_G);
    expect(airTimeSec).toBe(1.85);
    expect(jumpSpeed(gravity, airTimeSec)).toBeCloseTo(1.50, 2);
    expect(jumpPeak(gravity, airTimeSec)).toBeCloseTo(0.69, 2);
  });
  it('경례 점프: 달 중력·체공 1.45초 → 1.17 m/s·0.42 m', () => {
    const { gravity, airTimeSec } = JUMP_PRESETS.normal;
    expect(gravity).toBe(LUNAR_G);
    expect(airTimeSec).toBe(1.45);
    expect(jumpSpeed(gravity, airTimeSec)).toBeCloseTo((1.62 * 1.45) / 2, 9);
    expect(jumpSpeed(gravity, airTimeSec)).toBeCloseTo(1.17, 2);
    expect(Math.abs(jumpPeak(gravity, airTimeSec) - 0.42)).toBeLessThan(0.01);
  });
  it('예전 중력 돔 0.5 m/s²·체공 3.5초 → 처음 속도 0.875 m/s, 최고 0.7656 m (규칙 그대로)', () => {
    expect(jumpSpeed(0.5, 3.5)).toBeCloseTo(0.875, 9);
    expect(jumpPeak(0.5, 3.5)).toBeCloseTo(0.875 ** 2 / (2 * 0.5), 9);
  });
  it('평평한 땅에서 뛰면 체공 시간이 계산값(±1프레임), 최고 높이도 계산값', () => {
    const s = createMotionState();
    stepMotion(s, { jump: true }, 0, DT, { area: FREE });
    let peak = 0;
    let t = DT;
    while (!s.grounded && t < 10) {
      stepMotion(s, {}, 0, DT, { area: FREE });
      peak = Math.max(peak, s.y);
      t += DT;
    }
    expect(Math.abs(t - MOTION.airTimeSec)).toBeLessThanOrEqual(DT + 1e-9);
    expect(peak).toBeCloseTo(jumpPeak(), 2);
  });
  it('프레임 간격이 달라도(30fps) 체공 시간이 같음', () => {
    const s = createMotionState();
    const dt = 1 / 30;
    stepMotion(s, { jump: true }, 0, dt, { area: FREE });
    let t = dt;
    while (!s.grounded && t < 10) {
      stepMotion(s, {}, 0, dt, { area: FREE });
      t += dt;
    }
    expect(Math.abs(t - MOTION.airTimeSec)).toBeLessThanOrEqual(dt + 1e-9);
  });
  it('공중에서 Space를 다시 눌러도 더 뛰지 않음', () => {
    const s = createMotionState();
    stepMotion(s, { jump: true }, 0, DT, { area: FREE });
    const vy = s.vy;
    stepMotion(s, { jump: true }, 0, DT, { area: FREE });
    expect(s.vy).toBeLessThan(vy);
  });
});

describe('조작 반응: 땅에서는 바로, 공중에서만 관성', () => {
  it('땅: 0.15초 안에 최고 속도', () => {
    const s = run(createMotionState(), { forward: 1 }, 0.15);
    expect(speed(s)).toBeCloseTo(MOTION.maxSpeed, 9);
  });
  it('땅: 놓으면 0.2초 안에 멈춤', () => {
    const s = run(createMotionState(), { forward: 1 }, 1);
    run(s, {}, 0.2);
    expect(speed(s)).toBe(0);
  });
  it('yaw 0에서 앞(W) = −z, 오른쪽(D) = +x', () => {
    expect(run(createMotionState(), { forward: 1 }, 0.5).z).toBeLessThan(0);
    expect(run(createMotionState(), { right: 1 }, 0.5).x).toBeGreaterThan(0);
  });
  it('공중 조향 비율: 1초 동안 반대로 눌러도 속도 변화 = 땅 가속 × airControl × 1초', () => {
    const s = run(createMotionState(), { forward: 1 }, 0.5); // 앞(−z)으로 최고 속도
    stepMotion(s, { forward: 1, jump: true }, 0, DT, { area: FREE });
    const before = s.vz;
    run(s, { forward: -1 }, 1);
    expect(s.grounded).toBe(false);
    const expected = (MOTION.maxSpeed / MOTION.accelSec) * MOTION.airControl * 1;
    expect(s.vz - before).toBeCloseTo(expected, 6);
    expect(expected).toBeLessThan(MOTION.maxSpeed); // 공중에서는 방향을 거의 못 바꿈
  });
  it('공중에서 손을 놓아도 수평 속도 유지(관성)', () => {
    const s = run(createMotionState(), { forward: 1 }, 0.5);
    stepMotion(s, { forward: 1, jump: true }, 0, DT, { area: FREE });
    const v = speed(s);
    run(s, {}, 1);
    expect(s.grounded).toBe(false);
    expect(speed(s)).toBeCloseTo(v, 9);
  });
  it('움직임 줄이기: 땅에서 첫 프레임부터 최고 속도', () => {
    const s = createMotionState();
    stepMotion(s, { forward: 1 }, 0, DT, { area: FREE, reduced: true });
    expect(speed(s)).toBeCloseTo(MOTION.maxSpeed, 9);
  });
});

describe('경사에서 땅에 붙음(파묻히지 않음)', () => {
  const hill = (x, z) => 18 * Math.exp(-(x * x + z * z) / (2 * 18 * 18)); // 바다 돔 언덕 모양
  it('언덕을 오르내리는 동안 높이 = 발밑 높이', () => {
    const s = createMotionState(-40, 0, hill(-40, 0));
    for (let i = 0; i < 60 * 70; i++) {
      stepMotion(s, { right: 1 }, 0, DT, { area: FREE, groundAt: hill });
      expect(s.y).toBeCloseTo(hill(s.x, s.z), 9);
    }
    expect(s.x).toBeGreaterThan(30); // 꼭대기를 넘어 내려옴
  });
  it('언덕에서 뛰어도 공중·착지 어디서나 땅보다 아래로 가지 않음, 결국 착지', () => {
    const s = createMotionState(-20, 0, hill(-20, 0));
    run(s, { right: 1 }, 0.5, { groundAt: hill });
    stepMotion(s, { right: 1, jump: true }, 0, DT, { area: FREE, groundAt: hill });
    for (let i = 0; i < 60 * 6; i++) {
      stepMotion(s, { right: 1 }, 0, DT, { area: FREE, groundAt: hill });
      expect(s.y).toBeGreaterThanOrEqual(hill(s.x, s.z) - 1e-9);
    }
    expect(s.grounded).toBe(true);
  });
});
