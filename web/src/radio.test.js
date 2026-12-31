// 계약(#11 완료 조건): 라디오 기본값은 꺼짐, 켜면 음량이 0에서 목표값으로 8초에 걸쳐 올라감, 끄면 3초에 걸쳐 0.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import {
  CHANNELS, RADIO, createMusicPreference, createMusicRadio, fadePlan, gainAt, initialRadioState, loadClickEnabled, loadMusicEnabled, saveClickEnabled, saveMusicEnabled,
} from './radio.js';
import { EPOCH_MS } from './music-sync.js';

describe('기본값', () => {
  it('입장 직후 음악은 꺼짐(고요), 딸깍 소리는 켜짐', () => {
    expect(initialRadioState()).toEqual({ music: false, click: true });
  });
  it('채널 이름: 공용 음악 / 외부 마이크(PR #55와 같게)', () => {
    expect(CHANNELS).toEqual({ music: '공용 음악', mic: '외부 마이크' });
  });
  it('페이드 인 8초, 아웃 3초', () => {
    expect(RADIO.fadeInSec).toBe(8);
    expect(RADIO.fadeOutSec).toBe(3);
  });
});

describe('켜기: 0 → 목표값', () => {
  const plan = fadePlan(true, 0);
  it('계획은 0에서 목표값까지 8초', () => {
    expect(plan).toEqual({ from: 0, to: RADIO.musicGain, durationSec: 8 });
  });
  it('0초 0, 4초 절반, 8초 목표값, 그 뒤 유지', () => {
    expect(gainAt(plan, 0)).toBe(0);
    expect(gainAt(plan, 4)).toBeCloseTo(RADIO.musicGain / 2, 12);
    expect(gainAt(plan, 8)).toBe(RADIO.musicGain);
    expect(gainAt(plan, 100)).toBe(RADIO.musicGain);
  });
  it('계속 커지기만 함(갑작스러운 변화 없음)', () => {
    let prev = -1;
    for (let t = 0; t <= 8; t += 0.25) {
      const g = gainAt(plan, t);
      expect(g).toBeGreaterThanOrEqual(prev);
      prev = g;
    }
  });
});

describe('끄기: 지금 음량 → 0, 3초', () => {
  it('다 켜진 상태에서 끄면 3초 뒤 0', () => {
    const plan = fadePlan(false, RADIO.musicGain);
    expect(plan).toEqual({ from: RADIO.musicGain, to: 0, durationSec: 3 });
    expect(gainAt(plan, 1.5)).toBeCloseTo(RADIO.musicGain / 2, 12);
    expect(gainAt(plan, 3)).toBe(0);
  });
  it('켜는 도중 끄면 그 음량에서 출발(튀지 않음)', () => {
    const half = gainAt(fadePlan(true, 0), 4);
    const plan = fadePlan(false, half);
    expect(gainAt(plan, 0)).toBe(half);
  });
});

describe('딸깍 설정 저장', () => {
  const mem = () => {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) };
  };
  it('저장 없으면 켜짐, 끄면 꺼짐으로 기억', () => {
    const s = mem();
    expect(loadClickEnabled(s)).toBe(true);
    saveClickEnabled(s, false);
    expect(loadClickEnabled(s)).toBe(false);
  });
  it('저장소를 못 쓰면 켜짐', () => {
    const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(loadClickEnabled(broken)).toBe(true);
    expect(() => saveClickEnabled(broken, false)).not.toThrow();
    expect(loadClickEnabled(undefined)).toBe(true);
  });
});

