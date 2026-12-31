// 카메라만 둘레 돌기 (#161, Q106): 3인칭에서 마우스 오른쪽 버튼을 누르는 동안 카메라만 내 우주복 둘레를 돈다.
// 시선(look.yaw·pitch)은 그대로라 고개·몸·걷는 방향·room에 보내는 값은 바뀌지 않는다 — 내 얼굴(LED 표정)을 앞에서 볼 수 있게.
// 놓으면 ORBIT.returnSec에 걸쳐 원래 시점으로 천천히(시작·끝이 부드러운 곡선). 움직임 줄이기면 바로.
// 1인칭(또는 바뀌는 중)에서는 시작하지 않고, 도는 중에 1인칭으로 바뀌면 돌아오기 시작한다.
// 내 얼굴 크게 보기(Q126): 도는 동안 휠로 당기면 카메라가 헬멧 중심을 잇는 직선을 따라 다가간다 — 직선 위로만 움직이니
// 헬멧은 화면의 같은 자리에 머문 채 커진다(화면이 옆으로 흐르지 않음). 헬멧을 뚫지 않는 최소 거리에서 멈추고,
// 놓으면 각도와 함께 returnSec에 걸쳐 원래 거리로. 평소 휠(view.js wheelView)은 누르지 않을 때 그대로.
const DEG = Math.PI / 180;

export const ORBIT = {
  // 오른쪽 끌기 1px당 회전(감도 1 기준). #300(사람 11/23 22:5x '오른손은 한 번 끌 때 좀 더 많이 돌아도 되겠다'): 0.08 → 0.2(임시),
  // 왼쪽 끌기 둘러보기(LOOK.dragDegPerPx 0.04 × POINTER.gain 2 = 0.08°/px)는 그대로. 예전: 왼쪽과 같은 0.08(#274), 그 전 0.3.
  // 반 바퀴(얼굴 앞)까지 감도 0.7에서 180 / (0.2 × 0.7) ≈ 1,290px(예전 약 3,210px) — ?tune=1 '오른쪽 끌기 빠르기'로 사람이 고름
  degPerPx: 0.2,
  returnSec: 6, // 놓은 뒤 돌아오는 시간 — 6초(임시, 사람 11/23 22시 '끄는 것보다 돌아가는 게 빨라 돌릴 수 없음', 예전 2초·0.8초), ?tune=1(0.8~15초)로 고름
  maxPitch: 75 * DEG, // 시선 + 궤도 위아래 합의 한계(머리 위·발밑으로 뒤집히지 않게)
  dollyPerPx: 0.004, // 휠 1px에 헬멧까지 거리 e^−0.004배(평소 휠 view.js ZOOM.dollyPerPx와 같은 빠르기)
  minFaceDistance: 0.9, // m, 헬멧 중심까지 최소 거리 — 카메라 near 0.5 m(main.js) + 헬멧 반지름(배율 1에서 0.2 m) + 여유 0.2 m
  approachTau: 0.25, // 다가가는 거리가 휠을 따라가는 시간 상수(초, 평소 휠 ZOOM.distanceTau와 같음)
};

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const ease = (k) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, k)))) / 2; // 0→1, 시작·끝 속도 0

export function createOrbit() {
  // pull: 휠로 당긴 양(px, 목표) / near: 지금 다가간 양(px, pull을 부드럽게 따라감)
  // maxPull: 최소 거리까지 당길 수 있는 양(px) — 지난 프레임 orbitApproach가 정함, 그 전에는 제한 없음
  return { yaw: 0, pitch: 0, pull: 0, near: 0, maxPull: Infinity, active: false, from: null, t: 0 };
}

/** 오른쪽 버튼 누름. 3인칭(전환 중 아님)일 때만 시작. 돌아오는 중에 다시 누르면 그 자리에서 이어서 */
export function orbitPress(o, { mode, blend = 0 }) {
  if (mode !== 'third' || blend > 0.01) return false;
  o.active = true;
  o.from = null;
  o.pull = o.near; // 돌아오는 중이었으면 그 거리에서 이어서
  return true;
}

/** 누른 채 휠(deltaY px, 양수 = 빼기). 누르는 중이 아니면 false → 평소 휠(view.js)이 받는다 */
export function orbitWheel(o, deltaY) {
  if (!o.active) return false;
  o.pull = Math.min(o.maxPull, Math.max(0, o.pull - (deltaY || 0))); // 보간 전에 목표를 제한(끝에서 더 굴린 양은 버림)
  return true;
}

