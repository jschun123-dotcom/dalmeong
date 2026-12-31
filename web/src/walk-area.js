// 걸어갈 수 있는 범위 (#10 사람 의견 11/19): 언덕·모래사장 위주, 바다는 물가(발목 깊이)까지, 돔 바깥 금지.
// 보이지 않는 부드러운 벽: 가장자리에 가까워지면 바깥으로 가는 속도만 줄어 천천히 멈춤(튕기지 않음, 가장자리를 따라서는 걸을 수 있음).
// 범위는 설정값(다각형 + 감속 폭)으로 분리 — 땅 모양이 바뀌면(PR #55 병합 등) 여기 숫자만 바꾼다. 순수 계산.

/**
 * 임시 범위 [추론]: PR #55(바다 돔, 병합 전)의 해안선 z = −48 + x²/8000(관측자 앞) 기준,
 * 물가 쪽은 발목 깊이(해변 기울기 0.08 → 약 10 cm)까지 1.2 m 더, 나머지 세 변은 room 계약 범위(±50) 안쪽 ±48을 돔 경계 대신.
 * 점 순서는 상관없음(시계·반시계 모두 됨). 단위 m, [x, z].
 */
const shoreAnkle = (x) => -48 + (x * x) / 8000 - 1.2;
export const WALK_AREA = {
  polygon: [
    ...[-48, -32, -16, 0, 16, 32, 48].map((x) => [x, shoreAnkle(x)]), // 물가(발목 깊이)
    [48, 48],
    [-48, 48],
  ],
  slowZone: 3, // 가장자리에서 이 거리(m) 안쪽부터 바깥 방향 속도를 줄임
};

/** 점이 다각형 안인지(경계 위는 안으로 봄 — 거리 계산과 함께 쓰므로 경계에서의 판정은 중요하지 않음) */
export function insidePolygon(poly, x, z) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i];
    const [xj, zj] = poly[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/**
 * 가장자리 정보: d = 가장자리까지 거리(안 양수, 밖 음수), nx·nz = 가장 가까운 가장자리 쪽 바깥 방향 단위 벡터,
 * px·pz = 가장자리 위 가장 가까운 점.
 */
export function edgeInfo(poly, x, z) {
  let best = null;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j];
    const [bx, bz] = poly[i];
    const ex = bx - ax;
    const ez = bz - az;
    const len2 = ex * ex + ez * ez;
    const t = len2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * ex + (z - az) * ez) / len2)) : 0;
    const px = ax + ex * t;
    const pz = az + ez * t;
    const dist = Math.hypot(x - px, z - pz);
    if (!best || dist < best.dist) best = { dist, px, pz, ex, ez };
  }
  const inside = insidePolygon(poly, x, z);
  let nx;
  let nz;
  if (best.dist > 1e-9) {
    const s = inside ? 1 : -1; // 안: 점 → 가장자리 방향이 바깥, 밖: 그 반대
    nx = (s * (best.px - x)) / best.dist;
    nz = (s * (best.pz - z)) / best.dist;
  } else {
    // 정확히 가장자리 위: 변에 수직인 두 방향 중 바깥 쪽
    const l = Math.hypot(best.ex, best.ez);
    nx = best.ez / l;
    nz = -best.ex / l;
    if (insidePolygon(poly, x + nx * 1e-3, z + nz * 1e-3)) {
      nx = -nx;
      nz = -nz;
    }
  }
  return { d: inside ? best.dist : -best.dist, nx, nz, px: best.px, pz: best.pz };
}

/**
 * 가장자리에서의 감속 비율 0~1: 감속 폭 밖은 1, 가장자리(와 밖)는 0. 1 − (1 − k)² 모양:
 * 감속이 시작되는 곳은 부드럽고(기울기 0), 가장자리 근처는 거리에 비례 → 가장자리까지 지수적으로 다가가 천천히 멈춤(τ = 감속 폭 / (2 × 최고 속도))
 */
export function edgeFactor(d, slowZone) {
  const k = Math.min(1, Math.max(0, d / slowZone));
  return 1 - (1 - k) * (1 - k);
}

/**
 * 속도(vx, vz)를 범위에 맞게: 바깥으로 향하는 성분만 감속 비율만큼 남기고, 안쪽·가장자리를 따라가는 성분은 그대로.
 * 돌려주는 값 {vx, vz}
 */
export function limitVelocity(area, x, z, vx, vz) {
  const e = edgeInfo(area.polygon, x, z);
  const out = vx * e.nx + vz * e.nz;
  if (out <= 0) return { vx, vz };
  const cut = out * (1 - edgeFactor(e.d, area.slowZone));
  return { vx: vx - e.nx * cut, vz: vz - e.nz * cut };
}

/** 범위 밖이면 가장 가까운 가장자리 점(아주 조금 안쪽)으로. 안이면 그대로 */
export function keepInside(area, x, z) {
  const e = edgeInfo(area.polygon, x, z);
  if (e.d >= 0) return { x, z };
  return { x: e.px - e.nx * 1e-3, z: e.pz - e.nz * 1e-3 };
}

/**
 * 들어올 때 시작 자리(#193, Q121): 모두 (0, 0)에서 시작하면 먼저 온 사람의 우주복이 내 3인칭 카메라 바로 앞에
 * 크게(나타나거나 사라지는 동안 반투명하게) 보였다. 언덕 꼭대기에 옆으로 한 줄(카메라는 각자 등 뒤 +z라 옆사람이
 * 카메라와 나 사이에 들어오지 않음), 2 m 간격 9자리 중 하나를 고른다. 자리 줄(z = −4 쪽 데크)과 약 4 m 떨어짐.
 * rng = 0 이상 1 미만(기본 Math.random). 서버는 첫 move 전까지만 (0,0)으로 둠(계약 밖 기본값) → 계약은 그대로.
 */
export const SPAWN = { count: 9, spacing: 2, z: 0 };
export function spawnPoint(rng = Math.random) {
  const k = Math.min(SPAWN.count - 1, Math.floor(Math.max(0, rng()) * SPAWN.count));
  return { x: (k - (SPAWN.count - 1) / 2) * SPAWN.spacing, z: SPAWN.z };
}
