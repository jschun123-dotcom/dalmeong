// #179 망원으로 보는 것들: 크기는 실제(겉보기 지름 → 픽셀), 맨눈엔 점·망원엔 원반, 사진은 망원으로 근처를 볼 때만, 명소의 자리·방향은 실제
import { describe, expect, it } from 'vitest';
import { LANDMARKS, NAKED_EYE, PLANET_ZOOM, landmarkLook, TARGET_NAMES, aboveHorizon, discMix, discPx, planetScaleAt, scopeMix, scopeZoomFromQuery, skyPlaneBasis, spinDeg, toScene, wantPhoto } from './sky-objects.js';
import { orbitFor, siteFor, skyAt } from './sky-clock.js';
import { PLANET_KEYS, planetsAt, raDecToEq } from './planets.js';
import { LOOK } from './look.js';
import { starBrightness } from './stars.js';

describe('크기: 실제 겉보기 지름 그대로', () => {
  it('목성 38″는 망원 ×40(세로 0.9°)·화면 높이 1080 px에서 약 12.7 px, 맨눈(36°)에서는 0.3 px', () => {
    expect(discPx(38, 0.9, 1080)).toBeCloseTo(12.67, 1);
    expect(discPx(38, 36, 1080)).toBeCloseTo(0.317, 2);
  });
  it('4 px 넘으면 원반, 1.5 px 아래는 점', () => {
    expect(discMix(1)).toBe(0);
    expect(discMix(5)).toBe(1);
    expect(discMix(2.75)).toBeGreaterThan(0);
    expect(discMix(2.75)).toBeLessThan(1);
  });
});

describe('비교용 ?scope=N', () => {
  it('40~800만 받고 그 밖·없음은 기본 400(Q130)', () => {
    expect(scopeZoomFromQuery('?scope=40')).toBe(40);
    expect(scopeZoomFromQuery('?scope=800')).toBe(800);
    expect(scopeZoomFromQuery('')).toBe(400);
    expect(scopeZoomFromQuery('?scope=10')).toBe(400);
    expect(scopeZoomFromQuery('?scope=5000')).toBe(400);
    expect(scopeZoomFromQuery('?scope=abc')).toBe(400);
  });
});

describe('망원으로 당길 때만', () => {
  it('일반 확대 한계 10°에서 0 → 5°에서 1(명소 사진·목성 위성이 나타나는 정도)', () => {
    expect(scopeMix(36)).toBe(0);
    expect(scopeMix(10)).toBe(0);
    expect(scopeMix(5)).toBe(1);
    expect(scopeMix(7.5)).toBeCloseTo(0.5, 5);
  });
  it('사진은 망원이고 시야 안쪽 근처일 때만 받음', () => {
    expect(wantPhoto({ tele: false, sepDeg: 0, fovDeg: 3, sizeDeg: 3 })).toBe(false);
    expect(wantPhoto({ tele: true, sepDeg: 2, fovDeg: 3, sizeDeg: 1 })).toBe(true);
    expect(wantPhoto({ tele: true, sepDeg: 10, fovDeg: 3, sizeDeg: 3 })).toBe(false);
  });
});

describe('자전: 실제 주기', () => {
  it('목성은 9.925시간(System III)에 한 바퀴, 금성은 거꾸로 243일', () => {
    const t0 = Date.UTC(2026, 10, 21);
    const d = (a, b) => ((a - b + 540) % 360) - 180;
    expect(Math.abs(d(spinDeg('jupiter', t0 + 9.925 * 3.6e6), spinDeg('jupiter', t0)))).toBeLessThan(0.5);
    expect(d(spinDeg('venus', t0 + 86_400_000), spinDeg('venus', t0))).toBeCloseTo(-1.4813688, 4);
  });
});

describe('명소 사진 판의 방향: 북쪽이 위, 동쪽이 왼쪽(하늘을 안에서 봄)', () => {
  it('적경 0° 적위 0°를 볼 때 오른쪽 = 적경이 줄어드는 쪽', () => {
    const b = skyPlaneBasis([1, 0, 0], [0, 0, 1]);
    expect(b.up.map((c) => Math.round(c * 1e6) / 1e6)).toEqual([0, 0, 1]);
    expect(b.right.map((c) => Math.round(c * 1e6) / 1e6)).toEqual([0, -1, 0]);
    expect(b.back).toEqual([-1, -0, -0]);
  });
});

