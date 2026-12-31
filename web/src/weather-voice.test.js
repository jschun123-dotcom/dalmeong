// 우주 날씨 예보 방송(#87) 계약: 정상 예보만, 새 예보에 한 번, 끌 수 있음, 의학적 표현 없음, 느리고 작게.
import { describe, expect, it } from 'vitest';
import { fakeForecast } from './forecast.js';
import {
  FORBIDDEN_WORDS, VOICE, broadcastFor, calmStage, createVoiceFilePlayer, createWeatherVoice, loadVoiceOn, saveVoiceOn, voiceFileFor, voiceForecast,
} from './weather-voice.js';

const NOW = new Date('2026-11-24T06:12:00Z');
const ok = (kp, now = NOW) => fakeForecast({ status: 'ok', kp, now });

describe('문장', () => {
  it('단계: 3.99 잔잔 / 4.00 활동 / 4.99 활동 / 5.00 폭풍 (오로라 단계 경계와 같음)', () => {
    expect(calmStage(3.99)).toBe('calm');
    expect(calmStage(4)).toBe('active');
    expect(calmStage(4.99)).toBe('active');
    expect(calmStage(5)).toBe('storm');
    expect(calmStage(null)).toBe(null);
  });
  it('정상 예보 → "우주 날씨입니다. (단계 문장)" — 시각은 읽지 않음(#181, 화면 글자에 있음)', () => {
    const b = broadcastFor(ok(2.1));
    expect(b.stage).toBe('calm');
    expect(b.text).toBe('우주 날씨입니다. 지구 자기장은 잔잔하겠습니다.');
    expect(broadcastFor(ok(4.5)).text).toBe('우주 날씨입니다. 지구 자기장이 조금 일렁이겠습니다. 오로라가 조금 밝아질 수 있습니다.');
    expect(broadcastFor(ok(6)).text).toBe('우주 날씨입니다. 지구 자기장에 폭풍이 예보되었습니다. 오로라가 넓게 퍼질 수 있습니다.');
  });
  it('대상 시각이 달라도 같은 단계면 같은 문장(시·분·오전·오후 글자 없음)', () => {
    const r = ok(2.1);
    const later = { ...r, forecast: { ...r.forecast, target_start: '2026-11-24T09:00:00Z', target_end: '2026-11-24T12:00:00Z' } };
    expect(broadcastFor(later).text).toBe(broadcastFor(r).text);
    expect(broadcastFor(r).text).not.toMatch(/[0-9]|시|오전|오후|자정|정오/);
  });
  it('세 단계 모두 의학적 효과·몸 상태 표현이 없음', () => {
    for (const kp of [1, 4.5, 6]) {
      const t = broadcastFor(ok(kp)).text;
      for (const w of FORBIDDEN_WORDS) expect(t).not.toContain(w);
    }
  });
  it('정상이 아니면 말하지 않음(지어내지 않음)', () => {
    for (const status of ['issuing', 'input_missing', 'expired', 'no_model']) {
      expect(broadcastFor(fakeForecast({ status, kp: 3, now: NOW }))).toBe(null);
    }
    expect(broadcastFor(null)).toBe(null);
    expect(broadcastFor({ status: 'ok', forecast: { kp: 'x' } })).toBe(null);
  });
});

// 가짜 speechSynthesis와 타이머
function setup({ entered = true, on = true, master } = {}) {
  const said = [];
  let cancels = 0;
  const synth = {
    speak: (u) => said.push(u),
    cancel: () => { cancels += 1; },
    getVoices: () => [
      { name: 'Microsoft Heami - Korean', lang: 'ko-KR' },
      { name: 'Microsoft SunHi Online (Natural) - Korean', lang: 'ko-KR' },
      { name: 'Google US English', lang: 'en-US' },
    ],
  };
  function Utter(text) { this.text = text; }
  const timers = { q: [], setTimeout(f, ms) { timers.q.push({ f, ms }); return timers.q.length; }, clearTimeout(id) { if (timers.q[id - 1]) timers.q[id - 1].f = null; } };
  const run = () => { const q = timers.q; timers.q = []; q.forEach((t) => t.f?.()); };
  const state = { entered };
  const wv = createWeatherVoice({ synth, Utter, isEntered: () => state.entered, on, timers, master });
  return { wv, said, run, timers, state, cancels: () => cancels };
}

