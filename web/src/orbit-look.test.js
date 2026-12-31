// #161(Q106): 3인칭에서 오른쪽 버튼을 누르는 동안 카메라만 내 둘레를 돌고(시선·고개·몸·보내는 값은 그대로),
// 놓으면 0.6~1초에 걸쳐 갑작스럽지 않게 원래 시점으로. 1인칭에서는 시작하지 않음. 움직임 줄이기면 바로.
import { describe, expect, it } from 'vitest';
import { ORBIT, createOrbit, orbitApproach, orbitMove, orbitOffset, orbitPress, orbitRelease, orbitWheel, stepOrbit } from './orbit-look.js';
import { SUIT_BASE } from './avatar-scale.js';
import { VIEW, cameraPosition, createViewState } from './view.js';

const DEG = Math.PI / 180;
const third = { mode: 'third', blend: 0 };

function dragTo(o, yawDeg) {
  orbitPress(o, third);
  orbitMove(o, -yawDeg / ORBIT.degPerPx, 0); // 왼쪽으로 끌면 yaw +
}

describe('누르는 동안: 카메라만 돎', () => {
  it('3인칭에서만 시작 — 1인칭·전환 중이면 아무것도 안 함', () => {
    expect(orbitPress(createOrbit(), third)).toBe(true);
    const o = createOrbit();
    expect(orbitPress(o, { mode: 'first', blend: 1 })).toBe(false);
    expect(orbitPress(o, { mode: 'third', blend: 0.3 })).toBe(false); // 1인칭에서 돌아오는 중
    orbitMove(o, 100, 50);
    expect(orbitOffset(o)).toEqual({ yaw: 0, pitch: 0 });
  });
  it('끈 만큼(감도 비례) 돌고, 오른쪽으로 끌면 카메라도 오른쪽(yaw −)', () => {
    const o = createOrbit();
    orbitPress(o, third);
    orbitMove(o, 100, 0);
    expect(o.yaw).toBeCloseTo(-100 * ORBIT.degPerPx * DEG, 12);
    orbitMove(o, 100, 0, { sensitivity: 2 });
    expect(o.yaw).toBeCloseTo(-300 * ORBIT.degPerPx * DEG, 12);
  });
  it('반 바퀴 넘게도 돌 수 있음(얼굴 앞까지), 각도는 (−π, π]로 감김', () => {
    const o = createOrbit();
    dragTo(o, 200);
    expect(o.yaw).toBeCloseTo(-160 * DEG, 9);
  });
  it('위아래는 시선 + 궤도 합이 ±75° 안', () => {
    const o = createOrbit();
    orbitPress(o, third);
    orbitMove(o, 0, -10000, { lookPitch: 0.2 }); // 위로 크게 끌면 카메라가 아래에서 올려다봄 → pitch +
    expect(o.pitch + 0.2).toBeCloseTo(ORBIT.maxPitch, 12);
    orbitMove(o, 0, 100000, { lookPitch: 0.2 });
    expect(o.pitch + 0.2).toBeCloseTo(-ORBIT.maxPitch, 12);
  });
  it('시선(look)은 받지도 바꾸지도 않음 — 고개·몸·걷는 방향·room 값은 look에서 나오므로 그대로', () => {
    const look = Object.freeze({ yaw: 0.5, pitch: -0.1 });
    const o = createOrbit();
    orbitPress(o, third);
    orbitMove(o, 300, 40, { lookPitch: look.pitch });
    expect(look).toEqual({ yaw: 0.5, pitch: -0.1 });
  });
});

