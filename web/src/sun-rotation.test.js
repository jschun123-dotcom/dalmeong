// 태양 자전 모형 보간(#12) 계약: 적도 약 25일(항성)·위도별 느려짐, 표면은 동→서(화면 왼쪽→오른쪽)로 돎,
// 사진 사이·빠진 구간·한 바퀴 끝에서 돌릴 양과 섞는 비율. 기대값은 모형 식에서 직접 계산.
import { describe, expect, it } from 'vitest';
import { SUN_ROTATION, SUN_ROTATION_GLSL, rotationPeriodDays, rotationTimes, sourceOnDisk, synodicRateDegPerDay } from './sun-rotation.js';

const H = 3_600_000;
const D = 24 * H;
const frames = (hours) => hours.map((h) => ({ t: Date.UTC(2026, 10, 19) + h * H }));

describe('차등 회전 모형', () => {
  it('적도 한 바퀴: 별 기준 약 25일(24.5), 지구에서 보면 약 26.2일', () => {
    expect(rotationPeriodDays(0, true)).toBeCloseTo(360 / SUN_ROTATION.A, 9);
    expect(rotationPeriodDays(0, true)).toBeGreaterThan(24);
    expect(rotationPeriodDays(0, true)).toBeLessThan(25.5);
    expect(rotationPeriodDays(0)).toBeCloseTo(360 / (SUN_ROTATION.A - SUN_ROTATION.earthDegPerDay), 9);
    expect(rotationPeriodDays(0)).toBeGreaterThan(26);
    expect(rotationPeriodDays(0)).toBeLessThan(26.5);
  });
  it('위도가 높을수록 느리다(0°→80° 단조), 남북 대칭, 위도 60°는 30일 넘게', () => {
    let prev = Infinity;
    for (let lat = 0; lat <= 80; lat += 10) {
      const r = synodicRateDegPerDay(lat);
      expect(r).toBeLessThan(prev);
      expect(synodicRateDegPerDay(-lat)).toBeCloseTo(r, 12);
      prev = r;
    }
    expect(rotationPeriodDays(60, true)).toBeGreaterThan(30);
  });
});

describe('sourceOnDisk: 지금 원판 위 점이 dt일 전 사진의 어디였나', () => {
  it('dt = 0이면 제자리, 완전히 보임', () => {
    for (const [x, y] of [[0, 0], [0.3, -0.4], [-0.7, 0.2]]) {
      const s = sourceOnDisk(x, y, 0);
      expect(s.x).toBeCloseTo(x, 12);
      expect(s.y).toBeCloseTo(y, 12);
      expect(s.visible).toBe(1);
    }
  });
  it('표면은 왼쪽(동)에서 오른쪽(서)으로 돈다: 가운데 점은 하루 전에 왼쪽에 있었다', () => {
    const w = synodicRateDegPerDay(0) * (Math.PI / 180);
    const s = sourceOnDisk(0, 0, 1);
    expect(s.x).toBeCloseTo(-Math.sin(w), 12);
    expect(s.y).toBe(0);
    expect(sourceOnDisk(0, 0, -1).x).toBeCloseTo(Math.sin(w), 12); // 거꾸로 돌리면 오른쪽
  });
  it('위도(y)는 바뀌지 않고, 같은 시간에 높은 위도는 덜 움직인다(경도 기준)', () => {
    const lonShift = (y) => {
      const c = Math.sqrt(1 - y * y);
      const s = sourceOnDisk(0, y, 2);
      expect(s.y).toBe(y);
      return Math.asin(-s.x / c);
    };
    expect(lonShift(0.8)).toBeLessThan(lonShift(0.4));
    expect(lonShift(0.4)).toBeLessThan(lonShift(0));
  });
  it('오른쪽 가장자리 가까운 점을 앞으로 돌린 출처는 앞면, 왼쪽 가장자리 점의 출처는 뒷면(사진에 없음 → 다른 장으로 채움)', () => {
    // x = ±0.95는 경도 ±71.8°. 이틀이면 약 25.5° 돎 → 오른쪽 점은 46°(앞면), 왼쪽 점은 −97°(뒷면)
    expect(sourceOnDisk(0.95, 0, 2).visible).toBe(1);
    expect(sourceOnDisk(-0.95, 0, 2).visible).toBe(0);
    const part = sourceOnDisk(-0.95, 0, 1).visible; // 하루면 −84.5°: 가장자리 넘김 구간(흐리게)
    expect(part).toBeGreaterThan(0);
    expect(part).toBeLessThan(1);
  });
  it('원판 밖(코로나)은 돌리지 않는다', () => {
    expect(sourceOnDisk(1.1, 0.2, 3)).toEqual({ x: 1.1, y: 0.2, visible: 1 });
  });
});

