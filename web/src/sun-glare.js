// 해 눈부심 (#70, 결정 017 Q83 → 사람 정정: 카메라 효과로 단순하게). 순수 계산 — 같은 식을 GLSL로도 쓴다(helmet-view.js 패스 안).
// 해가 시선 뒤쪽 비스듬히 있을 때 화면 가장자리에 은은한 빛 번짐(베일링 글레어). 1인칭·3인칭 공통, 새 화면 패스 없이 헬멧 패스 안에서.
// 세기는 해 방향과 시선 각도로 정하고 0.8초 시간 상수로 천천히 따라감(갑작스러운 변화 없음, 결정 008).
// 지구처럼 밝은 곳에는 덜 더함(earthDim), 더하는 방식은 screen 합성(밝은 곳일수록 덜 밝아짐).

export const GLARE = {
  max: 0.05, // 화면 가장자리 번짐 최대(화면 밝기 0~1에 더함)
  from: 0.35, // 화면 가운데에서의 거리(가운데 0, 가장자리 가운데 1, 모서리 1.41): 여기부터
  to: 1.3, // 여기까지 점점
  behindFrom: -0.2, // 해의 뒤쪽 성분(카메라 좌표 z, 1 = 바로 뒤)이 이 값부터(옆보다 조금 앞에서 시작해 시선을 돌릴 때 천천히)
  behindTo: 0.5, // 이 값까지 커짐 → 옆·앞이면 거의 없음(앞은 해 블룸이 이미 있음)
  earthDim: 0.6, // 밝은 곳(지구)에서는 × (1 − earthDim × 밝기)
  tau: 0.8, // 세기가 목표를 따라가는 시간 상수(초)
  minOn: 0.002, // 번짐이 이보다 작으면 3인칭에서 헬멧 패스를 끔(비용 0)
  warm: [1.0, 0.95, 0.86], // 햇빛 색
};

/**
 * 바다의 해 반짝임(sea.js 셰이더가 이 숫자를 씀). 밝기 = (점 × sd^1200 + 띠 × sd^90) × 프레넬 × gain.
 * #202(사람 11/21 밤): 해가 바다 쪽 지평선 근처일 때 넓은 띠가 최대 0.6 × 4 = 2.4로 블룸 문턱(1)을 크게 넘어
 * 화면 전체가 뿌옇게(하늘이 회색) 번지고, 시선을 조금 돌려 띠가 화면에서 빠지면 확 어두워졌음 [추론, 코드로 확인].
 * → 넓은 띠는 문턱 아래(최대 0.6)로, 날카로운 점만 번지게. 점도 1/3로(반짝이는 점이 많은 너울에서 번짐이 쌓이지 않게)
 */
export const SUN_GLINT = { sharp: 20, broad: 0.15, gain: 4, bloomThreshold: 1 };

const clamp01 = (x) => Math.min(1, Math.max(0, x));
/**
 * 해 둘레 번짐(글로우) 세기(#300): base(시야·플레어 둘레 밝아짐) × fade(사진 나타남 0~1) × 남은 햇빛(1 − 일식 가림 cover).
 * 일식 때 가려진 만큼 옅어짐(사람 11/23 #274 — 예전 렌즈 플레어 동그라미에 있던 동작을 글로우에 그대로)
 */
export function sunGlow(base, fade, cover = 0) {
  const c = Math.min(1, Math.max(0, Number.isFinite(cover) ? cover : 0));
  return Math.max(0, base) * Math.min(1, Math.max(0, fade)) * (1 - c);
}

export const smoothstep = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/**
 * 카메라 좌표의 해 방향 s(−z = 앞, +x = 오른쪽, +y = 위) → 번짐 세기 목표(0~1)와 빛이 들어오는 화면 쪽.
 * 뒤쪽 비스듬할 때 가장 셈(바로 뒤 0.6, 비스듬한 뒤 약 0.9), 옆·앞은 거의 0.
 * side: 화면 방향(길이 0~1). 바로 뒤면 0 = 사방 가장자리에 고르게
 */
export function glareFrom(s, sunOn = 1) {
  const l = Math.hypot(s[0], s[1], s[2]) || 1;
  const [x, y, z] = [s[0] / l, s[1] / l, s[2] / l];
  const lat = Math.hypot(x, y);
  const amount = clamp01(sunOn) * smoothstep(GLARE.behindFrom, GLARE.behindTo, z) * (0.6 + 0.4 * lat);
  const k = lat > 1e-6 ? smoothstep(0, 0.5, lat) / lat : 0;
  return { amount, side: [x * k, y * k] };
}

/** 화면 점 방향(dx, dy: 가운데에서, 가로는 화면비 곱함)이 해 쪽인 정도 0~1. side 길이가 0이면 어디나 0.5 */
export function towardSun(dx, dy, side) {
  const l = Math.hypot(dx, dy);
  if (l < 1e-4) return 0.5;
  return 0.5 + 0.5 * ((dx * side[0] + dy * side[1]) / l);
}

/** 화면 가장자리 번짐(0~): 화면 점 (u, v ∈ 0..1, v 아래→위), 그 자리 밝기 lum */
export function edgeGlow(u, v, aspect, amount, side, lum = 0) {
  const r = Math.hypot(u - 0.5, v - 0.5) * 2;
  const edge = smoothstep(GLARE.from, GLARE.to, r);
  return amount * GLARE.max * edge * towardSun((u - 0.5) * aspect, v - 0.5, side) * (1 - GLARE.earthDim * lum);
}

/** 세기를 목표 쪽으로 천천히(지수 따라가기). dt가 음수·NaN이면 그대로 */
export function stepGlare(cur, target, dt, tau = GLARE.tau) {
  const t = Number.isFinite(dt) && dt > 0 ? dt : 0;
  return cur + (target - cur) * (1 - Math.exp(-t / tau));
}

const f = (x) => x.toFixed(5);
/** 셰이더에 넣을 같은 식(GLSL). helmet-view.js가 씀 */
export const GLARE_GLSL = /* glsl */ `
    float glareToward(vec2 dn, vec2 side) {
      float l = length(dn);
      return l < 1e-4 ? 0.5 : 0.5 + 0.5 * dot(dn / l, side);
    }
    vec3 withGlare(vec3 c, vec2 d, float aspect, float amount, vec2 side) {
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float edge = smoothstep(${f(GLARE.from)}, ${f(GLARE.to)}, length(d) * 2.0);
      float g = amount * ${f(GLARE.max)} * edge * glareToward(vec2(d.x * aspect, d.y), side) * (1.0 - ${f(GLARE.earthDim)} * lum);
      return c + vec3(${GLARE.warm.map(f).join(', ')}) * g * (1.0 - c); // screen 합성
    }`;
