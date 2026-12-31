// room 접속 (계약: docs/contracts-1A.md 1·4·7절). Socket.IO 위에 상태 5가지만 얹는다:
//   connecting(처음 잇는 중) → online(welcome 받음) ⇄ reconnecting(끊김, 자동으로 다시 이음), full(31번째, 천천히 다시 시도)
//   solo(한 번도 못 이음 = room이 없음: 혼자 모드로 둘러보고, 뒤에서 계속 다시 시도해 room이 생기면 online)
// 경로: 화면과 같은 주소의 /room/socket.io/ (caddy·vite가 /room을 떼고 room으로 넘김 — vite.config.js)
import { io } from 'socket.io-client';
import { estimateOffset, roundPose, samePose } from './room-sync.js';

export const ROOM_PATH = '/room/socket.io/';
export const FACE_MIN_GAP_MS = 300; // 서버 상한과 같게: 더 빨리 보내면 어차피 버려짐
export const FULL_RETRY_MS = 15_000; // 가득 찼을 때 다시 두드리는 간격(느긋하게)
export const KICK_RETRY_MS = 5_000; // 서버가 끊었을 때(지속 초과) 다시 잇기까지
const PING_COUNT = 5; // 4절: 5번 중 RTT 최소
const PING_GAP_MS = 600; // 서버 상한 초당 2개 안쪽
const PING_EVERY_MS = 30_000; // 그 뒤로는 가끔 한 번씩 표본 갱신
const PING_TIMEOUT_MS = 2_000;
export const POSE_TIMEOUT_MS = 2_000; // 계약 1절: ack가 없으면 2초 시간 초과로 처리
export const POSE_MIN_GAP_MS = 500; // 서버 상한(초당 2개)과 같게

