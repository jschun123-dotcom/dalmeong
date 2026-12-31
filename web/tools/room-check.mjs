// 실제 room으로 두 사람 흉내(#10 확인용, 사람의 브라우저 두 개 확인 전에 프로토콜만 먼저 본다).
// A가 움직이고 표정을 보내면 B의 스냅샷에 몇 ms 뒤 보이는지 재고, 31번째 접속이 "가득 참" → 자리가 나면 들어가는지 본다.
// 사용: room(:8001)과 `npx vite --port 5180` 실행 뒤  node tools/room-check.mjs [http://127.0.0.1:5180]
import { io } from 'socket.io-client';
import { createRoomClient } from '../src/room-client.js';

const BASE = process.argv[2] || 'http://127.0.0.1:5180';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sockets = [];

function person(name, onSnapshot = () => {}) {
  const statuses = [];
  const c = createRoomClient({
    // 브라우저처럼 Origin을 실어 room의 "같은 출처만" 검사를 vite 프록시 너머로 통과하는지도 본다
    ioFn: (opts) => {
      const s = io(BASE, { ...opts, extraHeaders: { origin: BASE } });
      sockets.push(s);
      return s;
    },
    onStatus: (s) => statuses.push(s),
    onSnapshot,
  });
  c.statuses = statuses;
  c.name = name;
  return c;
}
async function until(cond, ms, what) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error(`시간 초과: ${what}`);
    await sleep(5);
  }
}

let lastB = null;
const A = person('A');
const B = person('B', (snap) => { lastB = { snap, at: Date.now() }; });
A.connect();
B.connect();
await until(() => A.status === 'online' && B.status === 'online', 5000, '두 사람 입장');
console.log(`입장: A id=${A.id}, B id=${B.id}`);

const moveLat = [];
const faceLat = [];
for (let i = 1; i <= 10; i++) {
  const pose = { x: i * 1.11, y: 0, z: -i * 0.7, yaw: 0.1 * i };
  const t0 = Date.now();
  A.sendMove(pose);
  await until(() => lastB?.snap.people.some((p) => p.id === A.id && p.x === Math.round(pose.x * 100) / 100), 1000, `move ${i}`);
  moveLat.push(Date.now() - t0);
  await sleep(350); // face 0.3초 간격
  const face = ((i - 1) % 6) + 1;
  const t1 = Date.now();
  let seen = false;
  A.sendFace(face);
  await until(() => {
    seen ||= lastB?.snap.faces.some((f) => f.id === A.id && f.face_id === face) ?? false;
    return seen;
  }, 1000, `face ${i}`);
  faceLat.push(Date.now() - t1);
}
const stat = (a) => `중앙값 ${a.toSorted((x, y) => x - y)[a.length >> 1]} ms, 최대 ${Math.max(...a)} ms`;
console.log(`A 이동 → B 스냅샷: ${stat(moveLat)}`);
console.log(`A 표정 → B 스냅샷: ${stat(faceLat)}`);
console.log(`B가 본 시계 차이(서버 − 내 시계): ${B.serverNow() - Date.now()} ms`);

// 가득 참: 지금 2명 → 28명 더(30명) → 31번째는 full, 한 명 나가면 15초 안에 들어옴
const crowd = [];
for (let i = 0; i < 28; i++) {
  const c = person(`c${i}`);
  c.connect();
  crowd.push(c);
}
await until(() => crowd.every((c) => c.status === 'online'), 10000, '30명 입장');
const extra = person('31번째');
extra.connect();
await until(() => extra.status === 'full', 5000, '31번째 full');
console.log(`31번째: ${extra.statuses.join(' → ')}`);
sockets[2].disconnect(); // crowd 첫 사람이 나감
const tLeave = Date.now();
await until(() => extra.status === 'online', 20000, '자리가 난 뒤 입장');
console.log(`자리가 나고 ${((Date.now() - tLeave) / 1000).toFixed(1)}초 뒤 31번째 입장: ${extra.statuses.join(' → ')}`);

sockets.forEach((s) => s.disconnect());
process.exit(0);
