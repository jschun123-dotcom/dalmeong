// 하늘 시계 하나 (#187, 결정 018 Q114 확정 11/21 04:30·04:45·04:50). DOM·three.js와 무관한 순수 계산(계약 테스트 대상).
//
// 설정(상상은 거리 하나): 진짜 달(같은 얼굴·조석 고정)을 진짜 거리의 1/5(약 76,900 km)에 두고, 지구 적도면 원궤도로 공전시킨다.
// 나머지는 그 궤도의 물리대로 저절로 나온다.
// - 공전 주기(케플러 3법칙, 지구+달 GM) ≈ 58.6시간, 해 한 바퀴(삭망) ≈ 59.0시간, 달에서 본 지구 자전 ≈ 40.5시간
// - 빨리 감기 하나(기본 95배, 사람 11/22 확정 — 59배에서): 해 한 바퀴 ≈ 화면 37분, 지구 자전 ≈ 26분, 별·구름·해 표면·오로라·바다 모두 같은 화면 시각
// - 화면 시각 = 지금 − 해 한 바퀴(≈59시간) × (1 − 바퀴 위치): 바퀴 끝은 늘 그때의 '지금'. 이음매에서 화면 시각이 정확히
//   해 한 바퀴만큼 되돌아가므로 해·지구 위상은 같은 자리(튀지 않음), 지구 자전·구름만 다른 자리 → 그것만 몇 초 흐림
// - 기준은 room 서버 시각 → 모두 같은 하늘
// 관측자(사람 11/21 14:10 → 14:50): 지구 중심이 지평선 위 **약 20°**(사람 11/21 밤, 13°에서 바꿈. ?earthAlt=로 8·10·13·17 비교)에 뜨는 달 가장자리 중 **달 위도 약 60°N**(동쪽, ?lat=로 비교).
// 달 자전축 = 궤도면의 수직 = 천구 북극이라 낮밤은 지구처럼 위도와 계절을 따른다: 해 적위 δ일 때 낮의 비율 = acos(−tan 위도 · tan δ)/π
// (11월 δ ≈ −20°면 약 28% — 겨울엔 낮이 짧음, 6월엔 약 72%). 지구 북쪽은 위에서 약 30° 기운다(적도 가장자리면 옆으로 누움 — 둘 다 사실).
// 천체력: 해는 저정밀식(약 0.01°, Meeus 25장 요약), 항성시는 IAU 근사식. 세차·장동·광행차·시차(해)는 무시.

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
const DEG = Math.PI / 180;

export const MOON = { realKm: 384_400, radiusKm: 1737.4 };
export const EARTH_RADIUS_KM = 6371;
const GM_EARTH_MOON = 398_600.4418 + 4_902.8; // km³/s², 두 몸 문제(지구 + 달)
export const EARTH_SIDEREAL_MS = 23.9344696 * HOUR_MS; // 지구 항성일
export const YEAR_SIDEREAL_MS = 365.256363 * DAY_MS; // 항성년(해가 별 사이를 한 바퀴)
export const HIMAWARI_LON_DEG = 140.7;
/**
 * 이 쉼터 달의 자전축(적도 좌표, 한 곳에서만 정함): 지구 적도면 궤도(결정 018 Q114)라 궤도면 수직 = 천구 북극.
 * 연출의 결과 — 실제 달 자전축은 황도 극 근처(황도면에서 약 1.5° 기욺)라 다름. 하늘이 도는 축이자 나침반의 북(#232).
 */
export const MOON_SPIN_AXIS_EQ = Object.freeze([0, 0, 1]);
/** 궤도 기준 시각: 이때 달이 동경 140.7°(히마와리) 바로 위. 사람 11/21: 11/24 15:00 KST(발표 날 오후) */
export const ORBIT_EPOCH_MS = Date.UTC(2026, 10, 24, 6, 0);
export const SKY_DEFAULTS = { moonDiv: 5, speed: 95, earthDeg: 20, earthElevDeg: 20, latDeg: 60 }; // 사람 11/21 밤: 높이 20°·크기 20°(13°·12°에서) — 아래 끝이 지평선 위 10°
export const EARTH_ALT_RANGE = [3, 20]; // ?earthAlt= 허용 범위(도): 20°까지면 쉼터가 지구 바로 아래 점에서 약 69° 넘어 위도 60°를 둘 수 있음
export const LAT_MAX_DEG = 70; // 지구 높이 17°인 자리는 지구 바로 아래 점에서 약 73° — 그보다 높은 위도는 없음
export const SEAM = { fadeSec: 3 }; // 이음매 앞뒤 3초씩 흐려졌다 밝아짐

