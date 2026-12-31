// 대상별 최대 배율(#244, 결정 018 사람 11/22 오후): 망원으로 당길 때 그 대상의 사진이 또렷한 배율까지만.
// '또렷함' = 화면 한 픽셀에 사진 한 픽셀 이상(crisp배까지 허용). 순수 계산(DOM·three.js 없음).
// 사진 한 픽셀의 각(도) = 대상이 화면에서 차지하는 각 ÷ 사진 속 그 대상의 픽셀 수. 가장 좁은 시야 = 그 각 × 화면 세로 픽셀 ÷ crisp.
// 사진이 없는 대상(금성·천왕성·해왕성 단색 원반)은 제한 없음(무늬가 없어 흐려지지 않음).
import { SAT_R, TAN_LIMB } from './aurora-geo.js';
import { EARTH_SHADE } from './day-night.js';
import { HIMAWARI_LON_DEG } from './sky-clock.js';

// 해·지구는 지금 실제로 띄운 사진 크기로(info.sunPx·earthPx), HiPS(#242)·GIBS(#243)가 더 자세한 사진을 붙이면 그 사진의 픽셀 수로 바꾼다.

/**
 * 등장방형 지도(가로 W픽셀 = 경도 360°)를 공에 입혔을 때 원반 지름에 해당하는 픽셀 수 — 가장 자세히 보이는 원반 한가운데 기준.
 * 가운데에서 경도 Δλ는 화면에서 R·sin Δλ ≈ R·Δλ만큼 → 지름 2R에 2 / (2π/W) = W/π 픽셀(#254 Codex 574b04f ①).
 * 가장자리 쪽은 줄어 보여 더 촘촘하므로, 가운데가 또렷하면 원반 전체가 또렷함
 */
export const mapDiscPx = (mapWidthPx) => mapWidthPx / Math.PI;
/** 원판 사진(해·히마와리): 사진 너비 × 사진 속 원판 비율 */
export const diskPhotoPx = (imageWidthPx, diskFrac) => imageWidthPx * diskFrac;
export const SUN_DISK_FRAC = 0.79; // sun-list.js 기본 원판 비율

/** 사진 속 대상 지름(또는 가로 폭)의 픽셀 수. 근거는 각 줄 주석 */
export const SOURCE_PX = {
  // 행성 지도(등장방형 1024×512, public/planets): 원반 가운데 기준 1024/π ≈ 326픽셀
  planetMap: mapDiscPx(1024),
  // 지구 공이 아직 없을 때의 지구 사진: 히마와리 8d 타일 4400픽셀 중 원판 비율 2181/2200(sources.js EARTH_SAMPLE)
  earth: diskPhotoPx(4400, 2181 / 2200),
  // 해: 지금 띄운 사진 크기를 모를 때는 작은 쪽(저장소 샘플 512픽셀) — 서버 목록은 1024(collector/sun_image.py IMAGE_PX)
  sun: diskPhotoPx(512, SUN_DISK_FRAC),
  // 명소 사진(public/landmarks *_1024): 가로 픽셀, 시야각은 sources.js fovDeg[0]
  landmark: 1024,
};

/**
 * 지구 공이 지금 보는 곳에 보여 주는 사진의 원판 픽셀(#254 Codex 574b04f ②, 533f66c ①): 보는 곳에 히마와리가 얹힌 정도
 * (= 히마와리 무게 × lookK, lookK = himawariLookK — 정지궤도에서 보이는 곳·낮 쪽) 가 0.5를 넘으면 그 사진,
 * 아니면 바탕 지도(등장방형, 원반 가운데 기준). 사진 크기를 아직 모르면 null(→ 호출 쪽이 기본값)
 * himLookPx = 보는 곳의 히마와리 투영 배율로 본 원판 픽셀(himawariShownPx, 64b ①) — 있으면 사진 전체 지름 대신 이것
 */
export function earthShownPx({ himawariW = 0, himWidthPx, himDiskFrac, dayMapWidthPx, lookK = 1, himLookPx = null }) {
  if (himawariW * lookK > 0.5 && knownPx(himWidthPx)) {
    const whole = diskPhotoPx(himWidthPx, himDiskFrac);
    return Number.isFinite(himLookPx) && himLookPx > 0 ? Math.min(whole, himLookPx) : whole;
  }
  return knownPx(dayMapWidthPx) ? mapDiscPx(dayMapWidthPx) : null;
}

