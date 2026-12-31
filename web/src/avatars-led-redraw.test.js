// #381 다른 사람 LED: 화면에서 작게 보이거나 화면 밖이면 덜 자주 다시 그림. 가까이·망원이면 매 프레임, 마지막 밝기는 반드시 그림.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';

// LED canvas 대신 그린 횟수(clearRect = drawLed 한 번)만 세는 2D 문맥
// lastFills = 마지막으로 그린 점 72개의 색(밝기) — 마지막 밝기를 그렸는지 비교용
let draws = 0;
let fills = [];
let lastFills = [];
const ctx = new Proxy({}, {
  get: (_, k) => (k === 'canvas' ? { width: 208, height: 112 } : k === 'clearRect' ? () => { draws += 1; lastFills = fills; fills = []; } : () => {}),
  set: (_, k, v) => { if (k === 'fillStyle') fills.push(v); return true; },
});
const finished = () => (fills.length ? fills : lastFills).join('|');
let mod;
beforeAll(async () => {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  mod = await import('./avatars.js');
});
afterAll(() => { delete globalThis.document; });

describe('ledScreenFrac·ledRedrawMs', () => {
  it('LED 판 너비 ÷ 그 거리에서 화면 세로가 담는 길이', () => {
    // 세로 시야 90°: 거리 d에서 화면 높이 = 2d. 판 0.25 m, 배율 1
    expect(mod.ledScreenFrac(1, 90, 1)).toBeCloseTo(0.25 / 2, 6);
    expect(mod.ledScreenFrac(5, 90, 0.8)).toBeCloseTo((0.25 * 0.8) / 10, 6);
  });
  it('가까이 매 프레임, 중간 66 ms, 멀리·화면 밖 100 ms', () => {
    expect(mod.ledRedrawMs(0.2)).toBe(0);
    expect(mod.ledRedrawMs(0.067)).toBe(0);
    expect(mod.ledRedrawMs(0.05)).toBe(66);
    expect(mod.ledRedrawMs(0.01)).toBe(100);
    expect(mod.ledRedrawMs(0.2, false)).toBe(100);
  });
  it('망원(시야 0.5°)이면 멀어도 매 프레임', () => {
    expect(mod.ledRedrawMs(mod.ledScreenFrac(15, 0.5, 0.8))).toBe(0);
  });
});

function run(camera, z, x = 0) {
  const scene = new THREE.Scene();
  const avatars = mod.createAvatars(scene);
  const people = [{ id: 'a', x, y: 0, z, yaw: 0, pose: 'stand' }];
  let t = 0;
  const step = (frames, faces = []) => {
    for (let k = 0; k < frames; k++) {
      t += 1000 / 60;
      if (k % 6 === 0) avatars.applySnapshot({ ts_ms: t, people, faces: k === 0 ? faces : [] }, null, t);
      avatars.update(1 / 60, t / 1000, t - 200, t, { camera });
    }
  };
  step(120); // 나타나기
  draws = 0;
  step(60, [{ id: 'a', face_id: 3, t_ms: t }]); // 표정 1초(밝기가 계속 바뀌는 중)
  const during = draws;
  step(360); // 표정이 끝나고 쉬는 밝기로 멈출 때까지
  return { during, settled: draws };
}
function cam(fov = 60) {
  const c = new THREE.PerspectiveCamera(fov, 16 / 9, 0.1, 1000);
  c.position.set(0, 1.5, 0);
  c.lookAt(0, 1.5, -1);
  c.updateMatrixWorld();
  return c;
}

describe('createAvatars update(camera)', () => {
  it('카메라 없으면 예전처럼 바뀌는 프레임마다 그림', () => {
    const { during } = run(null, -20);
    expect(during).toBeGreaterThanOrEqual(55);
  });
  it('멀리(20 m) 있으면 표정 1초 동안 약 10번만 그림', () => {
    const { during } = run(cam(), -20);
    expect(during).toBeGreaterThanOrEqual(8);
    expect(during).toBeLessThanOrEqual(11);
  });
  it('가까이(1.5 m) 있으면 매 프레임 그림', () => {
    const { during } = run(cam(), -1.5);
    expect(during).toBeGreaterThanOrEqual(55);
  });
  it('같은 깊이면 화면 가운데와 가장자리에서 같은 간격(직선거리가 아니라 깊이로 잼)', () => {
    // 깊이 2.2 m: 판이 화면 높이의 약 7.9 %(0.067 이상 → 매 프레임). 옆으로 40°(가로 시야 안)면 직선거리 2.87 m라
    // 직선거리로 재면 약 6.0 %로 떨어져 66 ms가 됨 — 원근 투영에서 보이는 크기는 깊이로 정해지므로 같아야 함
    const depth = 2.2;
    const side = depth * Math.tan((40 * Math.PI) / 180);
    expect(mod.ledScreenFrac(depth, 60, 0.8)).toBeGreaterThan(0.067);
    expect(mod.ledScreenFrac(Math.hypot(depth, side), 60, 0.8)).toBeLessThan(0.067);
    const center = run(cam(), -depth).during;
    const edge = run(cam(), -depth, side).during;
    expect(center).toBeGreaterThanOrEqual(55);
    expect(edge).toBeGreaterThanOrEqual(55);
  });
  it('멀리 있어도 멈춘 뒤 마지막 밝기는 매 프레임 그릴 때와 같음', () => {
    const final = (camera) => {
      run(camera, -20);
      return finished();
    };
    const every = final(null);
    expect(final(cam())).toBe(every);
    expect(every).toContain('rgba(255,181,71,'); // 쉬는 밝기(켜진 점)가 있음
  });
});