/**
 * 비교용 주소 옵션(결정 018): ?moon=N(진짜 거리의 1/N, 1~9) 또는 ?moon=60k(km, 45k~384.4k),
 * ?speed=N(빨리 감기 배율 2~600), ?earth=real|N(지구 겉보기 크기 도, 2~40; real = 그 거리의 실제 크기),
 * ?earthAlt=N(지구 중심 높이 도, 3~20 — 쉼터를 가장자리 쪽으로 옮겨 맞춤), ?lat=N(쉼터 위도). 그 밖은 기본값.
 */
export function skyOptionsFromQuery(search) {
  let q;
  try { q = new URLSearchParams(search ?? ''); } catch { q = new URLSearchParams(); }
  let distanceKm = MOON.realKm / SKY_DEFAULTS.moonDiv;
  const m = (q.get('moon') ?? '').trim();
  const km = /^(\d+(?:\.\d+)?)k$/i.exec(m);
  if (km && Number(km[1]) >= 45 && Number(km[1]) <= 384.4) distanceKm = Number(km[1]) * 1000;
  else if (/^\d+(\.\d+)?$/.test(m) && Number(m) >= 1 && Number(m) <= 9) distanceKm = MOON.realKm / Number(m);
  const s = Number(q.get('speed'));
  const speed = q.get('speed') !== null && Number.isFinite(s) && s >= 2 && s <= 600 ? s : SKY_DEFAULTS.speed;
  const e = (q.get('earth') ?? '').trim();
  const earthDeg = e === 'real' ? 'real' : (/^\d+(\.\d+)?$/.test(e) && Number(e) >= 2 && Number(e) <= 40 ? Number(e) : SKY_DEFAULTS.earthDeg);
  const l = (q.get('lat') ?? '').trim();
  const latDeg = /^-?\d+(\.\d+)?$/.test(l) && Math.abs(Number(l)) <= LAT_MAX_DEG ? Number(l) : SKY_DEFAULTS.latDeg;
  const a = (q.get('earthAlt') ?? '').trim();
  const earthElevDeg = /^\d+(\.\d+)?$/.test(a) && Number(a) >= EARTH_ALT_RANGE[0] && Number(a) <= EARTH_ALT_RANGE[1] ? Number(a) : SKY_DEFAULTS.earthElevDeg;
  return { distanceKm, speed, earthDeg, latDeg, earthElevDeg };
}

/**
 * 처음 시선의 위아래 각(도): 높이 elevDeg의 지구 중심이 화면 위쪽 1/3 줄(가운데에서 반높이의 1/3 위)에 오게(사람 11/21 14:30).
 * 원근 투영에서 화면 위치 = tan(각 차이) / tan(세로 시야각/2) → 시선 = 높이 − atan(tan(시야/2) / 3).
 */
export function startPitchDeg(elevDeg, vFovDeg, frac = 1 / 3) {
  return elevDeg - Math.atan(Math.tan((vFovDeg / 2) * (Math.PI / 180)) * frac) * (180 / Math.PI);
}

/** 그 거리의 원궤도: 공전(별 기준)·해 한 바퀴(삭망)·달에서 본 지구 자전 주기(ms) */
export function orbitFor(distanceKm) {
  const siderealMs = 2 * Math.PI * Math.sqrt(distanceKm ** 3 / GM_EARTH_MOON) * 1000;
  const synodicMs = 1 / (1 / siderealMs - 1 / YEAR_SIDEREAL_MS);
  const earthTurnMs = 1 / (1 / EARTH_SIDEREAL_MS - 1 / siderealMs);
  return { distanceKm, siderealMs, synodicMs, earthTurnMs };
}

/** 반복 한 바퀴의 실제 길이(ms): 화면 시각이 speed배로 흐르다 해 한 바퀴만큼 되돌아감 → synodic / (speed − 1) */
export const lapMsFor = (orbit, speed) => orbit.synodicMs / (speed - 1);

/** 한 바퀴 안의 위치 0~1(서버 시각 기준이라 모두 같음) */
export const lapPhase = (serverMs, lapMs) => (((serverMs % lapMs) + lapMs) % lapMs) / lapMs;

/** 화면 시각(ms) = 지금 − 해 한 바퀴 × (1 − 바퀴 위치). 바퀴 끝 = 지금, 바퀴 안에서는 speed배로 흐름 */
export function screenTimeMs(serverMs, orbit, speed) {
  return serverMs - orbit.synodicMs * (1 - lapPhase(serverMs, lapMsFor(orbit, speed)));
}

