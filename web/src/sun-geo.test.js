// 태양 방향·크기 계약 (#12, 결정 015). 해 자리 세 곳(SUN_SPOTS)은 하나의 시계(Q91) 뒤로 쓰지 않아 #176에서 지움. 기대값은 천문 자료·규칙에서: Meeus 예제, 분점·지점, 근일점·원일점.
import { describe, expect, it } from 'vitest';
import {
  elevationDeg,
  skyTangents,
  sunAngularDiameterDeg,
  sunDirectionEq,
  sunPAngleDeg,
  sunPosition,
  sunUpAt,
} from './sun-geo.js';

const DEG = Math.PI / 180;
const angleDeg = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) / DEG;

describe('sunPosition', () => {
  it('Meeus 예제 25.a (1992-10-13 0h TD): 적경 198.38°, 적위 −7.79°, 거리 0.99766 AU', () => {
    const p = sunPosition(new Date('1992-10-13T00:00:00Z'));
    expect(p.raDeg).toBeCloseTo(198.38, 1);
    expect(p.decDeg).toBeCloseTo(-7.785, 1);
    expect(p.distanceAu).toBeCloseTo(0.99766, 3);
  });
  it('춘분(2026-03-20 14:46 UTC)에 적위 ≈ 0°, 하지(2026-06-21 08:24 UTC)에 ≈ +23.44°', () => {
    expect(Math.abs(sunPosition(new Date('2026-03-20T14:46:00Z')).decDeg)).toBeLessThan(0.05);
    expect(sunPosition(new Date('2026-06-21T08:24:00Z')).decDeg).toBeCloseTo(23.44, 1);
  });
});

describe('sunAngularDiameterDeg (실제 크기)', () => {
  it('근일점(1월 초) 약 32.5′, 원일점(7월 초) 약 31.5′', () => {
    expect(sunAngularDiameterDeg(new Date('2026-01-03T17:00:00Z')) * 60).toBeCloseTo(32.5, 0);
    expect(sunAngularDiameterDeg(new Date('2026-07-06T17:00:00Z')) * 60).toBeCloseTo(31.5, 0);
  });
  it('발표 주간(11월 하순)은 약 0.54° (0.535~0.545)', () => {
    const d = sunAngularDiameterDeg(new Date('2026-11-19T07:00:00Z'));
    expect(d).toBeGreaterThan(0.535);
    expect(d).toBeLessThan(0.545);
  });
});

describe('sunPAngleDeg (사진 위쪽 = 태양 북극)', () => {
  it('Meeus 예제 29.a (1992-10-13 0h TD): P = +26.27°', () => {
    expect(sunPAngleDeg(new Date('1992-10-13T00:00:00Z'))).toBeCloseTo(26.27, 1);
  });
  it('P는 4월 초 무렵 약 −26°, 10월 초 무렵 약 +26°로 한 해에 ±26.3° 안', () => {
    expect(sunPAngleDeg(new Date('2026-04-06T00:00:00Z'))).toBeLessThan(-25);
    expect(sunPAngleDeg(new Date('2026-10-10T00:00:00Z'))).toBeGreaterThan(25);
    for (let m = 0; m < 12; m++) expect(Math.abs(sunPAngleDeg(new Date(Date.UTC(2026, m, 15))))).toBeLessThan(26.4);
  });
});

describe('elevationDeg (장면 방향의 높이)', () => {
  it('바로 위 90°, 수평 0°, 45° 아래 −45°, 길이와 무관', () => {
    expect(elevationDeg([0, 1, 0])).toBeCloseTo(90, 9);
    expect(elevationDeg([1, 0, -1])).toBeCloseTo(0, 9);
    expect(elevationDeg([0, -3, 3])).toBeCloseTo(-45, 9);
  });
});
describe('sunUpAt (사진 위쪽 = 태양 북극)', () => {
  it('해 방향에 수직, 그 자리의 하늘 북쪽에서 동쪽으로 P만큼', () => {
    const t = new Date('2026-11-19T07:00:00Z');
    const { raDeg, decDeg } = sunPosition(t);
    const { north, east } = skyTangents(raDeg, decDeg);
    const d = sunDirectionEq(t);
    const P = sunPAngleDeg(t);
    expect(P).toBeGreaterThan(10); // 11월 P > 0
    const up = sunUpAt(d, [0, 0, 1], P); // 적도 좌표 = 장면, 실제 자리에서는 기존 계산과 같아야 함
    expect(angleDeg(up, d)).toBeCloseTo(90, 6);
    expect(angleDeg(up, north)).toBeCloseTo(P, 6);
    expect(up[0] * east[0] + up[1] * east[1] + up[2] * east[2]).toBeCloseTo(Math.sin(P * DEG), 6);
    // 연출 자리(장면에서 아무 방향)에서도 수직이고 하늘 북쪽과 |P|만큼
    const d2 = [0.3, 0.4, 0.866];
    const up2 = sunUpAt(d2, [0, 1, 0], P);
    expect(angleDeg(up2, d2)).toBeCloseTo(90, 6);
  });
});
