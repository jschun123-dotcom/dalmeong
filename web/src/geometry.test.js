// 계약: 기대값은 공식·기하에서 직접 계산한 값이다 (코드 출력을 옮겨 적지 않음).
import { describe, expect, it } from 'vitest';
import { apparentDiameterDeg, diskSizeForAngle, verticalFovDeg } from './geometry.js';

describe('apparentDiameterDeg', () => {
  it('정지궤도(42,164 km)에서 본 지구(6,371 km)는 약 17.4°', () => {
    // 2·asin(6371/42164) = 2·8.691° ≈ 17.38°
    expect(apparentDiameterDeg()).toBeCloseTo(17.38, 2);
  });

  it('반지름의 2배 거리에서는 60° (asin(1/2) = 30°)', () => {
    expect(apparentDiameterDeg(1, 2)).toBeCloseTo(60, 10);
  });

  it('달 표면(약 384,400 km)에서 본 지구는 약 1.9°', () => {
    expect(apparentDiameterDeg(6371, 384400)).toBeCloseTo(1.9, 1);
  });

  it('거리가 반지름 이하이거나 0 이하면 오류', () => {
    expect(() => apparentDiameterDeg(6371, 6371)).toThrow(RangeError);
    expect(() => apparentDiameterDeg(0, 100)).toThrow(RangeError);
    expect(() => apparentDiameterDeg(-1, 100)).toThrow(RangeError);
  });
});

describe('diskSizeForAngle', () => {
  it('90°로 보이는 원판의 지름은 거리의 2배 (tan 45° = 1)', () => {
    expect(diskSizeForAngle(90, 10)).toBeCloseTo(20, 10);
  });

  it('60°면 2·d·tan30° = 2d/√3', () => {
    expect(diskSizeForAngle(60, 3)).toBeCloseTo(6 / Math.sqrt(3), 10);
  });

  it('범위 밖 각도·거리는 오류', () => {
    expect(() => diskSizeForAngle(0, 10)).toThrow(RangeError);
    expect(() => diskSizeForAngle(180, 10)).toThrow(RangeError);
    expect(() => diskSizeForAngle(30, 0)).toThrow(RangeError);
  });
});

describe('verticalFovDeg', () => {
  it('정사각형 화면이면 세로 시야 = 가로 시야', () => {
    expect(verticalFovDeg(60, 1)).toBeCloseTo(60, 10);
  });

  it('가로 90°, 비율 2:1이면 세로 = 2·atan(1/2) ≈ 53.13°', () => {
    expect(verticalFovDeg(90, 2)).toBeCloseTo(53.1301, 3);
  });

  it('잘못된 입력은 오류', () => {
    expect(() => verticalFovDeg(0, 1.5)).toThrow(RangeError);
    expect(() => verticalFovDeg(60, 0)).toThrow(RangeError);
  });
});
