// 시점 계약(#33): 3인칭 기본, V로 1인칭, 전환 0.5초, 3인칭 카메라는 캐릭터 뒤·땅 위, 움직임 줄이기면 바로.
import { describe, expect, it } from 'vitest';
import {
  VIEW, ZOOM, ZOOM_U1, cameraPosition, createViewState, fovScale, stepView, thirdDistance, toggleView, viewBlend, wheelView,
} from './view.js';

const at = { x: 2, z: -3, ground: 0, yaw: 0, pitch: 0 };

describe('시점 전환', () => {
  it('기본은 3인칭, V 한 번에 1인칭, 다시 3인칭', () => {
    const v = createViewState();
    expect(v.mode).toBe('third');
    expect(toggleView(v)).toBe('first');
    expect(toggleView(v)).toBe('third');
  });
  it('전환은 0.5초: 0.25초엔 중간, 0.5초에 끝', () => {
    const v = createViewState();
    toggleView(v);
    stepView(v, 0.25);
    expect(v.t).toBeCloseTo(0.5, 12);
    expect(viewBlend(v)).toBeCloseTo(0.5, 12);
    stepView(v, 0.25);
    expect(v.t).toBe(1);
    stepView(v, 1);
    expect(v.t).toBe(1);
  });
  it('전환 도중 다시 누르면 그 자리에서 되돌아감(튀지 않음)', () => {
    const v = createViewState();
    toggleView(v);
    stepView(v, 0.2);
    toggleView(v);
    stepView(v, 0.1);
    expect(v.t).toBeCloseTo(0.2, 12);
  });
  it('움직임 줄이기: 바로 바뀜', () => {
    const v = createViewState();
    toggleView(v);
    stepView(v, 0.016, { reduced: true });
    expect(v.t).toBe(1);
  });
});

describe('cameraPosition', () => {
  it('1인칭: 헬멧 안 눈높이, 캐릭터 자리', () => {
    expect(cameraPosition(createViewState('first'), at)).toEqual({ x: 2, y: VIEW.eyeHeight, z: -3 });
  });
  it('3인칭: 시선 반대쪽(뒤)으로 거리만큼, 바라보는 점 높이', () => {
    const c = cameraPosition(createViewState(), at); // yaw 0 = −z를 봄 → 카메라는 +z 쪽
    expect(c.x).toBeCloseTo(2, 12);
    expect(c.z).toBeCloseTo(-3 + VIEW.distance, 12);
    expect(c.y).toBeCloseTo(VIEW.targetHeight, 12);
  });
  it('3인칭: 왼쪽(yaw π/2, −x)을 보면 카메라는 캐릭터 오른쪽 뒤(+x)', () => {
    const c = cameraPosition(createViewState(), { ...at, yaw: Math.PI / 2 });
    expect(c.x).toBeCloseTo(2 + VIEW.distance, 12);
    expect(c.z).toBeCloseTo(-3, 12);
  });
  it('3인칭: 아래를 보면 카메라가 위로, 위를 올려다봐도 땅 위(최소 높이)', () => {
    const down = cameraPosition(createViewState(), { ...at, pitch: -0.4 });
    expect(down.y).toBeGreaterThan(VIEW.targetHeight);
    const up = cameraPosition(createViewState(), { ...at, pitch: 1.2 });
    expect(up.y).toBeCloseTo(VIEW.minAboveGround, 12);
  });
  it('3인칭: 거의 바로 위를 올려다봐 카메라가 몸 기둥 안에 오면 머리 위(headClear.top)에 머묾', () => {
    const c = cameraPosition(createViewState(), { ...at, pitch: 1.5 });
    expect(Math.hypot(c.x - at.x, c.z - at.z)).toBeLessThan(VIEW.headClear.radius);
    expect(c.y).toBeCloseTo(VIEW.headClear.top, 12);
  });
  it('3인칭 카메라와 캐릭터 사이 거리 = 설정 거리(평지, 수평 시선)', () => {
    const c = cameraPosition(createViewState(), { ...at, yaw: 1.1 });
    expect(Math.hypot(c.x - at.x, c.z - at.z)).toBeCloseTo(VIEW.distance, 12);
  });
  it('전환 중간은 두 위치 사이', () => {
    const v = createViewState();
    toggleView(v);
    stepView(v, 0.25);
    const c = cameraPosition(v, at);
    expect(c.z).toBeCloseTo(-3 + VIEW.distance / 2, 12);
  });
});

