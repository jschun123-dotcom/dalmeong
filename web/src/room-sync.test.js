// 계약(docs/contracts-1A.md 1·4절): 보내는 좌표는 소수 2자리·범위 안, 시계 차이는 RTT 최소 표본, 보간은 ts_ms 기준.
import { describe, expect, it } from 'vitest';
import { createInterp, estimateOffset, roundPose, samePose, wrapAngle } from './room-sync.js';

describe('roundPose·samePose: 분사 표시 jet(계약 23절)', () => {
  it('분사 중이면 jet: true를 붙이고, 아니면 붙이지 않음(없으면 분사 아님)', () => {
    expect(roundPose({ x: 0, y: 0.1, z: 0, yaw: 0, jet: true })).toEqual({ x: 0, y: 0.1, z: 0, yaw: 0, jet: true });
    expect(roundPose({ x: 0, y: 0.1, z: 0, yaw: 0, jet: false })).toEqual({ x: 0, y: 0.1, z: 0, yaw: 0 });
    expect(roundPose({ x: 0, y: 0.1, z: 0, yaw: 0, jet: 1 })).toEqual({ x: 0, y: 0.1, z: 0, yaw: 0 });
  });
  it('위치가 같아도 분사를 떼거나 시작하면 다시 보냄', () => {
    expect(samePose({ x: 0, y: 1, z: 0, yaw: 0, jet: true }, { x: 0, y: 1, z: 0, yaw: 0 })).toBe(false);
    expect(samePose({ x: 0, y: 1, z: 0, yaw: 0 }, { x: 0, y: 1, z: 0, yaw: 0 })).toBe(true);
  });
  it('보간: 스냅샷의 jet을 그대로, 없으면 false', () => {
    const it2 = createInterp();
    it2.push(0, { x: 0, y: 0, z: 0, yaw: 0 });
    expect(it2.sample(0).jet).toBe(false);
    it2.push(100, { x: 0, y: 0.1, z: 0, yaw: 0, jet: true });
    expect(it2.sample(100).jet).toBe(true);
  });
});

describe('roundPose (move 내용)', () => {
  it('소수 2자리로 반올림', () => {
    expect(roundPose({ x: 3.214, y: 0, z: -12.396, yaw: 1.5707 })).toEqual({ x: 3.21, y: 0, z: -12.4, yaw: 1.57 });
  });
  it('범위 경계: |x|,|z| ≤ 50, 0 ≤ y ≤ 20 — 넘으면 경계값으로', () => {
    expect(roundPose({ x: 50, y: 20, z: -50, yaw: 0 })).toEqual({ x: 50, y: 20, z: -50, yaw: 0 });
    expect(roundPose({ x: 50.01, y: -0.5, z: -51, yaw: 0 })).toEqual({ x: 50, y: 0, z: -50, yaw: 0 });
  });
  it('yaw는 한 바퀴 넘게 돌아도 (−π, π] → 2자리, ±3.15 안', () => {
    expect(roundPose({ x: 0, y: 0, z: 0, yaw: 2 * Math.PI + 1 }).yaw).toBe(1);
    expect(roundPose({ x: 0, y: 0, z: 0, yaw: Math.PI }).yaw).toBe(3.14);
    expect(roundPose({ x: 0, y: 0, z: 0, yaw: -Math.PI + 0.001 }).yaw).toBe(-3.14);
  });
  it('NaN·Infinity가 있으면 null(보내지 않음, 서버도 버리는 값)', () => {
    expect(roundPose({ x: NaN, y: 0, z: 0, yaw: 0 })).toBeNull();
    expect(roundPose({ x: 0, y: 0, z: Infinity, yaw: 0 })).toBeNull();
  });
  it('samePose: 네 값이 모두 같을 때만', () => {
    const a = { x: 1, y: 0, z: 2, yaw: 0.5 };
    expect(samePose(a, { ...a })).toBe(true);
    expect(samePose(a, { ...a, yaw: 0.51 })).toBe(false);
    expect(samePose(a, null)).toBe(false);
  });
});