/** 이음매 흐림(0 = 그대로, 1 = 가장 흐림): 바퀴 끝 fadeSec초 동안 흐려지고 처음 fadeSec초 동안 밝아짐 */
export function seamDim(serverMs, lapMs, fadeSec = SEAM.fadeSec) {
  const intoLap = lapPhase(serverMs, lapMs) * lapMs;
  const f = fadeSec * 1000;
  const d = Math.min(intoLap, lapMs - intoLap); // 이음매까지 남은 ms
  if (d >= f) return 0;
  const x = 1 - d / f;
  return x * x * (3 - 2 * x);
}

// ── 천체력(저정밀) ──
const J2000 = Date.UTC(2000, 0, 1, 12);
const daysJ2000 = (ms) => (ms - J2000) / DAY_MS;
const norm360 = (a) => ((a % 360) + 360) % 360;

/** 황도 경사(도) */
export const obliquityDeg = (ms) => 23.439291 - 3.563e-7 * daysJ2000(ms);

/** 해의 지심 황경(도) — 저정밀(약 0.01°) */
export function sunEclipticLonDeg(ms) {
  const d = daysJ2000(ms);
  const L = norm360(280.460 + 0.9856474 * d);
  const g = norm360(357.528 + 0.9856003 * d) * DEG;
  return norm360(L + 1.915 * Math.sin(g) + 0.020 * Math.sin(2 * g));
}

/** 해 방향(적도 단위 벡터: x 춘분점, z 천구 북극) */
export function sunEquatorial(ms) {
  const e = obliquityDeg(ms) * DEG;
  const l = sunEclipticLonDeg(ms) * DEG;
  return [Math.cos(l), Math.sin(l) * Math.cos(e), Math.sin(l) * Math.sin(e)];
}

/** 그리니치 평균 항성시(도) */
export const gmstDeg = (ms) => norm360(280.46061837 + 360.98564736629 * daysJ2000(ms));

/** 지구 고정 벡터(x 경도 0°, z 북극) → 적도 벡터(그 시각의 항성시만큼 돌림) */
export function ecefToEq(v, ms) {
  const g = gmstDeg(ms) * DEG;
  const c = Math.cos(g), s = Math.sin(g);
  return [c * v[0] - s * v[1], s * v[0] + c * v[1], v[2]];
}

/** 적도 벡터 → 그 방향이 머리 위인 지구 위 지점(위도·경도, 도) */
export function subPoint(v, ms) {
  const [x, y, z] = v;
  let lon = norm360(Math.atan2(y, x) / DEG - gmstDeg(ms));
  if (lon > 180) lon -= 360;
  return { latDeg: Math.asin(Math.max(-1, Math.min(1, z / Math.hypot(x, y, z)))) / DEG, lonDeg: lon };
}

// ── 달 궤도와 관측자 ──
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const scale = (a, k) => a.map((c) => c * k);
const add = (a, b) => a.map((c, i) => c + b[i]);
const unit = (a) => scale(a, 1 / Math.hypot(...a));

/** 달의 적경(라디안): 기준 시각에 동경 140.7° 바로 위, 그 뒤로 공전 주기마다 한 바퀴(적도면 원궤도) */
export function moonRaRad(ms, orbit) {
  const ra0 = (gmstDeg(ORBIT_EPOCH_MS) + HIMAWARI_LON_DEG) * DEG;
  return ra0 + (2 * Math.PI * (ms - ORBIT_EPOCH_MS)) / orbit.siderealMs;
}

/** θ(지구 바로 아래 점에서 관측 자리까지 달 표면 각, 라디안) → 관측자가 본 지구 중심 높이(도). 시차 포함 */
export function earthElevationDeg(thetaRad, distanceKm) {
  const D = distanceKm, R = MOON.radiusKm;
  return Math.asin((D * Math.cos(thetaRad) - R) / Math.sqrt(D * D - 2 * D * R * Math.cos(thetaRad) + R * R)) / DEG;
}