// 휠 한 줄 계약(Q57): 3인칭 다가가기 → 1인칭 → 망원, 반대로 굴리면 거꾸로. 경계는 규칙에서 계산
describe('휠 한 줄: 3인칭 → 1인칭 → 망원', () => {
  const SPAN = Math.log(36 / 0.9) / ZOOM.telePerPx; // 기본 36° → 0.9°(×40)
  const settle = (v) => { for (let i = 0; i < 300; i++) stepView(v, 1 / 60); return v; };

  it('3인칭에서 당기면 거리가 지수로 줄고(한 칸 100px = e^−0.3배), 아직 3인칭·시야 그대로', () => {
    const v = createViewState();
    expect(wheelView(v, -100, SPAN)).toBe('third');
    settle(v);
    expect(v.distance).toBeCloseTo(VIEW.distance * Math.exp(-100 * ZOOM.dollyPerPx), 6);
    expect(fovScale(v)).toBe(1);
  });

  it('경계: U1 바로 전까지 3인칭, U1에 닿으면 1인칭(그때 거리 = 최소 거리), 망원은 아직 1배', () => {
    const v = createViewState();
    expect(wheelView(v, -(ZOOM_U1 - 1), SPAN)).toBe('third');
    expect(thirdDistance(v.u)).toBeGreaterThan(ZOOM.minDistance);
    expect(wheelView(v, -1, SPAN)).toBe('first');
    expect(thirdDistance(v.u)).toBeCloseTo(ZOOM.minDistance, 9);
    expect(fovScale(v)).toBeCloseTo(1, 12);
    expect(ZOOM_U1).toBeCloseTo(Math.log(VIEW.distance / ZOOM.minDistance) / ZOOM.dollyPerPx, 9);
  });

  it('1인칭에서 더 당기면 바라보던 방향으로 망원: 시야 배율 = e^(−0.0012·더 당긴 px), 최대 ×40에서 멈춤', () => {
    const v = createViewState();
    wheelView(v, -ZOOM_U1, SPAN);
    wheelView(v, -500, SPAN);
    expect(fovScale(v)).toBeCloseTo(Math.exp(-500 * ZOOM.telePerPx), 9);
    wheelView(v, -100000, SPAN);
    expect(fovScale(v)).toBeCloseTo(0.9 / 36, 9);
  });

  it('반대로: 망원이 먼저 다 풀리고, exitPx만큼 더 빼야 3인칭(그 사이는 1인칭·1배 그대로)', () => {
    const v = createViewState();
    wheelView(v, -(ZOOM_U1 + 600), SPAN);
    expect(wheelView(v, 600, SPAN)).toBe('first');
    expect(fovScale(v)).toBeCloseTo(1, 12);
    expect(wheelView(v, ZOOM.exitPx - 1, SPAN)).toBe('first');
    expect(fovScale(v)).toBe(1);
    expect(wheelView(v, 2, SPAN)).toBe('third');
    // 나온 자리는 머리 바로 뒤(최소 거리에서 exitPx만큼 뺀 거리), 더 빼면 계속 멀어져 기본 거리까지
    settle(v);
    expect(v.distance).toBeCloseTo(ZOOM.minDistance * Math.exp((ZOOM.exitPx + 1) * ZOOM.dollyPerPx), 4);
    wheelView(v, 100000, SPAN);
    settle(v);
    expect(v.distance).toBeCloseTo(VIEW.distance, 6);
  });

  it('경계에서 앞뒤로 조금씩 굴려도 깜빡이지 않음(넘어간 뒤 exitPx 안쪽 왕복은 1인칭 유지)', () => {
    const v = createViewState();
    wheelView(v, -ZOOM_U1, SPAN);
    const modes = [];
    for (let i = 0; i < 10; i++) modes.push(wheelView(v, i % 2 ? -30 : 30, SPAN));
    expect(new Set(modes)).toEqual(new Set(['first']));
  });

  it('V는 그대로: 휠로 다가가 있다가 V → 1인칭(망원 없음), 다시 V → 기본 3인칭 거리', () => {
    const v = createViewState();
    wheelView(v, -300, SPAN);
    expect(toggleView(v)).toBe('first');
    expect(fovScale(v)).toBe(1);
    wheelView(v, -400, SPAN); // 망원
    expect(toggleView(v)).toBe('third');
    expect(fovScale(v)).toBe(1);
    settle(v);
    expect(v.distance).toBeCloseTo(VIEW.distance, 6);
  });

  it('3인칭 카메라 거리는 지금 거리(distance)를 따르고, 가까워져도 바라보는 점은 머리 위 그대로', () => {
    const v = createViewState();
    wheelView(v, -(ZOOM_U1 - 1), SPAN);
    settle(v);
    const c = cameraPosition(v, at);
    expect(c.z - at.z).toBeCloseTo(v.distance, 9);
    expect(c.y).toBeCloseTo(VIEW.targetHeight, 9);
  });

  // 사람 요청 11/20: 휠 확대 길이 머리를 뚫지 않고 머리 위를 지나 1인칭으로
  const HEAD = { y: 1.392 - 0.16, r: 0.16 }; // 기본 배율 헬멧 중심·반지름(avatar-scale.js SUIT_BASE × 0.8)
  const PITCHES = [-0.5, 0, 0.3, 0.8, 1.2, 1.5];
  it.each(PITCHES)('pitch %f: 다가가는 내내(3인칭) 카메라는 헬멧 밖, 몸 기둥 안이면 머리 위', (pitch) => {
    const v = createViewState();
    for (let u = 0; u < ZOOM_U1; u += 20) {
      v.u = u;
      v.distance = thirdDistance(u);
      const c = cameraPosition(v, { ...at, pitch });
      expect(Math.hypot(c.x - at.x, c.y - HEAD.y, c.z - at.z)).toBeGreaterThan(HEAD.r + 0.2);
      if (Math.hypot(c.x - at.x, c.z - at.z) < VIEW.headClear.radius) expect(c.y).toBeGreaterThanOrEqual(VIEW.headClear.top);
    }
  });
  it.each([-0.5, 0, 0.3])('pitch %f: 머리에 1 m 안쪽까지 다가오면(3인칭) 카메라는 머리 꼭대기보다 0.4 m 넘게 위 = 머리 위로 지나감', (pitch) => {
    const v = createViewState();
    let near = 0;
    for (let u = 0; u <= ZOOM_U1; u += 10) {
      v.distance = thirdDistance(u);
      const c = cameraPosition(v, { ...at, pitch });
      if (Math.hypot(c.x - at.x, c.z - at.z) >= 1) continue;
      near++;
      expect(c.y).toBeGreaterThan(1.392 + 0.4);
    }
    expect(near).toBeGreaterThan(0);
  });
  it.each([-0.3, 0, 0.4])('pitch %f: 휠로 1인칭으로 넘어가는 동안 카메라는 머리 꼭대기보다 위에서 눈높이로 내려앉음', (pitch) => {
    const v = createViewState();
    wheelView(v, -ZOOM_U1, SPAN);
    v.distance = ZOOM.minDistance;
    let prevY = Infinity;
    for (let i = 0; i <= 50; i++) {
      v.t = i / 50;
      const c = cameraPosition(v, { ...at, pitch });
      expect(c.y).toBeGreaterThan(1.392); // 기본 배율 머리 꼭대기
      expect(c.y).toBeLessThanOrEqual(prevY + 1e-12); // 위에서 아래로만(되올라가지 않음)
      prevY = c.y;
    }
    expect(prevY).toBeCloseTo(VIEW.eyeHeight, 12);
  });

  it('움직임 줄이기: 거리도 바로 목표로', () => {
    const v = createViewState();
    wheelView(v, -200, SPAN);
    stepView(v, 0.016, { reduced: true });
    expect(v.distance).toBeCloseTo(thirdDistance(200), 12);
  });
});