describe('rotationTimes: 들고 있는 두 장을 보여 줄 시각까지 돌릴 양', () => {
  const fr = frames([0, 1, 2, 8, 9]); // 2시 → 8시: 6시간 빠진 구간
  it('사진 사이: 앞 장은 앞으로, 뒤 장은 뒤로, 섞는 비율은 시각 비율', () => {
    const clock = { phase: 'play', hoursAgo: 9 - 0.25, ret: 0 }; // 0시 15분
    const r = rotationTimes(fr, [0, 1], clock);
    expect(r.dtA).toBeCloseTo(0.25 / 24, 12);
    expect(r.dtB).toBeCloseTo(-0.75 / 24, 12);
    expect(r.mix).toBeCloseTo(0.25, 12);
  });
  it('빠진 구간(2시→8시)도 같은 방법: 5시면 반반, 각각 3시간씩 돌림', () => {
    const r = rotationTimes(fr, [2, 3], { phase: 'play', hoursAgo: 4, ret: 0 });
    expect(r.mix).toBeCloseTo(0.5, 12);
    expect(r.dtA).toBeCloseTo(3 / 24, 12);
    expect(r.dtB).toBeCloseTo(-3 / 24, 12);
  });
  it('다음 두 장이 아직 안 받아져 직전 두 장을 들고 있어도 보여 줄 시각까지 돌린다(멈추지 않음)', () => {
    const r = rotationTimes(fr, [0, 1], { phase: 'play', hoursAgo: 9 - 1.5, ret: 0 }); // 1시 30분인데 [0시, 1시]를 들고 있음
    expect(r.mix).toBe(1);
    expect(r.dtB).toBeCloseTo(0.5 / 24, 12);
  });
  it('지금에 머묾: 마지막 사진 그대로(돌리지 않음)', () => {
    expect(rotationTimes(fr, [4, 4], { phase: 'hold', hoursAgo: 0, ret: 0 })).toEqual({ dtA: 0, dtB: 0, mix: 0 });
  });
  it('한 바퀴 끝(지금 → 처음): 양 끝에서 이어진다 — ret 0이면 마지막 사진 그대로, 1이면 처음 사진 그대로', () => {
    const span = 9 / 24;
    const r0 = rotationTimes(fr, [4, 0], { phase: 'return', hoursAgo: 0, ret: 0 });
    expect(r0).toEqual({ dtA: -0, dtB: span, mix: 0 });
    const r1 = rotationTimes(fr, [4, 0], { phase: 'return', hoursAgo: 0, ret: 1 });
    expect(r1.dtA).toBeCloseTo(-span, 12);
    expect(r1.dtB).toBeCloseTo(0, 12);
    expect(r1.mix).toBe(1);
    // 가운데: 두 장이 같은 시각(가운데 시각)으로 돌아가 겹침 → 두 겹으로 보이지 않음
    const rh = rotationTimes(fr, [4, 0], { phase: 'return', hoursAgo: 0, ret: 0.5 });
    expect(fr[4].t / D + rh.dtA).toBeCloseTo(fr[0].t / D + rh.dtB, 9);
  });
  it('사진이 없거나 두 장이 아니면 돌리지 않음', () => {
    expect(rotationTimes([], [0, 0], { phase: 'play', hoursAgo: 0, ret: 0 })).toEqual({ dtA: 0, dtB: 0, mix: 0 });
    expect(rotationTimes(fr, [], { phase: 'play', hoursAgo: 0, ret: 0 })).toEqual({ dtA: 0, dtB: 0, mix: 0 });
  });
});

describe('SUN_ROTATION_GLSL: JS와 같은 계수', () => {
  it('A·B·C·지구 공전 보정이 그대로 들어 있다', () => {
    expect(SUN_ROTATION_GLSL).toContain(`(${SUN_ROTATION.A} + ${SUN_ROTATION.B} * s2 + ${SUN_ROTATION.C} * s2 * s2 - ${SUN_ROTATION.earthDegPerDay})`);
    expect(SUN_ROTATION_GLSL).toContain(`smoothstep(0.0, ${SUN_ROTATION.edge}, c * cos(lon0))`);
  });
});
