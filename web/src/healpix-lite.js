// HEALPix(NESTED) 계산 중 HiPS 시험판(#370)이 쓰는 것만 ESM으로 옮김: 방향 → 번호, 칸 안 좌표 → 방향.
// 원본: @hscmap/healpix 1.4.12 lib/index.js(Górski 외 2005 기반) — MIT License, Copyright 2018 Michitaro Koike.
// 라이브러리를 그대로 불러오면 CommonJS 묶음 도우미가 main과 나뉘어 기본 화면에도 파일 요청이 하나 늘어서 옮겨 둠.
// 원본과 같은 값인지는 healpix-lite.test.js가 원본 라이브러리(개발 의존성)와 대조한다.
//
// Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation
// files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy,
// modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software
// is furnished to do so, subject to the following conditions: The above copyright notice and this permission notice shall be
// included in all copies or substantial portions of the Software. THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
// EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND
// NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER
// IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER
// DEALINGS IN THE SOFTWARE.
//
// 기호(원본과 같음): z = cos(여위도), a = 경도(적경), (t, u) = HEALPix 투영 평면, f = 바탕 칸(0~11),
// x = 바탕 칸 안 북동(NE) 번호, y = 북서(NW) 번호.

const PI2 = 2 * Math.PI;
const PI_2 = Math.PI / 2;
const PI_4 = Math.PI / 4;
const PI_8 = Math.PI / 8;
const clip = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
const wrap = (v, m) => (v < 0 ? m - (-v % m) : v % m);
const sigma = (z) => (z < 0 ? -sigma(-z) : 2 - Math.sqrt(3 * (1 - z)));

function vec2za([X, Y, z]) {
  const r2 = X * X + Y * Y;
  if (r2 === 0) return { z: z < 0 ? -1 : 1, a: 0 };
  return { z: z / Math.sqrt(z * z + r2), a: (Math.atan2(Y, X) + PI2) % PI2 };
}

function za2vec(z, a) {
  const s = Math.sqrt(1 - z * z);
  return [s * Math.cos(a), s * Math.sin(a), z];
}

/** HEALPix 투영 */
function za2tu(z, a) {
  if (Math.abs(z) <= 2 / 3) return { t: a, u: 3 * PI_8 * z };
  const pt = a % PI_2;
  const sz = sigma(z);
  return { t: a - (Math.abs(sz) - 1) * (pt - PI_4), u: PI_4 * sz };
}

/** 거꾸로 투영 */
function tu2za(t, u) {
  const au = Math.abs(u);
  if (au >= PI_2) return { z: Math.sign(u), a: 0 };
  if (au <= PI_4) return { z: (8 / (3 * Math.PI)) * u, a: t };
  const tt = t % PI_2;
  return { a: t - ((au - PI_4) / (au - PI_2)) * (tt - PI_4), z: Math.sign(u) * (1 - (1 / 3) * (2 - (4 * au) / Math.PI) ** 2) };
}

function tu2fpq(t, u) {
  t = wrap(t / PI_4, 8) - 4;
  u = u / PI_4 + 5;
  const pp = clip((u + t) / 2, 0, 5);
  const P = Math.floor(pp);
  const qq = clip((u - t) / 2, 3 - P, 6 - P);
  const Q = Math.floor(qq);
  const V = 5 - (P + Q);
  if (V < 0) return { f: 0, p: 1, q: 1 };
  const H = P - Q + 4;
  return { f: 4 * V + ((H >> 1) % 4), p: pp % 1, q: qq % 1 };
}

/** x·y 비트를 번갈아(…y1 x1 y0 x0) */
function bitCombine(x, y) {
  let p = 0;
  for (let i = 0, b = 1; x >= b || y >= b; i++, b *= 2) {
    if (x & b) p += 2 ** (2 * i);
    if (y & b) p += 2 ** (2 * i + 1);
  }
  return p;
}

function bitDecombine(p) {
  let x = 0, y = 0;
  for (let i = 0; p > 0; i++) {
    if (p % 2) x += 2 ** i;
    p = Math.floor(p / 2);
    if (p % 2) y += 2 ** i;
    p = Math.floor(p / 2);
  }
  return { x, y };
}

function fxy2tu(nside, f, x, y) {
  const row = Math.floor(f / 4);
  const f1 = row + 2;
  const f2 = 2 * (f % 4) - (row % 2) + 1;
  const i = f1 * nside - (x + y) - 1;
  const k = f2 * nside + (x - y) + 8 * nside;
  return { t: (k / nside) * PI_4, u: PI_2 - (i / nside) * PI_4 };
}

/** 방향(단위 벡터) → NESTED 번호 */
export function vec2pixNest(nside, v) {
  const { z, a } = vec2za(v);
  const { t, u } = za2tu(z, a);
  const { f, p, q } = tu2fpq(t, u);
  const x = clip(Math.floor(nside * p), 0, nside - 1);
  const y = clip(Math.floor(nside * q), 0, nside - 1);
  return f * nside * nside + bitCombine(x, y);
}

/** NESTED 번호의 칸 안 좌표(ne, nw ∈ [0,1], (0,0) = 남쪽 꼭짓점, (1,1) = 북쪽 꼭짓점) → 방향 */
export function pixcoord2vecNest(nside, ipix, ne, nw) {
  const n2 = nside * nside;
  const f = Math.floor(ipix / n2);
  const { x, y } = bitDecombine(ipix % n2);
  const { t, u } = fxy2tu(nside, f, x, y);
  const d = PI_4 / nside;
  const { z, a } = tu2za(t + d * (ne - nw), u + d * (ne + nw - 1));
  return za2vec(z, a);
}
