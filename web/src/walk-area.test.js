// 걸을 수 있는 범위 계약 (#10 사람 의견): 안은 자유, 밖으로는 못 나감, 가장자리에 가까울수록 바깥 방향만 느려지고 튕기지 않음.
// 범위가 설정값이라 바뀌어도 성립해야 하므로, 대부분은 단순한 정사각형 범위로 규칙을 확인하고 기본 범위는 따로 본다.
import { describe, expect, it } from 'vitest';
import { SPAWN, WALK_AREA, edgeFactor, edgeInfo, insidePolygon, keepInside, limitVelocity, spawnPoint } from './walk-area.js';
import { SEAT, seatLayout } from './seats.js';
import { MOTION, createMotionState, stepMotion } from './motion.js'; // #170: 예전 walk.js(안 씀)를 지우고 실제 걷기(motion.js)로 시험

const SQUARE = { polygon: [[-10, -10], [10, -10], [10, 10], [-10, 10]], slowZone: 3 };
const DT = 1 / 60;

describe('edgeInfo / insidePolygon', () => {
  it('안 양수·밖 음수 거리, 바깥 방향', () => {
    const inside = edgeInfo(SQUARE.polygon, 0, -8); // 아래 변(z=−10)까지 2
    expect(inside.d).toBeCloseTo(2, 12);
    expect([inside.nx, inside.nz]).toEqual([0, -1]);
    const outside = edgeInfo(SQUARE.polygon, 0, -12);
    expect(outside.d).toBeCloseTo(-2, 12);
    expect(outside.nz).toBe(-1); // 밖에서도 바깥 방향은 같음
  });
  it('가장자리 위는 거리 0, 바깥 방향은 변에 수직', () => {
    const e = edgeInfo(SQUARE.polygon, 10, 0);
    expect(e.d).toBeCloseTo(0, 12);
    expect(e.nx).toBeCloseTo(1, 12);
  });
  it('점 순서가 반대(시계 방향)여도 같은 결과', () => {
    const rev = [...SQUARE.polygon].reverse();
    expect(edgeInfo(rev, 0, -8)).toEqual(edgeInfo(SQUARE.polygon, 0, -8));
    expect(insidePolygon(rev, 0, 0)).toBe(true);
  });
});

describe('edgeFactor (감속 비율)', () => {
  it('감속 폭 밖 1, 가장자리·밖 0, 가운데 0.75(1 − 0.5²), 거리가 줄수록 줄어듦', () => {
    expect(edgeFactor(3, 3)).toBe(1);
    expect(edgeFactor(10, 3)).toBe(1);
    expect(edgeFactor(0, 3)).toBe(0);
    expect(edgeFactor(-1, 3)).toBe(0);
    expect(edgeFactor(1.5, 3)).toBeCloseTo(0.75, 12);
    expect(edgeFactor(1, 3)).toBeLessThan(edgeFactor(2, 3));
  });
});

describe('limitVelocity', () => {
  it('안쪽 깊은 곳(감속 폭 밖)은 그대로', () => {
    expect(limitVelocity(SQUARE, 0, 0, 0, -1.2)).toEqual({ vx: 0, vz: -1.2 });
  });
  it('가장자리 근처: 바깥 방향 속도만 줄고, 따라가는 방향은 그대로', () => {
    const v = limitVelocity(SQUARE, 0, -8.5, 1, -1); // 가장자리까지 1.5 → 바깥 성분 × 0.75
    expect(v.vx).toBe(1);
    expect(v.vz).toBeCloseTo(-0.75, 12);
  });
  it('안쪽으로 돌아가는 속도는 가장자리에서도 그대로', () => {
    expect(limitVelocity(SQUARE, 0, -10, 0, 1)).toEqual({ vx: 0, vz: 1 });
  });
  it('가장자리 위에서는 바깥 성분이 0', () => {
    expect(limitVelocity(SQUARE, 0, -10, 0, -1).vz).toBeCloseTo(0, 12);
  });
});

describe('keepInside', () => {
  it('안이면 그대로, 밖이면 가장 가까운 가장자리 바로 안쪽', () => {
    expect(keepInside(SQUARE, 3, 4)).toEqual({ x: 3, z: 4 });
    const p = keepInside(SQUARE, 0, -12);
    expect(p.x).toBe(0);
    expect(p.z).toBeGreaterThan(-10);
    expect(p.z).toBeCloseTo(-10, 2);
  });
});

