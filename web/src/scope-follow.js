// 망원 잠금 (#156 → #179, 결정 018 Q128): 하늘이 하나의 시계로 돌아 망원으로 보던 것이 화면 밖으로 흘러가는 것을 막되,
// 저절로 붙잡지 않고 **직접 고른 것만** 따라간다(Stellarium 방식, 결정 008 '카메라 자동으로 안 돌림').
// - 망원(확대 ×4 이상, look.js telescopeLabel)일 때 가운데 근처 대상(해·지구·행성·하늘 명소)에 옅은 표시와 이름(hint)
// - 클릭 또는 F로 잠금 → 천천히 따라감. 다시 누르면 풀림
// - 손으로 시점을 움직이면(끌기·마우스 잠금·Q/E·그 뒤 관성) 바로 풀림, 망원을 풀면 풀림, 대상이 안 보이게 되면 풀림
// - 자동으로 다시 잡지 않음
// 잠긴 동안은 시선(look.yaw·pitch)과 목표 각도를 함께 대상 방향에 정확히 맞춘다(#232 ⑤, 잠글 때만 천천히 다가감).
// DOM·three.js와 무관한 순수 계산(계약 테스트 대상).
import { LOOK, clamp, followFactor } from './look.js';

const DEG = Math.PI / 180;

export const FOLLOW = {
  pickFrac: 0.25, // 고를 수 있는 범위: 화면 가운데에서 시야(세로)의 1/4 안 = 가운데 반 너비의 원. 하늘이 1초에 0.1°쯤 돌아(해 한 바퀴 = 화면 60분)
  // ×40(0.9°)에서는 대상이 몇 초면 지나가므로 누를 여유를 둠
  tau: 1.2, // 잠근 순간의 어긋남이 줄어드는 시간 상수(초) — 천천히. 대상이 움직인 만큼은 매 프레임 그대로 옮겨 뒤처지지 않음
  manualEps: 1e-6, // 이보다 크게 목표 각도가 바뀌면 손이 움직인 것(라디안)
};

const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** 장면 방향 [x, y, z](단위) → 카메라 각도. main.js 카메라는 'YXZ' 순서: 앞 = (−sin yaw·cos pitch, sin pitch, −cos yaw·cos pitch) */
export function dirToYawPitch([x, y, z]) {
  const len = Math.hypot(x, y, z) || 1;
  return { yaw: Math.atan2(-x / len, -z / len), pitch: Math.asin(clamp(y / len, -1, 1)) };
}

/** 두 시선 사이 각도(라디안) */
export function angleBetween(a, b) {
  const v = (o) => [-Math.sin(o.yaw) * Math.cos(o.pitch), Math.sin(o.pitch), -Math.cos(o.yaw) * Math.cos(o.pitch)];
  const p = v(a);
  const q = v(b);
  return Math.acos(clamp(p[0] * q[0] + p[1] * q[1] + p[2] * q[2], -1, 1));
}

export function createFollow() {
  return { target: null, lastYaw: null, lastPitch: null, offset: null };
}

export function nearestTarget(look, targets) {
  const view = { yaw: look.yaw, pitch: look.pitch };
  let best = FOLLOW.pickFrac * look.fov * DEG;
  let name = null;
  for (const [k, dir] of Object.entries(targets)) {
    if (!dir) continue;
    const d = angleBetween(view, dirToYawPitch(dir));
    if (d < best) { best = d; name = k; }
  }
  return name;
}

/** 클릭 또는 F: 잠겨 있으면 풀고, 아니면 망원일 때 가운데 근처 대상을 잠금. 돌려주는 값 = 잠긴 대상 또는 null */
export function toggleLock(f, look, { active, targets }) {
  f.target = f.target === null && active ? nearestTarget(look, targets) : null;
  f.offset = null; // 다음 stepFollow가 잠근 순간의 어긋남을 잼
  return f.target;
}

/**
 * 하늘 목록에서 고른 대상을 바로 잠금(#232 ②, 사용자가 누른 뒤 망원으로 당겨졌을 때만 부름). 같은 프레임에 목록이 옮긴
 * 목표 각도를 '손이 움직임'으로 보지 않도록 지금 목표 각도를 기준으로 삼음
 */
