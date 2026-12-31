// 하나의 시계로 해·지구 낮밤·구름·장면 빛 (결정 017 Q91, #43). 순수 함수라 테스트할 수 있다.
//
// 원판 좌표(aurora-geo.js와 같음): x = 동쪽, y = 북쪽, z = 위성(관측자) 쪽. 지구 원판(earth.js)의 group 좌표와 같다.
//
// 해 방향(결정 015 원칙 '시각은 실제, 배치는 연출'):
// - 하루 중 자리(자전축 둘레 각 = 시각)는 실제: 시계 시각의 태양 바로 아래 점(subsolarPoint)에서 계산한다.
//   위성 바로 아래가 정오면 해는 관측자 등 뒤(지구는 꽉 참), 자정이면 지구 뒤쪽 가까이(초승달).
// - 높이(적위)만 연출: 실제 11월 해는 적위 약 −20°라 이 장면(지구가 지평선 위 17°)에서는 하루 내내 바닥 아래다.
//   그래서 적위를 STAGE_DEC_DEG로 바꿔 지평선 위를 돌게 한다. 위성 바로 아래 정오 무렵 몇 시간만 지평선 아래(밤,
//   그때 하늘에는 꽉 찬 지구가 떠서 지구광이 바닥을 비춤 — 달의 앞면에서 보는 밤과 같은 이치).
// - 지구 낮밤 경계는 화면의 해 방향으로 계산한다(밝은 면이 보이는 해 쪽을 향하도록). 그래서 낮밤의 경도(시각)는
//   실제이고, 남북 기울기는 연출 적위를 따른다.
import { ecefToDisc, latLonToEcef, subsolarPoint } from './aurora-geo.js';

const DEG = Math.PI / 180;
export const HOUR_MS = 3_600_000;
export const DAY_MS = 24 * HOUR_MS;

/** 연출 적위(도). 14°: 하루 48분 중 약 9분(실제 4.7시간) 밤, 자정 무렵 해는 지구 중심에서 14°(가장자리 밖) */
export const STAGE_DEC_DEG = 14;

/** 지구 그림자(원판 셰이더 earth-shade.js와 같은 값). 해 천정각 dayFullDeg 안 = 낮(1), nightDeg 밖 = 밤(night) */
export const EARTH_SHADE = { dayFullDeg: 84, nightDeg: 98, night: 0.05 };

/** 실제 해 방향(원판 좌표 단위 벡터): 시각 date의 태양 바로 아래 점 */
export function realSunDisc(date, satLonDeg) {
  const s = subsolarPoint(date);
  return ecefToDisc(latLonToEcef(s.latDeg, s.lonDeg), satLonDeg);
}

/** 실제 해의 자전축 둘레 각(시각)은 그대로, 적위만 decDeg로 바꾼 방향 */
export function stagedSunDisc(realDisc, decDeg = STAGE_DEC_DEG) {
  const h = Math.atan2(realDisc[0], realDisc[2]); // 0 = 위성 바로 아래가 정오, +90° = 해가 동쪽
  const d = decDeg * DEG;
  return [Math.cos(d) * Math.sin(h), Math.sin(d), Math.cos(d) * Math.cos(h)];
}

/** 화면의 해 방향(원판 좌표): 시계 시각 하나로 정해진다 */
export function sunDiscAt(date, satLonDeg, decDeg = STAGE_DEC_DEG) {
  return stagedSunDisc(realSunDisc(date, satLonDeg), decDeg);
}

/** 관측자 쪽에서 본 지구 원판 중 밝은 부분의 비율(0 = 그믐, 0.5 = 반달, 1 = 꽉 참). 먼 관측자 근사 */
export function litFraction(sunDisc) {
  return (1 + sunDisc[2]) / 2;
}

/** 원판에서 밝은 면이 향하는 방향(2D 단위 벡터, x 동 y 북). 해가 정확히 앞·뒤면 null */
export function litSide(sunDisc) {
  const n = Math.hypot(sunDisc[0], sunDisc[1]);
  return n < 1e-9 ? null : [sunDisc[0] / n, sunDisc[1] / n];
}

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 지구 표면 점 p(단위 벡터)의 햇빛 0~1 (경계는 부드럽게). 셰이더와 같은 식 */
export function daylightAt(p, sunDisc, shade = EARTH_SHADE) {
  const c = p[0] * sunDisc[0] + p[1] * sunDisc[1] + p[2] * sunDisc[2];
  const k = smoothstep(Math.cos(shade.nightDeg * DEG), Math.cos(shade.dayFullDeg * DEG), c);
  return shade.night + (1 - shade.night) * k;
}

