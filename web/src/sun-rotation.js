// 태양 표면 보간(#12): 사진 두 장 사이를 '태양 차등 회전 모형'으로 돌려 채운다 (연출: 자전 모형 보간).
// 실제 사진 사이 시각의 표면은 찍힌 적이 없으므로, 앞 사진을 앞으로·뒤 사진을 뒤로 그 시간만큼 돌려 겹친다.
// 사진이 빠진 구간(몇 시간 비어도)도 같은 방법으로 메우고, 한 바퀴 끝(지금 → 7일 전 처음)도 거꾸로 감아 이어 간다.
// 이 파일은 three.js와 무관한 순수 함수(계약 테스트 대상)와, 같은 식의 GLSL.
//
// 모형: 항성 자전 각속도 ω(φ) = A + B·sin²φ + C·sin⁴φ (°/일, Snodgrass & Ulrich 1990, 도플러 측정).
// 적도 14.71°/일 = 24.5일(약 25일), 위도가 높을수록 느림(위도 60°에서 약 31일). 지구(SDO) 쪽에서 보면 지구가 공전하는 만큼
// 덜 돈 것처럼 보이므로 0.9856°/일을 뺀다(회합 자전, 적도 약 26.2일).
// 근사: 사진 위쪽 = 태양 북쪽(SDO 사진 그대로), 자전축이 시선 쪽으로 기운 각(B0, 최대 7.25°)은 0으로 둠.

export const SUN_ROTATION = {
  A: 14.713,
  B: -2.396,
  C: -1.787,
  earthDegPerDay: 0.9856, // 지구 공전(360° / 365.25일)
  edge: 0.15, // 뒤쪽에서 돌아 나온 곳(사진에 없던 곳)을 이 깊이(원판 반지름 1 기준 z)에 걸쳐 흐리게 넘김
  easeSec: 1.5, // 망원으로 들어가고 나올 때 보간을 이 시간에 걸쳐 켜고 끔(툭 바뀌지 않게)
};

const DAY_MS = 86_400_000;
const RAD = Math.PI / 180;

/** 위도(°)에서 지구 쪽에서 본(회합) 자전 각속도, °/일 */
export function synodicRateDegPerDay(latDeg) {
  const s2 = Math.sin(latDeg * RAD) ** 2;
  return SUN_ROTATION.A + SUN_ROTATION.B * s2 + SUN_ROTATION.C * s2 * s2 - SUN_ROTATION.earthDegPerDay;
}

/** 위도(°)에서 한 바퀴 일수. sidereal = true면 별 기준(지구 공전을 빼지 않음) */
export function rotationPeriodDays(latDeg, sidereal = false) {
  const r = synodicRateDegPerDay(latDeg) + (sidereal ? SUN_ROTATION.earthDegPerDay : 0);
  return 360 / r;
}

/**
 * 원판 위 점 (x, y)(태양 반지름 1, x 오른쪽 = 서쪽, y 위 = 북쪽)이 dtDays일 전 사진에서 어디에 있었는지.
 * 표면은 동쪽(왼쪽)에서 서쪽(오른쪽)으로 돌므로, 지금 경도 λ의 점은 dt일 전에는 λ − ω·dt에 있었다.
 * 반환 { x, y, visible }: visible = 그 사진에서 보이는 앞면이었는지(0~1, 가장자리에서 부드럽게). 원판 밖이면 그대로·1
 */
export function sourceOnDisk(x, y, dtDays) {
  const r2 = x * x + y * y;
  if (r2 >= 1) return { x, y, visible: 1 };
  const z = Math.sqrt(1 - r2);
  const lat = Math.asin(y);
  const lon = Math.atan2(x, z);
  const lon0 = lon - synodicRateDegPerDay(lat / RAD) * RAD * dtDays;
  const c = Math.cos(lat);
  const z0 = c * Math.cos(lon0);
  return { x: c * Math.sin(lon0), y, visible: smoothstep(z0, 0, SUN_ROTATION.edge) };
}

function smoothstep(v, a, b) {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * 지금 들고 있는 두 장(pair = [a, b])을 보여 줄 시각으로 돌릴 양.
 * 반환 { dtA, dtB(일), mix(0 = a만, 1 = b만) }. 사진이 아직 안 받아져 직전 두 장을 들고 있어도(빠진 구간) 보여 줄 시각까지 돌린다.
 * clock: timelapse.js 시계({ phase, hoursAgo, ret }). 'return'(지금 → 처음)은 a = 마지막, b = 처음:
 * 마지막 사진을 거꾸로 ret·전체 시간만큼, 처음 사진을 앞으로 (1 − ret)·전체 시간만큼 돌려 겹친다(두 겹으로 보이지 않게).
 */
export function rotationTimes(frames, pair, clock) {
  const n = frames.length;
  if (n === 0 || !pair || pair.length < 2) return { dtA: 0, dtB: 0, mix: 0 };
  const [a, b] = pair;
  const tA = frames[a].t, tB = frames[b].t;
  if (clock.phase === 'return' && a === n - 1 && b === 0) {
    const spanDays = (tA - tB) / DAY_MS;
    return { dtA: -clock.ret * spanDays, dtB: (1 - clock.ret) * spanDays, mix: clock.ret };
  }
  const target = frames[n - 1].t - clock.hoursAgo * 3_600_000;
  const mix = tB > tA ? Math.min(1, Math.max(0, (target - tA) / (tB - tA))) : 0;
  return { dtA: (target - tA) / DAY_MS, dtB: (target - tB) / DAY_MS, mix };
}

const f = (v) => (Number.isInteger(v) ? `${v}.0` : String(v));

/** 같은 식의 GLSL. sunRotSample(텍스처, uv, 원판 반지름(uv), dt일) → (rgb, 보이는 정도) */
export const SUN_ROTATION_GLSL = /* glsl */ `
  vec4 sunRotSample(sampler2D tex, vec2 uv, float diskR, float dtDays) {
    vec2 q = (uv - 0.5) / diskR;
    float r2 = dot(q, q);
    if (r2 >= 1.0) return vec4(texture2D(tex, uv).rgb, 1.0); // 원판 밖(코로나)은 돌리지 않음
    float z = sqrt(1.0 - r2);
    float lat = asin(q.y);
    float s2 = q.y * q.y;
    float w = (${f(SUN_ROTATION.A)} + ${f(SUN_ROTATION.B)} * s2 + ${f(SUN_ROTATION.C)} * s2 * s2 - ${f(SUN_ROTATION.earthDegPerDay)}) * ${RAD};
    float lon0 = atan(q.x, z) - w * dtDays;
    float c = cos(lat);
    vec2 p = vec2(c * sin(lon0), q.y);
    float vis = smoothstep(0.0, ${f(SUN_ROTATION.edge)}, c * cos(lon0));
    return vec4(texture2D(tex, 0.5 + p * diskR).rgb, vis);
  }
`;
