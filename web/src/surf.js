// 부서지는 파도(#56): 쓸고 올라가는 흰 물(스워시)·젖은 모래·파도 세트의 순수 계산 (계약 테스트 대상).
// 셰이더(surf-shader.js)가 같은 숫자·같은 식으로 화면을 그린다. 조사: docs/research/dalmeong_surf.md
//
// 시간 기준: 기본 너울 마루가 해안선(d = 0)에 닿는 순간이 한 '파도 차례' n의 시작(u = 0).
// sea-waves.js surfEnvelope와 같은 위상이라 소리·거품·스워시가 한 박자로 움직인다.
// 달 중력 그대로(조사 4절 안 A): 지구 파도를 약 2.46배 느리게 튼 것과 같아서 스워시도 한 주기를 거의 다 쓴다.
import { SWELL_PERIOD, WAVES, waveHeight } from './sea-waves.js';

export const SWASH = {
  reach: 11, // 보통 파도가 해안선에서 뭍 쪽으로 쓸고 올라가는 수평 거리(m). 세트의 큰 파도는 이보다 멀리
  uprushEnd: 0.34, // 주기의 34%(3.4초) 동안 올라감(처음 빠르고 점점 느려짐)
  backwashEnd: 0.92, // 그다음 9.2초째까지 천천히 빠짐. 나머지는 잠깐 쉼
  delayMax: 0.8, // 해안을 따라 스워시가 조금씩 늦게 시작(초). 모든 곳이 동시에 올라오면 기계 같음(조사 '위험')
  dryTau: 20, // 젖은 모래가 마르는 시간 상수(초). 어둡기는 천천히
  glossTau: 3, // 막 빠진 자리의 물 막 반짝임은 빨리 사라짐(초)
  lookback: 5, // 젖은 자국을 계산할 때 되돌아보는 파도 차례 수(5 × 10초 → exp(-50/20) ≈ 8%까지)
};

// 세트: 큰 파도 몇 개가 몰려오고 잠잠해짐. 주기 10초는 그대로, 세기만 바뀜(조사 3절, 결정 011 숨 리듬 유지)
export const SET = {
  cycles: 9, // 9번(90초)마다 한 세트. 조사: 세트 사이 약 1~2분 [추론]
  peak: 2, // 세트 안에서 가장 큰 파도의 차례
  halfWidth: 2, // 큰 파도 쪽으로 부풀어 오르는 폭(차례). 1~3번째가 큼
  calm: 0.62, // 잠잠할 때의 세기(가장 큰 파도 = 1)
  jitter: 0.06, // 파도마다 조금씩 다르게(±3%)
};

const T = SWELL_PERIOD;
const OMEGA = WAVES[0].omega;
/** 차례 0의 마루가 해안선에 닿는 시각(초): sin(ω t + φ) = 1 */
export const FIRST_CREST = (Math.PI / 2 - WAVES[0].phase) / OMEGA;

/** 해안을 따라(s, m) 스워시가 늦게 시작하는 정도(초), 0 ~ delayMax. 부드럽게 변함 */
export function swashDelay(s) {
  const v = 0.6 * Math.sin(0.011 * s + 0.4) + 0.4 * Math.sin(0.029 * s + 2.0); // -1 ~ 1
  return SWASH.delayMax * 0.5 * (1 + v);
}

/** 시각 t, 해안 위치 s에서 파도 차례 n과 그 안의 위치 u(0 ≤ u < 1) */
export function cycleAt(s, t) {
  const tau = (t - FIRST_CREST - swashDelay(s)) / T;
  const n = Math.floor(tau);
  return { n, u: tau - n };
}

/** 0 ~ 1 사이 재현 가능한 수(파도 차례마다 같은 값). 셰이더도 같은 식 */
export function cycleHash(n) {
  const x = n * 0.6180339887;
  return x - Math.floor(x);
}

/** 파도 차례 n의 세기(calm ~ 1 근처). 9번 주기로 반복, 이웃끼리 크게 튀지 않음 */
export function setStrength(n) {
  const m = ((n % SET.cycles) + SET.cycles) % SET.cycles;
  const x = (m - SET.peak) / SET.halfWidth;
  const bump = Math.abs(x) < 1 ? 0.5 + 0.5 * Math.cos(Math.PI * x) : 0;
  return SET.calm + (1 - SET.calm) * bump + SET.jitter * (cycleHash(n) - 0.5);
}

