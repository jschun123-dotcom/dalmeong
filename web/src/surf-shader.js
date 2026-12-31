// 부서지는 파도(#56)의 GLSL: surf.js 순수 함수와 같은 숫자·같은 식. (three.js와 무관한 문자열만)
import { BREAK, BREAKER, FIRST_CREST, SET, SWASH } from './surf.js';
import { SWELL_PERIOD, WAVES } from './sea-waves.js';

export const glslFloat = (v) => (Number.isInteger(v) ? `${v}.0` : String(v));
const f = glslFloat;

/** 세트 세기(상수·차례·setStrength·setSwell). 수면 꼭짓점(sea.js waves)도 쓰므로 따로 뺌 */
export const SET_GLSL = /* glsl */ `
  const float SURF_T = ${f(SWELL_PERIOD)};
  const float SURF_T0 = ${f(FIRST_CREST)};
  const float SWASH_REACH = ${f(SWASH.reach)};
  const float SWASH_A = ${f(SWASH.uprushEnd)};
  const float SWASH_B = ${f(SWASH.backwashEnd)};
  const float SWASH_DELAY = ${f(SWASH.delayMax)};
  const float SWASH_DRY = ${f(SWASH.dryTau)};
  const float SWASH_GLOSS = ${f(SWASH.glossTau)};
  const float SURF_PI = 3.14159265;
  // #113 우주 날씨 너울 배율(sea-mood.js MOOD_PARAMS.swell): 1이면 surf.js setStrength와 같음.
  // 이 GLSL을 넣는 재질(물·부서짐 띠·땅)은 모두 uSwellScale 값을 넘겨야 한다(안 넘기면 0 → 파도 없음)
  uniform float uSwellScale;

  float surfDelay(float s) {
    float v = 0.6 * sin(0.011 * s + 0.4) + 0.4 * sin(0.029 * s + 2.0);
    return SWASH_DELAY * 0.5 * (1.0 + v);
  }
  float surfHash(float n) { return fract(n * 0.6180339887); }
  float setStrength(float n) {
    float m = mod(n, ${f(SET.cycles)});
    float x = (m - ${f(SET.peak)}) / ${f(SET.halfWidth)};
    float bump = abs(x) < 1.0 ? 0.5 + 0.5 * cos(SURF_PI * x) : 0.0;
    return (${f(SET.calm)} + ${f(1 - SET.calm)} * bump + ${f(SET.jitter)} * (surfHash(n) - 0.5)) * uSwellScale;
  }
  // surf.js swellCycle·setSwell과 같은 식: 수면 변위에 곱하는 세트 세기(정수 차례 사이를 부드럽게)
  float swellCycle(float d, float s, float t) {
    return (t + ${f(WAVES[0].k / WAVES[0].omega)} * d - SURF_T0 - surfDelay(s)) / SURF_T;
  }
  float setSwell(float tau) {
    float n = floor(tau);
    float x = tau - n;
    return mix(setStrength(n), setStrength(n + 1.0), x * x * (3.0 - 2.0 * x));
  }
`;