describe('방송', () => {
  it('새 예보: 잠깐 쉬었다가 한 번, 느리고 작게, 자연스러운 한국어 음성', () => {
    const { wv, said, run, timers } = setup();
    expect(wv.onForecast(ok(2))).toBe(true);
    expect(said).toHaveLength(0);
    expect(timers.q[0].ms).toBe(VOICE.delayMs);
    run();
    expect(said).toHaveLength(1);
    expect(said[0]).toMatchObject({ lang: 'ko-KR', rate: VOICE.rate, volume: VOICE.volume });
    expect(said[0].rate).toBeLessThan(1);
    expect(said[0].volume).toBeLessThanOrEqual(0.5);
    expect(said[0].voice.name).toMatch(/Natural/);
  });
  it('전체 음량이 목소리에도 걸림(#169): 배율 0.25 → 0.25배, 0 → 무음, 범위 밖은 자름', () => {
    for (const [m, want] of [[0.25, VOICE.volume * 0.25], [0, 0], [2, VOICE.volume]]) {
      const { wv, said, run } = setup({ master: () => m });
      wv.onForecast(ok(2));
      run();
      expect(said[0].volume).toBeCloseTo(want, 9);
    }
  });
  it('같은 예보는 1분마다 다시 받아도 한 번만, 3시간 뒤 새 예보에 또 한 번', () => {
    const { wv, said, run } = setup();
    wv.onForecast(ok(2));
    run();
    for (let i = 0; i < 5; i++) { wv.onForecast(ok(2)); run(); }
    expect(said).toHaveLength(1);
    wv.onForecast(ok(2, new Date('2026-11-24T09:12:00Z')));
    run();
    expect(said).toHaveLength(2);
  });
  it('끄면 말하지 않고, 읽던 것도 멈춤', () => {
    const { wv, said, run, cancels } = setup();
    wv.onForecast(ok(2));
    wv.setOn(false);
    run();
    expect(said).toHaveLength(0);
    expect(cancels()).toBeGreaterThan(0);
    expect(wv.onForecast(ok(2))).toBe(false);
  });
  it('입장 전에 받은 예보는 입장한 뒤 다음 확인에 한 번', () => {
    const { wv, said, run, state } = setup({ entered: false });
    expect(wv.onForecast(ok(2))).toBe(false);
    state.entered = true;
    wv.onForecast(ok(2));
    run();
    expect(said).toHaveLength(1);
  });
  it('자연 음성이 없으면 Google 한국어 음성, 그것도 없으면 아무 한국어 음성', () => {
    const said = [];
    const mk = (voices) => createWeatherVoice({
      synth: { speak: (u) => said.push(u), cancel() {}, getVoices: () => voices },
      Utter: function U(t) { this.text = t; },
    });
    mk([{ name: 'Microsoft Heami', lang: 'ko-KR' }, { name: 'Google 한국의', lang: 'ko-KR' }]).testSpeak(null);
    mk([{ name: 'Microsoft Heami', lang: 'ko-KR' }, { name: 'Google US English', lang: 'en-US' }]).testSpeak(null);
    expect(said.map((u) => u.voice.name)).toEqual(['Google 한국의', 'Microsoft Heami']);
  });

  it("'들어 보기'는 바로 한 번(예보가 없어도 보기 문장)", () => {
    const { wv, said } = setup();
    expect(wv.testSpeak(null)).toBe(true);
    expect(said[0].text).toContain('우주 날씨입니다');
  });
  it('브라우저 음성이 없으면 조용히(오류 없음)', () => {
    const wv = createWeatherVoice({ synth: undefined, Utter: undefined, timers: { setTimeout: (f) => { f(); return 1; }, clearTimeout() {} } });
    expect(() => wv.onForecast(ok(2))).not.toThrow();
    expect(wv.stats().supported).toBe(false);
  });
});

