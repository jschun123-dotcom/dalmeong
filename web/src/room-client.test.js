// room 접속 상태와 보내는 메시지(계약 1·4절)를 가짜 소켓으로 확인한다. 실제 서버와의 확인은 PR의 수동 시험.
import { describe, expect, it, vi } from 'vitest';
import { FACE_MIN_GAP_MS, FULL_RETRY_MS, POSE_MIN_GAP_MS, createRoomClient } from './room-client.js';

function fakeSocket() {
  const handlers = {};
  const s = {
    connected: false,
    emitted: [],
    connects: 0,
    opts: null,
    on: (ev, fn) => { handlers[ev] = fn; },
    fire: (ev, ...a) => handlers[ev]?.(...a),
    connect: () => { s.connects += 1; },
    emit: (ev, data, ack) => s.emitted.push({ ev, data, ack }),
    timeout: () => ({ emit: (ev, data, ack) => s.emitted.push({ ev, data, ack }) }),
  };
  return s;
}
function setup() {
  vi.useFakeTimers();
  const sock = fakeSocket();
  let clock = 1_000_000;
  const statuses = [];
  const clocks = [];
  const client = createRoomClient({
    ioFn: (opts) => { sock.opts = opts; return sock; },
    now: () => clock,
    timers: globalThis,
    onStatus: (s) => statuses.push(s),
    onClock: (o) => clocks.push(o),
  });
  const welcome = (id = 7) => {
    sock.connected = true;
    sock.fire('welcome', { id, server_ms: clock + 5000, n: 2, max: 30, track: {} });
  };
  return { sock, client, statuses, clocks, welcome, tick: (ms) => { clock += ms; vi.advanceTimersByTime(ms); } };
}

