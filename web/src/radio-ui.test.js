import { afterEach, describe, expect, it, vi } from 'vitest';
import catalog from '../music/catalog.json';

class Element {
  constructor() {
    this.children = []; this.value = ''; this.checked = false; this.hidden = false;
    this.handlers = {}; this.attrs = {}; this.textContent = '';
    this.classList = { toggle: vi.fn() };
  }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = [...items]; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, f) { this.handlers[k] = f; }
  fire(k = 'change') { this.handlers[k]?.({ preventDefault() {} }); }
}
async function setup(initial = {}) {
  vi.resetModules(); vi.useFakeTimers();
  const data = new Map(Object.entries(initial));
  const storage = {
    getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k), key: (i) => [...data.keys()][i], get length() { return data.size; },
  };
  const elements = new Map();
  const el = (id) => { if (!elements.has(id)) elements.set(id, new Element()); return elements.get(id); };
  vi.stubGlobal('window', { localStorage: storage, location: { search: '' } });
  vi.stubGlobal('document', { getElementById: el, createElement: () => new Element() });
  let now = 1_795_500_000_000; const calls = []; let state;
  const factory = ({ tracks }) => {
    let pub = null;
    state = {
      music: false,
      setPublic(m) { pub = m; calls.push(['public', m]); },
      setMusic(v) { this.music = v; }, autoStart(v) { this.music = v; },
      setClick() {}, resync: vi.fn(), stats: () => ({}),
      get nowTrack() { return tracks.find((t) => t.track_id === pub?.track_id); },
    }; return state;
  };
  const { mountRadio } = await import('./radio-ui.js');
  const onChannel = vi.fn();
  const ui = mountRadio({ serverNow: () => now, onChannel, radioFactory: factory });
  return { el, storage, state, calls, ui, onChannel, setNow: (t) => { now = t; } };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('라디오 화면 이벤트 (#182)', () => {
  it('기억하기를 끈 접속은 옛 저장값 대신 달빛, 공용 채널 5개', async () => {
    const { el, onChannel, ui, state } = await setup({ 'dalmeong.radioChannel': 'ragtime', 'dalmeong.radioMusic': '0' });
    expect(el('radio-channel').value).toBe('moonlight');
    expect(el('radio-channel').children.map((c) => c.value)).toEqual(catalog.channels.map((c) => c.id));
    expect(onChannel).toHaveBeenLastCalledWith(0);
    ui.autoStart(); expect(state.music).toBe(true);
  });
  it('공용 채널 선택은 새 곡 전달·채널 번호 알림, 기억 켬에서만 저장', async () => {
    const { el, calls, onChannel, storage } = await setup({ 'dalmeong.remember': '1' });
    calls.length = 0;
    el('radio-channel').value = 'classical'; el('radio-channel').fire();
    expect(calls.map((c) => c[0])).toEqual(['public']);
    expect(onChannel).toHaveBeenLastCalledWith(1);
    expect(storage.getItem('dalmeong.radioChannel')).toBe('classical');
    expect(el('radio-music').textContent).toBe('공용 음악 · 꺼짐');
  });
  it('기억한 채널 복원, 서버 시계 갱신 때 즉시 그 채널의 현재 곡 재계산', async () => {
    const { el, setNow, ui, calls, state } = await setup({ 'dalmeong.remember': '1', 'dalmeong.radioChannel': 'ambient' });
    expect(el('radio-channel').value).toBe('ambient');
    setNow(0); ui.resync();
    expect(calls.at(-1)).toEqual(['public', { track_id: catalog.channels[2].tracks[0], started_at_ms: 0, duration_ms: catalog.tracks.find((t) => t.track_id === catalog.channels[2].tracks[0]).duration_ms }]);
    expect(state.resync).toHaveBeenCalled();
  });
});
