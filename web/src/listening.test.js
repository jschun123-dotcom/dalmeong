// 계약(#281·계약 21절, Codex b3b96bd 지적 3): 실제 화면 연결(radio-ui.js mountRadio + my-youtube-ui.js mountMyYouTube + listen-switch.js connectListening)로
// ① 달 라디오와 YouTube가 동시에 들리지 않음 ② room에 듣는 채널 번호를 알림 — YouTube = −1, 달 라디오로 돌아오면 그때 고른 공용 채널 번호.
// 소리 엔진(radio.js)만 가짜(브라우저 소리 없음), 나머지 화면 코드는 그대로. 기대값은 계약과 catalog.json 채널 번호에서.
import { afterEach, describe, expect, it, vi } from 'vitest';
import catalog from '../music/catalog.json';

class Element {
  constructor(id = '') {
    this.id = id; this.children = []; this.value = ''; this.checked = false; this.hidden = false;
    this.handlers = {}; this.attrs = {}; this.textContent = ''; this.innerHTML = '';
    const cls = new Set();
    this.classList = {
      toggle: (k, on = !cls.has(k)) => { if (on) cls.add(k); else cls.delete(k); return on; },
      contains: (k) => cls.has(k),
    };
    this.found = new Map();
  }
  append(...items) { this.children.push(...items); }
  replaceChildren(...items) { this.children = [...items]; }
  setAttribute(k, v) { this.attrs[k] = v; }
  addEventListener(k, f) { this.handlers[k] = f; }
  fire(k = 'change') { this.handlers[k]?.({ preventDefault() {} }); }
  querySelector(sel) {
    if (!this.found.has(sel)) {
      const e = new Element(sel.slice(1));
      if (sel === '#my-yt-panel') e.hidden = true; // 처음엔 접힘(PANEL_HTML의 hidden)
      this.found.set(sel, e);
    }
    return this.found.get(sel);
  }
}

const num = (id) => catalog.channels.find((c) => c.id === id).number;

async function setup() {
  vi.resetModules(); vi.useFakeTimers();
  const data = new Map();
  const storage = {
    getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)),
    removeItem: (k) => data.delete(k), key: (i) => [...data.keys()][i], get length() { return data.size; },
  };
  const elements = new Map();
  const el = (id) => { if (!elements.has(id)) elements.set(id, new Element(id)); return elements.get(id); };
  vi.stubGlobal('window', { localStorage: storage, location: { search: '' } });
  vi.stubGlobal('document', { getElementById: el, createElement: () => new Element() });
  let engine;
  const radioFactory = () => {
    engine = {
      music: false,
      setPublic() {}, setMusic(v) { this.music = v; }, autoStart(v) { this.music = v; },
      setClick() {}, resync() {}, stats: () => ({}), currentTrack: () => null, nowTrack: null,
    };
    return engine;
  };
  const { mountRadio } = await import('./radio-ui.js');
  const { mountMyYouTube } = await import('./my-youtube-ui.js');
  const { connectListening } = await import('./listen-switch.js');
  const sent = []; // room.setChannel로 보낸 번호
  const { radio, youtube } = connectListening({
    mountRadio: (o) => mountRadio({ serverNow: () => 1_795_500_000_000, radioFactory, ...o }),
    mountYouTube: (o) => mountMyYouTube(el('radio'), o),
    sendChannel: (ch) => sent.push(ch),
  });
  const wrap = el('radio').children.find((c) => c.id === 'my-yt');
  const yt = (sel) => wrap.querySelector(sel);
  const playing = () => ({ radio: engine.music, youtube: youtube.stats().video !== null });
  const openYouTube = () => {
    yt('#my-yt-toggle').fire('click'); // 패널 펼치기
    yt('#my-yt-picks').value = 'ytid-test-1'; yt('#my-yt-picks').fire(); // 추천에서 고름 → 플레이어 열림
  };
  return { el, yt, radio, youtube, sent, playing, openYouTube };
}
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('듣기 채널 전환 — 실제 화면 연결 (#281, 계약 21절)', () => {
  it('YouTube를 열면 라디오가 멈추고 −1, 닫으면 라디오가 다시 켜지고 공용 번호 — 동시에 들리지 않음', async () => {
    const { yt, radio, sent, playing, openYouTube } = await setup();
    expect(sent.at(-1)).toBe(num('moonlight')); // 처음 = 달빛(0)
    radio.autoStart();
    expect(playing()).toEqual({ radio: true, youtube: false });
    openYouTube();
    expect(playing()).toEqual({ radio: false, youtube: true });
    expect(sent.at(-1)).toBe(-1);
    yt('#my-yt-toggle').fire('click'); // 패널 접기 = 플레이어 닫기
    expect(playing()).toEqual({ radio: true, youtube: false });
    expect(sent.at(-1)).toBe(num('moonlight'));
  });
  it('YouTube를 듣는 중 공용 채널을 고르면 그 순간 YouTube가 닫히고 달 라디오 그 채널, 그 공용 번호 전송 (사람 11/23)', async () => {
    const { el, yt, radio, sent, playing, openYouTube } = await setup();
    radio.autoStart();
    openYouTube();
    expect(sent.at(-1)).toBe(-1);
    el('radio-channel').value = 'classical'; el('radio-channel').fire();
    expect(playing()).toEqual({ radio: true, youtube: false });
    expect(sent.at(-1)).toBe(num('classical'));
    expect(yt('#my-yt-panel').hidden).toBe(false); // 패널은 펼친 그대로, 플레이어만 닫힘
    yt('#my-yt-toggle').fire('click'); // 뒤에 패널을 접어도 번호·소리 그대로
    expect(sent.at(-1)).toBe(num('classical'));
    expect(playing()).toEqual({ radio: true, youtube: false });
  });
  it('라디오를 끈 채 YouTube를 듣다가 공용 채널을 골라도 달 라디오가 켜짐 — 고른 것 = 달 라디오를 듣겠다는 뜻', async () => {
    const { el, radio, sent, playing, openYouTube } = await setup();
    radio.autoStart();
    el('radio-music').fire('click'); // 달 라디오 끔
    openYouTube();
    el('radio-channel').value = 'classical'; el('radio-channel').fire();
    expect(playing()).toEqual({ radio: true, youtube: false });
    expect(sent.at(-1)).toBe(num('classical'));
  });
  it('YouTube를 듣는 중 달 라디오를 켜면 플레이어가 닫히고 공용 번호 — 동시에 들리지 않음', async () => {
    const { el, radio, sent, playing, openYouTube } = await setup();
    radio.autoStart(); // 입장(입장 전 켜기는 저장만 — #180)
    el('radio-music').fire('click'); // 달 라디오 끔
    openYouTube(); // 라디오 꺼진 채로 YouTube
    expect(sent.at(-1)).toBe(-1);
    el('radio-music').fire('click'); // 달 라디오 켜기
    expect(playing()).toEqual({ radio: true, youtube: false });
    expect(sent.at(-1)).toBe(num('moonlight'));
  });
  it('라디오가 꺼진 채 YouTube를 열고 닫으면 라디오는 꺼진 그대로(켜짐/꺼짐 기억 안 바꿈), 번호는 공용으로', async () => {
    const { el, yt, radio, sent, playing, openYouTube } = await setup();
    radio.autoStart();
    el('radio-music').fire('click'); // 달 라디오 끔
    openYouTube();
    yt('#my-yt-toggle').fire('click');
    expect(playing()).toEqual({ radio: false, youtube: false });
    expect(sent.at(-1)).toBe(num('moonlight'));
  });
});
