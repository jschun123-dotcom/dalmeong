// 헬멧 안 소리(#70 ②): 음악·파도(외부 마이크)·표정 소리를 한 AudioContext의 '헬멧 버스'로 모은다.
//   채널 음량(volume.js) → 고음 살짝 줄임(하이 셸프 + 부드러운 저역 필터) → 가까운 잔향(헬멧 안, 0.3초 안에 사라짐) → 스피커
//   + 아주 작은 숨소리: 10초에 한 번(결정 011, 분당 6회) 들숨·날숨, 사이사이는 완전히 조용함(계속되는 잡음 없음).
// 숫자·곡선은 순수 함수로 두고 테스트한다. 브라우저 부분(getHelmetAudio)은 처음 쓸 때 만든다(사용자 클릭 안에서).
import { settingsStorage } from './settings-store.js'; // #169 내 설정 기억하기
import { channelGain, loadVolumes, sliderToGain } from './volume.js';

export const HELMET = {
  shelfHz: 3000, // 이 위를
  shelfDb: -6, // 살짝 줄임(헬멧·통신기 너머 소리처럼, 날카롭지 않게)
  lowpassHz: 9000,
  reverbSec: 0.3, // 잔향 길이: 좁은 헬멧 안(−60 dB까지)
  wet: 0.16, // 잔향 섞는 양
  breath: {
    periodSec: 10, // 결정 011: 분당 6회
    gain: 0.035, // 전체 음량 1일 때. 아주 작게
    fadeInSec: 8, // 처음 켤 때 서서히(결정 008)
    centerHz: 480, // 숨 '하' 소리 대역
  },
};

/** 시드 고정 난수(같은 시드 = 같은 잔향) */
function rng(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

/**
 * 가까운 잔향 응답(스테레오). 노이즈 × 지수 감쇠, 끝에서 −60 dB. 첫 샘플은 0(직접음은 따로 섞음)
 * @returns {{ left: Float32Array, right: Float32Array }}
 */
export function helmetImpulse(sampleRate, seconds = HELMET.reverbSec, seed = 7) {
  const len = Math.max(2, Math.round(sampleRate * seconds));
  const tau = seconds / Math.log(1000); // e^(−seconds/τ) = 1/1000 → −60 dB
  const r = rng(seed);
  const left = new Float32Array(len);
  const right = new Float32Array(len);
  for (let i = 1; i < len; i++) {
    const env = Math.exp(-i / sampleRate / tau);
    left[i] = (r() * 2 - 1) * env;
    right[i] = (r() * 2 - 1) * env;
  }
  return { left, right };
}

/**
 * 숨 한 주기 안의 세기(0~1). 들숨(약하게) → 잠깐 멈춤 → 날숨(조금 더) → 조용함. 경계에서 0이라 이어 붙여도 매끄럽다
 * @param {number} tSec 아무 시각(주기로 반복)
 */
export function breathLevel(tSec, periodSec = HELMET.breath.periodSec) {
  const u = (((tSec % periodSec) + periodSec) % periodSec) / periodSec; // 0~1
  const bump = (a, b, peak) => (u <= a || u >= b ? 0 : peak * Math.sin((Math.PI * (u - a)) / (b - a)) ** 2);
  return bump(0.0, 0.32, 0.55) + bump(0.38, 0.8, 1.0);
}

/**
 * 숨 주기의 박자(소리·김 서림 공용, Codex 검토 0f9c939). 숨소리는 originSec에서 시작해 strideSec마다 한 주기씩 예약한다.
 * 탭이 숨어 예약이 늦어도 '지금'이 아니라 다음 박자에 다시 시작해 위상을 잃지 않는다.
 */
export function nextBreathStart(nowSec, originSec, strideSec) {
  if (nowSec <= originSec) return originSec;
  return originSec + Math.ceil((nowSec - originSec) / strideSec) * strideSec;
}

/**
 * 공통 숨 시계(결정 017 Q76)로 다음 숨 시작(소리 시계 초). 지금 소리 시계 nowSec에 공통 숨 시각이 sharedSec이면
 * 그 주기의 시작은 nowSec − sharedSec. afterSec 이상이 될 때까지 한 주기씩 더한다.
 */
export function nextSharedBreathStart(nowSec, sharedSec, afterSec, periodSec = HELMET.breath.periodSec) {
  const start = nowSec - sharedSec;
  if (start >= afterSec) return start;
  return start + Math.ceil((afterSec - start) / periodSec) * periodSec;
}

/** 소리 시계(nowSec)에서 숨 주기 안의 시각(0~strideSec) — 김 서림이 breathLevel에 넣는 값 */
export function breathClock(nowSec, originSec, strideSec) {
  const d = nowSec - originSec;
  return ((d % strideSec) + strideSec) % strideSec;
}

/** 한 주기를 n점으로 나눈 곡선(Web Audio setValueCurveAtTime용) */
export function breathCurve(n = 128, periodSec = HELMET.breath.periodSec, gain = 1) {
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) c[i] = gain * breathLevel((i / (n - 1)) * periodSec, periodSec);
  return c;
}