// 계약 19절(#10): move.head = 몸 기준 고개 각도, 선택 필드, ±1.22·2자리
describe('roundPose head', () => {
  const at = { x: 0, y: 0, z: 0, yaw: 0 };
  it('있으면 2자리로 붙이고, 없거나 숫자가 아니면 빼서 보냄(서버는 0으로 봄)', () => {
    expect(roundPose({ ...at, head: 0.7854 })).toEqual({ ...at, head: 0.79 });
    expect(roundPose(at)).toEqual(at);
    expect(roundPose({ ...at, head: NaN })).toEqual(at);
  });
  it('±1.22로 자름, −0은 0', () => {
    expect(roundPose({ ...at, head: 1.2217 }).head).toBe(1.22);
    expect(roundPose({ ...at, head: -3 }).head).toBe(-1.22);
    expect(Object.is(roundPose({ ...at, head: -0.001 }).head, 0)).toBe(true);
  });
  it('samePose: 고개만 돌아도 다시 보냄(없음 = 0)', () => {
    expect(samePose({ ...at, head: 0.3 }, { ...at, head: 0.31 })).toBe(false);
    expect(samePose({ ...at, head: 0 }, at)).toBe(true);
  });
  it('보간: 고개도 ts_ms 기준 선형, 스냅샷에 없으면 0', () => {
    const it2 = createInterp();
    it2.push(1000, { ...at, head: 0 });
    it2.push(1100, { ...at, head: 1 });
    expect(it2.sample(1025).head).toBeCloseTo(0.25, 12);
    const old = createInterp();
    old.push(1000, at);
    expect(old.sample(1000).head).toBe(0);
  });
});

describe('wrapAngle', () => {
  it('(−π, π] 범위', () => {
    expect(wrapAngle(Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(-Math.PI)).toBeCloseTo(Math.PI, 12);
    expect(wrapAngle(3 * Math.PI / 2)).toBeCloseTo(-Math.PI / 2, 12);
  });
});

describe('estimateOffset (4절: RTT 최소 표본으로 server_ms − (t0 + RTT/2))', () => {
  it('RTT가 가장 짧은 표본을 씀', () => {
    const samples = [
      { t0: 1000, t1: 1200, server_ms: 6000 }, // RTT 200 → 4900
      { t0: 2000, t1: 2040, server_ms: 7050 }, // RTT 40 → 7050 − 2020 = 5030
      { t0: 3000, t1: 3100, server_ms: 8000 }, // RTT 100 → 4950
    ];
    expect(estimateOffset(samples)).toBe(5030);
  });
  it('표본이 없거나 RTT가 음수뿐이면 null', () => {
    expect(estimateOffset([])).toBeNull();
    expect(estimateOffset([{ t0: 10, t1: 5, server_ms: 0 }])).toBeNull();
  });
});

describe('createInterp (ts_ms 기준 보간)', () => {
  const at = (x, yaw = 0) => ({ x, y: 0, z: 0, yaw });
  it('두 스냅샷 사이는 선형', () => {
    const it2 = createInterp();
    it2.push(1000, at(0));
    it2.push(1100, at(1));
    expect(it2.sample(1050).x).toBeCloseTo(0.5, 12);
    expect(it2.sample(1025).x).toBeCloseTo(0.25, 12);
  });
  it('기록보다 앞이면 첫 값, 뒤면 마지막 값(앞질러 예측하지 않음)', () => {
    const it2 = createInterp();
    it2.push(1000, at(0));
    it2.push(1100, at(1));
    expect(it2.sample(900).x).toBe(0);
    expect(it2.sample(5000).x).toBe(1);
  });
  it('스냅샷 하나를 놓쳐도(1000 → 1200) 그 사이를 이어 그림', () => {
    const it2 = createInterp();
    it2.push(1000, at(0));
    it2.push(1200, at(2));
    expect(it2.sample(1100).x).toBeCloseTo(1, 12);
  });
  it('yaw는 짧은 쪽으로: 3.1 → −3.1 사이는 π 근처를 지남(0을 지나지 않음)', () => {
    const it2 = createInterp();
    it2.push(0, at(0, 3.1));
    it2.push(100, at(0, -3.1));
    expect(Math.abs(it2.sample(50).yaw)).toBeCloseTo(Math.PI, 2);
  });
  it('같은·오래된 ts_ms는 무시, 1.5초보다 오래된 기록은 정리', () => {
    const it2 = createInterp();
    for (let t = 0; t <= 3000; t += 100) it2.push(t, at(t / 100));
    it2.push(3000, at(999));
    it2.push(2000, at(999));
    expect(it2.sample(3000).x).toBe(30);
    expect(it2.size).toBeLessThanOrEqual(17);
  });
  it('기록이 없으면 null', () => {
    expect(createInterp().sample(0)).toBeNull();
  });
});
