// 준비가 끝난 뒤 보여 주기(#170 ③): 준비 끝 + 프레임 간격 고름 → 밝아지기 시작, 아무리 늦어도 6초
import { describe, expect, it } from 'vitest';
import { READY, createReadyGate, markTasksDone, stepReadyGate } from './ready-gate.js';

/** 시각 0에 들어가서 fps로 frames장 그림. doneAt(초)에 준비 끝. 밝아지기 시작한 시각(초)을 돌려줌 */
function run({ intervalMs = 33, doneAt = 1, until = 10, spikeAt = null }) {
  const g = createReadyGate(0);
  for (let t = 0; t <= until; t += intervalMs / 1000) {
    if (t >= doneAt) g.tasksDone = true;
    const iv = spikeAt !== null && Math.abs(t - spikeAt) < intervalMs / 2000 ? 400 : intervalMs;
    if (stepReadyGate(g, t, iv)) return g;
  }
  return g;
}

describe('준비 관문', () => {
  it('준비가 끝나고 고른 프레임 10장(30 fps) 뒤 밝아지기 시작', () => {
    const g = run({ intervalMs: 33, doneAt: 1.5 });
    expect(g.why).toBe('stable');
    expect(g.readyAt).toBeGreaterThan(1.5 + 9 * 0.033 - 1e-9);
    expect(g.readyAt).toBeLessThan(1.5 + 12 * 0.033);
  });
  it('준비 전의 고른 프레임은 세지 않음', () => {
    const g = run({ intervalMs: 33, doneAt: 3 });
    expect(g.readyAt).toBeGreaterThan(3);
  });
  it('준비 뒤 끊긴 프레임(0.4초)이 있으면 그 뒤 10장을 다시 기다림', () => {
    const g = run({ intervalMs: 33, doneAt: 1, spikeAt: 1.1 });
    expect(g.readyAt).toBeGreaterThan(1.1 + 9 * 0.033);
  });
  it('계속 느리면(10 fps) 6초에 밝아지기 시작', () => {
    const g = run({ intervalMs: 100, doneAt: 0.5 });
    expect(g.why).toBe('timeout');
    expect(g.readyAt).toBeGreaterThanOrEqual(READY.maxSec);
    expect(g.readyAt).toBeLessThan(READY.maxSec + 0.11);
  });
  it('준비가 안 끝나도(받기 실패) 6초에', () => {
    const g = run({ intervalMs: 33, doneAt: Infinity });
    expect(g.why).toBe('timeout');
    expect(g.readyAt).toBeLessThan(READY.maxSec + 0.04);
  });
  it('한 번 밝아지기 시작하면 계속 true(다시 어두워지지 않음)', () => {
    const g = run({ intervalMs: 33, doneAt: 0 });
    expect(stepReadyGate(g, 20, 999)).toBe(true);
    expect(g.why).toBe('stable');
  });
});

describe('준비 작업 모두 끝나기(Codex 검토 #248 ①)', () => {
  const tick = () => new Promise((r) => setTimeout(r, 0));
  it('하나가 먼저 실패해도 나머지가 끝나기 전에는 준비 끝이 아님', async () => {
    const g = createReadyGate(0);
    let finish;
    const slow = new Promise((r) => { finish = r; });
    const done = markTasksDone(g, [Promise.reject(new Error('실패')), slow]);
    await tick();
    expect(g.tasksDone).toBe(false);
    finish();
    await done;
    expect(g.tasksDone).toBe(true);
  });
  it('모두 실패해도 준비 끝(막지 않음)', async () => {
    const g = createReadyGate(0);
    await markTasksDone(g, [Promise.reject(new Error('a')), Promise.reject(new Error('b'))]);
    expect(g.tasksDone).toBe(true);
  });
});
