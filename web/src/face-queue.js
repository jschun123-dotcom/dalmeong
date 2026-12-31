// 표정 표시·소리 규칙 (계약 1절 "표정 표시", 결정 008 덧붙임 "느긋함"). 시각은 모두 ms, 순수 계산.
//   - 한 표정은 최소 3.5초 유지. 유지 중에 새 표정이 오면 마지막 하나만 대기(중간 것은 버림)
//   - 소리: 장면 전체 동시 최대 3개, 한 사람은 1개. 넘으면 소리만 생략(표정은 바뀜)

export const FACE_HOLD_MS = 3500;
export const FACE_FADE_MS = 800; // 바뀔 때 LED 밝기 전환 시간(led-faces.js가 씀)
export const MAX_SCENE_SOUNDS = 3;

export function createFaceQueue() {
  return { current: null, since: -Infinity, pending: null };
}

/** 새 표정이 들어옴. 지금 바로 바뀌면 그 face_id, 대기하면 null */
export function pushFace(q, faceId, now) {
  if (q.current === null || now - q.since >= FACE_HOLD_MS) {
    q.current = faceId;
    q.since = now;
    q.pending = null;
    return faceId;
  }
  q.pending = faceId;
  return null;
}

/** 매 프레임. 유지가 끝났고 대기한 표정이 있으면 그것으로 바꾸고 face_id를 돌려줌 */
export function tickFace(q, now) {
  if (q.pending === null || now - q.since < FACE_HOLD_MS) return null;
  const next = q.pending;
  q.current = next;
  q.since = now;
  q.pending = null;
  return next;
}

// '잠'(6번) 유지(사람 11/22, 결정 018 끝): 다른 표정이 오거나 그 사람이 움직일 때까지. 내 화면·다른 사람 화면이 같은 규칙
// (다른 사람은 스냅샷 위치로 판단 — room 계약은 그대로)
export const WAKE_MOVE_M = 0.05;

/** 유지 표정이 시작된 자리(anchor)에서 수평으로 WAKE_MOVE_M 넘게 옮겼거나 땅에서 떴으면 true */
export function movedSince(anchor, x, z, airborne = false) {
  return !!anchor && (airborne || Math.hypot(x - anchor.x, z - anchor.z) > WAKE_MOVE_M);
}

export function createSoundLimiter(max = MAX_SCENE_SOUNDS) {
  return { max, playing: [] }; // [{person, until}]
}

/** person의 소리를 지금 낼 수 있으면 자리를 잡고 true */
export function trySound(l, person, now, durationMs) {
  l.playing = l.playing.filter((p) => p.until > now);
  if (l.playing.length >= l.max || l.playing.some((p) => p.person === person)) return false;
  l.playing.push({ person, until: now + durationMs });
  return true;
}
