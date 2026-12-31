import { describe, expect, it } from 'vitest';
import {
  SKY_FADE_SECONDS,
  SKY_STYLE_KEY,
  easeSkyMix,
  loadSkyStyle,
  saveSkyStyle,
  skyTarget,
  stepSkyMix,
} from './illust-sky-setting.js';

function memoryStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}
const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };

describe('일러스트 하늘 설정 (#73)', () => {
  it('기본값은 원본: 저장 없음·저장소 없음·저장소 오류·알 수 없는 값', () => {
    expect(loadSkyStyle(memoryStorage())).toBe('original');
    expect(loadSkyStyle(undefined)).toBe('original');
    expect(loadSkyStyle(broken)).toBe('original');
    expect(loadSkyStyle(memoryStorage({ [SKY_STYLE_KEY]: 'anime' }))).toBe('original');
  });

  it('일러스트로 저장하면 다음에도 일러스트, 원본으로 저장하면 원본', () => {
    const s = memoryStorage();
    saveSkyStyle(s, 'illust');
    expect(loadSkyStyle(s)).toBe('illust');
    saveSkyStyle(s, 'original');
    expect(loadSkyStyle(s)).toBe('original');
  });

  it('알 수 없는 값을 저장하려 하면 원본으로 저장, 저장소 오류여도 멈추지 않음', () => {
    const s = memoryStorage();
    saveSkyStyle(s, 'neon');
    expect(s.getItem(SKY_STYLE_KEY)).toBe('original');
    expect(() => saveSkyStyle(broken, 'illust')).not.toThrow();
  });

  it('목표: 원본 0, 일러스트 1', () => {
    expect(skyTarget('original')).toBe(0);
    expect(skyTarget('illust')).toBe(1);
    expect(skyTarget(undefined)).toBe(0);
  });
});

describe('전환 페이드: 몇 초에 걸쳐 천천히', () => {
  const fps30 = 1 / 30;
  function framesToReach(from, to) {
    let x = from;
    let n = 0;
    while (x !== to && n < 10_000) { x = stepSkyMix(x, to, fps30); n++; }
    return n;
  }

  it('한 프레임에 바뀌는 양은 dt / 페이드 시간 (갑자기 바뀌지 않음)', () => {
    expect(stepSkyMix(0, 1, fps30)).toBeCloseTo(fps30 / SKY_FADE_SECONDS, 12);
    expect(stepSkyMix(1, 0, 0.5)).toBeCloseTo(1 - 0.5 / SKY_FADE_SECONDS, 12);
  });

  it('켜기·끄기 모두 페이드 시간 안에 정확히 목표에 닿고 넘치지 않음', () => {
    const n = framesToReach(0, 1);
    // 부동소수 누적 때문에 마지막 한 프레임이 더 걸릴 수 있음
    expect(n).toBeGreaterThanOrEqual(SKY_FADE_SECONDS * 30);
    expect(n).toBeLessThanOrEqual(SKY_FADE_SECONDS * 30 + 1);
    expect(Math.abs(framesToReach(1, 0) - n)).toBeLessThanOrEqual(1);
    expect(stepSkyMix(0.99, 1, 1)).toBe(1);
    expect(stepSkyMix(0.01, 0, 1)).toBe(0);
  });

  it('페이드는 2초 이상 걸린다(느긋함, 결정 008)', () => {
    expect(SKY_FADE_SECONDS).toBeGreaterThanOrEqual(2);
    expect(stepSkyMix(0, 1, 1)).toBeLessThanOrEqual(0.5);
  });

  it('중간에 바꾸면 그 자리에서 되돌아감, 목표에 있으면 그대로, 음수 dt는 무시', () => {
    expect(stepSkyMix(0.5, 0, 1)).toBeCloseTo(0.5 - 1 / SKY_FADE_SECONDS, 12);
    expect(stepSkyMix(1, 1, 1)).toBe(1);
    expect(stepSkyMix(0.3, 1, -1)).toBe(0.3);
  });

  it('부드러운 세기: 0→0, 1→1, 가운데 0.5, 범위 밖은 자름, 늘 증가', () => {
    expect(easeSkyMix(0)).toBe(0);
    expect(easeSkyMix(1)).toBe(1);
    expect(easeSkyMix(0.5)).toBe(0.5);
    expect(easeSkyMix(-1)).toBe(0);
    expect(easeSkyMix(2)).toBe(1);
    let prev = -1;
    for (let i = 0; i <= 20; i++) {
      const v = easeSkyMix(i / 20);
      expect(v).toBeGreaterThanOrEqual(prev);
      prev = v;
    }
  });
});