export function createRoomClient({
  onStatus = () => {},
  onWelcome = () => {},
  onSnapshot = () => {},
  onClock = () => {}, // 서버 시계 차이가 새로 정해질 때(welcome·ping). 음악이 바로 위치를 맞추는 데 씀(4절)
  onMusic = () => {}, // 공용 채널 지금 곡(welcome.music·music 이벤트, 계약 12절)
  ioFn = io,
  path = ROOM_PATH,
  now = () => Date.now(),
  timers = globalThis,
} = {}) {
  const socket = ioFn({
    path,
    transports: ['websocket'],
    autoConnect: false,
    reconnectionDelay: 2_000,
    reconnectionDelayMax: 10_000,
    // #202 ⑤ 유령(사람: 설정을 바꾼 뒤 다시 들어가면 내 우주인이 남아 보임): socket.io-client 4.8은 기본으로 페이지를 떠날 때
    // 서버에 나간다고 알리지 않아, 서버가 핑 시간 초과(약 45초)로 정리할 때까지 옛 나가 다른 사람으로 남을 수 있음 [추론]
    // → 페이지를 떠날 때(beforeunload) 연결을 정상으로 닫아 서버가 바로 나를 뺌
    closeOnBeforeunload: true,
  });
  let status = null;
  let everOnline = false;
  let id = null;
  let offset = 0; // 서버 시각 − 내 시각(ms)
  let samples = [];
  let lastMove = null;
  let lastFaceAt = -Infinity;
  let myChannel = null; // 계약 21절: 마지막으로 고른 채널(재접속 때 다시 보냄)
  let lastChannelAt = -Infinity;
  let channelTimer = 0;
  let lastPoseAt = -Infinity;
  let pingTimer = 0;
  let retryTimer = 0;

  const setStatus = (s) => {
    if (s === status) return;
    status = s;
    onStatus(s);
  };

  function ping() {
    const t0 = now();
    socket.timeout(PING_TIMEOUT_MS).emit('ping', { t0 }, (err, ack) => {
      if (err || !ack || !Number.isFinite(ack.server_ms)) return; // 시간 초과·버림: 표본 없음
      samples = [...samples, { t0, t1: now(), server_ms: ack.server_ms }].slice(-PING_COUNT);
      const o = estimateOffset(samples);
      if (o !== null && o !== offset) {
        offset = o;
        onClock(offset);
      }
    });
  }
  function startPings() {
    timers.clearTimeout(pingTimer);
    samples = [];
    let n = 0;
    const next = () => {
      if (!socket.connected) return;
      ping();
      n += 1;
      pingTimer = timers.setTimeout(next, n < PING_COUNT ? PING_GAP_MS : PING_EVERY_MS);
    };
    next();
  }
  function retryLater(ms) {
    timers.clearTimeout(retryTimer);
    retryTimer = timers.setTimeout(() => socket.connect(), ms);
  }

  socket.on('welcome', (w) => {
    id = w.id;
    offset = w.server_ms - now(); // ping 결과가 오기 전까지 쓰는 대략값
    onClock(offset); // 처음 접속·재접속: 바로 맞춤
    lastMove = null; // 다시 이었으면 지금 위치를 처음부터 다시 보냄
    everOnline = true;
    setStatus('online');
    startPings();
    onWelcome(w);
    lastChannelAt = -Infinity;
    timers.clearTimeout(channelTimer);
    if (myChannel !== null) publishChannel(); // 계약 21절: 접속·재접속마다 내 채널(LED 색)
    if (w.music) onMusic(w.music); // 새로 들어온 사람: 지금 곡의 지금 위치부터
  });
  socket.on('music', (m) => onMusic(m)); // 곡이 끝나 room이 다음 곡을 고름
  // #193: 이 연결의 welcome(내 id)을 받기 전 스냅샷은 버린다. 서버는 접속하자마자 나를 스냅샷에 넣는데,
  // 내 id를 모르면 화면이 나를 '다른 사람' 우주복으로 그린다(입장 직후·다시 이은 직후 반투명하게 나타났다 사라지는 내 복제)
  socket.on('snapshot', (snap) => { if (id !== null) onSnapshot(snap); });
  socket.on('disconnect', (reason) => {
    timers.clearTimeout(pingTimer);
    timers.clearTimeout(channelTimer);
    id = null; // 다시 이으면 서버가 새 id를 줌 — 그 welcome 전까지 옛 id로 나를 거르지 않게(#193)
    if (reason === 'io client disconnect') return;
    setStatus('reconnecting');
    if (reason === 'io server disconnect') retryLater(KICK_RETRY_MS); // 이 경우 Socket.IO는 스스로 다시 잇지 않음
  });
  socket.on('connect_error', (err) => {
    if (err && err.message === 'room full') {
      setStatus('full');
      retryLater(FULL_RETRY_MS); // 서버가 거절하면 Socket.IO는 스스로 다시 잇지 않음
    } else {
      setStatus(everOnline ? 'reconnecting' : 'solo'); // 서버가 없거나 네트워크 문제: Socket.IO가 알아서 다시 시도
    }
  });

  function publishChannel() {
    timers.clearTimeout(channelTimer);
    if (status !== 'online') return;
    // 빠르게 여러 번 고르면 마지막 채널만 보내고 서버 초당 2회 상한을 지킨다.
    const wait = 501 - (now() - lastChannelAt);
    if (wait > 0) { channelTimer = timers.setTimeout(publishChannel, wait); return; }
    socket.emit('channel', { ch: myChannel });
    lastChannelAt = now();
  }

  return {
    connect() {
      setStatus('connecting');
      socket.connect();
    },
    get status() {
      return status;
    },
    get id() {
      return id;
    },
    /** 서버 시각 추정(ms) */
    serverNow() {
      return now() + offset;
    },
    /** 위치가 바뀌었을 때만 보냄. 보냈으면 true */
    sendMove(pose) {
      const p = roundPose(pose);
      if (status !== 'online' || !p || samePose(p, lastMove)) return false;
      socket.emit('move', p);
      lastMove = p;
      return true;
    },
    /**
     * 앉기·일어서기(#71, 계약 1·11절). 돌려주는 Promise: 서버 ack({ok:true} | {ok:false,error}),
     * 접속 안 됨이면 {ok:true, solo:true}(혼자 모드는 내 화면에서만 앉음), 시간 초과면 {ok:false, error:'timeout'},
     * 0.5초 안에 다시 보내면 보내지 않고 {ok:false, error:'too_soon'}.
     */
    sendPose(pose, seat) {
      if (status !== 'online') return Promise.resolve({ ok: true, solo: true });
      const t = now();
      if (t - lastPoseAt < POSE_MIN_GAP_MS) return Promise.resolve({ ok: false, error: 'too_soon' });
      lastPoseAt = t;
      return new Promise((resolve) => {
        socket.timeout(POSE_TIMEOUT_MS).emit('pose', { pose, seat }, (err, ack) => {
          resolve(err || !ack || typeof ack.ok !== 'boolean' ? { ok: false, error: 'timeout' } : ack);
        });
      });
    },
    /** 듣는 채널 번호(공용 0~15, 내 음악 −1) — LED 색(계약 21절). 접속 전이면 기억했다가 welcome 때 보냄 */
    sendChannel(ch) {
      if (!Number.isInteger(ch) || ch < -1 || ch > 15) return;
      myChannel = ch;
      publishChannel();
    },
    /** 0.3초 안에 다시 누르면 보내지 않음. 보냈으면 true */
    sendFace(faceId) {
      const t = now();
      if (status !== 'online' || t - lastFaceAt < FACE_MIN_GAP_MS) return false;
      socket.emit('face', { face_id: faceId });
      lastFaceAt = t;
      return true;
    },
  };
}
