// 파도 소리(#48): 소리 파일 없이 Web Audio로 만든다. 노이즈 → 저역 필터 → 세기.
// 세기와 필터는 화면 파도와 같은 위상(surfEnvelope)을 따른다: 마루가 해안에 닿을 때 "쏴아", 쓸려 가며 잦아듦.
// 기본은 꺼짐(결정 004: 달 라디오의 '외부 마이크'를 켜면 들림). 켜는 것은 사용자의 클릭이라 브라우저가 소리를 허락하고,
// 아주 천천히 커진다(결정 008·011).
import { surfEnvelope } from './sea-waves.js';
import { getHelmetAudio } from './helmet-audio.js';
import { SURF_SOUND, backwashEnvelope, roarSetGain, thumpEnvelope } from './surf.js';
import { CALM_SOUNDS, calmMix, lapEnvelope } from './calm-sea.js';
// #158 고요의 바다: 잔잔(surf 0)이면 파도 소리는 잦아들고 물가 찰랑임(+ 시안 2는 낮은 물결 속삭임)만 남음. 시안은 ?calmsound=1|2
// #56: 세 겹 — 쿵(부서짐, 낮게) → 쏴아(아래 두 층, 세트 세기 반영) → 빠지는 소리. 모두 화면과 같은 박자(surf.js)

const FADE_IN_SEC = 8; // 켤 때 서서히
const FADE_OUT_SEC = 3;
const MASTER = 0.2; // 전체 크기. 처음 0.35는 시끄럽다는 사람 확인(PR #55) → 0.12 → #202 ⑤(사람 11/21 밤 '지금보다 크게') 0.2
const LAP_GAIN = 0.75; // #158 찰랑 한 번의 크기(파도 층 0.8~0.9와 비슷하거나 작게)
const MURMUR_GAIN = 0.4; // #158 낮은 물결 속삭임(시안마다 murmur를 곱함)
const SOFT_CUT_HZ = 700; // 마지막 저역 필터: 높은 '쉿' 소리를 한 번 더 깎아 부드럽게

function noiseBuffer(ctx, seconds, seed) {
  // 갈색에 가까운 노이즈(낮은 소리가 많음) — 날카롭지 않게
  const len = Math.round(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let x = seed;
  const rand = () => {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 4294967296;
  };
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = rand() * 2 - 1;
    last = (last + 0.035 * white) / 1.035;
    data[i] = last * 6 + white * 0.015; // 거의 갈색(낮은 소리). 흰색은 아주 조금만(높은 쉿 소리 줄임)
  }
  // 끝과 처음을 겹쳐 이어서 반복할 때 '뚝' 소리가 안 나게
  const fade = Math.round(ctx.sampleRate * 0.05);
  for (let i = 0; i < fade; i++) {
    const a = i / fade;
    data[i] = data[i] * a + data[len - fade + i] * (1 - a);
  }
  return buf;
}

// 두 겹: 왼쪽·오른쪽에 조금 다른 노이즈와 시간차(넓게 퍼진 해변), 그리고 멀리서 낮게 우르르(steady)
// 마루가 부서질 때 필터가 열리는 폭(peak)을 낮춰 '쏴아'보다 '우웅'에 가깝게, 낮게 깔리는 층은 조금 크게
export const WAVE_LAYERS = [
  { pan: -0.45, delay: 0.0, seed: 11, gain: 0.9, base: 200, peak: 650 },
  { pan: 0.45, delay: 0.35, seed: 29, gain: 0.8, base: 180, peak: 560 },
  { pan: 0.0, delay: 0.0, seed: 47, gain: 0.5, base: 110, peak: 220, steady: true },
];

/**
 * 파도 층 하나에 보낼 목표 음량과 화면 파도 박자(e). update()가 매 프레임 이 값을 그대로 gain에 넣는다(#202 Codex 4117afa: 시험이 실제 값을 보게).
 * surf = 파도 소리 세기(잔잔 0), depth = 깊이(0~1), tSec = 화면 파도 시각
 */
