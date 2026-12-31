// 다른 사람 아바타: 우주복 + 헬멧 LED 표정 (결정 005·008·011).
//   - 위치: 스냅샷 보간(room-sync.js) 위에 한 번 더 부드럽게 따라감 → 느긋한 움직임
//   - 숨쉬기: 가슴·어깨가 10초 주기로 아주 살짝, LED도 은은하게 밝아졌다 어두워짐. 모두가 같은 시계(서버 시각)로
//     같은 위상(결정 017 Q76, shared-breath.js) — 앉은 사람끼리 같이 숨 쉬는 것처럼 보이게
//   - 바이저: 금빛 코팅에 하늘(은하수 큐브맵)이 비침. LED는 그 위에 더하기 합성
//   - 들어오고 나갈 때 1.5초에 걸쳐 나타나고 사라짐(갑작스러운 변화 없음)
//   - 가볍게(#170): 다 나타난 사람(투명도 1)은 부위별 인스턴싱 — 모든 사람의 다리·몸통·헬멧…을 부위마다 한 번에 그림
//     (14명 그리기 호출 약 150 → 약 25). 관절 계산·재질·모양은 그대로, 나타나고 사라지는 동안만 사람마다 따로 그림. LED 판은 사람마다
import * as THREE from 'three';
import { breathWave } from './shared-breath.js';
import { createInterp } from './room-sync.js';
import { createFaceQueue, movedSince, pushFace, tickFace } from './face-queue.js';
import { createLedPlayer, drawLed, heldFaceToShow } from './led-faces.js';
import { followFactor } from './look.js';
import { createGait, gaitPose, stepGait } from './gait.js';
import { AVATAR_SCALE } from './avatar-scale.js';
import { SIT_BASE, swaySeatNext } from './seats.js';
import { HEAD_TURN } from './head-turn.js';
import { othersJet } from './jet.js';

// #381 화면에서 작게 보이는 사람의 LED는 덜 자주 다시 그림(canvas 그리기 + 텍스처 올리기가 사람마다 매 프레임이면 무거움).
// 크기 = LED 판 너비가 화면 높이에서 차지하는 비율(1280×720 창에서 0.067 ≈ 48 px). 밝기 상태(led.update)는 매 프레임 그대로 계산하고
// 그림만 늦게 따라감 — 마지막 값은 반드시 그림. 망원(시야가 좁음)이면 커 보여 매 프레임
const LED_PANEL_W = 0.25; // GEO.led 너비(m, 몸 배율 1)
export const LED_REDRAW = [
  { frac: 0.067, ms: 0 }, // 가까이(약 48 px 이상): 매 프레임
  { frac: 0.033, ms: 66 }, // 중간(약 24~48 px): 초당 약 15번
  { frac: 0, ms: 100 }, // 멀리·화면 밖: 초당 약 10번
];
/** LED 판이 화면 높이에서 차지하는 비율(카메라 좌표 깊이 m, 세로 시야각 도, 몸 배율) */
export function ledScreenFrac(depth, fovDeg, scale = 1) {
  const view = 2 * Math.max(depth, 1e-3) * Math.tan((fovDeg * Math.PI) / 360);
  return (LED_PANEL_W * scale) / view;
}
/** 다시 그리는 최소 간격(ms): 화면 밖이면 가장 긴 간격 */
export function ledRedrawMs(frac, onScreen = true) {
  if (!onScreen) return LED_REDRAW[LED_REDRAW.length - 1].ms;
  return LED_REDRAW.find((r) => frac >= r.frac).ms;
}
const _frustum = new THREE.Frustum();
const _projView = new THREE.Matrix4();
const _ledPos = new THREE.Vector3();

const FOLLOW_TAU = 0.3; // 보간 위치를 따라가는 시간 상수(초)
const FADE_SEC = 1.5;
const HIP_Y = 0.66; // 엉덩이 관절 높이(다리 캡슐 위쪽 끝 근처)
// 앉기(#71): 다리를 앞으로, 엉덩이를 벤치 높이로, 0.8초에 걸쳐. drop은 배율 1 몸 좌표 → 몸 배율이 곱해져 SEAT.height와 맞음
const SIT = { legs: 1.35, arms: 0.45, drop: HIP_Y - SIT_BASE.seatHeight, sec: 0.8 };

