// 시점 조작 계약 — 마우스 한 가지 방식(사람 결정 11/22, 결정 018 · #202):
// 잠금 없음, 왼쪽 끌기 = 둘러보기(오른쪽 끌기와 같은 방향 — 사람 11/23 22시, 낮 #274 지도식 되돌림), 오른쪽 끌기 = 둘레 돌기, 짧은 클릭은 시점을 안 움직임,
// 모든 경로에서 큰 이동값 버림, 위아래는 좌우의 0.6배, 터치는 예전 끌기 방향 그대로. Q/E 돌기.
import { describe, expect, it } from 'vitest';
import { LOOK, createLookState } from './look.js';
import { POINTER, applyMouseLook, applyTouchLook, applyTurn, gestureFor, installPointerLook, moveOk, pinchWheelDelta, turnDirection } from './pointer-look.js';
import { CLICK } from './scope-follow.js';
import { createOrbit, orbitMove, orbitPress } from './orbit-look.js';

const DEG = Math.PI / 180;

// 오른쪽 끌기(orbitMove)의 yaw·pitch는 카메라 회전에 그대로 더해짐(main.js camera.rotation) → 같은 부호면 화면이 같은 방향으로 돎
function orbitSign(dx, dy) {
  const o = createOrbit();
  orbitPress(o, { mode: 'third', blend: 0 });
  orbitMove(o, dx, dy);
  return { yaw: Math.sign(o.yaw), pitch: Math.sign(o.pitch) };
}

describe('applyMouseLook: 오른쪽 끌기와 같은 방향(사람 11/23 22시)', () => {
  it('좌우·위아래 끌기 모두 오른쪽 끌기(둘레 돌기)와 같은 부호 — 오른쪽으로 끌면 시선 오른쪽(yaw −), 아래로 끌면 아래', () => {
    for (const [dx, dy] of [[10, 0], [-10, 0], [0, 10], [0, -10]]) {
      const s = createLookState({ yawDeg: 0, pitchDeg: 0 });
      applyMouseLook(s, dx, dy, 1 / 60);
      const want = orbitSign(dx, dy);
      expect(Math.sign(s.targetYaw)).toBe(want.yaw);
      expect(Math.sign(s.targetPitch)).toBe(want.pitch);
    }
    expect(orbitSign(10, 0).yaw).toBe(-1); // yaw 양수 = 왼쪽(three.js rotation.y)
  });
  it('터치는 예전 지도식 그대로 — 마우스 왼쪽 끌기와 반대', () => {
    const s = createLookState({ yawDeg: 0, pitchDeg: 0 });
    applyMouseLook(s, 10, 10, 1 / 60);
    const u = createLookState({ yawDeg: 0, pitchDeg: 0 });
    applyTouchLook(u, 10, 10, 1 / 60);
    expect(Math.sign(u.targetYaw)).toBe(-Math.sign(s.targetYaw));
    expect(Math.sign(u.targetPitch)).toBe(-Math.sign(s.targetPitch));
  });
  it('좌우 감도 = 기본 끌기(0.04°/px) × gain(2) × 설정 감도, 위아래는 그 pitchGain(0.6)배', () => {
    const s = createLookState({ yawDeg: 0, pitchDeg: 0 });
    applyMouseLook(s, 25, 25, 1 / 60, { sensitivity: 1.5, baseFov: 36 });
    const k = LOOK.dragDegPerPx * POINTER.gain * 1.5;
    expect(Math.abs(s.targetYaw / DEG)).toBeCloseTo(25 * k, 9);
    expect(Math.abs(s.targetPitch / DEG)).toBeCloseTo(25 * k * POINTER.pitchGain, 9);
  });
  it('시야가 1/40(망원)이면 같은 이동에 1/40만 돎', () => {
    const wide = createLookState({ yawDeg: 0, pitchDeg: 0, fovDeg: 36 });
    const tele = createLookState({ yawDeg: 0, pitchDeg: 0, fovDeg: 36 / 40 });
    applyMouseLook(wide, 25, 0, 1 / 60, { baseFov: 36 });
    applyMouseLook(tele, 25, 0, 1 / 60, { baseFov: 36 });
    expect(tele.targetYaw).toBeCloseTo(wide.targetYaw / 40, 12);
  });
  it('좌우로 움직이며 위아래가 1/4씩 섞여도 한 바퀴 안에 천장(70°)까지 가지 않음(위아래 0.6배)', () => {
    const s = createLookState({ yawDeg: 0, pitchDeg: 0 });
    const steps = Math.ceil(360 / (LOOK.dragDegPerPx * POINTER.gain * 40));
    for (let i = 0; i < steps; i++) { applyMouseLook(s, 40, -10, 1 / 60); s.yaw = s.targetYaw; } // 위로 끌기 섞임 = 위로
    expect(s.targetPitch / DEG).toBeLessThan(LOOK.dragPitchMaxDeg);
  });
});

