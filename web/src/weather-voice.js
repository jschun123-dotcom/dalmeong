// 달 라디오 우주 날씨 예보 방송(#87, 결정 011·014·017). 모델 예보를 차분한 목소리로 짧게 한 번.
// - 3시간마다 새 예보(issued_at·target_start가 바뀜)가 나오면 한 번만 읽는다. 같은 예보는 다시 읽지 않음.
// - 예보가 정상(status ok, 형식 맞음)일 때만. 만료·입력 부족·모델 없음·응답 없음이면 말하지 않음(지어내지 않음).
// - 문장은 날씨처럼 짧게. 의학적 효과·몸 상태 표현은 쓰지 않는다(이슈 #87 "이번에 안 하는 것").
// - 목소리: 브라우저 음성(Web Speech, ko-KR)을 먼저 — 느리게(rate 0.85), 조금 낮게, 배경음 위에 작게(volume 0.5).
// 계산(문장·한 번만)은 순수 함수, speechSynthesis는 createWeatherVoice에 바꿔 끼울 수 있게 넣는다.
import { fakeForecast, kpToStage, readForecast } from './forecast.js';
import { MOOD_KP } from './space-weather-geo.js';

export const VOICE = {
  lang: 'ko-KR',
  rate: 0.85, // 느린 말
  pitch: 0.95,
  volume: 0.35, // 배경음(음악·파도) 위에 작게 — #202 ⑤(사람 11/21 밤 '약 0.7배'): 0.5 → 0.35
  delayMs: 4000, // 새 예보를 안 뒤 잠깐 쉬었다가(갑작스럽지 않게)
};

/** 오로라 단계(계약 5절 0~4) → 날씨 문장의 세 단계. 경계 4.00·5.00은 계약 12절 [추론]과 같음(사람 확인 중, #98) */
export function calmStage(kp) {
  const s = kpToStage(kp);
  if (s === null) return null;
  return s <= 1 ? 'calm' : s === 2 ? 'active' : 'storm';
}

const SENTENCE = {
  calm: '지구 자기장은 잔잔하겠습니다.',
  active: '지구 자기장이 조금 일렁이겠습니다. 오로라가 조금 밝아질 수 있습니다.',
  storm: '지구 자기장에 폭풍이 예보되었습니다. 오로라가 넓게 퍼질 수 있습니다.',
};

/** 읽을 예보 하나: 정상 예보면 { key, text }, 아니면 null */
export function broadcastFor(res) {
  if (!res || typeof res !== 'object' || res.status !== 'ok') return null;
  const f = readForecast(res.forecast);
  const stage = f && calmStage(res.forecast.kp);
  if (!stage) return null;
  const { target_start: start, issued_at: issued } = res.forecast;
  // #181(사람 11/23): 시각은 화면 글자에 있으니 말로 읽지 않음 — 단계마다 문장 하나(AI 음성 파일 3개)
  const text = `우주 날씨입니다. ${SENTENCE[stage]}`;
  return { key: `${issued}|${start}|${stage}`, text, stage }; // 단계가 바뀌면(#312 ⑨ 고정 단계를 바꿈) 다시 읽음
}

/**
 * #312 ⑨ 방송할 예보: 단계를 고정했으면(주소 ?sea=calm|active|storm·설정 '우주 날씨 보기') 그 단계의 대표 Kp(바다·오로라와 같은
 * MOOD_KP)로 만든 예보, 아니면 실제 예보 그대로. 예전에는 단계를 고정해도 실제 예보(잔잔)를 읽었음
 */
export function voiceForecast(res, fixed, now = new Date()) {
  if (!fixed || !Object.hasOwn(MOOD_KP, fixed)) return res;
  return fakeForecast({ status: 'ok', kp: MOOD_KP[fixed], now });
}

/** 미리 만든 AI 음성 파일 주소(#181): 단계마다 하나 `${base}<calm|active|storm>.mp3`. 정상 예보가 아니면 null */
export function voiceFileFor(res, base = '/voice/') {
  const b = broadcastFor(res);
  return b ? `${base}${b.stage}.mp3` : null;
}

/**
 * AI 음성 파일 재생기(#181): 받기·디코딩은 기다리는 동안 방송이 꺼지거나 새 방송이 시작될 수 있다(Codex 5f12461 지적 1).
 * play(url, isCurrent)는 실제 재생 직전에 isCurrent()를 다시 확인 — 무효면 이전 음성을 멈추지도, 새로 틀지도 않고 false.
 * @param getAudio () => { context(): AudioContext, input(name): AudioNode } | null (소리 장치가 아직 없으면 null → false)
 */
export function createVoiceFilePlayer({ getAudio, fetchFn = (u) => fetch(u), volume = VOICE.volume }) {
  const buffers = new Map();
  let src = null;
  function stop() {
    try { src?.stop(); } catch { /* 이미 끝남 */ }
    src = null;
  }
  async function play(url, isCurrent = () => true) {
    const audio = getAudio();
    const ctx = audio?.context?.();
    if (!ctx) return false;
    try {
      if (!buffers.has(url)) {
        const r = await fetchFn(url);
        if (!r.ok) return false;
        buffers.set(url, await ctx.decodeAudioData(await r.arrayBuffer()));
      }
      if (!isCurrent()) return false; // 기다리는 동안 꺼졌거나 새 방송 — 늦게 끝난 요청이 새 방송을 끊지 않게
      stop();
      const s = ctx.createBufferSource();
      s.buffer = buffers.get(url);
      const g = ctx.createGain();
      g.gain.value = volume; // 브라우저 음성과 같은 크기(배경음 위에 작게)
      s.connect(g).connect(audio.input('music'));
      s.start();
      src = s;
      return true;
    } catch {
      return false;
    }
  }
  return { play, stop };
}

