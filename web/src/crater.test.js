// #201 돔 안 리틀 웨스트 크레이터: 실제 자료 모양이 놓인 자리에 그대로 있고, 걷는 땅에 들어가며, 다른 곳은 바뀌지 않는지
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { CRATER, craterHeight, patchHeight } from './crater.js';
import { CRATER_PATCH } from './crater-data.js';
import { baseLandHeight, landHeight } from './land-height.js';
import { WALK_AREA, insidePolygon, SPAWN } from './walk-area.js';
import { seatLayout } from './seats.js';
import { cutPatch, CENTER, HALF } from '../tools/make_crater.mjs';
import { LIMITS } from './room-sync.js';

const n = 2 * CRATER_PATCH.half + 1;
const cmAt = (i, j) => CRATER_PATCH.cm[j * n + i] / 100;
const deepest = Math.min(...CRATER_PATCH.cm) / 100;

describe('크레이터 자료(crater-data.js)', () => {
  it('지형 파일에서 다시 만들면 커밋된 조각과 같다(손으로 고치지 않음)', () => {
    const meta = JSON.parse(readFileSync(new URL('../public/terrain/a11_terrain.json', import.meta.url), 'utf8'));
    const buf = readFileSync(new URL(`../public/terrain/${meta.height.file}`, import.meta.url));
    const u16 = new Uint16Array(buf.buffer, buf.byteOffset, buf.length / 2);
    const k = (meta.height.maxM - meta.height.minM) / 65535;
    const data = Float32Array.from(u16, (x) => meta.height.minM + x * k);
    const p = cutPatch({ data, cols: meta.height.cols, stepM: meta.height.stepM, west: meta.extentM.west, north: meta.extentM.north });
    expect(p.cm).toEqual(CRATER_PATCH.cm);
    expect(HALF).toBe(CRATER_PATCH.half);
    expect(CENTER).toEqual({ u: 78, v: 6 });
  });
  it('가운데 칸이 가장 깊은 곳이고 둘레보다 2.5 m 넘게 낮다(크레이터 모양)', () => {
    const h = CRATER_PATCH.half;
    expect(cmAt(h, h)).toBe(deepest);
    expect(deepest).toBeLessThan(-2.5);
  });
});

describe('patchHeight: 칸 중심에서는 그 칸 값, 밖은 0', () => {
  const h = CRATER_PATCH.half, s = CRATER_PATCH.step;
  it('칸 중심 값 그대로(동쪽 = 열 +, 북쪽 = 행 −)', () => {
    expect(patchHeight(0, 0)).toBeCloseTo(cmAt(h, h), 6);
    expect(patchHeight(s, 0)).toBeCloseTo(cmAt(h + 1, h), 6);
    expect(patchHeight(0, s)).toBeCloseTo(cmAt(h, h - 1), 6);
    expect(patchHeight(-2 * s, -3 * s)).toBeCloseTo(cmAt(h - 2, h + 3), 6);
  });
  it('두 칸 사이는 Catmull-Rom 가운데 값 (−p0 + 9p1 + 9p2 − p3) / 16', () => {
    expect(patchHeight(s / 2, 0)).toBeCloseTo((-cmAt(h - 1, h) + 9 * cmAt(h, h) + 9 * cmAt(h + 1, h) - cmAt(h + 2, h)) / 16, 6);
  });
  it('조각 밖은 0', () => {
    expect(patchHeight((h + 1) * s, 0)).toBe(0);
    expect(patchHeight(0, -(h + 1) * s)).toBe(0);
  });
});

describe('craterHeight: 돔 안에 놓기', () => {
  it('놓은 자리 가운데가 가장 깊은 곳(실제 크기 = 깊이 그대로)', () => {
    expect(CRATER.scale).toBe(1);
    expect(craterHeight(CRATER.x, CRATER.z)).toBeCloseTo(deepest, 6);
  });
  it('돌림이 돔 바깥 지형과 같다: 장면 −z 쪽 = 동쪽, 장면 −x 쪽 = 북쪽', () => {
    const s = CRATER_PATCH.step;
    expect(craterHeight(CRATER.x, CRATER.z - s)).toBeCloseTo(patchHeight(s, 0), 6);
    expect(craterHeight(CRATER.x - s, CRATER.z)).toBeCloseTo(patchHeight(0, s), 6);
  });
  it('fadeOuter 밖은 0, fadeInner 안은 자료 값 그대로', () => {
    expect(craterHeight(CRATER.x + CRATER.fadeOuter, CRATER.z)).toBe(0);
    expect(craterHeight(CRATER.x, CRATER.z + CRATER.fadeOuter + 5)).toBe(0);
    const r = CRATER.fadeInner - 1;
    expect(craterHeight(CRATER.x, CRATER.z - r)).toBeCloseTo(patchHeight(r, 0), 6);
  });
  it('fadeOuter는 조각 반 너비 안(잘린 가장자리가 보이지 않음)', () => {
    expect(CRATER.fadeOuter * CRATER.scale).toBeLessThanOrEqual(CRATER_PATCH.half * CRATER_PATCH.step);
  });
});

describe('돔 안 자리(사람 조건: 바다·모래사장·앉을 자리 피하기, room 계약 그대로)', () => {
  const R = CRATER.fadeOuter * CRATER.scale;
  const ring = Array.from({ length: 72 }, (_, k) => [CRATER.x + R * Math.cos((k / 72) * 2 * Math.PI), CRATER.z + R * Math.sin((k / 72) * 2 * Math.PI)]);
  it('크레이터 영향 범위 전체가 걷는 범위 안(물가 쪽도 아님)', () => {
    for (const [x, z] of ring) expect(insidePolygon(WALK_AREA.polygon, x, z)).toBe(true);
  });
  it('room 계약 위치 범위(|x|,|z| ≤ 50) 안', () => {
    for (const [x, z] of ring) {
      expect(Math.abs(x)).toBeLessThanOrEqual(LIMITS.xz);
      expect(Math.abs(z)).toBeLessThanOrEqual(LIMITS.xz);
    }
  });
  it('앉을 자리·시작 자리에서는 땅 높이가 그대로(크레이터 0)', () => {
    for (const s of seatLayout()) expect(craterHeight(s.x, s.z)).toBe(0);
    for (let k = 0; k < SPAWN.count; k++) {
      const x = (k - (SPAWN.count - 1) / 2) * SPAWN.spacing;
      expect(craterHeight(x, SPAWN.z)).toBe(0);
    }
  });
  it('크레이터 바닥도 물보다 높다(물웅덩이·젖은 모래 색이 생기지 않게, sea.js 젖음 0.9 m)', () => {
    let lo = Infinity;
    for (let x = CRATER.x - R; x <= CRATER.x + R; x += 0.5) {
      for (let z = CRATER.z - R; z <= CRATER.z + R; z += 0.5) lo = Math.min(lo, landHeight(x, z));
    }
    expect(lo).toBeGreaterThan(0.9);
  });
});

describe('landHeight에 크레이터가 들어감(땅 메시·걷기가 같은 식)', () => {
  it('가운데 땅이 크레이터 전 땅보다 자료 깊이만큼 낮다', () => {
    expect(landHeight(CRATER.x, CRATER.z) - baseLandHeight(CRATER.x, CRATER.z)).toBeCloseTo(deepest, 6);
  });
  it('크레이터 밖(앉을 자리)은 크레이터 전 땅과 같다', () => {
    for (const s of seatLayout()) expect(landHeight(s.x, s.z)).toBe(baseLandHeight(s.x, s.z));
  });
});