describe('applyTouchLook: 터치는 예전 끌기(하늘을 잡아 끄는 방향) 그대로', () => {
  it('오른쪽으로 끌면 시선은 왼쪽(yaw +), 아래로 끌면 위', () => {
    const s = createLookState({ yawDeg: 0, pitchDeg: 0 });
    applyTouchLook(s, 10, 10, 1 / 60);
    expect(s.targetYaw).toBeGreaterThan(0);
    expect(s.targetPitch).toBeGreaterThan(0);
  });
});

describe('moveOk: 큰 이동값·숫자 아닌 값 거르기', () => {
  it.each([
    [0, 0, true], [POINTER.maxPxPerEvent, -POINTER.maxPxPerEvent, true],
    [POINTER.maxPxPerEvent + 1, 0, false], [0, -(POINTER.maxPxPerEvent + 1), false],
    [NaN, 0, false], [0, Infinity, false], [undefined, 0, false],
  ])('(%s, %s) → %s', (dx, dy, ok) => expect(moveOk(dx, dy)).toBe(ok));
});

describe('gestureFor: 누른 버튼 → 할 일', () => {
  it('마우스 왼쪽 = 둘러보기, 오른쪽 = 둘레 돌기, 가운데 = 없음', () => {
    expect(gestureFor({ button: 0, pointerType: 'mouse' })).toBe('look');
    expect(gestureFor({ button: 2, pointerType: 'mouse' })).toBe('orbit');
    expect(gestureFor({ button: 1, pointerType: 'mouse' })).toBe(null);
  });
  it('터치·펜 = 예전 끌기', () => {
    expect(gestureFor({ button: 0, pointerType: 'touch' })).toBe('touch');
    expect(gestureFor({ button: 0, pointerType: 'pen' })).toBe('touch');
  });
});

describe('Q/E 돌기', () => {
  it('Q = 왼쪽(+1), E = 오른쪽(−1), 둘 다·없음 = 0, 다른 키 무시', () => {
    expect(turnDirection(new Set(['KeyQ']))).toBe(1);
    expect(turnDirection(new Set(['KeyE']))).toBe(-1);
    expect(turnDirection(new Set(['KeyQ', 'KeyE']))).toBe(0);
    expect(turnDirection(new Set(['KeyW']))).toBe(0);
  });
  it('Q를 1초 누르면 목표가 turnDegPerSec만큼 왼쪽으로', () => {
    const s = createLookState({ yawDeg: 0 });
    for (let i = 0; i < 60; i++) applyTurn(s, 1, 1 / 60);
    expect(s.targetYaw).toBeCloseTo(POINTER.turnDegPerSec * DEG, 9);
  });
  it('망원 ×40(시야 0.9°)이면 Q/E도 1/40 빠르기(사람 확인 11/20)', () => {
    const s = createLookState({ yawDeg: 0, fovDeg: 36 / 40 });
    for (let i = 0; i < 60; i++) applyTurn(s, 1, 1 / 60, { baseFov: 36 });
    expect(s.targetYaw).toBeCloseTo((POINTER.turnDegPerSec / 40) * DEG, 9);
  });
});