/** 의학적 효과·몸 상태 표현(쓰지 않음). 문장 시험에 쓴다 */
export const FORBIDDEN_WORDS = ['건강', '치유', '치료', '증상', '두통', '불면', '수면', '숙면', '효과', '통증', '스트레스', '심신', '몸', '마음'];

const ON_KEY = 'dalmeong.weatherVoice';
export function loadVoiceOn(storage) {
  try {
    return storage?.getItem(ON_KEY) !== '0'; // 기본 켜짐(끌 수 있음)
  } catch {
    return true;
  }
}
export function saveVoiceOn(storage, on) {
  try {
    storage?.setItem(ON_KEY, on ? '1' : '0');
  } catch {
    /* 저장 못 하면 이번만 */
  }
}

/**
 * 방송기. onForecast(res)를 예보를 받을 때마다(1분마다) 부른다. 아직 안 읽은 예보면 delayMs 뒤 한 번 읽는다.
 * 켜져 있고 입장한 뒤에만 말한다 — 입장하면 지금 예보를 한 번, 그 뒤로는 3시간마다 새 예보에 한 번.
 * 껐다 켜도 이미 읽은 예보는 다시 읽지 않음. testSpeak()는 '들어 보기'용.
 * @param synth speechSynthesis와 같은 모양({ speak, cancel, getVoices }), Utter = SpeechSynthesisUtterance
 */
export function createWeatherVoice({
  synth = typeof window !== 'undefined' ? window.speechSynthesis : undefined,
  Utter = typeof window !== 'undefined' ? window.SpeechSynthesisUtterance : undefined,
  isEntered = () => true,
  on = true,
  timers = globalThis,
  master = () => 1, // #169: 설정 '전체 음량'의 음량 배율(0~1) — 전체 음량이 예보 목소리에도 걸리게
  playFile = null, // #181: (url, isCurrent) => Promise<boolean> 미리 만든 AI 음성을 달 라디오 버스로. 실패·false면 브라우저 음성
  stopFile = () => {}, // 끌 때·새로 말할 때 틀던 파일 멈춤
  voiceBase = '/voice/',
} = {}) {
  let enabled = on;
  let lastKey = null;
  let pending = 0;
  let spoken = 0;
  let lastText = '';
  let lastSource = null; // 'file' | 'browser'
  let playing = 0; // 겹치지 않게: 새로 말하면 이전 파일 결과는 무시

  function pickVoice() {
    const voices = synth?.getVoices?.() ?? [];
    const ko = voices.filter((v) => (v.lang || '').toLowerCase().startsWith('ko'));
    // Edge의 자연 음성(이름에 Natural·Online) → Chrome의 Google 음성 → 그 밖(Windows 기본 Heami는 기계음이 강함)
    return ko.find((v) => /natural|online/i.test(v.name)) ?? ko.find((v) => /google/i.test(v.name)) ?? ko[0] ?? null;
  }

  function sayBrowser(text) {
    if (!synth || !Utter) return false;
    const u = new Utter(text);
    u.lang = VOICE.lang;
    u.rate = VOICE.rate;
    u.pitch = VOICE.pitch;
    u.volume = VOICE.volume * Math.min(1, Math.max(0, Number(master()) || 0));
    const v = pickVoice();
    if (v) u.voice = v;
    synth.cancel(); // 겹치지 않게
    synth.speak(u);
    spoken += 1;
    lastText = text;
    lastSource = 'browser';
    return true;
  }

  /** 파일이 있으면 파일(AI 음성), 없거나 못 틀면 같은 문장을 브라우저 음성으로 */
  function say(text, file) {
    if (!playFile || !file) return sayBrowser(text);
    const id = ++playing;
    synth?.cancel?.();
    stopFile();
    const fallback = () => { if (id === playing) sayBrowser(text); };
    Promise.resolve().then(() => playFile(file, () => id === playing)).then((ok) => {
      if (id !== playing) return;
      if (ok) { spoken += 1; lastText = text; lastSource = 'file'; } else fallback();
    }, fallback);
    return true;
  }

  return {
    onForecast(res) {
      const b = broadcastFor(res);
      if (!b || b.key === lastKey) return false;
      if (!enabled || !isEntered()) return false; // 입장 뒤·켠 뒤 다음 확인(1분마다)에 지금 예보를 한 번
      lastKey = b.key; // 이 예보는 읽음 → 다음은 3시간 뒤 새 예보
      timers.clearTimeout(pending);
      pending = timers.setTimeout(() => {
        if (enabled && isEntered()) say(b.text, voiceFileFor(res, voiceBase));
      }, VOICE.delayMs);
      return true;
    },
    setOn(v) {
      enabled = v;
      if (!v) {
        timers.clearTimeout(pending);
        playing += 1;
        stopFile();
        synth?.cancel?.();
      }
    },
    get on() { return enabled; },
    /** '들어 보기': 지금 예보(없으면 보기 문장)를 바로 한 번 */
    testSpeak(res) {
      const b = broadcastFor(res);
      if (b) return say(b.text, voiceFileFor(res, voiceBase));
      return say(`우주 날씨입니다. ${SENTENCE.calm}`, `${voiceBase}calm.mp3`);
    },
    stats: () => ({ on: enabled, lastKey, spoken, lastText, lastSource, voice: pickVoice()?.name ?? null, supported: !!(synth && Utter) }),
  };
}
