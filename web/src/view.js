// 시점 (#33 결정, dalmeong_social.md 3절): 3인칭 기본(등 뒤 약간 위에서 캐릭터를 봄), V로 1인칭(헬멧 안) — 0.5초 부드럽게 전환.
// 시선(yaw·pitch)은 마우스(look.js) 그대로, 여기서는 카메라 위치만 계산한다. 자동으로 카메라를 돌리지 않음(멀미 지침). 순수 계산.
//
// 휠 한 줄(Q57, 사람 확인 11/20): 3인칭에서 휠로 당기면 카메라가 머리 위쪽으로 다가가다가(기본 8.4 → 0.55 m)
// 그대로 1인칭(헬멧 안)으로 넘어가고, 더 당기면 바라보던 방향으로 망원. 반대로 굴리면 같은 길을 거꾸로 되짚어 3인칭으로.
// 하나의 값 u(당긴 양, 휠 px)로 나타낸다: 0 ~ U1 = 3인칭 다가가기, U1 이상 = 1인칭(U1 위로 더 당긴 만큼 망원).
// 화면 구도(카메라 높이·바라보는 점·기울기)와 1인칭 눈높이는 아바타 배율(avatar-scale.js)과 무관하다 — 사람 확인 11/20:
// 배율에 맞춰 카메라를 낮추니 지구가 화면 위로 올라가 위쪽이 잘렸고, 원래 구도가 좋았다. 몸만 배율을 따른다.

// 바라보는 점(사람 요청 11/20): 머리 위 0.6~1 m(기본 0.8). 캐릭터는 화면 가운데보다 아래, 지평선·지구가 가운데.
// 머리 높이는 기본 배율(0.8) 키 1.392 m로 잰다 — 화면 구도는 아바타 배율과 무관(위 사람 확인)이라 ?avatar=를 바꿔도 그대로.
export const HEAD_TOP_FOR_VIEW = 1.392; // SUIT_BASE.height × DEFAULT_AVATAR_SCALE(avatar-scale.js)
export const FOCUS_RANGE = [0.6, 1.0];
export const DEFAULT_FOCUS = 0.8;

/** 시점 값(cam 1배·바라보는 점 기본) */
export const VIEW_BASE = {
  switchSec: 0.5,
  eyeHeight: 1.55, // 헬멧 안 눈높이(배율 1 우주복 헬멧 중심과 같게, avatars.js)
  distance: 4.2, // 3인칭: 바라보는 점에서 카메라까지(m) × cam
  targetHeight: HEAD_TOP_FOR_VIEW + DEFAULT_FOCUS, // 3인칭: 바라보는 점 높이(머리 위 0.8 m)
  minAboveGround: 0.3, // 위를 올려다볼 때 카메라가 땅속으로 들어가지 않게
  headClear: { radius: 0.6, top: 2.0 }, // 카메라가 몸 기둥(반지름 0.6 m) 안이면 이 높이(배율 1 키 1.74 + 여유) 아래로 내려가지 않음
};

/** 3인칭 카메라 거리 배율 ?cam= (1.0~3.0 아무 숫자, 기본 2.0 — 사람 요청 11/20). 범위 밖은 가장자리로, 숫자가 아니면 기본 */
export const CAM_RANGE = [1, 3];
export const DEFAULT_CAM_SCALE = 2;

function parseRange(search, key, [lo, hi], fallback) {
  const raw = new URLSearchParams(search ?? '').get(key);
  if (raw === null || raw.trim() === '') return fallback;
  const v = Number(raw);
  return Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : fallback;
}
export const parseCamScale = (search) => parseRange(search, 'cam', CAM_RANGE, DEFAULT_CAM_SCALE);
/** 바라보는 점 ?focus= (머리 위 m, 0.6~1.0, 기본 0.8). 범위 밖은 가장자리로 */
export const parseFocus = (search) => parseRange(search, 'focus', FOCUS_RANGE, DEFAULT_FOCUS);

