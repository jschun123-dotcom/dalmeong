// 아바타 시험 장면 (#99): room 서버 없이 가짜 사람 N명을 실제 아바타 코드(avatars.js)로 그린다.
// 측정 모드(?bench=1, 기본 14명 = 방 정원 15명)와 눈으로 보는 시험(?crowd=N)에서만. 실제 접속과 섞이지 않게 따로 그룹에 둔다.
// 다섯 명에 한 명꼴로 언덕 위 관측 데크 자리(seats.js 0~7)에 앉아 있고, 나머지는 데크 둘레를 천천히 걷다가 가끔 점프한다
// (처음 서는 자리에서 보이게). 표정은 누군가가 0.7초마다 바꿈 — 가만히 서 있지 않고 실제 접속처럼(#170, 사람 요청 11/22).
// 실제로도 사람들은 처음 서는 데크 둘레에 모일 것이라, 화면에 다 들어오는 쪽이 비용을 제대로 잰다.
import * as THREE from 'three';
import { createAvatars } from './avatars.js';
import { footHeight, landHeight } from './land-height.js';
import { seatLayout } from './seats.js';
import { FACE_IDS } from './led-faces.js';
import { MOTION, jumpSpeed } from './motion.js';

const SNAPSHOT_MS = 100; // room과 같은 10Hz
const INTERP_DELAY_MS = 200;
const WALK_SPEED = 0.6; // m/s, 느긋하게
const FACE_EVERY_MS = 700; // 누군가 한 명이 표정을 바꾸는 간격(14명이면 한 사람당 약 10초마다)
const JUMP_EVERY_SEC = 9; // 걷는 사람마다 이 간격으로 한 번 점프(사람마다 때를 어긋나게)

/** 점프 시작 뒤 t초의 땅 위 높이(m) — 실제 점프와 같은 중력·처음 속도(motion.js). 공중이 아니면 0 */
export function jumpHeightAt(t) {
  if (!(t > 0) || t >= MOTION.airTimeSec) return 0;
  return Math.max(0, jumpSpeed() * t - (MOTION.gravity * t * t) / 2);
}

/** 시각 tSec의 가짜 사람들(순수 함수). 앞쪽 다섯에 하나(내림, 데크 자리 수까지)는 데크에 앉고, 나머지는 데크 둘레 타원 길을 걸으며 가끔 점프 */
export function crowdPeople(count, tSec) {
  const seats = seatLayout().filter((s) => s.group === 'deck');
  const sitters = Math.min(seats.length, Math.floor(count / 5));
  const people = [];
  for (let i = 0; i < count; i++) {
    const id = `bench-${i}`;
    if (i < sitters) {
      // 가운데부터 양옆으로 번갈아(한쪽에 몰리지 않게)
      const s = seats[(i * 5) % seats.length];
      people.push({ id, x: s.x, y: 0, z: s.z, yaw: s.yaw, pose: 'sit' });
      continue;
    }
    const k = i - sitters;
    const rx = 4 + (k % 4) * 3; // 4~13 m
    const rz = 3 + (k % 3); // 3~5 m
    const cz = -1;
    const dir = k % 2 ? 1 : -1;
    const w = (WALK_SPEED / Math.max(rx, rz)) * dir;
    const a = k * 1.7 + tSec * w;
    const x = rx * Math.cos(a);
    const z = cz + rz * Math.sin(a);
    // 움직이는 방향(접선)을 바라봄. yaw 0 = −z
    const vx = -rx * Math.sin(a) * w;
    const vz = rz * Math.cos(a) * w;
    const y = jumpHeightAt((((tSec + k * 1.3) % JUMP_EVERY_SEC) + JUMP_EVERY_SEC) % JUMP_EVERY_SEC);
    people.push({ id, x, y, z, yaw: Math.atan2(-vx, -vz), pose: 'stand' });
  }
  return people;
}

/** scene에 시험 군중을 붙인다. update(dt, tSec, envMap)를 매 프레임, setVisible(false)면 그리지도 계산하지도 않음 */
export function createBenchCrowd(scene, { count }) {
  const group = new THREE.Group();
  group.name = 'bench-crowd';
  scene.add(group);
  const groundHeight = (x, z, yaw = 0) => footHeight(x, z, landHeight, yaw);
  const avatars = createAvatars(group, { groundHeight });
  let lastSnap = -Infinity;
  let lastFace = performance.now();
  let faceTurn = 0;
  let visible = true;
  return {
    group,
    get count() { return count; },
    get visible() { return visible; },
    setVisible(v) {
      visible = !!v;
      group.visible = visible;
    },
    update(dt, tSec, envMap = null) {
      if (!visible || count === 0) return;
      const nowMs = performance.now();
      if (nowMs - lastSnap >= SNAPSHOT_MS) {
        lastSnap = nowMs;
        const faces = [];
        if (nowMs - lastFace >= FACE_EVERY_MS) {
          lastFace = nowMs;
          faces.push({ id: `bench-${faceTurn % count}`, face_id: FACE_IDS[faceTurn % FACE_IDS.length] });
          faceTurn++;
        }
        avatars.applySnapshot({ ts_ms: nowMs, people: crowdPeople(count, nowMs / 1000), faces }, null, nowMs);
      }
      avatars.update(dt, tSec, nowMs - INTERP_DELAY_MS, nowMs, { envMap });
    },
  };
}
