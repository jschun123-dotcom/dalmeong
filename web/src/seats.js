// 머물 자리와 앉기 (#71, #168). 자리 번호 0~14 (계약 11·14절, 사람 결정: 시연용 15자리).
// 글로 안내하지 않고(결정 011) 빈자리가 은은하게 빛나 "여기 앉으면 되는구나"를 알게 한다. 순수 계산만 — 그리기는 seat-view.js.
// #168: 한 줄로 늘어선 의자 대신 여러 가지 앉을 것(2인 그네·벤치·흔들의자·해먹·바위)을 무리·혼자 자리로 흩어 둔다.
//   - 언덕(처음 서는 곳 앞, 'deck') 0~7, 모래사장(물가에서 약 4~6 m 뭍 쪽, 'beach') 8~14
//   - 자리 번호는 그대로, 어떤 사물의 몇째 자리인지는 화면 설정값(계약 밖). 땅 모양이 바뀌면 여기 숫자만 바꾼다.
//   - 흔들림은 물리 계산 없이 미리 정한 느린 사인 움직임. 주기는 돔 중력(motion.js, 사람이 고른 점프 중력)의 진자 주기
//     → 낮은 중력이라 지구보다 느림. 모두 같은 시계(서버 시각)라 같은 그네에 앉은 둘은 같이 흔들림.

import { AVATAR_SCALE } from './avatar-scale.js';
import { MOTION } from './motion.js';

// 아바타 배율 1일 때 앉는 높이(m). 앉는 면(몸에 붙은 값)만 우주복 크기(#10 ?avatar=)에 맞춰 배율을 곱한다.
// 1인칭 눈높이는 배율과 무관(view.js, 사람 확인 11/20)이라 앉을 때 눈 내려가는 높이도 그대로.
export const SIT_BASE = {
  seatHeight: 0.42, // 앉는 면 높이 = 앉은 우주복 엉덩이 높이(avatars.js SIT.drop이 이 값으로 맞춤)
  eyeDrop: 0.45, // 앉으면 눈이 내려가는 높이(벤치에 앉은 우주복 기준 [추론])
};

/** 배율 scale의 앉는 면 높이(× scale)·앉을 때 눈 내려가는 높이(그대로) */
export function sitFor(scale) {
  return { seatHeight: SIT_BASE.seatHeight * scale, eyeDrop: SIT_BASE.eyeDrop };
}

export const SEAT_COUNT = 15;
export const SEAT = {
  sitRange: 1.6, // 이 거리(m) 안의 빈자리에 F로 앉음
  nearRange: 6, // 이 거리 안이면 빈자리가 조금 더 밝게(다가가면 은은히)
  idleGlow: 0.35, // 멀리서도 보이는 빈자리 빛(처음 들어온 사람에게 자리를 알려 줌)
  nearGlow: 1, // 가까이 갔을 때
  fadeSec: 1.5, // 빛이 바뀌는 데 걸리는 시간(갑작스럽지 않게)
  height: sitFor(AVATAR_SCALE).seatHeight, // 앉는 면 높이(m), 아바타 배율에 맞춤
};

// 앉을 것 종류. seats: 사물 안 자리의 옆(x) 위치(m, 사물 기준). sway: 흔들림 — kind 'pendulum'은 길이 len(m)의 진자,
// 'rocker'는 지구에서의 주기 earthSec를 중력 비율로 늘림(흔들의자도 무게로 되돌아오는 진자와 같은 꼴: 주기 ∝ 1/√g).
// amp = 흔들리는 각(라디안). 흔들리는 방향은 사물의 앞뒤. 앉은 사람의 움직임은 그림과 같은 축 회전(swayFrame)으로 계산.
export const SEAT_KINDS = {
  swing: { name: '2인 그네', seats: [-0.38, 0.38], sway: { kind: 'pendulum', len: 1.5, amp: 0.09 } },
  bench: { name: '벤치', seats: [-0.8, 0, 0.8], sway: null },
  rocking: { name: '흔들의자', seats: [0], sway: { kind: 'rocker', earthSec: 1.8, amp: 0.05 } },
  hammock: { name: '해먹', seats: [0], sway: { kind: 'pendulum', len: 0.75, amp: 0.06 } },
  rock: { name: '달 바위', seats: [0], sway: null },
};
const EARTH_G = 9.80665;

