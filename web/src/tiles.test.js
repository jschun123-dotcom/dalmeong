import { describe, expect, it } from 'vitest';
import { tileRect } from './tiles.js';

describe('tileRect (NICT 타일 x=열, y=위에서부터 행)', () => {
  it('8×8, 한 변 8: (0,0)은 왼쪽 위 칸 — 중심 (−3.5, 3.5), 크기 1', () => {
    expect(tileRect(0, 0, 8, 8)).toEqual({ cx: -3.5, cy: 3.5, size: 1 });
  });
  it('(7,7)은 오른쪽 아래 칸 — 중심 (3.5, −3.5)', () => {
    expect(tileRect(7, 7, 8, 8)).toEqual({ cx: 3.5, cy: -3.5, size: 1 });
  });
  it('(1,0)은 (0,0)의 오른쪽 칸, (0,1)은 아래 칸', () => {
    expect(tileRect(1, 0, 8, 8).cx).toBeCloseTo(-2.5, 12);
    expect(tileRect(0, 1, 8, 8).cy).toBeCloseTo(2.5, 12);
  });
  it('모든 칸을 합치면 사진 전체를 빈틈없이 덮는다(넓이 합 = 전체 넓이)', () => {
    let area = 0;
    for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) area += tileRect(x, y, 4, 10).size ** 2;
    expect(area).toBeCloseTo(100, 9);
  });
  it('범위 밖 칸은 오류', () => {
    expect(() => tileRect(8, 0, 8, 8)).toThrow(RangeError);
    expect(() => tileRect(-1, 0, 8, 8)).toThrow(RangeError);
    expect(() => tileRect(0, 0, 0, 8)).toThrow(RangeError);
  });
});