// 실제 이벤트 경로(installPointerLook)에 가짜 포인터 이벤트를 넣어 확인
describe('installPointerLook: 누르고 끌기', () => {
  function setup({ orbitOk = true } = {}) {
    const target = Object.assign(new EventTarget(), { setPointerCapture: () => {} });
    const win = new EventTarget();
    const doc = { body: { classList: { add() {}, remove() {} } } };
    let t = 1000;
    const look = createLookState({ yawDeg: 0, pitchDeg: 0 });
    const orbitCalls = { press: 0, move: [], release: 0 };
    const orbit = {
      press: () => { orbitCalls.press++; return orbitOk; },
      move: (dx, dy) => orbitCalls.move.push([dx, dy]),
      release: () => { orbitCalls.release++; },
    };
    const logs = [];
    const pl = installPointerLook({ target, look, settings: { sensitivity: 1 }, baseFov: () => 36, orbit, log: (e) => logs.push(e), doc, win, now: () => t });
    let x = 500;
    let y = 400;
    const ev = (type, o) => target.dispatchEvent(Object.assign(new Event(type), { pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y, ...o }));
    return {
      look, pl, orbitCalls, logs, win,
      down: (button = 0, o = {}) => ev('pointerdown', { button, ...o }),
      move: (dx, dy, o = {}) => { x += dx; y += dy; t += 16; ev('pointermove', { buttons: 3, ...o }); },
      up: (button = 0) => ev('pointerup', { button }),
    };
  }

  it('짧은 클릭(CLICK.maxMovePx 안)은 시점을 움직이지 않음 — 망원 잠금 클릭·버튼이 그대로', () => {
    const s = setup();
    s.down();
    s.move(2, 1);
    s.move(1, 1);
    s.up();
    expect(s.look.targetYaw).toBe(0);
    expect(s.look.targetPitch).toBe(0);
    expect(POINTER.startPx).toBe(CLICK.maxMovePx);
  });
  it('왼쪽 끌기: 클릭 여유를 넘은 뒤부터 오른쪽 끌기와 같은 방향(오른쪽·아래로 끌면 시선 오른쪽·아래), 떼면 끌기 끝(관성은 look.js)', () => {
    const s = setup();
    s.down();
    s.move(CLICK.maxMovePx, 0); // 클릭 여유
    s.move(20, 20);
    expect(Math.sign(s.look.targetYaw)).toBe(orbitSign(20, 20).yaw);
    expect(Math.sign(s.look.targetPitch)).toBe(orbitSign(20, 20).pitch);
    expect(s.look.dragging).toBe(true);
    s.up();
    expect(s.look.dragging).toBe(false);
    expect(s.pl.gesture).toBe(null);
  });
  it('클릭 여유를 넘긴 첫 이동도 넘은 만큼은 반영 — 100px 한 번과 5px 스무 번 결과 같음', () => {
    const one = setup();
    one.down();
    one.move(100, 0);
    expect(Math.sign(one.look.targetYaw)).toBe(orbitSign(100, 0).yaw);
    const many = setup();
    many.down();
    for (let i = 0; i < 20; i++) many.move(5, 0);
    expect(many.look.targetYaw).toBeCloseTo(one.look.targetYaw, 12);
    // 반영된 양 = (100 − 여유)px
    const k = LOOK.dragDegPerPx * POINTER.gain * DEG;
    expect(Math.abs(one.look.targetYaw)).toBeCloseTo((100 - POINTER.startPx) * k, 12);
  });
  it('큰 이동값(포커스 복귀 등)은 버리고, 다음 이동은 다시 작은 값으로 이어짐', () => {
    const s = setup();
    s.down();
    s.move(CLICK.maxMovePx, 0);
    s.move(10, 0);
    const before = s.look.targetYaw;
    s.move(POINTER.maxPxPerEvent + 50, 0); // 튀는 값
    expect(s.look.targetYaw).toBe(before);
    expect(s.logs.some((l) => l.ev === 'drop')).toBe(true);
    s.move(10, 0); // 자리는 따라갔으므로 10px만 반영
    expect(s.look.targetYaw).toBeCloseTo(before * 2, 12);
  });
  it('오른쪽 끌기 = 둘레 돌기만(시선 그대로), 큰 값은 둘레 돌기에서도 버림, 떼면 놓기', () => {
    const s = setup();
    s.down(2);
    expect(s.orbitCalls.press).toBe(1);
    s.move(CLICK.maxMovePx, 0);
    s.move(30, 5);
    s.move(POINTER.maxPxPerEvent + 1, 0);
    expect(s.orbitCalls.move).toEqual([[30, 5]]);
    expect(s.look.targetYaw).toBe(0);
    s.up(2);
    expect(s.orbitCalls.release).toBe(1);
  });
  it('1인칭(둘레 돌기 못 함)에서 오른쪽은 아무것도 안 함', () => {
    const s = setup({ orbitOk: false });
    s.down(2);
    s.move(50, 0);
    s.move(50, 0);
    expect(s.pl.gesture).toBe(null);
    expect(s.look.targetYaw).toBe(0);
  });
  it('끄는 중 두 번째 버튼은 무시, 버튼을 뗀 걸 pointerup 없이 알아도(buttons) 끝냄', () => {
    const s = setup();
    s.down(0);
    s.down(2);
    expect(s.orbitCalls.press).toBe(0);
    s.move(10, 0, { buttons: 0 });
    expect(s.pl.gesture).toBe(null);
    expect(s.look.dragging).toBe(false);
  });
  it('창이 포커스를 잃으면 끌기·둘레 돌기 끝', () => {
    const s = setup();
    s.down(2);
    s.win.dispatchEvent(new Event('blur'));
    expect(s.orbitCalls.release).toBe(1);
    expect(s.pl.gesture).toBe(null);
  });
  it('터치는 예전 방향(오른쪽으로 끌면 시선 왼쪽)', () => {
    const s = setup();
    s.down(0, { pointerType: 'touch' });
    s.move(CLICK.maxMovePx, 0, { pointerType: 'touch' });
    s.move(20, 0, { pointerType: 'touch' });
    expect(s.look.targetYaw).toBeGreaterThan(0);
  });
});

