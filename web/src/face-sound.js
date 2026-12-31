// 표정 소리 (결정 005·008·011): 종·마림바 느낌의 부드러운 음. 시작 0.25초에 걸쳐 서서히, 끝은 긴 여운.
// 시안(docs/drafts/led_faces.html)의 음색을 줄여 옮김. 외부 파일 없이 Web Audio만. 입장 버튼을 누른 뒤에만 소리가 난다.
import { FACES } from './led-faces.js';
import { getHelmetAudio } from './helmet-audio.js';
import { faceKeyRatio } from './face-key.js';

const ATTACK_SEC = 0.25; // 계약 1절: 0.2초 이상 서서히 커짐
const VOLUME = 0.12; // 고요함이 기본(결정 011): 작게
const PARTIALS = [ // [배수, 크기, 감쇠 배수] 높은 배음일수록 빨리 사라짐
  [1, 1.0, 1.0],
  [2, 0.25, 0.55],
  [3.01, 0.08, 0.35],
];

let ctx = null;
let out = null;
function audio() {
  if (!ctx) {
    const helmet = getHelmetAudio(); // #70: 헬멧 버스의 '표정 소리' 채널로(음량 슬라이더·헬멧 안 소리)
    if (!helmet) return null;
    ctx = helmet.context();
    const comp = ctx.createDynamicsCompressor(); // 겹쳐도 커지지 않게
    comp.threshold.value = -20;
    comp.ratio.value = 3;
    const warm = ctx.createBiquadFilter();
    warm.type = 'lowpass';
    warm.frequency.value = 2800;
    out = ctx.createGain();
    out.gain.value = VOLUME;
    out.connect(warm).connect(comp).connect(helmet.input('face'));
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(c, freq, when, dur) {
  const t0 = c.currentTime + when;
  const tau = Math.max(dur, 0.8) / 2.2;
  PARTIALS.forEach(([ratio, amp, dk]) => {
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.value = freq * ratio;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(amp * 0.3, t0 + ATTACK_SEC);
    g.gain.setTargetAtTime(0, t0 + ATTACK_SEC, tau * dk);
    o.connect(g).connect(out);
    o.start(t0);
    o.stop(t0 + ATTACK_SEC + tau * dk * 7);
  });
}

/** 표정 소리 길이(ms): 소리 상한(face-queue.js)에서 자리를 잡는 시간 */
export function faceSoundMs(faceId) {
  return Math.max(...FACES[faceId].notes.map(([, when, dur]) => (when + dur) * 1000));
}

/** #274: 지금 곡의 조성을 알려 주는 함수(main.js가 radio로 정함). 없거나 조성을 모르면 기본 「달빛」 */
let keyNow = () => null;
export function setFaceKeySource(fn) { keyNow = typeof fn === 'function' ? fn : () => null; }

export function playFaceSound(faceId) {
  const c = audio();
  if (!c) return;
  const k = faceKeyRatio(keyNow()); // C장조 5음계 → 지금 곡 조성의 5음계
  for (const [f, when, dur] of FACES[faceId].notes) tone(c, f * k, when, dur);
}
