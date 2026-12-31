// 계약(결정 017 Q91): 해·지구·별·구름이 하나의 시계. 하루 48분(30배), 해 방향 → 지구 밝은 면 방향,
// 구름은 같은 시계로 10분 사진을 20초에 넘김, 빛은 해를 따라 밤에도 아주 어둡지 않게. 기대값은 규칙(천문 공식·배율)에서 계산.
import { describe, expect, it } from 'vitest';
import {
  DAY_MS,
  EARTH_SHADE,
  HOUR_MS,
  STAGE_DEC_DEG,
  cloudBlendAt,
  cloudFramesToKeep,
  daylightAt,
  discToScene,
  litFraction,
  litSide,
  realSunDisc,
  sceneLight,
  stagedSunDisc,
  sunDiscAt,
} from './day-night.js';
import { earthCenterDirection, equatorialToSceneMatrix, mulMatVec, skyRotationDeg } from './sky.js';
import { sunDirectionEq } from './sun-geo.js';
import { SKY_DEFAULTS } from './sky-clock.js';

const DEG = Math.PI / 180;
const LON = 140.7; // 히마와리-9
const E17 = 17 * DEG;
const EARTH_DIR = [0, Math.sin(E17), -Math.cos(E17)]; // main.js와 같은 배치
const IMAGE_UP = [0, Math.cos(E17), Math.sin(E17)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const angleDeg = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b) / Math.hypot(...a) / Math.hypot(...b)))) / DEG;
const hourAngleDeg = (d) => Math.atan2(d[0], d[2]) / DEG;
const wrap180 = (x) => ((((x + 180) % 360) + 360) % 360) - 180;

// 위성 바로 아래(동경 140.7°)가 한낮인 때: UTC 12시 − 140.7°/15 ≈ 02:37, 11월 균시차 약 +15분 → 약 02:22 UTC
const NOON = Date.parse('2026-11-20T02:22:00Z');

describe('시계 하나: 같은 시각에서 해·별·구름이 함께 정해짐', () => {
  it('해 방향(원판 경로)은 별과 같은 하늘 계산(적도 → 장면)의 실제 해 방향과 0.1° 안에서 같음', () => {
    for (let h = 0; h < 24; h += 3) {
      const at = new Date(NOON + h * HOUR_MS);
      const eqToScene = equatorialToSceneMatrix(earthCenterDirection(at, LON), EARTH_DIR, IMAGE_UP);
      const viaSky = mulMatVec(eqToScene, sunDirectionEq(at));
      const viaDisc = discToScene(realSunDisc(at, LON), EARTH_DIR, IMAGE_UP);
      expect(angleDeg(viaSky, viaDisc)).toBeLessThan(0.1);
    }
  });
  it('연출은 높이(적위)만: 하루 중 자리(자전축 둘레 각)는 실제와 같고, 적위는 STAGE_DEC_DEG', () => {
    for (let h = 0; h < 24; h += 2) {
      const at = new Date(NOON + h * HOUR_MS);
      const real = realSunDisc(at, LON);
      const s = sunDiscAt(at, LON);
      expect(wrap180(hourAngleDeg(s) - hourAngleDeg(real))).toBeCloseTo(0, 6);
      expect(Math.asin(s[1]) / DEG).toBeCloseTo(STAGE_DEC_DEG, 6);
      expect(Math.asin(real[1]) / DEG).toBeLessThan(-18); // 실제 11월 적위 약 −20°
    }
  });
  it('시계 1시간: 해는 자전축 둘레로 약 15°(태양일), 별은 15.04°(항성일), 구름은 10분 사진 6장', () => {
    const t0 = new Date(NOON + 3 * HOUR_MS);
    const t1 = new Date(t0.getTime() + HOUR_MS);
    const dSun = wrap180(hourAngleDeg(sunDiscAt(t0, LON)) - hourAngleDeg(sunDiscAt(t1, LON)));
    expect(Math.abs(dSun)).toBeCloseTo(15, 1);
    expect(skyRotationDeg(t0, t1)).toBeCloseTo(15.041, 3);
    const frames = tenMinuteFrames();
    const a = cloudBlendAt(frames, t0.getTime());
    const b = cloudBlendAt(frames, t1.getTime());
    expect((b.a - a.a + frames.length) % frames.length).toBe(6);
  });
});

