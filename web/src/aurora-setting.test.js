import { describe, expect, it } from 'vitest';
import { AURORA_SETTING_KEY, auroraTarget, loadAuroraEnabled, saveAuroraEnabled } from './aurora-setting.js';

function memoryStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
}
const broken = { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); } };
const band = { edgeLatDeg: 58, widthDeg: 6, brightness: 0.6 };

describe('오로라 표시 설정 (Q32)', () => {
  it('기본값은 켜짐(Q84): 저장된 값 없음·저장소 없음·저장소 오류·알 수 없는 값', () => {
    expect(loadAuroraEnabled(memoryStorage())).toBe(true);
    expect(loadAuroraEnabled(undefined)).toBe(true);
    expect(loadAuroraEnabled(broken)).toBe(true);
    expect(loadAuroraEnabled(memoryStorage({ [AURORA_SETTING_KEY]: 'true' }))).toBe(true);
  });

  it('예전 기본 꺼짐 때의 키(dalmeong.aurora)에 남은 off는 묻지 않음 — 새 키로 한 번 켜진 채 시작', () => {
    expect(AURORA_SETTING_KEY).not.toBe('dalmeong.aurora');
    expect(loadAuroraEnabled(memoryStorage({ 'dalmeong.aurora': 'off' }))).toBe(true);
  });

  it('켜서 저장하면 다음에도 켜짐, 끄면 꺼짐', () => {
    const s = memoryStorage();
    saveAuroraEnabled(s, true);
    expect(loadAuroraEnabled(s)).toBe(true);
    saveAuroraEnabled(s, false);
    expect(loadAuroraEnabled(s)).toBe(false);
  });

  it('저장소 오류여도 저장이 화면을 멈추지 않음', () => {
    expect(() => saveAuroraEnabled(broken, true)).not.toThrow();
  });

  it('꺼져 있으면 예보 단계와 상관없이 오로라 끔', () => {
    expect(auroraTarget(false, band)).toBeNull();
    expect(auroraTarget(false, null)).toBeNull();
  });

  it('켜면 기존 동작: 예보 단계를 그대로 넘김(끔 포함)', () => {
    expect(auroraTarget(true, band)).toBe(band);
    expect(auroraTarget(true, null)).toBeNull();
  });
});
