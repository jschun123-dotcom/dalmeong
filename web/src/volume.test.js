import { describe, expect, it } from 'vitest';
import { VOLUME_CHANNELS, VOLUME_DEFAULTS, channelGain, loadVolumes, normalizeVolumes, saveVolumes, sliderToGain } from './volume.js';

function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
}
const throwing = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };

describe('음량 곡선', () => {
  it('제곱: 0 → 0, 0.5 → 0.25, 1 → 1', () => {
    expect(sliderToGain(0)).toBe(0);
    expect(sliderToGain(0.5)).toBe(0.25);
    expect(sliderToGain(1)).toBe(1);
  });
  it('범위 밖은 자르고, 숫자가 아니면 0', () => {
    expect(sliderToGain(1.7)).toBe(1);
    expect(sliderToGain(-0.2)).toBe(0);
    expect(sliderToGain(NaN)).toBe(0);
    expect(sliderToGain(undefined)).toBe(0);
  });
  it('채널 음량 = 전체² × 채널²', () => {
    expect(channelGain({ master: 0.5, music: 0.5 }, 'music')).toBeCloseTo(0.0625, 10);
    expect(channelGain({ master: 0, music: 1 }, 'music')).toBe(0);
  });
});

describe('기본값은 작게', () => {
  it('4채널 모두 있고, 전체는 최대보다 작다', () => {
    expect(Object.keys(VOLUME_DEFAULTS).sort()).toEqual([...VOLUME_CHANNELS].sort());
    expect(VOLUME_DEFAULTS.master).toBeLessThan(1);
  });
  it('음악 기본 음량이 다른 채널보다 크지 않다(사람 의견: 음악이 큼)', () => {
    for (const ch of ['mic', 'face']) expect(channelGain(VOLUME_DEFAULTS, 'music')).toBeLessThanOrEqual(channelGain(VOLUME_DEFAULTS, ch));
    expect(channelGain(VOLUME_DEFAULTS, 'music')).toBeLessThan(0.5);
  });
});

describe('저장', () => {
  it('저장한 값을 다시 읽음', () => {
    const s = memStorage();
    saveVolumes(s, { master: 0.3, music: 0.1, mic: 1, face: 0 });
    expect(loadVolumes(s)).toEqual({ master: 0.3, music: 0.1, mic: 1, face: 0 });
  });
  it('저장된 것이 없으면 기본값', () => {
    expect(loadVolumes(memStorage())).toEqual(VOLUME_DEFAULTS);
  });
  it('깨진 JSON·이상한 값은 기본값(채널별)', () => {
    expect(loadVolumes(memStorage({ 'dalmeong.volume': '{oops' }))).toEqual(VOLUME_DEFAULTS);
    expect(normalizeVolumes({ master: 'x', music: 2, mic: -1, face: null })).toEqual({ ...VOLUME_DEFAULTS, music: 1, mic: 0 });
    expect(normalizeVolumes(42)).toEqual(VOLUME_DEFAULTS);
  });
  it('저장소가 막혀 있어도 오류 없이 기본값', () => {
    expect(loadVolumes(throwing)).toEqual(VOLUME_DEFAULTS);
    expect(() => saveVolumes(throwing, VOLUME_DEFAULTS)).not.toThrow();
    expect(loadVolumes(undefined)).toEqual(VOLUME_DEFAULTS);
  });
});
