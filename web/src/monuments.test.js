// 달 탐사 조형물 계약 (#233): 놓은 자리가 앉을 자리·시작 줄·크레이터·물가와 겹치지 않음, 확인한 크기는 1차 자료 그대로,
// 출처 패널에 '실제 그 장소가 아님(연출)'과 실제 장소·연도. 기대값은 규칙에서 계산한다.
import { describe, expect, it } from 'vitest';
import { LM_DESCENT, MONUMENTS, OFF_HILL, monumentsCredit } from './monuments.js';
import { PARTS } from './monuments-view.js';
import { SEAT, seatLayout } from './seats.js';
import { SPAWN, WALK_AREA, edgeInfo, insidePolygon } from './walk-area.js';
import { CRATER } from './crater.js';
import { HILL, hillHeight, shoreDistance } from './sea-waves.js';

const spawns = Array.from({ length: SPAWN.count }, (_, k) => ({ x: (k - (SPAWN.count - 1) / 2) * SPAWN.spacing, z: SPAWN.z }));

/** 실제로 그리는 모양이 기준점에서 수평으로 가장 멀리 뻗는 거리(m). 돌림(yaw)은 y축 둘레라 이 거리를 바꾸지 않음 */
function shapeReach(id) {
  let far = 0;
  for (const geoms of Object.values(PARTS[id]())) for (const g of geoms) {
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) far = Math.max(far, Math.hypot(p.getX(i), p.getZ(i)));
  }
  return far;
}

describe('놓은 자리(연출)', () => {
  it('둘레 반지름이 실제 그리는 모양을 다 감쌈(막대 굵기 1 mm 여유) — 아래 배치 시험이 실제 모양 기준', () => {
    for (const m of MONUMENTS) expect(shapeReach(m.id), m.id).toBeLessThanOrEqual(m.radius + 0.001);
  });
  it('깃발은 뺌(#300, 사람 요청) — 목록·그리는 모양 모두에 없음', () => {
    expect(MONUMENTS.some((m) => m.id.includes('flag'))).toBe(false);
    expect(Object.keys(PARTS).some((k) => k.includes('flag'))).toBe(false);
  });
  it('착륙선·루노호트는 언덕에서 뗌(#300): 언덕 가운데에서 둘레 끝까지 언덕 폭 σ × 2 넘게, 그 자리 언덕 높이 2 m 미만', () => {
    for (const id of OFF_HILL.ids) {
      const m = MONUMENTS.find((x) => x.id === id);
      expect(Math.hypot(m.x, m.z) - m.radius, id).toBeGreaterThan(HILL.sigma * OFF_HILL.sigmas);
      expect(hillHeight(m.x, m.z), id).toBeLessThan(2);
    }
  });
  it('3~4개, 이름이 겹치지 않음', () => {
    expect(MONUMENTS.length).toBeGreaterThanOrEqual(3);
    expect(MONUMENTS.length).toBeLessThanOrEqual(4);
    expect(new Set(MONUMENTS.map((m) => m.id)).size).toBe(MONUMENTS.length);
  });
  it('걸을 수 있는 범위 안, 가장자리에서 감속 폭 + 둘레 반지름보다 안쪽, 마른 뭍(물가에서 5 m 넘게)', () => {
    for (const m of MONUMENTS) {
      expect(insidePolygon(WALK_AREA.polygon, m.x, m.z)).toBe(true);
      expect(edgeInfo(WALK_AREA.polygon, m.x, m.z).d).toBeGreaterThan(WALK_AREA.slowZone + m.radius);
      expect(shoreDistance(m.x, m.z) + m.radius).toBeLessThan(-5);
    }
  });
  it('앉을 자리와 2 m 넘게 떨어짐(둘레 + 앉기 거리)', () => {
    for (const m of MONUMENTS) for (const s of seatLayout()) expect(Math.hypot(m.x - s.x, m.z - s.z)).toBeGreaterThan(m.radius + SEAT.sitRange + 2);
  });
  it('시작 줄과 3 m 넘게 떨어짐', () => {
    for (const m of MONUMENTS) for (const p of spawns) expect(Math.hypot(m.x - p.x, m.z - p.z)).toBeGreaterThan(m.radius + 3);
  });
  it('돔 크레이터(바깥 가장자리)와 겹치지 않음', () => {
    for (const m of MONUMENTS) expect(Math.hypot(m.x - CRATER.x, m.z - CRATER.z)).toBeGreaterThan(CRATER.fadeOuter * CRATER.scale + m.radius);
  });
  it('조형물끼리 겹치지 않음', () => {
    for (const a of MONUMENTS) for (const b of MONUMENTS) if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(a.radius + b.radius);
  });
  it('언덕 가운데 앞(지구·수면 반사 쪽: |x| < 6, z < 0)을 가리지 않음', () => {
    for (const m of MONUMENTS) expect(Math.abs(m.x) >= 6 + m.radius || m.z > 0).toBe(true);
  });
});

describe('크기와 출처', () => {
  it('착륙선 하강단은 NSSDC 값 그대로: 4.2 m·두께 1.7 m·바닥 1.5 m 위·발판 끝 사이 9.4 m, 둘레 반지름 = 9.4 / 2', () => {
    expect(LM_DESCENT).toEqual({ across: 4.2, thick: 1.7, clearance: 1.5, footSpan: 9.4 });
    const lm = MONUMENTS.find((m) => m.id === 'a11-lm');
    expect(lm.radius).toBe(4.7);
    expect(lm.size).toBe('확인');
  });
  it('출처 줄: 실제 그 장소가 아님(연출), 조형물마다 이름·실제 장소·연도, 대략인 것은 대략이라고', () => {
    const line = monumentsCredit();
    expect(line).toContain('실제 그 장소가 아님');
    for (const m of MONUMENTS) {
      expect(line).toContain(m.label);
      expect(line).toContain(m.real);
      expect(m.real).toMatch(/19\d\d년/);
    }
    expect(line.match(/모양·크기는 대략/g)).toHaveLength(MONUMENTS.filter((m) => m.size === '대략').length);
    expect(line.match(/크기는 실제/g)).toHaveLength(MONUMENTS.filter((m) => m.size === '확인').length);
  });
});
