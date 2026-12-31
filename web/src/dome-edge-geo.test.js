// 계약 테스트(#148, Q96): 돔 유리막은 정면에서 거의 안 보이고 가장자리로 갈수록 밝아지며, 안개 띠는 위로 빠르게 옅어진다.
// 기대값은 구면 캡의 기하(피타고라스)와 프레넬·지수 감쇠 식에서 계산한다.
import { describe, expect, it } from 'vitest';
import { DOME_EDGE, domeEdgeGlsl, domeTop, glassFresnel, hazeAt, sphereCenterDepth } from './dome-edge-geo.js';

describe('구면 캡 기하', () => {
  it('중심 깊이 = √(R² − r²) — 3·4·5 삼각형', () => {
    expect(sphereCenterDepth(5, 4)).toBeCloseTo(3, 12);
    expect(domeTop(5, 4)).toBeCloseTo(2, 12);
  });
  it('기본값: 밑동 5500 m는 물(6000 m) 안쪽, 꼭대기는 카메라 먼 면(7800 m) 안쪽', () => {
    expect(DOME_EDGE.baseRadius).toBeLessThan(6000);
    expect(domeTop()).toBeGreaterThan(0);
    expect(DOME_EDGE.sphereRadius).toBeLessThan(6000 * 1.3);
  });
  it('구 반지름이 밑동보다 작거나 같으면 거부', () => {
    expect(() => sphereCenterDepth(4, 4)).toThrow(RangeError);
  });
});

describe('유리막 프레넬', () => {
  it('정면(cos 1)이면 0 — 꼭대기에 선이 생기지 않음', () => {
    expect(glassFresnel(1)).toBe(0);
  });
  it('밑동(cos = r/R)에서 1, 그보다 비스듬하면 1에서 멈춤', () => {
    const cosBase = DOME_EDGE.baseRadius / DOME_EDGE.sphereRadius;
    expect(glassFresnel(cosBase)).toBeCloseTo(1, 12);
    expect(glassFresnel(0)).toBe(1);
  });
  it('비스듬할수록 단조 증가, 중간값은 ((1−c)/(1−r/R))^p', () => {
    const { baseRadius: r, sphereRadius: R, fresnelPower: p } = DOME_EDGE;
    const c = 0.95;
    expect(glassFresnel(c)).toBeCloseTo(Math.pow((1 - c) / (1 - r / R), p), 12);
    expect(glassFresnel(0.99)).toBeLessThan(glassFresnel(0.95));
  });
  it('법선 방향이 반대여도(안쪽에서 봄) 같은 값', () => {
    expect(glassFresnel(-0.95)).toBe(glassFresnel(0.95));
  });
});

describe('수평선 안개 띠', () => {
  it('바다 높이에서 1, hazeHeight 위에서 1/e, 바다 아래는 1', () => {
    expect(hazeAt(0)).toBe(1);
    expect(hazeAt(DOME_EDGE.hazeHeight)).toBeCloseTo(Math.exp(-1), 12);
    expect(hazeAt(-50)).toBe(1);
  });
  it('얇은 띠: 밑동 거리에서 각도 3° 위면 1/e³ 아래로', () => {
    const y = DOME_EDGE.baseRadius * Math.tan((3 * Math.PI) / 180);
    expect(hazeAt(y)).toBeLessThan(Math.exp(-1.5));
  });
});

describe('GLSL', () => {
  it('같은 숫자를 씀', () => {
    const g = domeEdgeGlsl();
    expect(g).toContain(`/ ${DOME_EDGE.hazeHeight}.0`);
    expect(g).toContain('float glassFresnel(float cosView)');
  });
});
