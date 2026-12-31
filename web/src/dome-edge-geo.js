// 돔 가장자리(#148, 결정 017 Q96): 바다와 우주가 구분되게 하는 아주 옅은 유리막과 수평선 안개 띠의 계산.
// three.js와 무관한 순수 함수(계약 테스트 대상). 돔 자체는 연출(결정 004·013).
//
// 유리막 = 구의 윗부분(구면 캡). 구의 중심을 바다 아래로 내려 두면, 관측자(중심 근처)에서 볼 때
// 꼭대기는 막을 정면으로(빛 거의 없음), 바다와 만나는 밑동은 비스듬히(프레넬로 밝음) 보게 된다 → 진한 선 없이 가장자리만 은은하게.

export const DOME_EDGE = {
  baseRadius: 5500, // 막이 바다와 만나는 원의 반지름(m). 물(6000 m)보다 조금 안쪽 → 막 너머 물 끝이 안 보임
  sphereRadius: 6200, // 막이 놓인 구의 반지름(m). 클수록 납작한 돔
  fresnelPower: 4, // 비스듬할수록 밝아지는 정도
  glassGlow: 0.03, // 밑동(가장 비스듬한 곳)의 밝기. 아주 옅게
  hazeHeight: 90, // 안개 띠가 1/e로 옅어지는 높이(m). 5500 m 거리에서 약 0.9°
  hazeGlow: 0.05, // 수평선 바로 위 안개 밝기
};

/** 구의 중심이 바다(y=0)에서 얼마나 아래인지(m): 밑동 원이 바다 위 baseRadius가 되게 */
export function sphereCenterDepth(sphereRadius = DOME_EDGE.sphereRadius, baseRadius = DOME_EDGE.baseRadius) {
  if (!(sphereRadius > baseRadius)) throw new RangeError('구 반지름은 밑동 반지름보다 커야 함');
  return Math.sqrt(sphereRadius * sphereRadius - baseRadius * baseRadius);
}

/** 꼭대기 높이(m) */
export function domeTop(sphereRadius = DOME_EDGE.sphereRadius, baseRadius = DOME_EDGE.baseRadius) {
  return sphereRadius - sphereCenterDepth(sphereRadius, baseRadius);
}

/**
 * 프레넬 막 밝기 0~1: cosView = |막의 법선 · 보는 방향|. 정면(1)이면 0, 비스듬할수록 커짐.
 * 밑동(관측자가 돔 중심에 있을 때 가장 비스듬한 곳, cos = baseRadius/sphereRadius)에서 1이 되게 나눔.
 */
export function glassFresnel(cosView, { sphereRadius = DOME_EDGE.sphereRadius, baseRadius = DOME_EDGE.baseRadius, power = DOME_EDGE.fresnelPower } = {}) {
  const c = Math.min(1, Math.max(0, Math.abs(cosView)));
  const edge = Math.pow(1 - baseRadius / sphereRadius, power);
  return Math.min(1, Math.pow(1 - c, power) / edge);
}

/** 안개 띠 밝기 0~1: 바다 높이(0)에서 1, 위로 hazeHeight마다 1/e. 바다 아래는 1 */
export function hazeAt(y, hazeHeight = DOME_EDGE.hazeHeight) {
  return Math.exp(-Math.max(0, y) / hazeHeight);
}

/** 같은 식의 GLSL(셰이더가 씀). 숫자는 위 값에서 만든다 */
export function domeEdgeGlsl(cfg = DOME_EDGE) {
  const f = (v) => (Number.isInteger(v) ? `${v}.0` : `${v}`);
  const edge = Math.pow(1 - cfg.baseRadius / cfg.sphereRadius, cfg.fresnelPower);
  return /* glsl */ `
    float glassFresnel(float cosView) {
      float c = clamp(abs(cosView), 0.0, 1.0);
      return min(1.0, pow(1.0 - c, ${f(cfg.fresnelPower)}) / ${f(edge)});
    }
    float hazeAt(float y) { return exp(-max(0.0, y) / ${f(cfg.hazeHeight)}); }
  `;
}
