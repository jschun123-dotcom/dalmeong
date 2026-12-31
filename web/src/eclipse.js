// 일식(#90·#187, 사람 11/21 13:20): 이 쉼터 달(진짜 달을 1/5 거리, 지구 적도면 궤도 — 결정 018 Q114)에서 보는
// ① 해가 지구 뒤로 숨는 일식 ② 지구 둘레 붉은 고리 ③ 우리 달 그림자가 지구에 떨어지는 것. 순수 계산(DOM·three.js 없음).
// - 시각·주기는 하나의 시계(sky-clock.js)의 해·달 위치에서 저절로 나온다: 적도면 궤도라 해 적위가 작을 때(춘·추분 무렵)만
//   해 한 바퀴(약 59시간)마다 한 번씩 ①과 ③이 생기고, 11월처럼 해 적위가 크면 없다.
// - ① 가림은 '그려진' 지구 크기에 맞춘다(연출 — 실제 크기보다 커서 일식이 더 길고 일식 철이 넓다). 해 원판이 지구 뒤로 들어가는 모습과
//   장면 빛이 어긋나지 않게 하려는 것.
// - ② 고리는 대기 굴절로 휜 햇빛. 빛이 대기를 스쳐 지나며 휘는 최대 각은 지평선 대기차(약 34′, Meeus 16장)의 두 배 ≈ 1.13°.
//   이 거리에서 지구 반지름은 약 4.7°라 그보다 깊이 숨은 해의 빛은 관측자에게 오지 못한다 → 해 쪽 가장자리만 붉게 [추론].
//   그 범위는 실제 각도로 계산해 그려진 크기로 옮긴다. 두께는 보이게 키움(연출).
// - ③ 그림자는 이 상상 달의 실제 본그림자·반그림자 원뿔(해·달 실제 반지름과 거리). 지구 표면 좌표에 그리므로 지구를 크게 그려도 비율은 그대로.

import { EARTH_RADIUS_KM, MOON, moonRaRad, sunEquatorial } from './sky-clock.js';

const DEG = Math.PI / 180;
export const SUN_RADIUS_KM = 696_000;
export const AU_KM = 149_597_870.7;
export const ECLIPSE = {
  sunRadiusDeg: (Math.asin(SUN_RADIUS_KM / AU_KM) / DEG), // 약 0.267°(1 AU)
  bendMaxDeg: (2 * 34) / 60, // 대기를 스쳐 지나는 빛이 휘는 최대 각(지평선 대기차 34′ × 2)
  demoLeadSec: 120, // 시연(?eclipse=): 열고 약 2분 뒤 가장 깊게 — 95배에서 일식 절반 길이가 약 1분이라 열고 1분쯤 뒤 시작
};
/**
 * 붉은 고리 모양(사람이 눈으로 고를 값, Codex e76e684 ②): width = 가장자리 바깥으로 퍼지는 폭(그려진 반지름 단위, 실제 대기는 0.003 남짓 —
 * 보이게 키운 연출), gain = 밝기(1을 넘으면 블룸으로 살짝 번짐). 기본은 추천값, 비교는 ?ringWidth=·?ringGain=
 */
export const RING_DEFAULTS = { width: 0.025, gain: 1.6 };
export const RING_RANGE = { width: [0.003, 0.1], gain: [0.2, 5] };
export function ringOptionsFromQuery(search) {
  let q;
  try { q = new URLSearchParams(search ?? ''); } catch { q = new URLSearchParams(); }
  const pick = (name, key) => {
    const raw = q.get(name);
    const v = Number(raw);
    const [lo, hi] = RING_RANGE[key];
    return raw !== null && raw.trim() !== '' && Number.isFinite(v) && v >= lo && v <= hi ? v : RING_DEFAULTS[key];
  };
  return { width: pick('ringWidth', 'width'), gain: pick('ringGain', 'gain') };
}

// 그림자 원뿔: 거리 t(달 중심에서 해 반대쪽으로)에서 본그림자 반지름 = R달 − t·KU, 반그림자 = R달 + t·KP
export const KU = (SUN_RADIUS_KM - MOON.radiusKm) / AU_KM;
export const KP = (SUN_RADIUS_KM + MOON.radiusKm) / AU_KM;

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * 반지름 r인 원(해)이 반지름 R인 원(지구)에 가려진 넓이 비율(0~1). d = 두 중심 사이 거리(같은 단위, 작은 각이라 평면 근사).
 */
