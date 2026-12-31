// #170: 사진을 그리기 밖에서 풀어 둠(createImageBitmap, 위아래 미리 뒤집음) — 방향·실패·되돌림 계약
import { describe, expect, it, vi } from 'vitest';
import { BITMAP_OPTIONS, loadImageTexture } from './image-texture.js';

const okFetch = (blob = 'BLOB') => vi.fn(async () => ({ ok: true, blob: async () => blob }));

describe('loadImageTexture', () => {
  it('받은 사진을 미리 위아래 뒤집어 풀고(flipY 옵션), 텍스처는 flipY 끔 — 보통 방법과 같은 방향', async () => {
    const bitmap = { close: vi.fn() };
    const createBitmap = vi.fn(async () => bitmap);
    const tex = await loadImageTexture('/a.jpg', { fetchImpl: okFetch(), createBitmap });
    expect(createBitmap).toHaveBeenCalledWith('BLOB', BITMAP_OPTIONS);
    expect(BITMAP_OPTIONS.imageOrientation).toBe('flipY');
    expect(tex.image).toBe(bitmap);
    expect(tex.flipY).toBe(false);
    expect(tex.version).toBeGreaterThan(0); // needsUpdate
  });
  it('버리면 풀어 둔 사진 메모리도 돌려줌', async () => {
    const bitmap = { close: vi.fn() };
    const tex = await loadImageTexture('/a.jpg', { fetchImpl: okFetch(), createBitmap: async () => bitmap });
    tex.dispose();
    expect(bitmap.close).toHaveBeenCalledTimes(1);
  });
  it('받기 실패(404)면 약속이 실패 — 부르는 쪽이 건너뜀', async () => {
    const fetchImpl = async () => ({ ok: false, status: 404 });
    await expect(loadImageTexture('/x.jpg', { fetchImpl, createBitmap: async () => ({}) })).rejects.toThrow('404');
  });
  it('createImageBitmap이 없는 브라우저는 보통 방법', async () => {
    const fallbackLoad = vi.fn(async () => 'TEX');
    expect(await loadImageTexture('/a.jpg', { fetchImpl: okFetch(), createBitmap: null, fallbackLoad })).toBe('TEX');
    expect(fallbackLoad).toHaveBeenCalledWith('/a.jpg');
  });
});
