// 캐릭터 움직임 (#69): 땅에서는 입력에 바로 반응, 느린 관성은 공중에서만 → '반응이 느린' 게 아니라 '중력이 약한' 느낌.
//   - 땅: 최고 속도까지 0.12초, 멈추는 데 0.15초. 경사·언덕에서는 발밑 높이(groundAt)에 붙음
//   - 점프(Space): 기본 = 중력 돔(연출, 사람 11/22 결정 018 끝) 중력 약 0.65 m/s² — 체공 3.0초·최고 약 0.73 m
//     (존 영 0.69 m와 예전 돔 0.77 m의 중간). 바다 물결 중력은 진짜 1.62 그대로.
//     비교: ?jump=young = 아폴로 16 존 영이 힘껏 뛴 점프(진짜 달 중력, 1.85초·0.69 m), ?jump=normal = 영의 경례 점프(1.45초·0.42 m)
//   - 공중: 뛰어오를 때의 속도를 그대로 가지고 감, 방향은 땅의 AIR_CONTROL 비율만큼만 바꿈
// walk.js(가속 1초·멈춤 2초)를 대신한다 — 사람 확인(11/20)에서 "중력 느낌이 아니라 그냥 반응이 느림".
// 방향은 시선(yaw) 기준, 걸을 수 있는 범위(walk-area.js) 가장자리에서는 바깥 방향만 천천히 멈춤. 순수 계산.
import { WALK_AREA, keepInside, limitVelocity } from './walk-area.js';
import { LUNAR_G } from './sea-waves.js';

/**
 * 점프 세 가지(사람 11/22, 결정 018 끝). 체공 시간은 평평한 땅 기준. 규칙: 체공 T = 2·v₀/g, 최고 높이 = g·T²/8
 *   dome  : 기본. 중력 돔(연출) — 높이 0.73 m를 체공 3.0초로: g = 8·0.73/3.0² ≈ 0.65 m/s² → v₀ 0.975 m/s, 최고 0.731 m
 *   young : ?jump=young. 아폴로 16 존 영이 힘껏 뛴 점프(ALSJ 170:21) — 진짜 달 중력, 체공 1.85초 → 1.50 m/s, 0.69 m
 *   normal: ?jump=normal. 영의 경례 점프(ALSJ ALSEP Off-load) — 체공 1.45초 → 1.17 m/s, 0.42 m
 */
export const DOME_G = 0.65;
export const JUMP_PRESETS = {
  dome: { gravity: DOME_G, airTimeSec: 3.0 },
  young: { gravity: LUNAR_G, airTimeSec: 1.85 },
  normal: { gravity: LUNAR_G, airTimeSec: 1.45 },
};

/** 주소 검색 문자열 → 점프 종류. ?jump=young·normal, 나머지는 모두 기본(dome) */
export function parseJump(search) {
  let q = null;
  try { q = new URLSearchParams(search ?? ''); } catch { return 'dome'; }
  const j = q.get('jump');
  return j === 'young' || j === 'normal' ? j : 'dome';
}

export const JUMP_KIND = parseJump(globalThis.location?.search);
const JUMP = JUMP_PRESETS[JUMP_KIND];

export const MOTION = {
  maxSpeed: 1.2, // m/s, 느긋한 걸음(dalmeong_social.md: 1.0~1.4)
  accelSec: 0.12, // 땅: 0 → 최고 속도
  stopSec: 0.15, // 땅: 최고 속도 → 0
  airControl: 0.06, // 공중에서 속도를 바꿀 수 있는 정도 = 땅의 6%(1초에 약 0.6 m/s)
  gravity: JUMP.gravity, // m/s² 기본 중력 돔 0.65(연출, 결정 018 끝)
  airTimeSec: JUMP.airTimeSec, // 평평한 땅에서 뛰어 내려올 때까지(기본 3.0초)
};

/** 점프 처음 속도(m/s): 체공 시간 T = 2·v₀/g 에서 */
export function jumpSpeed(g = MOTION.gravity, airTime = MOTION.airTimeSec) {
  return (g * airTime) / 2;
}

/** 점프 최고 높이(m) = v₀²/(2g) */
export function jumpPeak(g = MOTION.gravity, airTime = MOTION.airTimeSec) {
  const v = jumpSpeed(g, airTime);
  return (v * v) / (2 * g);
}

