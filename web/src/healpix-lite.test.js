// 계약(#370): healpix-lite.js(옮긴 ESM)가 원본 @hscmap/healpix(healpy와 대조 검증된 라이브러리, 개발 의존성)와 같은 값을 냄.
// 기대값은 원본 라이브러리에서: 같은 방향 → 같은 번호, 같은 칸 안 좌표 → 같은 방향(1e-12 안).
import * as ref from '@hscmap/healpix';
import { describe, expect, it } from 'vitest';
import { pixcoord2vecNest, vec2pixNest } from './healpix-lite.js';

let seed = 12345;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const randomDir = () => {
  const z = rnd() * 2 - 1, a = rnd() * 2 * Math.PI, s = Math.sqrt(1 - z * z);
  return [s * Math.cos(a), s * Math.sin(a), z];
};

describe('원본 라이브러리와 같은 값', () => {
  it('방향 → NESTED 번호 (단계 0~15, 무작위 2000방향 + 극·적도·경도 0)', () => {
    const dirs = [[0, 0, 1], [0, 0, -1], [1, 0, 0], [0, 1, 0], [-1, 0, 0], [0.6, 0, 0.8], ...Array.from({ length: 2000 }, randomDir)];
    for (let order = 0; order <= 15; order++) {
      const nside = 2 ** order;
      for (const v of dirs) expect(vec2pixNest(nside, v)).toBe(ref.vec2pix_nest(nside, v));
    }
  });
  it('칸 안 좌표 → 방향 (단계 0~15, 무작위 칸·좌표, 꼭짓점 포함)', () => {
    for (let order = 0; order <= 15; order++) {
      const nside = 2 ** order;
      for (let n = 0; n < 300; n++) {
        const ipix = Math.floor(rnd() * 12 * nside * nside);
        const [ne, nw] = n % 10 === 0 ? [n % 20 === 0 ? 0 : 1, n % 30 === 0 ? 1 : 0] : [rnd(), rnd()];
        const a = pixcoord2vecNest(nside, ipix, ne, nw), b = ref.pixcoord2vec_nest(nside, ipix, ne, nw);
        for (let i = 0; i < 3; i++) expect(a[i]).toBeCloseTo(b[i], 12);
      }
    }
  });
  it('칸 가운데 방향을 다시 번호로 → 같은 칸', () => {
    for (const order of [3, 6, 9, 12]) {
      const nside = 2 ** order;
      for (let n = 0; n < 200; n++) {
        const ipix = Math.floor(rnd() * 12 * nside * nside);
        expect(vec2pixNest(nside, pixcoord2vecNest(nside, ipix, 0.5, 0.5))).toBe(ipix);
      }
    }
  });
});
