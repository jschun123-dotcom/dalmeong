// 망원으로 보는 것들 (#179): 행성 5개·목성 위성·하늘 명소의 "언제 무엇을 얼마나" — DOM·three.js와 무관한 순수 계산(계약 테스트 대상).
// 크기·밝기·위치는 실제(planets.js, 명소는 실제 적경·적위와 사진의 실제 시야각). 사진은 망원으로 당겨 그 근처를 볼 때만 받는다.
import { LOOK } from './look.js';


/** 하늘 명소: 실제 자리(J2000)와 사진. img·fov·credit은 sources(SKY_LANDMARK_PHOTOS, sources.js)에서 채움 */
export const LANDMARKS = [
  { key: 'm31', name: '안드로메다 은하', raDeg: 10.68471, decDeg: 41.26875 },
  { key: 'm42', name: '오리온 성운', raDeg: 83.82208, decDeg: -5.39111 },
  { key: 'm45', name: '플레이아데스', raDeg: 56.75, decDeg: 24.1167 },
  { key: 'm13', name: '헤르쿨레스 구상성단', raDeg: 250.4235, decDeg: 36.4613 },
  { key: 'lmc', name: '대마젤란은하', raDeg: 80.8942, decDeg: -69.7561 },
  { key: 'smc', name: '소마젤란은하', raDeg: 13.1867, decDeg: -72.8286 },
];

/**
 * 행성 자전(IAU WGCCRE 2015): 본초 자오선 각 W(도) = W0 + 빠르기 × 날수(J2000부터). 하나의 시계라 화면에서도 실제 비율대로 돎
 * (목성 9.9시간 → 59배 빨리 감기로 약 10분에 한 바퀴). 사진 지도의 경도 0°를 W에 맞춘 것은 대략(지도마다 기준이 다름)
 */
const SPIN = { mercury: [329.5988, 6.1385108], venus: [160.2, -1.4813688], mars: [176.63, 350.89198226], jupiter: [284.95, 870.536], saturn: [38.9, 810.7939024], uranus: [203.81, -501.1600928], neptune: [249.978, 541.1397757] };
export function spinDeg(key, ms) {
  const [w0, rate] = SPIN[key];
  const d = (ms - Date.UTC(2000, 0, 1, 12)) / 86_400_000;
  return (((w0 + rate * d) % 360) + 360) % 360;
}

/** 겉보기 지름(″) → 화면 픽셀(세로 시야 fovDeg, 그리는 높이 heightPx) */
export const discPx = (diamArcsec, fovDeg, heightPx) => (diamArcsec / 3600 / fovDeg) * heightPx;

const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/** 원반이 이만큼(px)보다 크면 점 대신 원반(사진)으로. 그 사이 1.5~4 px에서 천천히 바뀜 */
export const DISC_PX = [1.5, 4];
export const discMix = (px) => smooth(DISC_PX[0], DISC_PX[1], px);

/**
 * 망원으로 당긴 정도 0~1: 일반 확대 한계(10°)에서 0, 그 절반 시야(×7쯤)에서 1. 명소 사진·목성 위성은 이만큼 나타남
 * (맨눈에는 지금처럼 — 목성 위성은 목성 빛에 묻혀 맨눈으로 못 봄)
 */
export const scopeMix = (fovDeg) => smooth(LOOK.fovMinDeg, LOOK.fovMinDeg / 2, fovDeg);

/**
 * 맨눈으로도 보이는 명소(#300 ⑪, 사람 11/23): 넓게 볼 때도 맨눈 밝기대로 희미한 얼룩, 당길수록 사진이 서서히 또렷하게.
 * vMag = 전체 겉보기 V 등급 [확인: NED, RC3(1991RC3.9.C) V_T = 3.44 ± 0.03], 크기는 사진 판(sources.js fovDeg) 그대로 —
 * 은하 지름 D25 ≈ 190′(3.2°) [확인: NED, RC3 log D25 = 3.28(0.1′ 단위)]. maxBias = 넓게 볼 때 흐림(밉맵 단계). 지금은 안드로메다만
 */
// wideScale = 넓게 볼 때 맨눈 밝기 배율에 곱하는 값(사진 한 장에 퍼진 빛이라 별 점보다 어둡게 보이는 정도 — ?tune=1로 사람이 고름)
export const NAKED_EYE = { m31: { vMag: 3.44, maxBias: 4, wideScale: 0.5 } };

/**
 * 명소 사진의 보이는 정도: zoom = 망원으로 당긴 정도(scopeMix 0~1), nakedK = 맨눈 밝기 배율(그 등급 별의 starBrightness — 별과 같은 잣대).
 * 맨눈 명소: 밝기 nakedK → 1, 흐림 maxBias → 0 으로 zoom을 따라 고르게(갑자기 큰 사진 없음). 그 밖: 밝기 = zoom, 흐림 없음(예전 그대로)
 * @returns {{ k: number, bias: number, always: boolean }} always = 넓게 볼 때도 사진을 받아 둠
 */