/** 숨소리의 실제 음량: 전체 음량을 따르고, 끄면 0 */
export function breathGain(vol, on, cfg = HELMET.breath) {
  return on ? sliderToGain(vol.master) * cfg.gain : 0;
}

const BREATH_KEY = 'dalmeong.breath';
export function loadBreathEnabled(storage) {
  try {
    return storage?.getItem(BREATH_KEY) !== '0';
  } catch {
    return true;
  }
}
export function saveBreathEnabled(storage, on) {
  try {
    storage?.setItem(BREATH_KEY, on ? '1' : '0');
  } catch {
    /* 저장 못 하면 이번만 */
  }
}

/**
 * 소리 장치를 만들기 전에 설정 화면에서 바꾼 값(메모리). 저장소가 막힌 브라우저에서도 그 값으로 시작하게(Codex 검토 82b7134).
 */
const remembered = { vol: null, breathOn: null };

/** 설정 화면이 바꾼 값을 기억(저장과 별개) */
export function rememberSettings({ vol, breathOn } = {}, memory = remembered) {
  if (vol) memory.vol = { ...vol };
  if (typeof breathOn === 'boolean') memory.breathOn = breathOn;
}

/** 소리 장치가 시작할 값: 이번에 화면에서 바꾼 값이 먼저, 없으면 저장된 값, 그것도 없으면 기본 */
export function startSettings(storage, memory = remembered) {
  return {
    vol: memory.vol ? { ...memory.vol } : loadVolumes(storage),
    breathOn: memory.breathOn ?? loadBreathEnabled(storage),
  };
}

const BREATH_STRIDE = HELMET.breath.periodSec + 0.001; // 숨 한 주기 + 곡선 사이 1 ms

// ── 브라우저 부분 ──
let shared = null;

/** 이미 만들어졌으면 그것, 아니면 null(만들지 않음: 클릭 전에는 소리 장치를 열지 않는다) */
export function peekHelmetAudio() {
  return shared;
}