export function lockTarget(f, key, look) {
  f.target = key;
  f.offset = null;
  f.lastYaw = look.targetYaw;
  f.lastPitch = look.targetPitch;
  return key;
}

/**
 * 매 프레임: stepLook 다음, **그 프레임의 화면 시각으로 계산한 대상 방향**(targets)으로 부름(#232 ⑤).
 * active = 지금 망원인가, targets = { 이름: 장면 방향 | null }, reduced = 움직임 줄이기.
 * 잠긴 동안 시선 = 대상 방향 + 잠근 순간의 어긋남(offset). 어긋남만 tau로 천천히 0이 되고, 대상이 움직인 만큼은
 * 그 프레임에 그대로 옮긴다 → 따라잡기 보간이 없어 ×400에서도 대상이 가운데에 멈춰 보임(예전: 목표 각도를 쫓는 보간이
 * 프레임 간격마다 다르게 뒤처져 덜덜거림). 잠금이 풀리면 시선은 그 자리에 그대로(시야·망원은 건드리지 않음, #232 ⑥)
 * 돌려주는 값 = { target: 잠긴 대상 | null, hint: 표시할 대상(잠긴 것, 아니면 고를 수 있는 가장 가까운 것) | null }
 */
export function stepFollow(f, look, dt, { active, targets, reduced = false }) {
  const manual = f.lastYaw !== null
    && (Math.abs(look.targetYaw - f.lastYaw) > FOLLOW.manualEps || Math.abs(look.targetPitch - f.lastPitch) > FOLLOW.manualEps);
  if (manual || !active || (f.target !== null && !targets[f.target])) f.target = null; // 손이 움직이면·망원을 풀면·안 보이면 놓음
  if (f.target === null) f.offset = null;
  if (f.target !== null) {
    const want = dirToYawPitch(targets[f.target]);
    if (!f.offset) f.offset = { yaw: wrap(look.yaw - want.yaw), pitch: look.pitch - want.pitch };
    const keep = 1 - followFactor(dt, reduced ? 0 : FOLLOW.tau);
    f.offset.yaw *= keep;
    f.offset.pitch *= keep;
    const yaw = look.yaw + wrap(want.yaw + f.offset.yaw - look.yaw); // 각도가 ±π에서 튀지 않게 지금 값에 이어 붙임
    const pitch = clamp(want.pitch + f.offset.pitch, LOOK.pitchMinDeg * DEG, LOOK.pitchMaxDeg * DEG);
    look.yaw = look.targetYaw = yaw; // 실제 시선까지 바로(stepLook의 따라가기 보간을 거치지 않음)
    look.pitch = look.targetPitch = pitch;
    look.velYaw = 0; // 남은 관성이 목표를 밀지 않게
    look.velPitch = 0;
  }
  f.lastYaw = look.targetYaw;
  f.lastPitch = look.targetPitch;
  return { target: f.target, hint: active ? (f.target ?? nearestTarget(look, targets)) : null };
}

/**
 * 잠금 클릭 판정(Q128): 끌지 않고 짧게 눌렀다 뗀 것만 클릭. 포인터 잠금 중에는 커서(clientX/Y)가 멈춰 있고
 * 시점은 movementX/Y로 움직이므로, 누르는 동안의 movement를 모두 더해 함께 본다(검토 2/2 지적 1:
 * 잠금 중 시점을 돌리며 누른 것을 클릭으로 보면 이동으로 풀린 대상을 다시 잡음).
 */
export const CLICK = { maxMovePx: 5, maxMs: 400 };
export const pressStart = (x, y, t) => ({ x, y, t, moved: 0 });
/** pointermove마다: movementX/Y를 더함(없으면 0) */
export function pressMove(p, dx = 0, dy = 0) {
  if (p) p.moved += Math.hypot(dx || 0, dy || 0);
}
/** 뗄 때: 커서가 옮긴 거리와 누적 movement 중 큰 쪽이 maxMovePx 미만이고 maxMs 안이면 클릭 */
export function isLockClick(p, x, y, t) {
  if (!p) return false;
  const moved = Math.max(p.moved, Math.hypot(x - p.x, y - p.y));
  return moved < CLICK.maxMovePx && t - p.t < CLICK.maxMs;
}

/** 화면 표시: 망원 글자 옆에 작게 */
export const followLabel = (tele, target) => (tele && target ? `${tele} · 따라가는 중` : tele);