// 사물 배치표: 언덕 8자리(0~7) → 모래사장 7자리(8~14) 순서로 자리 번호를 매김. phase = 흔들림 시작 위상(사물마다 다르게)
// 언덕 가운데(지구·수면 반사 쪽)는 낮은 벤치만, 키 큰 그네·해먹은 옆으로(반사를 가리지 않게)
export const SEAT_OBJECTS = [
  { id: 'deck-bench', kind: 'bench', group: 'deck', x: 0, z: -5.2, phase: 0 },
  { id: 'deck-swing', kind: 'swing', group: 'deck', x: -5.5, z: -6, phase: 0.3 },
  { id: 'deck-rocking', kind: 'rocking', group: 'deck', x: 6.2, z: -5.6, phase: 1.7 },
  { id: 'deck-rock', kind: 'rock', group: 'deck', x: 3.6, z: -3.6, phase: 0 },
  { id: 'deck-hammock', kind: 'hammock', group: 'deck', x: -10, z: -4.2, phase: 2.6 },
  { id: 'beach-bench', kind: 'bench', group: 'beach', x: 3, z: -43.5, phase: 0 },
  { id: 'beach-swing', kind: 'swing', group: 'beach', x: -6, z: -42.5, phase: 4.1 },
  { id: 'beach-rocking', kind: 'rocking', group: 'beach', x: 9.5, z: -42.8, phase: 5.2 },
  { id: 'beach-rock', kind: 'rock', group: 'beach', x: -12.5, z: -43.8, phase: 0 },
];

/** 사물을 땅에 조금 묻는 깊이(m) — 땅에 놓인 느낌. 사물과 앉은 사람이 같은 값을 씀 */
export const SEAT_SINK = 0.03;

/** 사물 밑면 높이: 사물 중심의 땅 높이 − SEAT_SINK. heightAt = (x, z) → 땅 높이(land-height.js landHeight) */
export function objectBaseY(o, heightAt) {
  return heightAt(o.x, o.z) - SEAT_SINK;
}

/**
 * 앉은 사람 몸을 올리거나 내릴 높이(m, Codex cb316f2 지적 1): 몸은 자기 자리의 땅 높이(bodyGroundAt)에 서지만
 * 사물은 중심의 땅 높이에 놓이므로, 경사에서는 그 차이만큼 옮겨야 앉는 면과 맞음. 내 몸·다른 사람 모두 이 값을 씀
 */
export function seatLift(seatInfo, bodyGroundAt, heightAt) {
  const o = SEAT_OBJECTS.find((q) => q.id === seatInfo.obj);
  if (!o) return 0;
  return objectBaseY(o, heightAt) - bodyGroundAt(seatInfo.x, seatInfo.z);
}

/** 사물이 바라보는 방향: 지구(−z) 쪽, 가운데(지구 아래)를 조금 향하게 */
export const objectYaw = (o) => Math.atan2(o.x, 40);

/** 자리 15개: {seat, group, obj, kind, x, z, yaw}. yaw 0 = 지구(−z) 쪽을 바라봄. 사물 안 자리는 사물의 옆(오른쪽) 방향으로 늘어섬 */
export function seatLayout(objects = SEAT_OBJECTS) {
  const seats = [];
  for (const o of objects) {
    const yaw = objectYaw(o);
    const rx = Math.cos(yaw); // 오른쪽 = (cos yaw, −sin yaw) — 앞 = (−sin yaw, −cos yaw)
    const rz = -Math.sin(yaw);
    for (const lx of SEAT_KINDS[o.kind].seats) {
      seats.push({ seat: seats.length, group: o.group, obj: o.id, kind: o.kind, x: o.x + lx * rx, z: o.z + lx * rz, yaw });
    }
  }
  return seats;
}