// ── 실제 재생 경로(Codex 검토 527ceb8 중간 지적): 가짜 Audio·AudioContext로 소리가 나기 시작하는 시점을 흉내 ──
function fakeAudio() {
  const handlers = {};
  const a = {
    paused: true, seeking: false, readyState: 0, currentTime: 0, src: '', loop: false, preload: '',
    plays: 0, pauses: 0,
    addEventListener: (ev, fn) => { (handlers[ev] ??= []).push(fn); },
    play() { a.plays += 1; return Promise.resolve(); },
    pause() { a.pauses += 1; a.paused = true; },
    /** 받기가 끝나 소리가 실제로 나기 시작함 */
    startSounding() { a.paused = false; a.readyState = 4; (handlers.playing ?? []).forEach((f) => f()); },
    /** 곡 끝에 닿음(loop가 아니면 멈추고 'ended') */
    finish() { if (a.loop) { a.currentTime = 0; return; } a.paused = true; (handlers.ended ?? []).forEach((f) => f()); },
  };
  return a;
}
function fakeAudioContext() {
  const calls = [];
  const param = {
    value: 0,
    cancelScheduledValues: (t) => calls.push(['cancel', t]),
    setValueAtTime: (v, t) => calls.push(['set', v, t]),
    linearRampToValueAtTime: (v, t) => calls.push(['ramp', v, t]),
  };
  const ctx = {
    currentTime: 0,
    sampleRate: 48000,
    calls,
    resume: () => Promise.resolve(),
    createGain: () => ({ gain: param, connect: (n) => n }),
    createMediaElementSource: () => ({ connect: (n) => n }),
    destination: {},
  };
  return ctx;
}
const TRACKS = [
  { track_id: 'x', file: 'x.mp3' },
  { track_id: 'y', file: 'y.mp3' },
];
// 공용 곡 x: EPOCH_MS에 시작, 300초. 기본 시각 EPOCH_MS + 10초 → 위치 10 000 ms
const PUB_X = { track_id: 'x', started_at_ms: EPOCH_MS, duration_ms: 300_000 };
function fakeTimers() {
  const t = { next: 1, timeouts: new Map() };
  t.setInterval = () => 0;
  t.clearInterval = () => {};
  t.setTimeout = (f, ms) => { const id = t.next++; t.timeouts.set(id, { f, ms }); return id; };
  t.clearTimeout = (id) => { t.timeouts.delete(id); };
  /** 걸려 있는 시간 제한을 모두 실행(ms 기록을 돌려줌) */
  t.flush = () => {
    const all = [...t.timeouts.values()];
    t.timeouts.clear();
    all.forEach((x) => x.f());
    return all.map((x) => x.ms);
  };
  return t;
}
function setupRadio({ now = () => EPOCH_MS + 10_000, pub = PUB_X } = {}) {
  const audio = fakeAudio();
  let ctx = null;
  function AC() { ctx = fakeAudioContext(); return ctx; }
  const timers = fakeTimers();
  const radio = createMusicRadio({
    tracks: TRACKS,
    clock: { now },
    createAudio: () => audio,
    AudioContextCtor: AC,
    doc: undefined,
    timers,
  });
  radio.setClick(false); // 딸깍은 따로 시험(소리 버퍼 없이)
  if (pub) radio.setPublic(pub);
  return { radio, audio, ctx: () => ctx, timers };
}
const ramps = (ctx) => ctx.calls.filter((c) => c[0] === 'ramp');

describe('켜기: 소리가 실제로 나기 시작할 때 페이드 시작', () => {
  it('받는 동안은 음량 0, 페이드는 아직 시작 안 함 — 첫 로딩이 8초를 넘어도 갑자기 크지 않음', () => {
    const { radio, ctx } = setupRadio();
    radio.setMusic(true);
    ctx().currentTime = 12; // 12초째 아직 받는 중
    expect(ramps(ctx())).toEqual([]);
    expect(radio.stats().gain).toBe(0);
    expect(radio.stats().waitingToStart).toBe(true);
  });

  it("'playing' 순간부터 8초에 걸쳐 0 → 목표값", () => {
    const { radio, audio, ctx } = setupRadio();
    radio.setMusic(true);
    ctx().currentTime = 12;
    audio.startSounding();
    expect(ramps(ctx())).toEqual([['ramp', RADIO.musicGain, 12 + RADIO.fadeInSec]]);
    ctx().currentTime = 16;
    expect(radio.stats().gain).toBeCloseTo(RADIO.musicGain / 2, 6);
    expect(radio.stats().waitingToStart).toBe(false);
  });

  it('받는 중에 끄면 페이드 없이 멈추고, 늦게 온 playing은 소리를 올리지 않음', () => {
    const { radio, audio, ctx } = setupRadio();
    radio.setMusic(true);
    radio.setMusic(false);
    expect(audio.pauses).toBe(1);
    expect(radio.stats().gain).toBe(0);
    audio.startSounding(); // 이미 출발한 재생 요청이 늦게 도착
    expect(ramps(ctx())).toEqual([]);
  });

  it('잦아드는 중(아직 재생 중)에 다시 켜면 지금 음량에서 바로 올라감', () => {
    const { radio, audio, ctx } = setupRadio();
    radio.setMusic(true);
    audio.startSounding(); // t=0 → 8초에 0.5
    ctx().currentTime = 8;
    radio.setMusic(false); // 0.5 → 0, 3초
    ctx().currentTime = 9.5; // 절반 줄어 0.25
    radio.setMusic(true);
    const last = ramps(ctx()).at(-1);
    expect(last).toEqual(['ramp', RADIO.musicGain, 9.5 + RADIO.fadeInSec]);
    const lastSet = ctx().calls.filter((c) => c[0] === 'set').at(-1);
    expect(lastSet[1]).toBeCloseTo(RADIO.musicGain / 2, 6);
  });
});

