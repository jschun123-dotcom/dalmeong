// 하늘 목록에서 고르기 (#232 ②): 사용자가 누를 때만(결정 008 '카메라 자동으로 안 돌림') 카메라가 천천히 돌아 대상을 보고,
// 망원으로 당긴 뒤 잠금. 손으로 시점을 움직이면 바로 그만둠. DOM·three.js와 무관한 순수 계산(계약 테스트 대상).
import { clamp } from './look.js';
import { angleBetween, dirToYawPitch } from './scope-follow.js';
import { zoomFloorDeg } from './zoom-limit.js';

const DEG = Math.PI / 180;

export const GOTO = {
  minSec: 1.5, // 가까우면 1.5초
  secPer90: 1.5, // 90°마다 1.5초 더(반 바퀴면 4.5초) — 갑작스럽지 않게
  maxSec: 4.5,
  manualEps: 1e-6, // 이보다 크게 목표 각도가 바뀌면 손이 움직인 것(라디안)
  // 대상마다 알맞은 배율(사람 11/23 #281, 고정 ×200·×400 대신): 보이는 지름이 화면 세로의 이만큼 차게
  fill: { sun: 0.6, earth: 0.6, planet: 0.2 }, // 해·지구는 원판이 넉넉히, 행성은 둘레 하늘(위성·고리)과 함께
  landmarkFill: 1.6, // 명소는 사진 시야각의 1.6배가 화면 세로가 되게(사진 전체와 둘레 하늘)
};

/** 돌아가는 시간(초): 돌 각도(라디안)에 비례, minSec~maxSec */
export const gotoSec = (angleRad) => clamp(GOTO.minSec + (angleRad / (90 * DEG)) * GOTO.secPer90, GOTO.minSec, GOTO.maxSec);

const ease = (t) => t * t * (3 - 2 * t);
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

/** 누를 때: 지금 시선에서 시작. key = 대상 이름, dir = 그때 대상 방향 */
export function startGoto(look, key, dir) {
  const want = dirToYawPitch(dir);
  const from = { yaw: look.targetYaw, pitch: look.targetPitch };
  return { key, from, dyaw: wrap(want.yaw - from.yaw), t: 0, sec: gotoSec(angleBetween(from, want)), last: { ...from }, phase: 'turn' };
  // last = 시작 시선: 고른 직후 첫 프레임 전에 손으로 움직여도 알아채고 그만둠
}

/**
 * 매 프레임(stepLook 전). dir = 그 프레임의 대상 방향(하늘이 도는 만큼 따라감) | null(지평선 아래로 감).
 * reduced = 움직임 줄이기(바로 그쪽으로). 돌려주는 값: 'turn'(도는 중) | 'zoom'(다 돌았음 → 부르는 쪽이 망원으로 당기고, 당겨지면 잠금.
 * 그동안에도 대상 쪽을 봄) | 'stop'(그만둠 — 손이 움직임·지평선 아래)
 */
export function stepGoto(g, look, dt, dir, { reduced = false } = {}) {
  if (g.phase === 'stop') return g.phase;
  const manual = Math.abs(look.targetYaw - g.last.yaw) > GOTO.manualEps || Math.abs(look.targetPitch - g.last.pitch) > GOTO.manualEps;
  if (manual || !dir) { g.phase = 'stop'; return g.phase; }
  g.t = reduced ? g.sec : Math.min(g.sec, g.t + Math.max(0, dt));
  const k = ease(g.t / g.sec);
  const want = dirToYawPitch(dir);
  // 돌 각도는 이전 프레임 값에 이어지게 풂: 도는 중 대상이 시작 방향의 반대편(±180°)을 지나도 갑자기 반대로 돌지 않음
  g.dyaw += wrap(want.yaw - g.from.yaw - g.dyaw);
  look.targetYaw = g.from.yaw + g.dyaw * k; // 다 돈 뒤(zoom)에는 k = 1 → 당기는 동안에도 대상 쪽
  look.targetPitch = g.from.pitch + (want.pitch - g.from.pitch) * k;
  look.velYaw = 0;
  look.velPitch = 0;
  g.last = { yaw: look.targetYaw, pitch: look.targetPitch };
  if (g.t >= g.sec) g.phase = 'zoom';
  return g.phase;
}

/**
 * 망원 배율. kind = 'sun'|'earth'|'planet'|'landmark', baseFov = 기본 세로 시야(°),
 * sizeDeg = 해·지구·행성은 화면에 보이는 지름(°, 행성은 '크게' 배율 포함), 명소는 사진 시야각(°).
 * 해·지구·행성: 지름이 화면 세로의 fill만큼. 명소: 사진 시야각의 landmarkFill배. 최소 ×4(망원 구간), 위 한계는 부르는 쪽(망원 최대·선명 한계)
 */
export function gotoZoom(kind, baseFov, sizeDeg) {
  const fill = GOTO.fill[kind];
  if (fill && sizeDeg > 0) return Math.max(4, (baseFov * fill) / sizeDeg);
  const fov = Math.max(0.2, (sizeDeg > 0 ? sizeDeg : 3) * GOTO.landmarkFill); // 크기를 모르면 3°
  return Math.max(4, baseFov / fov);
}

/**
 * 하늘 보기 배율에 위 한계 적용(Codex 4ae3548 지적 3): 망원 최대(teleMinFov = 가장 좁은 망원 시야)와
 * 그 대상의 최대 배율(#244, limitFov = 사진이 또렷한 가장 좁은 시야, 제한 없으면 0) 중 먼저 닿는 것. 휠로 당길 때와 같은 하한(zoomFloorDeg)
 */
export function gotoZoomCapped(z, baseFov, teleMinFov, limitFov) {
  return Math.min(z, baseFov / zoomFloorDeg(baseFov, teleMinFov, limitFov));
}
