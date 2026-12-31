// 행성 7개(수성·금성·화성·목성·토성, #232 천왕성·해왕성)와 목성 위성 4개: 화면 시각(하나의 시계, 결정 018)의 실제 위치·밝기·크기 (#179).
// DOM·three.js와 무관한 순수 계산(계약 테스트 대상, 기대값은 JPL Horizons).
// - 궤도: JPL "Approximate Positions of the Planets"(E. M. Standish, 1800~2050년 궤도 요소, 공개 자료) — 케플러 방정식을 풀어
//   해 중심 위치(J2000 황도) → 적도(J2000 = 별 목록과 같은 틀). 지구 대신 지구-달 질량중심을 씀(차이 4,700 km — 금성에서도 0.01° 미만)
// - 관측자: 1/5 거리 달 위(지구 중심에서 약 7만 7천 km) — 시차를 넣음(금성이 가까울 때 약 0.1°)
// - 밝기: 등급식(Mallama·Hilton 2018을 줄인 꼴, 위상각 i), 크기: 실제 적도 지름 ÷ 거리
// - 목성 위성: Meeus 『Astronomical Algorithms』 44장 저정밀식(빛 시간 포함)
// 무시하는 것: 광행차·장동, 위성의 그림자·식(목성 앞뒤로 지날 때)

const DEG = Math.PI / 180;
const DAY_MS = 86_400_000;
const J2000 = Date.UTC(2000, 0, 1, 12);
export const AU_KM = 149_597_870.7;
const OBLIQUITY_J2000 = 23.43928 * DEG;

// [a(AU), e, I, L, 근일점 경도 ϖ, 승교점 Ω](도) 와 100년당 변화 — Standish 표 1
const ELEMENTS = {
  mercury: [[0.38709927, 0.20563593, 7.00497902, 252.2503235, 77.45779628, 48.33076593],
    [0.00000037, 0.00001906, -0.00594749, 149472.67411175, 0.16047689, -0.12534081]],
  venus: [[0.72333566, 0.00677672, 3.39467605, 181.9790995, 131.60246718, 76.67984255],
    [0.0000039, -0.00004107, -0.0007889, 58517.81538729, 0.00268329, -0.27769418]],
  earth: [[1.00000261, 0.01671123, -0.00001531, 100.46457166, 102.93768193, 0.0],
    [0.00000562, -0.00004392, -0.01294668, 35999.37244981, 0.32327364, 0.0]],
  mars: [[1.52371034, 0.0933941, 1.84969142, -4.55343205, -23.94362959, 49.55953891],
    [0.00001847, 0.00007882, -0.00813131, 19140.30268499, 0.44441088, -0.29257343]],
  jupiter: [[5.202887, 0.04838624, 1.30439695, 34.39644051, 14.72847983, 100.47390909],
    [-0.00011607, -0.00013253, -0.00183714, 3034.74612775, 0.21252668, 0.20469106]],
  saturn: [[9.53667594, 0.05386179, 2.48599187, 49.95424423, 92.59887831, 113.66242448],
    [-0.0012506, -0.00050991, 0.00193609, 1222.49362201, -0.41897216, -0.28867794]],
  uranus: [[19.18916464, 0.04725744, 0.77263783, 313.23810451, 170.9542763, 74.01692503],
    [-0.00196176, -0.00004397, -0.00242939, 428.48202785, 0.40805281, 0.04240589]],
  neptune: [[30.06992276, 0.00859048, 1.77004347, -55.12002969, 44.96476227, 131.78422574],
    [0.00026291, 0.00005105, 0.00035372, 218.45945325, -0.32241464, -0.00508664]],
};

/**
 * 보이는 행성 7개(천왕성은 맨눈 한계 근처 5.7등급, 해왕성 7.8등급은 망원으로 — 명왕성은 너무 어두워 뺌, 결정 018). 지름(km): 적도·극(IAU), 자전축: 북극 적경·적위(IAU WGCCRE 2015, J2000), 등급식: V(1,0)과 위상 계수.
 * color: 맨눈 점 색(sRGB, 실제 색에 가깝게). 이름은 화면 표시(글자 최소)
 */
