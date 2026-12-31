// 분사 둥실 계약(#157, 사람 11/22): 짧게 누르면 점프 그대로, 길게 누르면 천천히 떠올라 한도(3 m)에서 멈춤,
// 떼면 점프와 같은 중력으로 천천히 내려옴. 세기는 점프에 맞춤(떠오르는 빠르기 = 점프 처음 속도의 절반, 미는 힘 ≤ 중력 2배).
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { GAS, HISS, JET, createJetGas, createJetHiss, createJetState, jetTargetVy, stepJetState, jetThrust, nozzleAt, othersJet } from './jet.js';
import { createInterp, roundPose } from './room-sync.js';
import { MOTION, createMotionState, jumpPeak, jumpSpeed, stepMotion } from './motion.js';

const DT = 1 / 60;
/** Space: 0초부터 jumpUntil까지 누름(점프) → 뗌 → againFrom부터 다시 누름(공중 분사, #281). againFrom = Infinity면 다시 안 누름 */
function fly(seconds, { jumpUntil = 0.2, againFrom = 0.4, s = createMotionState() } = {}) {
  const ys = [];
  let t = 0;
  let first = true;
  const jet = createJetState();
  while (t < seconds) {
    const press = t < jumpUntil ? 0 : t >= againFrom ? againFrom : null;
    const held = press !== null;
    const on = stepJetState(jet, { pressAt: press, heldSec: held ? t - press : 0, grounded: s.grounded, dt: DT });
    stepMotion(s, { forward: 0, right: 0, jump: first && held, thrust: on ? jetThrust : null }, 0, DT);
    first = false;
    ys.push(s.y);
    t += DT;
  }
  return { s, ys };
}

describe('stepJetState: 2단 점프식(공중 한 번·최대 maxSec·땅에서 충전, 사람 11/23 #274)', () => {
  const STEP = 1 / 60;
  /** 프레임을 n번: 반환 = 켜진 프레임 수 */
  const run = (s, n, args) => { let on = 0; for (let i = 0; i < n; i++) on += stepJetState(s, { dt: STEP, ...args }) ? 1 : 0; return on; };
  it('기본 최대 1초(0.5~1초 안)', () => {
    expect(JET.maxSec).toBe(1);
  });
  it('땅에서 누른 Space(점프)를 공중에서 계속 누르고 있어도 안 켜짐 — 뗐다가 다시 눌러야 켜짐(#281)', () => {
    const s = createJetState();
    expect(stepJetState(s, { pressAt: 100, heldSec: 0, grounded: true, dt: STEP })).toBe(false);
    expect(run(s, 120, { pressAt: 100, heldSec: 5, grounded: false })).toBe(0);
    expect(stepJetState(s, { pressAt: null, grounded: false, dt: STEP })).toBe(false);
    expect(stepJetState(s, { pressAt: 900, heldSec: 0, grounded: false, dt: STEP })).toBe(true);
  });
  it('공중에서 새로 누르면 바로 켜지고, 계속 눌러도 maxSec에 꺼짐', () => {
    const s = createJetState();
    stepJetState(s, { pressAt: null, grounded: false, dt: STEP });
    const on = run(s, 300, { pressAt: 500, heldSec: 0, grounded: false });
    expect(on).toBe(Math.round(JET.maxSec / STEP));
  });
  it('공중에서는 한 번만: 떼었다 다시 눌러도 땅에 닿기 전에는 안 켜짐', () => {
    const s = createJetState();
    run(s, 10, { pressAt: 500, grounded: false }); // 0.17초 쓰고
    run(s, 5, { pressAt: null, grounded: false }); // 뗌
    expect(run(s, 30, { pressAt: 900, grounded: false })).toBe(0);
  });
  it('땅에 닿으면 충전 → 다음 공중에서 다시 켜짐', () => {
    const s = createJetState();
    run(s, 80, { pressAt: 500, grounded: false });
    run(s, 2, { pressAt: null, grounded: true });
    expect(run(s, 1, { pressAt: 900, grounded: false })).toBe(1);
  });
  it('앉아 있으면 안 켜짐, 땅에 있으면 안 켜짐', () => {
    expect(run(createJetState(), 60, { pressAt: 1, heldSec: 5, grounded: false, seated: true })).toBe(0);
    expect(run(createJetState(), 60, { pressAt: 1, heldSec: 5, grounded: true })).toBe(0);
  });
});

