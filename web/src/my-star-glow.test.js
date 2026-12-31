// 계약(#295): 내 별 반짝임은 느긋하게(처음엔 0에서 천천히, 그 뒤 주기대로 부드럽게, 꺼지지 않음),
// 저장된 자리는 지금 내 별(hip)의 것일 때만 쓰고(은하·성운·다른 별·모양 틀림 → null), 화면 점은 고른 별 자리에.
import { describe, expect, it } from 'vitest';
import { CONTRAST_COLORS, createMyStarGlow, deltaE, glowColorMix, glowLevel, pickContrastColor, readMyStarPos, srgbToLab, writeMyStarPos } from './my-star-glow.js';
import { bvToSRGB } from './stars.js';

const opt = { periodSec: 6, peak: 0.6, fadeInSec: 3 };

describe('glowLevel', () => {
  it('처음은 0에서 시작해 fadeInSec 동안 천천히 오름(갑자기 켜지지 않음)', () => {
    expect(glowLevel(0, opt)).toBe(0);
    expect(glowLevel(0.3, opt)).toBeLessThan(0.05);
  });
  it('나타난 뒤에는 peak/4 ~ peak 사이를 주기대로(꺼지지 않음)', () => {
    expect(glowLevel(6, opt)).toBeCloseTo(0.6 * 0.25, 6); // 주기 끝 = 바닥
    expect(glowLevel(9, opt)).toBeCloseTo(0.6, 6); // 반 주기 = 가장 밝음
    for (let t = 3; t < 30; t += 0.1) {
      const v = glowLevel(t, opt);
      expect(v).toBeGreaterThanOrEqual(0.15 - 1e-9);
      expect(v).toBeLessThanOrEqual(0.6 + 1e-9);
    }
  });
  it('프레임 사이(1/30초) 변화가 작음 — 깜빡이지 않음', () => {
    let maxStep = 0;
    for (let t = 0; t < 30; t += 1 / 30) maxStep = Math.max(maxStep, Math.abs(glowLevel(t + 1 / 30, opt) - glowLevel(t, opt)));
    // 물결 기울기 최대 0.375·2π/6·0.6 ≈ 0.24/초, 처음 3초는 나타나기(smoothstep 최대 1.5/3초)가 겹쳐 ≈ 0.37/초 → 1/30초에 약 0.012
    // (가장 밝을 때 0.6의 2 % — 한 프레임에 눈에 띄게 튀지 않음)
    expect(maxStep).toBeLessThan(0.015);
  });
});

describe('내 별 자리 저장', () => {
  const star = { hip: 32349, raDeg: 101.2885, decDeg: -16.7131, bv: 0.009 };
  it('저장한 자리를 그 별이 내 별일 때만 돌려줌', () => {
    const raw = writeMyStarPos(star);
    expect(readMyStarPos(raw, 'hip:32349')).toEqual({ key: 'hip:32349', raDeg: 101.2885, decDeg: -16.7131, bv: 0.009, name: 'HIP 32349' }); // 이름 없는 별 → HIP 번호(#295 하늘 보기 줄)
    expect(readMyStarPos(writeMyStarPos({ ...star, name: 'Sirius' }), 'hip:32349').name).toBe('시리우스');
    expect(readMyStarPos(raw, 'hip:7')).toBeNull(); // 다른 별로 바꿈
    expect(readMyStarPos(raw, 'm31')).toBeNull(); // 은하는 반짝이지 않음
    expect(readMyStarPos(raw, null)).toBeNull();
  });
  it('모양이 틀리면 null', () => {
    for (const raw of [null, '', '{', 'null', '{"key":"hip:1"}', '{"key":"hip:1","raDeg":400,"decDeg":0}', '{"key":"hip:1","raDeg":10,"decDeg":-91}']) {
      expect(readMyStarPos(raw, 'hip:1')).toBeNull();
    }
    expect(readMyStarPos('{"key":"hip:1","raDeg":10,"decDeg":5}', 'hip:1')?.bv).toBeNull();
  });
});

describe('createMyStarGlow', () => {
  const R = [[1, 0, 0], [0, 0, 1], [0, -1, 0]]; // 적도 (x,y,z) → 장면 (x, z, −y)
  it('고른 별 자리(구 반지름)에 한 점, 숨기면 안 보임, 천천히 밝아짐', () => {
    const g = createMyStarGlow({ R, radius: 100, pixelRatio: 1 });
    expect(g.points.visible).toBe(false);
    g.set({ key: 'hip:1', raDeg: 0, decDeg: 90, bv: 0.6 }); // 북극 → 장면 위(y)
    expect(g.points.visible).toBe(true);
    const p = g.points.geometry.attributes.position.array;
    expect([p[0], p[1], p[2]].map((v) => Math.round(v))).toEqual([0, 100, 0]);
    g.update(0.1);
    const early = g.points.geometry.attributes.color.array[0];
    g.update(4.4);
    expect(g.points.geometry.attributes.color.array[0]).toBeGreaterThan(early);
    g.set(null);
    expect(g.points.visible).toBe(false);
    expect(g.key).toBeNull();
  });
});