/**
 * 수면 위치(d: 해안 거리, 바다 쪽 +)의 물결이 해안에 닿을 '차례'를 연속값으로(정수 = 그 차례 마루가 해안에 닿는 순간).
 * 기본 너울이 해안 쪽으로 d·k/ω초 뒤에 닿으므로 그만큼 앞당겨 센다. cycleAt과 같은 기준(swashDelay 포함).
 */
export function swellCycle(d, s, t) {
  return (t + (WAVES[0].k * d) / OMEGA - FIRST_CREST - swashDelay(s)) / T;
}

/** 수면 변위에 곱하는 세트 세기(Codex fb7519c 지적): 정수 차례에서 setStrength(n), 그 사이는 부드럽게 이음 → 튀지 않음 */
export function setSwell(tau) {
  const n = Math.floor(tau);
  const x = tau - n;
  const k = x * x * (3 - 2 * x);
  return setStrength(n) + (setStrength(n + 1) - setStrength(n)) * k;
}

/** 화면 수면 높이(m) = 기본 물결(sea-waves.js) × 세트 세기. 셰이더 waves()와 같은 식 */
export function surfWaveHeight(d, s, t) {
  return waveHeight(d, s, t) * setSwell(swellCycle(d, s, t));
}

/** 파도 차례 n이 해안 위치 s에서 쓸고 올라가는 최대 거리(m). 해안을 따라 조금씩 다름(모래톱·물결 모양) */
export function swashReach(n, s) {
  const along = 1 + 0.15 * Math.sin(0.023 * s + 1.7 * n) + 0.08 * Math.sin(0.061 * s - 0.9 * n);
  return SWASH.reach * setStrength(n) * along;
}

/** 스워시 앞머리 모양 0 ~ 1: 올라갈 때 sin(빠르게 시작 → 느려짐), 빠질 때 코사인(천천히 → 빨라짐 → 천천히) */
export function swashShape(u) {
  const a = SWASH.uprushEnd;
  const b = SWASH.backwashEnd;
  if (u < 0 || u >= b) return 0;
  if (u < a) return Math.sin((Math.PI / 2) * (u / a));
  return 0.5 + 0.5 * Math.cos((Math.PI * (u - a)) / (b - a));
}

/** 스워시 앞머리가 해안선에서 뭍 쪽으로 올라와 있는 거리(m, 0 이상) */
export function swashFront(s, t) {
  const { n, u } = cycleAt(s, t);
  return swashReach(n, s) * swashShape(u);
}

/** 점(해안 거리 d: 음수 = 뭍)이 지금 흰 물에 덮여 있나 */
export function swashCovers(d, s, t) {
  return -d <= swashFront(s, t);
}

/**
 * 모래 젖음(0 ~ 1)과 막 빠진 물 막 반짝임(0 ~ 1).
 * 마지막으로 흰 물이 빠져나간 뒤 지난 시간 age로 exp(-age/dryTau). 덮여 있으면 1.
 * 바다 쪽(d ≥ 0)은 늘 젖어 있음.
 */
export function sandWetness(d, s, t) {
  const e = -d;
  if (e <= 0) return { wet: 1, gloss: 1 };
  const { n: now, u: uNow } = cycleAt(s, t);
  const delay = swashDelay(s);
  const a = SWASH.uprushEnd;
  const b = SWASH.backwashEnd;
  let best = 0;
  for (let k = 0; k <= SWASH.lookback; k++) {
    const n = now - k;
    const R = swashReach(n, s);
    if (e >= R) continue; // 이 파도는 여기까지 못 옴
    const y = e / R;
    const uStart = (a * 2 * Math.asin(y)) / Math.PI;
    const uEnd = a + ((b - a) * Math.acos(2 * y - 1)) / Math.PI;
    if (k === 0) {
      if (uNow < uStart) continue; // 아직 안 닿음
      if (uNow <= uEnd) return { wet: 1, gloss: 1 };
    }
    const tEnd = FIRST_CREST + delay + (n + uEnd) * T;
    const age = Math.max(0, t - tEnd);
    best = Math.max(best, age === 0 ? 1 : Math.exp(-age / SWASH.dryTau));
    if (best === 1) break;
  }
  // 반짝임은 같은 age로 더 빨리 줄어듦: wet = exp(-age/dry) → gloss = wet^(dry/gloss)
  return { wet: best, gloss: best > 0 ? Math.pow(best, SWASH.dryTau / SWASH.glossTau) : 0 };
}