describe('명소 자리: 실제 적경·적위, 쉼터(달 위도 60°N, 자전축 = 천구 북극)에서 뜨는 것만 고를 수 있음', () => {
  const orbit = orbitFor(384_400 / 5);
  const site = siteFor(orbit.distanceKm);
  const t0 = Date.UTC(2026, 10, 21);
  const hours = Array.from({ length: 60 }, (_, h) => t0 + h * 3.6e6); // 해 한 바퀴(약 59시간)
  const maxAlt = (l) => Math.max(...hours.map((ms) => toScene(skyAt(ms, orbit, site).eqToScene, raDecToEq(l.raDeg, l.decDeg))[1]));
  it('마젤란은하(적위 −70°쯤)는 한 번도 뜨지 않고, 안드로메다(+41°)는 높이 뜸', () => {
    const by = Object.fromEntries(LANDMARKS.map((l) => [l.key, l]));
    expect(maxAlt(by.lmc)).toBeLessThan(0);
    expect(maxAlt(by.smc)).toBeLessThan(0);
    expect(Math.asin(maxAlt(by.m31)) * 180 / Math.PI).toBeGreaterThan(60); // 최고 높이 = 90 − 60 + 41 = 71°
  });
  it('지평선 아래 대상은 고를 수 없음', () => {
    expect(aboveHorizon([0, -0.01, -1])).toBe(false);
    expect(aboveHorizon([0, 0.2, -1])).toBe(true);
  });
  it('해·지구·행성 5개·명소마다 이름이 있음', () => {
    for (const k of ['sun', 'earth', ...PLANET_KEYS, ...LANDMARKS.map((l) => l.key)]) expect(TARGET_NAMES[k]).toBeTruthy();
  });
});

describe('망원 속 행성 크게 보기(연출, 결정 018 11/22)', () => {
  const BASE = 36; // 기본 세로 시야(°, look.js 기본)
  const tele400 = BASE / LOOK.teleMaxZoom;
  it('맨눈(넓게)에서는 실제 크기(배율 1), 설정을 끄면 망원에서도 1', () => {
    expect(planetScaleAt(BASE)).toBe(1);
    expect(planetScaleAt(LOOK.fovMinDeg)).toBe(1);
    expect(planetScaleAt(tele400, PLANET_ZOOM.scale, false)).toBe(1);
  });
  it('망원으로 당기면 정한 배율까지 — 그 사이는 끊김 없이', () => {
    expect(planetScaleAt(LOOK.fovMinDeg / 2)).toBeCloseTo(PLANET_ZOOM.scale, 12);
    expect(planetScaleAt(tele400)).toBeCloseTo(PLANET_ZOOM.scale, 12);
    const mid = planetScaleAt(LOOK.fovMinDeg * 0.75);
    expect(mid).toBeGreaterThan(1);
    expect(mid).toBeLessThan(PLANET_ZOOM.scale);
  });
  it('기본 배율이면 ×400에서 목성(2026-11-21, 38″)이 화면 높이의 1/3~1/2', () => {
    const jup = planetsAt(Date.UTC(2026, 10, 21)).jupiter.diamArcsec;
    const frac = (jup * planetScaleAt(tele400)) / 3600 / tele400;
    expect(frac).toBeGreaterThan(1 / 3);
    expect(frac).toBeLessThan(1 / 2);
  });
  it('모든 행성에 같은 배율 — 행성끼리 크기 비율은 실제 그대로', () => {
    const p = planetsAt(Date.UTC(2026, 10, 21));
    const k = planetScaleAt(tele400);
    const real = p.saturn.diamArcsec / p.jupiter.diamArcsec;
    expect((p.saturn.diamArcsec * k) / (p.jupiter.diamArcsec * k)).toBeCloseTo(real, 12);
  });
});

describe('#300 ⑪ 안드로메다: 넓게 볼 때도 맨눈 밝기 얼룩, 당길수록 또렷하게', () => {
  const nk = starBrightness(NAKED_EYE.m31.vMag);
  it('맨눈 등급은 NED RC3 V_T 3.44', () => {
    expect(NAKED_EYE.m31.vMag).toBe(3.44);
  });
  it('넓게(zoom 0): 사진을 늘 받아 두고, 밝기 = 3.44등급 별 밝기 × 배율(0보다 큼), 가장 흐림', () => {
    const w = landmarkLook('m31', 0, nk);
    expect(w.always).toBe(true);
    expect(w.k).toBeCloseTo(nk * NAKED_EYE.m31.wideScale, 12);
    expect(w.k).toBeGreaterThan(0);
    expect(w.bias).toBe(NAKED_EYE.m31.maxBias);
  });
  it('망원 끝(zoom 1): 사진 그대로(밝기 1·흐림 0)', () => {
    expect(landmarkLook('m31', 1, nk)).toEqual({ k: 1, bias: 0, always: true });
  });
  it('당기는 동안 밝기는 늘기만, 흐림은 줄기만 — 한 걸음(zoom 0.01)에 밝기 1 % 남짓만 바뀜(갑자기 큰 사진 없음)', () => {
    let prev = landmarkLook('m31', 0, nk);
    for (let i = 1; i <= 100; i++) {
      const cur = landmarkLook('m31', i / 100, nk);
      expect(cur.k).toBeGreaterThanOrEqual(prev.k);
      expect(cur.bias).toBeLessThanOrEqual(prev.bias);
      expect(cur.k - prev.k).toBeLessThanOrEqual(0.011);
      prev = cur;
    }
  });
  it('다른 성운은 예전 그대로: 넓게 0, 망원일 때만 받음, 흐림 없음', () => {
    for (const key of ['m42', 'm45', 'm13']) {
      expect(landmarkLook(key, 0, 0.5)).toEqual({ k: 0, bias: 0, always: false });
      expect(landmarkLook(key, 0.6, 0.5)).toEqual({ k: 0.6, bias: 0, always: false });
    }
  });
});
