// room과 주고받는 값의 순수 계산 (계약: docs/contracts-1A.md 1·4·7절). DOM·소켓과 무관해 테스트할 수 있다.
//   - 보낼 위치 다듬기(소수 2자리, 범위 안으로)와 "바뀔 때만 보내기" 판단
//   - ping으로 서버 시계 차이 구하기(RTT가 가장 짧은 표본)
//   - 다른 사람 위치 보간: 스냅샷의 ts_ms(서버 시각) 기준으로 조금 늦게(INTERP_DELAY_MS) 따라 그린다 → 끊김 없이 느긋하게

export const LIMITS = { xz: 50, yMin: 0, yMax: 20, yaw: 3.15, head: 1.22 }; // head: 계약 19절(고개 ±70°를 2자리로)
export const INTERP_DELAY_MS = 250; // 스냅샷 2.5개만큼 늦게 그림(하나 놓쳐도 부드럽게)
const KEEP_MS = 1500; // 보간 버퍼에 남겨 둘 과거

const round2 = (v) => Math.round(v * 100) / 100;
const clampTo = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/** 각도를 (−π, π]로 */
export function wrapAngle(a) {
  const t = (a + Math.PI) % (2 * Math.PI);
  return (t <= 0 ? t + 2 * Math.PI : t) - Math.PI;
}

/**
 * 서버로 보낼 move: 계약 범위 안, 소수 2자리. 숫자가 아니면 null(보내지 않음).
 * head(몸 기준 고개 각도, 계약 19절)는 있을 때만 붙인다: ±1.22로 자르고 2자리. 숫자가 아니면 head만 뺀다.
 * jet(분사 중, 계약 23절)은 true일 때만 붙인다(없으면 분사 아님).
 */
export function roundPose({ x, y, z, yaw, head, jet }) {
  if (![x, y, z, yaw].every(Number.isFinite)) return null;
  const p = {
    x: round2(clampTo(x, -LIMITS.xz, LIMITS.xz)),
    y: round2(clampTo(y, LIMITS.yMin, LIMITS.yMax)),
    z: round2(clampTo(z, -LIMITS.xz, LIMITS.xz)),
    yaw: round2(clampTo(wrapAngle(yaw), -LIMITS.yaw, LIMITS.yaw)),
  };
  if (Number.isFinite(head)) p.head = round2(clampTo(head, -LIMITS.head, LIMITS.head)) + 0; // +0: −0을 0으로
  if (jet === true) p.jet = true;
  return p;
}

export function samePose(a, b) {
  return !!a && !!b && a.x === b.x && a.y === b.y && a.z === b.z && a.yaw === b.yaw && (a.head ?? 0) === (b.head ?? 0) && !!a.jet === !!b.jet;
}

/**
 * 시계 차이(서버 − 내 시계, ms). 계약 4절: 표본 중 RTT가 가장 짧은 것으로 server_ms − (t0 + RTT/2).
 * samples: [{t0, t1, server_ms}] (t0 보낸 시각, t1 ack 받은 시각). 표본이 없으면 null
 */
export function estimateOffset(samples) {
  let best = null;
  for (const s of samples) {
    const rtt = s.t1 - s.t0;
    if (!(rtt >= 0)) continue;
    if (!best || rtt < best.rtt) best = { rtt, offset: s.server_ms - (s.t0 + rtt / 2) };
  }
  return best ? best.offset : null;
}

/** 한 사람의 위치 기록. push(ts_ms, pose), sample(서버 시각) → 그 시각의 위치(사이 값은 선형, yaw는 짧은 쪽으로) */
export function createInterp() {
  const buf = [];
  return {
    push(t, pose) {
      if (buf.length && t <= buf[buf.length - 1].t) return; // 같은·오래된 시각은 무시
      buf.push({ t, x: pose.x, y: pose.y, z: pose.z, yaw: pose.yaw, head: Number.isFinite(pose.head) ? pose.head : 0, jet: pose.jet === true });
      while (buf.length > 2 && buf[1].t < t - KEEP_MS) buf.shift();
    },
    sample(t) {
      if (!buf.length) return null;
      const first = buf[0];
      const last = buf[buf.length - 1];
      if (t <= first.t) return { ...first };
      if (t >= last.t) return { ...last }; // 앞질러 예측하지 않음(멈출 때 넘어가지 않게)
      let i = buf.length - 2;
      while (buf[i].t > t) i--;
      const a = buf[i];
      const b = buf[i + 1];
      const k = (t - a.t) / (b.t - a.t);
      return {
        t,
        x: a.x + (b.x - a.x) * k,
        y: a.y + (b.y - a.y) * k,
        z: a.z + (b.z - a.z) * k,
        yaw: wrapAngle(a.yaw + wrapAngle(b.yaw - a.yaw) * k),
        head: a.head + (b.head - a.head) * k, // ±1.22 안이라 감기지 않음 → 그냥 선형
        jet: a.jet || b.jet, // 짧은 분사도 놓치지 않게(둘 중 하나라도 분사면)
      };
    },
    get size() {
      return buf.length;
    },
  };
}
