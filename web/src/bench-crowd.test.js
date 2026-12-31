// 아바타 시험 장면(#99): 가짜 사람은 정해진 수, 걸을 수 있는 범위 안, 앉은 사람은 데크 자리에
import { describe, expect, it } from 'vitest';
import { crowdPeople, jumpHeightAt } from './bench-crowd.js';
import { MOTION, jumpPeak } from './motion.js';
import { seatLayout } from './seats.js';
import { WALK_AREA, insidePolygon } from './walk-area.js';

describe('crowdPeople', () => {
  it.each([0, 1, 14, 30])('%i명: 수·아이디가 맞고 모두 걸을 수 있는 범위 안', (n) => {
    for (const t of [0, 37.5, 600]) {
      const ps = crowdPeople(n, t);
      expect(ps).toHaveLength(n);
      expect(new Set(ps.map((p) => p.id)).size).toBe(n);
      for (const p of ps) expect(insidePolygon(WALK_AREA.polygon, p.x, p.z)).toBe(true);
    }
  });
  it('14명: 2명은 데크 자리에 서로 다른 자리로 앉고, 12명은 시간에 따라 움직임(가만히 서 있지 않음)', () => {
    const deck = seatLayout().filter((s) => s.group === 'deck');
    const a = crowdPeople(14, 0);
    const b = crowdPeople(14, 10);
    const sit = a.filter((p) => p.pose === 'sit');
    expect(sit).toHaveLength(2);
    expect(new Set(sit.map((p) => `${p.x},${p.z}`)).size).toBe(2);
    for (const p of sit) expect(deck.some((s) => s.x === p.x && s.z === p.z)).toBe(true);
    const moved = a.filter((p, i) => p.pose === 'stand' && Math.hypot(p.x - b[i].x, p.z - b[i].z) > 1);
    expect(moved).toHaveLength(12);
  });
  it('걷는 사람은 가끔 점프: 높이는 실제 점프 곡선(0 ~ 최고 높이), 앉은 사람은 늘 0', () => {
    let jumped = 0;
    for (let t = 0; t < 9; t += 0.25) {
      for (const p of crowdPeople(14, t)) {
        expect(p.y).toBeGreaterThanOrEqual(0);
        expect(p.y).toBeLessThanOrEqual(jumpPeak() + 1e-9);
        if (p.pose === 'sit') expect(p.y).toBe(0);
        else if (p.y > 0.05) jumped++;
      }
    }
    expect(jumped).toBeGreaterThan(0);
  });
  it('점프 높이: 시작·끝은 0, 가운데가 최고', () => {
    expect(jumpHeightAt(0)).toBe(0);
    expect(jumpHeightAt(MOTION.airTimeSec)).toBe(0);
    expect(jumpHeightAt(MOTION.airTimeSec / 2)).toBeCloseTo(jumpPeak(), 6);
  });
  it('걷는 속도는 느긋하게(1 m/s 아래)', () => {
    const a = crowdPeople(14, 100);
    const b = crowdPeople(14, 101);
    for (let i = 0; i < a.length; i++) expect(Math.hypot(a[i].x - b[i].x, a[i].z - b[i].z)).toBeLessThan(1);
  });
});