describe('설정 저장', () => {
  it('기본 켜짐, 끄면 저장, 저장소가 깨져도 켜짐', () => {
    const m = new Map();
    const s = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
    expect(loadVoiceOn(s)).toBe(true);
    saveVoiceOn(s, false);
    expect(loadVoiceOn(s)).toBe(false);
    expect(loadVoiceOn({ getItem: () => { throw new Error('x'); } })).toBe(true);
  });
});


// #181 미리 만든 AI 음성 파일: 단계마다 하나(3개), 없거나 못 틀면 같은 문장을 브라우저 음성으로
describe('AI 음성 파일 (#181)', () => {
  const withBlock = (kp, startIso, hours = 3) => {
    const r = ok(kp);
    const s = Date.parse(startIso);
    return { ...r, forecast: { ...r.forecast, target_start: startIso, target_end: new Date(s + hours * 3_600_000).toISOString() } };
  };
  it('단계마다 파일 하나: 잔잔 → /voice/calm.mp3, 활동 → active.mp3, 폭풍 → storm.mp3 (시각과 상관없음)', () => {
    expect(voiceFileFor(withBlock(2, '2026-11-24T06:00:00Z'))).toBe('/voice/calm.mp3');
    expect(voiceFileFor(withBlock(2, '2026-11-24T06:30:00Z', 2))).toBe('/voice/calm.mp3');
    expect(voiceFileFor(withBlock(4.5, '2026-11-24T03:00:00Z'))).toBe('/voice/active.mp3');
    expect(voiceFileFor(withBlock(6, '2026-11-24T15:00:00Z'))).toBe('/voice/storm.mp3');
  });
  it('정상 아닌 예보 → null(말하지 않음)', () => {
    expect(voiceFileFor(fakeForecast({ status: 'expired', kp: 2, now: NOW }))).toBeNull();
    expect(voiceFileFor(null)).toBeNull();
  });
  it('저장소의 음성 파일은 단계 이름 3개 중 하나(calm|active|storm.mp3), 하위 폴더 없음 — 빠진 파일은 브라우저 음성', async () => {
    const { readdirSync, existsSync } = await import('node:fs');
    const root = new URL('../public/voice/', import.meta.url);
    const names = existsSync(root) ? readdirSync(root, { recursive: true }).map((n) => String(n).split(String.fromCharCode(92)).join('/')).filter((n) => n.endsWith('.mp3')) : [];
    for (const n of names) expect(n).toMatch(/^(calm|active|storm)\.mp3$/);
  });
  const fakeSynth = () => {
    const said = [];
    return { said, synth: { speak: (u) => said.push(u.text), cancel() {}, getVoices: () => [] }, Utter: function (t) { this.text = t; } };
  };
  const flush = () => new Promise((r) => setTimeout(r, 0));
  it('파일을 틀면 브라우저 음성은 말하지 않음', async () => {
    const f = fakeSynth();
    const played = [];
    const v = createWeatherVoice({ ...f, playFile: async (u) => { played.push(u); return true; } });
    v.testSpeak(withBlock(2, '2026-11-24T06:00:00Z'));
    await flush();
    expect(played).toEqual(['/voice/calm.mp3']);
    expect(f.said).toEqual([]);
    expect(v.stats().lastSource).toBe('file');
  });
  it('파일을 못 틀면(false·오류) 같은 문장을 브라우저 음성으로', async () => {
    for (const playFile of [async () => false, async () => { throw new Error('404'); }]) {
      const f = fakeSynth();
      const v = createWeatherVoice({ ...f, playFile });
      const res = withBlock(6, '2026-11-24T06:00:00Z');
      v.testSpeak(res);
      await flush();
      expect(f.said).toEqual([broadcastFor(res).text]);
      expect(v.stats().lastSource).toBe('browser');
    }
  });
  it('끄면 틀던 파일을 멈춤', () => {
    let stopped = 0;
    const v = createWeatherVoice({ ...fakeSynth(), playFile: async () => true, stopFile: () => { stopped += 1; } });
    v.setOn(false);
    expect(stopped).toBe(1);
  });

  // 늦게 끝나는 파일 받기: 주소마다 직접 끝내는 가짜 fetch + 시작·멈춤을 적는 가짜 소리 장치
  const slowAudio = () => {
    const started = [];
    const stopped = [];
    const waits = new Map();
    const fetchFn = (url) => new Promise((resolve) => waits.set(url, () => resolve({ ok: true, arrayBuffer: async () => url })));
    const ctx = {
      decodeAudioData: async (buf) => ({ url: buf }),
      createGain: () => ({ gain: { value: 0 }, connect: () => ({}) }),
      createBufferSource() {
        const src = { buffer: null, connect: (g) => g, start: () => started.push(src.buffer.url), stop: () => stopped.push(src.buffer.url) };
        return src;
      },
    };
    const audio = { context: () => ctx, input: () => ({}) };
    return { started, stopped, finish: (url) => waits.get(url)(), player: createVoiceFilePlayer({ getAudio: () => audio, fetchFn }) };
  };
  it('파일을 받는 동안 방송을 끄면 받은 뒤에도 틀지 않음(브라우저 음성도 없음)', async () => {
    const a = slowAudio();
    const f = fakeSynth();
    const v = createWeatherVoice({ ...f, playFile: a.player.play, stopFile: a.player.stop });
    v.testSpeak(withBlock(2, '2026-11-24T06:00:00Z'));
    await flush();
    v.setOn(false);
    a.finish('/voice/calm.mp3');
    await flush();
    expect(a.started).toEqual([]);
    expect(f.said).toEqual([]);
  });
  it('이전 방송 파일이 늦게 받아져도 새 방송을 끊지 않고 이전 것은 틀지 않음', async () => {
    const a = slowAudio();
    const f = fakeSynth();
    const v = createWeatherVoice({ ...f, playFile: a.player.play, stopFile: a.player.stop });
    v.testSpeak(withBlock(2, '2026-11-24T06:00:00Z')); // 잔잔 — 받는 중
    await flush();
    v.testSpeak(withBlock(6, '2026-11-24T09:00:00Z')); // 폭풍 — 새 방송
    await flush();
    a.finish('/voice/storm.mp3');
    await flush();
    expect(a.started).toEqual(['/voice/storm.mp3']);
    a.finish('/voice/calm.mp3'); // 이전 요청이 늦게 끝남
    await flush();
    expect(a.started).toEqual(['/voice/storm.mp3']);
    expect(a.stopped).toEqual([]);
    expect(f.said).toEqual([]);
    expect(v.stats().lastSource).toBe('file');
  });
});

