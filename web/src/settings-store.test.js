// '내 설정 기억하기' 계약(#169, 결정 018): 기본은 매번 기본값, 켰을 때만 브라우저에 저장, 끄면 다음 접속은 기본값.
import { describe, expect, it } from 'vitest';
import { REMEMBER_KEY, createSettingsStore } from './settings-store.js';

/** localStorage 흉내(length·key 포함) */
function fakeLocal(init = {}) {
  const m = new Map(Object.entries(init));
  return {
    m,
    get length() { return m.size; },
    key: (i) => [...m.keys()][i] ?? null,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => m.set(k, String(v)),
    removeItem: (k) => m.delete(k),
  };
}

describe('내 설정 기억하기', () => {
  it('기본(꺼짐): 브라우저에 남은 옛 값을 읽지 않고, 고른 값은 이번 접속에만', () => {
    const local = fakeLocal({ 'dalmeong.quality': 'full' });
    const s = createSettingsStore(local);
    expect(s.remember).toBe(false);
    expect(s.storage.getItem('dalmeong.quality')).toBeNull(); // 기본값으로 시작
    s.storage.setItem('dalmeong.seaSound', '0');
    expect(s.storage.getItem('dalmeong.seaSound')).toBe('0');
    expect(local.getItem('dalmeong.seaSound')).toBeNull(); // 브라우저에는 안 씀
    // 새로 열기 = 새 저장소: 기본값
    expect(createSettingsStore(local).storage.getItem('dalmeong.seaSound')).toBeNull();
  });

  it('켜면: 지금까지 고른 값을 옮겨 적고, 다음 접속에 그대로', () => {
    const local = fakeLocal();
    const s = createSettingsStore(local);
    s.storage.setItem('dalmeong.quality', 'full');
    s.setRemember(true);
    s.storage.setItem('dalmeong.seaSound', '0');
    const next = createSettingsStore(local);
    expect(next.remember).toBe(true);
    expect(next.storage.getItem('dalmeong.quality')).toBe('full');
    expect(next.storage.getItem('dalmeong.seaSound')).toBe('0');
  });

  it('끄면: 이번 접속 값은 그대로, 브라우저의 달멍 설정은 지워 다음 접속은 기본값(다른 사이트 키는 그대로)', () => {
    const local = fakeLocal({ [REMEMBER_KEY]: '1', 'dalmeong.quality': 'full', other: 'x' });
    const s = createSettingsStore(local);
    expect(s.storage.getItem('dalmeong.quality')).toBe('full');
    s.setRemember(false);
    expect(s.storage.getItem('dalmeong.quality')).toBe('full'); // 이번 접속은 그대로
    expect(local.getItem('dalmeong.quality')).toBeNull();
    expect(local.getItem(REMEMBER_KEY)).toBeNull();
    expect(local.getItem('other')).toBe('x');
    expect(createSettingsStore(local).storage.getItem('dalmeong.quality')).toBeNull();
  });

  it('브라우저 저장이 막혀 있어도(없음·예외) 이번 접속은 동작', () => {
    for (const local of [undefined, { getItem() { throw new Error('막힘'); }, setItem() { throw new Error('막힘'); } }]) {
      const s = createSettingsStore(local);
      s.storage.setItem('dalmeong.a', '1');
      expect(s.storage.getItem('dalmeong.a')).toBe('1');
      expect(() => s.setRemember(true)).not.toThrow();
    }
  });
  it('켤 때: 꺼져 있던 동안 무시하던 예전 저장값은 지우고 이번 값만 — 다시 열면 이번에 고른 것만(Codex 5df10ed 지적 1)', () => {
    const local = fakeLocal({ 'dalmeong.quality': 'full', 'dalmeong.seaSound': '1', other: 'x' });
    const s = createSettingsStore(local);
    s.storage.setItem('dalmeong.seaSound', '0');
    s.setRemember(true);
    const next = createSettingsStore(local);
    expect(next.remember).toBe(true);
    expect(next.storage.getItem('dalmeong.quality')).toBeNull(); // 이번에 고르지 않은 옛 값은 기본값으로
    expect(next.storage.getItem('dalmeong.seaSound')).toBe('0');
    expect(local.getItem('other')).toBe('x'); // 달멍 것이 아닌 키는 그대로
  });
});
