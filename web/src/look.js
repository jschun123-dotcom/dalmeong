// 시선 움직임 (결정 008): 느린 감도, 목표를 향해 부드럽게 따라가기, 놓으면 1~2초에 멈추는 관성,
// 숨 쉬는 듯한 미세 흔들림, "움직임 줄이기"(관성·흔들림 끔). 지평선은 항상 수평(roll 없음).
// DOM·three.js와 무관한 순수 상태 계산이라 테스트할 수 있다.

const DEG = Math.PI / 180;

export const LOOK = {
  dragDegPerPx: 0.04, // #5의 0.12°/px의 1/3에서 출발 (결정 008)
  followTau: 0.18, // 목표 각도를 따라가는 시간 상수(초)
  inertiaTau: 0.2, // 손을 놓은 뒤 남은 회전 속도가 줄어드는 시간 상수(초). 0.32에서 줄임(11/22 #202 ③ 놓은 뒤 더 밀려 천장으로)
  holdGraceSec: 0.05, // 누른 채 이 시간 넘게 마우스가 안 움직이면 '멈춘 것'으로 보고 기억한 속도를 줄여 간다
  holdTau: 0.08, // 그때 속도가 줄어드는 시간 상수(초). 놓을 때 이미 멈춰 있었다면 관성이 거의 남지 않음
  followTauMin: 0.03, // 확대 중 따라가기 시간 상수의 하한(초). 한 프레임에 툭 붙지 않을 만큼만 부드럽게
  zoomTau: 0.3,
  pitchMinDeg: -30,
  pitchMaxDeg: 89, // 천정(머리 위)까지 — 망원 따라가기(scope-follow)·코드가 정하는 한계
  dragPitchMaxDeg: 70, // 손(끌기·관성)으로 올려다보는 한계(11/22 #202 ③: 섞인 위아래가 쌓여 천장까지 가던 것). 이미 더 위면 내리기만
  maxLeadDeg: 45, // 목표가 지금 시선보다 이만큼 넘게 앞서지 않음 — 한꺼번에 들어온 큰 이동이 몇 프레임에 걸쳐 휙 돌지 않게(③)
  maxVelDegPerSec: 180, // 놓을 때 기억하는 속도 상한(③) — 관성으로 밀리는 양 = 속도 × inertiaTau, 최대 36°
  fovMinDeg: 10, // 휠 최대 확대(3인칭·일반)
  zoomLabelMin: 1.2, // 이 배율부터 '확대 ×N' 표시(사람 11/23 22시, 1.0 근처 깜빡임 방지)
  teleMaxZoom: 400, // 1인칭 망원: 기본 시야의 1/400까지(36° → 0.09°). 결정 015의 ×40에서 Q130(11/21)으로 늘림 — 토성 고리가 보이게(#215). 해·지구는 ×40 근처에서 보면 됨
  breathAmp: 0.03, // 3 cm
  breathPeriod: 5, // 초
};

/** dt초 동안 시간 상수 tau로 목표에 다가가는 비율 (0~1). tau ≤ 0 이면 즉시 1 */
export function followFactor(dt, tau) {
  if (!(tau > 0)) return 1;
  return 1 - Math.exp(-Math.max(0, dt) / tau);
}

export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

/** 숨 흔들림 높이(m). reduced이면 0 */
export function breathOffset(tSec, reduced, amp = LOOK.breathAmp, period = LOOK.breathPeriod) {
  return reduced ? 0 : amp * Math.sin((2 * Math.PI * tSec) / period);
}

/**
 * 카메라 숨 흔들림(m) — 1인칭에서만(다듬기 11/21 #202, 사람: 3인칭에서 화면이 같이 흔들려 멀미).
 * firstPerson = 1인칭 섞임(room.blend, 0 = 3인칭 ~ 1 = 1인칭). 전환 중에는 섞임만큼 천천히 켜지고 꺼짐
 */
export function viewBreathOffset(tSec, reduced, firstPerson) {
  const k = Number.isFinite(firstPerson) ? clamp(firstPerson, 0, 1) : 0;
  return k === 0 ? 0 : k * breathOffset(tSec, reduced);
}