describe('해 방향 → 지구 밝은 면 방향', () => {
  it('위성 바로 아래가 한낮이면 꽉 참, 6시간 뒤 반달, 12시간 뒤(자정) 초승달', () => {
    expect(litFraction(sunDiscAt(new Date(NOON), LON))).toBeGreaterThan(0.95);
    expect(litFraction(sunDiscAt(new Date(NOON + 6 * HOUR_MS), LON))).toBeCloseTo(0.5, 1);
    expect(litFraction(sunDiscAt(new Date(NOON + 12 * HOUR_MS), LON))).toBeLessThan(0.05);
  });
  it('오후(해가 서쪽으로)는 밝은 면이 서쪽(왼쪽), 오전은 동쪽(오른쪽)', () => {
    expect(litSide(sunDiscAt(new Date(NOON + 6 * HOUR_MS), LON))[0]).toBeLessThan(-0.9);
    expect(litSide(sunDiscAt(new Date(NOON - 6 * HOUR_MS), LON))[0]).toBeGreaterThan(0.9);
  });
  it('밝은 면은 늘 화면에 보이는 해 쪽을 향함(원판에 비친 해 방향과 같은 쪽)', () => {
    const z = EARTH_DIR.map((c) => -c);
    const x = [IMAGE_UP[1] * z[2] - IMAGE_UP[2] * z[1], IMAGE_UP[2] * z[0] - IMAGE_UP[0] * z[2], IMAGE_UP[0] * z[1] - IMAGE_UP[1] * z[0]];
    for (let h = 1; h < 24; h += 1) {
      const d = sunDiscAt(new Date(NOON + h * HOUR_MS), LON);
      const sc = discToScene(d, EARTH_DIR, IMAGE_UP);
      const side = litSide(d);
      const seen = [dot(sc, x), dot(sc, IMAGE_UP)]; // 장면의 해를 원판 평면(오른쪽·위)에 비춤
      expect(side[0] * seen[0] + side[1] * seen[1]).toBeGreaterThan(0.99 * Math.hypot(...seen));
    }
  });
  it('표면 햇빛: 해 바로 아래 1, 반대편은 밤 값, 경계(90°)는 그 사이, 천정각이 커질수록 줄어듦', () => {
    const s = stagedSunDisc([0, 0, 1]);
    expect(daylightAt(s, s)).toBe(1);
    expect(daylightAt(s.map((c) => -c), s)).toBeCloseTo(EARTH_SHADE.night, 9);
    const at = (deg) => {
      const r = deg * DEG;
      return daylightAt([Math.sin(r), 0, Math.cos(r)], [0, 0, 1]);
    };
    expect(at(EARTH_SHADE.dayFullDeg)).toBeCloseTo(1, 9);
    expect(at(90)).toBeGreaterThan(EARTH_SHADE.night);
    expect(at(90)).toBeLessThan(1);
    expect(at(EARTH_SHADE.nightDeg)).toBeCloseTo(EARTH_SHADE.night, 9);
    for (let d = 80; d < 100; d++) expect(at(d + 1)).toBeLessThanOrEqual(at(d));
  });
});

describe('바닥·바다 빛은 해를 따라', () => {
  it('해가 지평선 아래(−2° 밑)면 해 빛 0, 10° 위면 다 켜짐, 사이는 점점', () => {
    expect(sceneLight(-3, 0.5).sun).toBe(0);
    expect(sceneLight(10, 0.5).sun).toBeCloseTo(2.2, 9);
    expect(sceneLight(4, 0.5).sun).toBeGreaterThan(0);
    expect(sceneLight(4, 0.5).sun).toBeLessThan(2.2);
  });
  it('낮은 해는 따뜻한 색(붉은 쪽), 높은 해는 흰색', () => {
    const low = sceneLight(2, 0.5).sunColor;
    expect(low[0] / low[2]).toBeGreaterThan(1.5);
    expect(sceneLight(30, 0.5).sunColor).toEqual([1, 1, 1]);
  });
  it('밤에도 아주 어둡지 않게: 하루 내내(1분 간격) 해+지구광+별빛 ≥ 0.3, 밤엔 꽉 찬 지구가 지구광', () => {
    let nightSeen = false;
    for (let m = 0; m < 24 * 60; m++) {
      const d = sunDiscAt(new Date(NOON + m * 60_000), LON);
      const elev = Math.asin(discToScene(d, EARTH_DIR, IMAGE_UP)[1]) / DEG;
      const L = sceneLight(elev, litFraction(d));
      expect(L.sun + L.earth + L.ambient).toBeGreaterThanOrEqual(0.3);
      if (L.sun === 0) {
        nightSeen = true;
        expect(L.earth).toBeGreaterThan(0.5); // 해가 진 동안 하늘의 지구는 거의 꽉 참
      }
    }
    expect(nightSeen).toBe(true); // 하루에 밤이 있음(아침·낮·저녁·밤)
  });
  it('#202 밤 바닥(꽉 찬 지구, 높이 20°)은 낮 바닥(해 20°)의 약 절반 — 1 stop 어둡게(0.4~0.6배)', () => {
    const flat = (L, elevDeg, key) => L[key] * Math.sin(elevDeg * DEG) + L.ambient; // 평평한 바닥이 받는 빛
    const night = flat(sceneLight(-30, 1), SKY_DEFAULTS.earthElevDeg, 'earth');
    const day = flat(sceneLight(20, 0), 20, 'sun');
    expect(night / day).toBeGreaterThan(0.4);
    expect(night / day).toBeLessThan(0.6);
  });
  it('#202 근거 계산: 보름 지구 반사광 60~75 mW/m² ÷ 햇빛 1361 W/m² ≈ 1/20,000, 1/5 거리면 25배 → 햇빛의 약 1/800', () => {
    const ratioReal = 0.0675 / 1361;
    expect(1 / ratioReal).toBeGreaterThan(18_000);
    expect(1 / ratioReal).toBeLessThan(23_000);
    expect(1 / (ratioReal * 25)).toBeCloseTo(806, -1); // 25 = 5²(밝기는 거리 제곱에 반비례)
  });
});

