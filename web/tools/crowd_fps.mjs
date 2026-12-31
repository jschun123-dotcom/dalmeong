// 가짜 사용자 N명이 room에 들어와 저마다 다른 기능을 쓰는 상황 (#378, 화면 fps 측정용). 개발용 — 로컬 room + vite 개발 서버에만.
// 운영 서버(jsc.eta.pyhub.kr)에 돌리지 않는다(direction 6절).
//   혼자 돌리기: node web/tools/crowd_fps.mjs [주소=http://localhost:5173] [사람 수=29] [모드=mixed]
//   측정 대본(scripts/measure/crowd-fps/fps.mjs)은 createCrowd()를 불러 모드를 차례로 바꾼다.
// 다른 사람 화면에 그려지는 것은 room이 나르는 것뿐(계약 1·11·19·21·22·23절): 이동·점프 높이(move x·y·z·yaw)·고개(head)·
// 가스 분사(jet)·표정(face, 6 = 잠)·앉기(pose)·채널(ch → LED 색). 그 밖(망원·별자리·YouTube·화질 등)은 그 사람 컴퓨터에서만 든다.
import { io } from 'socket.io-client';
import { pathToFileURL } from 'node:url';
import { MOTION, jumpSpeed } from '../src/motion.js';
import { JET } from '../src/jet.js';
import { seatLayout } from '../src/seats.js';

const TICK_MS = 100; // 화면과 같은 10Hz(room MOVE_PER_SEC 12 안)
const WALK_SPEED = 0.6; // m/s, bench-crowd.js와 같은 느긋한 걸음

/** 행동 이름 → 다른 사람 화면에 보이는 것. 'mixed'는 사람마다 이 목록을 돌려 나눠 줌 */
export const BEHAVIORS = ['walk', 'jump', 'jet', 'face', 'sit', 'head', 'channel', 'sleep', 'still'];
export const MODES = ['idle', 'walk', 'mixed', ...BEHAVIORS.filter((b) => b !== 'still' && b !== 'walk')];

/** 점프 시작 뒤 t초의 높이(m)와 분사 여부. withJet이면 꼭대기 근처에서 JET.maxSec 동안 riseSpeed로 떠오른 뒤 같은 중력으로 내려옴 */
export function hopAt(t, withJet) {
  const v0 = jumpSpeed();
  const g = MOTION.gravity;
  if (!(t > 0)) return { y: 0, jet: false, done: false };
  if (!withJet) {
    const y = v0 * t - (g * t * t) / 2;
    return y > 0 ? { y, jet: false, done: false } : { y: 0, jet: false, done: true };
  }
  const tPeak = v0 / g; // 꼭대기(속도 0)에서 분사 시작
  const yPeak = (v0 * v0) / (2 * g);
  if (t < tPeak) return { y: v0 * t - (g * t * t) / 2, jet: false, done: false };
  const tj = t - tPeak;
  if (tj < JET.maxSec) return { y: Math.min(JET.maxHeight, yPeak + JET.riseSpeed * tj), jet: true, done: false };
  const yTop = Math.min(JET.maxHeight, yPeak + JET.riseSpeed * JET.maxSec);
  const tf = tj - JET.maxSec;
  const y = yTop - (g * tf * tf) / 2;
  return y > 0 ? { y, jet: false, done: false } : { y: 0, jet: false, done: true };
}

/** 사람 i의 걷는 길(bench-crowd.js와 같은 데크 둘레 타원 — 처음 서는 곳에서 보이게) */
function walkAt(i, tSec) {
  const rx = 4 + (i % 4) * 3;
  const rz = 3 + (i % 3);
  const dir = i % 2 ? 1 : -1;
  const w = (WALK_SPEED / Math.max(rx, rz)) * dir;
  const a = i * 1.7 + tSec * w;
  const vx = -rx * Math.sin(a) * w;
  const vz = rz * Math.cos(a) * w;
  return { x: rx * Math.cos(a), z: -1 + rz * Math.sin(a), yaw: Math.atan2(-vx, -vz) };
}

/** 가만히 서 있는 자리(걷는 길의 시작점) */
function spotOf(i) {
  const p = walkAt(i, 0);
  return { x: p.x, z: p.z, yaw: 0 };
}

const r2 = (v) => Math.round(v * 100) / 100;

/**
 * url의 room에 count명을 넣는다. setMode(mode)로 모두의 행동을 바꾼다.
 * mode: idle(가만히) · walk(모두 걷기) · mixed(사람마다 BEHAVIORS를 돌려 나눔) · 행동 이름 하나(모두 그것만)
 */