export function createLookState({ yawDeg = 0, pitchDeg = 8, fovDeg = 36 } = {}) {
  const yaw = yawDeg * DEG;
  const pitch = pitchDeg * DEG;
  return {
    yaw, pitch, targetYaw: yaw, targetPitch: pitch,
    fov: fovDeg, targetFov: fovDeg,
    velYaw: 0, velPitch: 0, // 관성용 (rad/s)
    dragging: false,
    sinceMove: 0, // 누른 채 마지막으로 움직인 뒤 지난 시간(초)
  };
}

/**
 * 드래그 이동(px)을 목표 각도에 반영. sensitivity는 사용자 설정 배율(1 = 기본).
 * 확대할수록(fov가 작을수록) 같은 손 움직임에 덜 돈다.
 */
export function applyDrag(s, dxPx, dyPx, dt, { sensitivity = 1, baseFov = 36 } = {}) {
  const k = LOOK.dragDegPerPx * DEG * sensitivity * (s.fov / baseFov);
  // #5와 같은 "하늘을 잡아 끄는" 방향: 오른쪽으로 끌면 장면이 손을 따라 오른쪽으로(시선은 왼쪽),
  // 아래로 끌면 시선이 위로. (yaw는 three.js rotation.y: 양수 = 왼쪽으로 돎)
  const dYaw = dxPx * k;
  const dPitch = dyPx * k;
  if (!Number.isFinite(dYaw) || !Number.isFinite(dPitch)) return;
  const lead = LOOK.maxLeadDeg * DEG;
  s.targetYaw = s.yaw + clamp(s.targetYaw + dYaw - s.yaw, -lead, lead);
  s.targetPitch = dragPitch(s.targetPitch, dPitch);
  s.sinceMove = 0;
  if (dt > 0) {
    // 최근 속도를 부드럽게 기억해 두었다가 손을 놓으면 관성으로 쓴다(상한 maxVelDegPerSec)
    const a = followFactor(dt, 0.08);
    const vmax = LOOK.maxVelDegPerSec * DEG;
    s.velYaw = clamp(s.velYaw + (dYaw / dt - s.velYaw) * a, -vmax, vmax);
    s.velPitch = clamp(s.velPitch + (dPitch / dt - s.velPitch) * a, -vmax, vmax);
  }
}

/**
 * 손으로 바꾼 위아래 목표. 아래는 pitchMinDeg, 위는 dragPitchMaxDeg까지 — 망원 따라가기 등으로 이미 그보다 위에 있으면
 * 더 올라가지만 않고 그 자리에서 내려올 수 있음(한계로 툭 끌어내리지 않음)
 */
export function dragPitch(pitch, dPitch) {
  const hi = Math.max(LOOK.dragPitchMaxDeg * DEG, Math.min(pitch, LOOK.pitchMaxDeg * DEG));
  return clamp(pitch + dPitch, LOOK.pitchMinDeg * DEG, hi);
}

/** 확대 한계(가장 좁은 시야, 도). 1인칭 망원이면 기본 시야의 1/teleMaxZoom, 아니면 fovMinDeg (넓은 쪽을 택함) */
export function minFovDeg(baseFov, telescope = false) {
  return telescope ? Math.min(LOOK.fovMinDeg, baseFov / LOOK.teleMaxZoom) : LOOK.fovMinDeg;
}

/**
 * 망원을 쓸 수 있는 시점인지. view = 시점 신호(#10 room.js가 document.body.dataset.view에 'first' | 'third'를 씀).
 * 신호가 없으면(아바타가 아직 없는 화면) 지금 카메라가 눈높이이므로 1인칭으로 본다. 3인칭이면 10°에서 멈춤(결정 015)
 */
export function telescopeAllowed(view) {
  return view !== 'third';
}

/** 시점이 3인칭으로 바뀌어 망원이 막히면 목표 시야를 일반 한계(10°)로 되돌린다 → zoomTau로 천천히 넓어짐 */
export function limitZoomForView(s, baseFov, telescope) {
  s.targetFov = clamp(s.targetFov, minFovDeg(baseFov, telescope), baseFov);
}