describe('createRoomClient', () => {
  it('경로 /room/socket.io/, 웹소켓, 자동 접속 안 함(입장 때 connect)', () => {
    const { sock } = setup();
    expect(sock.opts).toMatchObject({ path: '/room/socket.io/', transports: ['websocket'], autoConnect: false });
    expect(sock.opts.closeOnBeforeunload).toBe(true); // #202 ⑤ 유령: 페이지를 떠날 때 서버에 바로 알림
  });

  it('connecting → welcome → online, id·대략 시계 차이', () => {
    const { client, statuses, welcome } = setup();
    client.connect();
    welcome(7);
    expect(statuses).toEqual(['connecting', 'online']);
    expect(client.id).toBe(7);
    expect(client.serverNow() - 1_000_000).toBe(5000);
  });

  it('계약 12절: welcome.music과 music 이벤트를 onMusic으로 넘김(music 없는 옛 welcome은 넘기지 않음)', () => {
    vi.useFakeTimers();
    const sock = fakeSocket();
    const got = [];
    const client = createRoomClient({ ioFn: () => sock, now: () => 0, timers: globalThis, onMusic: (m) => got.push(m) });
    client.connect();
    sock.fire('welcome', { id: 1, server_ms: 0, n: 1, max: 30, track: {} });
    expect(got).toEqual([]);
    const a = { track_id: 'a', started_at_ms: 100, duration_ms: 5000 };
    const b = { track_id: 'b', started_at_ms: 8100, duration_ms: 4000 };
    sock.fire('welcome', { id: 1, server_ms: 0, n: 1, max: 30, track: {}, music: a });
    sock.fire('music', b);
    expect(got).toEqual([a, b]);
  });

  it('31번째(connect_error "room full") → full, 15초 뒤 다시 접속 시도', () => {
    const { sock, client, statuses, tick } = setup();
    client.connect();
    sock.fire('connect_error', new Error('room full'));
    expect(statuses.at(-1)).toBe('full');
    const before = sock.connects;
    tick(FULL_RETRY_MS - 1);
    expect(sock.connects).toBe(before);
    tick(1);
    expect(sock.connects).toBe(before + 1);
  });

  it('끊김 → reconnecting, 서버가 끊으면(io server disconnect) 직접 다시 접속', () => {
    const { sock, client, statuses, welcome, tick } = setup();
    client.connect();
    welcome();
    sock.fire('disconnect', 'transport close');
    expect(statuses.at(-1)).toBe('reconnecting');
    const before = sock.connects;
    sock.fire('disconnect', 'io server disconnect');
    tick(5000);
    expect(sock.connects).toBe(before + 1);
    welcome();
    expect(statuses.at(-1)).toBe('online');
  });

  it('room이 없으면(한 번도 못 이음) solo, 나중에 room이 생기면 online', () => {
    const { sock, client, statuses, welcome } = setup();
    client.connect();
    sock.fire('connect_error', new Error('xhr poll error'));
    expect(statuses.at(-1)).toBe('solo');
    expect(client.sendFace(1)).toBe(false); // 혼자일 땐 보내지 않음
    welcome();
    expect(statuses.at(-1)).toBe('online');
    sock.fire('disconnect', 'transport close');
    sock.fire('connect_error', new Error('xhr poll error')); // 한 번 이었던 뒤의 실패는 끊김
    expect(statuses.at(-1)).toBe('reconnecting');
  });
  it('move: online일 때만, 바뀔 때만, 소수 2자리', () => {
    const { sock, client, welcome } = setup();
    expect(client.sendMove({ x: 1, y: 0, z: 0, yaw: 0 })).toBe(false); // 접속 전
    client.connect();
    welcome();
    expect(client.sendMove({ x: 1.234, y: 0, z: -2, yaw: 0.5 })).toBe(true);
    expect(client.sendMove({ x: 1.2349, y: 0, z: -2, yaw: 0.5 })).toBe(false); // 반올림하면 같음
    expect(client.sendMove({ x: 1.3, y: 0, z: -2, yaw: 0.5 })).toBe(true);
    const moves = sock.emitted.filter((e) => e.ev === 'move').map((e) => e.data);
    expect(moves).toEqual([{ x: 1.23, y: 0, z: -2, yaw: 0.5 }, { x: 1.3, y: 0, z: -2, yaw: 0.5 }]);
  });

  it('다시 이으면(welcome) 같은 위치라도 한 번 다시 보냄', () => {
    const { sock, client, welcome } = setup();
    client.connect();
    welcome();
    client.sendMove({ x: 1, y: 0, z: 0, yaw: 0 });
    welcome();
    expect(client.sendMove({ x: 1, y: 0, z: 0, yaw: 0 })).toBe(true);
    expect(sock.emitted.filter((e) => e.ev === 'move')).toHaveLength(2);
  });

  it('pose: {pose, seat}를 보내고 서버 ack를 그대로 돌려줌, 시간 초과·이상한 ack는 timeout(계약 1절)', async () => {
    const { sock, client, welcome, tick } = setup();
    client.connect();
    welcome();
    const p1 = client.sendPose('sit', 4);
    const e1 = sock.emitted.find((e) => e.ev === 'pose');
    expect(e1.data).toEqual({ pose: 'sit', seat: 4 });
    e1.ack(null, { ok: false, error: 'seat_taken' });
    expect(await p1).toEqual({ ok: false, error: 'seat_taken' });
    tick(POSE_MIN_GAP_MS);
    const p2 = client.sendPose('stand', null);
    sock.emitted.filter((e) => e.ev === 'pose')[1].ack(new Error('timeout'));
    expect(await p2).toEqual({ ok: false, error: 'timeout' });
    tick(POSE_MIN_GAP_MS);
    const p3 = client.sendPose('sit', 5);
    sock.emitted.filter((e) => e.ev === 'pose')[2].ack(null, { nope: 1 });
    expect(await p3).toEqual({ ok: false, error: 'timeout' });
  });

  it('pose: 0.5초 안 재전송은 보내지 않음(0.499 / 0.500), 접속 전에는 혼자 모드로 내 화면에서만', async () => {
    const { sock, client, welcome, tick } = setup();
    expect(await client.sendPose('sit', 1)).toEqual({ ok: true, solo: true });
    client.connect();
    welcome();
    client.sendPose('sit', 1);
    tick(POSE_MIN_GAP_MS - 1);
    expect(await client.sendPose('stand', null)).toEqual({ ok: false, error: 'too_soon' });
    tick(1);
    client.sendPose('stand', null);
    expect(sock.emitted.filter((e) => e.ev === 'pose')).toHaveLength(2);
  });

  it('face: {face_id}, 0.3초 안 재입력은 보내지 않음(0.299 / 0.300)', () => {
    const { sock, client, welcome, tick } = setup();
    client.connect();
    welcome();
    expect(client.sendFace(2)).toBe(true);
    tick(FACE_MIN_GAP_MS - 1);
    expect(client.sendFace(3)).toBe(false);
    tick(1);
    expect(client.sendFace(4)).toBe(true);
    expect(sock.emitted.filter((e) => e.ev === 'face').map((e) => e.data)).toEqual([{ face_id: 2 }, { face_id: 4 }]);
  });

  it('onClock: welcome(처음·재접속)마다, ping으로 시계 차이가 바뀔 때만 알림 — 음악이 바로 맞추는 신호(4절)', () => {
    const { sock, client, clocks, welcome, tick } = setup();
    client.connect();
    welcome(); // server_ms = 내 시각 + 5000
    expect(clocks).toEqual([5000]);
    const first = sock.emitted.find((e) => e.ev === 'ping');
    tick(100);
    first.ack(null, { server_ms: 1_000_000 + 3050 }); // RTT 100 → 3000
    expect(clocks).toEqual([5000, 3000]);
    tick(500);
    const second = sock.emitted.filter((e) => e.ev === 'ping')[1];
    tick(100);
    second.ack(null, { server_ms: 1_000_600 + 3050 }); // 같은 RTT, 같은 값 → 알림 없음
    expect(clocks).toEqual([5000, 3000]);
    welcome(); // 재접속: 대략값으로 다시 알림
    expect(clocks).toEqual([5000, 3000, 5000]);
    expect(client.serverNow()).toBe(1_000_700 + 5000); // 100 + 500 + 100 ms 지남
  });

  it('ping: 접속 뒤 {t0}을 보내고, ack의 server_ms로 RTT 최소 표본 시계 차이를 씀', () => {
    const { sock, client, welcome, tick } = setup();
    client.connect();
    welcome();
    const first = sock.emitted.find((e) => e.ev === 'ping');
    expect(first.data).toEqual({ t0: 1_000_000 });
    tick(100); // RTT 100
    first.ack(null, { server_ms: 1_000_000 + 3050 }); // 3050 − 50 = 3000
    expect(client.serverNow() - 1_000_100).toBe(3000);
    tick(500);
    const second = sock.emitted.filter((e) => e.ev === 'ping')[1];
    expect(second.data.t0).toBe(1_000_600);
    tick(20); // RTT 20 → 더 짧은 표본
    second.ack(null, { server_ms: 1_000_600 + 3010 }); // 3010 − 10 = 3000
    expect(client.serverNow() - 1_000_620).toBe(3000);
    second.ack(new Error('timeout')); // 시간 초과는 무시
    expect(client.serverNow() - 1_000_620).toBe(3000);
  });

  describe('#193 내 id를 알기 전 스냅샷은 넘기지 않음(나를 다른 사람으로 그리지 않게)', () => {
    function withSnaps() {
      vi.useFakeTimers();
      const sock = fakeSocket();
      const snaps = [];
      const client = createRoomClient({
        ioFn: () => sock, now: () => 1_000_000, timers: globalThis, onSnapshot: (s) => snaps.push(s),
      });
      const welcome = (id) => { sock.connected = true; sock.fire('welcome', { id, server_ms: 1_000_000, n: 1, max: 30, track: {} }); };
      const snap = (ids) => sock.fire('snapshot', { ts_ms: 1, people: ids.map((id) => ({ id, x: 0, y: 0, z: 0, yaw: 0 })), faces: [] });
      return { sock, client, snaps, welcome, snap };
    }
    it('welcome 전 스냅샷(서버가 이미 나를 넣은 것)은 버리고, welcome 뒤부터 넘김', () => {
      const t = withSnaps();
      t.client.connect();
      t.snap([3]); // 서버 기준 '나'(id 3)가 든 스냅샷이 welcome보다 먼저 옴
      expect(t.snaps).toHaveLength(0);
      expect(t.client.id).toBeNull();
      t.welcome(3);
      t.snap([3]);
      expect(t.snaps).toHaveLength(1);
      expect(t.client.id).toBe(3); // 화면은 이 id로 나를 거름(avatars.applySnapshot)
    });
    it('끊기면 옛 id를 잊고, 다시 이은 뒤 새 welcome 전 스냅샷(새 id의 나)은 버림', () => {
      const t = withSnaps();
      t.client.connect();
      t.welcome(3);
      t.sock.fire('disconnect', 'transport close');
      expect(t.client.id).toBeNull();
      t.snap([5]); // 다시 이은 연결의 나 = 5. 옛 id 3으로 거르면 5가 '다른 사람'으로 그려졌음
      expect(t.snaps).toHaveLength(0);
      t.welcome(5);
      t.snap([5, 8]);
      expect(t.snaps).toHaveLength(1);
      expect(t.client.id).toBe(5);
    });
  });
});