describe('왼쪽·오른쪽 끌기 감도(#274 → #300)', () => {
  it('왼쪽 끌기(마우스 둘러보기)는 그대로 0.08°/px(#274), 오른쪽 끌기(둘레 돌기)는 그보다 크게(사람 11/23 22:5x)', async () => {
    const { ORBIT } = await import('./orbit-look.js');
    expect(LOOK.dragDegPerPx * POINTER.gain).toBeCloseTo(0.04 * 2, 12);
    expect(ORBIT.degPerPx).toBeGreaterThan(LOOK.dragDegPerPx * POINTER.gain);
  });
});

// #346 ② 휴대폰 두 손가락: 벌리면 당기기(휠 음수), 손가락 사이 r배 → 망원 시야 1/r배(휠과 같은 길)
describe('두 손가락 벌리기·오므리기 → 휠과 같은 길', () => {
  const TELE = 0.0012; // view.js ZOOM.telePerPx
  it('벌리면 음수(당기기), 오므리면 양수, 그대로면 0', () => {
    expect(pinchWheelDelta(100, 150, TELE)).toBeLessThan(0);
    expect(pinchWheelDelta(150, 100, TELE)).toBeGreaterThan(0);
    expect(pinchWheelDelta(100, 100, TELE)).toBe(0);
  });
  it('손가락 사이가 2배 → 망원 시야 e^(−telePerPx × 휠)이 정확히 1/2', () => {
    const wheel = -pinchWheelDelta(80, 160, TELE);
    expect(Math.exp(-wheel * TELE)).toBeCloseTo(0.5, 12);
  });
  it('잘게 나눠 벌려도 한 번에 벌린 것과 합이 같음(로그라서)', () => {
    let sum = 0;
    for (let d = 100; d < 300; d += 10) sum += pinchWheelDelta(d, d + 10, TELE);
    expect(sum).toBeCloseTo(pinchWheelDelta(100, 300, TELE), 9);
  });
  it('거리 0·음수·숫자 아님이면 0(멈춤)', () => {
    for (const [a, b] of [[0, 100], [100, 0], [-5, 100], [NaN, 100], [100, Infinity * 0]]) expect(pinchWheelDelta(a, b, TELE)).toBe(0);
  });
});