describe('걷기 + 범위 (부드러운 벽)', () => {
  it('가장자리로 계속 걸어도 밖으로 나가지 않고, 튕기지 않고(되돌아오지 않음) 천천히 멈춤', () => {
    const s = createMotionState(0, 0);
    const zs = [];
    for (let t = 0; t < 30; t += DT) {
      stepMotion(s, { forward: 1 }, 0, DT, { area: SQUARE }); // −z로
      zs.push(s.z);
    }
    expect(Math.min(...zs)).toBeGreaterThanOrEqual(-10);
    for (let i = 1; i < zs.length; i++) expect(zs[i]).toBeLessThanOrEqual(zs[i - 1] + 1e-12); // 한 번도 뒤로 튀지 않음
    expect(Math.abs(zs.at(-1) - zs.at(-2)) / DT).toBeLessThan(0.05); // 실제 움직임은 거의 멈춤
    expect(s.z).toBeLessThan(-9.5); // 가장자리 가까이까지는 감
  });
  it('가장자리 감속: 감속 폭 안에서는 가운데보다 느림', () => {
    const s = createMotionState(0, 0);
    let speedMid = 0;
    let speedNear = 0;
    for (let t = 0; t < 30; t += DT) {
      const z0 = s.z;
      stepMotion(s, { forward: 1 }, 0, DT, { area: SQUARE });
      const moved = Math.abs(s.z - z0) / DT;
      if (s.z > -5 && s.z < -4) speedMid = moved;
      if (s.z < -8.5 && s.z > -9) speedNear = moved;
    }
    expect(speedMid).toBeCloseTo(MOTION.maxSpeed, 6);
    expect(speedNear).toBeLessThan(speedMid * 0.6);
  });
  it('가장자리에 붙어서도 옆으로는 걸을 수 있음', () => {
    const s = createMotionState(0, -9.99);
    for (let t = 0; t < 2; t += DT) stepMotion(s, { right: 1 }, 0, DT, { area: SQUARE });
    expect(s.x).toBeGreaterThan(1);
    expect(s.z).toBeGreaterThanOrEqual(-10);
  });
  it('밖에서 시작하면 바로 안으로', () => {
    const s = stepMotion(createMotionState(0, -15), {}, 0, DT, { area: SQUARE });
    expect(s.z).toBeGreaterThanOrEqual(-10);
  });
});

describe('기본 범위 WALK_AREA (PR #55 해변 기준 임시값)', () => {
  it('시작 자리(0, 0)·언덕 쪽(뒤)은 안, 물가 발목 깊이 너머(바다 쪽 z < −49.2)·돔 바깥은 밖', () => {
    const P = WALK_AREA.polygon;
    expect(insidePolygon(P, 0, 0)).toBe(true);
    expect(insidePolygon(P, 0, 30)).toBe(true);
    expect(insidePolygon(P, 0, -48.5)).toBe(true); // 해안선(−48) 너머 0.5 m: 발목 물가
    expect(insidePolygon(P, 0, -49.5)).toBe(false); // 더 깊은 바다
    expect(insidePolygon(P, 49, 0)).toBe(false);
    expect(insidePolygon(P, 0, 49)).toBe(false);
  });
  it('모든 점이 room 계약 범위(|x|,|z| ≤ 50) 안 → 보내는 좌표가 버려지지 않음', () => {
    for (const [x, z] of WALK_AREA.polygon) {
      expect(Math.abs(x)).toBeLessThanOrEqual(50);
      expect(Math.abs(z)).toBeLessThanOrEqual(50);
    }
  });
});

describe('시작 자리(#193, Q121): 사람마다 언덕 위 한 줄에서 떨어져 시작', () => {
  const all = Array.from({ length: SPAWN.count }, (_, k) => spawnPoint(() => (k + 0.5) / SPAWN.count));
  it('자리 9개가 옆으로 한 줄(같은 z), 이웃 간격 2 m, 가운데 기준 좌우 대칭', () => {
    expect(new Set(all.map((p) => p.x)).size).toBe(SPAWN.count);
    for (const p of all) expect(p.z).toBe(SPAWN.z);
    const xs = all.map((p) => p.x).sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1]).toBeCloseTo(SPAWN.spacing, 12);
    expect(xs[0]).toBeCloseTo(-xs[xs.length - 1], 12);
  });
  it('서로 다른 자리끼리는 우주복이 겹치지 않음(어깨 폭보다 넉넉히 1.5 m 이상)', () => {
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      expect(Math.hypot(all[i].x - all[j].x, all[i].z - all[j].z)).toBeGreaterThanOrEqual(1.5);
    }
  });
  it('모두 걸을 수 있는 범위 안, 가장자리에서 감속 폭보다 안쪽', () => {
    for (const p of all) {
      expect(insidePolygon(WALK_AREA.polygon, p.x, p.z)).toBe(true);
      expect(edgeInfo(WALK_AREA.polygon, p.x, p.z).d).toBeGreaterThan(WALK_AREA.slowZone);
    }
  });
  it('앉을 자리와 떨어짐(앉기 거리 안에서 시작하지 않음)', () => {
    for (const p of all) for (const s of seatLayout()) expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeGreaterThan(SEAT.sitRange);
  });
  it('옆사람은 내 카메라(등 뒤 +z)와 나 사이에 오지 않음: 다른 자리는 같은 z에서 옆으로만 떨어짐', () => {
    const me = all[4];
    for (const o of all) if (o !== me) expect(Math.abs(o.x - me.x)).toBeGreaterThanOrEqual(SPAWN.spacing);
  });
  it('rng 경계: 0이면 첫 자리, 1에 가까우면 끝 자리, 범위 밖 값도 자리 안', () => {
    expect(spawnPoint(() => 0)).toEqual(all[0]);
    expect(spawnPoint(() => 0.999999)).toEqual(all[SPAWN.count - 1]);
    expect(spawnPoint(() => 1)).toEqual(all[SPAWN.count - 1]);
    expect(spawnPoint(() => -0.5)).toEqual(all[0]);
  });
});