/** 카메라 거리 배율 cam·바라보는 점 focus에 맞춘 시점 값 */
export function viewFor(cam = DEFAULT_CAM_SCALE, focus = DEFAULT_FOCUS) {
  return { ...VIEW_BASE, distance: VIEW_BASE.distance * cam, targetHeight: HEAD_TOP_FOR_VIEW + focus };
}

export const VIEW = viewFor(parseCamScale(globalThis.location?.search), parseFocus(globalThis.location?.search));
const DEFAULT_VIEW = VIEW; // cameraPosition 기본값(테스트는 viewFor(cam)을 넘김)

export const ZOOM = {
  dollyPerPx: 0.004, // 3인칭 거리: 휠 1px에 e^−0.004배(한 칸 100px ≈ 33% 가까이, 기본 8.4 m에서 약 7칸에 머리 위)
  telePerPx: 0.0012, // 1인칭 시야: look.js applyZoom과 같은 빠르기
  minDistance: 0.55, // 이만큼 다가가면 1인칭으로 넘어감(헬멧 반지름 0.2 m 밖)
  exitPx: 90, // 1인칭·망원 없음에서 이만큼 더 빼야 3인칭으로(한 칸 남짓). 경계에서 깜빡이지 않게
  distanceTau: 0.25, // 거리가 목표를 따라가는 시간 상수(초)
};
/** 3인칭 다가가기 구간의 끝(px): 여기 닿으면 1인칭 */
export const ZOOM_U1 = Math.log(VIEW.distance / ZOOM.minDistance) / ZOOM.dollyPerPx;

/** 당긴 양 u의 3인칭 거리(m). U1 이상이면 최소 거리 */
export function thirdDistance(u) {
  return VIEW.distance * Math.exp(-Math.min(Math.max(u, 0), ZOOM_U1) * ZOOM.dollyPerPx);
}

export function createViewState(mode = 'third') {
  const first = mode === 'first';
  const u = first ? ZOOM_U1 : 0;
  // t: 0 = 3인칭, 1 = 1인칭 / u: 휠로 당긴 양 / distance: 지금 3인칭 거리(목표를 천천히 따라감)
  // thirdU: 1인칭인 동안 3인칭 카메라가 기다리는 자리(나올 때 거기서 시작)
  return { mode, t: first ? 1 : 0, u, distance: thirdDistance(u), thirdU: 0 };
}

/** 1인칭 시야 배율(지금 시야 / 기본 시야). 3인칭이거나 망원 구간 전이면 1 */
export function fovScale(v) {
  if (v.mode !== 'first') return 1;
  return Math.exp(-Math.max(0, v.u - ZOOM_U1) * ZOOM.telePerPx);
}

/**
 * 대상별 최대 배율(#244): 시야 배율이 minScale(가장 좁은 시야 / 기본 시야)보다 작아지지 않게 휠 양을 줄임.
 * 막힌 뒤에도 휠이 쌓이지 않아 반대로 굴리면 바로 풀림. 1인칭에서만
 */
export function clampTele(v, minScale) {
  if (v.mode !== 'first' || !(minScale > 0)) return v;
  const uMax = ZOOM_U1 + Math.max(0, Math.log(1 / Math.min(1, minScale)) / ZOOM.telePerPx);
  if (v.u > uMax) v.u = uMax;
  return v;
}

/** V 키(예전 그대로): 3인칭 → 1인칭(망원 없이), 1인칭 → 기본 3인칭(기본 거리, 망원 풀림). 휠 한 줄과 같은 상태를 씀 */
export function toggleView(v) {
  if (v.mode === 'first') {
    v.mode = 'third';
    v.u = 0;
  } else {
    v.thirdU = Math.min(v.u ?? 0, ZOOM_U1); // 들어가는 동안 3인칭 거리는 그대로
    v.mode = 'first';
    v.u = ZOOM_U1;
  }
  return v.mode;
}

/**
 * 휠(deltaY px, 양수 = 빼기). teleSpanPx = 망원 구간 길이(px, 기본 시야 → 가장 좁은 시야). 돌려주는 값 = 바뀐 뒤 모드.
 * 3인칭에서 U1에 닿으면 1인칭, 1인칭에서 U1 − exitPx 아래로 내려가면 3인칭(그 사이는 '더 빼면 나간다'는 여유, 시야는 그대로).
 */