/** 누른 채 끌기(px). 오른쪽으로 끌면 카메라가 오른쪽으로 돈다(시선 끌기와 같은 느낌). lookPitch = 지금 시선 위아래 */
export function orbitMove(o, dxPx, dyPx, { sensitivity = 1, lookPitch = 0 } = {}) {
  if (!o.active) return;
  const k = ORBIT.degPerPx * DEG * sensitivity;
  o.yaw = wrap(o.yaw - (dxPx || 0) * k);
  const p = o.pitch - (dyPx || 0) * k;
  o.pitch = Math.min(ORBIT.maxPitch - lookPitch, Math.max(-ORBIT.maxPitch - lookPitch, p));
}

/** 놓음(버튼 떼기·창 벗어남·1인칭 전환): 지금 자리에서 원래 시점으로 돌아오기 시작 */
export function orbitRelease(o) {
  if (!o.active) return;
  o.active = false;
  o.pull = 0;
  if (o.yaw === 0 && o.pitch === 0 && o.near === 0) return;
  o.from = { yaw: wrap(o.yaw), pitch: o.pitch, near: o.near }; // 짧은 쪽으로 돌아옴
  o.t = 0;
}

/** 매 프레임. 돌아오는 중이면 returnSec에 걸쳐 0으로(움직임 줄이기면 바로 0), 누르는 중이면 다가가는 거리가 휠을 따라감 */
export function stepOrbit(o, dt, { reduced = false } = {}) {
  if (!o.from) {
    o.near += (o.pull - o.near) * (reduced ? 1 : 1 - Math.exp(-Math.max(0, dt) / ORBIT.approachTau));
    return;
  }
  o.t += dt;
  const k = reduced ? 1 : ease(o.t / ORBIT.returnSec);
  o.yaw = o.from.yaw * (1 - k);
  o.pitch = o.from.pitch * (1 - k);
  o.near = o.from.near * (1 - k);
  if (k >= 1) {
    o.yaw = 0;
    o.pitch = 0;
    o.near = 0;
    o.from = null;
  }
}

/**
 * 카메라 자리(cam)를 헬멧 중심(head) 쪽으로 near만큼 당긴 자리. 직선 위에서만 움직여 헬멧의 화면 위치는 그대로.
 * 거리는 minFaceDistance 아래로 내려가지 않고, 끝까지 당긴 뒤 더 굴린 양은 버린다(반대로 굴리면 바로 멀어지게).
 */
export function orbitApproach(o, cam, head) {
  const dx = cam.x - head.x;
  const dy = cam.y - head.y;
  const dz = cam.z - head.z;
  const d0 = Math.hypot(dx, dy, dz);
  o.maxPull = d0 > ORBIT.minFaceDistance ? Math.log(d0 / ORBIT.minFaceDistance) / ORBIT.dollyPerPx : 0;
  if (o.active) {
    // 목표(pull)와 지금 양(near) 모두 상한까지: 이번 프레임 stepOrbit이 상한 너머로 쌓은 양이 남지 않게(Codex f1eab10)
    o.pull = Math.min(o.pull, o.maxPull);
    o.near = Math.min(o.near, o.maxPull);
  }
  if (!(d0 > ORBIT.minFaceDistance)) return cam; // 이미 그보다 가까우면 그대로
  if (!(o.near > 0)) return cam;
  const s = Math.max(ORBIT.minFaceDistance, d0 * Math.exp(-o.near * ORBIT.dollyPerPx)) / d0;
  return { x: head.x + dx * s, y: head.y + dy * s, z: head.z + dz * s };
}

/**
 * 카메라에만 더할 각도. blend = 1인칭 섞임(0 = 3인칭 ~ 1 = 1인칭, view.js viewBlend).
 * 11/22 #202 ⑤: 돌던 중 1인칭으로 바뀌면 카메라 자리가 눈으로 옮겨 가는 만큼 둘레 각도도 같이 줄어
 * 1인칭에 닿는 순간 0 — 예전에는 0.5초 전환이 끝난 뒤에도 0.8초 복귀가 남아 헬멧 안에서 화면이 한 번 더 돌았다.
 */
export function orbitOffset(o, blend = 0) {
  const k = 1 - (Number.isFinite(blend) ? Math.min(1, Math.max(0, blend)) : 0);
  return { yaw: o.yaw * k, pitch: o.pitch * k };
}
