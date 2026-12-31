// 망원 잠금(#179, 결정 018 Q128): 저절로 잡지 않고, 가운데 근처 대상을 표시만 → 클릭·F로 잠금/풀기, 손으로 움직이면 풀림,
// 망원을 풀면 풀림, 자동으로 다시 잡지 않음. 잠긴 동안은 천천히 따라가 가운데에 머묾(#156의 따라가기 그대로).
import { describe, expect, it } from 'vitest';
import { applyDrag, createLookState, stepLook } from './look.js';
import { CLICK, FOLLOW, angleBetween, createFollow, dirToYawPitch, followLabel, isLockClick, lockTarget, nearestTarget, pressMove, pressStart, stepFollow, toggleLock } from './scope-follow.js';

const DEG = Math.PI / 180;
const BASE = 36;
const TELE_FOV = BASE / 40; // 망원 ×40 = 0.9°
const dirOf = (yawDeg, pitchDeg) => {
  const y = yawDeg * DEG, p = pitchDeg * DEG;
  return [-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)];
};
const view = (look) => ({ yaw: look.yaw, pitch: look.pitch });
const lookAt = (yawDeg, pitchDeg, fov = TELE_FOV) => createLookState({ yawDeg, pitchDeg, fovDeg: fov });
function frame(look, f, dt, targets, active = true) {
  stepLook(look, dt, { baseFov: BASE });
  return stepFollow(f, look, dt, { active, targets });
}
// 하늘이 도는 빠르기(하나의 시계, 해 한 바퀴 = 화면 60분): 6°/분 = 0.1°/초
const sunAt = (tSec, yaw0 = 180, pitch = 20) => dirOf(yaw0 + 0.1 * tSec, pitch);
const SUN = { sun: dirOf(180, 20) };

describe('방향 ↔ 카메라 각도', () => {
  it('YXZ 카메라 앞 방향과 서로 맞음', () => {
    for (const [y, p] of [[0, 0], [90, 10], [-135, 45], [180, -20]]) {
      const a = dirToYawPitch(dirOf(y, p));
      expect(angleBetween(a, { yaw: y * DEG, pitch: p * DEG })).toBeLessThan(1e-6);
    }
  });
});

describe('저절로 잡지 않음 — 표시만', () => {
  it('망원 중 가운데 1/8 시야 안이면 표시(hint)만 하고 잠그지 않음, 밖이면 표시도 없음', () => {
    const inside = lookAt(180 + TELE_FOV * FOLLOW.pickFrac * 0.9, 20);
    const f = createFollow();
    for (let i = 0; i < 90; i++) {
      const r = frame(inside, f, 1 / 30, SUN);
      expect(r).toEqual({ target: null, hint: 'sun' });
    }
    const outside = lookAt(180 + TELE_FOV * FOLLOW.pickFrac * 1.1, 20);
    expect(stepFollow(createFollow(), outside, 1 / 30, { active: true, targets: SUN })).toEqual({ target: null, hint: null });
  });
  it('망원이 아니면 표시도 잠금도 없음', () => {
    const l = lookAt(180, 20);
    const f = createFollow();
    expect(stepFollow(f, l, 1 / 30, { active: false, targets: SUN })).toEqual({ target: null, hint: null });
    expect(toggleLock(f, l, { active: false, targets: SUN })).toBeNull();
  });
  it('여럿이면 가운데에 더 가까운 것, 안 보이는 것(null)은 건너뜀', () => {
    const l = lookAt(0, 17);
    expect(nearestTarget(l, { sun: dirOf(0.05, 17), earth: dirOf(0.01, 17) })).toBe('earth');
    expect(nearestTarget(l, { sun: dirOf(0.05, 17), earth: null })).toBe('sun');
  });
});