export function wheelView(v, deltaY, teleSpanPx) {
  const hi = ZOOM_U1 + Math.max(0, teleSpanPx);
  v.u = Math.min(hi, Math.max(0, v.u - deltaY));
  if (v.mode === 'third' && v.u >= ZOOM_U1) {
    v.mode = 'first';
    v.thirdU = ZOOM_U1; // 휠로 들어왔으면 V로 나갈 때 머리 바로 뒤(넘어간 그 거리)
  } else if (v.mode === 'first' && v.u < ZOOM_U1) {
    // 망원이 다 풀린 뒤 더 빼는 중: 나갈 자리가 휠을 따라감(V로 들어왔어도 거리가 머리 뒤로 미리 와 있음)
    v.thirdU = v.u;
    if (v.u < ZOOM_U1 - ZOOM.exitPx) v.mode = 'third';
  }
  return v.mode;
}

/** 전환 진행. reduced(움직임 줄이기)면 바로 바뀜. 3인칭 거리도 여기서 목표를 따라감 */
export function stepView(v, dt, { reduced = false } = {}) {
  const target = v.mode === 'first' ? 1 : 0;
  if (reduced) v.t = target;
  else {
    const step = dt / VIEW.switchSec;
    v.t = target > v.t ? Math.min(target, v.t + step) : Math.max(target, v.t - step);
  }
  // 1인칭이면 3인칭 거리는 돌아갈 자리(휠로 들어왔으면 머리 바로 뒤 → 거기서 빠져나옴, V면 원래 거리)
  const goal = thirdDistance(v.mode === 'first' ? v.thirdU ?? 0 : v.u);
  v.distance = v.distance ?? goal;
  v.distance += (goal - v.distance) * (reduced ? 1 : 1 - Math.exp(-Math.max(0, dt) / ZOOM.distanceTau));
  return v;
}

/** 전환 비율에 부드러운 시작·끝 */
export function viewBlend(v) {
  return v.t * v.t * (3 - 2 * v.t);
}

/**
 * 카메라 위치. 캐릭터 발 위치(x, z), 발밑 높이 ground, 시선 yaw·pitch(three.js: yaw 0이면 −z, pitch 양수면 위).
 * groundAt(x, z): 카메라 자리의 바닥 높이(3인칭 카메라가 땅 밑으로 가지 않게).
 * 휠 길(사람 요청 11/20): 바라보는 점은 거리와 상관없이 머리 위에 머문다 → 다가가는 카메라는 머리 뒤가 아니라
 * 머리 위로 지나가고(헬멧을 뚫지 않음), 1인칭 전환은 머리 위 가까운 자리에서 눈높이로 내려앉는다.
 * 몸 기둥(headClear.radius) 안에서는 headClear.top 아래로 내려가지 않는다(위를 올려다볼 때도 몸을 뚫지 않게).
 */
export function cameraPosition(v, { x, z, ground, yaw, pitch }, groundAt = () => ground, VIEW = DEFAULT_VIEW) {
  const eye = { x, y: ground + VIEW.eyeHeight, z };
  const d = v.distance ?? VIEW.distance;
  const fx = -Math.sin(yaw) * Math.cos(pitch);
  const fy = Math.sin(pitch);
  const fz = -Math.cos(yaw) * Math.cos(pitch);
  const third = {
    x: x - fx * d,
    y: ground + VIEW.targetHeight - fy * d,
    z: z - fz * d,
  };
  third.y = Math.max(third.y, groundAt(third.x, third.z) + VIEW.minAboveGround);
  if (Math.hypot(third.x - x, third.z - z) < VIEW.headClear.radius) third.y = Math.max(third.y, ground + VIEW.headClear.top);
  const k = viewBlend(v);
  return {
    x: third.x + (eye.x - third.x) * k,
    y: third.y + (eye.y - third.y) * k,
    z: third.z + (eye.z - third.z) * k,
  };
}
