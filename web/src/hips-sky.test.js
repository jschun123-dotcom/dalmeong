// 계약(#396 검토 2/2): 멈춘 채 하늘만 돌아 타일 수 상한(40장)을 넘어 단계가 내려가도 사진이 숨지 않음.
// 그리기(hips-sky.js)를 가짜 three·가짜 받기로 돌려 봄 — 규칙: 타일 수 때문에 단계를 내릴 때는 새 단계 타일이
// 다 겹칠 때까지 지난 단계를 그대로 그리고 새 단계는 받기·겹치기만(사진 보이기 정도는 그대로 1).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShaderChunk } from 'three';
import { HIPS, countInView, hipsOrder } from './hips.js';
import { createHipsSky } from './hips-sky.js';

const DEG = Math.PI / 180;
const eq = (ra, dec) => [Math.cos(dec * DEG) * Math.cos(ra * DEG), Math.cos(dec * DEG) * Math.sin(ra * DEG), Math.sin(dec * DEG)];
const upOf = (ra, dec) => eq(ra, dec + 90); // 화면 위쪽 = 북쪽

// three에서 hips-sky가 쓰는 것만 흉내(그리지 않음)
const THREE = {
  Group: class { constructor() { this.children = []; } add(m) { this.children.push(m); } remove(m) { this.children = this.children.filter((c) => c !== m); } },
  BufferGeometry: class { setAttribute() {} setIndex() {} computeBoundingSphere() {} dispose() {} },
  BufferAttribute: class { constructor(a) { this.array = a; } },
  MeshBasicMaterial: class { constructor(o) { Object.assign(this, o); } dispose() {} },
  Mesh: class { constructor(g, m) { this.geometry = g; this.material = m; this.visible = false; } },
  Texture: class { constructor(img) { this.image = img; } dispose() {} },
  DoubleSide: 2, CustomBlending: 5, MaxEquation: 104, SRGBColorSpace: 'srgb', mapFragment: ShaderChunk.map_fragment,
};
const I3 = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const flush = async () => { for (let i = 0; i < 12; i++) await Promise.resolve(); }; // 가짜 받기는 마이크로태스크로 끝남

afterEach(() => vi.unstubAllGlobals());

describe('hips-sky #396 검토 2/2: 멈춘 채 하늘을 돌려 40→41장으로 넘음', () => {
  // 5단계가 필요한 시야에서 하늘이 ra 30° → 33°로 흐르면 5단계 타일이 38 → 41장(아래 첫 기대값이 확인)
  const px = 912, aspect = 1536 / 730, fovDeg = 5.5493, dec = 20;
  it('사진이 숨지 않고, 새 단계 타일이 다 겹친 뒤 넓은 단계로 바뀜', async () => {
    expect(hipsOrder(fovDeg, px)).toBe(5);
    expect(countInView(eq(30, dec), fovDeg, aspect, 5, HIPS, upOf(30, dec))).toBeLessThanOrEqual(HIPS.maxTiles);
    expect(countInView(eq(33, dec), fovDeg, aspect, 5, HIPS, upOf(33, dec))).toBeGreaterThan(HIPS.maxTiles);
    let requests = 0;
    vi.stubGlobal('fetch', async () => { requests += 1; return { ok: true, status: 200, blob: async () => ({ size: 60000 }) }; });
    vi.stubGlobal('createImageBitmap', async () => ({ close() {} }));
    const sky = createHipsSky({ THREE, eqToScene: I3, radius: 100, opts: { ...HIPS } });
    const dt = 1 / 20;
    const frame = async (ra) => { sky.update(dt, { on: true, viewEq: eq(ra, dec), upEq: upOf(ra, dec), fovDeg, aspect, screenPx: px }); await flush(); return sky.stats(); };
    let s;
    for (let i = 0; i < 20 * 20; i++) s = await frame(30); // 20초 멈춤 → 다 모여 떠오름
    expect(s.order).toBe(5);
    expect(s.photo).toBe(1);
    // 하늘이 6초 동안 3° 흐른 뒤 멈춤 — 그 동안과 그 뒤 20초 동안 사진 보이기 정도가 줄지 않음
    let minPhoto = 1, orders = new Set();
    for (let i = 0; i <= 6 * 20; i++) { s = await frame(30 + (3 * i) / (6 * 20)); minPhoto = Math.min(minPhoto, s.photo); orders.add(s.order); }
    for (let i = 0; i < 20 * 20; i++) { s = await frame(33); minPhoto = Math.min(minPhoto, s.photo); orders.add(s.order); }
    expect(minPhoto).toBe(1);
    expect(orders.has(4)).toBe(true); // 넓은 단계로 바뀜(41장을 잘라 가장자리를 비우지 않음)
    expect(s.order).toBe(4);
    expect(s.wantFull).toBe(s.want);
    expect(s.hold).toBeNull();
    expect(requests).toBeGreaterThan(0);
  }, 60000);
});