describe('클릭·F로 잠그고 풀기', () => {
  it('누르면 가운데 근처 대상이 잠기고, 다시 누르면 풀림. 근처에 없으면 아무것도 안 잠김', () => {
    const l = lookAt(180, 20);
    const f = createFollow();
    expect(toggleLock(f, l, { active: true, targets: SUN })).toBe('sun');
    expect(frame(l, f, 1 / 30, SUN).target).toBe('sun');
    expect(toggleLock(f, l, { active: true, targets: SUN })).toBeNull();
    expect(frame(l, f, 1 / 30, SUN).target).toBeNull();
    const far = lookAt(190, 20);
    expect(toggleLock(createFollow(), far, { active: true, targets: SUN })).toBeNull();
  });
  it('잠그면 망원 ×40으로 1초에 0.1°씩 도는 해를 2분 봐도 가운데에 머묾(시야의 5% 안) — 안 잠그면 시야 밖으로 흘러감', () => {
    const l = lookAt(180, 20);
    const f = createFollow();
    toggleLock(f, l, { active: true, targets: { sun: sunAt(0) } });
    for (let t = 0; t <= 120; t += 1 / 30) frame(l, f, 1 / 30, { sun: sunAt(t) });
    expect(f.target).toBe('sun');
    expect(angleBetween(view(l), dirToYawPitch(sunAt(120)))).toBeLessThan(TELE_FOV * DEG * 0.05);
    const free = lookAt(180, 20);
    const g = createFollow();
    for (let t = 0; t <= 120; t += 1 / 30) frame(free, g, 1 / 30, { sun: sunAt(t) });
    expect(g.target).toBeNull();
    expect(angleBetween(view(free), dirToYawPitch(sunAt(120)))).toBeGreaterThan(TELE_FOV * DEG * 0.45);
  });
  it('천천히: 가운데에서 조금 비켜 잠그면 한 프레임에 남은 거리의 3% 넘게 옮기지 않고, 몇 초에 걸쳐 가운데로', () => {
    const off = TELE_FOV * FOLLOW.pickFrac * 0.8;
    const l = lookAt(180 + off, 20);
    const f = createFollow();
    toggleLock(f, l, { active: true, targets: SUN });
    stepFollow(f, l, 1 / 30, { active: true, targets: SUN });
    const moved = (180 + off) * DEG - l.targetYaw;
    expect(moved / (off * DEG)).toBeLessThan(0.03);
    for (let i = 0; i < 30 * 6; i++) frame(l, f, 1 / 30, SUN);
    expect(angleBetween(view(l), { yaw: 180 * DEG, pitch: 20 * DEG })).toBeLessThan(off * DEG * 0.02);
  });
});

describe('잠긴 동안 매 프레임 대상 방향에 정확히(#232 ⑤ 덜덜거림)', () => {
  // 하늘 속도 95배(해 한 바퀴 약 37분): 약 0.16°/초. ×400 = 시야 0.09°
  const FAST = 360 / (37 * 60);
  const Z400 = BASE / 400;
  const movingSun = (t) => dirOf(180 + FAST * t, 20 + 0.3 * FAST * t);
  it('×400에서 프레임 간격이 들쭉날쭉해도, 다가간 뒤에는 매 프레임 시선이 그 프레임의 대상 방향과 같음', () => {
    const l = lookAt(180, 20, Z400);
    const f = createFollow();
    toggleLock(f, l, { active: true, targets: { sun: movingSun(0) } });
    let t = 0;
    const dts = [1 / 60, 1 / 24, 1 / 144, 1 / 30, 0.1, 1 / 50];
    for (let i = 0; i < 2000; i++) {
      const dt = dts[i % dts.length];
      t += dt;
      frame(l, f, dt, { sun: movingSun(t) });
      if (t > 8) expect(angleBetween(view(l), dirToYawPitch(movingSun(t)))).toBeLessThan(Z400 * DEG * 0.002); // 시야의 0.2% 안
    }
    expect(f.target).toBe('sun');
  });
  it('잠근 순간 비켜 있던 만큼만 천천히 줄어듦(한 프레임에 5% 넘게 다가가지 않음 — 갑자기 튀지 않음)', () => {
    const off = Z400 * FOLLOW.pickFrac * 0.8;
    const l = lookAt(180 + off, 20, Z400);
    const f = createFollow();
    const before = angleBetween(view(l), dirToYawPitch(SUN.sun));
    toggleLock(f, l, { active: true, targets: SUN });
    frame(l, f, 1 / 30, SUN);
    const left = angleBetween(view(l), dirToYawPitch(SUN.sun)) / before;
    expect(left).toBeGreaterThan(0.95);
    expect(left).toBeLessThan(1);
  });
});

