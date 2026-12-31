// 하늘 방향 계산 (순수 함수). 별·은하수를 "그 시각, 그 자리에서 실제로 보이는 방향"에 놓는다.
//
// 좌표계
// - 적도 좌표(ICRS, J2000 근사): x = 적경 0h·적위 0°, y = 적경 6h, z = 천구 북극
// - 은하 좌표: x = 은하 중심, y = 은경 90°, z = 은하 북극
// - 장면 좌표(three.js): y = 위, -z = 앞
//
// 전망대의 바닥(작은 달)은 연출이라 "위·아래"가 실제와 무관하다. 그래서 실제와 맞추는 기준은 둘이다.
//   ① 지구 중심 방향: 히마와리-9(정지궤도, 동경 140.7°)에서 본 지구 중심 = 장면의 지구 원판 방향
//   ② 천구 북극 = 지구 사진의 위쪽 (위성 사진은 북쪽이 위)
// 이 두 방향이 맞으면 지구 사진과 별·은하수가 서로 실제와 같은 자리에 있게 된다.
// 단순화: 세차·장동(2026년 기준 약 0.4° 이하)과 별의 고유운동은 무시한다.

const DEG = Math.PI / 180;

/** 적경·적위(도) → 적도 좌표 단위 벡터 [x, y, z] */
export function raDecToVector(raDeg, decDeg) {
  const ra = raDeg * DEG;
  const dec = decDeg * DEG;
  return [Math.cos(dec) * Math.cos(ra), Math.cos(dec) * Math.sin(ra), Math.sin(dec)];
}

/** 은경·은위(도) → 은하 좌표 단위 벡터 */
export function galacticToVector(lDeg, bDeg) {
  return raDecToVector(lDeg, bDeg); // 같은 구면 공식
}

/** 단위 벡터 → [경도(0~360), 위도] (도) */
export function vectorToLonLat([x, y, z]) {
  const lon = (Math.atan2(y, x) / DEG + 360) % 360;
  return [lon, Math.asin(Math.max(-1, Math.min(1, z))) / DEG];
}

/** UTC 시각 → 율리우스일 */
export function julianDate(date) {
  return date.getTime() / 86400000 + 2440587.5;
}

/** 그리니치 평균 항성시(도, 0~360). IAU 근사식: 280.46061837 + 360.98564736629·(JD − 2451545.0) */
export function gmstDeg(date) {
  const d = julianDate(date) - 2451545.0;
  return (((280.46061837 + 360.98564736629 * d) % 360) + 360) % 360;
}

/** 정지궤도(적도 위, 동경 lonDeg)의 관측자가 본 지구 중심 방향 (적도 좌표 단위 벡터) */
export function earthCenterDirection(date, lonDeg) {
  // 관측자는 지구 중심에서 적경 = 지방 항성시(GMST + 경도) 방향에 있다. 지구 중심은 그 반대.
  return raDecToVector(gmstDeg(date) + lonDeg + 180, 0);
}

/** 별 하늘이 정지궤도 관측자에게 도는 빠르기(도/시): 항성시 1태양일 360.98564736629° ÷ 24 ≈ 15.04 */
export const SIDEREAL_DEG_PER_HOUR = 360.98564736629 / 24;

/** from → to 사이에 별 하늘이 돈 각도(도). 360°로 감지 않고 누적, 시각이 거꾸로면 음수 */
export function skyRotationDeg(from, to) {
  return (SIDEREAL_DEG_PER_HOUR * (to.getTime() - from.getTime())) / 3600000;
}

/** 두 방향(단위 벡터) 사이 각(도) */
export function angularSeparationDeg(a, b) {
  const c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return Math.acos(Math.max(-1, Math.min(1, c))) / DEG;
}

/** 그 시각, 정지궤도(동경 lonDeg)에서 본 별(적경·적위, 도)이 지구 원판(겉보기 반지름 earthRadiusDeg) 뒤에 숨어 있나 */
export function isBehindEarth(raDeg, decDeg, date, lonDeg, earthRadiusDeg) {
  return angularSeparationDeg(raDecToVector(raDeg, decDeg), earthCenterDirection(date, lonDeg)) < earthRadiusDeg;
}

