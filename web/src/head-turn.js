// 고개·몸 돌기 (#10, 사람 요청 11/20 · 고개 튐 수정 11/22 #202). 순수 계산.
//   - 시선(마우스 yaw)을 따라 고개가 먼저 돈다: 몸 기준 ±70°까지
//   - 더 돌면 몸이 천천히 따라 돌고, 가만히 있으면 몸이 시선 쪽으로 끝까지 따라와 정면이 된다(11/22 ②)
//   - 다른 사람에게는 고개 각도(몸 기준)를 move의 `head`로 보낸다(계약 19절)
// 걷는 중에는 예전처럼 몸이 걷는 방향으로 돈다(room.js) — 그때도 고개는 같은 규칙(±70° 안)으로 시선을 따른다.
//
// 고개 튐(11/22 ①): 예전에는 상대각을 매 프레임 (−180°, 180°]로 감아서, 시선이 몸 뒤 180°를 넘는 순간
// +179° → −179°가 되고 고개가 +70° → −70°로 140° 튀며 몸 도는 방향도 뒤집혔다.
// 이제 상대각(rel)을 이어서 센다: 지난 프레임 값에서 이번 변화만큼만 더함 → 180°를 넘어도 같은 쪽으로 계속.

const DEG = Math.PI / 180;

export const HEAD_TURN = {
  maxYaw: 70 * DEG, // 고개가 몸 기준으로 도는 한계
  bodyTau: 0.8, // 한계를 넘었을 때 몸이 따라 도는 시간 상수(초) — 느긋하게
  alignTau: 1.6, // 한계 안이어도 몸이 시선 정면까지 천천히 따라오는 시간 상수(초, 11/22 ②)
  maxLag: 180 * DEG, // 몸이 시선보다 이만큼 넘게 뒤처지지 않음(빠르게 여러 바퀴 돌아도 몸이 여러 바퀴 되감지 않게)
  lagTau: 0.1, // maxLag를 넘은 만큼을 줄이는 시간 상수(초) — 넘은 양만 빠르게, 한 프레임에 툭 붙지는 않게
  headTau: 0.15, // 다른 사람 고개를 부드럽게 따라가는 시간 상수(초)
  headSpeed: 180 * DEG, // 내 고개가 한 프레임에 옮겨 가는 최대 빠르기(초당) — 걷기 시작 때 +70°→−70° 같은 큰 전환도 천천히(Codex 검토 3)
};
/** 계약 19절: 보내는 head 범위(라디안, 소수 2자리) — 70°를 2자리로 내린 값 */
export const HEAD_LIMIT = 1.22;

export const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const factor = (dt, tau, reduced) => (reduced || !(tau > 0) ? 1 : 1 - Math.exp(-Math.max(0, dt) / tau));

/**
 * 몸 기준 시선 각도를 이어서 셈(①). prevRel = 지난 프레임 값. 이번 차이를 지난 값에 가장 가까운 쪽으로 골라
 * 180°를 넘어도 부호가 뒤집히지 않는다. 양수 = 왼쪽(three.js yaw와 같은 방향)
 */
export function relYaw(prevRel, lookYaw, bodyYaw) {
  const p = Number.isFinite(prevRel) ? prevRel : 0;
  return p + wrap(lookYaw - bodyYaw - p);
}

/**
 * 걷는 중 몸이 turn만큼 돈 뒤의 상대각. 걸을 때 몸은 짧은 쪽(±180° 안)으로 도므로, 이어 센 값이 ±180°를 넘으면
 * (서 있을 때 쌓인 이력) 실제 몸·시선 정렬로 맞춤 — 안 그러면 몸이 시선과 맞아도 360°로 남아 고개가 ±70°에 붙고
 * 멈출 때 몸이 한 바퀴 더 돎(Codex 검토 2/2, SHA d4231cd)
 */
export function walkRel(rel, turn) {
  const r = rel - turn;
  return Math.abs(r) > Math.PI ? wrap(r) : r;
}

/** 고개 각도 = 이어 센 상대각을 ±max로 자름. 상대각이 이어지므로 고개도 튀지 않음 */
export function headYaw(rel, max = HEAD_TURN.maxYaw) {
  return Math.min(max, Math.max(-max, rel));
}

/**
 * 보이는 고개 각도를 목표(headYaw) 쪽으로 옮김. 초당 headSpeed까지만 → 평소 시선 따라가기는 그대로,
 * 걷기 시작으로 상대각이 반대쪽으로 감길 때(±181°)만 고개가 한 번에 넘어가지 않고 천천히 돎. 움직임 줄이기면 바로
 */
export function stepHead(cur, target, dt, { reduced = false } = {}) {
  if (!Number.isFinite(cur) || reduced) return target;
  const max = HEAD_TURN.headSpeed * Math.max(0, dt);
  return cur + Math.min(max, Math.max(-max, target - cur));
}

/**
 * 서 있을 때 몸이 한 프레임에 도는 양(라디안, 더하면 됨). rel = relYaw로 이어 센 상대각.
 *   ① 한계(±70°)를 넘은 만큼은 bodyTau로, ② 나머지도 alignTau로 천천히 → 가만히 있으면 정면,
 *   maxLag를 넘은 만큼은 lagTau로 빨리. 도는 방향은 언제나 rel의 부호 = 시선을 돌린 쪽.
 * reduced(움직임 줄이기)면 바로 정면.
 */
export function bodyTurnStep(rel, dt, { reduced = false } = {}) {
  if (!Number.isFinite(rel) || rel === 0) return 0;
  if (reduced) return rel;
  const a = Math.abs(rel);
  const s = Math.sign(rel);
  const over = Math.max(0, a - HEAD_TURN.maxYaw);
  const lag = Math.max(0, a - HEAD_TURN.maxLag);
  // 세 항을 더함 → 경계(70°·180°)를 지나도 도는 빠르기가 툭 바뀌지 않음
  const d = a * factor(dt, HEAD_TURN.alignTau) + over * factor(dt, HEAD_TURN.bodyTau) + lag * factor(dt, HEAD_TURN.lagTau);
  return s * Math.min(a, d);
}