describe('installPointerLook: 두 손가락', () => {
  function setup({ withPinch = true } = {}) {
    const target = Object.assign(new EventTarget(), { setPointerCapture: () => {} });
    const win = new EventTarget();
    const doc = { body: { classList: { add() {}, remove() {} } } };
    let t = 1000;
    const look = createLookState({ yawDeg: 0, pitchDeg: 0 });
    const wheels = [];
    const pinch = withPinch ? { telePerPx: 0.0012, wheel: (d) => wheels.push(d) } : null;
    const pl = installPointerLook({ target, look, settings: { sensitivity: 1 }, baseFov: () => 36, pinch, doc, win, now: () => t });
    const pos = {};
    const ev = (type, id, x, y) => { pos[id] = { x, y }; t += 16; target.dispatchEvent(Object.assign(new Event(type), { pointerId: id, pointerType: 'touch', button: 0, buttons: 1, clientX: x, clientY: y })); };
    return {
      look, pl, wheels,
      down: (id, x, y) => ev('pointerdown', id, x, y),
      move: (id, dx, dy) => ev('pointermove', id, pos[id].x + dx, pos[id].y + dy),
      up: (id) => ev('pointerup', id, pos[id].x, pos[id].y),
    };
  }
  const total = (w) => w.reduce((a, b) => a + b, 0);

  it('두 손가락을 100 → 200px로 벌리면 휠 합이 pinchWheelDelta(100, 200)과 같음(당기기)', () => {
    const s = setup();
    s.down(1, 150, 400);
    s.down(2, 250, 400);
    for (let i = 0; i < 10; i++) { s.move(1, -5, 0); s.move(2, 5, 0); }
    expect(total(s.wheels)).toBeCloseTo(pinchWheelDelta(100, 200, 0.0012), 6);
    expect(total(s.wheels)).toBeLessThan(0);
  });
  it('두 손가락 동안 시선은 돌지 않고, 첫 손가락 끌기는 두 번째가 닿을 때 끝남', () => {
    const s = setup();
    s.down(1, 150, 400);
    s.move(1, 30, 0); // 한 손가락 끌기(시선 돎)
    const yaw = s.look.targetYaw;
    expect(yaw).not.toBe(0);
    s.down(2, 300, 400);
    expect(s.look.dragging).toBe(false);
    expect(s.pl.gesture).toBe(null);
    for (let i = 0; i < 5; i++) { s.move(1, -10, 0); s.move(2, 10, 0); }
    expect(s.look.targetYaw).toBe(yaw);
  });
  it('한 손가락을 떼면 확대 끝 — 남은 손가락이 움직여도 휠·시선 변화 없음(갑자기 돌지 않게)', () => {
    const s = setup();
    s.down(1, 150, 400);
    s.down(2, 250, 400);
    s.move(2, 20, 0);
    const n = s.wheels.length;
    s.up(2);
    const yaw = s.look.targetYaw;
    s.move(1, 40, 0);
    expect(s.wheels.length).toBe(n);
    expect(s.look.targetYaw).toBe(yaw);
  });
  it('한 번에 maxPxPerEvent보다 크게 벌어진 값은 버림(끌기와 같은 기준)', () => {
    const s = setup();
    s.down(1, 100, 400);
    s.down(2, 120, 400);
    s.move(2, POINTER.maxPxPerEvent + 50, 0);
    expect(s.wheels).toEqual([]);
  });
  it('pinch를 넘기지 않으면 예전처럼 두 번째 손가락 무시(휠 없음)', () => {
    const s = setup({ withPinch: false });
    s.down(1, 150, 400);
    s.down(2, 250, 400);
    s.move(2, 30, 0);
    expect(s.wheels).toEqual([]);
  });
});