/** 휠: 지수 배율로 목표 시야 변경 (deltaY > 0 이면 축소). telescope = 1인칭 망원 허용 */
export function applyZoom(s, deltaY, { baseFov = 36, telescope = false } = {}) {
  s.targetFov = clamp(s.targetFov * Math.exp(deltaY * 0.0012), minFovDeg(baseFov, telescope), baseFov);
}

/** 망원 구간인가: 일반 확대 한계(fovMinDeg)보다 더 들어감 — 망원 전용 동작(잠금·플레어·정보 카드 등)의 기준 */
export const isTelescope = (fov) => fov < LOOK.fovMinDeg - 1e-6;

/**
 * 배율 표시(사람 11/23 22시 '확대 시작하자마자 배율 표시'): 배율 z = 기본 시야 / 지금 시야.
 * 망원 구간이면 '망원 ×N'(정수 반올림), 그보다 넓어도 z ≥ LOOK.zoomLabelMin이면 '확대 ×1.5'(소수 한 자리), 아니면 null(1.0 근처 깜빡임 없게)
 */
export function telescopeLabel(fov, baseFov) {
  const z = baseFov / fov;
  if (isTelescope(fov)) return `망원 ×${Math.round(z)}`;
  if (z >= LOOK.zoomLabelMin - 1e-9) return `확대 ×${z.toFixed(1)}`;
  return null;
}

/**
 * 확대 배율에 따른 손맛(사람 확인 11/20 '망원 조종'). z = 지금 시야 / 기본 시야(1 = 확대 안 함, ×40이면 1/40).
 * 감도가 시야에 비례하듯 따라가기·관성 시간도 z에 비례 → 확대 중에는 손을 떼면 거의 바로 멈춤. z = 1이면 원래 값 그대로(느긋함 유지)
 */
export function lookTaus(fov, baseFov) {
  const z = clamp(fov / baseFov, 0, 1);
  return {
    follow: z < 1 ? Math.max(LOOK.followTauMin, LOOK.followTau * z) : LOOK.followTau,
    inertia: LOOK.inertiaTau * z,
  };
}

/** 한 프레임 진행. baseFov: 지금 기본 시야(확대 배율 계산용, 없으면 지금 시야 = 확대 안 함) */
export function stepLook(s, dt, { reduced = false, baseFov = s.fov } = {}) {
  const taus = lookTaus(s.fov, baseFov);
  if (s.dragging) {
    // 누른 채 멈춰 있으면 기억한 속도를 지난 시간만큼 줄인다 → 멈췄다가 놓아도 다시 돌지 않음
    const before = s.sinceMove;
    s.sinceMove += dt;
    const still = Math.max(0, s.sinceMove - Math.max(before, LOOK.holdGraceSec));
    if (still > 0) {
      const decay = 1 - followFactor(still, LOOK.holdTau);
      s.velYaw *= decay;
      s.velPitch *= decay;
    }
  }
  if (!s.dragging && !reduced) {
    // 관성: 남은 속도만큼 목표를 더 밀고, 속도는 지수적으로 줄어든다
    // 이 프레임 동안 줄어드는 속도를 적분한 만큼(v·τ·(1−e^(−dt/τ))). 확대 중 τ가 한 프레임보다 짧아도 한 프레임 치를 통째로 밀지 않음
    const push = taus.inertia * followFactor(dt, taus.inertia);
    s.targetYaw += s.velYaw * push;
    s.targetPitch = dragPitch(s.targetPitch, s.velPitch * push);
    const decay = 1 - followFactor(dt, taus.inertia);
    s.velYaw *= decay;
    s.velPitch *= decay;
  }
  if (reduced) {
    s.velYaw = 0;
    s.velPitch = 0;
  }
  const f = followFactor(dt, reduced ? 0 : taus.follow);
  s.yaw += (s.targetYaw - s.yaw) * f;
  s.pitch += (s.targetPitch - s.pitch) * f;
  s.fov += (s.targetFov - s.fov) * followFactor(dt, reduced ? 0 : LOOK.zoomTau);
}