export function createCrowd({ url = 'http://localhost:5173', count = 29, log = () => {} } = {}) {
  const seats = seatLayout();
  const people = [];
  let mode = 'idle';
  let t0 = performance.now();
  let welcomed = 0;
  for (let i = 0; i < count; i++) {
    const s = io(url, { path: '/room/socket.io/', transports: ['websocket'], forceNew: true, extraHeaders: { origin: new URL(url).origin } }); // 브라우저처럼 Origin(끝 / 없이) — room은 같은 출처만 받음
    const p = { i, s, behavior: 'still', seat: null, ch: 0, face: 0, hopAt: 0, last: null, online: false };
    s.on('welcome', () => {
      p.online = true;
      welcomed++;
      p.last = null;
    });
    s.on('disconnect', () => { p.online = false; });
    s.on('connect_error', (e) => log(`#${i} connect_error ${e.message}`));
    people.push(p);
  }

  const send = (p, pose) => {
    const m = { x: r2(pose.x), y: r2(Math.max(0, pose.y ?? 0)), z: r2(pose.z), yaw: r2(Math.max(-3.15, Math.min(3.15, pose.yaw))) };
    if (pose.head) m.head = r2(pose.head);
    if (pose.jet) m.jet = true;
    const key = JSON.stringify(m);
    if (key === p.last) return; // 화면처럼 바뀐 때만 보냄(room-sync.js samePose)
    p.last = key;
    p.s.emit('move', m);
  };

  const behaviorFor = (i) => {
    if (mode === 'idle') return 'still';
    if (mode === 'mixed') return BEHAVIORS[i % BEHAVIORS.length];
    return mode;
  };

  function apply() {
    let seatNo = 0;
    for (const p of people) {
      const prev = p.behavior;
      p.behavior = behaviorFor(p.i);
      if (prev === 'sit' && p.behavior !== 'sit') p.s.emit('pose', { pose: 'stand', seat: null });
      if (prev === 'sleep' && p.behavior !== 'sleep') p.s.emit('face', { face_id: 1 });
      if (prev === 'channel' && p.behavior !== 'channel') p.s.emit('channel', { ch: 0 });
      p.last = null;
      p.hopAt = (p.i * 1.3) % 6; // 점프 때를 사람마다 어긋나게
      if (p.behavior === 'sit') {
        const seat = seats[seatNo++];
        p.seat = seat ?? null;
        const at = seat ?? spotOf(p.i);
        send(p, { x: at.x, y: 0, z: at.z, yaw: at.yaw ?? 0 });
        // 자리가 15개뿐이라 넘치는 사람은 그 자리(바닥)에 앉음(seat null, 계약 11절)
        setTimeout(() => p.s.emit('pose', { pose: 'sit', seat: seat ? seat.seat : null }), 200);
      }
      if (p.behavior === 'sleep') {
        const at = spotOf(p.i);
        send(p, { x: at.x, y: 0, z: at.z, yaw: 0 });
        setTimeout(() => p.s.emit('face', { face_id: 6 }), 400);
      }
    }
  }

  const timer = setInterval(() => {
    const tSec = (performance.now() - t0) / 1000;
    for (const p of people) {
      if (!p.online) continue;
      const b = p.behavior;
      if (b === 'sit' || b === 'sleep') continue;
      if (b === 'still') { const at = spotOf(p.i); send(p, { x: at.x, y: 0, z: at.z, yaw: at.yaw }); continue; }
      if (b === 'head') { const at = spotOf(p.i); send(p, { x: at.x, y: 0, z: at.z, yaw: 0, head: 0.9 * Math.sin(tSec * 0.8 + p.i) }); continue; }
      if (b === 'face') {
        const at = spotOf(p.i);
        send(p, { x: at.x, y: 0, z: at.z, yaw: 0 });
        // 사람마다 약 1초에 한 번(0.3초 하한 안), 1~5를 돌림
        if (Math.floor(tSec * 10) % 10 === p.i % 10) p.s.emit('face', { face_id: (p.face++ % 5) + 1 });
        continue;
      }
      if (b === 'channel') {
        const at = spotOf(p.i);
        send(p, { x: at.x, y: 0, z: at.z, yaw: 0 });
        // 3초마다 다음 채널(LED 색이 바뀜). −1 = 내 음악(YouTube)도 섞음
        if (Math.floor(tSec * 10) % 30 === p.i % 30) { p.ch = p.ch >= 15 ? -1 : p.ch + 1; p.s.emit('channel', { ch: p.ch }); }
        continue;
      }
      const w = walkAt(p.i, tSec);
      if (b === 'walk') { send(p, { ...w, y: 0 }); continue; }
      // jump·jet: 걷다가 주기마다 점프(jet은 꼭대기에서 1초 분사). 한 번 끝나면 2초 쉬고 다시
      const period = b === 'jet' ? MOTION.airTimeSec + JET.maxSec + 6 : MOTION.airTimeSec + 2;
      const th = (tSec + p.hopAt) % period;
      const h = hopAt(th, b === 'jet');
      send(p, { ...w, y: h.y, jet: h.jet });
    }
  }, TICK_MS);

  // room이 놓친 사람을 보지 않게 ping(화면과 같은 2초)
  const pinger = setInterval(() => { for (const p of people) if (p.online) p.s.emit('ping', { t0: Date.now() }); }, 2000);

  return {
    get online() { return people.filter((p) => p.online).length; },
    get welcomed() { return welcomed; },
    get mode() { return mode; },
    setMode(next) {
      if (!MODES.includes(next)) throw new Error(`모르는 모드: ${next} (${MODES.join(', ')})`);
      mode = next;
      t0 = performance.now();
      apply();
    },
    close() {
      clearInterval(timer);
      clearInterval(pinger);
      people.forEach((p) => p.s.close());
    },
  };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [url = 'http://localhost:5173', countArg = '29', modeArg = 'mixed'] = process.argv.slice(2);
  const crowd = createCrowd({ url, count: Number(countArg), log: console.log });
  setTimeout(() => { crowd.setMode(modeArg); console.log(`${crowd.online}/${countArg}명 접속, 모드 ${modeArg} — Ctrl+C로 끝`); }, 2000);
  process.on('SIGINT', () => { crowd.close(); process.exit(0); });
}
