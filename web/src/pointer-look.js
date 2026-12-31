// 시점 조작 — 마우스는 한 가지 방식(사람 결정 11/22, 결정 018): 마우스 잠금(클릭 후 커서 사라짐)은 없앴다.
//   왼쪽 누르고 끌기 = 둘러보기(움직인 방향 그대로: 오른쪽으로 끌면 시선도 오른쪽, 위로 끌면 위) — 오른쪽 끌기(둘레 돌기)와
//   같은 방향. 사람 11/23 22시 '오른손처럼 같은 방향으로 롤백'(낮 #274의 지도식을 되돌림), 설정 없음
//   오른쪽 누르고 끌기 = 내 둘레 돌기(3인칭, orbit-look.js) / 휠 = 확대(main.js) / 떼면 그 자리에서 멈추고 커서는 늘 보임
//   짧은 클릭(startPx 안)은 시점을 움직이지 않음 → 망원 잠금 클릭(scope-follow)·버튼 누르기가 그대로
// 터치·펜은 예전 끌기(하늘을 잡아 끄는 방향) 그대로(터치는 따로 판단 — 결정 018).
// Q/E로 왼쪽·오른쪽으로 천천히 돌기. 감도는 설정(settings.sensitivity).
// 계산은 look.js(목표를 따라가는 부드러움·관성·지평선 수평)를 그대로 거친다.
//
// 큰 이동값 거르기(11/22 #202 ③): 창 포커스·캡처가 바뀔 때 브라우저가 보내는 엉뚱하게 큰 이동은 모든 경로
// (왼쪽·오른쪽·터치)에서 버린다. 위아래는 좌우의 pitchGain배(섞인 위아래가 쌓여 천장으로 가지 않게).
import { applyDrag } from './look.js';
import { CLICK } from './scope-follow.js';

const DEG = Math.PI / 180;

export const POINTER = {
  gain: 2, // 마우스 둘러보기 = 기본 끌기 감도의 2배(0.08°/px, 예전 잠금과 같은 손맛)
  pitchGain: 0.6, // 위아래는 좌우의 0.6배
  maxPxPerEvent: 150, // 한 번에 이보다 큰 이동(어느 한 축이라도)은 브라우저의 튀는 값으로 보고 버림
  startPx: CLICK.maxMovePx, // 누른 뒤 이만큼 움직이기 전에는 시점을 돌리지 않음(짧은 클릭 = 클릭)
  turnDegPerSec: 50, // Q/E로 도는 빠르기
};
export const TURN_KEYS = { KeyQ: 1, KeyE: -1 }; // yaw 양수 = 왼쪽으로 돎(three.js rotation.y)
/** 누르는 동안 e.buttons에 켜져 있어야 하는 비트(왼쪽 1, 오른쪽 2) — 뗀 것을 pointerup 없이도 알아챔 */
const BUTTON_BIT = { look: 1, orbit: 2 };

/** 이동 한 번을 쓸지: 둘 다 유한한 숫자이고 한 축이라도 maxPxPerEvent보다 크지 않아야 */
export function moveOk(dx, dy) {
  return Number.isFinite(dx) && Number.isFinite(dy) && Math.abs(dx) <= POINTER.maxPxPerEvent && Math.abs(dy) <= POINTER.maxPxPerEvent;
}

/** 마우스 왼쪽 끌기 → 시선(움직인 방향 그대로, 오른쪽 끌기 orbitMove와 같은 방향). 위아래는 pitchGain배 */
export function applyMouseLook(look, dx, dy, dt, { sensitivity = 1, baseFov = 36 } = {}) {
  // applyDrag는 '하늘을 잡아 끄는' 방향이라 부호를 뒤집어 넘긴다
  applyDrag(look, -dx, -dy * POINTER.pitchGain, dt, { sensitivity: sensitivity * POINTER.gain, baseFov });
}

/** 터치·펜 끌기 → 예전 그대로(하늘을 잡아 끄는 방향) */
export function applyTouchLook(look, dx, dy, dt, { sensitivity = 1, baseFov = 36 } = {}) {
  applyDrag(look, dx, dy, dt, { sensitivity, baseFov });
}

/**
 * #346 ② 두 손가락 벌리기·오므리기 → 휠과 같은 길(room.wheel)로 넘길 값(px, 음수 = 당기기).
 * 손가락 사이가 r배가 되면 망원 시야도 1/r배(telePerPx: 휠 1px에 시야 e^−telePerPx배) — 사진 확대처럼 손가락을 따라감.
 * 3인칭 다가가기·1인칭 넘어가기도 같은 휠 값으로 이어짐. 거리가 0·숫자 아님이면 0
 */