/**
 * 원판 좌표 [x, y](반지름 1, x 동·y 북) → 그 곳의 지구 표면: p(관측 원판 틀의 단위 벡터)·e(지구 고정 틀, x = 경도 0°, z = 북극).
 * obsR = 관측자 거리(지구 반지름 단위), sub = 원판 한가운데 { lonDeg, latDeg }. 원판 밖이면 null
 */
export function discSurface([x, y], obsR, sub) {
  if (x * x + y * y > 1) return null;
  const tanLimb = 1 / Math.sqrt(obsR * obsR - 1);
  const l = Math.hypot(x * tanLimb, y * tanLimb, 1);
  const rd = [(x * tanLimb) / l, (y * tanLimb) / l, -1 / l];
  const b = obsR * rd[2];
  const t = -b - Math.sqrt(Math.max(b * b - (obsR * obsR - 1), 0));
  const q = [rd[0] * t, rd[1] * t, obsR + rd[2] * t];
  const n = Math.hypot(...q);
  const p = [q[0] / n, q[1] / n, q[2] / n];
  const lon = sub.lonDeg * DEG, lat = sub.latDeg * DEG;
  const cl = Math.cos(lon), sl = Math.sin(lon), cp = Math.cos(lat), sp = Math.sin(lat);
  const e = [p[0] * -sl + p[1] * -sp * cl + p[2] * cp * cl, p[0] * cl + p[1] * -sp * sl + p[2] * cp * sl, p[1] * cp + p[2] * sp];
  return { p, e };
}

/** 지구 고정 틀의 표면 e → 히마와리 사진 좌표 [u, v](0~1) — earth-globe.js 셰이더 huv와 같은 식. 정지궤도에서 안 보이면 null */
export function himawariUv(e, diskFrac) {
  const hl = HIMAWARI_LON_DEG * DEG;
  const pu = e[0] * Math.cos(hl) + e[1] * Math.sin(hl);
  if (pu <= 1 / SAT_R) return null;
  const d = (SAT_R - pu) * TAN_LIMB;
  const hx = (e[0] * -Math.sin(hl) + e[1] * Math.cos(hl)) / d, hy = e[2] / d;
  return [0.5 + 0.5 * hx * diskFrac, 0.5 + 0.5 * hy * diskFrac];
}

/**
 * 보는 곳에서 히마와리 사진이 실제로 몇 픽셀짜리 원판처럼 보이는가(#254 Codex 64bead5 ①): 원판 좌표 → 사진 픽셀의
 * 야코비 행렬을 수치로 구해 가장 덜 촘촘한 방향(작은 특이값)으로. 원판 지름 2 → 2 × 사진 너비 × 특이값.
 * 히마와리 바로 아래를 바로 보면 사진 원판 픽셀과 비슷하고, 히마와리 중심에서 멀수록(사진에서 비스듬히 눌린 곳) 작아짐 → 덜 당겨짐.
 * 원판 밖·정지궤도에서 안 보이는 곳이면 null
 */
export function himawariShownPx(point, obsR, sub, widthPx, diskFrac, h = 1e-4) {
  const uvAt = (x, y) => { const s = discSurface([x, y], obsR, sub); return s && himawariUv(s.e, diskFrac); };
  const [x, y] = point;
  const c = uvAt(x, y);
  if (!c) return null;
  // 한쪽으로 h만큼 옮긴 곳(원판·보이는 곳 밖이면 반대쪽)의 기울기
  const slope = (dx, dy) => {
    const f = uvAt(x + dx, y + dy);
    if (f) return [(f[0] - c[0]) / h, (f[1] - c[1]) / h];
    const r = uvAt(x - dx, y - dy);
    return r && [(c[0] - r[0]) / h, (c[1] - r[1]) / h];
  };
  const gx = slope(h, 0), gy = slope(0, h);
  if (!gx || !gy) return null;
  const [a, cc] = gx, [bb, dd] = gy;
  // 2×2 행렬 [[a, bb], [cc, dd]]의 작은 특이값
  const s1 = a * a + bb * bb + cc * cc + dd * dd;
  const det = Math.abs(a * dd - bb * cc);
  const sMin = Math.sqrt(Math.max(0, (s1 - Math.sqrt(Math.max(0, s1 * s1 - 4 * det * det))) / 2));
  return 2 * widthPx * sMin;
}