describe('놓으면: 천천히 원래 시점으로(사람 11/23 #274·22시)', () => {
  it('돌아오는 시간은 2초보다 길고(사람 22시: 2초도 끄는 것보다 빠름) 조정 패널 범위 15초 이하', () => {
    expect(ORBIT.returnSec).toBeGreaterThan(2);
    expect(ORBIT.returnSec).toBeLessThanOrEqual(15);
  });
  it('놓은 직후 그대로 → 절반 시간에 절반 → returnSec에 정확히 0', () => {
    const o = createOrbit();
    dragTo(o, 90);
    orbitRelease(o);
    stepOrbit(o, 0);
    expect(o.yaw).toBeCloseTo(90 * DEG, 12);
    stepOrbit(o, ORBIT.returnSec / 2);
    expect(o.yaw).toBeCloseTo(45 * DEG, 9);
    stepOrbit(o, ORBIT.returnSec / 2);
    expect(orbitOffset(o)).toEqual({ yaw: 0, pitch: 0 });
  });
  it('갑작스럽지 않음: 시작·끝은 느리고, 60fps 한 프레임에 반 바퀴의 3.5%보다 덜 움직임', () => {
    // 코사인 곡선의 가장 빠른 순간 = 진폭 × π/2 / returnSec → 60fps 한 프레임 최대 = π × (π/2) / (returnSec × 60)
    const o = createOrbit();
    dragTo(o, 180);
    orbitRelease(o);
    const ys = [o.yaw];
    for (let i = 0; i < Math.ceil(ORBIT.returnSec * 60) + 1; i++) { stepOrbit(o, 1 / 60); ys.push(o.yaw); }
    const steps = ys.slice(1).map((y, i) => Math.abs(y - ys[i]));
    expect(Math.max(...steps)).toBeLessThan(Math.PI * 0.035);
    expect(Math.max(...steps)).toBeLessThanOrEqual((Math.PI * (Math.PI / 2)) / (ORBIT.returnSec * 60) * (1 + 1e-9));
    expect(steps[0]).toBeLessThan(steps[24] / 5); // 처음은 천천히 출발
    expect(ys.at(-1)).toBe(0);
  });
  it('짧은 쪽으로 돌아옴: 200° 돌았으면 −160°에서 0으로(뒤로 한 바퀴 돌지 않음)', () => {
    const o = createOrbit();
    dragTo(o, 200);
    orbitRelease(o);
    stepOrbit(o, ORBIT.returnSec / 2);
    expect(o.yaw).toBeCloseTo(-80 * DEG, 9);
  });
  it('돌아오는 중에 다시 누르면 그 자리에서 이어서 돎(튀지 않음)', () => {
    const o = createOrbit();
    dragTo(o, 90);
    orbitRelease(o);
    stepOrbit(o, ORBIT.returnSec / 2);
    const at = o.yaw;
    orbitPress(o, third);
    stepOrbit(o, 0.5); // 누르는 동안은 돌아오지 않음
    expect(o.yaw).toBe(at);
  });
  it('움직임 줄이기면 바로 원래 시점', () => {
    const o = createOrbit();
    dragTo(o, 120);
    orbitRelease(o);
    stepOrbit(o, 1 / 60, { reduced: true });
    expect(orbitOffset(o)).toEqual({ yaw: 0, pitch: 0 });
  });
});

describe('카메라 자리: 반 바퀴 돌면 내 앞에서 나를 봄', () => {
  it('cameraPosition에 궤도 각도를 더하면 같은 거리로 앞쪽에 섬', () => {
    const v = createViewState('third');
    const me = { x: 0, z: 0, ground: 0, pitch: 0 };
    const back = cameraPosition(v, { ...me, yaw: 0 });
    const front = cameraPosition(v, { ...me, yaw: Math.PI });
    expect(back.z).toBeCloseTo(VIEW.distance, 9); // 시선 −z → 카메라는 뒤(+z)
    expect(front.z).toBeCloseTo(-VIEW.distance, 9); // 몸이 보는 쪽(−z) = 얼굴 앞
    expect(front.y).toBeCloseTo(back.y, 9);
  });
});

