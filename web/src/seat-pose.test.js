// 앉기·일어서기 서버 맞추기(계약 1·11절, Codex 검토 4969fd2 '높음' 2건의 회귀 시험).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POSE_MIN_GAP_MS } from './room-client.js';
import { SEAT_RETRY_MS, createSeatPose } from './seat-pose.js';

/** 가짜 room 클라이언트: 서버 규칙(0.5초 간격, 남이 앉은 자리 거절)을 흉내. sent에 실제로 보낸 것 */
function fakeClient({ status = 'online', others = new Set() } = {}) {
  const c = {
    status,
    sent: [],
    serverSeat: null,
    lastAt: -Infinity,
    others,
    dropAcks: false,
    sendPose(pose, seat) {
      if (c.status !== 'online') return Promise.resolve({ ok: true, solo: true });
      const t = Date.now();
      if (t - c.lastAt < POSE_MIN_GAP_MS) return Promise.resolve({ ok: false, error: 'too_soon' });
      c.lastAt = t;
      c.sent.push([pose, seat]);
      if (c.dropAcks) return Promise.resolve({ ok: false, error: 'timeout' });
      if (seat !== null && c.others.has(seat)) return Promise.resolve({ ok: false, error: 'seat_taken' });
      c.serverSeat = pose === 'stand' ? null : seat;
      return Promise.resolve({ ok: true });
    },
  };
  return c;
}
const flush = () => vi.advanceTimersByTimeAsync(0);

afterEach(() => vi.useRealTimers());

describe('createSeatPose', () => {
  it('앉기는 서버 승인 뒤 화면에 앉음', async () => {
    vi.useFakeTimers();
    const client = fakeClient();
    const sp = createSeatPose({ client });
    sp.sit(4);
    expect(sp.seat).toBe(null); // 아직 ack 전
    await flush();
    expect(sp.seat).toBe(4);
    expect(client.serverSeat).toBe(4);
  });

  it('높음 ①: 앉은 직후(0.5초 안) F로 일어나도 서버에 일어서기가 감 → 자리가 비워짐', async () => {
    vi.useFakeTimers();
    const client = fakeClient();
    const sp = createSeatPose({ client });
    sp.sit(4);
    await flush();
    await vi.advanceTimersByTimeAsync(100);
    sp.stand(); // 100 ms 뒤: 서버 간격(0.5초) 안
    expect(sp.seat).toBe(null); // 화면은 바로 섬
    await flush();
    expect(client.serverSeat).toBe(4); // 아직 못 보냄(too_soon)
    await vi.advanceTimersByTimeAsync(POSE_MIN_GAP_MS);
    expect(client.serverSeat).toBe(null);
    expect(client.sent).toEqual([['sit', 4], ['stand', null]]);
  });

  it('앉기 요청 중에 걸어서 일어나면, 승인된 앉기 뒤에 일어서기를 이어 보냄', async () => {
    vi.useFakeTimers();
    const client = fakeClient();
    const sp = createSeatPose({ client });
    sp.sit(2);
    sp.stand(); // ack 오기 전
    await flush();
    await vi.advanceTimersByTimeAsync(POSE_MIN_GAP_MS);
    expect(client.serverSeat).toBe(null);
    expect(sp.seat).toBe(null);
  });

  it('시간 초과면 1초 뒤 다시 보냄', async () => {
    vi.useFakeTimers();
    const client = fakeClient();
    client.dropAcks = true;
    const sp = createSeatPose({ client });
    sp.sit(1);
    await flush();
    expect(sp.seat).toBe(null);
    client.dropAcks = false;
    await vi.advanceTimersByTimeAsync(SEAT_RETRY_MS);
    expect(sp.seat).toBe(1);
  });

  it('남이 앉은 자리: 선 채로, onRejected', async () => {
    vi.useFakeTimers();
    const rejected = [];
    const client = fakeClient({ others: new Set([3]) });
    const sp = createSeatPose({ client, onRejected: (s) => rejected.push(s) });
    sp.sit(3);
    await flush();
    expect(sp.seat).toBe(null);
    expect(rejected).toEqual([3]);
  });

  it('높음 ②: 재접속하면 앉아 있던 자리를 서버에 다시 요청', async () => {
    vi.useFakeTimers();
    const client = fakeClient();
    const sp = createSeatPose({ client });
    sp.sit(5);
    await flush();
    client.status = 'reconnecting';
    sp.onStatus('reconnecting');
    client.serverSeat = null; // 새 연결: 서버는 서 있는 사람으로 앎
    expect(sp.seat).toBe(5); // 끊긴 동안은 그대로 앉아 있음
    await vi.advanceTimersByTimeAsync(POSE_MIN_GAP_MS);
    client.status = 'online';
    sp.onStatus('online');
    expect(sp.seat).toBe(null); // 서버 확인 전에는 앉은 것으로 보지 않음
    await flush();
    expect(client.serverSeat).toBe(5);
    expect(sp.seat).toBe(5);
  });

  it('높음 ②: 혼자 모드에서 앉았다가 온라인이 되면 요청, 그 자리를 남이 차지했으면 일어섬', async () => {
    vi.useFakeTimers();
    const rejected = [];
    const client = fakeClient({ status: 'solo', others: new Set([7]) });
    const sp = createSeatPose({ client, onRejected: (s) => rejected.push(s) });
    sp.sit(7);
    await flush();
    expect(sp.seat).toBe(7); // 혼자 모드: 내 화면에서만 앉음
    expect(client.sent).toEqual([]);
    client.status = 'online';
    sp.onStatus('online');
    await flush();
    expect(client.sent).toEqual([['sit', 7]]);
    expect(sp.seat).toBe(null);
    expect(rejected).toEqual([7]);
  });

  it('서 있는 채로 재접속하면 아무것도 보내지 않음', async () => {
    vi.useFakeTimers();
    const client = fakeClient();
    const sp = createSeatPose({ client });
    sp.onStatus('online');
    await flush();
    expect(client.sent).toEqual([]);
  });
});