const suitMat = new THREE.MeshStandardMaterial({ color: 0xe8e6df, roughness: 0.75, metalness: 0 });
const darkMat = new THREE.MeshStandardMaterial({ color: 0x5a5f69, roughness: 0.8, metalness: 0.1 });
const visorMat = new THREE.MeshStandardMaterial({ color: 0xb8913e, roughness: 0.12, metalness: 1, envMapIntensity: 0.9 });

// 바이저의 해 반사(사람 확인 11/20): 앞 풍경 큐브(실제 장면, 해 원반 포함)가 비칠 때는 빛(DirectionalLight)의 하이라이트를 끔 →
// 해는 큐브 안의 실제 해 자리에서만, 실제로 반사될 각도일 때만 비친다(겹쳐 두 번 비치지 않음). 하늘만 비칠 때는 빛 하이라이트가 해 반사.
const visorDirectSpec = { value: 1 };
/** 바이저 빛 하이라이트 세기: 실제 장면 큐브가 비치면 0, 아니면 1 */
export function visorDirectSpecular(sceneCaptured) {
  return sceneCaptured ? 0 : 1;
}
export function setVisorSceneCaptured(captured) {
  visorDirectSpec.value = visorDirectSpecular(captured);
}
function withVisorSpec(mat) {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.visorDirectSpec = visorDirectSpec;
    shader.fragmentShader = `uniform float visorDirectSpec;\n${shader.fragmentShader}`
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\n  reflectedLight.directSpecular *= visorDirectSpec;');
  };
  mat.customProgramCacheKey = () => 'visor-direct-spec';
  return mat;
}

// 모양은 모두 같으므로 한 벌만 만들어 함께 씀(사람마다 따로 만들지 않음, 지우지도 않음)
const GEO = {
  leg: new THREE.CapsuleGeometry(0.1, 0.5, 6, 16),
  boot: new THREE.BoxGeometry(0.16, 0.1, 0.26),
  torso: new THREE.CapsuleGeometry(0.22, 0.32, 6, 16),
  pack: new THREE.BoxGeometry(0.36, 0.44, 0.17),
  arm: new THREE.CapsuleGeometry(0.075, 0.42, 6, 16),
  helmet: new THREE.SphereGeometry(0.2, 32, 20),
  // 바이저: 헬멧 앞쪽 약 반구 조각
  visor: new THREE.SphereGeometry(0.205, 32, 16, Math.PI * 1.12, Math.PI * 0.76, Math.PI * 0.27, Math.PI * 0.42),
  led: new THREE.PlaneGeometry(0.25, 0.135),
};
/** 부위 → 재질 종류(인스턴싱 때 부위마다 한 덩어리) */
const PART_MAT = { leg: 'suit', boot: 'dark', torso: 'suit', pack: 'suit', arm: 'suit', helmet: 'suit', visor: 'visor' };

function buildSuit() {
  const group = new THREE.Group(); // 앞 = −z (카메라와 같은 기준이라 yaw를 그대로 씀)
  group.scale.setScalar(AVATAR_SCALE); // 몸 전체(LED 판 포함) 배율. 아래 숫자는 배율 1 기준(avatar-scale.js)
  const own = (m) => m.clone(); // 사람마다 투명도를 따로 바꾸려고 재질을 복제
  const mats = { suit: own(suitMat), dark: own(darkMat), visor: withVisorSpec(own(visorMat)) };
  const parts = []; // [{ key, mesh }] — 인스턴싱 때 이 메시의 세계 행렬을 그대로 씀
  const part = (key) => {
    const mesh = new THREE.Mesh(GEO[key], mats[PART_MAT[key]]);
    parts.push({ key, mesh });
    return mesh;
  };
  const body = new THREE.Group(); // 걸음마다 통통 뜨는 몸 전체(#69)
  group.add(body);
  const legs = [];
  for (const side of [-1, 1]) {
    const hip = new THREE.Group(); // 엉덩이 관절: 여기를 돌려 다리를 앞뒤로
    hip.position.set(side * 0.11, HIP_Y, 0);
    body.add(hip);
    const leg = part('leg');
    leg.position.set(0, 0.38 - HIP_Y, 0);
    hip.add(leg);
    const boot = part('boot');
    boot.position.set(0, 0.05 - HIP_Y, -0.03);
    hip.add(boot);
    legs.push(hip);
  }
  const chest = new THREE.Group(); // 숨쉬기로 커졌다 작아지는 부분(몸통·팔·가방·헬멧)
  chest.position.y = 0.82;
  body.add(chest);
  const torso = part('torso');
  torso.position.y = 0.24;
  chest.add(torso);
  const pack = part('pack');
  pack.position.set(0, 0.3, 0.26);
  chest.add(pack);
  const shoulders = new THREE.Group(); // 어깨: 숨 쉴 때 살짝 올라감
  shoulders.position.y = 0.42;
  chest.add(shoulders);
  const arms = [];
  for (const side of [-1, 1]) {
    const joint = new THREE.Group(); // 어깨 관절
    joint.position.set(side * 0.28, 0.01, 0);
    joint.rotation.z = side * 0.12;
    shoulders.add(joint);
    const arm = part('arm');
    arm.position.set(0, -0.21, 0);
    joint.add(arm);
    arms.push(joint);
  }
  const head = new THREE.Group();
  head.position.y = 0.72;
  chest.add(head);
  head.add(part('helmet'));
  head.add(part('visor'));
  // LED 판: 바이저 바로 앞, 12×6 점 격자 canvas
  const canvas = document.createElement('canvas');
  canvas.width = 208;
  canvas.height = 112;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const ledMat = new THREE.MeshBasicMaterial({
    map: tex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
  });
  const led = new THREE.Mesh(GEO.led, ledMat);
  led.position.set(0, 0, -0.21);
  led.rotation.y = Math.PI; // 평면의 앞면을 −z 쪽(바깥)으로
  led.renderOrder = 2;
  head.add(led);
  return { group, body, legs, arms, chest, shoulders, head, mats, parts, ledMat, ledCtx: canvas.getContext('2d'), tex };
}