/**
 * 흔들리는 부분의 틀(사물 기준, 그림 seat-view.js와 앉은 사람 seatSway가 같이 씀 — Codex cb316f2 지적 2):
 * pivotY = 축 높이, seatY = 축 기준 앉는 면 높이, sign = 앞으로 흔들 때 rotation.x 부호. h = 앉는 면 높이(아바타 배율 반영)
 * 그네·해먹: 앉는 면 위 len 높이의 가로대에 매달림 / 흔들의자: 바닥 접점을 축으로 기욺 / 흔들리지 않으면 사물 자체
 */
export function swayFrame(kind, h = SEAT.height) {
  const s = SEAT_KINDS[kind].sway;
  if (!s) return { pivotY: 0, seatY: h, sign: 1 };
  if (s.kind === 'pendulum') return { pivotY: h + s.len, seatY: -s.len, sign: 1 };
  return { pivotY: 0, seatY: h, sign: -1 };
}

/** 흔들림 주기(초): 진자 2π√(L/g), 흔들의자 = 지구 주기 × √(지구 g / g). 흔들리지 않으면 0 */
export function swayPeriod(kind, g = MOTION.gravity) {
  const s = SEAT_KINDS[kind].sway;
  if (!s) return 0;
  return s.kind === 'pendulum' ? 2 * Math.PI * Math.sqrt(s.len / g) : s.earthSec * Math.sqrt(EARTH_G / g);
}

/** 주소 옵션 ?sway= : 흔들림 세기 배율(0 = 흔들리지 않음, 기본 1, 0~2). 사람이 눈으로 고르는 값 */
export function parseSway(search) {
  let v = 1;
  try { v = Number(new URLSearchParams(search ?? '').get('sway') ?? 1); } catch { v = 1; }
  return Number.isFinite(v) ? Math.min(2, Math.max(0, v)) : 1;
}
export const SWAY_SCALE = parseSway(globalThis.location?.search);

/** 시각 tSec(모두 같은 서버 시계)의 사물 흔들림 각(라디안, 앞으로 + ). 흔들리지 않는 사물·scale 0이면 0 */
export function swayAngle(obj, tSec, { g = MOTION.gravity, scale = SWAY_SCALE } = {}) {
  const s = SEAT_KINDS[obj.kind].sway;
  if (!s || !(scale > 0)) return 0;
  return s.amp * scale * Math.sin((2 * Math.PI * tSec) / swayPeriod(obj.kind, g) + obj.phase);
}

/**
 * 흔들림을 따를 자리(#168, Codex b0bf593 ①): 자리에 앉아 있으면 그 자리, 일어서는 중(서기·앉은 정도 > 0)이면 앉았던 자리를 줄여 가며,
 * 다 일어섰거나 바닥에 앉으면(sit + 자리 null) 없음(null) — 그네에서 일어난 뒤 바닥에 앉아도 흔들림이 남지 않게.
 * pose = 'sit'|'stand', seat = 자리 번호 또는 null, sitAmt = 지금 앉은 정도(0~1)
 */
/**
 * 내 자세(#168, Codex 386dd09): 앉을 자리(seat)와 자세(pose)를 따로 — 앉기를 원하면(want ≠ null) 'sit',
 * 승인된 자리(mySeat)가 아직 없으면 자리 null(바닥에 앉는 것과 같은 자세). 서 있으면 'stand'·null.
 * room.js는 이 결과를 swaySeatNext에 그대로 넘긴다(자리 null만 보고 'stand'로 바꾸지 않게).
 */
export function myPose(want, mySeat) {
  if (want === null || want === undefined) return { pose: 'stand', seat: null };
  return { pose: 'sit', seat: Number.isInteger(mySeat) ? mySeat : null };
}

