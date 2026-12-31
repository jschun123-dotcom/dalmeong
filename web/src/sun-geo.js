// 태양 방향·크기 (순수 함수, #12 태양). 결정 015: 내용(사진·시각·크기)은 실제.
//
// - 태양 위치: 천문연감(Astronomical Almanac) 저정밀 공식. 1950~2050년 오차 약 0.01°.
//   정지궤도(42,164 km)와 지구 중심에서 본 태양 방향 차이(시차)는 최대 0.016°라 무시한다.
// - 겉보기 지름: 2·asin(태양 반지름 / 거리). 11월에는 약 0.54°.
// - 태양 북극 방향(P각): Meeus, Astronomical Algorithms 29장. SDO 사진은 태양 북쪽이 위라서
//   하늘의 북쪽에 대해 P만큼 돌려 붙인다.
//
// 해의 하늘 자리: 예전에는 세 자리(SUN_SPOTS, 결정 015·Q45) 중 하나였으나 하나의 시계(결정 017 Q91)부터는 시계 시각의 해 방향을
// 따른다(main.js sunNow.scene, day-night.js). 쓰지 않게 된 세 자리 계산은 #176에서 지움.
import { apparentDiameterDeg } from './geometry.js';
import { julianDate, raDecToVector } from './sky.js';

const DEG = Math.PI / 180;
export const SUN_RADIUS_KM = 695_700; // IAU 2015 공칭 태양 반지름
export const AU_KM = 149_597_870.7;

/** 태양의 적경·적위(도, J2000 근사 적도 좌표)와 거리(AU), 황경·황도 경사(도) */
export function sunPosition(date) {
  const n = julianDate(date) - 2451545.0;
  const L = (((280.46 + 0.9856474 * n) % 360) + 360) % 360; // 평균 황경
  const g = (357.528 + 0.9856003 * n) * DEG; // 평균 근점 이각
  const lambda = L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g); // 황경
  const eps = 23.439 - 0.0000004 * n; // 황도 경사
  const lam = lambda * DEG;
  const e = eps * DEG;
  const raDeg = ((Math.atan2(Math.cos(e) * Math.sin(lam), Math.cos(lam)) / DEG) + 360) % 360;
  const decDeg = Math.asin(Math.sin(e) * Math.sin(lam)) / DEG;
  const distanceAu = 1.00014 - 0.01671 * Math.cos(g) - 0.00014 * Math.cos(2 * g);
  return { raDeg, decDeg, distanceAu, lambdaDeg: ((lambda % 360) + 360) % 360, epsDeg: eps };
}

/** 태양 겉보기 지름(도) */
export function sunAngularDiameterDeg(date) {
  return apparentDiameterDeg(SUN_RADIUS_KM, sunPosition(date).distanceAu * AU_KM);
}

/** 태양 자전축 북극의 위치각 P(도, 하늘의 북쪽에서 동쪽으로). Meeus 29장 */
export function sunPAngleDeg(date) {
  const jd = julianDate(date);
  const { lambdaDeg, epsDeg } = sunPosition(date);
  const K = (73.6667 + (1.3958333 * (jd - 2396758)) / 36525) * DEG; // 태양 적도 승교점 경도
  const I = 7.25 * DEG; // 태양 적도와 황도의 기울기
  const lam = lambdaDeg * DEG;
  const x = Math.atan(-Math.cos(lam) * Math.tan(epsDeg * DEG));
  const y = Math.atan(-Math.cos(lam - K) * Math.tan(I));
  return (x + y) / DEG;
}

/** 태양 방향(적도 좌표 단위 벡터) */
export function sunDirectionEq(date) {
  const { raDeg, decDeg } = sunPosition(date);
  return raDecToVector(raDeg, decDeg);
}

/** 적도 좌표에서 방향 v의 하늘 북쪽·동쪽 접선 벡터 */
export function skyTangents(raDeg, decDeg) {
  const ra = raDeg * DEG;
  const dec = decDeg * DEG;
  return {
    north: [-Math.sin(dec) * Math.cos(ra), -Math.sin(dec) * Math.sin(ra), Math.cos(dec)],
    east: [-Math.sin(ra), Math.cos(ra), 0],
  };
}

function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function normalize(v) {
  const n = Math.hypot(...v);
  return v.map((c) => c / n);
}

/** 장면 방향 벡터의 높이(도, 바닥 기준) */
export function elevationDeg(v) {
  return Math.asin(Math.max(-1, Math.min(1, normalize(v)[1]))) / DEG;
}

/**
 * 해 사진의 위쪽(태양 북극) 방향: 놓인 자리 dirScene에서 하늘 북쪽(poleScene = 천구 북극의 장면 방향)을
 * 동쪽으로 P만큼 돌린 방향. 자리는 연출이어도 '하늘 북쪽에 대한 태양 북극의 기울기'는 실제(P각)다.
 */
export function sunUpAt(dirScene, poleScene, pDeg) {
  const d = normalize(dirScene);
  const east = normalize(cross(poleScene, d));
  const north = cross(d, east);
  const p = pDeg * DEG;
  return north.map((c, i) => Math.cos(p) * c + Math.sin(p) * east[i]);
}
