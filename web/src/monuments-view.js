// 달 탐사 조형물 그리기 (#233). 값·자리는 monuments.js. 가볍게: 단순한 모양을 조형물·재질마다 한 덩어리로 합치고,
// 새 그림자·반사·움직임 없음(그리기 약 10번, 삼각형 수천 개). ?monuments=0 이면 그리지 않음(fps 전후 비교).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { LM_DESCENT, MONUMENTS } from './monuments.js';

const UP = new THREE.Vector3(0, 1, 0);
function rod(a, b, r, seg = 6) {
  const va = new THREE.Vector3(...a);
  const dir = new THREE.Vector3(...b).sub(va);
  const g = new THREE.CylinderGeometry(r, r, dir.length(), seg, 1);
  return g.applyMatrix4(new THREE.Matrix4().compose(
    va.clone().addScaledVector(dir, 0.5), new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize()), new THREE.Vector3(1, 1, 1)));
}
const merge = (geoms) => mergeGeometries(geoms.map((g) => (g.index ? g.toNonIndexed() : g)), false);

/** 캔버스 그림 → 텍스처(브라우저에서만) */
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
/** 반사경 판: 어두운 테 안에 작은 프리즘 격자(모양 대략) */
const lrrrTex = () => canvasTex(128, 128, (g, w) => {
  g.fillStyle = '#7d7f84';
  g.fillRect(0, 0, w, w);
  for (let i = 0; i < 10; i++) for (let j = 0; j < 10; j++) {
    g.fillStyle = '#1b1d24';
    g.beginPath();
    g.arc(10 + i * 12, 10 + j * 12, 4.6, 0, Math.PI * 2);
    g.fill();
  }
});

/** 아폴로 11호 착륙선 하강단: 팔각기둥(4.2 m·두께 1.7 m, 바닥 1.5 m 위), 다리 넷(발판 끝 사이 9.4 m), 엔진 노즐 [확인 크기] */
function lmParts() {
  const { across, thick, clearance, footSpan } = LM_DESCENT;
  const R = across / 2;
  const body = new THREE.CylinderGeometry(R, R, thick, 8, 1).rotateY(Math.PI / 8).translate(0, clearance + thick / 2, 0);
  const metal = [];
  const foot = footSpan / 2 - 0.45; // 발판 가운데(발판 반지름 0.45 m 안쪽)
  for (let k = 0; k < 4; k++) {
    const a = Math.PI / 4 + (k * Math.PI) / 2;
    const c = Math.cos(a);
    const s = Math.sin(a);
    const top = [c * R * 0.92, clearance + thick * 0.8, s * R * 0.92];
    const pad = [c * foot, 0.25, s * foot];
    metal.push(rod(top, pad, 0.07), rod([c * R * 0.85, clearance, s * R * 0.85], [c * (foot - 0.6), 0.6, s * (foot - 0.6)], 0.04));
    metal.push(new THREE.CylinderGeometry(0.45, 0.38, 0.12, 12).translate(pad[0], 0.06, pad[2]));
  }
  // 앞 다리 사다리(다리와 같은 방향으로 내려가는 가로대 몇 개)
  const a0 = Math.PI / 4;
  const px = -Math.sin(a0);
  const pz = Math.cos(a0); // 다리 방향과 수평으로 직각
  for (let i = 1; i <= 6; i++) {
    const t = i / 7;
    const r = R * 0.92 + (foot - R * 0.92) * t;
    const x = Math.cos(a0) * r;
    const z = Math.sin(a0) * r;
    const y = clearance + thick * 0.8 + (0.25 - clearance - thick * 0.8) * t;
    metal.push(rod([x - 0.25 * px, y, z - 0.25 * pz], [x + 0.25 * px, y, z + 0.25 * pz], 0.015));
  }
  const nozzle = new THREE.CylinderGeometry(0.35, 0.75, 0.9, 16, 1, true).translate(0, clearance - 0.45, 0);
  return { gold: [body], metal, dark: [nozzle] };
}