describe('resync: 서버 시계가 새로 정해지면 바로 맞춤(계약 4절)', () => {
  it('어긋남 > 100 ms면 서버 시각의 곡 위치로 옮김, 100 ms 이하면 그대로', () => {
    let server = EPOCH_MS + 10_000;
    const { radio, audio } = setupRadio({ now: () => server });
    radio.setMusic(true);
    audio.startSounding();
    audio.currentTime = 10.0; // 계산값 10 000 ms와 같음
    const before = radio.stats().corrections;
    server += 100; // 시계 보정으로 100 ms 바뀜 → 보정 안 함
    radio.resync();
    expect(radio.stats().corrections).toBe(before);
    server += 1; // 101 ms → 보정
    radio.resync();
    expect(radio.stats().corrections).toBe(before + 1);
    expect(audio.currentTime * 1000).toBeGreaterThanOrEqual(10_101); // 서버 시각 기준 위치(+ 앞당김)
  });
});

// ── 계약 12절: 공용 채널은 room이 고른 곡 ──
describe('공용 채널(12절)', () => {
  it('켜면 room이 알린 곡의 지금 위치(서버 시각 − started_at)부터', () => {
    const { radio, audio } = setupRadio(); // 위치 10 000 ms
    radio.setMusic(true);
    expect(audio.src).toBe('x.mp3');
    expect(audio.loop).toBe(false); // 끝나면 room이 다음 곡을 고름
    expect(audio.currentTime * 1000).toBe(10_000);
    expect(radio.stats()).toMatchObject({ trackId: 'x', targetMs: 10_000 });
  });

  it('같은 서버 시각이면 두 사람의 위치가 같음', () => {
    const a = setupRadio();
    const b = setupRadio();
    a.radio.setMusic(true);
    b.radio.setMusic(true);
    expect(a.audio.currentTime).toBe(b.audio.currentTime);
  });

  it('곡 사이 쉼(시작 전)에는 소리 없이 기다렸다가 시작 시각에 처음부터', () => {
    const { radio, audio, timers } = setupRadio({ pub: { ...PUB_X, started_at_ms: EPOCH_MS + 12_000 } }); // 2초 뒤 시작
    radio.setMusic(true);
    expect(audio.plays).toBe(0);
    expect([...timers.timeouts.values()].map((t) => t.ms)).toEqual([2000]);
    expect(radio.stats().targetMs).toBe(-2000);
  });

  it('곡이 끝나면 멈추고, room이 알린 다음 곡(끝 + 3초)을 쉼 뒤에 8초 페이드 인으로', () => {
    let server = EPOCH_MS + 299_000;
    const { radio, audio, ctx, timers } = setupRadio({ now: () => server });
    radio.setMusic(true);
    audio.startSounding();
    server = EPOCH_MS + 300_000; // 끝
    audio.finish();
    expect(audio.plays).toBe(1); // 끝난 뒤 다시 틀지 않음(다음 곡을 기다림)
    radio.setPublic({ track_id: 'y', started_at_ms: EPOCH_MS + 303_000, duration_ms: 200_000 });
    expect([...timers.timeouts.values()].map((t) => t.ms)).toEqual([3000]); // 3초 쉼
    server = EPOCH_MS + 303_000;
    timers.flush();
    expect(audio.src).toBe('y.mp3');
    expect(audio.currentTime).toBe(0);
    ctx().currentTime = 400;
    audio.startSounding();
    expect(ramps(ctx()).at(-1)).toEqual(['ramp', RADIO.musicGain, 400 + RADIO.fadeInSec]);
  });

  it('재접속 welcome으로 같은 곡이 다시 와도 처음부터 다시 받지 않음(위치만 맞춤)', () => {
    const { radio, audio } = setupRadio();
    radio.setMusic(true);
    audio.startSounding();
    radio.setPublic({ ...PUB_X });
    expect(audio.plays).toBe(1);
  });

  it('모양이 틀린 music·목록에 없는 곡은 소리 없음', () => {
    const { radio, audio } = setupRadio({ pub: null });
    radio.setPublic({ track_id: 'x', started_at_ms: 'soon', duration_ms: 1 });
    radio.setMusic(true);
    expect(audio.plays).toBe(0);
    radio.setPublic({ track_id: 'nope', started_at_ms: EPOCH_MS, duration_ms: 300_000 });
    expect(audio.plays).toBe(0);
    expect(radio.stats().trackId).toBe(null);
  });
});

