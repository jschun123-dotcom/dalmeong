// 바다 돔(#48)의 파도·해안·소리 리듬: three.js와 무관한 순수 계산 (계약 테스트 대상).
// 같은 숫자로 셰이더(sea.js)를 만들므로 화면의 파도와 이 함수의 값은 같은 규칙을 따른다.
// 바다 돔 자체는 연출(결정 004·013). 파장은 달 중력에서 계산한 값.
//
// 좌표: 장면 단위 = m. 관측자(언덕 꼭대기)가 원점 위, 지구는 -z 쪽 17° 위. 수면 기준 높이 y = 0.
// 땅은 곧게 뻗은 해변(강릉 해수욕장처럼): 해안선이 관측자 앞 front m에서 좌우로 길게, 아주 완만하게 뒤로 휨.
// 앞쪽 반은 탁 트인 바다(정면 시야 안 수평선에 육지 없음), 뒤쪽 반은 모래사장·언덕·뭍 (PR #55 사람 확인 2차).
// 처음의 만(끝이 앞으로 휨)은 정면 좌우 가장자리에 육지가 보였고, 곶(앞·좌우가 모두 바다)은 사람 뜻과 달랐음.

export const LUNAR_G = 1.62; // m/s² (달 표면 중력)
export const SWELL_PERIOD = 10; // 초. 숨 리듬(결정 011, 약 10초)과 맞춤. 계약: 8~12초

export const SEA_VIEW = {
  eyeHeight: 20, // 언덕 위 눈높이(m). 지구 반사(41.6~137 m 앞) 먼 쪽이 잔잔한 거울이 되도록 (docs/ideas.md)
  hFovDeg: 75, // 지구(위 8.6°~25.7°)와 수면 반사(아래 같은 각)를 함께 담으려고 조금 넓게
  pitchDeg: 0, // 처음 시선은 수평선
};

export const SHORE = {
  // 관측자 바로 앞 해안선까지(m). 첫 화면(시선 0°, 세로 시야 46.6° → 아래 끝 23.3°) 아래쪽에 물가가 보이게:
  // atan(20/48) = 22.6° 아래 (PR #55 사람 확인: 첫 장면에 파도가 보여야 함)
  front: 48,
  curveRadius: 4000, // 해안선 곡률 반지름(m). 좌우로 갈수록 해안이 뒤(+z)로 아주 조금 물러남 → 앞쪽 수평선은 어디나 바다
  // 파도 진폭이 1/e로 줄어드는 거리(m). 지구 반사의 가까운 쪽(48~70 m 앞)은 파도에 일렁이고,
  // 먼 쪽 절반(70~137 m 앞 = 해안에서 22 m 이상)은 진폭 합 2 cm 미만의 거울
  decay: 6,
};

// 성분: 기본 너울(주기 T)과 배음(T/2, T/3, T/4). 모든 주기가 T의 정수분의 1이라 합도 주기 T로 반복된다.
// tilt: 해안선 방향으로 조금 비스듬히 들어오는 정도(마루가 완전히 평행하면 인공적으로 보임)
const COMPONENT_SPEC = [
  { div: 1, amp: 0.32, tilt: 0.0, phase: 0.0 },
  { div: 2, amp: 0.07, tilt: 0.22, phase: 1.3 },
  { div: 3, amp: 0.03, tilt: -0.31, phase: 2.1 },
  { div: 4, amp: 0.014, tilt: 0.47, phase: 4.0 },
];

/** 깊은 물 분산 관계 ω² = g·k 에서 파수 k (rad/m) */
export function wavenumber(periodSec, g = LUNAR_G) {
  if (!(periodSec > 0) || !(g > 0)) throw new RangeError('주기와 중력은 0보다 커야 함');
  const omega = (2 * Math.PI) / periodSec;
  return (omega * omega) / g;
}

export const WAVES = COMPONENT_SPEC.map((c) => {
  const period = SWELL_PERIOD / c.div;
  const k = wavenumber(period);
  return { ...c, period, omega: (2 * Math.PI) / period, k, wavelength: (2 * Math.PI) / k };
});

/** 진폭 합(이론상 최대 높이) */
export const MAX_AMPLITUDE = WAVES.reduce((s, w) => s + w.amp, 0);

