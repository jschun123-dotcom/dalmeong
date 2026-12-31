// 처음 받는 양 줄이기(#99 ④): 첫 화면 판정, 해가 화면 가까이 왔는지
import { describe, expect, it } from 'vitest';
import { FIRST_SCREEN, firstScreenDone, sunNearView, whenFirstScreen } from './load-order.js';

const DEG = Math.PI / 180;

describe('firstScreenDone', () => {
  it('준비되면 바로, 아니면 6초에서', () => {
    expect(firstScreenDone(true, 0)).toBe(true);
    expect(firstScreenDone(false, FIRST_SCREEN.timeoutMs - 1)).toBe(false);
    expect(firstScreenDone(false, FIRST_SCREEN.timeoutMs)).toBe(true);
  });
});

describe('whenFirstScreen', () => {
  it('준비될 때까지 기다리고, 준비되면 풀림', async () => {
    let t = 0;
    let ready = false;
    let waits = 0;
    const p = whenFirstScreen(() => ready, { now: () => t, wait: async (ms) => { t += ms; waits++; if (waits === 3) ready = true; } });
    await p;
    expect(waits).toBe(3);
    expect(t).toBe(3 * FIRST_SCREEN.pollMs);
  });
  it('끝내 준비되지 않아도 6초 뒤 풀림', async () => {
    let t = 0;
    // 시간 제한이 빠지면 끝없이 기다리므로, 제한의 두 배에서 멈추고 실패로 본다
    await whenFirstScreen(() => false, { now: () => t, wait: async (ms) => { t += ms; if (t > 2 * FIRST_SCREEN.timeoutMs) throw new Error('시간 제한 없음'); } });
    expect(t).toBe(FIRST_SCREEN.timeoutMs);
  });
});

describe('sunNearView', () => {
  const half = 30 * DEG; // 화면 반대각 30°
  it('화면 안·가장자리 30° 안쪽은 받음, 등 뒤는 안 받음', () => {
    expect(sunNearView(0, half)).toBe(true);
    expect(sunNearView(59 * DEG, half)).toBe(true);
    expect(sunNearView(60 * DEG, half)).toBe(false);
    expect(sunNearView(142 * DEG, half)).toBe(false); // 기본 '등 뒤 비스듬히 위'
  });
});