describe('세기는 점프에 맞춤', () => {
  it('떠오르는 빠르기 = 점프 처음 속도의 절반, 미는 힘 한도 = 중력 2배', () => {
    expect(JET.riseSpeed).toBeCloseTo(jumpSpeed() / 2, 12);
    expect(JET.maxThrust).toBeCloseTo(2 * MOTION.gravity, 12);
    for (const vy of [-3, 0, 3]) for (const h of [0, 1.5, 3, 5]) {
      const a = jetThrust(vy, h);
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThanOrEqual(JET.maxThrust);
    }
  });
  it('가려는 속도: 낮을 때 riseSpeed, 한도에서 0, 한도 위면 내려감', () => {
    expect(jetTargetVy(0)).toBeCloseTo(JET.riseSpeed, 12);
    expect(jetTargetVy(JET.maxHeight)).toBeCloseTo(0, 12);
    expect(jetTargetVy(JET.maxHeight + 2)).toBeCloseTo(-JET.riseSpeed, 12);
  });
});

describe('stepMotion + 분사', () => {
  it('짧게 누르면(0.2초) 지금 점프 그대로: 최고 높이 = jumpPeak', () => {
    const { ys } = fly(4, { againFrom: Infinity });
    expect(Math.max(...ys)).toBeCloseTo(jumpPeak(), 2);
  });
  it('점프한 Space를 내내 누르고 있으면 분사 없이 점프 높이 그대로(#281)', () => {
    const { ys } = fly(4, { jumpUntil: Infinity, againFrom: Infinity });
    expect(Math.max(...ys)).toBeCloseTo(jumpPeak(), 2);
  });
  it('공중에서 다시 누르면 점프보다 높이(분사는 최대 maxSec), 한도(3 m)를 넘지 않고, 다 쓰면 점프 중력으로 내려와 땅에 닿음', () => {
    const { ys, s } = fly(20);
    const top = Math.max(...ys);
    expect(top).toBeGreaterThan(jumpPeak());
    expect(top).toBeLessThanOrEqual(JET.maxHeight + 0.05);
    expect(s.grounded).toBe(true);
    expect(s.y).toBe(0);
  });
  it('분사 최대 시간을 줄이면 덜 높이 뜸(0.5초 < 1초)', () => {
    const keep = JET.maxSec;
    JET.maxSec = 0.5;
    const low = Math.max(...fly(10).ys);
    JET.maxSec = 1;
    const high = Math.max(...fly(10).ys);
    JET.maxSec = keep;
    expect(low).toBeLessThan(high);
  });
  it('느긋함: 떠오르는 동안 위로 빠르기가 점프 처음 속도를 넘지 않음', () => {
    const { ys } = fly(12);
    for (let i = 1; i < ys.length; i++) expect((ys[i] - ys[i - 1]) / DT).toBeLessThanOrEqual(jumpSpeed() + 1e-9);
  });
  it('땅에서 Space를 누른 채(점프 없이) 분사만 와도 제자리에서 떠오름', () => {
    const s = createMotionState();
    stepMotion(s, { forward: 0, right: 0, jump: false, thrust: jetThrust }, 0, DT);
    expect(s.grounded).toBe(false);
  });
});

