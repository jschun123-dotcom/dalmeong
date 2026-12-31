// 머물 자리 그리기 (#71, #168): 여러 가지 앉을 것(2인 그네·벤치·흔들의자·해먹·달 바위) + 빈자리의 은은한 빛(앉는 면 위와 발밑 둘레).
// 계산(배치·흔들림)은 seats.js. 가볍게(이슈 #168): 단순한 모양을 사물·재질마다 한 덩어리로 합쳐 그림(사물 하나에 1~3번 그리기),
// 새 그림자·반사 없음. 흔들리는 부분만 따로 묶어 매 프레임 각도 하나만 바꾼다.
// 빛은 따뜻한 색(화면의 '연출' 색과 같은 계열)으로 모두의 공통 숨(shared-breath.js, 10초)에 맞춰 아주 조금만 일렁인다(움직임 줄이기면 고정).
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SEAT, SEAT_KINDS, SEAT_OBJECTS, glowTarget, objectBaseY, objectYaw, stepGlow, swayAngle, swayFrame } from './seats.js';
import { breathWave } from './shared-breath.js';

const GLOW_COLOR = 0xf2c48d;
const GLOW_MAX = 0.85; // 빛의 최대 불투명도(가산 혼합)

function radialTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d');
  const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.45)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// ── 모양 조각(사물 기준 좌표: x 오른쪽, y 위, −z 앞) ──
const UP = new THREE.Vector3(0, 1, 0);
/** a→b 막대(원기둥) */
function rod(a, b, r) {
  const va = new THREE.Vector3(...a);
  const dir = new THREE.Vector3(...b).sub(va);
  const g = new THREE.CylinderGeometry(r, r, dir.length(), 6, 1);
  const m = new THREE.Matrix4().compose(
    va.clone().addScaledVector(dir, 0.5), new THREE.Quaternion().setFromUnitVectors(UP, dir.clone().normalize()), new THREE.Vector3(1, 1, 1));
  return g.applyMatrix4(m);
}
/** 가운데 (x, y, z)의 상자(rotX만큼 뒤로 기욺) */
function box(w, h, d, x, y, z, rotX = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rotX) g.rotateX(rotX);
  return g.translate(x, y, z);
}
/** 합치기: 인덱스 유무가 섞여도 되게 모두 인덱스 없는 것으로 */
function merge(geoms) {
  return mergeGeometries(geoms.map((g) => (g.index ? g.toNonIndexed() : g)), false);
}

/**
 * 사물 종류별 모양: { still: {재질: [조각]}, moving: {재질: [조각]} | null, pivotY, sign, seatY }
 * pivotY = 흔들리는 부분의 축 높이, sign = 앞으로 흔들 때 rotation.x 부호, seatY = 흔들리는 부분(없으면 사물) 기준 앉는 면 높이
 */