// Q126: 내 얼굴 크게 보기 — 도는 동안 휠 = 헬멧 중심 쪽으로 다가가기(직선 위, 최소 거리), 놓으면 함께 돌아옴
describe('도는 동안 휠: 헬멧 쪽으로 다가가기 (Q126)', () => {
  const head = { x: 0, y: 1.232, z: 0 }; // 배율 0.8 헬멧 중심(1.54 × 0.8)
  const cam = { x: 0, y: 2.2, z: 8.4 };
  const dist = (p) => Math.hypot(p.x - head.x, p.y - head.y, p.z - head.z);
  const settle = (o) => { for (let i = 0; i < 240; i++) stepOrbit(o, 1 / 60); }; // 4초 = 시간 상수의 16배

  it('누르지 않았으면 휠을 받지 않음(평소 휠 그대로), 누르는 중이면 받음', () => {
    const o = createOrbit();
    expect(orbitWheel(o, -100)).toBe(false);
    expect(o.pull).toBe(0);
    orbitPress(o, third);
    expect(orbitWheel(o, -100)).toBe(true);
    expect(o.pull).toBe(100);
  });
  it('당긴 만큼 헬멧까지 거리가 e^(−dollyPerPx·px)배, 빼면 0 아래로 내려가지 않음', () => {
    const o = createOrbit();
    orbitPress(o, third);
    orbitWheel(o, -100);
    settle(o);
    expect(dist(orbitApproach(o, cam, head))).toBeCloseTo(dist(cam) * Math.exp(-100 * ORBIT.dollyPerPx), 4);
    orbitWheel(o, 500);
    expect(o.pull).toBe(0);
  });
  it('헬멧 중심을 잇는 직선 위로만 움직임 → 헬멧이 화면의 같은 자리에 머묾', () => {
    const o = createOrbit();
    orbitPress(o, third);
    orbitWheel(o, -300);
    settle(o);
    const p = orbitApproach(o, cam, head);
    const a = { x: cam.x - head.x, y: cam.y - head.y, z: cam.z - head.z };
    const b = { x: p.x - head.x, y: p.y - head.y, z: p.z - head.z };
    const cos = (a.x * b.x + a.y * b.y + a.z * b.z) / (dist(cam) * dist(p));
    expect(cos).toBeCloseTo(1, 12);
    expect(dist(p)).toBeLessThan(dist(cam));
  });
  it('헬멧을 뚫지 않음: 아무리 당겨도 최소 거리, 최소 거리는 카메라 near 0.5 m + 가장 큰 헬멧 반지름보다 멂', () => {
    expect(ORBIT.minFaceDistance).toBeGreaterThan(0.5 + SUIT_BASE.helmetRadius);
    const o = createOrbit();
    orbitPress(o, third);
    orbitWheel(o, -1e5);
    settle(o);
    expect(dist(orbitApproach(o, cam, head))).toBeCloseTo(ORBIT.minFaceDistance, 9);
  });
  it('끝까지 당긴 뒤 더 굴린 양은 버림 → 반대로 한 칸 굴리면 바로 멀어짐', () => {
    const o = createOrbit();
    orbitPress(o, third);
    orbitWheel(o, -1e5);
    orbitApproach(o, cam, head);
    expect(o.pull).toBeCloseTo(Math.log(dist(cam) / ORBIT.minFaceDistance) / ORBIT.dollyPerPx, 6);
    settle(o);
    orbitWheel(o, 100);
    settle(o);
    expect(dist(orbitApproach(o, cam, head))).toBeGreaterThan(ORBIT.minFaceDistance * 1.3);
  });
  it('실제 프레임 순서(stepOrbit → orbitApproach): 최소 거리에서 더 굴린 뒤 반대로 굴리면 바로 멀어짐 (Codex f1eab10)', () => {
    const o = createOrbit();
    const frame = () => { stepOrbit(o, 1 / 60); return dist(orbitApproach(o, cam, head)); };
    orbitPress(o, third);
    orbitWheel(o, -1e5); // 첫 프레임 전에 끝까지 당김(아직 상한을 모름)
    for (let i = 0; i < 240; i++) frame();
    for (let i = 0; i < 30; i++) { orbitWheel(o, -100); frame(); } // 최소 거리에서 계속 더 굴림
    expect(frame()).toBeCloseTo(ORBIT.minFaceDistance, 9);
    orbitWheel(o, 100); // 반대로 한 칸
    expect(frame()).toBeGreaterThan(ORBIT.minFaceDistance + 0.01); // 다음 프레임부터 멀어지기 시작
    let d = 0;
    for (let i = 0; i < 14; i++) d = frame(); // 시간 상수(0.25초) 뒤
    expect(d).toBeGreaterThan(ORBIT.minFaceDistance * 1.15);
  });
  it('갑작스럽지 않음: 한 칸(100px) 당기면 첫 프레임에는 일부만, 시간 상수 뒤 약 63%', () => {
    const o = createOrbit();
    orbitPress(o, third);
    orbitWheel(o, -100);
    stepOrbit(o, 1 / 60);
    expect(o.near).toBeGreaterThan(0);
    expect(o.near).toBeLessThan(10);
    const o2 = createOrbit();
    orbitPress(o2, third);
    orbitWheel(o2, -100);
    stepOrbit(o2, ORBIT.approachTau);
    expect(o2.near).toBeCloseTo(100 * (1 - Math.exp(-1)), 6);
  });
  it('놓으면 각도와 함께 returnSec에 걸쳐 원래 거리로(절반 시간에 절반), 돌지 않고 다가가기만 했어도', () => {
    const o = createOrbit();
    orbitPress(o, third);
    orbitWheel(o, -200);
    settle(o);
    const n = o.near;
    orbitRelease(o);
    stepOrbit(o, ORBIT.returnSec / 2);
    expect(o.near).toBeCloseTo(n / 2, 9);
    stepOrbit(o, ORBIT.returnSec / 2);
    expect(o.near).toBe(0);
    expect(orbitApproach(o, cam, head)).toEqual(cam);
  });
  it('돌아오는 중에 다시 누르면 그 거리에서 이어서(튀지 않음)', () => {
    const o = createOrbit();
    orbitPress(o, third);
    orbitWheel(o, -200);
    settle(o);
    orbitRelease(o);
    stepOrbit(o, ORBIT.returnSec / 2);
    const n = o.near;
    orbitPress(o, third);
    stepOrbit(o, 1 / 60);
    expect(o.near).toBeCloseTo(n, 9);
  });
  it('움직임 줄이기: 다가가기·돌아오기 모두 바로', () => {
    const o = createOrbit();
    orbitPress(o, third);
    orbitWheel(o, -100);
    stepOrbit(o, 1 / 60, { reduced: true });
    expect(o.near).toBe(100);
    orbitRelease(o);
    stepOrbit(o, 1 / 60, { reduced: true });
    expect(o.near).toBe(0);
  });
  it('이미 최소 거리보다 가까우면 카메라를 옮기지 않음', () => {
    const o = createOrbit();
    orbitPress(o, third);
    orbitWheel(o, -100);
    settle(o);
    const close = { x: 0, y: head.y, z: 0.6 };
    expect(orbitApproach(o, close, head)).toEqual(close);
  });
});

describe('11/22 #202 ⑤ 둘레 돌기와 1인칭 전환이 겹칠 때', () => {
  it('카메라에 더하는 각도는 1인칭 섞임만큼 줄어 1인칭(1)에서 0, 3인칭(0)에서는 그대로', () => {
    const o = createOrbit();
    orbitPress(o, third);
    orbitMove(o, -400, 0);
    const full = orbitOffset(o, 0);
    expect(full.yaw).toBeCloseTo(o.yaw, 12);
    expect(orbitOffset(o, 0.5).yaw).toBeCloseTo(o.yaw * 0.5, 12);
    expect(orbitOffset(o, 1).yaw).toBe(0);
    expect(orbitOffset(o, 1).pitch).toBe(0);
    expect(orbitOffset(o).yaw).toBeCloseTo(o.yaw, 12); // 섞임을 안 주면 예전 그대로
  });
});
