// 분사 둥실 (#157, 사람 결정 11/22 · 결정 018): 점프 뒤 공중에서 Space를 다시 누르면 배낭에서 하얀 가스가 조금씩 나오며 천천히 떠오르고,
// 떼면 점프와 같은 중력(중력 돔 0.65 m/s², motion.js)으로 천천히 내려온다. Space 한 번은 지금 점프 그대로.
// 2단 점프식(사람 11/23 #274): 공중에서 한 번만, 한 번에 최대 JET.maxSec(1초, ?tune=1로 0.5~1초), 땅에 닿으면 다시 충전.
//   Space = 점프만. 공중에서 Space를 뗐다가 다시 눌러야 분사(점프한 Space를 계속 누르고 있으면 분사 없음, 사람 11/23 #281).
// 연출 — 실제 아폴로 우주복(A7L)에는 분사 장치가 없다(MMU·SAFER 같은 분사 배낭에서 따옴). 출처 패널·real-vs-staged에 '연출'.
// 세기는 점프에 맞춤(사람 11/22): 떠오르는 빠르기 = 점프 처음 속도의 절반, 미는 힘은 최대 중력의 2배(위로 최대 1 g).
// 순수 계산(JET·stepJetState·jetTargetVy·jetThrust)은 시험하고, 가스(three.js)·쉬익 소리(Web Audio)는 가볍게.
import { MOTION, jumpSpeed } from './motion.js';
import { AVATAR_SCALE } from './avatar-scale.js';

export const JET = {
  maxSec: 1, // 한 번 분사 최대 시간(초, 사람 11/23 #274 — 0.5~1초에서 ?tune=1로 고름)
  maxHeight: 3.0, // m, 발밑 땅에서 이 높이까지(이슈: 2~3 m, 한도 3~4 m)
  easeHeight: 0.8, // m, 한도 이만큼 아래부터 떠오르는 빠르기를 줄여 한도에서 멈춤(툭 서지 않게)
  riseSpeed: jumpSpeed() / 2, // m/s, 기본 0.49 — 3 m까지 약 7초(느긋하게)
  tau: 0.6, // 초, 떠오르는 빠르기를 따라가는 시간 상수
  maxThrust: 2 * MOTION.gravity, // m/s², 미는 힘 한도(중력을 빼면 위로 최대 1 g)
};

/** 2단 점프식 분사 상태(공중 한 번·최대 maxSec·땅에서 충전) */
export function createJetState() {
  return { ready: true, on: false, t: 0, press: null, airPress: false };
}

/**
 * 매 프레임 분사 여부. pressAt = Space를 누르기 시작한 시각(떼면 null), heldSec = 누른 시간(지금은 안 씀), grounded = 땅에 있나(지난 프레임).
 * 켜짐: 공중 + 충전됨 + 공중에서 새로 누른 Space를 누르는 중(점프한 Space를 계속 누르는 것은 아님, #281).
 * 꺼짐: 떼거나 maxSec 지남(다시 누르지 않으면 그대로 내려옴). 충전: 꺼진 채 땅에 닿으면. 앉으면 끔
 */
export function stepJetState(s, { pressAt = null, heldSec = 0, grounded = true, seated = false, dt = 0 }) {
  const held = pressAt !== null;
  if (pressAt !== s.press) {
    s.press = pressAt;
    s.airPress = held && !grounded;
  }
  if (seated) {
    s.on = false;
    s.ready = true;
    return false;
  }
  if (s.on) {
    s.t += Math.max(0, dt);
    if (!held || s.t >= JET.maxSec) s.on = false;
  } else if (grounded) {
    s.ready = true;
  } else if (s.ready && held && s.airPress) {
    s.on = true;
    s.ready = false;
    s.t = 0;
  }
  return s.on;
}

/** 지금 높이(발밑 땅 기준, m)에서 가려는 위아래 속도(m/s). 한도 근처에서 줄고, 한도를 넘었으면(내리막 위 등) 천천히 내려감 */
export function jetTargetVy(height) {
  const k = Math.min(1, Math.max(-1, (JET.maxHeight - height) / JET.easeHeight));
  return JET.riseSpeed * k;
}

/** 분사가 미는 힘(m/s², 위로, 중력은 따로 빼짐). 0 ~ maxThrust */
export function jetThrust(vy, height) {
  const want = MOTION.gravity + (jetTargetVy(height) - vy) / JET.tau;
  return Math.min(JET.maxThrust, Math.max(0, want));
}

/**
 * 다른 사람이 분사 중인지: 그 사람이 보낸 분사 표시(계약 23절 move.jet → 스냅샷 jet)로만. 높이와 상관없이(낮은 높이·짧은 분사도).
 * 표시가 없으면(예전 클라이언트) 분사 아님. 나타나는 중(투명도 0.5 이하)에는 가스를 내지 않음
 */
export function othersJet(sample, alpha = 1) {
  return alpha > 0.5 && sample?.jet === true;
}

// ── 가스(three.js) ── 하얀 점 몇십 개를 배낭 아래로 뿜고 1초 안에 사라짐. 전체 한도 GAS.max개(화질 낮음 fps 유지)
export const GAS = {
  max: 64, // 화면 전체 가스 점 한도
  ratePerSec: 22, // 분사 한 사람당 1초에 내는 점
  lifeSec: 1.0,
  speed: 0.9, // m/s, 아래로
  spread: 0.25, // m/s, 옆으로 퍼짐
  back: 0.25 * AVATAR_SCALE, // m, 몸 중심에서 배낭 쪽
  nozzle: 1.05 * AVATAR_SCALE, // m, 발에서 배낭 아래까지(배율 1 우주복 기준 1.05 m)
  side: 0.14 * AVATAR_SCALE, // m, 가방 좌우 아래 두 노즐이 몸 가운데에서 떨어진 거리(머플러처럼, 사람 11/23 #274)
  size: 0.09, // m
};

