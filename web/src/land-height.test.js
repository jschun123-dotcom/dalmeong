// #69 ①: 걷는 높이 = 화면 땅 높이. 경사에서 발이 땅에 묻히지 않음.
import { describe, expect, it } from 'vitest';
import { FOOT, FOOT_BASE, footCorners, footFor, footHeight, landHeight } from './land-height.js';
import { AVATAR_SCALES } from './avatar-scale.js';
import { HILL, shoreTerrainHeight } from './sea-waves.js';

describe('landHeight', () => {
  it('관측자 발밑(반지름 4 m 안)은 잔 굴곡이 없어 해변+언덕 식과 같음', () => {
    for (const [x, z] of [[0, 0], [2, -1], [-3, 2]]) expect(landHeight(x, z)).toBeCloseTo(shoreTerrainHeight(x, z), 9);
  });
  it('물가(해안선 근처)도 잔 굴곡이 없어 물 깊이 계산과 같음', () => {
    expect(landHeight(0, -48)).toBeCloseTo(shoreTerrainHeight(0, -48), 9);
  });
  it('언덕 뒤쪽 뭍에는 잔 굴곡이 더해짐 — 걷기가 이것을 빼고 재면 몸이 묻힘(이 이슈의 버그)', () => {
    let maxDiff = 0;
    for (let x = -40; x <= 40; x += 2) for (let z = 10; z <= 45; z += 2) maxDiff = Math.max(maxDiff, Math.abs(landHeight(x, z) - shoreTerrainHeight(x, z)));
    expect(maxDiff).toBeGreaterThan(0.3);
  });
  it('언덕 꼭대기 높이 = HILL.top + 해변 높이', () => {
    expect(landHeight(0, 0)).toBeGreaterThan(HILL.top);
  });
});

// 부츠 밑면 전체(축소하지 않음)를 촘촘히 찍은 점들. 몸 방향 yaw로 돌림
function solePoints(x, z, yaw, n = 6) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= n; j++) {
      const lx = -FOOT.halfWidth + (2 * FOOT.halfWidth * i) / n;
      const lz = FOOT.toe + ((FOOT.heel - FOOT.toe) * j) / n;
      pts.push([x + lx * c + lz * s, z - lx * s + lz * c]);
    }
  }
  return pts;
}

describe('아바타 배율별 부츠 밑면(#10 ?avatar=)', () => {
  it.each(AVATAR_SCALES)('배율 %f: 모서리 치수 = 배율 1 치수 × 배율', (s) => {
    const f = footFor(s);
    expect(f.halfWidth).toBeCloseTo(0.19 * s, 12);
    expect(f.toe).toBeCloseTo(-0.16 * s, 12);
    expect(f.heel).toBeCloseTo(0.1 * s, 12);
  });
  it('지금 쓰는 FOOT는 기본 배율 0.8', () => {
    expect(FOOT.halfWidth).toBeCloseTo(0.19 * 0.8, 12);
  });
  it.each(AVATAR_SCALES)('배율 %f: 정면 오르막(+x) 경사에서 발밑 = 기울기 × 줄어든 반폭', (s) => {
    const plane = (x) => 0.6 * x;
    expect(footHeight(0, 0, plane, 0, footFor(s))).toBeCloseTo(0.6 * 0.19 * s, 9);
  });
});

describe('footHeight', () => {
  it('부츠 밑면(배율 1) = avatars.js 부츠 상자(0.16 × 0.26 m, 다리 x ±0.11, 중심 z −0.03) 두 짝의 바깥 모서리', () => {
    expect(FOOT_BASE.halfWidth).toBeCloseTo(0.11 + 0.16 / 2, 12);
    expect(FOOT_BASE.toe).toBeCloseTo(-0.03 - 0.26 / 2, 12);
    expect(FOOT_BASE.heel).toBeCloseTo(-0.03 + 0.26 / 2, 12);
  });
  it('평평한 땅에서는 그 높이', () => {
    expect(footHeight(3, 4, () => 2)).toBe(2);
  });
  it('모서리는 몸과 함께 돎: yaw π/2(−x를 봄)이면 발끝이 −x 쪽', () => {
    const toes = footCorners(0, 0, Math.PI / 2).filter((_, k) => k % 2 === 0); // lz = toe인 두 점
    for (const [px] of toes) expect(px).toBeCloseTo(FOOT.toe, 12);
  });
  it('대각선 31° 경사, 어느 몸 방향이든: 밑면 어느 점도 발밑 높이보다 높지 않음(묻히지 않음)', () => {
    const slope = 0.6; // 31°, 언덕의 가장 가파른 곳 정도
    for (let a = 0; a < 16; a++) {
      const dir = (a * Math.PI) / 8;
      const plane = (x, z) => slope * (x * Math.cos(dir) + z * Math.sin(dir));
      for (let y = 0; y < 8; y++) {
        const yaw = (y * Math.PI) / 4 + 0.3;
        const h = footHeight(1, -2, plane, yaw);
        for (const [px, pz] of solePoints(1, -2, yaw)) expect(plane(px, pz) - h).toBeLessThan(1e-9);
      }
    }
  });
  it('지적의 경우(배율 1, 대각선 31°, 정면): 가운데 + 모서리 높이와 같음 — 반지름 0.18 m 네 점보다 약 7 cm 높음', () => {
    const slope = 0.6;
    const plane = (x, z) => slope * (x - z) / Math.SQRT2; // 오른쪽 앞(+x, −z)이 오르막
    const expected = slope * (FOOT_BASE.halfWidth - FOOT_BASE.toe) / Math.SQRT2;
    expect(footHeight(0, 0, plane, 0, FOOT_BASE)).toBeCloseTo(expected, 9);
    const fourPoints = slope * 0.18 / Math.SQRT2;
    expect(expected - fourPoints).toBeGreaterThan(0.06);
  });
  it('실제 언덕 어디서나·몸 방향 여러 개: 밑면 전체 어느 점보다 1 cm 넘게 낮지 않음(곡면 오차)', () => {
    for (let x = -30; x <= 30; x += 3.7) {
      for (let z = -40; z <= 40; z += 4.1) {
        for (const yaw of [0, 0.8, 2.1, -2.6]) {
          const h = footHeight(x, z, landHeight, yaw);
          for (const [px, pz] of solePoints(x, z, yaw, 4)) expect(landHeight(px, pz) - h).toBeLessThan(0.01);
        }
      }
    }
  });
});