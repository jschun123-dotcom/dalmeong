// 우주인 가볍게(#170 ①): 다 나타난 사람은 부위별 인스턴싱으로 한 번에, 나타나고 사라지는 동안은 사람마다 따로.
// 모습은 그대로여야 하므로 인스턴스 행렬 = 그 사람 부위의 세계 행렬, 인스턴스 수 = 사람 수 × 부위 수.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as THREE from 'three';

// LED 판 canvas: 시험 환경(node)에는 document가 없으므로 아무것도 하지 않는 2D 문맥으로
const ctx = new Proxy({}, { get: () => () => {} , set: () => true });
let createAvatars;
beforeAll(async () => {
  globalThis.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) };
  ({ createAvatars } = await import('./avatars.js'));
});
afterAll(() => { delete globalThis.document; });

const PER_SUIT = { leg: 2, boot: 2, torso: 1, pack: 1, arm: 2, helmet: 1, visor: 1 };
const person = (i) => ({ id: `p${i}`, x: i * 2, y: 0, z: -3, yaw: 0.3 * i, pose: 'stand' });

function setup(n) {
  const scene = new THREE.Scene();
  const avatars = createAvatars(scene);
  let t = 0;
  const step = (sec, people) => {
    for (let k = 0; k < sec * 60; k++) {
      t += 1000 / 60;
      if (k % 6 === 0) avatars.applySnapshot({ ts_ms: t, people, faces: [] }, null, t);
      avatars.update(1 / 60, t / 1000, t - 200, t);
    }
  };
  const inst = (key) => scene.getObjectByName(`suit-${key}`);
  const people = Array.from({ length: n }, (_, i) => person(i));
  return { scene, avatars, step, inst, people };
}

describe('우주인 인스턴싱', () => {
  it('다 나타난 3명: 부위마다 인스턴스 = 3 × 한 사람 몫, 사람마다 부위 메시는 숨김(LED 판만 따로)', () => {
    const { scene, step, inst, people } = setup(3);
    step(2.5, people); // 1.5초 나타나기 뒤
    for (const [key, n] of Object.entries(PER_SUIT)) {
      expect(inst(key).count).toBe(3 * n);
      expect(inst(key).visible).toBe(true);
    }
    let shown = 0;
    scene.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.visible && o.geometry.type !== 'PlaneGeometry') shown++; });
    expect(shown).toBe(0);
  });
  it('인스턴스 행렬 = 그 사람 헬멧의 세계 행렬(모습 그대로)', () => {
    const { scene, step, inst, people } = setup(2);
    step(2.5, people);
    const helmets = [];
    scene.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.geometry.type === 'SphereGeometry' && o.geometry.parameters.radius === 0.2) helmets.push(o); });
    expect(helmets).toHaveLength(2);
    const m = new THREE.Matrix4();
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    for (let i = 0; i < 2; i++) {
      inst('helmet').getMatrixAt(i, m);
      helmets[i].updateWorldMatrix(true, false);
      a.setFromMatrixPosition(m);
      b.setFromMatrixPosition(helmets[i].matrixWorld);
      expect(a.distanceTo(b)).toBeLessThan(1e-6);
    }
  });
  it('회전·배율·앉기·걷기: 모든 부위 인스턴스 행렬 16요소 = 그 부위의 세계 행렬(묶음 기준)', () => {
    // 묶음(측정용 군중처럼)을 돌리고 키우고 옮겨도 인스턴스 행렬은 묶음 기준이어야 함(Codex 검토 #248 ②)
    const scene = new THREE.Scene();
    const parent = new THREE.Group();
    parent.position.set(1, 0.5, -2);
    parent.rotation.set(0.1, 0.7, 0);
    parent.scale.setScalar(1.7);
    scene.add(parent);
    const avatars = createAvatars(parent);
    const at = (t) => [
      { id: 'sit', x: 0, y: 0, z: -3, yaw: 1.2, head: 0.5, pose: 'sit' }, // 앉기 + 몸·고개 돌림
      { id: 'walk', x: 2 + 0.9 * (t / 1000), y: 0, z: -4, yaw: -2.1, head: -0.3, pose: 'stand' }, // 걷는 중(0.9 m/s)
    ];
    let t = 0;
    for (let k = 0; k < 3 * 60; k++) {
      t += 1000 / 60;
      if (k % 6 === 0) avatars.applySnapshot({ ts_ms: t, people: at(t), faces: [] }, null, t);
      avatars.update(1 / 60, t / 1000, t - 200, t);
    }
    parent.updateWorldMatrix(true, true);
    const toParent = parent.matrixWorld.clone().invert();
    const m = new THREE.Matrix4();
    for (const key of Object.keys(PER_SUIT)) {
      const im = parent.getObjectByName(`suit-${key}`);
      expect(im.count).toBe(2 * PER_SUIT[key]);
      // 같은 부위(같은 모양) 메시들의 묶음 기준 행렬
      const want = [];
      parent.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.geometry === im.geometry) want.push(new THREE.Matrix4().multiplyMatrices(toParent, o.matrixWorld)); });
      expect(want).toHaveLength(2 * PER_SUIT[key]);
      for (let i = 0; i < im.count; i++) {
        im.getMatrixAt(i, m);
        const err = Math.min(...want.map((w) => Math.max(...w.elements.map((e, j) => Math.abs(e - m.elements[j])))));
        expect(err, `${key} ${i}`).toBeLessThan(1e-6);
      }
    }
  });
  it('나타나는 중(투명도 1 아래)인 사람은 따로 그림, 나가는 사람도 사라지는 동안은 따로', () => {
    const { scene, step, inst, people } = setup(2);
    step(0.5, people);
    expect(inst('torso').count).toBe(0);
    step(2, people);
    expect(inst('torso').count).toBe(2);
    step(0.5, people.slice(0, 1)); // 한 사람이 나감
    expect(inst('torso').count).toBe(1);
    let fading = 0;
    scene.traverse((o) => { if (o.isMesh && !o.isInstancedMesh && o.visible && o.geometry.type === 'BoxGeometry') fading++; });
    expect(fading).toBe(3); // 나가는 사람 1명의 장화 2 + 배낭 1
  });
});