/** 스워시·젖은 모래·부서짐(SET_GLSL 다음에 넣음). uTime(초)을 쓰는 쪽에서 선언해 둔다 */
export const SURF_BODY_GLSL = /* glsl */ `
  float swashReach(float n, float s) {
    float along = 1.0 + 0.15 * sin(0.023 * s + 1.7 * n) + 0.08 * sin(0.061 * s - 0.9 * n);
    return SWASH_REACH * setStrength(n) * along;
  }
  float swashShape(float u) {
    if (u < 0.0 || u >= SWASH_B) return 0.0;
    if (u < SWASH_A) return sin(SURF_PI * 0.5 * u / SWASH_A);
    return 0.5 + 0.5 * cos(SURF_PI * (u - SWASH_A) / (SWASH_B - SWASH_A));
  }
  // 차례 n(x)과 위치 u(y)
  vec2 surfCycle(float s, float t) {
    float tau = (t - SURF_T0 - surfDelay(s)) / SURF_T;
    float n = floor(tau);
    return vec2(n, tau - n);
  }
  // 젖음(x)과 반짝임(y). surf.js sandWetness와 같음
  vec2 sandWet(float d, float s, float t) {
    float e = -d;
    if (e <= 0.0) return vec2(1.0);
    vec2 c = surfCycle(s, t);
    float delay = surfDelay(s);
    float best = 0.0;
    for (int k = 0; k <= ${SWASH.lookback}; k++) {
      float n = c.x - float(k);
      float R = swashReach(n, s);
      if (e >= R) continue;
      float y = e / R;
      float uStart = SWASH_A * 2.0 * asin(y) / SURF_PI;
      float uEnd = SWASH_A + (SWASH_B - SWASH_A) * acos(2.0 * y - 1.0) / SURF_PI;
      if (k == 0) {
        if (c.y < uStart) continue;
        if (c.y <= uEnd) return vec2(1.0);
      }
      float age = max(0.0, t - (SURF_T0 + delay + (n + uEnd) * SURF_T));
      best = max(best, exp(-age / SWASH_DRY));
    }
    return vec2(best, best > 0.0 ? pow(best, SWASH_DRY / SWASH_GLOSS) : 0.0);
  }
  float breakDistance(float n, float s) {
    float along = 1.0 + 0.18 * sin(0.017 * s + 0.8) + 0.08 * sin(0.043 * s + 1.3 * n);
    return ${f(BREAK.dist)} * (0.7 + 0.3 * setStrength(n)) * along;
  }
  // 부서짐 거품. surf.js breakFoam과 같음
  float breakFoam(float d, float s, float t) {
    if (d < 0.0) return 0.0;
    float c = ${f(BREAK.speed)};
    float nLast = floor((t + d / c - SURF_T0) / SURF_T);
    float best = 0.0;
    for (int k = 0; k <= 1; k++) {
      float n = nLast - float(k);
      float db = breakDistance(n, s);
      if (d > db) continue;
      float age = t + d / c - SURF_T0 - n * SURF_T;
      float grow = 1.0 - exp(-age / ${f(BREAK.rise)});
      float ramp = min(1.0, (db - d) / 1.5);
      best = max(best, ramp * grow * exp(-age / ${f(BREAK.fade)}) * (0.55 + 0.45 * setStrength(n)));
    }
    return best;
  }
  float sstep(float a, float b, float x) { float u = clamp((x - a) / (b - a), 0.0, 1.0); return u * u * (3.0 - 2.0 * u); }
  // ③ 부서짐 띠. surf.js breakerOffset과 같음. 반환: x = 더한 높이, y = 해안 쪽 쏠림, z = 말림(lean), w = 무너짐
  vec4 breakerOffset(float d, float s, float t, out float shapeOut) {
    float c = ${f(BREAK.speed)};
    float n = ceil((t - SURF_T0 - 0.5 / c) / SURF_T);
    float dc = c * (SURF_T0 + n * SURF_T - t);
    float db = breakDistance(n, s);
    float grow = sstep(db + ${f(BREAKER.growFrom)}, db, dc);
    float plunge = sstep(db, db - ${f(BREAKER.plunge)}, dc);
    float collapse = sstep(db - ${f(BREAKER.plunge)}, 0.0, dc);
    float gone = sstep(0.0, -0.5, dc);
    float A = ${f(BREAKER.height)} * setStrength(n) * grow * (1.0 - ${f(1 - BREAKER.bore)} * collapse) * (1.0 - gone);
    float xi = d - dc;
    float wf = mix(${f(BREAKER.frontWide)}, ${f(BREAKER.frontSteep)}, grow);
    float w = xi >= 0.0 ? ${f(BREAKER.backWidth)} : wf;
    float shape = exp(-(xi / w) * (xi / w));
    shapeOut = shape;
    return vec4(A * shape, ${f(BREAKER.lean)} * plunge * shape * shape * shape * (A > 0.0 ? 1.0 : 0.0), plunge, collapse);
  }
`;

/** 땅(surf-shore.js)처럼 세트·스워시를 모두 쓰는 곳 */
export const SURF_GLSL = SET_GLSL + SURF_BODY_GLSL;