/** 10분 간격 구름 사진 144장(하루), 11/17 03:10 ~ 11/18 03:00 UTC */
function tenMinuteFrames() {
  const last = Date.parse('2026-11-18T03:00:00Z');
  return Array.from({ length: 144 }, (_, i) => ({ t: last - (143 - i) * 10 * 60_000 }));
}

describe('구름: 같은 시계로 10분 사진을 20초에 걸쳐 겹쳐 넘김', () => {
  const frames = tenMinuteFrames();
  const n = frames.length;
  it('시계가 사진 시각이면 그 한 장, 두 사진 사이 절반이면 반씩', () => {
    expect(cloudBlendAt(frames, frames[40].t)).toEqual({ a: 40, b: 41, mix: 0, shown: 40 });
    const half = cloudBlendAt(frames, frames[40].t + 5 * 60_000);
    expect([half.a, half.b, half.mix]).toEqual([40, 41, 0.5]);
  });
  it('하루 중 같은 시각이면 날짜가 달라도 같은 사진(하루 주기)', () => {
    const t = frames[70].t + 3 * 60_000;
    expect(cloudBlendAt(frames, t + 3 * DAY_MS)).toEqual(cloudBlendAt(frames, t));
    expect(cloudBlendAt(frames, t - 2 * DAY_MS)).toEqual(cloudBlendAt(frames, t));
  });
  it('하루가 넘어가는 곳(마지막 장 → 첫 장)도 두 장을 섞어 넘김', () => {
    const b = cloudBlendAt(frames, frames[n - 1].t + 5 * 60_000);
    expect([b.a, b.b]).toEqual([n - 1, 0]);
    expect(b.mix).toBeCloseTo(0.5, 9);
    expect(cloudBlendAt(frames, frames[n - 1].t)).toEqual({ a: n - 1, b: n - 1, mix: 0, shown: n - 1 });
  });
  it('30배: 실제 20초 동안 섞는 비율이 0 → 1로 고르게(한 장 넘김), 툭 바뀌지 않음', () => {
    const rate = 30;
    let prev = null;
    for (let s = 0; s <= 20; s += 0.5) {
      const b = cloudBlendAt(frames, frames[10].t + s * 1000 * rate);
      const pos = b.a + b.mix; // 사진 번호 + 섞는 비율 = 이어지는 위치
      if (prev !== null) expect(pos - prev).toBeCloseTo(1 / 40, 9);
      prev = pos;
    }
  });
  it('받아 둘 사진: 섞는 두 장 + 다음 두 장, 하루 끝에서는 첫 장으로 이어짐', () => {
    expect(cloudFramesToKeep({ a: 5, b: 6 }, n)).toEqual([5, 6, 7, 8]);
    expect(cloudFramesToKeep({ a: n - 1, b: 0 }, n)).toEqual([n - 1, 0, 1, 2]);
    expect(cloudFramesToKeep(null, n)).toEqual([]);
  });
  it('사진이 없거나 한 장이면', () => {
    expect(cloudBlendAt([], 0)).toBeNull();
    expect(cloudBlendAt([{ t: 5 }], 99)).toEqual({ a: 0, b: 0, mix: 0, shown: 0 });
  });
});