export function createMotionState(x = 0, z = 0, y = 0) {
  return { x, y, z, vx: 0, vy: 0, vz: 0, grounded: true, airTime: 0 };
}

/** 시선 기준 입력 → 가려는 수평 속도 */
function targetVelocity(input, yaw) {
  let f = input.forward || 0;
  let r = input.right || 0;
  const len = Math.hypot(f, r);
  if (len > 1) {
    f /= len;
    r /= len;
  }
  // 시선 앞 = (−sin yaw, −cos yaw), 오른쪽 = (cos yaw, −sin yaw)
  return {
    tx: (-Math.sin(yaw) * f + Math.cos(yaw) * r) * MOTION.maxSpeed,
    tz: (-Math.cos(yaw) * f - Math.sin(yaw) * r) * MOTION.maxSpeed,
    moving: len > 0,
  };
}

/** 속도를 목표 쪽으로 최대 rate(m/s)만큼 */
function approach(s, tx, tz, rate) {
  const dx = tx - s.vx;
  const dz = tz - s.vz;
  const d = Math.hypot(dx, dz);
  if (d <= rate) {
    s.vx = tx;
    s.vz = tz;
  } else {
    s.vx += (dx / d) * rate;
    s.vz += (dz / d) * rate;
  }
}

/**
 * 한 프레임. input: {forward, right} 각 −1~1, jump: 이번 프레임에 Space를 눌렀는지,
 * thrust(선택): 분사가 미는 힘을 정하는 함수 (vy, 땅 위 높이) → m/s²(위로) — 분사 둥실(#157, jet.js). 없으면 0.
 * yaw: three.js rotation.y(0이면 −z를 봄). groundAt(x, z): 발밑 높이.
 * reduced(움직임 줄이기): 땅에서 가감속 없이 바로. 점프는 스스로 누르는 것이라 그대로 둠.
 */
export function stepMotion(s, input, yaw, dt, { reduced = false, area = WALK_AREA, groundAt = () => 0 } = {}) {
  const { tx, tz, moving } = targetVelocity(input, yaw);
  const groundRate = MOTION.maxSpeed / MOTION.accelSec; // m/s²
  if (s.grounded) {
    if (reduced) {
      s.vx = tx;
      s.vz = tz;
    } else {
      approach(s, tx, tz, (MOTION.maxSpeed / (moving ? MOTION.accelSec : MOTION.stopSec)) * dt);
    }
  } else if (moving) {
    // 공중: 누르는 쪽으로 아주 조금만. 놓아도 속도는 그대로(멈출 마찰이 없음)
    approach(s, tx, tz, groundRate * MOTION.airControl * dt);
  }

  // 가장자리: 실제로 움직이는 속도에서 바깥 방향만 줄임. s.vx·vz는 '가려는 속도'로 그대로(walk.js와 같은 이유)
  const v = limitVelocity(area, s.x, s.z, s.vx, s.vz);
  const p = keepInside(area, s.x + v.vx * dt, s.z + v.vz * dt);
  s.x = p.x;
  s.z = p.z;

  const g = groundAt(s.x, s.z);
  if (s.grounded) {
    if (input.jump || (input.thrust && input.thrust(0, 0) > MOTION.gravity)) {
      s.grounded = false;
      s.vy = input.jump ? jumpSpeed() : 0; // 분사만이면 제자리에서 천천히 떠오름
      s.airTime = 0;
      s.y = Math.max(s.y, g);
    } else {
      s.y = g; // 오르막·내리막 모두 발밑에 붙음(내리막에서 공중에 뜨지 않음)
      s.vy = 0;
    }
  }
  if (!s.grounded) {
    s.airTime += dt;
    // 반 스텝 적분(속도의 평균으로 이동): 프레임 간격이 달라도 체공 시간이 같게
    const vy0 = s.vy;
    const up = input.thrust ? input.thrust(s.vy, s.y - g) : 0;
    s.vy += (up - MOTION.gravity) * dt;
    s.y += ((vy0 + s.vy) / 2) * dt;
    if (s.y <= g) {
      s.y = g; // 땅속으로 들어가지 않음(오르막에 내려앉아도)
      s.vy = 0;
      s.grounded = true;
    }
  }
  return s;
}