/**
 * 바닥·바다 빛(연출, 결정 011 지구광). elevDeg = 장면 지평선에 대한 해 높이, lit = 지구 밝은 비율.
 * 해: 지평선 아래면 꺼지고(−2° → 10°에서 천천히 켜짐), 낮을수록 따뜻한 색.
 * 지구광: 지구 쪽에서 밝은 비율만큼(꽉 찬 지구가 뜨는 밤에 가장 밝음). 별빛: 늘 조금(아주 어둡지 않게).
 * #202 밤 지구빛(사람 11/21 밤 "실제 계산대로"): 보름 지구가 반사한 햇빛은 실제 거리에서 60~75 mW/m²(Glenar 외 2019,
 * Icarus 321) = 햇빛의 약 1/20,000. lux로는 약 6 lux, 1/5 거리면 25배 ≈ 160 lux [추론: 시감 효율이 햇빛과 같다고 가정].
 * 여기까지가 물리 계산이고, 아래 화면 밝기는 따로 고른 연출: 화면은 햇빛과의 1:800 비율을 그대로 못 담으므로 '눈이 밤에
 * 적응한 만큼' 올려, 지구 높이(20°)에서 평평한 바닥이 낮(해 20°)의 약 절반 밝기(1 stop 어둡게)가 되게 함.
 */
export const SCENE_LIGHT = {
  sun: 2.2, warm: [1.0, 0.72, 0.48], earth: 1.2, ambientNight: 0.08, ambientDay: 0.12,
  riseDeg: [-2, 10], warmDeg: [3, 20],
};
export function sceneLight(elevDeg, lit, L = SCENE_LIGHT) {
  const up = smoothstep(L.riseDeg[0], L.riseDeg[1], elevDeg);
  const w = 1 - smoothstep(L.warmDeg[0], L.warmDeg[1], elevDeg);
  return {
    sun: L.sun * up,
    sunColor: [0, 1, 2].map((i) => 1 + (L.warm[i] - 1) * w),
    earth: L.earth * lit,
    ambient: L.ambientNight + (L.ambientDay - L.ambientNight) * up,
  };
}

/**
 * 구름 사진(촬영 시각 순, t = ms)에서 시계 시각 tMs에 쓸 두 장과 섞는 비율. 사진은 periodMs(하루) 주기로 본다:
 * 시계 시각과 하루 중 같은 시각의 사진(가장 최근 하루 안)을 고르고, 마지막 장 → 첫 장 사이(하루가 넘어가는 곳)도
 * 두 장을 섞어 넘긴다(툭 바뀌지 않게). 반환 { a, b, mix, shown }(mix 0 = a만).
 */
export function cloudBlendAt(frames, tMs, periodMs = DAY_MS) {
  const n = frames.length;
  if (n === 0) return null;
  if (n === 1) return { a: 0, b: 0, mix: 0, shown: 0 };
  const last = frames[n - 1].t;
  const x = last - ((((last - tMs) % periodMs) + periodMs) % periodMs); // (last − 하루, last]
  if (x < frames[0].t) {
    const from = last - periodMs; // 하루 전의 마지막 장
    const mix = (x - from) / (frames[0].t - from);
    return { a: n - 1, b: 0, mix, shown: mix < 0.5 ? n - 1 : 0 };
  }
  let i = 0;
  while (i < n - 2 && frames[i + 1].t <= x) i++;
  if (x >= last) return { a: n - 1, b: n - 1, mix: 0, shown: n - 1 };
  const mix = (x - frames[i].t) / (frames[i + 1].t - frames[i].t);
  return { a: i, b: i + 1, mix, shown: mix < 0.5 ? i : i + 1 };
}

/** 받아 둘 구름 사진 번호: 지금 섞는 두 장 + 다음 두 장(하루 주기로 이어짐) */
export function cloudFramesToKeep(blend, n, ahead = 2) {
  if (!blend || n === 0) return [];
  const want = [blend.a, blend.b];
  for (let k = 1; k <= ahead; k++) want.push((blend.b + k) % n);
  return [...new Set(want)];
}

/**
 * 원판 좌표 → 장면 방향. 지구 원판은 관측자를 향하고(z = −지구 방향) 북쪽이 위(y = imageUpScene)라
 * x(동쪽) = y × z. main.js의 earth.group.lookAt과 같은 축.
 */
export function discToScene(v, earthDirScene, imageUpScene) {
  const z = earthDirScene.map((c) => -c);
  const y = imageUpScene;
  const x = [y[1] * z[2] - y[2] * z[1], y[2] * z[0] - y[0] * z[2], y[0] * z[1] - y[1] * z[0]];
  return [0, 1, 2].map((i) => v[0] * x[i] + v[1] * y[i] + v[2] * z[i]);
}
