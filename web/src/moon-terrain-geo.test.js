// #42 돔 바깥 실제 지형 계약: 배치(지형 좌표 ↔ 장면), 돔 안 걷는 땅은 그대로, 높이 u16 해석, 격자 표본, LOD 축.
// 기대값은 배치 규칙(CROP·TERRAIN 상수)과 scripts/terrain_a11.py의 변환식에서 계산한다.
import { readFileSync, statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { beachHeight, shoreDistance } from './sea-waves.js';
import { landHeight } from './land-height.js';
import {
  BOUNDS,
  CROP,
  TERRAIN,
  TERRAIN_DETAIL,
  TERRAIN_MASK_GLSL,
  decodeHeights,
  domeLandSink,
  lodAxis,
  sampleHeight,
  terrainMask,
  terrainToWorld,
  terrainUV,
  terrainY,
  worldToTerrain,
} from './moon-terrain-geo.js';

const pub = (name) => new URL(`../public/terrain/${name}`, import.meta.url);
const meta = JSON.parse(readFileSync(pub('a11_terrain.json'), 'utf8'));

describe('자료 파일과 배치 상수', () => {
  it('자른 범위가 스크립트 결과(meta.extentM)와 같다', () => {
    expect(meta.extentM).toEqual({ west: CROP.west, east: CROP.east, south: CROP.south, north: CROP.north });
  });
  it('높이 파일 크기 = 열 × 행 × 2바이트, 범위 = (서+동)/간격 × (남+북)/간격', () => {
    const { cols, rows, stepM } = meta.height;
    expect(statSync(pub(meta.height.file)).size).toBe(cols * rows * 2);
    expect(cols).toBe((CROP.west + CROP.east) / stepM);
    expect(rows).toBe((CROP.south + CROP.north) / stepM);
  });
  it('화질 단계의 사진 파일이 모두 있다', () => {
    for (const d of Object.values(TERRAIN_DETAIL)) expect(meta.ortho.files).toContain(d.ortho);
  });
});

describe('지형 좌표 ↔ 장면', () => {
  it('착륙 지점은 관측자 바로 뒤(x 0), 동쪽 끝이 돔 쪽 zNear, 서쪽 끝이 먼 쪽', () => {
    expect(terrainToWorld(0, 0)).toEqual({ x: -0, z: TERRAIN.zNear + CROP.east });
    expect(terrainToWorld(CROP.east, 0).z).toBe(TERRAIN.zNear);
    expect(terrainToWorld(-CROP.west, 0).z).toBe(BOUNDS.zFar);
  });
  it('서쪽(+z)을 바라볼 때 북쪽이 오른쪽(−x): 거울상이 아닌 회전', () => {
    // 바라보는 방향 f = +z, 오른쪽 = f × 위(+y) = (0,0,1) × (0,1,0) = (−1, 0, 0)
    expect(terrainToWorld(0, 100).x).toBe(-100);
  });
  it('되돌리면 처음 값', () => {
    for (const [u, v] of [[0, 0], [123.5, -456], [-1300, 1200]]) {
      const { x, z } = terrainToWorld(u, v);
      const back = worldToTerrain(x, z);
      expect(back.u).toBeCloseTo(u, 9);
      expect(back.v).toBeCloseTo(v, 9);
    }
  });
  it('텍스처 모서리: 남서 (0,0), 북동 (1,1)', () => {
    expect(terrainUV(-CROP.west, -CROP.south)).toEqual([0, 0]);
    expect(terrainUV(CROP.east, CROP.north)).toEqual([1, 1]);
  });
});

describe('돔 안·바깥', () => {
  it('돔 안 걷는 땅(room 계약 범위 ±50 m 사각형, walk-area.js는 그 안쪽 ±48)은 내려가지 않는다', () => {
    for (let x = -50; x <= 50; x += 2.5) {
      for (let z = -50; z <= 50; z += 2.5) {
        expect(domeLandSink(x, z)).toBe(0);
        expect(terrainMask(x, z)).toBe(0);
      }
    }
  });
  it('바다(물가 바깥)와 사각형 바깥은 0, 안쪽 깊은 곳은 1, 그 사이는 0~1', () => {
    expect(terrainMask(0, -200)).toBe(0); // 앞바다
    expect(terrainMask(BOUNDS.xMax - 1, 140)).toBe(0); // 해안이 뒤로 휜 오른쪽 앞 모서리는 아직 물가 근처
    expect(shoreDistance(BOUNDS.xMax - 1, 140)).toBeGreaterThan(-TERRAIN.shoreInset);
    expect(terrainMask(0, BOUNDS.zFar + 10)).toBe(0);
    expect(terrainMask(BOUNDS.xMax + 10, 1200)).toBe(0);
    expect(terrainMask(0, terrainToWorld(0, 0).z)).toBe(1);
    const mid = terrainMask(0, BOUNDS.zFar - TERRAIN.ramp / 2);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(1);
  });
  it('돔 바깥 깊은 곳에서 내린 돔 땅(가장 높아도 해변 + 잔 굴곡 1.35 m)은 실제 지형 가장 낮은 곳보다 아래', () => {
    const domeTop = Math.max(beachHeight(-1e4), beachHeight(-48)) + 1.35;
    expect(domeTop - TERRAIN.sink).toBeLessThan(TERRAIN.base + meta.height.minM);
  });
  it('물 셰이더의 GLSL 경계가 같은 숫자를 쓴다', () => {
    for (const v of [BOUNDS.xMin, BOUNDS.xMax, BOUNDS.zNear, BOUNDS.zFar, TERRAIN.ramp, TERRAIN.shoreInset]) {
      expect(TERRAIN_MASK_GLSL).toContain(Number.isInteger(v) ? `${v}.0` : String(v));
    }
  });
});

describe('높이', () => {
  it('u16 → m: 0 = 최소, 65535 = 최대, 가운데는 비례', () => {
    const h = decodeHeights(new Uint16Array([0, 65535, 32768]), -27, 7.5);
    expect(h[0]).toBeCloseTo(-27, 5);
    expect(h[1]).toBeCloseTo(7.5, 5);
    expect(h[2]).toBeCloseTo(-27 + (32768 / 65535) * 34.5, 4);
  });
  it('격자 표본: 칸 중심은 그 값, 사이는 직선(평면이면 정확), 바깥은 가장자리', () => {
    const cols = 4, rows = 3, stepM = (CROP.west + CROP.east) / cols;
    // 실제 크기와 다른 작은 격자: 칸 (i,j) 중심 u = −west + (i+.5)·step, v = north − (j+.5)·step
    const grid = { cols, rows, stepM, data: new Float32Array(cols * rows) };
    const plane = (u, v) => 0.01 * u - 0.02 * v + 3;
    const cu = (i) => -CROP.west + (i + 0.5) * stepM;
    const cv = (j) => CROP.north - (j + 0.5) * stepM;
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) grid.data[j * cols + i] = plane(cu(i), cv(j));
    expect(sampleHeight(grid, cu(2), cv(1))).toBeCloseTo(plane(cu(2), cv(1)), 4);
    const u = (cu(1) + cu(2)) / 2 + 37, v = (cv(0) + cv(1)) / 2 - 11;
    expect(sampleHeight(grid, u, v)).toBeCloseTo(plane(u, v), 3);
    expect(sampleHeight(grid, -1e5, cv(0))).toBeCloseTo(plane(cu(0), cv(0)), 4);
  });
  it('장면 높이: 돔 쪽은 돔 땅보다 hide 아래, 깊은 곳은 base + 실제 높이', () => {
    const { x, z } = terrainToWorld(0, 0); // 착륙 지점: 사각형 깊은 안쪽
    expect(terrainMask(x, z)).toBe(1);
    expect(terrainY(0, 30, () => 99)).toBeCloseTo(landHeight(0, 30) - TERRAIN.hide, 9);
    expect(terrainY(x, z, (u, v) => (Math.abs(u) < 1e-9 && Math.abs(v) < 1e-9 ? -12 : NaN))).toBeCloseTo(TERRAIN.base - 12, 9);
    expect(terrainY(x, z)).toBeCloseTo(TERRAIN.base, 9); // 불러오기 전엔 실제 높이 0
  });
});