export function coveredFraction(d, R, r) {
  if (d >= R + r) return 0;
  if (d <= R - r) return 1;
  if (d <= r - R) return (R * R) / (r * r);
  const a1 = r * r * Math.acos((d * d + r * r - R * R) / (2 * d * r));
  const a2 = R * R * Math.acos((d * d + R * R - r * r) / (2 * d * R));
  const a3 = 0.5 * Math.sqrt((-d + r + R) * (d + r - R) * (d - r + R) * (d + r + R));
  return (a1 + a2 - a3) / (Math.PI * r * r);
}

/**
 * ① 해가 지구 뒤로. disc = 원판 좌표의 해(skyAt().disc: x 동·y 북·z 지구→관측자), drawnDeg = 그려진 지구 지름(도),
 * realDeg = 그 거리의 실제 지구 지름(도). 반환:
 * - sepDeg: 지구 중심과 해 사이 각, cover: 해 원판이 그려진 지구에 가린 비율(0~1)
 * - sunXY: 원판 면에서 본 해 자리(그려진 지구 반지름 = 1, x 동·y 북), bend: 고리가 보이는 범위(그려진 반지름 단위)
 */
export function sunBehindEarth(disc, drawnDeg, realDeg) {
  const sepDeg = Math.acos(Math.max(-1, Math.min(1, -disc[2]))) / DEG;
  const R = drawnDeg / 2;
  const cover = coveredFraction(sepDeg, R, ECLIPSE.sunRadiusDeg);
  const h = Math.hypot(disc[0], disc[1]);
  const sunXY = h > 1e-12 ? [(disc[0] / h) * (sepDeg / R), (disc[1] / h) * (sepDeg / R)] : [0, 0];
  return { sepDeg, cover, sunXY, bend: ECLIPSE.bendMaxDeg / (realDeg / 2) };
}

/**
 * ② 고리 밝기(0~1): 가장자리 점(원판 면, 그려진 반지름 1)에서 해까지 거리가 bend보다 가까울수록 밝다. 해가 조금이라도 가렸을 때만.
 * 셰이더와 같은 식(시험용).
 */
export function ringAt(limbXY, eb) {
  const d = Math.hypot(limbXY[0] - eb.sunXY[0], limbXY[1] - eb.sunXY[1]);
  const k = Math.max(0, 1 - d / eb.bend);
  return eb.cover > 0 ? k * k * (3 - 2 * k) * Math.min(1, eb.cover * 4) : 0;
}

/**
 * ③ 우리 달 그림자(적도 좌표, 지구 반지름 단위). 반환:
 * - moon: 지구 중심 → 달 중심, axis: 해 반대쪽(그림자 방향) 단위 벡터, rm: 달 반지름, ku·kp: 원뿔 기울기
 * - on: 그림자(반그림자)가 지구에 닿는가, centerT: 지구 중심까지 거리(축 위), umbraKm·penumbraKm: 그 거리의 반지름
 */
export function moonShadow(ms, orbit) {
  const a = moonRaRad(ms, orbit);
  const D = orbit.distanceKm / EARTH_RADIUS_KM;
  const moon = [D * Math.cos(a), D * Math.sin(a), 0];
  const s = sunEquatorial(ms);
  const axis = [-s[0], -s[1], -s[2]];
  const rm = MOON.radiusKm / EARTH_RADIUS_KM;
  const t0 = -dot(moon, axis); // 축 위에서 지구 중심에 가장 가까운 점까지
  const c = [moon[0] + t0 * axis[0], moon[1] + t0 * axis[1], moon[2] + t0 * axis[2]];
  const miss = Math.hypot(...c); // 축과 지구 중심 사이(지구 반지름 단위)
  const penumbra = rm + t0 * KP;
  return {
    moon, axis, rm, ku: KU, kp: KP,
    on: t0 > 0 && miss < 1 + penumbra,
    missR: miss,
    umbraKm: (rm - t0 * KU) * EARTH_RADIUS_KM,
    penumbraKm: penumbra * EARTH_RADIUS_KM,
  };
}

/**
 * 지구 표면 점 p(지구 반지름 단위, 그림자와 같은 좌표)의 그림자 어둠(0 = 햇빛 그대로 ~ 1 = 본그림자). 셰이더와 같은 식.
 * 반그림자 안은 본그림자 쪽으로 갈수록 부드럽게 어두워짐(해가 가려지는 비율의 근사).
 */
