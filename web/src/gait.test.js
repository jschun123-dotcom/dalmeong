// #69 ④ 걷는 모션: 간 거리에 맞춰 걸음, 다리·팔 엇갈림, 서면 멈춤, 공중 자세.
import { describe, expect, it } from 'vitest';
import { GAIT, createGait, gaitPose, stepGait } from './gait.js';

const DT = 1 / 60;
const run = (g, speed, grounded, sec) => {
  for (let t = 0; t < sec - 1e-9; t += DT) stepGait(g, speed, grounded, DT);
  return g;
};

describe('gait', () => {
  it('걸음 주기 = 간 거리 / strideM (1.2 m/s로 0.5초 → 0.6 m → 0.375 주기)', () => {
    const g = run(createGait(), 1.2, true, 0.5);
    expect(g.phase).toBeCloseTo((2 * Math.PI * 0.6) / GAIT.strideM, 6);
  });
  it('걷는 동안 왼·오른 다리가 서로 반대, 팔은 같은 쪽 다리와 반대', () => {
    const g = run(createGait(), 1.2, true, 1.3);
    const p = gaitPose(g);
    expect(p.legs[0]).toBeCloseTo(-p.legs[1], 9);
    expect(Math.sign(p.arms[0])).toBe(-Math.sign(p.legs[0]));
    expect(Math.abs(p.legs[0])).toBeLessThanOrEqual(GAIT.legSwing);
  });
  it('몸 뜨는 높이는 0 ~ bob, 걸음마다 한 번(반 주기마다 0으로 내려앉음)', () => {
    const g = run(createGait(), 1.2, true, 1);
    let max = 0;
    for (let i = 0; i < 120; i++) {
      stepGait(g, 1.2, true, DT);
      const b = gaitPose(g).bob;
      expect(b).toBeGreaterThanOrEqual(0);
      max = Math.max(max, b);
    }
    expect(max).toBeLessThanOrEqual(GAIT.bob + 1e-9);
    expect(max).toBeGreaterThan(GAIT.bob * 0.9);
    expect(gaitPose({ phase: Math.PI, amount: 1, air: 0 }).bob).toBeCloseTo(0, 9);
  });
  it('멈추면 1초 안에 서는 자세(흔들림 거의 0)', () => {
    const g = run(createGait(), 1.2, true, 1);
    run(g, 0, true, 1);
    const p = gaitPose(g);
    expect(Math.abs(p.legs[0])).toBeLessThan(0.01);
    expect(p.bob).toBeLessThan(0.001);
  });
  it('공중: 걸음이 멈추고 한 다리 앞·한 다리 뒤, 팔 벌림', () => {
    const g = run(createGait(), 1.2, true, 1);
    const phase = g.phase;
    run(g, 1.2, false, 1);
    expect(g.phase).toBe(phase);
    const p = gaitPose(g);
    expect(p.legs[0]).toBeCloseTo(GAIT.air.leg, 2);
    expect(p.legs[1]).toBeCloseTo(GAIT.air.legBack, 2);
    expect(p.armOut).toBeCloseTo(GAIT.air.armOut, 2);
    expect(p.bob).toBeLessThan(0.001);
  });
});