/** 걷는 모션을 관절에 넣음(gait.js). 다리·팔 x축 = 앞뒤(아래로 늘어진 다리를 +각도로 돌리면 발이 −z = 앞으로) */
function pose(suit, gait, speed, grounded, dt) {
  stepGait(gait, speed, grounded, dt);
  const p = gaitPose(gait);
  for (let i = 0; i < 2; i++) {
    const side = i === 0 ? -1 : 1;
    suit.legs[i].rotation.x = p.legs[i];
    suit.arms[i].rotation.x = p.arms[i];
    suit.arms[i].rotation.z = side * (0.12 + p.armOut);
  }
  suit.body.position.y = p.bob;
}

/** 앉은 정도 k(0 서 있음 ~ 1 앉음)를 걷는 자세 위에 섞음 */
function sitPose(suit, k) {
  if (k <= 0) return;
  for (let i = 0; i < 2; i++) {
    suit.legs[i].rotation.x += (SIT.legs - suit.legs[i].rotation.x) * k;
    suit.arms[i].rotation.x += (SIT.arms - suit.arms[i].rotation.x) * k;
  }
  suit.body.position.y -= SIT.drop * k;
}
/** 앉은 정도를 목표 쪽으로 천천히(0.8초, 시작·끝 부드럽게는 sitPose 쪽 smoothstep) */
export function stepSit(cur, target, dt) {
  const step = Math.max(0, dt) / SIT.sec;
  return cur < target ? Math.min(target, cur + step) : Math.max(target, cur - step);
}
const ease = (k) => k * k * (3 - 2 * k);

/** 숨쉬기 한 프레임(가슴·어깨·LED 밝기). breathSec = 공통 숨 시계(shared-breath.js). 돌려주는 값 = 숨 단계 −1~1 */
function breathe(suit, breathSec, reduced, alpha) {
  const b = breathWave(breathSec);
  const amp = reduced ? 0 : 1;
  suit.chest.scale.set(1 + 0.01 * b * amp, 1 + 0.012 * b * amp, 1 + 0.018 * b * amp);
  suit.shoulders.position.y = 0.42 + 0.008 * b * amp;
  suit.ledMat.opacity = (0.85 + 0.15 * b) * alpha; // LED 숨쉬기(움직임 줄이기여도 밝기는 은은하게 유지)
  return b;
}
function useEnv(suit, envMap) {
  useEnvOn(suit.mats.visor, envMap);
}
function useEnvOn(visor, envMap) {
  if (envMap && visor.envMap !== envMap) {
    visor.envMap = envMap;
    visor.needsUpdate = true;
  }
}