/**
 * 보는 곳(원판 좌표 [x, y], 원판 반지름 = 1, x 동·y 북)에 히마와리가 얹히는 정도 0~1 — earth-globe.js 셰이더와 같은 식:
 * 정지궤도(동경 HIMAWARI_LON_DEG)에서 보이는 곳(가장자리 부드럽게) × 낮(daylightAt, 밤 사진은 검어 바탕을 씀).
 * obsR = 관측자 거리(지구 반지름 단위), sub = 원판 한가운데 { lonDeg, latDeg }, sunDisc = 원판 좌표의 해. 원판 밖이면 0
 */
export function himawariLookK(point, obsR, sub, sunDisc) {
  const s = discSurface(point, obsR, sub);
  if (!s) return 0;
  const { p, e } = s;
  const hl = HIMAWARI_LON_DEG * DEG;
  const pu = e[0] * Math.cos(hl) + e[1] * Math.sin(hl);
  const edge = smooth(1 / SAT_R, 1 / SAT_R + 0.3, pu);
  const c = p[0] * sunDisc[0] + p[1] * sunDisc[1] + p[2] * sunDisc[2];
  const day = smooth(Math.cos(EARTH_SHADE.nightDeg * DEG), Math.cos(EARTH_SHADE.dayFullDeg * DEG), c); // 셰이더 dayK
  return edge * day;
}

/** 망원 시야 하한(#254 Codex 64bead5 ②): 망원 하한과 대상 제한 중 큰 쪽, 단 기본 시야를 넘지 않음(높은 화면 해상도에서도 기본 시야·휠 복귀 유지) */
export const zoomFloorDeg = (baseFov, teleMinFov, limitFov) => Math.min(baseFov, Math.max(teleMinFov, limitFov));
const DEG = Math.PI / 180;
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** 사진 너비로 믿을 수 있는 값인가: 받기 전 자리 채움(1×1 검은 판 등)은 모름으로 */
export const knownPx = (w) => Number.isFinite(w) && w >= 64;
export const PLANETS_WITH_MAP = ['mercury', 'mars', 'jupiter', 'saturn'];

/** 기본 crisp = 1(사진 한 픽셀 = 화면 한 픽셀). 비교 ?zoomCrisp=N(1~4, 사진 한 픽셀을 화면 N픽셀까지 키워도 됨) */
export const CRISP_DEFAULT = 1;
export function crispFromQuery(search) {
  let q;
  try { q = new URLSearchParams(search ?? ''); } catch { q = new URLSearchParams(); }
  const raw = q.get('zoomCrisp');
  const v = Number(raw);
  return raw !== null && raw.trim() !== '' && Number.isFinite(v) && v >= 1 && v <= 4 ? v : CRISP_DEFAULT;
}

/**
 * 대상 key의 사진 한 픽셀 각(도), 제한 없으면 null.
 * info = { planetDiamDeg(행성 화면 지름, 크게 보기 배율 포함), earthDeg(그린 지구 지름), sunDeg(해 지름), landmarkFovDeg({ key: 가로 시야각 }),
 *          earthPx·sunPx(지금 실제로 띄운 사진의 원판 픽셀, 모르면 SOURCE_PX 기본) }
 */
export function degPerSourcePx(key, info) {
  if (key === 'earth') return info.earthDeg / (info.earthPx || SOURCE_PX.earth);
  if (key === 'sun') return info.sunDeg / (info.sunPx || SOURCE_PX.sun);
  if (PLANETS_WITH_MAP.includes(key)) return info.planetDiamDeg?.[key] ? info.planetDiamDeg[key] / SOURCE_PX.planetMap : null;
  const fov = info.landmarkFovDeg?.[key];
  return fov ? fov / SOURCE_PX.landmark : null;
}

/** 가장 좁은 세로 시야(도): 사진 한 픽셀이 화면 crisp픽셀이 되는 시야. screenPx = 그리는 세로 픽셀. 제한 없으면 0 */
export function minFovForTarget(key, info, screenPx, crisp = CRISP_DEFAULT) {
  const d = key ? degPerSourcePx(key, info) : null;
  return d ? (d * screenPx) / crisp : 0;
}