export function pinchWheelDelta(prevDist, dist, telePerPx) {
  if (!(prevDist > 0) || !(dist > 0) || !(telePerPx > 0)) return 0;
  return -Math.log(dist / prevDist) / telePerPx || 0; // || 0: 그대로일 때 −0 대신 0
}

/** 누른 것이 무엇을 시작하는지: 'look'(마우스 왼쪽) · 'orbit'(마우스 오른쪽) · 'touch'(터치·펜) · null(그 밖) */
export function gestureFor({ button, pointerType }) {
  if (pointerType === 'touch' || pointerType === 'pen') return button === 0 ? 'touch' : null;
  if (button === 0) return 'look';
  if (button === 2) return 'orbit';
  return null;
}

/** Q/E 방향(+1 왼쪽, −1 오른쪽, 둘 다 누르면 0) */
export function turnDirection(pressed) {
  let d = 0;
  for (const code of pressed) d += TURN_KEYS[code] ?? 0;
  return Math.sign(d);
}

/**
 * Q/E 한 프레임: 목표 각도를 돌림(실제 시선은 look.js가 부드럽게 따라감).
 * 끌기 감도처럼 시야에 비례(지금 시야 / 기본 시야): 망원으로 확대해도 화면 위에서는 비슷한 빠르기(사람 확인 11/20)
 */
export function applyTurn(look, dir, dt, { baseFov = look.fov } = {}) {
  const z = Math.min(1, look.fov / baseFov);
  look.targetYaw += dir * POINTER.turnDegPerSec * DEG * z * dt;
}

/**
 * 화면에 붙이기. target = 캔버스(포인터 이벤트), baseFov(): 지금 기본 시야, isActive(): 입장했는지.
 * orbit = { press(): 시작했으면 true(3인칭일 때만), move(dx, dy), release() } — 오른쪽 끌기(main.js가 orbit-look.js로 연결)
 * log(entry) = 진단 기록(?camlog=1, camlog.js). 돌려주는 것: update(dt), gesture(지금 끄는 종류), end()
 * pinch = { telePerPx, wheel(deltaY) } — #346 ② 두 손가락(main.js가 room.wheel로 연결). 없으면 두 손가락은 예전처럼 무시
 */