export const PLANETS = {
  mercury: { name: '수성', eqKm: 4880.6, polarKm: 4880.6, pole: [281.0103, 61.4155], color: [0.86, 0.8, 0.72] },
  venus: { name: '금성', eqKm: 12103.6, polarKm: 12103.6, pole: [272.76, 67.16], color: [1.0, 0.96, 0.86] },
  mars: { name: '화성', eqKm: 6792.4, polarKm: 6752.4, pole: [317.269202, 54.432516], color: [1.0, 0.72, 0.52] },
  jupiter: { name: '목성', eqKm: 142984, polarKm: 133708, pole: [268.056595, 64.495303], color: [1.0, 0.93, 0.82] },
  saturn: { name: '토성', eqKm: 120536, polarKm: 108728, pole: [40.589, 83.537], color: [1.0, 0.9, 0.7] },
  uranus: { name: '천왕성', eqKm: 51118, polarKm: 49946, pole: [257.311, -15.175], color: [0.72, 0.9, 0.93] },
  neptune: { name: '해왕성', eqKm: 49528, polarKm: 48682, pole: [299.36, 43.46], color: [0.55, 0.7, 1.0] },
};
export const PLANET_KEYS = Object.keys(PLANETS);

/** 토성 고리(km, 토성 중심에서): 실제 반지름. 맨 안 C고리 ~ A고리 바깥, 카시니 간극(Voyager·Cassini 측정값) */
export const SATURN_RINGS = { cInner: 74_658, bInner: 92_000, cassiniInner: 117_580, aInner: 122_170, aOuter: 136_775 };

const norm360 = (a) => ((a % 360) + 360) % 360;
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** J2000 황도 → J2000 적도 */
export function eclToEq([x, y, z]) {
  const c = Math.cos(OBLIQUITY_J2000), s = Math.sin(OBLIQUITY_J2000);
  return [x, c * y - s * z, s * y + c * z];
}

/** 적경·적위(도) → 적도 단위 벡터 */
export function raDecToEq(raDeg, decDeg) {
  const a = raDeg * DEG, d = decDeg * DEG;
  return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
}

/** 적도 벡터 → 적경(0~360)·적위(도) */
export function eqToRaDec(v) {
  const [x, y, z] = unit(v);
  return { raDeg: norm360(Math.atan2(y, x) / DEG), decDeg: Math.asin(Math.max(-1, Math.min(1, z))) / DEG };
}

/** 해 중심 위치(AU, J2000 적도). key = PLANETS 또는 'earth'(지구-달 질량중심) */
export function heliocentricEq(key, ms) {
  const [el0, rate] = ELEMENTS[key];
  const T = (ms - J2000) / DAY_MS / 36525;
  const [a, e, I, L, wbar, node] = el0.map((v, i) => v + rate[i] * T);
  const w = wbar - node; // 근일점 인수
  let M = norm360(L - wbar);
  if (M > 180) M -= 360;
  // 케플러 방정식 M = E − e·sin E (라디안)
  const Mr = M * DEG;
  let E = Mr + e * Math.sin(Mr);
  for (let k = 0; k < 8; k++) E -= (E - e * Math.sin(E) - Mr) / (1 - e * Math.cos(E));
  const xp = a * (Math.cos(E) - e);
  const yp = a * Math.sqrt(1 - e * e) * Math.sin(E);
  const cw = Math.cos(w * DEG), sw = Math.sin(w * DEG);
  const cO = Math.cos(node * DEG), sO = Math.sin(node * DEG);
  const cI = Math.cos(I * DEG), sI = Math.sin(I * DEG);
  const ecl = [
    (cw * cO - sw * sO * cI) * xp + (-sw * cO - cw * sO * cI) * yp,
    (cw * sO + sw * cO * cI) * xp + (-sw * sO + cw * cO * cI) * yp,
    sw * sI * xp + cw * sI * yp,
  ];
  return eclToEq(ecl);
}

