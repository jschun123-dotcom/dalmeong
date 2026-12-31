// 하늘 목록에서 고른 대상 가장자리 화살표(사람 11/23 #274): 화면 밖이면 가장자리 자리, 화면 안에 들어오면 끝
import { describe, expect, it } from 'vitest';
import { stepGotoArrow } from './goto-arrow.js';

const VIEW = { tanV: Math.tan((36 * Math.PI) / 360), aspect: 16 / 9, w: 1600, h: 900, margin: 32 };

describe('stepGotoArrow', () => {
  it('고른 대상이 오른쪽 화면 밖이면 오른쪽 가장자리를 가리키고, 고른 것은 그대로', () => {
    const s = stepGotoArrow('mars', [1, 0, -0.2], VIEW);
    expect(s.key).toBe('mars');
    expect(s.place.x).toBeCloseTo(VIEW.w / 2 - VIEW.margin, 6);
    expect(Math.abs(s.place.angle)).toBeLessThan(1e-9);
  });
  it('뒤쪽 왼편이면 왼쪽 가장자리(그쪽으로 돌면 보임)', () => {
    const s = stepGotoArrow('m31', [-0.5, 0.1, 1], VIEW);
    expect(s.place.x).toBeLessThan(0);
  });
  it('화면 안에 들어오면 화살표 없음, 고른 것도 지움(다시 고를 때까지 안 나옴)', () => {
    const s = stepGotoArrow('mars', [0.05, 0.02, -1], VIEW);
    expect(s.place).toBeNull();
    expect(s.key).toBeNull();
  });
  it('고른 것이 없거나 방향을 모르면(지평선 아래 등) 화살표 없음, 고른 것은 그대로', () => {
    expect(stepGotoArrow(null, [1, 0, 0], VIEW)).toEqual({ key: null, place: null });
    expect(stepGotoArrow('mars', null, VIEW)).toEqual({ key: 'mars', place: null });
  });
});