describe('다른 사람 분사 = 보낸 분사 표시(계약 23절 jet, Codex 검토 2 반영)', () => {
  /** 내 move(roundPose) → 스냅샷 두 장 → 다른 사람 화면 보간 → 분사 판단 → 가스 */
  function othersGas(poses) {
    const interp = createInterp();
    poses.forEach((p, i) => interp.push(i * 100, roundPose(p)));
    const s = interp.sample(50);
    const gas = createJetGas(THREE, new THREE.Scene(), { rand: () => 0.5 });
    const src = othersJet(s, 1) ? [{ x: s.x, y: s.y, z: s.z, yaw: s.yaw }] : [];
    for (let i = 0; i < 10; i++) gas.step(DT, src);
    return { jet: othersJet(s, 1), alive: gas.stats().alive };
  }
  it('막 떠오른 낮은 높이(0.05~0.1 m, 점프 최고보다 한참 아래)에서도 분사 표시면 가스가 나옴', () => {
    expect(jumpPeak()).toBeGreaterThan(0.3);
    const r = othersGas([{ x: 0, y: 0.05, z: 0, yaw: 0, jet: true }, { x: 0, y: 0.1, z: 0, yaw: 0, jet: true }]);
    expect(r.jet).toBe(true);
    expect(r.alive).toBeGreaterThan(0);
  });
  it('짧은 분사(스냅샷 한 장만 분사)도 그 사이 시각에는 보임', () => {
    expect(othersGas([{ x: 0, y: 0.2, z: 0, yaw: 0, jet: true }, { x: 0, y: 0.25, z: 0, yaw: 0 }]).jet).toBe(true);
  });
  it('표시가 없으면(예전 클라이언트·보통 점프) 높이가 높아도 분사 아님, 가스 없음', () => {
    const r = othersGas([{ x: 0, y: 2.5, z: 0, yaw: 0 }, { x: 0, y: 2.6, z: 0, yaw: 0 }]);
    expect(r.jet).toBe(false);
    expect(r.alive).toBe(0);
  });
  it('나타나는 중(투명도 0.5 이하)에는 가스 없음', () => {
    expect(othersJet({ jet: true }, 0.3)).toBe(false);
  });
});

describe('가스: 가볍게', () => {
  it('노즐은 몸 뒤(+z 쪽, yaw 0), 발보다 위', () => {
    const p = nozzleAt(0, 0, 0, 0);
    expect(p.z).toBeGreaterThan(0);
    expect(p.y).toBeGreaterThan(0.5);
  });
  it('가방 좌우 아래 두 노즐(사람 11/23 #274): 몸 방향과 상관없이 등 쪽에서 좌우로 같은 거리, 가스는 두 노즐에 번갈아', () => {
    for (const yaw of [0, 1, 2.5]) {
      const c = nozzleAt(0, 0, 0, yaw);
      const r = nozzleAt(0, 0, 0, yaw, 1);
      const l = nozzleAt(0, 0, 0, yaw, -1);
      expect(Math.hypot(r.x - c.x, r.z - c.z)).toBeCloseTo(GAS.side, 9);
      expect(Math.hypot(l.x - c.x, l.z - c.z)).toBeCloseTo(GAS.side, 9);
      expect((r.x + l.x) / 2).toBeCloseTo(c.x, 9);
    }
    // 오른쪽 노즐은 몸 오른쪽: yaw 0(앞 −z)이면 +x, yaw 90°(앞 −x)이면 −z
    expect(nozzleAt(0, 0, 0, 0, 1).x).toBeGreaterThan(0);
    expect(nozzleAt(0, 0, 0, Math.PI / 2, 1).z).toBeLessThan(0);
    const scene = new THREE.Scene();
    const gas = createJetGas(THREE, scene, { rand: () => 0.5 });
    gas.step(1, [{ x: 0, y: 0, z: 0, yaw: 0 }]);
    const pos = gas.points.geometry.attributes.position.array;
    const xs = [pos[0], pos[3]];
    expect(Math.sign(xs[0])).toBe(-Math.sign(xs[1]));
  });
  it('점은 전체 GAS.max개를 넘지 않고, 분사가 멈추면 lifeSec 뒤 모두 사라짐', () => {
    const scene = new THREE.Scene();
    const gas = createJetGas(THREE, scene, { rand: () => 0.5 });
    const src = [{ x: 0, y: 1, z: 0, yaw: 0 }, { x: 2, y: 1, z: 0, yaw: 1 }, { x: 4, y: 1, z: 0, yaw: 2 }, { x: 6, y: 1, z: 0, yaw: 3 }];
    for (let i = 0; i < 120; i++) gas.step(DT, src);
    expect(gas.stats().alive).toBeLessThanOrEqual(GAS.max);
    expect(gas.stats().alive).toBeGreaterThan(0);
    expect(gas.points.visible).toBe(true);
    for (let i = 0; i < Math.ceil(GAS.lifeSec / DT) + 2; i++) gas.step(DT, []);
    expect(gas.stats().alive).toBe(0);
    expect(gas.points.visible).toBe(false);
  });
  it('60fps에서 두 사람이 분사하면 두 사람 모두에게 가스가 나옴(1초에 각자 약 ratePerSec개)', () => {
    const scene = new THREE.Scene();
    const gas = createJetGas(THREE, scene, { rand: () => 0.5 });
    const src = [{ x: 0, y: 1, z: 0, yaw: 0 }, { x: 10, y: 1, z: 0, yaw: 0 }];
    for (let i = 0; i < 60; i++) gas.step(1 / 60, src);
    const pos = gas.points.geometry.attributes.position.array;
    const col = gas.points.geometry.attributes.color.array;
    let near0 = 0;
    let near10 = 0;
    for (let i = 0; i < GAS.max; i++) {
      if (!(col[i * 3] > 0)) continue;
      if (Math.abs(pos[i * 3]) < 1) near0++;
      else if (Math.abs(pos[i * 3] - 10) < 1) near10++;
    }
    expect(near0).toBeGreaterThanOrEqual(GAS.ratePerSec - 2);
    expect(near10).toBeGreaterThanOrEqual(GAS.ratePerSec - 2);
  });
});