// ② 부서짐 거품: 파도가 부서지는 곳(해안에서 breakDist m 앞)부터 마루 뒤로 흰 물이 생겨 해안까지 따라오고,
// 지나간 자리는 레이스처럼 성기게 남았다 사라짐. 마루 이동 속도 = 깊은 물 위상 속도 c = gT/2π (달 중력 2.58 m/s)
export const BREAK = {
  dist: 7, // 가장 큰 파도가 부서지기 시작하는 해안 거리(m). 해변 기울기 0.08 → 수심 약 0.5 m (조사: H_b ≈ 0.78 d)
  speed: WAVES[0].omega / WAVES[0].k, // 마루가 해안 쪽으로 오는 속도(m/s)
  rise: 0.5, // 마루가 지나간 뒤 흰 물이 차오르는 시간(초). 갑자기 켜지지 않게(조사 '위험')
  fade: 3.5, // 흰 물이 성기게 풀리는 시간 상수(초)
};

/** 파도 차례 n이 해안 위치 s에서 부서지기 시작하는 해안 거리(m). 큰 파도일수록, 모래톱이 얕은 곳일수록 멀리서 */
export function breakDistance(n, s) {
  const along = 1 + 0.18 * Math.sin(0.017 * s + 0.8) + 0.08 * Math.sin(0.043 * s + 1.3 * n);
  return BREAK.dist * (0.7 + 0.3 * setStrength(n)) * along;
}

/**
 * 부서짐 거품 세기(0 ~ 1) — 바다 쪽(d ≥ 0)만. 가장 최근에 지나간 마루와 그 앞 마루 중 큰 쪽.
 * 마루 n은 해안선에 FIRST_CREST + nT에 닿고, 그보다 d/c초 먼저 거리 d를 지난다.
 */
export function breakFoam(d, s, t) {
  if (d < 0) return 0;
  const c = BREAK.speed;
  const nLast = Math.floor((t + d / c - FIRST_CREST) / T);
  let best = 0;
  for (let k = 0; k <= 1; k++) {
    const n = nLast - k;
    const db = breakDistance(n, s);
    if (d > db) continue; // 아직 안 부서진 곳
    const age = t + d / c - FIRST_CREST - n * T; // 마루가 지나간 뒤(초)
    const grow = 1 - Math.exp(-age / BREAK.rise);
    const ramp = Math.min(1, (db - d) / 1.5); // 부서지기 시작한 곳은 흰 물이 아직 적음
    best = Math.max(best, ramp * grow * Math.exp(-age / BREAK.fade) * (0.55 + 0.45 * setStrength(n)));
  }
  return best;
}

// ③ 부서짐 띠: 해안과 나란한 띠 메시에서, 다가오는 마루가 솟고(부서지는 곳 6 m 앞부터) → 마루 꼭대기가 앞(해안 쪽)으로
// 기울며 말리고(부서지는 곳부터 2.5 m) → 무너져 낮은 흰 물(보어)이 되어 해안에 닿음. 기본 너울 위에 '더해지는' 높이·기울기.
// 높이는 연출: 해변 기울기(0.08)를 그대로 두고 눈에 보이게 키움(조사 4절 — 해변을 가파르게 할지는 사람 결정)
export const BREAKER = {
  height: 0.45, // 가장 큰 파도가 솟는 높이(m, 기본 너울 위에 더함)
  growFrom: 6, // 부서지는 곳보다 이만큼 앞(m)부터 솟기 시작
  plunge: 2.5, // 부서진 뒤 이 거리(m) 동안 꼭대기가 앞으로 기울며 말림
  backWidth: 2.4, // 마루 뒤(바다 쪽) 완만한 면의 폭(m)
  frontWide: 1.4, // 솟기 전 앞면 폭(m)
  frontSteep: 0.55, // 부서질 때 앞면 폭(m) — 좁을수록 가파름
  lean: 1.1, // 꼭대기가 해안 쪽으로 쏠리는 최대 거리(m). 앞면 폭보다 커서 꼭대기가 앞면 위로 넘어감(말림)
  bore: 0.15, // 무너진 뒤 남는 흰 물 높이 비율
};

/** 부드러운 계단: a에서 0, b에서 1 (a > b도 됨) */
export function sstep(a, b, x) {
  const u = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return u * u * (3 - 2 * u);
}

/** 시각 t에 해안으로 다가오는(해안선을 0.5 m 넘기 전까지) 마루의 차례 */
export function nextCrest(t) {
  return Math.ceil((t - FIRST_CREST - 0.5 / BREAK.speed) / T);
}

/** 마루 n의 해안 거리(m) */
export function crestDistance(n, t) {
  return BREAK.speed * (FIRST_CREST + n * T - t);
}

/**
 * 부서짐 단계. dc: 마루 위치, db: 부서지는 곳. 반환 A(솟은 높이 m), steep(0~1 앞면 가파름), lean(0~1 기울기), collapse(0~1)
 */