export function waveLayerAmp(l, tSec, surf, depth) {
  const mix = calmMix(surf);
  const e = l.steady ? 0.6 + 0.4 * surfEnvelope(tSec - 1.5) : surfEnvelope(tSec - l.delay);
  const amp = l.gain * (0.12 + 0.88 * e) * (l.steady ? (1 + 0.7 * depth) * mix.surf : roarSetGain(tSec) * mix.surf);
  return { amp, e };
}

// #202 ⑤(사람 11/21 밤): 파도 소리는 기본 켜짐, 설정에서 끄면 기억(이 브라우저)
const SEA_KEY = 'dalmeong.seaSound';
export function loadSeaSoundOn(storage) {
  try {
    return storage?.getItem(SEA_KEY) !== '0';
  } catch {
    return true;
  }
}
export function saveSeaSoundOn(storage, on) {
  try {
    storage?.setItem(SEA_KEY, on ? '1' : '0');
  } catch {
    /* 저장 못 하면 이번만 */
  }
}

export function createSeaSound({ calmVariant = 1 } = {}) {
  const calm = CALM_SOUNDS[calmVariant] ?? CALM_SOUNDS[1];
  const calmLayers = [];
  let ctx = null;
  let master = null;
  const layers = [];
  const extraLayers = [];
  let enabled = false;
  let started = false;

  function build() {
    const helmet = getHelmetAudio(); // #70: 헬멧 버스의 '외부 마이크' 채널로(음량 슬라이더·헬멧 안 소리)
    if (!helmet) return false;
    ctx = helmet.context();
    master = ctx.createGain();
    master.gain.value = 0;
    const soft = ctx.createBiquadFilter();
    soft.type = 'lowpass';
    soft.frequency.value = SOFT_CUT_HZ;
    soft.Q.value = 0.5;
    master.connect(soft).connect(helmet.input('mic'));
    // 두 겹: 왼쪽·오른쪽에 조금 다른 노이즈와 시간차(넓게 퍼진 해변), 그리고 멀리서 낮게 우르르
    for (const s of WAVE_LAYERS) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx, 9.7, s.seed); // 파도 주기와 어긋난 길이 → 반복이 귀에 안 걸림
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = s.base;
      filter.Q.value = 0.4;
      const g = ctx.createGain();
      g.gain.value = 0;
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      src.connect(filter).connect(g);
      if (pan) {
        pan.pan.value = s.pan;
        g.connect(pan).connect(master);
      } else g.connect(master);
      src.start();
      layers.push({ ...s, filter, g });
    }
    // 쿵: 아주 낮은 노이즈(140 Hz 아래). 시작 120 ms에 걸쳐 커짐(setTargetAtTime 시간 상수를 짧게)
    // 빠지는 소리: 조금 더 높은 노이즈를 좁게(마지막 부드러운 필터 700 Hz 아래라 날카롭지 않음)
    const extras = [
      { kind: 'thump', seed: 71, type: 'lowpass', freq: 140, Q: 0.7, gain: SURF_SOUND.thumpGain, tc: 0.03 },
      { kind: 'hiss', seed: 93, type: 'bandpass', freq: 620, Q: 0.9, gain: SURF_SOUND.hissGain, tc: 0.15 },
    ];
    for (const x of extras) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx, x.kind === 'thump' ? 7.3 : 8.9, x.seed);
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = x.type;
      filter.frequency.value = x.freq;
      filter.Q.value = x.Q;
      const g = ctx.createGain();
      g.gain.value = 0;
      src.connect(filter).connect(g).connect(master);
      src.start();
      extraLayers.push({ ...x, g });
    }
    // #158 잔잔 소리: 찰랑(가운데 대역 노이즈를 짧게) + 속삭임(낮게 깔린 노이즈, 천천히 부풂)
    const calmSpecs = [
      { kind: 'lap', seed: 131, type: 'bandpass', freq: calmVariant === 2 ? 380 : 520, Q: 1.1, len: 6.1, pan: 0.2 },
      { kind: 'murmur', seed: 157, type: 'lowpass', freq: 260, Q: 0.5, len: 10.3, pan: -0.15 },
    ];
    for (const x of calmSpecs) {
      const src = ctx.createBufferSource();
      src.buffer = noiseBuffer(ctx, x.len, x.seed);
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = x.type;
      filter.frequency.value = x.freq;
      filter.Q.value = x.Q;
      const g = ctx.createGain();
      g.gain.value = 0;
      const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      src.connect(filter).connect(g);
      if (pan) { pan.pan.value = x.pan; g.connect(pan).connect(master); } else g.connect(master);
      src.start();
      calmLayers.push({ ...x, g });
    }
    return true;
  }

  /** 켜진 상태에서 처음 소리를 낼 때. 이미 켜져 있거나 꺼져 있으면 아무것도 안 함 */
  function start() {
    if (started || !enabled) return;
    if (!ctx && !build()) return;
    started = true;
    ctx.resume();
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    master.gain.linearRampToValueAtTime(MASTER, now + FADE_IN_SEC);
  }

  function setEnabled(on) {
    enabled = on;
    if (!ctx) {
      if (on) start();
      return;
    }
    const now = ctx.currentTime;
    master.gain.cancelScheduledValues(now);
    master.gain.setValueAtTime(master.gain.value, now);
    if (on) {
      ctx.resume();
      started = true;
      master.gain.linearRampToValueAtTime(MASTER, now + FADE_IN_SEC);
    } else {
      started = false;
      master.gain.linearRampToValueAtTime(0, now + FADE_OUT_SEC);
    }
  }

  // #113 우주 날씨 연출: 깊이 0~1(sea-mood.js MOOD_PARAMS.depth, 몇 분에 걸쳐 천천히 바뀐 값).
  // 깊을수록 멀리서 낮게 깔리는 층이 커지고(최대 1.7배) 쏴아 층의 필터가 내려가 '깊은 파도 소리'가 됨(최대 −30%)
  let depth = 0;
  function setDepth(d) {
    depth = Math.min(1, Math.max(0, d));
  }
  // #158: 파도 소리 세기(MOOD_PARAMS.surf, 잔잔 0 ~ 활동 이상 1, 몇 분에 걸쳐 천천히 바뀐 값)
  let surf = 1;
  function setSurf(s) {
    surf = Number.isFinite(s) ? Math.min(1, Math.max(0, s)) : 1;
  }

  /** 매 프레임: 화면 파도와 같은 시각 tSec */
  function update(tSec) {
    if (!ctx || !started) return;
    const now = ctx.currentTime;
    const low = 1 - 0.3 * depth;
    const mix = calmMix(surf); // 잔잔이면 파도 층(멀리 깔리는 층까지)은 잦아들고 작은 찰랑만(#202)
    for (const l of layers) {
      const { amp, e } = waveLayerAmp(l, tSec, surf, depth);
      l.g.gain.setTargetAtTime(amp, now, 0.08);
      const f = l.base + (l.peak - l.base) * e * e;
      l.filter.frequency.setTargetAtTime(l.steady ? f : f * low, now, 0.12);
    }
    for (const x of extraLayers) {
      const e = x.kind === 'thump' ? thumpEnvelope(tSec) : backwashEnvelope(tSec);
      x.g.gain.setTargetAtTime(x.gain * e * mix.surf, now, x.tc);
    }
    for (const c of calmLayers) {
      const e = c.kind === 'lap' ? LAP_GAIN * lapEnvelope(tSec, calmVariant) : MURMUR_GAIN * calm.murmur * (0.75 + 0.25 * Math.sin((tSec * 2 * Math.PI) / 6));
      c.g.gain.setTargetAtTime(e * mix.lap, now, c.kind === 'lap' ? 0.04 : 0.3);
    }
  }

  return { start, setEnabled, setDepth, setSurf, update, get enabled() { return enabled; }, get calmVariant() { return calmVariant; } };
}