describe('잠금 풀기와 망원 풀기는 따로(#232 ⑥)', () => {
  it('손으로 움직여 잠금이 풀려도 시야(망원 배율)는 그대로', () => {
    const l = lookAt(180, 20, BASE / 400);
    const f = createFollow();
    toggleLock(f, l, { active: true, targets: SUN });
    frame(l, f, 1 / 30, SUN);
    l.dragging = true;
    applyDrag(l, 40, -10, 1 / 60, { baseFov: BASE });
    l.dragging = false;
    for (let i = 0; i < 30; i++) frame(l, f, 1 / 30, SUN);
    expect(f.target).toBeNull();
    expect(l.fov).toBeCloseTo(BASE / 400, 12);
    expect(l.targetFov).toBeCloseTo(BASE / 400, 12);
  });
});

describe('풀림 — 그리고 다시 잡지 않음', () => {
  it('손으로 조금만 움직여도 바로 풀리고, 손을 떼고 가만히 있어도 다시 잠기지 않음', () => {
    const l = lookAt(180, 20);
    const f = createFollow();
    toggleLock(f, l, { active: true, targets: SUN });
    frame(l, f, 1 / 30, SUN);
    l.dragging = true;
    applyDrag(l, 1, 0, 1 / 30, { baseFov: BASE });
    l.dragging = false;
    expect(frame(l, f, 1 / 30, SUN).target).toBeNull();
    for (let i = 0; i < 30 * 5; i++) expect(frame(l, f, 1 / 30, SUN)).toEqual({ target: null, hint: 'sun' }); // 표시는 다시 뜨지만 잠기지는 않음
  });
  it('망원을 풀면 풀리고, 다시 망원으로 당겨도 다시 잠기지 않음', () => {
    const l = lookAt(180, 20);
    const f = createFollow();
    toggleLock(f, l, { active: true, targets: SUN });
    frame(l, f, 1 / 30, SUN);
    expect(frame(l, f, 1 / 30, SUN, false).target).toBeNull();
    expect(frame(l, f, 1 / 30, SUN, true).target).toBeNull();
  });
  it('잠긴 대상이 안 보이게 되면(지평선 아래 등) 풀림', () => {
    const l = lookAt(180, 20);
    const f = createFollow();
    toggleLock(f, l, { active: true, targets: SUN });
    expect(frame(l, f, 1 / 30, { sun: null }).target).toBeNull();
  });
});

