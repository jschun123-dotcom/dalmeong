// 계약: 등급이 작을수록(밝을수록) 크고 밝게, 정해 둔 범위 안에서. 색은 B−V가 클수록 붉게.
import { describe, expect, it } from 'vitest';
import { STAR_MAG_COMPRESSION, bvToSRGB, starBrightness, starSizePx } from './stars.js';

const STEP = Math.pow(10, 0.4 * STAR_MAG_COMPRESSION); // 등급 1 차이의 밝기비

describe('등급 → 밝기·크기', () => {
  it('1등급의 밝기 배율은 1', () => expect(starBrightness(1)).toBeCloseTo(1, 12));
  it('등급이 1 작아지면 밝기는 10^(0.4·압축) 배 (범위 안), 압축은 실제(1)보다 작은 0~1', () => {
    expect(STAR_MAG_COMPRESSION).toBeGreaterThan(0);
    expect(STAR_MAG_COMPRESSION).toBeLessThan(1);
    expect(starBrightness(2) / starBrightness(3)).toBeCloseTo(STEP, 12);
  });
  it('밝기는 0.02 ~ 6 사이로 제한 (시리우스 −1.44, 아주 어두운 30등급)', () => {
    expect(starBrightness(-1.44)).toBeLessThanOrEqual(6);
    expect(starBrightness(-30)).toBe(6);
    expect(starBrightness(30)).toBe(0.02);
  });
  it('목록 끝(8등급)까지 한계에 걸리지 않아 더 어두운 별이 더 어둡다 (#122)', () => {
    expect(starBrightness(8)).toBeCloseTo(Math.pow(STEP, -7), 12);
    expect(starBrightness(8)).toBeGreaterThan(0.02);
    expect(starBrightness(8)).toBeLessThan(starBrightness(7.5));
    expect(starBrightness(7.5)).toBeLessThan(starBrightness(6.5));
  });
  it('크기: 6.5등급 1.6px, −1.5등급 이상 5px, 밝을수록 커짐', () => {
    expect(starSizePx(6.5)).toBeCloseTo(1.6, 12);
    expect(starSizePx(-1.5)).toBeCloseTo(5, 12);
    expect(starSizePx(-3)).toBeCloseTo(5, 12);
    expect(starSizePx(1)).toBeGreaterThan(starSizePx(4));
  });
});

describe('색지수 → 색', () => {
  it('파란 별(B−V −0.4)은 파랑이 빨강보다 강하고, 붉은 별(2.0)은 반대', () => {
    const blue = bvToSRGB(-0.4);
    const red = bvToSRGB(2.0);
    expect(blue[2]).toBeGreaterThan(blue[0]);
    expect(red[0]).toBeGreaterThan(red[2]);
  });
  it('범위 밖 값은 양 끝 색, 구간 사이는 직선 보간', () => {
    expect(bvToSRGB(-5)).toEqual(bvToSRGB(-0.4));
    expect(bvToSRGB(9)).toEqual(bvToSRGB(2.0));
    const mid = bvToSRGB(0.3); // 0.0과 0.6의 가운데
    const a = bvToSRGB(0.0);
    const b = bvToSRGB(0.6);
    mid.forEach((v, k) => expect(v).toBeCloseTo((a[k] + b[k]) / 2, 12));
  });
});