/** 배낭 아래 노즐 자리. yaw = 몸 방향(앞이 −z), 등은 +z 쪽. side = +1 오른쪽 노즐, −1 왼쪽 노즐, 0 가운데 */
export function nozzleAt(x, y, z, yaw, side = 0) {
  const k = side * GAS.side; // 오른쪽 = (cos yaw, 0, −sin yaw)
  return { x: x + Math.sin(yaw) * GAS.back + Math.cos(yaw) * k, y: y + GAS.nozzle, z: z + Math.cos(yaw) * GAS.back - Math.sin(yaw) * k };
}

/** THREE를 받아 가스 한 덩어리(점 GAS.max개)를 만듦. step(dt, sources) — sources = [{x, y, z, yaw}] 분사 중인 사람(발 자리) */
export function createJetGas(THREE, scene, { rand = Math.random } = {}) {
  const n = GAS.max;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const vel = new Float32Array(n * 3);
  const age = new Float32Array(n).fill(Infinity);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    size: GAS.size, sizeAttenuation: true, vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false,
  });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.visible = false;
  scene.add(points);
  let next = 0;
  let owed = 0;
  let pick = 0; // 다음에 가스를 낼 사람 — 프레임 사이에 이어 감(60fps면 프레임당 1개 이하라 매번 0부터면 첫 사람만 나옴)
  let alive = 0;
  // 두 노즐에 번갈아 — 사람마다 따로(Codex fd05d8a ②: 공용 하나면 두 사람이 계속 분사할 때 각자 한쪽 노즐만 씀).
  // 한 사람 점 수·전체 한도는 그대로. 열쇠 = src.id(없으면 목록 순서)
  const sides = new Map();

  function emit(src, idx) {
    const i = next;
    next = (next + 1) % n;
    const id = src.id ?? idx;
    const side = -(sides.get(id) ?? -1);
    if (sides.size > 64 && !sides.has(id)) sides.clear();
    sides.set(id, side);
    const p = nozzleAt(src.x, src.y, src.z, src.yaw, side);
    pos[i * 3] = p.x;
    pos[i * 3 + 1] = p.y;
    pos[i * 3 + 2] = p.z;
    vel[i * 3] = (rand() - 0.5) * 2 * GAS.spread + Math.sin(src.yaw) * 0.15;
    vel[i * 3 + 1] = -GAS.speed * (0.7 + 0.3 * rand());
    vel[i * 3 + 2] = (rand() - 0.5) * 2 * GAS.spread + Math.cos(src.yaw) * 0.15;
    age[i] = 0;
  }

  return {
    points,
    step(dt, sources) {
      owed += GAS.ratePerSec * sources.length * dt;
      while (owed >= 1 && sources.length) {
        pick %= sources.length;
        emit(sources[pick], pick);
        pick++;
        owed -= 1;
      }
      if (!sources.length) owed = 0;
      alive = 0;
      for (let i = 0; i < n; i++) {
        if (!(age[i] < GAS.lifeSec)) {
          col[i * 3] = col[i * 3 + 1] = col[i * 3 + 2] = 0; // 다 쓴 점은 검정(더하기 섞기라 안 보임)
          continue;
        }
        age[i] += dt;
        alive++;
        pos[i * 3] += vel[i * 3] * dt;
        pos[i * 3 + 1] += vel[i * 3 + 1] * dt;
        pos[i * 3 + 2] += vel[i * 3 + 2] * dt;
        const f = Math.max(0, 1 - age[i] / GAS.lifeSec);
        const c = 0.55 * f * f; // 옅게, 끝으로 갈수록 빨리 흐려짐
        col[i * 3] = c;
        col[i * 3 + 1] = c;
        col[i * 3 + 2] = c * 1.05;
      }
      points.visible = alive > 0;
      if (alive > 0) {
        geo.attributes.position.needsUpdate = true;
        geo.attributes.color.needsUpdate = true;
      }
    },
    stats: () => ({ alive }),
  };
}

// ── 쉬익 소리(헬멧 안) ── 분사하는 동안만 부드러운 바람 소리, 켜고 끌 때 0.3초에 걸쳐(갑작스럽지 않게). 숫자 표시 없음
export const HISS = { gain: 0.05, centerHz: 1400, q: 0.8, fadeSec: 0.3 };

/** helmet = getHelmetAudio() 결과(없으면 소리 없음). 표정 소리 채널로(우주복 안 소리) */
export function createJetHiss(getHelmet) {
  let env = null;
  let ctx = null;
  let on = false;
  function build() {
    const helmet = getHelmet();
    if (!helmet) return false;
    ctx = helmet.context();
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = HISS.centerHz;
    bp.Q.value = HISS.q;
    env = ctx.createGain();
    env.gain.value = 0;
    src.connect(bp).connect(env).connect(helmet.input('face'));
    src.start();
    return true;
  }
  return {
    set(want) {
      if (want === on) return;
      // 헬멧 소리가 아직 준비 안 됐으면 on을 그대로 둠 → 다음 프레임에 다시 시도(같은 분사 중에도 소리 남, Codex 검토 3)
      if (!env && (!want || !build())) return;
      on = want;
      env.gain.setTargetAtTime(want ? HISS.gain : 0, ctx.currentTime, HISS.fadeSec / 3);
    },
  };
}