describe('채널 바꾸기 (#182)', () => {
  it('듣는 중에 다른 곡이 오면 3초에 걸쳐 잦아든 뒤 새 곡(갑작스러운 변화 없음)', () => {
    const { radio, audio, ctx, timers } = setupRadio();
    radio.setMusic(true);
    audio.startSounding();
    ctx().currentTime = 10; // 8초 페이드 끝
    radio.setPublic({ track_id: 'y', started_at_ms: EPOCH_MS, duration_ms: 200_000 });
    expect(ramps(ctx()).at(-1)).toEqual(['ramp', 0, 10 + RADIO.fadeOutSec]);
    expect(audio.src).toBe('x.mp3'); // 아직 바꾸지 않음
    expect(timers.flush()).toEqual([RADIO.fadeOutSec * 1000 + 100]);
    expect(audio.src).toBe('y.mp3');
    expect(audio.loop).toBe(false);
  });
});

// ── #180(Q111): 입장하면 공용 음악이 저절로 아주 천천히, 끄면 기억 ──
describe('입장 자동 켜기 (#180)', () => {
  it('저절로 켜질 때는 15~20초, 사람이 켤 때는 그대로 8초', () => {
    expect(RADIO.autoFadeInSec).toBeGreaterThanOrEqual(15);
    expect(RADIO.autoFadeInSec).toBeLessThanOrEqual(20);
    expect(fadePlan(true, 0, RADIO, RADIO.autoFadeInSec)).toEqual({ from: 0, to: RADIO.musicGain, durationSec: RADIO.autoFadeInSec });
    expect(fadePlan(true, 0)).toEqual({ from: 0, to: RADIO.musicGain, durationSec: RADIO.fadeInSec });
  });

  it("켜짐으로 기억돼 있으면 입장 때 켜지고, 곡을 받는 동안은 0 → 'playing'부터 autoFadeInSec에 걸쳐 커짐", () => {
    const { radio, audio, ctx } = setupRadio();
    radio.autoStart(true);
    expect(radio.music).toBe(true);
    ctx().currentTime = 5; // 받는 중
    expect(ramps(ctx())).toEqual([]);
    expect(radio.stats().gain).toBe(0);
    audio.startSounding();
    expect(ramps(ctx())).toEqual([['ramp', RADIO.musicGain, 5 + RADIO.autoFadeInSec]]);
    ctx().currentTime = 5 + RADIO.autoFadeInSec / 2;
    expect(radio.stats().gain).toBeCloseTo(RADIO.musicGain / 2, 6);
  });

  it('꺼짐으로 기억돼 있으면 입장해도 고요(받지도 않음)', () => {
    const { radio, audio } = setupRadio();
    radio.autoStart(false);
    expect(radio.music).toBe(false);
    expect(audio.plays).toBe(0);
  });

  it('곡을 아직 모르면 조용히 기다렸다가, room이 알리면 그때부터 천천히', () => {
    const { radio, audio, ctx } = setupRadio({ pub: null });
    radio.autoStart(true);
    expect(audio.plays).toBe(0);
    radio.setPublic(PUB_X);
    expect(audio.plays).toBe(1);
    ctx().currentTime = 3;
    audio.startSounding();
    expect(ramps(ctx())).toEqual([['ramp', RADIO.musicGain, 3 + RADIO.autoFadeInSec]]);
  });

  it('천천히는 처음 한 번만: 다음 곡은 예전처럼 8초', () => {
    let server = EPOCH_MS + 10_000;
    const { radio, audio, ctx, timers } = setupRadio({ now: () => server });
    radio.autoStart(true);
    audio.startSounding();
    server = EPOCH_MS + 303_000; // 곡 x 끝(300초) + 쉼 3초 지남
    radio.setPublic({ track_id: 'y', started_at_ms: EPOCH_MS + 303_000, duration_ms: 200_000 });
    timers.flush();
    ctx().currentTime = 400;
    audio.startSounding();
    expect(ramps(ctx()).at(-1)).toEqual(['ramp', RADIO.musicGain, 400 + RADIO.fadeInSec]);
  });

  it('입장 자동 켜기는 딸깍 소리 없이(사람이 누를 때만 딸깍)', () => {
    const audio = fakeAudio();
    let clicks = 0;
    function AC() {
      const c = fakeAudioContext();
      c.createBuffer = () => { clicks++; return { getChannelData: () => new Float32Array(1) }; };
      c.createBufferSource = () => ({ connect: (n) => n, start: () => {} });
      c.createBiquadFilter = () => ({ frequency: {}, connect: (n) => n });
      return c;
    }
    const radio = createMusicRadio({ tracks: TRACKS, clock: { now: () => EPOCH_MS + 10_000 }, createAudio: () => audio,
      AudioContextCtor: AC, doc: undefined, timers: fakeTimers() });
    radio.autoStart(true);
    expect(clicks).toBe(0);
    radio.setMusic(false);
    expect(clicks).toBe(1);
  });
});