/** 등급(V): 거리 r(해–행성)·Δ(관측자–행성) AU, 위상각 i(도). 토성은 고리 기울기 B(도)를 더함 */
export function apparentMag(key, r, delta, i, ringTiltDeg = 0) {
  const d = 5 * Math.log10(r * delta);
  switch (key) {
    case 'mercury': return -0.613 + d + 6.328e-2 * i - 1.6336e-3 * i ** 2 + 3.3644e-5 * i ** 3 - 3.4265e-7 * i ** 4 + 1.6893e-9 * i ** 5 - 3.0334e-12 * i ** 6;
    case 'venus': return i < 163.7
      ? -4.384 + d - 1.044e-3 * i + 3.687e-4 * i ** 2 - 2.814e-6 * i ** 3 + 8.938e-9 * i ** 4
      : 236.05828 + d - 2.81914 * i + 8.39034e-3 * i ** 2;
    case 'mars': return -1.601 + d + 2.267e-2 * i - 1.302e-4 * i ** 2;
    case 'jupiter': return -9.395 + d - 3.7e-4 * i + 6.16e-4 * i ** 2;
    case 'uranus': return -7.11 + d + 6.587e-3 * i + 1.045e-4 * i ** 2; // 자전축 기울기에 따른 항(±0.1등급 안)은 뺌
    case 'neptune': return -7.0 + d; // 위상각이 2° 안이라 위상 항 없음
    case 'saturn': { const sb = Math.sin(Math.abs(ringTiltDeg) * DEG); return -8.914 + d - 1.825 * sb + 0.026 * i - 0.378 * sb * Math.exp(-2.25 * i); }
    default: return NaN;
  }
}

/**
 * 화면 시각 ms의 행성 7개. observerKm = 지구 중심에서 본 관측자 위치(km, J2000 적도 — 1/5 거리 달 위).
 * 반환 { 키: { dirEq(관측자 → 행성 단위), toSunEq(행성 → 해 단위), poleEq, deltaAu, rAu, phaseDeg, illum(밝은 비율),
 *   mag, diamArcsec(적도 지름의 겉보기), ringTiltDeg(토성만: 관측자에게 보이는 고리 기울기 B) } }
 */
export function planetsAt(ms, observerKm = [0, 0, 0]) {
  const earth = heliocentricEq('earth', ms);
  const obs = earth.map((c, k) => c + observerKm[k] / AU_KM);
  const out = {};
  for (const key of PLANET_KEYS) {
    const p = heliocentricEq(key, ms);
    const rel = sub(p, obs);
    const deltaAu = len(rel);
    const rAu = len(p);
    const dirEq = unit(rel);
    const toSunEq = unit(p.map((c) => -c));
    const phaseDeg = Math.acos(Math.max(-1, Math.min(1, dot(toSunEq, dirEq.map((c) => -c))))) / DEG;
    const poleEq = raDecToEq(...PLANETS[key].pole);
    const ringTiltDeg = key === 'saturn' ? Math.asin(Math.max(-1, Math.min(1, -dot(poleEq, dirEq)))) / DEG : 0;
    out[key] = {
      dirEq, toSunEq, poleEq, deltaAu, rAu, phaseDeg,
      illum: (1 + Math.cos(phaseDeg * DEG)) / 2,
      mag: apparentMag(key, rAu, deltaAu, phaseDeg, ringTiltDeg),
      diamArcsec: (2 * Math.atan(PLANETS[key].eqKm / 2 / (deltaAu * AU_KM))) / DEG * 3600,
      ringTiltDeg,
    };
  }
  return out;
}

