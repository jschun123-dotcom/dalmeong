// 앉기·일어서기를 서버와 맞추기(#71, 계약 1·11절, Codex 검토 4969fd2 '높음' 2건).
// 내가 원하는 자세(want)와 서버가 ack로 확인한 자세(server)를 따로 들고, 다르면 보내서 맞춘다.
// - 일어서기는 바로 화면에 반영하고, 0.5초 간격(too_soon)·상한(rate_limited)·시간 초과면 잠시 뒤 다시 보낸다
//   → 앉은 직후 F로 일어나도 서버에 '일어서기'가 반드시 간다(자리가 계속 점유되지 않음).
// - 앉기는 서버가 승인해야 화면에 앉는다(혼자 모드는 내 화면에서만 바로).
// - 접속이 끊기면 서버 쪽 자세는 모르는 것(null)으로 보고, 다시 online이 되면(재접속·혼자 → 온라인) 앉아 있던 자리를
//   다시 요청한다. 그 사이 누가 앉았으면(seat_taken) 일어선다.
import { POSE_MIN_GAP_MS } from './room-client.js';

export const SEAT_RETRY_MS = 1000; // 시간 초과·상한일 때 다시 보내기까지

/**
 * @param client room 클라이언트(status, sendPose)
 * @param onRejected(seat) 자리가 이미 찼을 때(빛을 끄는 데 씀)
 */
export function createSeatPose({ client, onRejected = () => {}, timers = globalThis }) {
  let want = null; // 원하는 자리(null = 서 있음)
  let server = null; // 서버가 확인한 자리(null = 서 있음 또는 모름 — 새 연결은 늘 서 있음)
  let busy = false;
  let timer = 0;
  const online = () => client.status === 'online';

  async function pump() {
    if (busy || !online() || want === server) return;
    busy = true;
    const target = want;
    const ack = await client.sendPose(target === null ? 'stand' : 'sit', target);
    busy = false;
    if (ack.solo) return; // 그 사이 끊김: 다시 online이 되면 맞춤
    if (ack.ok) {
      server = target;
    } else if (ack.error === 'seat_taken' || ack.error === 'invalid') {
      if (want === target && target !== null) {
        want = null; // 자리를 못 얻음: 선 채로
        onRejected(target);
      }
      if (target === null) server = null; // 서기가 거절될 일은 없지만, 되풀이하지 않게
    } else {
      // too_soon · rate_limited · timeout: 잠시 뒤 다시(그때의 want로)
      timers.clearTimeout(timer);
      timer = timers.setTimeout(pump, ack.error === 'too_soon' ? POSE_MIN_GAP_MS : SEAT_RETRY_MS);
      return;
    }
    pump(); // 기다리는 동안 want가 바뀌었으면 이어서
  }

  return {
    sit(seat) {
      want = seat;
      pump();
    },
    stand() {
      want = null;
      pump();
    },
    /** room 상태가 바뀔 때(onStatus). online이 아니면 서버 쪽 자세를 잊고, online이 되면 원하는 자세를 다시 요청 */
    onStatus(s) {
      if (s !== 'online') {
        server = null;
        return;
      }
      server = null; // 새 연결: 서버는 나를 서 있는 사람으로 안다
      pump();
    },
    /** 화면에 보일 자리: 서기는 바로, 앉기는 서버 승인 뒤(혼자 모드·끊긴 동안은 원하는 대로) */
    get seat() {
      if (want === null) return null;
      return !online() || server === want ? want : null;
    },
    stats: () => ({ want, server, busy }),
  };
}
