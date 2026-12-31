import { describe, expect, it, vi } from 'vitest';

vi.mock('./hud-dock.css', () => ({}));
const { DOCK, DOCK_ORDER, settingsLayout } = await import('./hud-dock.js');

describe('settingsLayout: 설정 패널이 오른쪽 아래 줄을 가리지 않게', () => {
  it('창이 넉넉하면 패널 끝 = 창 높이 − 위 48 − dock − 간격 12', () => {
    // 900 − 48 − 200 − 12 = 640
    expect(settingsLayout(900, 200)).toEqual({ maxHeight: 640, overlap: false });
  });

  it('패널 끝 + 간격이 dock 위쪽을 넘지 않는다(경계)', () => {
    for (const [vh, dh] of [[700, 150], [1080, 260], [600, 300]]) {
      const { maxHeight, overlap } = settingsLayout(vh, dh);
      if (!overlap) expect(DOCK.panelTop + maxHeight + DOCK.gap).toBeLessThanOrEqual(vh - dh);
    }
  });

  it('정확히 최소 높이(220)면 아직 겹치지 않음, 1px 모자라면 겹침 모드', () => {
    const dh = 900 - DOCK.panelTop - DOCK.gap - DOCK.minPanel; // 620
    expect(settingsLayout(900, dh)).toEqual({ maxHeight: 220, overlap: false });
    expect(settingsLayout(900, dh + 1)).toEqual({ maxHeight: 900 - 48 - 12, overlap: true });
  });

  it('dock이 없으면(높이 0) 원래 값에서 간격만 뺌', () => {
    expect(settingsLayout(800, 0).maxHeight).toBe(800 - 48 - 12);
  });

  it('아주 낮은 창에서도 음수가 아님', () => {
    expect(settingsLayout(30, 100)).toEqual({ maxHeight: 0, overlap: true });
  });

  it('쌓는 순서: 라디오가 맨 위, 안내가 맨 아래', () => {
    expect(DOCK_ORDER[0]).toBe('radio');
    expect(DOCK_ORDER.at(-1)).toBe('hint');
  });
});