/** 해안선 z(x): 관측자 앞 front m, 좌우로 갈수록 뒤(+z)로 x²/(2R)만큼 */
export function shoreZ(x) {
  return -SHORE.front + (x * x) / (2 * SHORE.curveRadius);
}

/** 해안에서 바다 쪽으로 잰 거리(m). 양수 = 바다(해안선보다 앞, -z 쪽), 음수 = 뭍. 해안선 근처에서 수직 거리에 가깝게 기울기로 나눔 */
export function shoreDistance(x, z) {
  const slope = x / SHORE.curveRadius;
  return (shoreZ(x) - z) / Math.sqrt(1 + slope * slope);
}

/** 해안을 따라 잰 위치(m): 바로 앞이 0, 왼쪽 음수·오른쪽 양수. 해안이 거의 곧아서 x와 같게 둠 */
export function alongShore(x, _z) {
  return x;
}

/** 거리별 진폭 비율: 해안(과 뭍 쪽)은 1, 바다 쪽으로 갈수록 지수로 줄어듦(멀리 잔잔) */
export function attenuation(d) {
  return d <= 0 ? 1 : Math.exp(-d / SHORE.decay);
}

/** 수면 높이(m). d: 해안 거리, s: 해안을 따라 잰 위치(alongShore), t: 초. 마루는 해안 쪽(d 감소)으로 이동 */
export function waveHeight(d, s, t) {
  let h = 0;
  for (const w of WAVES) h += w.amp * Math.sin(w.k * (d + w.tilt * s) + w.omega * t + w.phase);
  return attenuation(d) * h;
}

/** 눈높이 h에서 고도 e°의 하늘이 잔잔한 수면에 비쳐 보이는 지점까지의 수평 거리 = h / tan(e) */
export function reflectionDistance(eyeHeight, elevationDeg) {
  if (!(elevationDeg > 0 && elevationDeg < 90)) throw new RangeError('고도는 0°~90° 사이');
  return eyeHeight / Math.tan((elevationDeg * Math.PI) / 180);
}

/** 해변 높이(m): 해안 거리 d의 함수. 기울기 BEACH_SLOPE로 시작해 바다 쪽 -6 m, 뭍 쪽 +5 m로 완만히 수렴 */
export const BEACH_SLOPE = 0.08;
export function beachHeight(d) {
  const H = d > 0 ? 6 : 5;
  return -H * Math.tanh((BEACH_SLOPE * d) / H);
}

/** 관측자 언덕(가우스 모양). 발밑 땅(해변 경사 + 언덕) = 눈높이 - 1.7 m 가 되도록 언덕 높이를 정함 */
const HILL_SIGMA = 18;
export const HILL = {
  top: SEA_VIEW.eyeHeight - 1.7 - beachHeight(-SHORE.front), // 관측자 자리(해안에서 front m 뭍 쪽)의 해변 높이를 뺌
  sigma: HILL_SIGMA,
};
export function hillHeight(x, z) {
  return HILL.top * Math.exp(-(x * x + z * z) / (2 * HILL.sigma * HILL.sigma));
}

/** 물가에 닿는 땅 높이(잔돌·노이즈 제외). 셰이더가 같은 식으로 물 깊이(거품)를 계산 */
export function shoreTerrainHeight(x, z) {
  return beachHeight(shoreDistance(x, z)) + hillHeight(x, z);
}

/**
 * 파도 소리 세기(0~1): 기본 너울 마루가 해안(d = 0)에 닿는 순간 부서지는 소리가 커지고,
 * 쓸려 올라갔다 내려가는 동안 천천히 줄어듦. 주기 SWELL_PERIOD로 반복(화면 파도와 같은 위상).
 */
export function surfEnvelope(t) {
  const w = WAVES[0];
  // 해안(d=0, s=0)에서 기본 성분의 위상. sin = 1이 마루 도착
  const phase = w.omega * t + w.phase;
  const u = (((phase - Math.PI / 2) / (2 * Math.PI)) % 1 + 1) % 1; // 마루 도착 = 0, 한 주기에 0→1
  const attack = 0.08; // 주기의 8%(0.8초) 동안 커짐
  const rise = u < attack ? Math.sin(((u / attack) * Math.PI) / 2) : 1;
  const fall = u < attack ? 1 : Math.exp(-(u - attack) / 0.28);
  // 다음 마루 직전에 0으로 이어지게(끊김 없이)
  const tail = 1 - Math.pow(u, 6);
  return rise * fall * tail;
}
