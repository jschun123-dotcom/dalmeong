import { describe, expect, it } from 'vitest';
import { VISOR_DEFAULT, VISOR_QUALITY, createRefreshState, loadVisorMode, nextFace, saveVisorMode } from './visor-reflect.js';

function run(state, times, interval) {
  return times.map((t) => nextFace(state, t, interval));
}

describe('바이저 반사 갱신: 한 프레임에 한 면씩, 가끔', () => {
  it('처음에는 바로 시작해 6프레임에 0~5면을 하나씩, 그다음은 쉼', () => {
    const s = createRefreshState();
    const frames = Array.from({ length: 10 }, (_, i) => i / 30);
    expect(run(s, frames, 3)).toEqual([0, 1, 2, 3, 4, 5, -1, -1, -1, -1]);
  });

  it('한 바퀴가 끝난 때부터 간격(3초)이 지나야 다시 0번부터', () => {
    const s = createRefreshState();
    run(s, [0, 0.1, 0.2, 0.3, 0.4, 0.5], 3); // 0.5초에 끝
    expect(nextFace(s, 3.49, 3)).toBe(-1);
    expect(nextFace(s, 3.5, 3)).toBe(0); // 경계: 정확히 간격이면 시작
  });

  it('한 프레임에 두 면 이상 그리지 않음(같은 시각에 여러 번 불러도 한 면씩)', () => {
    const s = createRefreshState();
    expect(run(s, [1, 1, 1], 3)).toEqual([0, 1, 2]);
  });

  it('긴 시간 동안 그리는 면 수 ≈ 6 × (시간 / 간격) — 저사양 비용 상한', () => {
    const s = createRefreshState();
    let drawn = 0;
    for (let i = 0; i < 30 * 60; i++) if (nextFace(s, i / 30, VISOR_QUALITY.low.intervalSec) >= 0) drawn++;
    // 60초, 3초 간격(+그리는 6프레임) → 약 19바퀴
    expect(drawn).toBeLessThanOrEqual(6 * Math.ceil(60 / VISOR_QUALITY.low.intervalSec));
    expect(drawn).toBeGreaterThanOrEqual(6 * 15);
  });

  it('화질: 낮음이 기본, 낮은 해상도, 높음보다 드물게', () => {
    expect(VISOR_DEFAULT).toBe('low');
    expect(VISOR_QUALITY.low.size).toBeLessThanOrEqual(64);
    expect(VISOR_QUALITY.low.intervalSec).toBeGreaterThan(VISOR_QUALITY.high.intervalSec);
    expect(VISOR_QUALITY.off).toBeNull();
  });
});

describe('설정 저장', () => {
  const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
  it('저장한 값을 읽고, 모르는 값·막힌 저장소는 기본값', () => {
    const s = mem();
    saveVisorMode(s, 'high');
    expect(loadVisorMode(s)).toBe('high');
    s.setItem('dalmeong.visorReflect', 'ultra');
    expect(loadVisorMode(s)).toBe('low');
    const blocked = { getItem() { throw new Error('x'); }, setItem() { throw new Error('x'); } };
    expect(loadVisorMode(blocked)).toBe('low');
    expect(() => saveVisorMode(blocked, 'off')).not.toThrow();
  });
});