export function swaySeatNext(prev, pose, seat, sitAmt) {
  if (pose === 'sit') return Number.isInteger(seat) ? seat : null;
  return sitAmt > 0 ? prev : null;
}

/**
 * 자리 seatInfo(seatLayout 한 칸)에 앉은 사람의 흔들림 이동 {dx, dy, dz}(m): 앉는 면(축 기준 높이 seatY)을 그림과 같은 각
 * φ = sign·θ로 x축 둘레로 돌린 만큼 — 위로 seatY(cosφ − 1), 사물 앞(−z)으로 −seatY·sinφ. 그네·해먹은 진자 끝(L·sinθ, L(1 − cosθ)),
 * 흔들의자는 앉은 높이 h에서 앞뒤로 h·sinθ·아래로 조금. 같은 사물의 자리는 같은 각 → 같이 흔들림. opts.h = 앉는 면 높이(배율별)
 */
export function seatSway(seatInfo, tSec, opts = {}) {
  const obj = SEAT_OBJECTS.find((o) => o.id === seatInfo.obj);
  const a = obj ? swayAngle(obj, tSec, opts) : 0;
  if (a === 0) return { dx: 0, dy: 0, dz: 0 };
  const { seatY, sign } = swayFrame(obj.kind, opts.h ?? SEAT.height);
  const phi = sign * a;
  const fwd = -seatY * Math.sin(phi);
  const up = seatY * (Math.cos(phi) - 1);
  return { dx: -Math.sin(seatInfo.yaw) * fwd, dy: up, dz: -Math.cos(seatInfo.yaw) * fwd };
}

// "같이 앉음"(#168, 결정 018 Q102): 같은 사물을 함께 쓰는 사람끼리, 또는 서로 다른 사물이라도 이 거리(m) 안의 이웃. #114 숨 리듬이 씀
export const TOGETHER_RANGE = 2.5;
/** 두 자리(seatLayout 칸)가 "같이 앉음"인지. 같은 자리는 아님 */
export function sitsTogether(a, b, range = TOGETHER_RANGE) {
  if (!a || !b || a.seat === b.seat) return false;
  return a.obj === b.obj || Math.hypot(a.x - b.x, a.z - b.z) <= range;
}

/** 가장 가까운 빈자리(range 안). 없으면 null. taken: 다른 사람이 앉은 번호들(Set) */
export function nearestFreeSeat(seats, x, z, taken, range = SEAT.sitRange) {
  let best = null;
  for (const s of seats) {
    if (taken.has(s.seat)) continue;
    const d = Math.hypot(s.x - x, s.z - z);
    if (d <= range && (!best || d < best.d)) best = { seat: s.seat, d };
  }
  return best ? best.seat : null;
}

/** 빈자리 빛의 목표 세기: 누가 앉았으면 0, 아니면 멀리서 idleGlow, 가까이 nearGlow(그 사이 부드럽게) */
export function glowTarget(seat, x, z, occupied, cfg = SEAT) {
  if (occupied) return 0;
  const d = Math.hypot(seat.x - x, seat.z - z);
  const k = 1 - Math.min(1, Math.max(0, (d - cfg.sitRange) / (cfg.nearRange - cfg.sitRange)));
  const near = k * k * (3 - 2 * k);
  return cfg.idleGlow + (cfg.nearGlow - cfg.idleGlow) * near;
}

/** 빛 세기를 목표 쪽으로 일정한 빠르기(0→1에 fadeSec)로 옮김, 넘치지 않음 */
export function stepGlow(current, target, dt, fadeSec = SEAT.fadeSec) {
  const step = Math.max(0, dt) / fadeSec;
  return current < target ? Math.min(target, current + step) : Math.max(target, current - step);
}

/** 스냅샷 사람들 중 자리에 앉은 번호(나는 빼고) */
export function takenSeats(people, myId) {
  const taken = new Set();
  for (const p of people ?? []) {
    if (p.id !== myId && p.pose === 'sit' && Number.isInteger(p.seat)) taken.add(p.seat);
  }
  return taken;
}
