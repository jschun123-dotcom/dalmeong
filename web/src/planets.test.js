// #179 행성 5개·목성 위성: 화면 시각의 실제 위치·밝기·크기. 기대값 = JPL Horizons(지구 중심, 천문 좌표 ICRF), 2026-11-21 00:00 UT
// (https://ssd.jpl.nasa.gov/api/horizons.api, QUANTITIES 1,9,10,13,20,24 — 11/21 받은 값)
import { describe, expect, it } from 'vitest';
import { PLANET_KEYS, galileanMoons, planetsAt, raDecToEq, sepDeg } from './planets.js';

const MS = Date.UTC(2026, 10, 21);
// [적경°, 적위°, 등급, 지름″, 거리 AU, 위상각°]
const HORIZONS = {
  mercury: [217.21334, -12.19458, -0.484, 6.724139, 1.00086895, 78.0513],
  venus: [201.619, -9.2616, -4.878, 45.95008, 0.36318508, 128.3756],
  mars: [150.48831, 14.24399, 0.638, 7.406939, 1.26439545, 37.7285],
  jupiter: [148.38712, 13.6127, -2.122, 37.99416, 5.18884103, 10.6893],
  saturn: [8.29719, 0.72408, 0.56, 18.97368, 8.75920784, 4.6337],
  uranus: [61.50922, 20.7043, 5.6, 3.82056, 18.4478852, 0.2707], // #232: 11/22 받은 값
  neptune: [1.81341, -0.74519, 7.713, 2.328571, 29.3265537, 1.5842],
};
// 위치 허용(°): Standish 1800~2050 요소의 알려진 오차 크기(목성·토성이 큼)
const POS_TOL = { mercury: 0.02, venus: 0.02, mars: 0.02, jupiter: 0.05, saturn: 0.12, uranus: 0.02, neptune: 0.02 };
const MOONS = { io: [148.36449, 13.62168, 5.902], europa: [148.36053, 13.62366, 5.984], ganymede: [148.31999, 13.63901, 5.389], callisto: [148.52057, 13.56101, 6.676] };

describe('행성 7개 (Horizons 비교)', () => {
  const p = planetsAt(MS);
  it.each(PLANET_KEYS)('%s: 위치·거리·위상각·지름·등급', (k) => {
    const [ra, dec, mag, diam, delta, phase] = HORIZONS[k];
    expect(sepDeg(p[k].dirEq, raDecToEq(ra, dec))).toBeLessThan(POS_TOL[k]);
    expect(Math.abs(p[k].deltaAu - delta) / delta).toBeLessThan(0.002);
    expect(Math.abs(p[k].phaseDeg - phase)).toBeLessThan(0.3);
    expect(Math.abs(p[k].diamArcsec - diam) / diam).toBeLessThan(0.005);
    expect(Math.abs(p[k].mag - mag)).toBeLessThan(0.1);
  });
  it('금성은 초승달 모양(밝은 비율 = Horizons 19.0%), 토성 고리는 남쪽 면이 약 6° 보임', () => {
    expect(p.venus.illum).toBeCloseTo(0.18956, 3);
    expect(p.saturn.ringTiltDeg).toBeLessThan(-4);
    expect(p.saturn.ringTiltDeg).toBeGreaterThan(-9);
  });
  it('관측자를 1/5 거리 달 위로 옮기면 가까운 금성만 조금(약 0.1°) 움직임', () => {
    const q = planetsAt(MS, [76_880, 0, 0]);
    const dv = sepDeg(p.venus.dirEq, q.venus.dirEq);
    expect(dv).toBeGreaterThan(0.03);
    expect(dv).toBeLessThan(0.15);
    expect(sepDeg(p.saturn.dirEq, q.saturn.dirEq)).toBeLessThan(0.005);
  });
});

describe('목성 위성 4개 (Horizons 비교)', () => {
  const p = planetsAt(MS);
  const moons = galileanMoons(MS, p.jupiter);
  const jup = raDecToEq(HORIZONS.jupiter[0], HORIZONS.jupiter[1]);
  // 목성에서 떨어진 방향·거리를 비교(목성 자체 위치 오차는 위에서 따로 봄): 하늘 평면의 (동, 북) 각(″)
  const offset = (v, c) => {
    const dRa = Math.atan2(v[1], v[0]) - Math.atan2(c[1], c[0]);
    const decC = Math.asin(c[2]);
    return [Math.atan2(Math.sin(dRa), Math.cos(dRa)) * Math.cos(decC) * 206265, (Math.asin(v[2]) - decC) * 206265];
  };
  it.each(Object.keys(MOONS))('%s: 목성에서 떨어진 자리 3″ 안, 등급 0.6 안', (key) => {
    const m = moons.find((o) => o.key === key);
    const [ra, dec, mag] = MOONS[key];
    const want = offset(raDecToEq(ra, dec), jup);
    const got = offset(m.dirEq, p.jupiter.dirEq);
    expect(Math.hypot(got[0] - want[0], got[1] - want[1])).toBeLessThan(3);
    expect(Math.abs(m.mag - mag)).toBeLessThan(0.6);
  });
  it('서쪽(+X)에 있는 위성은 목성보다 적경이 작음', () => {
    const io = moons.find((o) => o.key === 'io');
    expect(io.x).toBeGreaterThan(0);
    expect(offset(io.dirEq, p.jupiter.dirEq)[0]).toBeLessThan(0);
  });
});