// ── 인스턴싱(#170 ①): 부위마다 InstancedMesh 하나. 한 사람 몫 = 다리·장화·팔 2개씩, 나머지 1개씩 ──
export const SUIT_INSTANCE_CAP = 32; // room 정원 30명 + 여유. 넘으면 넘은 사람은 따로 그림
const PER_SUIT = { leg: 2, boot: 2, torso: 1, pack: 1, arm: 2, helmet: 1, visor: 1 };

/** parent에 부위별 InstancedMesh를 붙인다. 매 프레임 begin() → 다 나타난 사람마다 add(suit) → end() */
function createSuitInstances(parent, cap = SUIT_INSTANCE_CAP) {
  const mats = { suit: suitMat.clone(), dark: darkMat.clone(), visor: withVisorSpec(visorMat.clone()) };
  const meshes = {};
  const used = {};
  for (const [key, n] of Object.entries(PER_SUIT)) {
    const m = new THREE.InstancedMesh(GEO[key], mats[PART_MAT[key]], cap * n);
    m.name = `suit-${key}`;
    m.count = 0;
    m.visible = false;
    parent.add(m);
    meshes[key] = m;
  }
  const toParent = new THREE.Matrix4();
  const mtx = new THREE.Matrix4();
  let people = 0;
  return {
    mats,
    begin() {
      people = 0;
      for (const k in meshes) used[k] = 0;
      parent.updateWorldMatrix(true, false);
      toParent.copy(parent.matrixWorld).invert(); // 인스턴스 행렬은 parent 기준(측정용 군중 그룹 등)
    },
    /** 자리가 있으면 이 사람의 부위 행렬을 넣고 true */
    add(suit) {
      if (people >= cap) return false;
      people++;
      suit.group.updateMatrixWorld(true);
      for (const { key, mesh } of suit.parts) meshes[key].setMatrixAt(used[key]++, mtx.multiplyMatrices(toParent, mesh.matrixWorld));
      return true;
    },
    end() {
      for (const k in meshes) {
        const m = meshes[k];
        m.count = used[k];
        m.visible = used[k] > 0;
        if (used[k] > 0) {
          m.instanceMatrix.needsUpdate = true;
          m.computeBoundingSphere(); // 화면 밖이면 통째로 건너뜀
        }
      }
    },
  };
}
/** 사람마다 따로 그리는 부위 보이기(인스턴싱으로 그릴 때는 숨김, LED 판은 늘 사람마다) */
function showParts(p, on) {
  if (p.partsShown === on) return;
  p.partsShown = on;
  for (const { mesh } of p.suit.parts) mesh.visible = on;
}

/**
 * 내 우주복(3인칭에서 보임). 위치·방향은 걷기에서 그대로, 표정 LED는 바깥에서 받은 값(room.js의 내 표정 재생기)을 그림.
 */
export function createSelfSuit(scene) {
  const suit = buildSuit();
  scene.add(suit.group);
  drawLed(suit.ledCtx, createLedPlayer(1).values); // 처음엔 평온 표정의 쉬는 밝기
  suit.tex.needsUpdate = true;
  const gait = createGait();
  return {
    group: suit.group,
    update({ x, y, z, yaw, head = 0 }, breathSec, { reduced = false, envMap = null, ledValues = null, ledColor, visible = true, dt = 0, speed = 0, grounded = true, sit = 0 } = {}) {
      suit.group.visible = visible;
      pose(suit, gait, speed, grounded, dt);
      sitPose(suit, ease(sit)); // sit: room.js가 0.8초에 걸쳐 0↔1로 옮긴 값
      suit.group.position.set(x, y, z);
      suit.group.rotation.y = yaw;
      suit.head.rotation.y = head; // 고개(몸 기준, head-turn.js): 시선을 먼저 따라감
      breathe(suit, breathSec, reduced, 1);
      if (ledValues) {
        drawLed(suit.ledCtx, ledValues, { color: ledColor }); // #182: 듣는 채널 색(계약 21절)
        suit.tex.needsUpdate = true;
      }
      useEnv(suit, envMap);
    },
  };
}

/**
 * seatSway(seat, serverMs, {reduced, yaw}) → {dx, dy, dz}: 앉은 자리의 흔들림(#168, 움직임 줄이기면 없음)과 경사 올림(seats.js seatLift). 앉은 정도(sit)만큼 더함
 */