describe('잠금 클릭 판정 — 끌지 않고 짧게 눌렀다 뗀 것만(Q128)', () => {
  it('제자리에서 짧게 누르면 클릭', () => {
    const p = pressStart(100, 100, 0);
    expect(isLockClick(p, 102, 101, 200)).toBe(true);
  });
  it('포인터 잠금 중 커서는 그대로여도 시점을 움직이며(movementX/Y) 눌렀다 떼면 클릭이 아님 — 이동으로 풀린 대상을 다시 잡지 않음', () => {
    const p = pressStart(100, 100, 0);
    for (let i = 0; i < 6; i++) pressMove(p, 1, 0); // 잠금 중: clientX/Y는 100,100 그대로, 오른쪽으로 6 px
    expect(isLockClick(p, 100, 100, 200)).toBe(false);
  });
  it('왔다 갔다 해서 제자리로 돌아와도 움직인 거리는 더해짐', () => {
    const p = pressStart(100, 100, 0);
    pressMove(p, 3, 0);
    pressMove(p, -3, 0);
    expect(isLockClick(p, 100, 100, 200)).toBe(false);
  });
  it('작은 떨림(누적 5 px 미만)은 클릭으로 봄, 잠금이 아닐 때 커서가 5 px 이상 옮기면 클릭 아님', () => {
    const p = pressStart(100, 100, 0);
    pressMove(p, 1, 1);
    pressMove(p, -1, 0);
    expect(isLockClick(p, 100, 100, 200)).toBe(true);
    expect(isLockClick(pressStart(100, 100, 0), 105, 100, 200)).toBe(false);
  });
  it('오래 누르면(400 ms 이상) 클릭 아님, 누른 기록이 없으면 클릭 아님, movement가 없는 기기(undefined)는 커서만 봄', () => {
    expect(isLockClick(pressStart(100, 100, 0), 100, 100, CLICK.maxMs)).toBe(false);
    expect(isLockClick(null, 100, 100, 10)).toBe(false);
    const p = pressStart(100, 100, 0);
    pressMove(p, undefined, undefined);
    expect(isLockClick(p, 100, 100, 10)).toBe(true);
  });
});

describe('표시', () => {
  it('잠긴 동안은 망원 글자 옆에 작게, 아니면 그대로', () => {
    expect(followLabel('망원 ×40', 'sun')).toBe('망원 ×40 · 따라가는 중');
    expect(followLabel('망원 ×40', null)).toBe('망원 ×40');
    expect(followLabel(null, 'sun')).toBeNull();
  });
});

describe('하늘 목록에서 고른 대상 잠그기(#232 ②)', () => {
  it('목록이 같은 프레임에 목표 각도를 옮겼어도 손으로 본 것이 아니므로 잠금이 유지되고 따라감', () => {
    const l = lookAt(180, 20);
    const f = createFollow();
    frame(l, f, 1 / 30, SUN);
    l.targetYaw += 0.001; // 목록이 돌린 마지막 한 걸음
    lockTarget(f, 'sun', l);
    expect(frame(l, f, 1 / 30, SUN).target).toBe('sun');
  });
});

// #295(사람 11/23 23시 '별 잡기'): 별도 행성·명소와 같은 망원 잠금 — main.js가 가운데 근처 별(hip:번호)을 대상에 넣으면
// 누르면 잠겨 따라가고 표시(hint·target)가 그 별, 다시 누르거나 손으로 끌면 풀림
describe('별 잡기(#295)', () => {
  const STAR = 'hip:2668';
  it('가운데 근처 별을 누르면 잠겨 따라가고, 다시 누르면 풀림', () => {
    const look = lookAt(180 + TELE_FOV * 0.03, 20);
    const f = createFollow();
    const targets = () => ({ [STAR]: dirOf(180, 20) });
    expect(frame(look, f, 1 / 30, targets())).toEqual({ target: null, hint: STAR });
    expect(toggleLock(f, look, { active: true, targets: targets() })).toBe(STAR);
    let r;
    for (let i = 0; i < 300; i++) r = frame(look, f, 1 / 30, targets());
    expect(r).toEqual({ target: STAR, hint: STAR });
    expect(angleBetween(view(look), dirToYawPitch(dirOf(180, 20)))).toBeLessThan(TELE_FOV * 0.05 * DEG);
    expect(toggleLock(f, look, { active: true, targets: targets() })).toBeNull();
  });
  it('잠근 별도 손으로 끌면 풀림', () => {
    const look = lookAt(180, 20);
    const f = createFollow();
    const targets = { [STAR]: dirOf(180, 20) };
    frame(look, f, 1 / 30, targets);
    toggleLock(f, look, { active: true, targets });
    frame(look, f, 1 / 30, targets);
    applyDrag(look, 30, 0, 1 / 30, { baseFov: BASE });
    expect(frame(look, f, 1 / 30, targets).target).toBeNull();
  });
});