export function landmarkLook(key, zoom, nakedK = 0) {
  const z = Math.min(1, Math.max(0, Number.isFinite(zoom) ? zoom : 0));
  const n = NAKED_EYE[key];
  if (!n) return { k: z, bias: 0, always: false };
  const k0 = Math.min(1, Math.max(0, nakedK * (n.wideScale ?? 1)));
  return { k: k0 + (1 - k0) * z, bias: n.maxBias * (1 - z), always: true };
}

/**
 * 받을 때: 망원이고, 대상(지름 sizeDeg)이 시선 가운데에서 시야 안쪽(세로 시야의 0.75 + 반지름) 안일 때만. 한 번 받으면 그대로 둠(실패하면 photoFetch가 다시 물음)
 */
export const wantPhoto = ({ tele, sepDeg, fovDeg, sizeDeg = 0 }) => tele && sepDeg < fovDeg * 0.75 + sizeDeg / 2;

/**
 * 사진 받기 상태(행성 지도·명소 사진 하나마다). 받는 중에는 다시 묻지 않고, 실패하면 waitSec 뒤 다시 물을 수 있음(최대 maxTries번).
 * 한 번 받으면 끝. 일시 통신 실패 뒤에도 망원으로 다시 보면 사진이 뜨게(#215 검토)
 */
export const PHOTO_RETRY = { maxTries: 3, waitSec: 10 };
export function photoFetch({ maxTries = PHOTO_RETRY.maxTries, waitSec = PHOTO_RETRY.waitSec } = {}) {
  let tries = 0, busy = false, done = false, wait = 0;
  return {
    /** 지금 요청해도 되나 */
    canAsk: () => !busy && !done && tries < maxTries && wait <= 0,
    start() { busy = true; tries++; },
    ok() { busy = false; done = true; },
    fail() { busy = false; wait = waitSec; },
    tick(dt) { wait = Math.max(0, wait - Math.max(0, dt)); },
    state: () => ({ tries, busy, done, gaveUp: !done && !busy && tries >= maxTries }),
  };
}

/** 장면에서 지평선 아래(땅 뒤)면 고를 수 없음 */
export const aboveHorizon = (dirScene) => dirScene[1] > 0;

/**
 * 하늘에 붙이는 판의 축: 오른쪽 = 시선 × 북쪽(= 서쪽 — 하늘을 안에서 보면 동쪽이 왼쪽), 위 = 북쪽(시선에 수직으로).
 * dir = 관측자 → 대상(장면 단위), north = 천구 북극의 장면 방향. 반환 { right, up, back(= −시선, 판의 앞면) }
 */
export function skyPlaneBasis(dir, north) {
  const d = norm(dir);
  const up = norm(sub(north, scale(d, dotp(north, d))));
  const right = cross(d, up);
  return { right, up, back: scale(d, -1) };
}

const dotp = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
const norm = (a) => scale(a, 1 / (Math.hypot(...a) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** 적도 → 장면(행 우선 3×3, sky-clock.js skyAt().eqToScene) */
export const toScene = (m, v) => [dotp(m[0], v), dotp(m[1], v), dotp(m[2], v)];

/**
 * 비교용 주소 옵션 ?scope=N: 망원 최대 배율(기본 시야의 1/N, 40~800). 기본 400(Q130, look.js LOOK.teleMaxZoom). 크기는 그대로 실제 —
 * ×40이면 토성 원반 약 5 px라 고리를 구분 못 해 기본을 ×400으로 올림(#215 PR 댓글의 계산). ?scope=40은 예전 한계 비교용
 */
export function scopeZoomFromQuery(search, fallback = 400) {
  let q;
  try { q = new URLSearchParams(search ?? ''); } catch { return fallback; }
  const n = Number(q.get('scope'));
  return q.get('scope') !== null && Number.isFinite(n) && n >= 40 && n <= 800 ? n : fallback;
}

/** 표시 이름: 해·지구·행성·명소. 고를 수 있는 것만 들어감 */
export const TARGET_NAMES = {
  sun: '해', earth: '지구', mercury: '수성', venus: '금성', mars: '화성', jupiter: '목성', saturn: '토성', uranus: '천왕성', neptune: '해왕성',
  ...Object.fromEntries(LANDMARKS.map((l) => [l.key, l.name])),
};


/**
 * 망원 속 행성 크게 보기(연출, 결정 018 11/22): 위치는 천체력 그대로, 크기만 모든 행성에 같은 배율(실제 비율 유지).
 * 맨눈(넓게)에서는 1 = 실제 점, 망원으로 당기는 동안(scopeMix 0 → 1) scale까지 커짐. on = 설정(끄면 늘 실제 크기).
 * 기본 scale 3.5: 목성(약 33~50″)이 ×400(세로 시야 약 0.09°)에서 화면 높이의 약 1/3~1/2 — 사람이 ?tune=1로 고름
 */
export const PLANET_ZOOM = { scale: 3.5 };
export const planetScaleAt = (fovDeg, scale = PLANET_ZOOM.scale, on = true) => (on ? 1 + (scale - 1) * scopeMix(fovDeg) : 1);