export function installPointerLook({
  target, look, settings, baseFov, isActive = () => true,
  orbit = { press: () => false, move: () => {}, release: () => {} }, log = null, pinch = null,
  doc = document, win = window, now = () => performance.now(),
}) {
  const pressed = new Set();
  let g = null; // 지금 끄는 것: { kind, id, x, y, t, moved, started }
  // #346 ②: 화면에 닿아 있는 손가락(터치만) { id → {x, y} }, 두 손가락이면 끌기 대신 확대(pz = { a, b, dist })
  const fingers = new Map();
  let pz = null;
  const fingerDist = () => {
    const a = fingers.get(pz.a), b = fingers.get(pz.b);
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  function fingerDown(e) {
    if (!pinch || e.pointerType !== 'touch') return false;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size !== 2 || !isActive()) return false;
    const [a, b] = [...fingers.keys()];
    if (g) end(); // 한 손가락 끌기 중이었으면 거기서 멈춤(시선이 두 번째 손가락에 끌려가지 않게)
    pz = { a, b, dist: 0 };
    pz.dist = fingerDist();
    try { target.setPointerCapture?.(e.pointerId); } catch { /* 캡처 못 해도 됨 */ }
    log?.({ ev: 'down', kind: 'pinch' });
    return true;
  }
  function fingerMove(e) {
    if (!fingers.has(e.pointerId)) return false;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (!pz) return false;
    if (e.pointerId !== pz.a && e.pointerId !== pz.b) return true;
    const d = fingerDist();
    const prev = pz.dist;
    pz.dist = d;
    if (Math.abs(d - prev) > POINTER.maxPxPerEvent) { log?.({ ev: 'drop', kind: 'pinch', dx: d - prev, dy: 0 }); return true; } // 튀는 값은 버림(끌기와 같은 기준)
    const dy = pinchWheelDelta(prev, d, pinch.telePerPx);
    if (dy) pinch.wheel(dy);
    log?.({ ev: 'move', kind: 'pinch', dx: d - prev, dy });
    return true;
  }
  function fingerUp(e) {
    if (!fingers.delete(e.pointerId)) return;
    if (pz && (e.pointerId === pz.a || e.pointerId === pz.b)) { pz = null; log?.({ ev: 'up', kind: 'pinch' }); }
  }

  function end() {
    if (!g) return;
    const kind = g.kind;
    g = null;
    if (kind === 'orbit') orbit.release();
    else look.dragging = false; // 놓으면 남은 속도만큼 관성(look.js, 줄인 값)
    doc.body?.classList.remove('dragging');
    log?.({ ev: 'up', kind });
  }

  target.addEventListener('pointerdown', (e) => {
    if (fingerDown(e) || pz) return; // 두 손가락 확대 중에는 끌기를 시작하지 않음
    if (!isActive() || g) return; // 이미 끄는 중이면 두 번째 버튼·손가락은 무시
    const kind = gestureFor(e);
    if (!kind) return;
    if (kind === 'orbit' && !orbit.press()) return; // 1인칭·전환 중이면 오른쪽 끌기 없음
    g = { kind, id: e.pointerId, x: e.clientX, y: e.clientY, t: now(), moved: 0, started: false };
    if (kind !== 'orbit') {
      look.dragging = true;
      look.velYaw = 0;
      look.velPitch = 0;
    }
    try { target.setPointerCapture?.(e.pointerId); } catch { /* 캡처 못 해도 끌기는 됨 */ }
    doc.body?.classList.add('dragging');
    log?.({ ev: 'down', kind });
  });

  target.addEventListener('pointermove', (e) => {
    if (fingerMove(e) && pz) return;
    if (!g || e.pointerId !== g.id) return;
    // 마우스 버튼을 뗐는데 pointerup을 못 받았으면(창 밖에서 뗌 등) 여기서 끝냄
    const bit = BUTTON_BIT[g.kind];
    if (bit && e.pointerType === 'mouse' && typeof e.buttons === 'number' && !(e.buttons & bit)) { end(); return; }
    const t = now();
    const dx = e.clientX - g.x;
    const dy = e.clientY - g.y;
    const dt = (t - g.t) / 1000;
    g.x = e.clientX; // 버린 이동도 자리는 따라감(다음 이동이 다시 크게 잡히지 않게)
    g.y = e.clientY;
    g.t = t;
    if (!moveOk(dx, dy)) { log?.({ ev: 'drop', kind: g.kind, dx, dy }); return; }
    let k = 1;
    if (!g.started) {
      const len = Math.hypot(dx, dy);
      const before = g.moved;
      g.moved += len;
      if (g.moved < POINTER.startPx) return; // 아직 클릭일 수 있음
      g.started = true;
      k = len > 0 ? (g.moved - Math.max(before, POINTER.startPx)) / len : 0; // 여유를 넘은 만큼만(Codex 검토 1/2 ②)
      if (!(k > 0)) return;
    }
    const mx = dx * k;
    const my = dy * k;
    const opts = { sensitivity: settings.sensitivity, baseFov: baseFov() };
    if (g.kind === 'look') applyMouseLook(look, mx, my, dt, opts);
    else if (g.kind === 'touch') applyTouchLook(look, mx, my, dt, opts);
    else orbit.move(mx, my);
    log?.({ ev: 'move', kind: g.kind, dx: mx, dy: my });
  });

  const upFor = (e) => { fingerUp(e); if (g && e.pointerId === g.id) end(); };
  target.addEventListener('pointerup', upFor);
  target.addEventListener('pointercancel', upFor);
  target.addEventListener('lostpointercapture', (e) => { if (g && e.pointerId === g.id) end(); }); // 손가락 목록은 실제로 뗄 때(up·cancel)만 지움
  win.addEventListener('blur', () => { end(); pressed.clear(); fingers.clear(); pz = null; });

  const typing = (e) => typeof Element !== 'undefined' && e.target instanceof Element && e.target.matches('input, select, textarea');
  win.addEventListener('keydown', (e) => {
    if (!isActive() || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (TURN_KEYS[e.code] !== undefined) pressed.add(e.code);
  });
  win.addEventListener('keyup', (e) => pressed.delete(e.code));

  return {
    get gesture() {
      return g?.kind ?? null;
    },
    /** 밖에서 끝낼 때(1인칭 전환·측정 투어) */
    end,
    update(dt) {
      const dir = turnDirection(pressed);
      if (dir) applyTurn(look, dir, dt, { baseFov: baseFov() });
    },
  };
}
