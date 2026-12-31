// 천체 나침반 (#232 ①): 화면 위쪽 얇은 띠에 동서남북과 해·지구·행성·명소를 방향대로. 지평선 아래면 흐리게.
// 기본은 늘 보임(사람 11/23 #274 — 11/22 '망원일 때만'을 바꿈, 확대 안 해도 방향을 알게). DOM·three.js와 무관한 순수 계산(계약 테스트 대상).
// 방향: 이 자리의 북쪽 = 천구 북극(달 자전축)을 지평면에 내린 쪽, 동쪽 = 북쪽을 보고 섰을 때 오른쪽(지도와 같음).
// 방위각 0° = 북, 90° = 동, 180° = 남, 270° = 서

export const COMPASS = {
  spanDeg: 120, // 띠 너비가 보여 주는 방위각 범위(가운데 = 지금 보는 쪽, 좌우 ±60°)
  tickDeg: 15, // 작은 눈금 간격
  modes: ['always', 'tele', 'off'], // 설정: 늘(기본, 사람 11/23) · 망원일 때만 · 끔
};

/** 동서남북 표시(글자 하나씩) */
export const CARDINALS = [
  { az: 0, label: '북' },
  { az: 90, label: '동' },
  { az: 180, label: '남' },
  { az: 270, label: '서' },
];

const DEG = 180 / Math.PI;
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/**
 * 지평면의 북·동(장면 단위 벡터). poleScene = 천구 북극의 장면 방향. 북극이 머리 바로 위(극지)면 북쪽을 정할 수 없어 null
 */
export function compassFrame(poleScene) {
  const n = [poleScene[0], 0, poleScene[2]];
  if (Math.hypot(n[0], n[2]) < 1e-6) return null;
  const north = unit(n);
  const east = [-north[2], 0, north[0]]; // 북 × 위(0,1,0)
  return { north, east };
}

/** 장면 방향 → 방위각(0~360°, 북 0·동 90) */
export function azimuthDeg(dir, frame) {
  const n = dir[0] * frame.north[0] + dir[2] * frame.north[2];
  const e = dir[0] * frame.east[0] + dir[2] * frame.east[2];
  return ((Math.atan2(e, n) * DEG) % 360 + 360) % 360;
}

/** 지평선 위 높이(°) */
export const altitudeDeg = (dir) => Math.asin(Math.max(-1, Math.min(1, unit(dir)[1]))) * DEG;

/** 시선 yaw(라디안, main.js 카메라 'YXZ': 앞 = (−sin yaw, ·, −cos yaw)) → 방위각 */
export function viewAzimuthDeg(yaw, frame) {
  return azimuthDeg([-Math.sin(yaw), 0, -Math.cos(yaw)], frame);
}

/**
 * 실제 카메라의 좌우 각(라디안): 시선 look.yaw + 3인칭 궤도 보기 각(#161 — 카메라에만 더함, #202 ⑤ 뒤로는 orbitOffset(orbit, blend)).
 * 나침반이 화면과 같은 쪽을 가리키도록 카메라 회전과 같은 값을 씀(#239 검토). roll 0·pitch ±90° 안이라 수평 시선은 이 각으로 정해짐
 */
export const cameraYaw = (look, orbit) => look.yaw + (orbit?.yaw ?? 0);

/**
 * 장면 방향 → 카메라 좌표 [x 오른쪽, y 위, z 뒤](카메라는 −z를 봄). 카메라 회전 'YXZ'(yaw, pitch, roll 0)의 역회전
 */
export function cameraDir(dir, yaw, pitch) {
  const [x, y, z] = dir;
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const x1 = x * cy - z * sy;
  const z1 = x * sy + z * cy;
  return [x1, y * cp + z1 * sp, -y * sp + z1 * cp];
}

/**
 * 실제 화면 투영으로 위·아래 밖인지(Codex fd05d8a ③: 높이 차만 보면 방위가 다른 대상을 잘못 판정).
 * v = 카메라 좌표 방향, tanV = tan(세로 시야/2). 화면 위로 벗어나면 'up', 아래로 'down', 세로로는 안이면 null. 카메라 뒤면 위아래 부호로
 */
export function vertOf(v, tanV) {
  const [, y, z] = v;
  if (z >= 0) return y > 0 ? 'up' : y < 0 ? 'down' : null;
  const t = y / -z;
  if (t > tanV) return 'up';
  if (t < -tanV) return 'down';
  return null;
}

/** 방위각 a를 띠 위 자리(−0.5 = 왼쪽 끝 ~ 0.5 = 오른쪽 끝)로. 띠 밖이면 null */
export function bandX(az, viewAz, spanDeg = COMPASS.spanDeg) {
  const d = ((az - viewAz + 540) % 360) - 180; // −180~180
  const x = d / spanDeg;
  return Math.abs(x) <= 0.5 ? x : null;
}

/** 보이는가: mode 'tele'면 망원일 때만, 'always'면 늘, 'off'면 안 보임. 1인칭이 아니면(3인칭) 'tele'에서도 안 보임 */
export function compassShown(mode, tele) {
  if (mode === 'off') return false;
  if (mode === 'always') return true;
  return !!tele;
}

/**
 * 띠에 놓을 것들. items = [{ key, label, dir | null }](dir = 장면 방향, null이면 뺌).
 * 반환: 눈금·동서남북({ x, label?, major })과 천체({ key, label, x, below, vert }).
 * view = { yaw, pitch(라디안, 실제 카메라 회전), tanV: tan(세로 시야/2) } — 주면 화면 위·아래 밖 대상에 vert 'up'·'down'(띠에 ▲·▼, 사람 11/23 #274)
 */
export function compassLayout(viewAz, items, frame, spanDeg = COMPASS.spanDeg, view = null) {
  const ticks = [];
  for (let az = 0; az < 360; az += COMPASS.tickDeg) {
    const x = bandX(az, viewAz, spanDeg);
    if (x === null) continue;
    const c = CARDINALS.find((k) => k.az === az);
    ticks.push(c ? { x, label: c.label, major: true } : { x, major: false });
  }
  const marks = [];
  for (const it of items) {
    if (!it.dir) continue;
    const x = bandX(azimuthDeg(it.dir, frame), viewAz, spanDeg);
    if (x === null) continue;
    marks.push({ key: it.key, label: it.label, x, below: it.dir[1] < 0, vert: view ? vertOf(cameraDir(it.dir, view.yaw, view.pitch), view.tanV) : null });
  }
  return { ticks, marks };
}

/** 저장된 설정 → 모드(모르는 값이면 기본 'always') */
export const compassModeFrom = (v) => (COMPASS.modes.includes(v) ? v : 'always');