export function createAvatars(scene, { groundHeight = () => 0, seatSway = () => null, ledColor = () => undefined } = {}) {
  const people = new Map();
  const inst = createSuitInstances(scene);

  function add(id) {
    const suit = buildSuit();
    const p = {
      id, suit, gait: createGait(), interp: createInterp(), faces: createFaceQueue(), led: createLedPlayer(1),
      shown: null, alpha: 0, leaving: false, startNow: null,
    };
    drawLed(suit.ledCtx, p.led.values);
    suit.tex.needsUpdate = true;
    setAlpha(p, 0);
    scene.add(suit.group);
    people.set(id, p);
    return p;
  }
  function setAlpha(p, a) {
    const { mats, ledMat } = p.suit;
    for (const m of Object.values(mats)) {
      if (m.transparent !== a < 1) {
        m.transparent = a < 1;
        m.needsUpdate = true;
      }
      m.opacity = a;
    }
    ledMat.opacity = a;
  }
  function remove(p) {
    scene.remove(p.suit.group);
    Object.values(p.suit.mats).forEach((m) => m.dispose());
    p.suit.ledMat.dispose();
    p.suit.tex.dispose();
    people.delete(p.id);
  }

  return {
    get count() {
      return people.size;
    },
    /** 분사 중인(jet 표시) 다른 사람의 발 자리·몸 방향(가스용, #157) */
    jetSources(out = []) {
      for (const [id, p] of people) {
        if (p.jet) out.push({ id, x: p.suit.group.position.x, y: p.suit.group.position.y, z: p.suit.group.position.z, yaw: p.suit.group.rotation.y });
      }
      return out;
    },
    /** 스냅샷 반영. myId는 그리지 않음(내 표정은 화면 아래 내 바이저로) */
    applySnapshot(snap, myId, nowMs) {
      const seen = new Set();
      for (const s of snap.people) {
        if (s.id === myId) continue;
        seen.add(s.id);
        const isNew = !people.has(s.id);
        const p = people.get(s.id) ?? add(s.id);
        p.leaving = false;
        // 계약 22절: 처음 보이는 사람이 '잠'을 유지 중이면(hold) 바로 잠 표정 — 나중에 들어와도 보임.
        // 이미 보던 사람은 faces[]·움직임으로 화면이 따라가므로 건드리지 않음(깸과 엇갈려 다시 잠들지 않게)
        const held = heldFaceToShow(isNew, s.hold);
        if (held !== null && pushFace(p.faces, held, nowMs) !== null) p.startNow = held;
        p.interp.push(snap.ts_ms, s);
        p.sitTarget = s.pose === 'sit' ? 1 : 0; // #71: 앉은 사람은 천천히 앉는 자세로
        const color = ledColor(s.ch); // #182: 같은 채널 = 같은 LED 색(계약 21절, ch 없으면 기본 색)
        if (color !== p.ledColor) {
          p.ledColor = color;
          drawLed(p.suit.ledCtx, p.led.values, { color });
          p.suit.tex.needsUpdate = true;
        }
        p.seatNo = swaySeatNext(p.seatNo ?? null, s.pose, s.seat, p.sit ?? 0); // #168: 일어서는 동안만 앉았던 자리, 바닥 앉기·다 일어서면 없음(Codex b0bf593 ①)
      }
      for (const p of people.values()) if (!seen.has(p.id)) p.leaving = true;
      for (const f of snap.faces ?? []) {
        const p = people.get(f.id);
        if (!p || f.id === myId) continue;
        if (pushFace(p.faces, f.face_id, nowMs) !== null) p.startNow = f.face_id; // 바로 바뀜 → 다음 update에서 재생
      }
    },
    /**
     * 매 프레임. renderServerMs = 그릴 서버 시각(지금 − 보간 지연). 표정이 새로 시작되면 onFace({id, faceId}).
     */
    update(dt, breathSec, renderServerMs, nowMs, { reduced = false, envMap = null, onFace = () => {}, camera = null } = {}) {
      // #381 카메라가 없으면(시험·벤치) 예전처럼 매 프레임
      if (camera) {
        _frustum.setFromProjectionMatrix(_projView.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      }
      const ledWait = (suit) => {
        if (!camera) return 0;
        suit.head.getWorldPosition(_ledPos);
        const onScreen = _frustum.containsPoint(_ledPos);
        // 화면 크기는 카메라까지 직선거리가 아니라 카메라 좌표의 깊이로(원근 투영은 깊이로 나눔 — 화면 가장자리여도 같은 깊이면 같은 크기)
        const depth = -_ledPos.applyMatrix4(camera.matrixWorldInverse).z;
        return ledRedrawMs(ledScreenFrac(depth, camera.fov, AVATAR_SCALE), onScreen);
      };
      inst.begin();
      useEnvOn(inst.mats.visor, envMap);
      for (const p of [...people.values()]) {
        const { suit } = p;
        // 나타나기·사라지기
        const targetA = p.leaving ? 0 : 1;
        if (p.alpha !== targetA) {
          p.alpha = targetA > p.alpha ? Math.min(1, p.alpha + dt / FADE_SEC) : Math.max(0, p.alpha - dt / FADE_SEC);
          setAlpha(p, p.alpha);
          if (p.leaving && p.alpha === 0) {
            remove(p);
            continue;
          }
        }
        // 위치: 보간값을 한 번 더 부드럽게 따라감(처음엔 바로 그 자리)
        const s = p.interp.sample(renderServerMs);
        if (s) {
          if (!p.shown) p.shown = { ...s };
          const k = followFactor(dt, reduced ? 0 : FOLLOW_TAU);
          const px = p.shown.x;
          const pz = p.shown.z;
          p.shown.x += (s.x - p.shown.x) * k;
          p.shown.z += (s.z - p.shown.z) * k;
          // 걷는 모션: 화면에서 실제로 움직인 속도로. y(땅 위 높이)가 있으면 점프 중
          const moved = dt > 0 ? Math.hypot(p.shown.x - px, p.shown.z - pz) / dt : 0;
          pose(suit, p.gait, moved, s.y < 0.02, dt);
          p.sit = stepSit(p.sit ?? 0, p.sitTarget ?? 0, dt);
          sitPose(suit, ease(p.sit));
          p.shown.yaw += Math.atan2(Math.sin(s.yaw - p.shown.yaw), Math.cos(s.yaw - p.shown.yaw)) * k;
          // 고개(계약 19절 head, 없으면 0): 몸보다 조금 빠르게 따라감
          p.shown.head = (p.shown.head ?? 0) + ((s.head ?? 0) - (p.shown.head ?? 0)) * followFactor(dt, reduced ? 0 : HEAD_TURN.headTau);
          suit.group.position.set(p.shown.x, groundHeight(p.shown.x, p.shown.z, p.shown.yaw) + s.y, p.shown.z);
          const sw = p.sit > 0 && Number.isInteger(p.seatNo) ? seatSway(p.seatNo, renderServerMs, { reduced, yaw: p.shown.yaw }) : null;
          if (sw) suit.group.position.add({ x: sw.dx * p.sit, y: sw.dy * p.sit, z: sw.dz * p.sit }); // #168 그네에 같이 흔들림
          // 분사 둥실(#157): 그 사람이 보낸 분사 표시(계약 23절 jet, 없으면 분사 아님) — 낮은 높이·짧은 분사도
          p.jet = othersJet(s, p.alpha);
          suit.group.rotation.y = p.shown.yaw;
          suit.head.rotation.y = p.shown.head;
        }
        breathe(suit, breathSec, reduced, p.alpha);
        // 표정
        const next = p.startNow ?? tickFace(p.faces, nowMs);
        p.startNow = null;
        if (next !== null) {
          p.led.play(next, nowMs, reduced);
          onFace({ id: p.id, faceId: next });
        }
        // '잠' 유지: 그 사람이 움직이면 깸(스냅샷 위치, face-queue.js movedSince)
        if (p.led.holding === null || !p.shown) p.sleepAt = null;
        else if (!p.sleepAt) p.sleepAt = { x: p.shown.x, z: p.shown.z };
        else if (movedSince(p.sleepAt, p.shown.x, p.shown.z)) {
          p.led.wake(nowMs);
          p.sleepAt = null;
        }
        if (p.led.update(nowMs)) p.ledStale = true;
        if (p.ledStale && nowMs - (p.ledDrawnAt ?? -Infinity) >= ledWait(suit)) {
          drawLed(suit.ledCtx, p.led.values, { color: p.ledColor });
          suit.tex.needsUpdate = true;
          p.ledStale = false;
          p.ledDrawnAt = nowMs;
        }
        useEnv(suit, envMap);
        // 다 나타난 사람은 인스턴싱으로(모습 그대로), 나타나고 사라지는 동안은 따로(투명도가 사람마다 달라서)
        showParts(p, !(p.alpha >= 1 && inst.add(suit)));
      }
      inst.end();
    },
  };
}