/** 지구가 elevDeg 높이로 뜨는 자리의 θ(라디안). 높이는 θ가 커질수록 줄어듦 → 이분법 */
export function siteThetaRad(distanceKm, elevDeg = SKY_DEFAULTS.earthElevDeg) {
  let lo = 0, hi = Math.PI / 2;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    if (earthElevationDeg(mid, distanceKm) > elevDeg) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * 쉼터 자리: 지구 높이 elevDeg가 되는 θ와, 달 위도 latDeg가 되는 방향각 ψ(sin 위도 = sin θ · sin ψ, 동쪽 가장자리 쪽).
 * 반환 { thetaRad, psiRad, latDeg, lonDeg(달 경도, 동쪽 +) }
 */
export function siteFor(distanceKm, latDeg = SKY_DEFAULTS.latDeg, elevDeg = SKY_DEFAULTS.earthElevDeg) {
  const thetaRad = siteThetaRad(distanceKm, elevDeg);
  const s = Math.max(-1, Math.min(1, Math.sin(latDeg * DEG) / Math.sin(thetaRad)));
  const psiRad = Math.asin(s);
  const lonDeg = Math.acos(Math.max(-1, Math.min(1, Math.cos(thetaRad) / Math.cos(latDeg * DEG)))) / DEG;
  return { thetaRad, psiRad, latDeg, lonDeg };
}

/**
 * 화면 시각 ms의 하늘 전체(매 프레임 한 번). 반환:
 * - eqToScene: 적도 → 장면 회전(행 우선 3×3; 장면 y = 위, −z = 지구 쪽 수평 방향)
 * - earthDirScene·earthNorthScene: 장면의 지구 방향(기본 높이 20°)과 지구 북쪽(원판의 위쪽 축)
 * - sunEq·sunScene: 해 방향, disc: 원판 좌표의 해(x 동·y 북·z 관측자 쪽, aurora-geo.js와 같은 축)
 * - subObs: 관측자가 보는 지구 원판 한가운데 지점(위도·경도), lit: 지구 밝은 비율(0 그믐 ~ 1 꽉 참)
 * - discBasisEq: 원판 축(동·북·관측자 쪽)의 적도 벡터 — 지구 고정 벡터를 원판 좌표로 옮길 때(eqToDisc)
 * - spinAxisScene: 달 자전축(MOON_SPIN_AXIS_EQ)의 장면 방향 — 나침반 북(#232)
 */
export function skyAt(ms, orbit, site = siteFor(orbit.distanceKm)) {
  const a = moonRaRad(ms, orbit);
  const ex = [-Math.cos(a), -Math.sin(a), 0]; // 달 고정 틀: x = 지구 쪽, z = 자전축(천구 북극), y = z × x
  const ez = MOON_SPIN_AXIS_EQ;
  const ey = cross(ez, ex);
  // 자리의 연직: 지구 바로 아래 점에서 θ만큼, 방향각 ψ(0 = 동쪽, 90° = 북쪽)로
  const st = Math.sin(site.thetaRad);
  const up = add(add(scale(ex, Math.cos(site.thetaRad)), scale(ey, st * Math.cos(site.psiRad))), scale(ez, st * Math.sin(site.psiRad)));
  const toEarth = add(scale(ex, orbit.distanceKm), scale(up, -MOON.radiusKm)); // 관측자 → 지구 중심(km)
  const g = unit(toEarth);
  const h = unit(add(g, scale(up, -dot(g, up)))); // 지구 쪽 수평
  const c = cross(h, up); // 장면 오른쪽
  const toScene = (v) => [dot(c, v), dot(up, v), -dot(h, v)];
  // 원판 좌표 축(적도 벡터): z = 지구 → 관측자, y = 북쪽(z에 수직으로), x = y × z(동쪽)
  const toObs = scale(g, -1);
  const north = unit(add(ez, scale(toObs, -dot(ez, toObs))));
  const east = cross(north, toObs);
  const sunEq = sunEquatorial(ms);
  const disc = [dot(sunEq, east), dot(sunEq, north), dot(sunEq, toObs)];
  return {
    eqToScene: [c, up, scale(h, -1)],
    earthDirScene: toScene(g),
    earthNorthScene: toScene(north),
    sunEq,
    sunScene: toScene(sunEq),
    disc,
    lit: (1 + disc[2]) / 2,
    subObs: subPoint(toObs, ms),
    discBasisEq: { east, north, toObs },
    distanceToEarthKm: Math.hypot(...toEarth),
    spinAxisScene: toScene(ez), // 달 자전축(장면) — 하늘은 이 축으로 돈다, 나침반 북의 기준
  };
}

/** 적도 벡터 v → 원판 좌표(skyAt의 discBasisEq) */
export const eqToDisc = (v, b) => [dot(v, b.east), dot(v, b.north), dot(v, b.toObs)];

/** 그 거리에서 실제 지구 겉보기 지름(도) */
export const realEarthDeg = (distanceToEarthKm) => (2 * Math.asin(EARTH_RADIUS_KM / distanceToEarthKm)) / DEG;

/** 화면 구석 표시: "2026-11-21 23:20 KST · 95배"(한국 시각) */
export function clockLabel(screenMs, speed) {
  const d = new Date(screenMs + 9 * HOUR_MS);
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${p(d.getUTCMonth() + 1)}-${p(d.getUTCDate())} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} KST · ${Math.round(speed)}배`;
}