// #164: 돔 땅(돔 바깥에서 내려감)과 실제 지형이 만나는 경계 띠. 보이는 땅 = 둘 중 높은 쪽.
// 기준 = 돔 땅 높이에서 base + 실제 높이로 정도만큼 곧게 섞은 높이. 전에는 이 기준보다 약 6 m 패인 도랑이 언덕 둘레에 보였다.
describe('돔 가장자리 경계 띠(#164)', () => {
  const raw = readFileSync(pub(meta.height.file));
  const u16 = new Uint16Array(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.length)); // 자료는 little-endian
  const grid = {
    data: decodeHeights(u16, meta.height.minM, meta.height.maxM),
    cols: meta.height.cols,
    rows: meta.height.rows,
    stepM: meta.height.stepM,
  };
  const at = (u, v) => sampleHeight(grid, u, v);
  const real = (x, z) => {
    const { u, v } = worldToTerrain(x, z);
    return at(u, v);
  };
  // 돔 쪽 띠(z 60~400)와 먼 끝 띠를 좌우 전체에 걸쳐 훑음
  const band = [];
  for (let x = BOUNDS.xMin; x <= BOUNDS.xMax; x += 8) {
    for (let z = BOUNDS.zNear; z <= 400; z += 2) band.push([x, z]);
    for (let z = BOUNDS.zFar - TERRAIN.ramp; z <= BOUNDS.zFar; z += 4) band.push([x, z]);
  }

  it('보이는 땅이 기준보다 0.5 m 넘게 패이지 않는다(실제 높이 자료로)', () => {
    let worst = 0;
    let n = 0;
    for (const [x, z] of band) {
      const m = terrainMask(x, z);
      if (m <= 0 || m >= 1) continue;
      n++;
      const land = landHeight(x, z);
      const ref = land + (TERRAIN.base + real(x, z) - land) * m;
      const seen = Math.max(land - domeLandSink(x, z), terrainY(x, z, at));
      worst = Math.max(worst, ref - seen);
    }
    expect(n).toBeGreaterThan(1000); // 띠를 실제로 훑었는지
    expect(worst).toBeLessThan(0.5);
  });

  it('돔 쪽(정도 0)에서는 지형이 돔 땅 밑에 숨고, 깊은 곳(정도 1)에서는 돔 땅이 지형 밑에 숨는다', () => {
    for (const [x, z] of band) {
      const m = terrainMask(x, z);
      const dome = landHeight(x, z) - domeLandSink(x, z);
      const ter = terrainY(x, z, at);
      // 숨김은 두 격자(극좌표 돔 땅 vs 사각 지형)의 보간 차이(잔 굴곡 약 0.5 m)보다 깊어야 지형이 돔 땅을 뚫고 나오지 않음
      if (m === 0) expect(dome - ter).toBeGreaterThan(0.5);
      if (m >= 0.5) expect(ter).toBeGreaterThan(dome);
    }
  });
});

describe('멀수록 가벼운 격자', () => {
  it('0에서 1까지 늘어나고, 관측자 쪽 간격이 먼 쪽보다 좁다', () => {
    const t = lodAxis(10, 1.8);
    expect(t[0]).toBe(0);
    expect(t[10]).toBe(1);
    for (let i = 1; i < t.length; i++) expect(t[i]).toBeGreaterThan(t[i - 1]);
    expect(t[1] - t[0]).toBeLessThan((t[10] - t[9]) / 5);
  });
  it('좌우 축은 가운데(0.5)가 촘촘하고 양 끝이 성기다, 좌우 대칭', () => {
    const t = lodAxis(10, 1.8, true);
    expect(t[5]).toBe(0.5);
    expect(t[0]).toBe(0);
    expect(t[10]).toBe(1);
    expect(t[6] - t[5]).toBeLessThan(t[10] - t[9]);
    expect(t[3]).toBeCloseTo(1 - t[7], 12);
  });
  it('낮음은 높음보다 정점이 적다', () => {
    const n = (d) => (d.nx + 1) * (d.nz + 1);
    expect(n(TERRAIN_DETAIL.low)).toBeLessThan(n(TERRAIN_DETAIL.high));
  });
});