/** 은하 좌표 → 적도 좌표 회전 (J2000). 적도→은하 행렬 A_G의 전치. 행 우선 3×3 */
const A_G = [
  [-0.0548755604, -0.8734370902, -0.4838350155],
  [0.4941094279, -0.44482963, 0.7469822445],
  [-0.867666149, -0.1980763734, 0.4559837762],
];
export const GALACTIC_TO_EQUATORIAL = transpose(A_G);

export function mulMatVec(m, v) {
  return [0, 1, 2].map((i) => m[i][0] * v[0] + m[i][1] * v[1] + m[i][2] * v[2]);
}
export function mulMat(a, b) {
  return [0, 1, 2].map((i) => [0, 1, 2].map((j) => a[i][0] * b[0][j] + a[i][1] * b[1][j] + a[i][2] * b[2][j]));
}
export function transpose(m) {
  return [0, 1, 2].map((i) => [0, 1, 2].map((j) => m[j][i]));
}
function cross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function normalize(v) {
  const n = Math.hypot(...v);
  return v.map((c) => c / n);
}
/** 열 벡터 세 개로 행렬 만들기 */
function fromColumns(a, b, c) {
  return [0, 1, 2].map((i) => [a[i], b[i], c[i]]);
}

/**
 * 적도 좌표 → 장면 좌표 회전 행렬.
 * earthDirEq: 지구 중심 방향(적도 좌표), earthDirScene: 장면에서 지구 원판 방향,
 * imageUpScene: 장면에서 지구 사진의 위쪽 방향(earthDirScene에 수직).
 * 결과 R은 R·earthDirEq = earthDirScene, R·(천구 북극) = imageUpScene 인 회전.
 */
export function equatorialToSceneMatrix(earthDirEq, earthDirScene, imageUpScene) {
  const north = [0, 0, 1];
  // 지구 중심 방향은 적위 0°라 천구 북극과 수직이다.
  const a1 = normalize(earthDirEq);
  const a2 = north;
  const a3 = cross(a1, a2);
  const b1 = normalize(earthDirScene);
  const b2 = normalize(imageUpScene);
  const b3 = cross(b1, b2);
  return mulMat(fromColumns(b1, b2, b3), transpose(fromColumns(a1, a2, a3)));
}

/**
 * 하늘 회전(#88): 기준 시각 t0의 자리에 한 번 그려 둔 별·은하수를 시각 t의 자리로 옮기는 장면 회전 행렬.
 * = (t의 적도→장면) · (t0의 적도→장면)의 역. 지구 사진의 위쪽(천구 북극) 축을 중심으로 돈다.
 */
export function skyDeltaMatrix(t0, t, lonDeg, earthDirScene, imageUpScene) {
  const at = (d) => equatorialToSceneMatrix(earthCenterDirection(d, lonDeg), earthDirScene, imageUpScene);
  return mulMat(at(t), transpose(at(t0)));
}

/** 은하 좌표 파노라마(ESO eso0932a: 가운데 = 은하 중심, 왼쪽으로 갈수록 은경 증가, 위 = 은하 북극)의 텍스처 좌표 */
export function panoramaUV(lDeg, bDeg) {
  const l = ((((lDeg + 180) % 360) + 360) % 360) - 180; // −180 ~ 180
  return [0.5 - l / 360, 0.5 + bDeg / 180];
}

/**
 * ESO 파노라마 보정 회전: 실제 은하 좌표 → 파노라마 좌표 (행 우선 3×3).
 * 파노라마는 은하 좌표에서 약 3.8° 돌아가 있다. web/tools/fit_panorama.py가 밝은 별 159개
 * (Hipparcos 3등급보다 밝고 |b| < 65°)의 실제 위치와 사진 속 위치를 짝지어 최소제곱으로 구한 값.
 * 맞춘 뒤 별 위치 오차 중앙값 0.10°, 95% 0.18° (4096px 화면 텍스처의 약 1~2픽셀).
 */
export const PANORAMA_CORRECTION = [
  [0.99796891, 0.05632104, -0.02976575],
  [-0.0557599, 0.99825653, 0.01935782],
  [0.03080411, -0.01765877, 0.99936944],
];
