// 한 곡 동시 재생(#11)의 계산만 모은 순수 함수. 계약: docs/contracts-1A.md 4절(결정 010).
// 곡 위치 = (서버 시각 − EPOCH) mod 곡 길이. room에 상태가 없어도 모두가 같은 지점을 듣는다.
// 서버 시각은 room 클라이언트(#10, room-client.js)가 ping 5번 중 RTT 최소 표본으로 보정한 값(room.serverNow)을 쓴다.

/** 고정 기준 시각: 2026-11-24 00:00 UTC (계약 4절 예시). 배포·재시작에도 위치가 안 튐 */
export const EPOCH_MS = Date.UTC(2026, 10, 24, 0, 0, 0);
/** 각 브라우저가 계산값과 이만큼 넘게 어긋나면 그 위치로 맞춘다 */
export const CORRECT_THRESHOLD_MS = 100;
/** 비교 주기 */
export const CHECK_INTERVAL_MS = 2000;
/** 두 브라우저 재생 위치 차이 허용값 */
export const TOLERANCE_MS = 250;
/** 측정 때 두 기록을 짝짓는 최대 시각 차이 */
export const PAIR_WINDOW_MS = 500;

/** 양수 나머지: 기준 시각 이전(음수)도 0 이상 D 미만 */
export function mod(x, d) {
  return ((x % d) + d) % d;
}

/** 서버 시각(ms)에서 곡 위치(ms). 0 ≤ 결과 < durationMs */
export function trackPositionMs(serverMs, durationMs, epochMs = EPOCH_MS) {
  if (!(durationMs > 0)) throw new RangeError('durationMs must be > 0');
  return mod(serverMs - epochMs, durationMs);
}

/** 반복 곡에서 두 위치 사이 순환 거리. 끝과 처음은 가깝다 (0 ≤ 결과 ≤ D/2) */
export function circularDistanceMs(a, b, durationMs) {
  const d = Math.abs(mod(a, durationMs) - mod(b, durationMs));
  return Math.min(d, durationMs - d);
}

/** 부호 있는 순환 차이 target − pos. 양수면 내가 뒤처짐 (−D/2 < 결과 ≤ D/2) */
export function signedDiffMs(target, pos, durationMs) {
  const d = mod(target - pos, durationMs);
  return d > durationMs / 2 ? d - durationMs : d;
}

/** 보정 판단: 순환 거리가 기준(100 ms)을 넘을 때만 */
export function shouldCorrect(myPosMs, targetPosMs, durationMs, thresholdMs = CORRECT_THRESHOLD_MS) {
  return circularDistanceMs(myPosMs, targetPosMs, durationMs) > thresholdMs;
}

/** 측정 결과 판정: 최대 차이 ≤ 250 ms 이면 통과 */
export function withinTolerance(maxDiffMs, toleranceMs = TOLERANCE_MS) {
  return maxDiffMs <= toleranceMs;
}

/**
 * 위치를 옮길 때 소리가 실제로 다시 나기까지 늦는 만큼을 미리 앞당기는 값(ms).
 * 보정 직후 다음 비교에서 잰 차이(양수 = 아직 뒤처짐)를 더해 다음 보정에 쓴다. 0~400 ms로 묶음.
 */
export function nextSeekLeadMs(prevLeadMs, lagAfterSeekMs) {
  if (!Number.isFinite(lagAfterSeekMs) || Math.abs(lagAfterSeekMs) > 1000) return prevLeadMs; // 엉뚱한 값은 무시
  return Math.min(400, Math.max(0, prevLeadMs + lagAfterSeekMs));
}

/** 측정용 공통 기준: base = (wall_ms − pos_ms) mod D. 같은 PC 시계라 base가 같으면 같은 지점 */
export function syncBase(wallMs, posMs, durationMs) {
  return mod(wallMs - posMs, durationMs);
}

/**
 * 두 브라우저의 `?debug=sync` 기록([{wall_ms, pos_ms}])으로 최대 차이(ms).
 * A의 각 줄과 wall_ms가 가장 가까운(500 ms 이내) B의 줄을 짝짓고, base의 순환 거리. 짝이 없으면 뺌. 짝이 하나도 없으면 null.
 */
export function maxSyncDiffMs(logA, logB, durationMs, pairWindowMs = PAIR_WINDOW_MS) {
  let max = null;
  for (const a of logA) {
    let best = null;
    for (const b of logB) {
      const gap = Math.abs(b.wall_ms - a.wall_ms);
      if (gap <= pairWindowMs && (!best || gap < best.gap)) best = { gap, b };
    }
    if (!best) continue;
    const d = circularDistanceMs(syncBase(a.wall_ms, a.pos_ms, durationMs), syncBase(best.b.wall_ms, best.b.pos_ms, durationMs), durationMs);
    if (max === null || d > max) max = d;
  }
  return max;
}

// ── 계약 12절: 공용 채널은 room이 고른 곡을 {track_id, started_at_ms, duration_ms}로 알린다 ──

/** room이 보낸 music이 쓸 수 있는 모양인지(모르는 모양은 무시하고 소리 없음) */
export function isValidMusic(m) {
  return (
    !!m &&
    typeof m === 'object' &&
    typeof m.track_id === 'string' &&
    m.track_id.length > 0 &&
    Number.isFinite(m.started_at_ms) &&
    Number.isFinite(m.duration_ms) &&
    m.duration_ms > 0
  );
}

/**
 * 공용 채널 곡 위치(12절). 위치 = 서버 시각 − started_at_ms.
 * < 0 → 'gap'(곡 사이 쉼, posMs는 음수: 시작까지 남은 시간), ≥ duration → 'ended'(다음 곡을 기다림), 그 밖 → 'play'.
 */
export function publicPosition(serverMs, music) {
  const posMs = serverMs - music.started_at_ms;
  if (posMs < 0) return { phase: 'gap', posMs };
  if (posMs >= music.duration_ms) return { phase: 'ended', posMs };
  return { phase: 'play', posMs };
}