function kindShape(kind, h) {
  const sway = SEAT_KINDS[kind].sway;
  if (kind === 'swing') {
    // 2인 그네: 양쪽 A자 틀 위 가로대(높이 h + len)에 매단 앉는 판. 가로대를 축으로 앞뒤로
    const L = sway.len;
    const top = h + L;
    const metal = [];
    for (const sx of [-1.05, 1.05]) metal.push(rod([sx, 0, -0.75], [sx, top, 0], 0.04), rod([sx, 0, 0.75], [sx, top, 0], 0.04));
    metal.push(rod([-1.1, top, 0], [1.1, top, 0], 0.045));
    const moving = {
      wood: [box(1.5, 0.06, 0.46, 0, -L - 0.03, 0), box(1.5, 0.42, 0.05, 0, -L + 0.2, 0.22, 0.18)],
      rope: [-0.72, 0.72].flatMap((x) => [rod([x, -L, -0.18], [x, 0, 0], 0.012), rod([x, -L, 0.2], [x, 0, 0], 0.012)]),
    };
    return { still: { metal }, moving, ...swayFrame(kind, h) }; // pivotY = top, seatY = −L
  }
  if (kind === 'bench') {
    return {
      still: { wood: [box(2.3, 0.07, 0.44, 0, h - 0.035, 0), ...[-0.95, 0.95].map((x) => box(0.08, h - 0.07, 0.38, x, (h - 0.07) / 2, 0))] },
      moving: null, ...swayFrame(kind, h),
    };
  }
  if (kind === 'rocking') {
    // 흔들의자: 바닥에 닿는 두 활 모양 다리(반지름 R) 위에 앉는 면·등받이. 바닥 접점을 축으로 앞뒤로 기욺
    const R = 0.9;
    const arc = 0.9;
    const rockers = [-0.22, 0.22].map((x) => {
      const g = new THREE.TorusGeometry(R, 0.022, 5, 18, arc);
      g.rotateZ(-Math.PI / 2 - arc / 2); // 호의 가운데가 맨 아래
      g.rotateY(Math.PI / 2); // 앞뒤(z) 방향으로 세움
      return g.translate(x, R, 0);
    });
    const foot = (z) => R - Math.sqrt(R * R - z * z);
    const legs = [-0.22, 0.22].flatMap((x) => [-0.2, 0.2].map((z) => rod([x, foot(z), z], [x, h - 0.04, z], 0.018)));
    const moving = {
      wood: [...rockers, ...legs, box(0.52, 0.05, 0.5, 0, h - 0.025, 0), box(0.52, 0.6, 0.05, 0, h + 0.3, 0.27, 0.22)],
    };
    return { still: {}, moving, ...swayFrame(kind, h) }; // 바닥 접점(0)을 축으로, 앉는 면 h
  }
  if (kind === 'hammock') {
    // 해먹: 양쪽 기둥(옆 ±1.45 m) 사이에 늘어진 천. 매단 선(높이 h + len)을 축으로 앞뒤로 흔들림, 가운데가 앉는 면 높이
    const L = sway.len;
    const top = h + L;
    const bed = new THREE.PlaneGeometry(2.6, 0.72, 16, 1);
    bed.rotateX(-Math.PI / 2);
    const pos = bed.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) / 1.3;
      pos.setY(i, -L * (1 - x * x)); // 가운데가 L만큼 처짐
    }
    bed.computeVertexNormals();
    return {
      still: {
        metal: [-1.45, 1.45].map((x) => rod([x, 0, 0], [x, top + 0.12, 0], 0.045)),
        rope: [-1, 1].map((s) => rod([s * 1.45, top + 0.05, 0], [s * 1.3, top, 0], 0.012)),
      },
      moving: { fabric: [bed] },
      ...swayFrame(kind, h),
    };
  }
  // rock: 다듬지 않은 낮은 바위(위가 앉는 면 높이, 아래는 땅에 조금 묻힘). 울퉁불퉁함은 꼭짓점 위치로 정해진 값(재현 가능)
  const g = new THREE.IcosahedronGeometry(0.5, 1);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const k = 0.88 + 0.2 * (Math.sin(p.getX(i) * 12.9 + p.getZ(i) * 78.2) * 0.5 + 0.5);
    p.setXYZ(i, p.getX(i) * k * 1.25, p.getY(i), p.getZ(i) * k);
  }
  g.scale(1, (h + 0.1) / 1, 1).translate(0, -0.1 + (h + 0.1) / 2, 0); // 높이 1 → h + 0.1, 아래 0.1 m 묻힘
  g.computeVertexNormals();
  return { still: { stone: [g] }, moving: null, ...swayFrame(kind, h) };
}

/**
 * @param seats seatLayout()
 * @param groundAt (x, z) → 땅 높이
 */