/** 목성 위성 4개: 이름·밝기(V(1,0), 위상 무시) */
export const GALILEAN = [
  { key: 'io', name: '이오', v10: -1.68 },
  { key: 'europa', name: '유로파', v10: -1.41 },
  { key: 'ganymede', name: '가니메데', v10: -2.09 },
  { key: 'callisto', name: '칼리스토', v10: -1.05 },
];

/**
 * 목성 위성 4개의 겉보기 자리(Meeus 44장 저정밀). X(서쪽 +)·Y(목성 북극 쪽 +)는 목성 적도 반지름 단위.
 * jupiter = planetsAt(...).jupiter. 반환 [{ key, name, x, y, dirEq, mag }]
 */
export function galileanMoons(ms, jupiter) {
  const d = (ms - J2000) / DAY_MS + 0.0008; // JDE − 2451545 (TT − UT ≈ 69초)
  const s = (a) => Math.sin(a * DEG);
  const c = (a) => Math.cos(a * DEG);
  const V = 172.74 + 0.00111588 * d;
  const M = 357.529 + 0.9856003 * d;
  const N = 20.02 + 0.0830853 * d + 0.329 * s(V);
  const J = 66.115 + 0.9025179 * d - 0.329 * s(V);
  const A = 1.915 * s(M) + 0.02 * s(2 * M);
  const B = 5.555 * s(N) + 0.168 * s(2 * N);
  const K = J + A - B;
  const R = 1.00014 - 0.01671 * c(M) - 0.00014 * c(2 * M);
  const r = 5.20872 - 0.25208 * c(N) - 0.00611 * c(2 * N);
  const delta = Math.sqrt(r * r + R * R - 2 * r * R * c(K));
  const psi = Math.asin((R / delta) * s(K)) / DEG;
  const lam = 34.35 + 0.083091 * d + 0.329 * s(V) + B;
  const Ds = 3.12 * s(lam + 42.8);
  const De = Ds - 2.22 * s(psi) * c(lam + 22) - 1.3 * ((r - delta) / delta) * s(lam - 100.5);
  const t = d - delta / 173;
  let u1 = 163.8069 + 203.4058646 * t + psi - B;
  let u2 = 358.414 + 101.2916335 * t + psi - B;
  let u3 = 5.7176 + 50.234518 * t + psi - B;
  let u4 = 224.8092 + 21.48798 * t + psi - B;
  const G = 331.18 + 50.310482 * t;
  const H = 87.45 + 21.569231 * t;
  const k12 = 2 * (u1 - u2), k23 = 2 * (u2 - u3);
  u1 += 0.473 * s(k12);
  u2 += 1.065 * s(k23);
  u3 += 0.165 * s(G);
  u4 += 0.843 * s(H);
  const radii = [5.9057 - 0.0244 * c(k12), 9.3966 - 0.0882 * c(k23), 14.9883 - 0.0216 * c(G), 26.3627 - 0.1939 * c(H)];
  const us = [u1, u2, u3, u4];
  // 하늘에 놓기: 시선(관측자 → 목성) 수직 평면에서 n = 목성 북극의 투영, 동쪽 = n × 시선, 서쪽 = −동쪽
  const los = jupiter.dirEq;
  const n = unit(sub(jupiter.poleEq, los.map((v) => v * dot(jupiter.poleEq, los))));
  const east = cross(n, los);
  const rjRad = PLANETS.jupiter.eqKm / 2 / (jupiter.deltaAu * AU_KM); // 목성 반지름의 겉보기 각(라디안)
  return GALILEAN.map((g, i) => {
    const x = radii[i] * s(us[i]);
    const y = -radii[i] * c(us[i]) * s(De);
    const dirEq = unit(los.map((v, k) => v + (-x * east[k] + y * n[k]) * rjRad));
    return { key: g.key, name: g.name, x, y, dirEq, mag: g.v10 + 5 * Math.log10(jupiter.rAu * jupiter.deltaAu) };
  });
}

/** 두 단위 벡터 사이 각(도) */
export const sepDeg = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) / DEG;