export function breakerStage(dc, db, strength) {
  const grow = sstep(db + BREAKER.growFrom, db, dc);
  const plunge = sstep(db, db - BREAKER.plunge, dc);
  const collapse = sstep(db - BREAKER.plunge, 0, dc);
  const gone = sstep(0, -0.5, dc);
  const A = BREAKER.height * strength * grow * (1 - (1 - BREAKER.bore) * collapse) * (1 - gone);
  return { A, steep: grow, lean: plunge, collapse };
}

/** 해안 거리 d, 해안 위치 s, 시각 t에서 띠가 기본 너울 위에 더하는 높이 lift(m)와 해안 쪽 쏠림 shift(m) */
export function breakerOffset(d, s, t) {
  const n = nextCrest(t);
  const dc = crestDistance(n, t);
  const db = breakDistance(n, s);
  const st = breakerStage(dc, db, setStrength(n));
  const xi = d - dc; // 양수 = 마루 뒤(바다 쪽)
  const wf = BREAKER.frontWide + (BREAKER.frontSteep - BREAKER.frontWide) * st.steep;
  const w = xi >= 0 ? BREAKER.backWidth : wf;
  const shape = Math.exp(-(xi / w) * (xi / w));
  return { lift: st.A * shape, shift: BREAKER.lean * st.lean * shape * shape * shape * (st.A > 0 ? 1 : 0), stage: st, crest: dc };
}

// 소리 세 겹(조사 3절): 쿵(부서지는 순간, 낮게) → 쏴아(흰 물이 밀려와 올라감, 기존 파도 소리 층) → 빠지며 자글거림.
// 쿵은 놀라지 않게: 시작 120 ms 이상에 걸쳐 커지고(조사: 80~150 ms 이상), 크기는 전체의 약 1/4(−12 dB). 귀로 듣고 정함
export const SURF_SOUND = {
  thumpAttack: 0.12, // 초
  thumpDecay: 0.7, // 초(시간 상수)
  thumpGain: 0.25, // 쏴아 층(1) 대비
  hissGain: 0.35,
};

/** 해안 위치 s에서 파도 차례 n이 부서지는 시각(마루가 breakDistance를 지나는 순간) */
export function breakTime(n, s = 0) {
  return FIRST_CREST + n * T - breakDistance(n, s) / BREAK.speed;
}

/** 쿵 소리 세기(0 ~ 1): 가장 최근에 부서진 파도 기준, 세트 세기에 비례 */
export function thumpEnvelope(t) {
  const n0 = Math.floor((t - FIRST_CREST) / T) + 1;
  for (let n = n0; n >= n0 - 2; n--) {
    const a = t - breakTime(n);
    if (a < 0) continue;
    const A = SURF_SOUND.thumpAttack;
    const e = a < A ? Math.sin((Math.PI / 2) * (a / A)) ** 2 : Math.exp(-(a - A) / SURF_SOUND.thumpDecay);
    return e * setStrength(n);
  }
  return 0;
}

/** 빠지는 소리 세기(0 ~ 1): 스워시가 빠지는 동안(해안 가운데 s = 0 기준) 부드럽게 올라갔다 내려감 */
export function backwashEnvelope(t) {
  const { n, u } = cycleAt(0, t);
  const a = SWASH.uprushEnd;
  const b = SWASH.backwashEnd;
  if (u < a || u >= b) return 0;
  return Math.sin((Math.PI * (u - a)) / (b - a)) * setStrength(n);
}

/** 쏴아 층에 곱하는 세트 세기(0.75 ~ 1 근처): 파도 차례가 바뀌는 순간은 쏴아 소리가 거의 0이라 끊김이 안 들림 */
export function roarSetGain(t) {
  const { n } = cycleAt(0, t);
  return 0.75 + 0.25 * setStrength(n);
}

/**
 * 화질 단계(#32 자리): 낮음은 이 PC(Intel 내장 그래픽) 기준. 높음은 같은 식에 더 촘촘한 정점·노이즈.
 * #32에서 화질 설정이 생기면 그 값을 createSea({ quality })로 넘긴다.
 */
export const SURF_QUALITY = {
  low: { foamOctaves: 2, breakerAlong: 2.5, breakerAcross: 0.22 }, // 띠 정점 간격(m): 해안 따라 / 바다 쪽으로
  high: { foamOctaves: 3, breakerAlong: 1.0, breakerAcross: 0.12 },
};
export function surfQuality(name) {
  return SURF_QUALITY[name] ?? SURF_QUALITY.low;
}
