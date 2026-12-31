// #187(결정 018 Q114 확정): 하늘 시계 하나 — 기대값은 규칙(1/5 거리·해 한 바퀴 60분·화면 시각 식)과 알려진 물리(케플러·진짜 달 주기)에서.
import { describe, expect, it } from 'vitest';
import {
  MOON, ORBIT_EPOCH_MS, SKY_DEFAULTS, clockLabel, earthElevationDeg, lapMsFor, lapPhase, orbitFor, realEarthDeg,
  screenTimeMs, seamDim, siteFor, skyAt, skyOptionsFromQuery, startPitchDeg, sunEquatorial,
} from './sky-clock.js';

const H = 3_600_000;
const D = 86_400_000;
const angDeg = (a, b) => Math.acos(Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * (180 / Math.PI);
const lonDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
const fifth = orbitFor(MOON.realKm / 5);

describe('궤도(케플러 3법칙)', () => {
  it('진짜 거리면 진짜 달 주기: 공전 27.32일·삭망 29.53일(태양 섭동 없는 원궤도라 0.3% 안)', () => {
    const real = orbitFor(MOON.realKm);
    expect(real.siderealMs / D).toBeCloseTo(27.32, 0);
    expect(Math.abs(real.siderealMs / D / 27.3217 - 1)).toBeLessThan(0.003);
    expect(Math.abs(real.synodicMs / D / 29.5306 - 1)).toBeLessThan(0.003);
  });
  it('1/5 거리: 공전 = 진짜 ÷ 5^1.5, 해 한 바퀴 ≈ 59시간, 달에서 본 지구 자전 ≈ 40.5시간', () => {
    expect(fifth.siderealMs / orbitFor(MOON.realKm).siderealMs).toBeCloseTo(1 / 5 ** 1.5, 6);
    expect(fifth.synodicMs / H).toBeGreaterThan(58.5);
    expect(fifth.synodicMs / H).toBeLessThan(59.5);
    expect(fifth.earthTurnMs / H).toBeGreaterThan(40);
    expect(fifth.earthTurnMs / H).toBeLessThan(41);
  });
  it('기본 95배(사람 11/22 확정)면 해 한 바퀴 ≈ 화면 37분, 지구 자전 ≈ 26분', () => {
    expect(SKY_DEFAULTS.speed).toBe(95);
    expect(fifth.synodicMs / 95 / 60_000).toBeCloseTo(37.3, 0);
    expect(fifth.earthTurnMs / 95 / 60_000).toBeCloseTo(25.6, 0);
  });
});

describe('화면 시각 = 지금 − 해 한 바퀴 × (1 − 바퀴 위치)', () => {
  const speed = 59; // 공식 확인용 예시 배율(한 바퀴 ms가 거의 정수라 바퀴 경계를 정확히 잡음 — 기본값 95는 위 시험에서)
  const lap = lapMsFor(fifth, speed);
  const start = Math.ceil(Date.UTC(2026, 10, 21) / lap) * lap; // 어떤 바퀴의 처음
  it('바퀴 처음 = 지금 − 해 한 바퀴, 끝 바로 전 ≈ 지금', () => {
    expect(screenTimeMs(start, fifth, speed)).toBeCloseTo(start - fifth.synodicMs, -1);
    expect(screenTimeMs(start + lap - 1, fifth, speed)).toBeGreaterThan(start + lap - 1 - 60 * speed);
  });
  it('바퀴 안에서는 speed배로 흐름', () => {
    const a = screenTimeMs(start + 1000 * 60, fifth, speed);
    const b = screenTimeMs(start + 1000 * 61, fifth, speed);
    expect(b - a).toBeCloseTo(1000 * speed, -1);
  });
  it('이음매에서 정확히 해 한 바퀴 되돌아감 → 다음 바퀴는 최신 시간이 붙음(시작점이 실제 시간과 함께 앞으로)', () => {
    const before = screenTimeMs(start + lap - 1, fifth, speed);
    const after = screenTimeMs(start + lap, fifth, speed);
    expect(before - after).toBeCloseTo(fifth.synodicMs - speed, -1);
    expect(screenTimeMs(start + lap, fifth, speed) - screenTimeMs(start, fifth, speed)).toBeCloseTo(lap, -1);
  });
  it('이음매 흐림: 이음매에서 가장 흐림(1), 3초 밖은 0', () => {
    expect(seamDim(start, lap)).toBeCloseTo(1, 5);
    expect(seamDim(start + 3000, lap)).toBe(0);
    expect(seamDim(start - 1500, lap)).toBeGreaterThan(0);
    expect(seamDim(start + lap / 2, lap)).toBe(0);
    expect(lapPhase(start + lap / 2, lap)).toBeCloseTo(0.5, 9);
  });
});

describe('관측 자리와 하늘', () => {
  const site = siteFor(fifth.distanceKm); // 기본: 달 위도 60°N(사람 11/21 14:10)
  const eqSite = siteFor(fifth.distanceKm, 0); // 비교: 적도 가장자리
  const decAt = (t) => Math.asin(sunEquatorial(t)[2]) * (180 / Math.PI);
  const dayFraction = (s, t0) => {
    let up = 0;
    const n = 600;
    for (let i = 0; i < n; i++) if (skyAt(t0 + (fifth.synodicMs * i) / n, fifth, s).sunScene[1] > 0) up++;
    return up / n;
  };
  /** 지구 원판에서 지구 북쪽이 화면 위에서 기운 각(도) */
  const northTilt = (s) => {
    const d = s.earthDirScene;
    const upProj = [-d[1] * d[0], 1 - d[1] * d[1], -d[1] * d[2]];
    const n = Math.hypot(...upProj);
    return angDeg(s.earthNorthScene, upProj.map((c) => c / n));
  };
  it('지구 높이 기본 20°(시차 포함, 사람 11/21 밤), 장면에서도 지구가 앞쪽 20° 위 — 위도와 관계없이', () => {
    expect(SKY_DEFAULTS.earthElevDeg).toBe(20);
    expect(earthElevationDeg(site.thetaRad, fifth.distanceKm)).toBeCloseTo(20, 6);
    for (const s of [site, eqSite]) {
      const f = skyAt(Date.UTC(2026, 10, 21, 3), fifth, s);
      expect(Math.asin(f.earthDirScene[1]) * (180 / Math.PI)).toBeCloseTo(20, 6);
      expect(f.earthDirScene[0]).toBeCloseTo(0, 9);
      expect(f.earthDirScene[2]).toBeLessThan(0);
    }
  });
  it('쉼터 = 달 위도 60°, 경도는 cos 위도 · cos 경도 = cos θ', () => {
    expect(site.latDeg).toBe(60);
    expect(Math.cos(60 * (Math.PI / 180)) * Math.cos(site.lonDeg * (Math.PI / 180))).toBeCloseTo(Math.cos(site.thetaRad), 9);
  });
  it('조석 고정: 지구 방향·지구 북쪽은 장면에서 늘 그대로. 지구 북쪽 기울기: 위도 60°는 약 30°(거의 섬), 적도는 90°(옆으로 누움)', () => {
    const a = skyAt(Date.UTC(2026, 10, 21, 3), fifth, site);
    const b = skyAt(Date.UTC(2026, 10, 22, 11), fifth, site);
    expect(angDeg(a.earthDirScene, b.earthDirScene)).toBeLessThan(1e-4);
    expect(angDeg(a.earthNorthScene, b.earthNorthScene)).toBeLessThan(1e-4);
    expect(northTilt(a)).toBeGreaterThan(20);
    expect(northTilt(a)).toBeLessThan(40);
    expect(northTilt(skyAt(Date.UTC(2026, 10, 21, 3), fifth, eqSite))).toBeCloseTo(90, 0);
  });
  it('기준 시각(11/24 15:00 KST)에 지구 원판 한가운데 ≈ 동경 140.7°(관측 자리의 시차 약 1.2° 안)', () => {
    expect(ORBIT_EPOCH_MS).toBe(Date.UTC(2026, 10, 24, 6));
    const s = skyAt(ORBIT_EPOCH_MS, fifth, site);
    expect(lonDiff(s.subObs.lonDeg, 140.7)).toBeLessThan(2);
    expect(Math.abs(s.subObs.latDeg)).toBeLessThan(2);
  });
  it('지구 같은 면이 다시 정면 = 달에서 본 자전 주기(≈40.5시간), 원판은 서쪽으로 돎', () => {
    const t = Date.UTC(2026, 10, 21);
    const a = skyAt(t, fifth, site).subObs.lonDeg;
    expect(lonDiff(skyAt(t + fifth.earthTurnMs, fifth, site).subObs.lonDeg, a)).toBeLessThan(0.05);
    const later = skyAt(t + H, fifth, site).subObs.lonDeg;
    expect(((later - a + 540) % 360) - 180).toBeLessThan(0); // 한 시간 뒤 더 서쪽
  });
  it('해: 실제 천체력 방향, 지구 위상은 해-지구 각에서(해가 지구 반대편이면 꽉 참)', () => {
    const t = Date.UTC(2026, 10, 21, 5);
    const s = skyAt(t, fifth, site);
    expect(angDeg(s.sunEq, sunEquatorial(t))).toBe(0);
    const sep = angDeg(s.sunScene, s.earthDirScene) * (Math.PI / 180);
    expect(s.lit).toBeCloseTo((1 - Math.cos(sep)) / 2, 2);
  });
  it('낮의 비율 = acos(−tan 위도 · tan 해 적위)/π: 11월 위도 60°는 약 28%(겨울), 6월은 약 72%, 적도는 늘 절반(±3%)', () => {
    const rule = (latDeg, t) => Math.acos(-Math.tan(latDeg * (Math.PI / 180)) * Math.tan(decAt(t) * (Math.PI / 180))) / Math.PI;
    const nov = Date.UTC(2026, 10, 21);
    const jun = Date.UTC(2026, 5, 21);
    expect(Math.abs(dayFraction(site, nov) - rule(60, nov))).toBeLessThan(0.03);
    expect(rule(60, nov)).toBeLessThan(0.32);
    expect(Math.abs(dayFraction(site, jun) - rule(60, jun))).toBeLessThan(0.03);
    expect(rule(60, jun)).toBeGreaterThan(0.68);
    expect(Math.abs(dayFraction(eqSite, nov) - 0.5)).toBeLessThan(0.03);
  });
  it('이음매(화면 시각이 해 한 바퀴 되돌아감) 앞뒤로 해 자리·지구 위상은 거의 같음(해 적위가 59시간에 움직인 만큼, 11월 약 0.6° — 1° 안)', () => {
    const t = Date.UTC(2026, 10, 21, 7);
    const a = skyAt(t, fifth, site);
    const b = skyAt(t - fifth.synodicMs, fifth, site);
    expect(angDeg(a.sunScene, b.sunScene)).toBeLessThan(1);
    expect(Math.abs(a.lit - b.lit)).toBeLessThan(0.01);
  });
  it('?earthAlt= 8·10·17도 그 높이에 쉼터가 놓임(위도 60° 그대로)', () => {
    for (const alt of [8, 10, 17]) {
      const s = siteFor(fifth.distanceKm, 60, alt);
      expect(earthElevationDeg(s.thetaRad, fifth.distanceKm)).toBeCloseTo(alt, 6);
      expect(Math.asin(Math.sin(s.thetaRad) * Math.sin(s.psiRad)) * (180 / Math.PI)).toBeCloseTo(60, 6);
    }
    const lower = siteFor(fifth.distanceKm, 60, 10);
    expect(lower.thetaRad).toBeGreaterThan(site.thetaRad); // 지구가 낮을수록 더 가장자리(지구 바로 아래 점에서 멂)
  });
  it('그 거리의 실제 지구 크기 ≈ 9.5°(연출 20°는 키운 것)', () => {
    expect(realEarthDeg(skyAt(Date.UTC(2026, 10, 21), fifth, site).distanceToEarthKm)).toBeCloseTo(9.5, 0);
  });
});

describe('주소 옵션과 표시', () => {
  it('기본: 1/5 거리, 95배, 지구 크기 20°·높이 20°, 위도 60°', () => {
    expect(skyOptionsFromQuery('')).toEqual({ distanceKm: MOON.realKm / 5, speed: 95, earthDeg: 20, latDeg: 60, earthElevDeg: 20 });
    expect(SKY_DEFAULTS.speed).toBe(95);
  });
  it('?earthAlt=도(3~20), 범위 밖·글자는 20', () => {
    for (const a of [8, 10, 13, 17]) expect(skyOptionsFromQuery(`?earthAlt=${a}`).earthElevDeg).toBe(a);
    expect(skyOptionsFromQuery('?earthAlt=12.5').earthElevDeg).toBe(12.5);
    for (const bad of ['2', '21', '-5', 'x', '']) expect(skyOptionsFromQuery(`?earthAlt=${bad}`).earthElevDeg).toBe(20);
  });
  it('처음 시선: 지구 중심이 화면 위쪽 1/3 줄(가운데에서 반높이의 1/3 위)', () => {
    for (const [elev, vfov] of [[13, 50], [8, 40], [17, 60]]) {
      const pitch = startPitchDeg(elev, vfov);
      const r = Math.PI / 180;
      const ndcY = Math.tan((elev - pitch) * r) / Math.tan((vfov / 2) * r); // 원근 투영의 세로 위치(−1 아래 ~ 1 위)
      expect(ndcY).toBeCloseTo(1 / 3, 9);
      expect(pitch).toBeLessThan(elev); // 지구보다 조금 아래를 봄 → 지구가 가운데보다 위
    }
    expect(startPitchDeg(13, 50)).toBeCloseTo(13 - Math.atan(Math.tan(25 * (Math.PI / 180)) / 3) * (180 / Math.PI), 9);
  });
  it('?lat=도(−70~70), 범위 밖은 60', () => {
    expect(skyOptionsFromQuery('?lat=0').latDeg).toBe(0);
    expect(skyOptionsFromQuery('?lat=45').latDeg).toBe(45);
    expect(skyOptionsFromQuery('?lat=80').latDeg).toBe(60);
    expect(skyOptionsFromQuery('?lat=x').latDeg).toBe(60);
  });
  it('?moon=N(1/N)·?moon=60k(km)·?speed=·?earth=real|도, 범위 밖은 기본값', () => {
    expect(skyOptionsFromQuery('?moon=4').distanceKm).toBe(MOON.realKm / 4);
    expect(skyOptionsFromQuery('?moon=60k').distanceKm).toBe(60000);
    expect(skyOptionsFromQuery('?moon=10').distanceKm).toBe(MOON.realKm / 5);
    expect(skyOptionsFromQuery('?moon=20k').distanceKm).toBe(MOON.realKm / 5);
    expect(skyOptionsFromQuery('?speed=30').speed).toBe(30);
    expect(skyOptionsFromQuery('?speed=1').speed).toBe(95);
    expect(skyOptionsFromQuery('?speed=abc').speed).toBe(95);
    expect(skyOptionsFromQuery('?earth=real').earthDeg).toBe('real');
    expect(skyOptionsFromQuery('?earth=12').earthDeg).toBe(12);
    expect(skyOptionsFromQuery('?earth=99').earthDeg).toBe(20); // 범위 밖 → 기본 20°
  });
  it('구석 표시: 한국 시각 · 배율', () => {
    expect(clockLabel(Date.UTC(2026, 10, 21, 14, 20), 59)).toBe('2026-11-21 23:20 KST · 59배');
  });
});