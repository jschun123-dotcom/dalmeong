// 달 표면 질감 하나(#42) 계약: 돔 안 땅과 돔 바깥 실제 지형이 같은 위치에서 같은 사진 좌표·같은 색을 쓴다(이음새 없음),
// 물가 모래는 무채색 회색, 젖은 곳은 더 어둡다. (걷는 땅 높이는 sea-waves.test.js·moon-terrain-geo.test.js가 그대로 지킴)
import { describe, expect, it } from 'vitest';
import { REGOLITH, REGOLITH_GLSL, mirrorWrap, regolithUV, sandShade } from './regolith.js';
import { BOUNDS, CROP, terrainUV, worldToTerrain } from './moon-terrain-geo.js';
import { SHORE } from './sea-waves.js';

const wrapped = (x, z) => regolithUV(x, z).map(mirrorWrap);

describe('mirrorWrap: 거울 반복(three MirroredRepeatWrapping과 같은 규칙)', () => {
  it('0~1은 그대로, 1~2는 되돌아옴, 음수도 접힘', () => {
    expect(mirrorWrap(0.25)).toBeCloseTo(0.25, 12);
    expect(mirrorWrap(1.25)).toBeCloseTo(0.75, 12);
    expect(mirrorWrap(2.25)).toBeCloseTo(0.25, 12);
    expect(mirrorWrap(-0.25)).toBeCloseTo(0.25, 12);
    expect(mirrorWrap(-1.25)).toBeCloseTo(0.75, 12);
  });
  it('정수 경계 양쪽 값이 같다(끊김 없음)', () => {
    for (const k of [-2, -1, 0, 1, 2, 3]) {
      expect(mirrorWrap(k - 1e-9)).toBeCloseTo(mirrorWrap(k + 1e-9), 6);
    }
  });
});

describe('regolithUV: 장면 위치 → 사진 좌표', () => {
  it('실제 지형 사각형 안에서는 지형 메시의 사진 좌표(terrainUV)와 같다', () => {
    for (const [x, z] of [[0, 500], [-800, 1200], [900, 2300], [BOUNDS.xMin, BOUNDS.zNear], [BOUNDS.xMax, BOUNDS.zFar]]) {
      const { u, v } = worldToTerrain(x, z);
      const [a, b] = terrainUV(u, v);
      const [c, d] = regolithUV(x, z);
      expect(c).toBeCloseTo(a, 12);
      expect(d).toBeCloseTo(b, 12);
    }
  });
  it('사각형 모서리가 사진 모서리(0 또는 1)에 놓인다', () => {
    expect(regolithUV(0, BOUNDS.zNear)[0]).toBeCloseTo(1, 12); // 돔 쪽 = 동쪽 끝
    expect(regolithUV(0, BOUNDS.zFar)[0]).toBeCloseTo(0, 12); // 먼 쪽 = 서쪽 끝
    expect(regolithUV(BOUNDS.xMin, 500)[1]).toBeCloseTo(1, 12); // 북쪽 끝
    expect(regolithUV(BOUNDS.xMax, 500)[1]).toBeCloseTo(0, 12); // 남쪽 끝
  });
  it('돔 가장자리(사각형 경계)를 건너도 거울 반복한 사진 좌표가 이어진다', () => {
    const e = 1e-4;
    for (const x of [-1000, -300, 0, 450, 1100]) {
      const a = wrapped(x, BOUNDS.zNear - e);
      const b = wrapped(x, BOUNDS.zNear + e);
      expect(Math.abs(a[0] - b[0])).toBeLessThan(1e-6);
      expect(Math.abs(a[1] - b[1])).toBeLessThan(1e-6);
    }
    for (const z of [-40, 0, 300]) {
      for (const x of [BOUNDS.xMin, BOUNDS.xMax]) {
        const a = wrapped(x - e, z), b = wrapped(x + e, z);
        expect(Math.abs(a[1] - b[1])).toBeLessThan(1e-6);
      }
    }
  });
  it('돔 안(관측자 자리·물가)도 사진 범위 안의 좌표로 접힌다', () => {
    for (const [x, z] of [[0, 0], [0, -SHORE.front], [30, -20], [-2000, 400]]) {
      for (const t of wrapped(x, z)) {
        expect(t).toBeGreaterThanOrEqual(0);
        expect(t).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('sandShade: 물가 모래 밝기 배율(무채색)', () => {
  it('마른 곳 = 1(실제 지형과 같은 색), 젖은 곳은 wetShade까지 어두워짐', () => {
    expect(sandShade(0)).toBe(1);
    expect(sandShade(1)).toBeCloseTo(REGOLITH.wetShade, 12);
    expect(sandShade(0.5)).toBeCloseTo((1 + REGOLITH.wetShade) / 2, 12);
  });
  it('젖을수록 어두워지기만 한다(단조 감소), 범위 밖 입력은 0~1로 자름', () => {
    let prev = Infinity;
    for (let w = 0; w <= 1.0001; w += 0.1) {
      const s = sandShade(w);
      expect(s).toBeLessThanOrEqual(prev);
      prev = s;
    }
    expect(sandShade(-1)).toBe(1);
    expect(sandShade(2)).toBeCloseTo(REGOLITH.wetShade, 12);
  });
  it('젖은 곳도 검지 않다(0.3 이상), 마른 곳보다 확실히 어둡다(0.6 이하)', () => {
    expect(REGOLITH.wetShade).toBeGreaterThanOrEqual(0.3);
    expect(REGOLITH.wetShade).toBeLessThanOrEqual(0.6);
  });
});

describe('REGOLITH_GLSL: JS와 같은 식', () => {
  it('사진 평균 밝기(사진 없을 때 색)는 회색 하나 — r·g·b가 같다', () => {
    expect(REGOLITH_GLSL).toContain(`return vec3(${REGOLITH.mean});`);
    expect(REGOLITH.mean).toBeGreaterThan(0.2);
    expect(REGOLITH.mean).toBeLessThan(0.45);
  });
  it('사진 좌표 식의 상수가 자른 범위·배치와 같다', () => {
    const zOff = BOUNDS.zNear + CROP.east;
    expect(REGOLITH_GLSL).toContain(`(${zOff}.0 - p.y + ${CROP.west}.0) / ${CROP.west + CROP.east}.0`);
    expect(REGOLITH_GLSL).toContain(`(-p.x + ${CROP.south}.0) / ${CROP.south + CROP.north}.0`);
  });
});