describe('공용 음악 켜짐/꺼짐 기억 (#180)', () => {
  const mem = () => {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v) };
  };
  it('처음(저장 없음)은 켜짐 = 입장하면 저절로, 끄면 꺼짐으로 기억, 다시 켜면 켜짐', () => {
    const s = mem();
    expect(loadMusicEnabled(s)).toBe(true);
    saveMusicEnabled(s, false);
    expect(loadMusicEnabled(s)).toBe(false);
    saveMusicEnabled(s, true);
    expect(loadMusicEnabled(s)).toBe(true);
  });
  it('저장소를 못 쓰면 켜짐(이번만), 저장 실패는 조용히', () => {
    const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(loadMusicEnabled(broken)).toBe(true);
    expect(() => saveMusicEnabled(broken, false)).not.toThrow();
    expect(loadMusicEnabled(undefined)).toBe(true);
  });
  it('공용 음악 켜고 끄기는 라디오 버튼 하나(설정의 같은 칸은 뺌, #169)', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).not.toContain('radio-music-on');
    expect(html).toContain('<button id="radio-music"');
  });
});
describe('라디오 버튼·설정의 켜고 끄기 규칙 (#180, 화면 radio-ui.js가 씀)', () => {
  const mem = () => {
    const m = new Map();
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
  };
  const fakeRadio = () => {
    const r = { music: false, calls: [] };
    r.autoStart = (on) => { r.calls.push(['auto', on]); if (on) r.music = true; };
    r.setMusic = (on) => { r.calls.push(['set', on]); r.music = on; };
    return r;
  };

  it('처음 접속: 입장하면 저절로 켜짐', () => {
    const radio = fakeRadio();
    const p = createMusicPreference({ storage: mem(), radio });
    expect(p.shown()).toBe(true);
    p.autoStart();
    expect(radio.calls).toEqual([['auto', true]]);
  });

  it('입장 뒤 라디오에서 끄면 바로 꺼지고 기억 → 다음 접속은 입장해도 고요', () => {
    const storage = mem();
    const first = fakeRadio();
    const p1 = createMusicPreference({ storage, radio: first });
    p1.autoStart();
    p1.set(false);
    expect(first.calls.at(-1)).toEqual(['set', false]);
    // 다음 접속(같은 브라우저 저장소)
    const next = fakeRadio();
    const p2 = createMusicPreference({ storage, radio: next });
    expect(p2.shown()).toBe(false);
    p2.autoStart();
    expect(next.calls).toEqual([['auto', false]]);
    expect(next.music).toBe(false);
  });

  it('다시 켜면 켜짐으로 기억', () => {
    const storage = mem();
    const p = createMusicPreference({ storage, radio: fakeRadio() });
    p.autoStart();
    p.set(false);
    p.set(true);
    const again = fakeRadio();
    createMusicPreference({ storage, radio: again }).autoStart();
    expect(again.calls).toEqual([['auto', true]]);
  });

  it('입장 전에 설정에서 끄면 저장만(소리 장치를 건드리지 않음)', () => {
    const storage = mem();
    const radio = fakeRadio();
    const p = createMusicPreference({ storage, radio });
    p.set(false);
    expect(radio.calls).toEqual([]);
    expect(p.shown()).toBe(false);
    p.autoStart();
    expect(radio.calls).toEqual([['auto', false]]);
  });

  it('입장 뒤 설정 체크에 보이는 값 = 지금 상태', () => {
    const radio = fakeRadio();
    const p = createMusicPreference({ storage: mem(), radio });
    p.autoStart();
    expect(p.shown()).toBe(true);
    p.set(false);
    expect(p.shown()).toBe(false);
  });

});
describe('#202 ⑤ 노래 기본 음량', () => {
  it('예전 0.5의 약 1.5배(사람 11/21 밤)', () => {
    expect(RADIO.musicGain).toBeCloseTo(0.5 * 1.5, 9);
  });
});

it('끄고 잦아드는 중 곡이 끝나도 자동으로 다시 켜지지 않음', () => {
  const { radio, audio } = setupRadio();
  radio.setMusic(true); audio.startSounding();
  radio.setMusic(false); audio.finish();
  expect(radio.music).toBe(false);
  expect(audio.plays).toBe(1);
});