/** 헬멧 버스(앱 전체에 하나). 오디오를 못 쓰는 브라우저면 null */
export function getHelmetAudio() {
  if (shared) return shared;
  const AC = typeof window !== 'undefined' && (window.AudioContext || window.webkitAudioContext);
  if (!AC) return null;
  const ctx = new AC();
  const storage = settingsStorage();
  // 설정 화면(volume-ui.js)에서 이번에 바꾼 값 → 저장해 둔 값 → 기본 순서로 시작
  let { vol, breathOn } = startSettings(storage);

  const bus = ctx.createGain();
  const shelf = ctx.createBiquadFilter();
  shelf.type = 'highshelf';
  shelf.frequency.value = HELMET.shelfHz;
  shelf.gain.value = HELMET.shelfDb;
  const lp = ctx.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.value = HELMET.lowpassHz;
  lp.Q.value = 0.5;
  const out = ctx.createGain();
  bus.connect(shelf).connect(lp);
  lp.connect(out); // 직접음
  const conv = ctx.createConvolver();
  const ir = helmetImpulse(ctx.sampleRate);
  const irBuf = ctx.createBuffer(2, ir.left.length, ctx.sampleRate);
  irBuf.getChannelData(0).set(ir.left);
  irBuf.getChannelData(1).set(ir.right);
  conv.buffer = irBuf; // normalize 기본 켜짐 → 크기는 wet으로만
  const wet = ctx.createGain();
  wet.gain.value = HELMET.wet;
  lp.connect(conv).connect(wet).connect(out);
  out.connect(ctx.destination);

  const channels = {};
  for (const ch of ['music', 'mic', 'face']) {
    channels[ch] = ctx.createGain();
    channels[ch].gain.value = channelGain(vol, ch);
    channels[ch].connect(bus);
  }

  // 숨소리: 낮은 노이즈 → '하' 대역 → 주기 곡선(g) → 숨 음량(breathBus) → 헬멧 버스
  const breathBus = ctx.createGain();
  breathBus.gain.value = 0;
  breathBus.connect(bus);
  let breathStarted = false;
  let scheduledUntil = 0;
  let breathTimer = 0;
  let breathEnv = null;
  let breathOrigin = 0; // 숨소리 첫 주기 시작(소리 시계)
  let sharedSec = null; // 공통 숨 시계(초, 0~10)를 읽는 함수(결정 017 Q76). 없으면 소리 시계만
  /** after(소리 시계) 이후 첫 숨 시작: 공통 숨 시계가 0초가 되는 때. 없으면 예전처럼 origin + k·stride */
  function nextStart(after) {
    const s = sharedSec?.();
    if (!Number.isFinite(s)) return nextBreathStart(after, breathOrigin, BREATH_STRIDE);
    return nextSharedBreathStart(ctx.currentTime, s, after, HELMET.breath.periodSec);
  }
  function startBreath(getSharedSec) {
    if (breathStarted) return;
    sharedSec = getSharedSec ?? null;
    breathStarted = true;
    const len = Math.round(ctx.sampleRate * 4.3);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    const r = rng(53);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const w = r() * 2 - 1;
      last = (last + 0.08 * w) / 1.08; // 분홍~갈색 사이: 쉿 소리 없이 부드럽게
      d[i] = last * 3 + w * 0.05;
    }
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = HELMET.breath.centerHz;
    bp.Q.value = 0.7;
    breathEnv = ctx.createGain();
    breathEnv.gain.value = 0;
    src.connect(bp).connect(breathEnv).connect(breathBus);
    src.start();
    const curve = breathCurve();
    const P = HELMET.breath.periodSec;
    breathOrigin = ctx.currentTime + 0.05;
    scheduledUntil = nextStart(breathOrigin); // 공통 시계면 다음 숨 시작(0초)부터 — 곡선이 0에서 시작해 매끄러움
    const schedule = () => {
      // 앞으로 몇 초를 미리 예약. 탭이 숨어 타이머가 늦으면 곡선 끝(0)에서 멈춰 조용하다가
      // 다음 박자(origin + k·stride)에서 다시 — 김 서림(breathTime)과 위상이 어긋나지 않게
      const now = ctx.currentTime;
      if (scheduledUntil < now) scheduledUntil = nextStart(now + 0.05);
      while (scheduledUntil < now + 4) {
        breathEnv.gain.setValueCurveAtTime(curve, scheduledUntil, P);
        // 다음 숨 = 공통 시계의 다음 0초(주기마다 다시 맞춰 소리 시계와 서버 시계가 어긋나도 쌓이지 않음).
        // 곡선끼리 겹치지 않게 적어도 1 ms 띄움
        scheduledUntil = Math.max(scheduledUntil + BREATH_STRIDE, nextStart(scheduledUntil + P - 0.5));
      }
    };
    schedule();
    breathTimer = setInterval(schedule, 2000);
    const now = ctx.currentTime;
    breathBus.gain.setValueAtTime(0, now);
    breathBus.gain.linearRampToValueAtTime(breathGain(vol, breathOn), now + HELMET.breath.fadeInSec);
  }

  function applyVolumes() {
    const now = ctx.currentTime;
    for (const ch of Object.keys(channels)) channels[ch].gain.setTargetAtTime(channelGain(vol, ch), now, 0.05);
    if (breathStarted) {
      // 서서히 켜지는 중이면 지금 값에서 멈추고 거기서 새 값으로(값이 툭 떨어지지 않게)
      if (breathBus.gain.cancelAndHoldAtTime) breathBus.gain.cancelAndHoldAtTime(now);
      else {
        const v = breathBus.gain.value;
        breathBus.gain.cancelScheduledValues(now);
        breathBus.gain.setValueAtTime(v, now);
      }
      breathBus.gain.setTargetAtTime(breathGain(vol, breathOn), now, breathOn ? 1.5 : 0.5); // 숨은 천천히
    }
  }

  shared = {
    context: () => {
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    },
    /** 채널 입력 노드: 'music' | 'mic' | 'face' */
    input: (ch) => channels[ch],
    setVolumes(v) {
      vol = { ...v };
      applyVolumes();
    },
    setBreath(on) {
      breathOn = on;
      applyVolumes();
    },
    /** getSharedSec: 공통 숨 시계(초)를 돌려주는 함수(room.breathSec, Q76). 숨소리 시작점이 모두와 같아짐 */
    startBreath(getSharedSec) {
      ctx.resume();
      startBreath(getSharedSec);
    },
    stop() {
      clearInterval(breathTimer);
    },
    /** 숨소리가 시작됐으면 숨 주기 안의 시각(초, 김 서림용), 아니면 null(소리 장치 시계 기준) */
    breathTime: () => (breathStarted ? breathClock(ctx.currentTime, breathOrigin, BREATH_STRIDE) : null),
    stats: () => ({ state: ctx.state, breath: breathStarted && breathOn, vol: { ...vol } }),
  };
  return shared;
}