describe('#312 ⑨ 단계를 고정하면(?sea=) 방송도 그 단계', () => {
  it('실제 예보가 잔잔이어도 고정한 단계의 문장·음성 파일', () => {
    const live = ok(2.1);
    for (const stage of ['calm', 'active', 'storm']) {
      expect(broadcastFor(voiceForecast(live, stage, NOW)).stage).toBe(stage);
      expect(voiceFileFor(voiceForecast(live, stage, NOW), '/v/')).toBe(`/v/${stage}.mp3`);
    }
  });
  it('고정하지 않으면 실제 예보 그대로, 모르는 값도 그대로', () => {
    const live = ok(2.1);
    expect(voiceForecast(live, null, NOW)).toBe(live);
    expect(voiceForecast(live, 'huge', NOW)).toBe(live);
  });
  it('실제 예보를 못 받았어도 고정 단계는 방송', () => {
    expect(broadcastFor(voiceForecast(null, 'storm', NOW)).stage).toBe('storm');
  });
  it('같은 3시간 안에서 단계를 바꾸면 다시 읽음(읽은 표시가 단계마다 다름)', () => {
    expect(broadcastFor(voiceForecast(null, 'active', NOW)).key).not.toBe(broadcastFor(voiceForecast(null, 'storm', NOW)).key);
  });
});