export function createSeatView(scene, seats, groundAt) {
  const group = new THREE.Group();
  scene.add(group);
  const mats = {
    wood: new THREE.MeshStandardMaterial({ color: 0x8c7a66, roughness: 0.85, metalness: 0.02 }),
    metal: new THREE.MeshStandardMaterial({ color: 0x9da1a8, roughness: 0.5, metalness: 0.6 }),
    rope: new THREE.MeshStandardMaterial({ color: 0xcfc3a8, roughness: 0.95 }),
    fabric: new THREE.MeshStandardMaterial({ color: 0xb48c6e, roughness: 0.95, side: THREE.DoubleSide }),
    stone: new THREE.MeshStandardMaterial({ color: 0x8f8a82, roughness: 0.95, flatShading: true }),
  };
  // 종류마다 모양을 한 번만 만들고(재질별로 합침) 같은 종류 사물끼리 나눠 씀
  const shapes = {};
  const shapeOf = (kind) => {
    if (shapes[kind]) return shapes[kind];
    const sh = kindShape(kind, SEAT.height);
    const mergeAll = (parts) => parts && Object.entries(parts).filter(([, gs]) => gs.length).map(([mat, gs]) => [mats[mat], merge(gs)]);
    return (shapes[kind] = { ...sh, still: mergeAll(sh.still), moving: mergeAll(sh.moving) });
  };
  const addParts = (parent, parts) => { for (const [mat, geo] of parts) parent.add(new THREE.Mesh(geo, mat)); };

  const objects = SEAT_OBJECTS.map((o) => {
    const sh = shapeOf(o.kind);
    const root = new THREE.Group();
    root.position.set(o.x, objectBaseY(o, groundAt), o.z); // 조금 묻혀 땅에 놓인 느낌(앉은 사람도 같은 높이 — seats.js seatLift)
    root.rotation.y = objectYaw(o);
    addParts(root, sh.still);
    let mover = null;
    if (sh.moving) {
      mover = new THREE.Group();
      mover.position.y = sh.pivotY;
      addParts(mover, sh.moving);
      root.add(mover);
    }
    group.add(root);
    return { o, root, mover, sh };
  });
  const byId = new Map(objects.map((it) => [it.o.id, it]));

  const haloGeo = new THREE.PlaneGeometry(3.2, 3.2); // 발밑 둘레(멀리서 보이는 빛)
  const topGeo = new THREE.CircleGeometry(0.22, 24); // 앉는 면
  const glowTex = radialTexture();
  const items = seats.map((s) => {
    const y = groundAt(s.x, s.z);
    const mat = new THREE.MeshBasicMaterial({
      map: glowTex, color: GLOW_COLOR, transparent: true, opacity: 0,
      blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const halo = new THREE.Mesh(haloGeo, mat);
    halo.rotation.x = -Math.PI / 2;
    halo.position.set(s.x, y + 0.04, s.z);
    halo.renderOrder = 1;
    group.add(halo);
    // 앉는 면 빛은 사물에 붙임(그네·해먹·흔들의자는 함께 흔들림). 사물 안 옆 위치 = SEAT_KINDS의 seats 순서
    const ob = byId.get(s.obj);
    const lx = SEAT_KINDS[s.kind].seats[seats.filter((q) => q.obj === s.obj).indexOf(s)];
    const top = new THREE.Mesh(topGeo, mat);
    top.rotation.x = -Math.PI / 2;
    top.position.set(lx, ob.sh.seatY + 0.012, 0);
    top.renderOrder = 1;
    (ob.mover ?? ob.root).add(top);
    return { s, mat, glows: [halo, top], level: SEAT.idleGlow, y };
  });

  return {
    /**
     * 매 프레임. me = {x, z}(내 위치), taken = 다른 사람이 앉은 번호(Set), mySeat = 내가 앉은 번호|null,
     * tSec = 모두 같은 서버 시계(초, 흔들림 위상). 움직임 줄이기면 흔들리지 않음.
     */
    update(dt, breathSec, me, taken, mySeat, reduced, tSec = 0) {
      const pulse = reduced ? 1 : 0.88 + 0.12 * breathWave(breathSec);
      for (const it of items) {
        const occupied = taken.has(it.s.seat) || mySeat === it.s.seat;
        it.level = stepGlow(it.level, glowTarget(it.s, me.x, me.z, occupied), dt);
        it.mat.opacity = it.level * GLOW_MAX * pulse;
        for (const g of it.glows) g.visible = it.mat.opacity > 0.002;
      }
      for (const ob of objects) if (ob.mover) ob.mover.rotation.x = reduced ? 0 : ob.sh.sign * swayAngle(ob.o, tSec);
    },
    stats: () => items.map((it) => Number(it.level.toFixed(2))),
    /** 사물 수·그리기 수(fps 전후 비교용) */
    drawCount: () => { let n = 0; group.traverse((m) => { if (m.isMesh) n++; }); return n; },
  };
}
