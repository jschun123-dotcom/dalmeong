// 걷는 땅의 높이 (#69 ①): 화면의 땅 메시(sea.js createLand)와 **같은 식**을 한 곳에 둔다.
// 전에는 걷기가 잔 굴곡(bumps)·먼 뭍 낮추기(far)를 뺀 shoreTerrainHeight로 높이를 읽어서,
// 언덕을 오르내릴 때 메시가 더 높은 곳에서 몸이 최대 1 m 넘게 땅속으로 들어갔다. 순수 계산이라 테스트할 수 있다.
import { beachHeight, hillHeight, shoreDistance } from './sea-waves.js';
import { AVATAR_SCALE } from './avatar-scale.js';
import { craterHeight } from './crater.js';

// 간단한 값 노이즈(재현 가능): 뭍의 잔 굴곡
function hash(x, y) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
export function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y);
  let u = x - xi, w = y - yi;
  u = u * u * (3 - 2 * u);
  w = w * w * (3 - 2 * w);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), e = hash(xi + 1, yi + 1);
  return (a + (b - a) * u) * (1 - w) + (c + (e - c) * u) * w;
}

const smoothstep = (x, lo, hi) => {
  const t = Math.min(1, Math.max(0, (x - lo) / (hi - lo)));
  return t * t * (3 - 2 * t);
};

/** 크레이터(#201)를 더하기 전 돔 땅 높이(m) */
export function baseLandHeight(x, z) {
  const d = shoreDistance(x, z);
  const r = Math.hypot(x, z);
  // 잔 굴곡은 물가에서 떨어진 뭍에만(물 깊이 계산과 어긋나지 않게), 관측자 발밑(반지름 약 6 m)도 평평하게
  const inland = smoothstep(-d, 6, 14) * smoothstep(r, 4, 16);
  const bumps = (vnoise(x * 0.06, z * 0.06) - 0.5) * 2.2 + (vnoise(x * 0.23, z * 0.23) - 0.5) * 0.5;
  // 멀리 있는 뭍은 낮게(좌우·뒤 수평선에 두꺼운 띠로 보이지 않게)
  const far = 1 - 0.8 * smoothstep(r, 250, 900);
  const beach = beachHeight(d);
  return (beach + bumps * inland) * (beach > 0 ? far : 1) + hillHeight(x, z);
}

/** (x, z)의 땅 높이(m) — 메시 꼭짓점과 같은 식. #201: 돔 안 리틀 웨스트 크레이터(crater.js)를 더함 */
export function landHeight(x, z) {
  return baseLandHeight(x, z) + craterHeight(x, z);
}

// 부츠 밑면(avatars.js: 상자 0.16 × 0.26 m, 다리 x = ±0.11, z = −0.03 중심) 두 짝을 합친 바깥 네 모서리.
// 몸 좌표(앞 = −z): x ±0.19, z −0.16(발끝) ~ +0.10(뒤꿈치). Codex 검토(ac0e7ec) 지적: 반지름 0.18 m 네 점은 대각선 모서리를 못 덮음
// 아래는 아바타 배율 1일 때 치수. 우주복이 작아지면 부츠도 같이 작아지므로 배율을 곱해 쓴다(#10 ?avatar=, avatar-scale.js)
export const FOOT_BASE = {
  halfWidth: 0.19, // 0.11 + 0.16/2
  toe: -0.16, // −0.03 − 0.26/2
  heel: 0.1, // −0.03 + 0.26/2
};

/** 배율 scale의 발 치수: 모든 길이 × scale */
export function footFor(scale, base = FOOT_BASE) {
  return Object.fromEntries(Object.entries(base).map(([k, v]) => [k, v * scale]));
}

export const FOOT = footFor(AVATAR_SCALE);

/** 몸 방향 yaw(three.js rotation.y)일 때 부츠 밑면 네 모서리의 땅 좌표 */
export function footCorners(x, z, yaw = 0, foot = FOOT) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const out = [];
  for (const lx of [-foot.halfWidth, foot.halfWidth]) {
    for (const lz of [foot.toe, foot.heel]) out.push([x + lx * c + lz * s, z - lx * s + lz * c]);
  }
  return out;
}

/**
 * 발밑 높이: 가운데와 부츠 밑면 네 모서리 중 가장 높은 곳. 경사에서 가운데만 재면 오르막 쪽 발끝이 땅에 묻힌다.
 * 평평한 경사면이면 밑면(볼록한 사각형) 위 가장 높은 점은 반드시 모서리 → 어느 방향 경사에서도 밑면 어디도 묻히지 않음.
 * yaw = 몸 방향. heightAt을 바꿔 끼울 수 있게(테스트·다른 땅)
 */
export function footHeight(x, z, heightAt = landHeight, yaw = 0, foot = FOOT) {
  let h = heightAt(x, z);
  for (const [px, pz] of footCorners(x, z, yaw, foot)) h = Math.max(h, heightAt(px, pz));
  return h;
}