// 가짜 접속으로 자리 확인 (#71 완료 조건: "가짜 접속 30명이 자리에 나뉘어 앉아도 어색하지 않음").
// 개발용. 로컬 room 서버 + vite 개발 서버가 떠 있을 때:
//   node web/tools/fake_crowd.mjs [주소=http://localhost:5173] [사람 수=29] [비워 둘 자리=3]
// 자리 0~14 중 '비워 둘 자리'를 뺀 곳에 앉히고, 나머지는 데크·모래사장 근처에 서 있게 한다(브라우저로 들어오는 나까지 30명).
// Ctrl+C로 끝내면 모두 나간다.
import { io } from 'socket.io-client';
import { seatLayout } from '../src/seats.js';

const [url = 'http://localhost:5173', countArg = '29', freeArg = '3'] = process.argv.slice(2);
const count = Number(countArg);
const free = Number(freeArg);
const seats = seatLayout().filter((s) => s.seat !== free);

// 서 있는 사람 자리: 데크 양옆과 모래사장 뒤쪽에 띄엄띄엄(재현되게 고정값, 처음 서는 곳 뒤는 비움)
const standing = [];
for (let i = 0; i < 8; i++) standing.push({ x: (i % 2 ? 1 : -1) * (9 + Math.floor(i / 2) * 2.2), z: -1 - (i % 3), yaw: 0 }); // 데크 양옆
for (let i = 0; i < 8; i++) standing.push({ x: -11 + i * 3.1, z: -39.5 - (i % 2) * 1.0, yaw: 0 });

const sockets = [];
for (let i = 0; i < count; i++) {
  const s = io(url, { path: '/room/socket.io/', transports: ['websocket'], forceNew: true });
  const seat = seats[i];
  const spot = seat ?? standing[(i - seats.length) % standing.length];
  s.on('welcome', () => {
    s.emit('move', { x: spot.x, y: 0, z: spot.z, yaw: spot.yaw });
    if (seat) {
      setTimeout(() => s.timeout(2000).emit('pose', { pose: 'sit', seat: seat.seat }, (err, ack) => {
        console.log(`#${i} seat ${seat.seat}:`, err ? 'timeout' : JSON.stringify(ack));
      }), 300);
    }
  });
  s.on('connect_error', (e) => console.log(`#${i} connect_error`, e.message));
  sockets.push(s);
}
console.log(`${count}명 접속 중 (앉음 ${Math.min(count, seats.length)}, 서 있음 ${Math.max(0, count - seats.length)}, 빈자리 ${free}) — Ctrl+C로 끝`);
process.on('SIGINT', () => {
  sockets.forEach((s) => s.close());
  process.exit(0);
});