describe('채널 LED 전송 (#182)', () => {
  it('입장 전 채널을 welcome 때 보내고 재접속 때 마지막 채널 재전송', () => {
    const { client, sock, welcome } = setup();
    client.sendChannel(3);
    expect(sock.emitted.filter((m) => m.ev === 'channel')).toEqual([]);
    welcome();
    expect(sock.emitted.filter((m) => m.ev === 'channel').at(-1).data).toEqual({ ch: 3 });
    sock.fire('disconnect', 'transport close');
    client.sendChannel(-1);
    welcome(8);
    expect(sock.emitted.filter((m) => m.ev === 'channel').at(-1).data).toEqual({ ch: -1 });
  });
  it('빠르게 고르면 마지막 값 전송, 서버 초당 2회 상한 준수', () => {
    const { client, sock, welcome, tick } = setup(); welcome();
    client.sendChannel(1); client.sendChannel(2); client.sendChannel(5);
    let sent = sock.emitted.filter((m) => m.ev === 'channel');
    expect(sent.map((m) => m.data.ch)).toEqual([1]);
    tick(501);
    sent = sock.emitted.filter((m) => m.ev === 'channel');
    expect(sent.map((m) => m.data.ch)).toEqual([1, 5]);
    client.sendChannel(0); tick(501);
    expect(sock.emitted.filter((m) => m.ev === 'channel').map((m) => m.data.ch)).toEqual([1, 5, 0]);
  });
  it('범위 밖·잘못된 타입은 보내지 않음', () => {
    const { client, sock, welcome } = setup(); welcome();
    for (const ch of [-2, 16, 1.5, true, '1']) client.sendChannel(ch);
    expect(sock.emitted.filter((m) => m.ev === 'channel')).toEqual([]);
  });
});