export function shadowAt(p, sh) {
  const v = [p[0] - sh.moon[0], p[1] - sh.moon[1], p[2] - sh.moon[2]];
  const t = dot(v, sh.axis);
  if (t <= 0) return 0;
  const perp = Math.hypot(v[0] - t * sh.axis[0], v[1] - t * sh.axis[1], v[2] - t * sh.axis[2]);
  const ru = sh.rm - t * sh.ku;
  const rp = sh.rm + t * sh.kp;
  if (perp >= rp) return 0;
  if (perp <= ru) return 1;
  const k = (rp - perp) / (rp - ru);
  return k * k * (3 - 2 * k);
}

/**
 * 다음 일식 시각 찾기(시연용 ?eclipse=). kind = 'sun'(해가 지구 뒤로, 그려진 크기 기준) | 'shadow'(달 그림자가 지구에).
 * fromMs부터 maxDays 안에서 깊이가 minDepth 이상인 첫 일식의 가장 깊은 시각(ms), 없으면 null. discAt(ms) = 그 시각 원판 좌표의 해.
 * 깊이: 'sun' = 그려진 반지름 + 해 반지름 − 중심 사이 각(도, 해 지름 0.53° 이상이면 다 가림),
 * 'shadow' = 1 + 반그림자 반지름 − 축과 지구 중심 사이(지구 반지름 단위, 반그림자 + 1 이상이면 축이 지구 한가운데).
 * 일식 철 처음·끝은 스치는 일식이라 시연에는 minDepth로 깊은 것을 고른다.
 * 돌려주는 값은 늘 fromMs 이상: 진행 중인 일식은 가장 깊은 때 전이면 그 때, 지났으면 다음 일식.
 */
export function nextEclipseMs(kind, fromMs, orbit, { discAt, drawnDeg, minDepth = 0, maxDays = 400, stepMin = 10 } = {}) {
  const step = stepMin * 60_000;
  const depth = kind === 'sun'
    ? (ms) => drawnDeg / 2 + ECLIPSE.sunRadiusDeg - Math.acos(Math.max(-1, Math.min(1, -discAt(ms)[2]))) / DEG
    : (ms) => {
      const sh = moonShadow(ms, orbit);
      return sh.on ? 1 + sh.penumbraKm / EARTH_RADIUS_KM - sh.missR : -1;
    };
  const end = fromMs + maxDays * 86_400_000;
  for (let t = fromMs; t < end; t += step) {
    if (depth(t) <= 0) continue;
    // 진행 중인 일식의 가장 깊은 때가 이미 지났으면(시작부터 얕아지는 중) 그 일식은 건너뜀 — 과거 시각을 돌려주지 않음(#252 Codex a2ca919 ①)
    if (t === fromMs && depth(t + 60_000) < depth(t)) {
      while (t < end && depth(t) > 0) t += step;
      continue;
    }
    // 들어간 뒤 가장 깊은 곳까지(깊이가 줄기 시작하면 멈춤), 그 앞뒤 한 칸을 1분 간격으로 다듬음(fromMs보다 앞으로는 안 감)
    let best = t;
    while (depth(best + step) > depth(best)) best += step;
    const lo = Math.max(fromMs, best - step);
    let top = lo;
    for (let u = lo; u <= best + step; u += 60_000) if (depth(u) > depth(top)) top = u;
    if (depth(top) >= minDepth) return top;
    t = top + 6 * 3_600_000; // 얕은 일식은 건너뜀(다음 것은 약 59시간 뒤)
  }
  return null;
}

/**
 * 시연용: 화면 시각이 targetMs − leadSec(실제 초)×speed가 되도록 하는 서버 시각(ms). 바퀴 처음 1/speed 안에 들어가
 * 열고 leadSec초 뒤 일식이 가장 깊음. screenTimeMs(서버) = 서버 − S·(1 − 바퀴 위치)와 같은 식(sky-clock.js).
 */
export function serverMsForScreen(targetMs, orbit, speed, leadSec = ECLIPSE.demoLeadSec) {
  const S = orbit.synodicMs;
  const lap = S / (speed - 1);
  const want = targetMs - leadSec * 1000 * speed;
  const k = Math.floor((want + S) / lap);
  const p = (want + S - k * lap) / (lap + S);
  return k * lap + p * lap;
}
