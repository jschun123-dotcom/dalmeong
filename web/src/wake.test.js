// 눈 뜨는 느낌(#202 Q135): 들어가기 전 어둡게, 들어가면 2~3초에 걸쳐 천천히 밝아짐, 움직임 줄이기면 바로.
import { describe, expect, it } from 'vitest';
import { WAKE, wakeExposure } from './wake.js';

describe('들어갈 때 밝아지기', () => {
  it('길이는 2~3초(사람 Q135)', () => {
    expect(WAKE.sec).toBeGreaterThanOrEqual(2);
    expect(WAKE.sec).toBeLessThanOrEqual(3);
  });
  it('들어가기 전(null)은 어둡게, 들어간 순간도 같은 값에서 시작(툭 바뀌지 않음), 끝나면 1', () => {
    expect(wakeExposure(null)).toBe(WAKE.from);
    expect(WAKE.from).toBeLessThan(0.3);
    expect(wakeExposure(0)).toBe(WAKE.from);
    expect(wakeExposure(WAKE.sec)).toBe(1);
    expect(wakeExposure(WAKE.sec + 10)).toBe(1);
  });
  it('천천히: 계속 밝아지기만 하고, 한 프레임(1/30초)에 4% 넘게 바뀌지 않음', () => {
    let prev = wakeExposure(0);
    for (let t = 1 / 30; t <= WAKE.sec + 0.1; t += 1 / 30) {
      const e = wakeExposure(t);
      expect(e).toBeGreaterThanOrEqual(prev);
      expect(e - prev).toBeLessThan(0.04);
      prev = e;
    }
  });
  it('움직임 줄이기면 들어가기 전·후 모두 바로 밝게(1)', () => {
    expect(wakeExposure(null, true)).toBe(1);
    expect(wakeExposure(0, true)).toBe(1);
  });
});