// 계약(#392, Q185): 빛 무리는 실제 색 ↔ 대비 색을 느린 주기로. 대비 색은 별 색과 확실히 다른 쪽
// (흰·푸른 별 → 금빛, 노란·붉은 별 → 옅은 하늘빛), 색도 밝기처럼 부드럽게.
describe('대비 색 고르기', () => {
  it('Lab 변환: 흰색 L=100·a=b=0, 검정 L=0(D65 기준값)', () => {
    const [L, a, b] = srgbToLab([1, 1, 1]);
    expect(L).toBeCloseTo(100, 1);
    expect(Math.abs(a)).toBeLessThan(0.5);
    expect(Math.abs(b)).toBeLessThan(0.5);
    expect(srgbToLab([0, 0, 0])[0]).toBeCloseTo(0, 6);
    expect(deltaE([0.3, 0.5, 0.7], [0.3, 0.5, 0.7])).toBe(0);
  });
  it('푸른·흰 별 → 금빛, 노란·붉은 별 → 하늘빛', () => {
    expect(pickContrastColor(bvToSRGB(-0.3)).name).toBe('gold'); // 푸른 별(리겔 쪽)
    expect(pickContrastColor(bvToSRGB(0.0)).name).toBe('gold'); // 흰 별(시리우스·베가)
    expect(pickContrastColor(bvToSRGB(0.6)).name).toBe('gold'); // 해 같은 흰빛
    expect(pickContrastColor(bvToSRGB(1.0)).name).toBe('sky'); // 노란·주황 별(아크투루스 쪽)
    expect(pickContrastColor(bvToSRGB(1.85)).name).toBe('sky'); // 붉은 별(베텔게우스·안타레스)
  });
  it('어느 별이든 고른 쪽이 더 멀고, 실제 색과 ΔE 35 이상 차이(금색이 원래 색과 비슷해지지 않음)', () => {
    for (let bv = -0.4; bv <= 2.0 + 1e-9; bv += 0.05) {
      const c = bvToSRGB(bv);
      const pick = pickContrastColor(c);
      const other = pick.name === 'gold' ? CONTRAST_COLORS.sky : CONTRAST_COLORS.gold;
      expect(pick.dE).toBeCloseTo(deltaE(c, pick.rgb), 9);
      expect(pick.dE).toBeGreaterThanOrEqual(deltaE(c, other));
      expect(pick.dE).toBeGreaterThan(35);
    }
  });
});

describe('glowColorMix', () => {
  const o = { periodSec: 6, colorMix: 0.7 };
  it('가장 어두울 때 실제 색(0), 가장 밝을 때 colorMix, 그 사이만', () => {
    expect(glowColorMix(0, o)).toBeCloseTo(0, 9);
    expect(glowColorMix(6, o)).toBeCloseTo(0, 9);
    expect(glowColorMix(3, o)).toBeCloseTo(0.7, 9);
    for (let t = 0; t < 30; t += 0.1) {
      const m = glowColorMix(t, o);
      expect(m).toBeGreaterThanOrEqual(-1e-9);
      expect(m).toBeLessThanOrEqual(0.7 + 1e-9);
    }
    expect(glowColorMix(3, { periodSec: 6, colorMix: 0 })).toBe(0); // 0이면 지금처럼 실제 색만
    expect(glowColorMix(3, { periodSec: 6, colorMix: 5 })).toBeCloseTo(1, 9); // 넘치면 1까지만
  });
  it('밝기 가장 밝은 때와 같은 박자(반 주기)', () => {
    const peakT = 9; // glowLevel 시험의 가장 밝은 때
    expect(glowColorMix(peakT, o)).toBeCloseTo(0.7, 9);
  });
  it('프레임 사이(1/30초) 색 섞임 변화가 작음 — 색이 튀지 않음', () => {
    let maxStep = 0;
    for (let t = 0; t < 30; t += 1 / 30) maxStep = Math.max(maxStep, Math.abs(glowColorMix(t + 1 / 30, { periodSec: 6, colorMix: 1 }) - glowColorMix(t, { periodSec: 6, colorMix: 1 })));
    expect(maxStep).toBeLessThan(0.02); // 기울기 최대 0.5·2π/6 ≈ 0.52/초 → 1/30초에 약 0.017
  });
});

describe('createMyStarGlow 색', () => {
  const R = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  const hue = (g, dt) => { g.update(dt); const c = g.points.geometry.attributes.color.array; return c[2] / c[0]; }; // 파랑/빨강 비
  it('흰 별은 가장 밝을 때 금빛 쪽(파랑이 줄어듦), 다시 어두워지면 원래 색', () => {
    const g = createMyStarGlow({ R, radius: 1, pixelRatio: 1 });
    g.set({ key: 'hip:2', raDeg: 0, decDeg: 0, bv: 0.0 });
    const start = hue(g, 0.05);
    const peak = hue(g, 2.95); // t = 3 = 반 주기
    expect(g.stats().contrast).toBe('gold');
    expect(peak).toBeLessThan(start - 0.2);
    expect(hue(g, 3)).toBeCloseTo(start, 1); // t = 6
  });
  it('붉은 별은 가장 밝을 때 하늘빛 쪽(파랑이 늘어남)', () => {
    const g = createMyStarGlow({ R, radius: 1, pixelRatio: 1 });
    g.set({ key: 'hip:3', raDeg: 0, decDeg: 0, bv: 1.8 });
    const start = hue(g, 0.05);
    const peak = hue(g, 2.95);
    expect(g.stats().contrast).toBe('sky');
    expect(peak).toBeGreaterThan(start + 0.2);
  });
});
