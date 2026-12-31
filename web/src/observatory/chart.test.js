// 그래프 선 계산(#85): 값 없는 블록(null)에서 선을 끊는다.
import { describe, expect, it } from 'vitest';
import { segments } from './chart.js';

describe('segments', () => {
  it('그래프 선은 null에서 끊는다', () => {
    const d = segments([{ x: 0, y: 1 }, { x: 1, y: 2 }, { x: 2, y: null }, { x: 3, y: 4 }]);
    expect(d).toEqual(['M0.0,1.0L1.0,2.0', 'M3.0,4.0']);
    expect(segments([{ x: 0, y: null }])).toEqual([]);
  });
});
