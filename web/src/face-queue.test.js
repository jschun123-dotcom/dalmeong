// 계약 1절 "표정 표시" 테스트 경계값 표 그대로: 최소 3.5초 유지, 마지막 하나만 대기, 소리는 장면 3개·사람당 1개.
import { describe, expect, it } from 'vitest';
import { FACE_HOLD_MS, createFaceQueue, createSoundLimiter, movedSince, pushFace, tickFace, trySound } from './face-queue.js';

/** 0~endMs를 10 ms 간격으로 돌며 [시각, 보이는 표정] 기록 */
function runFaces(events, endMs) {
  const q = createFaceQueue();
  const shown = [];
  for (let t = 0; t <= endMs; t += 10) {
    for (const [at, face] of events) if (at === t) pushFace(q, face, t);
    tickFace(q, t);
    shown.push([t, q.current]);
  }
  return (t) => shown.find(([at]) => at === t)[1];
}

describe('표정 표시 (최소 3.5초 유지)', () => {
  it('A(0초) → B(1초) → C(2초): A가 0~3.5초, 그 뒤 C (B는 건너뜀)', () => {
    const A = 1, B = 2, C = 3;
    const at = runFaces([[0, A], [1000, B], [2000, C]], 8000);
    expect(at(0)).toBe(A);
    expect(at(3490)).toBe(A);
    expect(at(3500)).toBe(C);
    expect(at(8000)).toBe(C);
    // B는 한 번도 보이지 않음
    const q = createFaceQueue();
    expect(pushFace(q, A, 0)).toBe(A);
    expect(pushFace(q, B, 1000)).toBeNull();
    expect(pushFace(q, C, 2000)).toBeNull();
    expect(tickFace(q, 3499)).toBeNull();
    expect(tickFace(q, 3500)).toBe(C);
  });
  it('A(0초) → B(5초): A가 0~5초, B는 5초부터 바로', () => {
    const at = runFaces([[0, 1], [5000, 2]], 6000);
    expect(at(4990)).toBe(1);
    expect(at(5000)).toBe(2);
  });
  it('유지가 정확히 끝나는 순간(3.5초)에 온 표정은 바로 바뀜', () => {
    const q = createFaceQueue();
    pushFace(q, 1, 0);
    expect(pushFace(q, 4, FACE_HOLD_MS)).toBe(4);
  });
  it('대기 중인 표정이 없으면 tick은 아무것도 바꾸지 않음', () => {
    const q = createFaceQueue();
    pushFace(q, 6, 0);
    expect(tickFace(q, 99999)).toBeNull();
    expect(q.current).toBe(6);
  });
});

describe('표정 소리 상한', () => {
  it('4명 동시: 소리 3개만', () => {
    const l = createSoundLimiter();
    const played = [1, 2, 3, 4].map((id) => trySound(l, id, 0, 2000));
    expect(played).toEqual([true, true, true, false]);
  });
  it('한 사람은 소리 1개: 자기 소리가 끝나기 전엔 새 소리 없음, 끝나면 다시', () => {
    const l = createSoundLimiter();
    expect(trySound(l, 7, 0, 2000)).toBe(true);
    expect(trySound(l, 7, 1999, 2000)).toBe(false);
    expect(trySound(l, 7, 2000, 2000)).toBe(true);
  });
  it('하나가 끝나면 자리가 남', () => {
    const l = createSoundLimiter();
    trySound(l, 1, 0, 1000);
    trySound(l, 2, 0, 3000);
    trySound(l, 3, 0, 3000);
    expect(trySound(l, 4, 500, 1000)).toBe(false);
    expect(trySound(l, 4, 1000, 1000)).toBe(true);
  });
});

describe("movedSince: '잠' 유지 중 움직였는지 (기준 WAKE_MOVE_M = 0.05 m)", () => {
  const at = { x: 1, z: 2 };
  it('수평 0.05 m까지는 그대로, 넘으면 깸, 땅에서 뜨면(점프) 깸, 기준 없으면 false', () => {
    expect(movedSince(at, 1.049, 2)).toBe(false);
    expect(movedSince(at, 1, 2.0501)).toBe(true);
    expect(movedSince(at, 1.02, 2.03)).toBe(false); // 0.036 m
    expect(movedSince(at, 1, 2, true)).toBe(true);
    expect(movedSince(null, 9, 9, true)).toBe(false);
  });
});