// 쉬익 소리: 헬멧 소리가 분사 뒤에 늦게 준비돼도 같은 분사 중에 소리가 켜짐(Codex 검토 3)
function fakeHelmet() {
  const targets = [];
  const node = () => ({ connect: (n) => n });
  const ctx = {
    sampleRate: 100,
    currentTime: 0,
    createBuffer: (_c, len) => ({ getChannelData: () => new Float32Array(len) }),
    createBufferSource: () => ({ ...node(), start() {} }),
    createBiquadFilter: () => ({ ...node(), frequency: {}, Q: {} }),
    createGain: () => ({ ...node(), gain: { value: 0, setTargetAtTime: (v) => targets.push(v) } }),
  };
  return { targets, helmet: { context: () => ctx, input: () => node() } };
}

describe('쉬익 소리', () => {
  it('헬멧 소리가 늦게 준비되면 같은 분사 중 다음 프레임에 켜짐', () => {
    const { targets, helmet } = fakeHelmet();
    let ready = null;
    const hiss = createJetHiss(() => ready);
    hiss.set(true); // 첫 분사 프레임: 아직 준비 안 됨
    expect(targets).toEqual([]);
    ready = helmet; // 오디오 준비됨(같은 분사 계속)
    hiss.set(true);
    expect(targets).toEqual([HISS.gain]);
    hiss.set(false);
    expect(targets).toEqual([HISS.gain, 0]);
  });

  it('준비된 뒤에는 바뀔 때만 크기를 바꿈', () => {
    const { targets, helmet } = fakeHelmet();
    const hiss = createJetHiss(() => helmet);
    hiss.set(false);
    hiss.set(true);
    hiss.set(true);
    expect(targets).toEqual([HISS.gain]);
  });
});

describe('두 노즐 번갈기는 사람마다 따로(Codex fd05d8a ②)', () => {
  it('두 사람이 계속 분사해도 각자 왼쪽·오른쪽 노즐 모두에서 가스가 나옴', () => {
    const scene = new THREE.Scene();
    const gas = createJetGas(THREE, scene, { rand: () => 0.5 }); // 옆 속도 0 → x는 노즐 자리 그대로
    const src = [{ id: 'me', x: 0, y: 0, z: 0, yaw: 0 }, { id: 'p2', x: 10, y: 0, z: 0, yaw: 0 }];
    for (let i = 0; i < 30; i++) gas.step(DT, src);
    const pos = gas.points.geometry.attributes.position.array;
    const xs = [];
    for (let i = 0; i < GAS.max; i++) if (pos[i * 3 + 1] !== 0 || pos[i * 3] !== 0) xs.push(pos[i * 3]);
    for (const cx of [0, 10]) {
      const mine = xs.filter((x) => Math.abs(x - cx) < 1).map((x) => Math.sign(Math.round((x - cx) * 1e6)));
      expect(mine).toContain(1);
      expect(mine).toContain(-1);
    }
  });
});
