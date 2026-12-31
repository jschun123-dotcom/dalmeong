// 걷는 모션 (#69 ④): 다리·팔이 엇갈려 흔들리고, 달 중력이라 걸음마다 몸이 살짝 통통 뜸(걸음당 한 번).
// 공중(점프)에서는 무릎을 살짝 굽히고 팔을 옆으로 벌려 균형을 잡는 자세. 멈추면 부드럽게 서는 자세로.
// three.js와 무관한 순수 계산 — avatars.js가 각도를 우주복 관절에 넣는다.
import { followFactor } from './look.js';

export const GAIT = {
  strideM: 1.6, // 한 주기(왼발+오른발 두 걸음) 동안 가는 거리(m). 걸음 한 번 0.8 m
  refSpeed: 1.2, // 이 속도에서 흔들림이 가장 큼(motion.js 최고 속도)
  legSwing: 0.42, // 다리 앞뒤 최대 각(rad, 약 24°)
  armSwing: 0.32,
  bob: 0.06, // 걸음마다 몸이 뜨는 높이(m)
  blendTau: 0.12, // 걷기·서기·공중 자세가 바뀌는 시간 상수(초)
  air: { leg: 0.3, legBack: -0.2, armOut: 0.55 }, // 공중 자세: 한 다리 앞·한 다리 뒤, 팔 벌림(rad)
};

export function createGait() {
  return { phase: 0, amount: 0, air: 0 };
}

/** 한 프레임: speed = 수평 속도(m/s), grounded = 땅에 있는지 */
export function stepGait(g, speed, grounded, dt) {
  // 땅에서만 걸음이 진행됨(공중에서는 발이 멈춤)
  if (grounded) g.phase = (g.phase + ((2 * Math.PI * Math.max(0, speed)) / GAIT.strideM) * dt) % (2 * Math.PI);
  const k = followFactor(dt, GAIT.blendTau);
  const target = grounded ? Math.min(1, Math.max(0, speed) / GAIT.refSpeed) : 0;
  g.amount += (target - g.amount) * k;
  g.air += ((grounded ? 0 : 1) - g.air) * k;
  return g;
}

/**
 * 관절 각도(rad, 앞으로 차면 다리 양수)와 몸 높이(m).
 * legs/arms: [왼, 오른]. armOut: 팔을 옆으로 벌린 각(양수 = 바깥).
 */
export function gaitPose(g) {
  const s = Math.sin(g.phase);
  const walkLeg = GAIT.legSwing * g.amount * s;
  const walkArm = GAIT.armSwing * g.amount * s;
  const a = g.air;
  return {
    legs: [walkLeg * (1 - a) + GAIT.air.leg * a, -walkLeg * (1 - a) + GAIT.air.legBack * a],
    arms: [-walkArm * (1 - a), walkArm * (1 - a)], // 팔은 같은 쪽 다리와 반대로
    armOut: GAIT.air.armOut * a,
    bob: GAIT.bob * g.amount * (1 - a) * Math.abs(s), // 걸음마다(반 주기마다) 한 번 뜸
  };
}