function lrrrParts() {
  // 판(대략 0.46 m)을 지구 쪽(−z, 높이 약 20°)으로 기울임: 판의 법선 (0, sin 20°, −cos 20°)
  const tilt = Math.PI + (20 * Math.PI) / 180;
  const panel = new THREE.PlaneGeometry(0.46, 0.46).rotateX(tilt).translate(0, 0.42, 0);
  const back = new THREE.BoxGeometry(0.5, 0.5, 0.04).rotateX(tilt).translate(0, 0.42 - 0.025 * Math.sin(tilt - Math.PI), 0.025 * Math.cos(tilt - Math.PI));
  return {
    lrrr: [panel],
    metal: [back, rod([-0.18, 0, 0.1], [-0.18, 0.4, 0.05], 0.015), rod([0.18, 0, 0.1], [0.18, 0.4, 0.05], 0.015), rod([0, 0, -0.15], [0, 0.3, -0.05], 0.015)],
  };
}

function lunokhodParts() {
  // 욕조 모양 몸통 + 뒤로 열린 태양 전지 뚜껑 + 바퀴 8개(한쪽 4개) — 모양·크기 대략
  const tub = new THREE.CylinderGeometry(1.0, 0.75, 0.6, 12, 1).scale(1.15, 1, 0.8).translate(0, 0.95, 0);
  const lid = new THREE.CylinderGeometry(1.0, 1.0, 0.04, 12, 1).scale(1.15, 1, 0.8).rotateX(-1.1).translate(0, 1.55, 0.95);
  const wheels = [];
  for (const side of [-1, 1]) for (let i = 0; i < 4; i++) {
    wheels.push(new THREE.CylinderGeometry(0.25, 0.25, 0.16, 14).rotateZ(Math.PI / 2).translate(side * 0.95, 0.25, -0.9 + i * 0.6));
  }
  const metal = [rod([0.4, 1.25, -0.4], [0.55, 1.95, -0.55], 0.012), rod([-0.5, 1.25, -0.5], [-0.5, 1.6, -0.5], 0.03)];
  return { body: [tub], solar: [lid], dark: wheels, metal };
}

/** 조형물 id → 재질별 모양 목록. 기준점(0, 0, 0) 둘레로 radius 안에 들어감(monuments.test.js) */
export const PARTS = { 'a11-lm': lmParts, 'a11-lrrr': lrrrParts, 'lunokhod-1': lunokhodParts };

/** @param groundAt (x, z) → 땅 높이 */
export function createMonumentsView(scene, groundAt, { visible = true } = {}) {
  const group = new THREE.Group();
  group.visible = visible;
  scene.add(group);
  if (!visible) return { group, stats: () => ({ visible: false }) }; // 끄면 모양도 만들지 않음
  const mats = {
    gold: new THREE.MeshStandardMaterial({ color: 0xc89b3c, roughness: 0.35, metalness: 0.85 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xb4b7bd, roughness: 0.45, metalness: 0.7 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x3a3b40, roughness: 0.6, metalness: 0.5 }),
    body: new THREE.MeshStandardMaterial({ color: 0xa9adb3, roughness: 0.4, metalness: 0.75 }),
    solar: new THREE.MeshStandardMaterial({ color: 0x23304f, roughness: 0.3, metalness: 0.6, side: THREE.DoubleSide }),
    lrrr: new THREE.MeshStandardMaterial({ map: lrrrTex(), roughness: 0.4, metalness: 0.5 }),
  };
  let meshes = 0;
  for (const m of MONUMENTS) {
    const root = new THREE.Group();
    root.position.set(m.x, groundAt(m.x, m.z) - 0.03, m.z);
    root.rotation.y = m.yaw;
    for (const [mat, geoms] of Object.entries(PARTS[m.id]())) {
      root.add(new THREE.Mesh(merge(geoms), mats[mat]));
      meshes++;
    }
    group.add(root);
  }
  return { group, stats: () => ({ visible: true, meshes }) };
}
