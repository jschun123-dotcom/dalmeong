// 계약(#370): 타일 경로(HiPS 1.0), 단계 고르기, 타일 안 방향(밝은 별 대조), 화면에 걸치는 타일, 거울 바꾸기, 받기 순서, ?hips=1.
// 기대값은 규칙에서: 경로 = NorderK/Dir(N/10000·10000)/NpixN.jpg, 타일 한 픽셀 ≤ 화면 한 픽셀, 별 위치 = Hipparcos(ESA 1997).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ShaderChunk } from 'three';
import { vec2pixNest } from './healpix-lite.js';
import { HIPS, HIDE_GAP, FADE_ZOOM_GAP, HIPS_MAP_READ, appearBlurBias, blurMapFragment, clampFadeZoom, viewTiles, countInView, pickOrder, canRetire, coverAt, createHipsFetchPlan, createPhotoLevel, hideFracFor, hideWaitMinFor, countDrop, wantCover, zoomFade, drawnStarGain, drawnStarGains, hipsStarsFromQuery, createMirrorPicker, createTileFetcher, hipsFromQuery, hipsOrder, tileDeg, srgbToLinear, tileGrid, tilePath, tilePixelToEq, tileUrl, tilesInView, tilesOverlap } from './hips.js';

const DEG = Math.PI / 180;
const eq = (raDeg, decDeg) => [Math.cos(decDeg * DEG) * Math.cos(raDeg * DEG), Math.cos(decDeg * DEG) * Math.sin(raDeg * DEG), Math.sin(decDeg * DEG)];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (v) => { const n = Math.hypot(...v); return v.map((x) => x / n); };
const sepArcsec = (a, b) => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) / DEG * 3600;

describe('?hips=1', () => {
  it('1일 때만 켬', () => {
    expect(hipsFromQuery('?hips=1')).toBe(true);
    expect(hipsFromQuery('')).toBe(false);
    expect(hipsFromQuery('?hips=0')).toBe(false);
    expect(hipsFromQuery('?hips=yes')).toBe(false);
  });
});

describe('타일 경로 (HiPS 1.0 4.1)', () => {
  it('Dir = Npix를 10000으로 나눈 몫 × 10000', () => {
    expect(tilePath(6, 10302)).toBe('Norder6/Dir10000/Npix10302.jpg'); // 표준의 예
    expect(tilePath(3, 300)).toBe('Norder3/Dir0/Npix300.jpg');
    expect(tilePath(9, 3145727)).toBe('Norder9/Dir3140000/Npix3145727.jpg');
  });
  it('거울 주소 = 기본 주소 + 경로, 거울은 모두 https', () => {
    expect(tileUrl(HIPS.mirrors[0], 3, 300)).toBe(`${HIPS.mirrors[0].base}/Norder3/Dir0/Npix300.jpg`);
    for (const m of HIPS.mirrors) expect(m.base.startsWith('https://')).toBe(true);
  });
});

describe('단계 고르기', () => {
  it('타일 한 변: 0단계 약 58.6°, 9단계 약 6.87′', () => {
    expect(tileDeg(0)).toBeCloseTo(58.63, 1);
    expect(tileDeg(9) * 60).toBeCloseTo(6.87, 2);
  });
  it('타일 한 픽셀 ≤ 화면 한 픽셀이 되는 가장 작은 단계', () => {
    for (const fov of [9, 5, 2, 1, 0.5, 0.3]) {
      const k = hipsOrder(fov, 1080);
      const screen = fov / 1080;
      if (k < HIPS.maxOrder) expect(tileDeg(k) / 512).toBeLessThanOrEqual(screen);
      if (k > HIPS.minOrder) expect(tileDeg(k - 1) / 512).toBeGreaterThan(screen);
    }
    expect(hipsOrder(1, 1080)).toBe(7);
  });
  it('9단계보다 깊지 않고 3단계보다 얕지 않음', () => {
    expect(hipsOrder(0.05, 2160)).toBe(9);
    expect(hipsOrder(60, 300)).toBe(3);
    expect(hipsOrder(0, 1080)).toBe(3);
  });
});

// 타일 안 방향 대조(2026-11-25, ESA 거울 Norder3 타일을 web/tools/hips_star_centroid.py와 같은 방법으로 메모리에서만 읽음).
// 방향 계산 없이 타일에서 밝은 별(포화 안 된 덩어리)을 찾아 무게중심을 잰 값 → Hipparcos 위치(public/stars/hip_v80.json)와 대조.
// 3단계 한 픽셀 ≈ 51.5″ → 1픽셀 남짓(60″) 안이면 통과. 방향이 틀리면(열·행 뒤바뀜·뒤집힘) 수 도~수십 분 어긋남
const STAR_MATCH = [
  // [단계, Npix, 열, 행, 적경°, 적위°, V등급] — 북극 근처(Npix63), 오리온 적도대(Npix356), 거문고 북쪽(Npix232)
  [3, 63, 449.6, 246.7, 17.184, 86.2571, 4.24],
  [3, 63, 108.3, 373.7, 67.0554, 83.8078, 5.51],
  [3, 63, 33.7, 65.2, 46.5331, 79.4185, 5.49],
  [3, 356, 115.8, 175.4, 79.4017, -6.8444, 3.59],
  [3, 356, 275.5, 490.8, 81.1192, -2.3971, 3.35],
  [3, 232, 95.5, 211.3, 282.52, 33.3627, 3.52],
  [3, 232, 200.5, 416.5, 283.6262, 36.8986, 4.22],
  [3, 232, 503.5, 346.4, 279.527, 39.6683, 6.02],
];

describe('타일 안 방향 (밝은 별 Hipparcos 대조)', () => {
  it.each(STAR_MATCH)('단계 %i Npix %i (%f, %f) → 별 위치 60″ 안', (order, ipix, col, row, ra, dec) => {
    expect(sepArcsec(tilePixelToEq(order, ipix, col, row), eq(ra, dec))).toBeLessThan(60);
  });
  it('격자 텍스처 좌표도 같은 방향: 꼭짓점 (u, v) = (열/512, 1 − 행/512)', () => {
    const seg = 4;
    const g = tileGrid(3, 232, seg);
    for (let k = 0; k < g.dirs.length; k++) {
      const [u, v] = g.uvs[k];
      expect(sepArcsec(g.dirs[k], tilePixelToEq(3, 232, u * 512, (1 - v) * 512))).toBeLessThan(0.01);
    }
    expect(g.index.length).toBe(seg * seg * 6);
  });
});

describe('화면에 걸치는 타일', () => {
  it('시선이 놓인 타일이 맨 앞, 상한 안, 모두 화면 원에 닿음', () => {
    const view = eq(83.82, -5.39); // 오리온 대성운
    for (const fov of [5, 1, 0.24]) {
      const k = hipsOrder(fov, 1080);
      const tiles = tilesInView(view, fov, 16 / 9, k);
      expect(tiles.length).toBeGreaterThan(0);
      expect(tiles.length).toBeLessThanOrEqual(HIPS.maxTiles);
      // 맨 앞 타일의 가운데는 시선에서 타일 한 변 안
      expect(sepArcsec(tilePixelToEq(k, tiles[0], 256, 256), view) / 3600).toBeLessThan(tileDeg(k));
    }
  });
  it('화면 사각형 안 어디를 찍어도 그 자리 타일이 목록에 있음, 개수는 조사 계산(화면당 약 6~24장) 크기', () => {
    let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (const [ra, dec] of [[10, 41], [83.82, -5.39], [37.95, 89.26], [266.4, -29], [0.1, -89.5]]) {
      const view = eq(ra, dec);
      const a = Math.abs(view[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
      const up = norm(cross(cross(view, a), view));
      const right = cross(view, up);
      for (const fov of [9, 2, 1, 0.5, 0.24, 0.117]) {
        const k = hipsOrder(fov, 1080);
        const tiles = tilesInView(view, fov, 16 / 9, k, HIPS, up);
        expect(tiles.length).toBeGreaterThan(0);
        expect(tiles.length).toBeLessThanOrEqual(30);
        expect(tiles[0]).toBe(vec2pixNest(2 ** k, view)); // 시선이 놓인 타일이 맨 앞
        const tanV = Math.tan((fov * DEG) / 2);
        for (let n = 0; n < 200; n++) {
          const x = (rnd() * 2 - 1) * tanV * (16 / 9), y = (rnd() * 2 - 1) * tanV;
          const p = norm([0, 1, 2].map((i) => view[i] + x * right[i] + y * up[i]));
          expect(tiles).toContain(vec2pixNest(2 ** k, p));
        }
      }
    }
  });
});

describe('거울 바꾸기', () => {
  it('연달아 2번 실패하면 다음 거울, 성공하면 다시 셈, 다 실패하면 null', () => {
    const p = createMirrorPicker();
    const [a, b] = HIPS.mirrors;
    expect(p.current).toBe(a);
    p.fail(a); p.ok(a); p.fail(a);
    expect(p.current).toBe(a);
    p.fail(a);
    expect(p.current).toBe(b);
    p.fail(a); // 늦게 온 옛 거울 실패는 셈하지 않음
    expect(p.current).toBe(b);
    for (let i = 0; i < HIPS.mirrors.length * 2; i++) p.fail(p.current);
    expect(p.current).toBe(null);
  });
});

describe('받기 순서', () => {
  it('움직이는 동안 받지 않고, 멈춘 뒤 0.5초부터, 한 번에 2장·동시 4장까지', () => {
    const plan = createHipsFetchPlan();
    const want = ['7/1', '7/2', '7/3', '7/4', '7/5'];
    expect(plan.tick(1, want, { moving: true })).toEqual([]);
    expect(plan.tick(0.3, want)).toEqual([]);
    expect(plan.tick(0.3, want)).toEqual(['7/1', '7/2']);
    expect(plan.tick(0.1, want, { inFlight: 2 })).toEqual([]); // 간격 0.25초 전
    expect(plan.tick(0.2, want, { inFlight: 3, has: (k) => ['7/1', '7/2', '7/3'].includes(k) })).toEqual(['7/4']);
    expect(plan.tick(0.3, want, { inFlight: 4 })).toEqual([]);
  });
  it('이미 있는 타일은 다시 받지 않음', () => {
    const plan = createHipsFetchPlan();
    expect(plan.tick(1, ['3/1'], { has: () => true })).toEqual([]);
  });
});

// #371 검토 반영: 멈춘 요청·한 장만 남은 실패에서도 다른 거울로 넘어감. 가짜 fetch(거울 주소로 갈라 응답), 가짜 시계
const OPTS = { ...HIPS, timeoutMs: 1000 };
const mirrorOf = (url) => HIPS.mirrors.findIndex((m) => url.startsWith(`${m.base}/`));
const abortable = (signal) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted'))));
const okResponse = (bytes = 10) => ({ ok: true, status: 200, blob: async () => ({ size: bytes }) });

describe('타일 받기: 제한 시간·취소', () => {
  afterEach(() => vi.useRealTimers());
  it('첫 거울이 응답 없이 멈춰 동시 4장을 다 차지해도, 제한 시간에 취소되고 다음 거울에서 받음', async () => {
    vi.useFakeTimers();
    const asked = [];
    const fetchImpl = (url, { signal }) => {
      asked.push(mirrorOf(url));
      return mirrorOf(url) === 0 ? abortable(signal) : Promise.resolve(okResponse());
    };
    const f = createTileFetcher({ opts: OPTS, fetchImpl });
    const keys = ['7/1', '7/2', '7/3', '7/4'];
    const runs = keys.map((k) => f.fetch(k, `Norder7/Dir0/Npix${k.slice(2)}.jpg`));
    expect(f.inFlight).toBe(4);
    await vi.advanceTimersByTimeAsync(OPTS.timeoutMs + 1);
    expect(await Promise.all(runs)).toEqual([null, null, null, null]);
    expect(f.inFlight).toBe(0); // 슬롯이 풀림
    expect(f.mirror).toBe(HIPS.mirrors[1]); // 연달아 실패 → 다음 거울
    const got = await f.fetch('7/1', 'Norder7/Dir0/Npix1.jpg'); // 멈췄던 타일도 다음 거울에서
    expect(got.mirror).toBe(HIPS.mirrors[1]);
    expect(asked).toEqual([0, 0, 0, 0, 1]);
  });
  it('응답 머리는 왔는데 본문이 멈춰도 제한 시간에 취소', async () => {
    vi.useFakeTimers();
    let bodyAborted = false;
    const fetchImpl = (url, { signal }) => Promise.resolve({
      ok: true, status: 200,
      blob: () => abortable(signal).catch((e) => { bodyAborted = true; throw e; }),
    });
    const f = createTileFetcher({ opts: OPTS, fetchImpl });
    const run = f.fetch('5/9', 'Norder5/Dir0/Npix9.jpg');
    await vi.advanceTimersByTimeAsync(OPTS.timeoutMs + 1);
    expect(await run).toBe(null);
    expect(bodyAborted).toBe(true);
    expect(f.inFlight).toBe(0);
  });
  it('제한 시간 안에 오면 취소하지 않음', async () => {
    vi.useFakeTimers();
    const fetchImpl = (url, { signal }) => new Promise((resolve, reject) => {
      const t = setTimeout(() => resolve(okResponse(60_000)), OPTS.timeoutMs - 100);
      signal.addEventListener('abort', () => { clearTimeout(t); reject(new Error('aborted')); });
    });
    const f = createTileFetcher({ opts: OPTS, fetchImpl });
    const run = f.fetch('9/1', 'Norder9/Dir0/Npix1.jpg');
    await vi.advanceTimersByTimeAsync(OPTS.timeoutMs + 1);
    const got = await run;
    expect(got.blob.size).toBe(60_000);
    expect(got.mirror).toBe(HIPS.mirrors[0]);
  });
});

describe('타일 받기: 타일별 다음 거울', () => {
  it('한 장만 남아 첫 거울에서 실패(거울 전체는 그대로) → 그 타일은 다음 거울에서 성공', async () => {
    const asked = [];
    const fetchImpl = async (url) => {
      asked.push(mirrorOf(url));
      return mirrorOf(url) === 0 ? { ok: false, status: 404, blob: async () => ({ size: 0 }) } : okResponse(33);
    };
    const f = createTileFetcher({ opts: OPTS, fetchImpl });
    expect(await f.fetch('3/300', 'Norder3/Dir0/Npix300.jpg')).toBe(null);
    expect(f.mirror).toBe(HIPS.mirrors[0]); // 한 번 실패로는 거울 전체를 바꾸지 않음
    expect(f.blocked('3/300')).toBe(false); // 다시 시도할 수 있음
    const got = await f.fetch('3/300', 'Norder3/Dir0/Npix300.jpg');
    expect(got.mirror).toBe(HIPS.mirrors[1]);
    expect(asked).toEqual([0, 1]);
  });
  it('모든 거울에서 실패한 타일은 막힘(다시 묻지 않음), 다른 타일은 지금 거울로', async () => {
    const fetchImpl = async (url) => (url.includes('Npix13.jpg') ? { ok: false, status: 404 } : okResponse());
    const f = createTileFetcher({ opts: { ...OPTS, failToSwitch: 99 }, fetchImpl });
    for (let n = 0; n < HIPS.mirrors.length; n++) expect(await f.fetch('3/13', 'Norder3/Dir0/Npix13.jpg')).toBe(null);
    expect(f.blocked('3/13')).toBe(true);
    expect(await f.fetch('3/13', 'Norder3/Dir0/Npix13.jpg')).toBe(null);
    expect((await f.fetch('3/14', 'Norder3/Dir0/Npix14.jpg')).mirror).toBe(HIPS.mirrors[0]);
  });
});

describe('타일 받기: 200으로 와도 사진을 못 풀면', () => {
  it('깨진 이미지·HTML을 준 거울은 그 타일의 실패 → 다음 거울에서 정상 사진', async () => {
    const asked = [];
    const fetchImpl = async (url) => {
      asked.push(mirrorOf(url));
      return { ok: true, status: 200, blob: async () => ({ size: 5, html: mirrorOf(url) === 0 }) };
    };
    const decode = async (blob) => { if (blob.html) throw new Error('not an image'); return { image: true }; };
    const f = createTileFetcher({ opts: OPTS, fetchImpl, decode });
    expect(await f.fetch('6/7', 'Norder6/Dir0/Npix7.jpg')).toBe(null);
    expect(f.blocked('6/7')).toBe(false);
    const got = await f.fetch('6/7', 'Norder6/Dir0/Npix7.jpg');
    expect(got.mirror).toBe(HIPS.mirrors[1]);
    expect(got.image).toEqual({ image: true });
    expect(asked).toEqual([0, 1]);
  });
  it('연달아 두 타일이 못 풀리면 거울 전체도 다음으로', async () => {
    const fetchImpl = async (url) => ({ ok: true, status: 200, blob: async () => ({ size: 5, html: mirrorOf(url) === 0 }) });
    const decode = async (blob) => { if (blob.html) throw new Error('not an image'); return {}; };
    const f = createTileFetcher({ opts: OPTS, fetchImpl, decode });
    await f.fetch('6/1', 'Norder6/Dir0/Npix1.jpg');
    await f.fetch('6/2', 'Norder6/Dir0/Npix2.jpg');
    expect(f.mirror).toBe(HIPS.mirrors[1]);
    expect((await f.fetch('6/3', 'Norder6/Dir0/Npix3.jpg')).mirror).toBe(HIPS.mirrors[1]);
  });
});

describe('#377 단계 바꾸기: 옛 타일을 걷는 때', () => {
  it('겹침: 같은 단계는 같은 번호만, 다른 단계는 깊은 쪽 번호 ÷ 4^차이 = 얕은 쪽 번호(양쪽 순서 같음)', () => {
    expect(tilesOverlap(5, 100, 5, 100)).toBe(true);
    expect(tilesOverlap(5, 100, 5, 101)).toBe(false);
    for (const c of [0, 1, 2, 3]) expect(tilesOverlap(5, 100, 6, 400 + c)).toBe(true);
    expect(tilesOverlap(5, 100, 6, 404)).toBe(false);
    expect(tilesOverlap(7, 100 * 16 + 15, 5, 100)).toBe(true); // 두 단계 아래 마지막 칸
    expect(tilesOverlap(7, 101 * 16, 5, 100)).toBe(false);
    // 하늘 방향으로도 맞는지: 깊은 타일 가운데 방향이 놓인 얕은 타일 번호
    const nside = 2 ** 5;
    const mid = tilePixelToEq(7, 1234 * 16 + 5, 256, 256);
    expect(tilesOverlap(5, vec2pixNest(nside, mid), 7, 1234 * 16 + 5)).toBe(true);
  });
  it('원하는 타일이 그 자리를 다 덮기 전에는 남김, 하나라도 없으면(받는 중·실패) 남김, 다 겹치면 걷음', () => {
    const old = { order: 5, ipix: 100 };
    const kids = [0, 1, 2, 3].map((c) => ({ order: 6, ipix: 400 + c, full: true }));
    expect(canRetire(old, kids)).toBe(true);
    expect(canRetire(old, kids.map((k, i) => ({ ...k, full: i !== 2 })))).toBe(false);
    // 관계없는 자리의 원하는 타일이 덜 왔으면 이 타일은 걷어도 됨
    expect(canRetire(old, [...kids, { order: 6, ipix: 999, full: false }])).toBe(true);
    // 넓혀 볼 때: 옛 깊은 타일은 새 얕은 타일이 다 올 때까지 남김
    expect(canRetire({ order: 7, ipix: 1600 }, [{ order: 5, ipix: 100, full: false }])).toBe(false);
    expect(canRetire({ order: 7, ipix: 1600 }, [{ order: 5, ipix: 100, full: true }])).toBe(true);
    expect(canRetire(old, [])).toBe(true); // 망원을 풀면(원하는 것 없음) 걷음
  });
  it('검은 기준점: sRGB → 선형(0 → 0, 255 → 1, 6 → 6/255/12.92, 128 → 약 0.2159)', () => {
    expect(srgbToLinear(0)).toBe(0);
    expect(srgbToLinear(255)).toBeCloseTo(1, 9);
    expect(srgbToLinear(6)).toBeCloseTo(6 / 255 / 12.92, 9);
    expect(srgbToLinear(128)).toBeCloseTo(0.2158605, 6);
    expect(HIPS.blackSrgb).toBeGreaterThanOrEqual(0);
    expect(HIPS.blackSrgb).toBeLessThanOrEqual(12); // 실측 타일 바탕 p50 1~11 안
  });
});

describe('#377 사진 위 그린 별 보이기(?hipsstars=)', () => {
  it('keep(기본)·dim·hide만, 모르는 값·없음은 keep', () => {
    expect(hipsStarsFromQuery('')).toBe('keep');
    expect(hipsStarsFromQuery('?hips=1&hipsstars=dim')).toBe('dim');
    expect(hipsStarsFromQuery('?hipsstars=hide')).toBe('hide');
    expect(hipsStarsFromQuery('?hipsstars=HIDE')).toBe('keep');
    expect(hipsStarsFromQuery('?hipsstars=0')).toBe('keep');
  });
  it('사진이 덮은 정도만큼 서서히: 안 덮으면 늘 1, 다 덮으면 keep 1·dim level·hide 0, 절반이면 가운데', () => {
    for (const m of ['keep', 'dim', 'hide']) expect(drawnStarGain(m, 0, 0.35)).toBe(1);
    expect(drawnStarGain('keep', 1, 0.35)).toBe(1);
    expect(drawnStarGain('dim', 1, 0.35)).toBeCloseTo(0.35, 9);
    expect(drawnStarGain('hide', 1, 0.35)).toBe(0);
    expect(drawnStarGain('hide', 0.5)).toBeCloseTo(0.5, 9);
    expect(drawnStarGain('dim', 0.5, 0.2)).toBeCloseTo(0.6, 9);
    expect(drawnStarGain('hide', 3)).toBe(0); // 덮음은 0~1로 자름
    expect(drawnStarGain('hide', NaN)).toBe(1);
    expect(drawnStarGain('dim', 1)).toBeCloseTo(HIPS.starDim, 9);
  });
});

describe('#377 검토 1/2: 별마다 그 자리를 덮은 사진만큼(일부 타일만 왔을 때)', () => {
  // 두 별: A는 9단계 타일 a에, B는 a와 3단계부터 다른 타일에 놓임. 지금 단계 9에서 a만 다 왔고 B 자리 타일은 아직 없음
  const A = tilePixelToEq(9, 1000, 256.5, 256.5);
  const B = tilePixelToEq(9, 3 * 4 ** 6 * 100 + 7, 100.5, 300.5);
  const keyA = `9/${vec2pixNest(2 ** 9, A)}`;
  const loaded = new Map([[keyA, 1]]);
  const opacityOf = (k) => loaded.get(k);
  it('덮음: 놓인 타일이 다 보이면 1, 아직 없거나 실패면 0, 반쯤 겹치는 중이면 그 값, 다른 단계(옛 타일)도 셈', () => {
    expect(vec2pixNest(2 ** 3, A)).not.toBe(vec2pixNest(2 ** 3, B)); // 시험 전제: 둘은 다른 타일
    expect(coverAt(A, opacityOf)).toBe(1);
    expect(coverAt(B, opacityOf)).toBe(0);
    expect(coverAt(A, (k) => (k === keyA ? 0.4 : undefined))).toBeCloseTo(0.4, 9);
    const coarseA = `5/${Math.floor(vec2pixNest(2 ** 9, A) / 4 ** 4)}`; // 옛 5단계 타일이 남아 덮고 있음
    expect(coverAt(A, (k) => (k === coarseA ? 1 : undefined))).toBe(1);
    expect(coverAt(A, () => 3)).toBe(1); // 0~1로 자름
  });
  it('숨김: 사진이 온 자리의 별만 0, 안 온 자리 별은 1 — 한 장만 다 보여도 전체를 숨기지 않음', () => {
    const dirs = new Float32Array([...A, ...B]);
    const out = new Float32Array([1, 1]);
    const view = A; // 시선은 A 쪽, B도 시야 안으로 넉넉한 원(cos −1 = 하늘 전체)
    expect(drawnStarGains({ dirs, out, viewEq: view, cosLim: -1, opacityOf, mode: 'hide' })).toBe(true);
    expect([...out]).toEqual([0, 1]);
    expect(drawnStarGains({ dirs, out, viewEq: view, cosLim: -1, opacityOf, mode: 'hide' })).toBe(false); // 같으면 다시 올리지 않음
    drawnStarGains({ dirs, out, viewEq: view, cosLim: -1, opacityOf, mode: 'dim', level: 0.35 });
    expect(out[0]).toBeCloseTo(0.35, 6);
    expect(out[1]).toBe(1);
  });
  it('keep이거나 시야 밖 별은 1로 돌아옴', () => {
    const dirs = new Float32Array([...A]);
    const out = new Float32Array([0]);
    drawnStarGains({ dirs, out, viewEq: [-A[0], -A[1], -A[2]], cosLim: 0.9, opacityOf, mode: 'hide' });
    expect(out[0]).toBe(1);
    out[0] = 0;
    drawnStarGains({ dirs, out, viewEq: A, cosLim: 0.9, opacityOf, mode: 'keep' });
    expect(out[0]).toBe(1);
  });
});

// #390 줄일 때 네모 자국·확대 중 미리 받기·함께 떠오르기(Q184)·배율 옅어짐(Q182). 기대값은 HIPS 규칙 값에서 계산
describe('#390 확대·축소하는 동안 도착할 시야 타일 미리 받기', () => {
  const O = { ...HIPS, settleSec: 0.5, minGapSec: 0.25, prefetchGapSec: 0.4, perTick: 2, maxInFlight: 4 };
  it('움직이는 중에는 도착할 시야 타일만, prefetchGapSec 간격으로', () => {
    const plan = createHipsFetchPlan(O);
    const want = ['5/1', '5/2'], ahead = ['4/7', '4/8', '4/9'];
    expect(plan.tick(0.1, want, { moving: true, aheadKeys: ahead })).toEqual([]); // 처음 간격 0.25 + 0.1 < 0.4
    expect(plan.tick(0.1, want, { moving: true, aheadKeys: ahead })).toEqual(['4/7', '4/8']);
    expect(plan.tick(0.3, want, { moving: true, aheadKeys: ahead, inFlight: 2 })).toEqual([]); // 0.4초 전
    expect(plan.tick(0.11, want, { moving: true, aheadKeys: ahead, inFlight: 2, has: (k) => ['4/7', '4/8'].includes(k) })).toEqual(['4/9']);
  });
  it('돌리기만 할 때(도착할 시야 없음)는 예전처럼 멈춘 뒤에만', () => {
    const plan = createHipsFetchPlan(O);
    expect(plan.tick(1, ['5/1'], { moving: true })).toEqual([]);
    expect(plan.tick(0.6, ['5/1'])).toEqual(['5/1']);
  });
});

describe('#390 원하는 타일이 사진으로 덮인 몫', () => {
  const O = { ...HIPS, minOrder: 3 };
  it('그 타일이나 품는 넓은 단계 타일이 다 겹쳐졌으면 덮임', () => {
    const full = new Set(['4/2', '3/1']); // 5/37 → 4/9 → 3/2(아님), 5/20 → 4/5 → 3/1(덮음)
    expect(wantCover(['4/2', '5/20', '5/37', '5/38'], (k) => full.has(k), O)).toBe(2 / 4);
  });
  it('좁은 단계 타일만 있으면 넓은 단계 타일은 덮이지 않음(줄일 때 가운데 네모만 남는 경우)', () => {
    const full = new Set(['5/16', '5/17', '5/18', '5/19']); // 4/4의 네 자식 전부여도
    expect(wantCover(['4/4', '4/5'], (k) => full.has(k), O)).toBe(0);
  });
  it('검토 1/2: 모든 거울에서 실패한 칸도 분모에 — 품는 넓은 단계 타일이 실제로 덮었을 때만 덮임, 셀 타일이 없으면 0', () => {
    // 4/1만 옴, 4/2·4/3·4/4는 거울 모두 실패(fullOf false) → 1/4(예전 규칙이면 실패를 빼 1)
    expect(wantCover(['4/1', '4/2', '4/3', '4/4'], (k) => k === '4/1', O)).toBe(1 / 4);
    // 실패한 4/2·4/3도 부모 3/0(= 4/0~4/3을 품음)이 다 겹쳐 있으면 덮임, 4/4는 부모가 3/1이라 안 덮임
    expect(wantCover(['4/1', '4/2', '4/3', '4/4'], (k) => k === '3/0' || k === '4/1', O)).toBe(3 / 4);
    expect(wantCover([], () => true, O)).toBe(0);
  });
  it('검토 1/2: 실패가 섞인 전환 — 줄인 뒤 넓은 단계 넷 중 셋이 실패하면 사진이 떠오르지 않음(좁은 단계 조각만 보이지 않게)', () => {
    const P = { ...HIPS, appearSec: 3, hideSec: 1, readyFrac: 0.9, readyWaitSec: 2, hideFrac: 0.75 };
    const full = new Set(['4/1', '5/8', '5/9', '5/10', '5/11']); // 옛 좁은 단계 5/8~11(4/2의 자식)은 다 있음, 4/2~4/4 실패
    const ready = wantCover(['4/1', '4/2', '4/3', '4/4'], (k) => full.has(k), O);
    const p = createPhotoLevel(P);
    let v = 0;
    for (let t = 0; t < 10; t += 0.05) v = p.step(0.05, { on: true, ready });
    expect(ready).toBe(1 / 4);
    expect(v).toBe(0);
  });
});

describe('#390 사진 전체 한 덩어리로 떠오르고 옅어짐', () => {
  const O = { ...HIPS, appearSec: 3, hideSec: 1, readyFrac: 0.9, readyWaitSec: 2, hideFrac: 0.75, hideWaitSec: 0 }; // #396 숨기 전 기다림은 아래 #396 절
  const run = (p, sec, args, dt = 0.05) => { let v = 0; for (let t = 0; t < sec - 1e-9; t += dt) v = p.step(dt, args); return v; };
  it('다 덮이면 appearSec 동안 떠오름(중간은 부드럽게 0.5)', () => {
    const p = createPhotoLevel(O);
    expect(run(p, 1.5, { on: true, ready: 1 })).toBeCloseTo(0.5, 6);
    expect(run(p, 1.5, { on: true, ready: 1 })).toBeCloseTo(1, 6);
  });
  it('덜 모이면 떠오르지 않음, readyFrac 이상이면 readyWaitSec 기다린 뒤', () => {
    const p = createPhotoLevel(O);
    expect(run(p, 5, { on: true, ready: 0.85 })).toBe(0);
    expect(run(p, 1.9, { on: true, ready: 0.9 })).toBe(0);
    expect(run(p, 0.2, { on: true, ready: 0.9 })).toBeGreaterThan(0);
  });
  it('보이는 중 덮인 몫이 hideFrac 아래면 hideSec 동안 함께 옅어짐, 그 위면 그대로', () => {
    const p = createPhotoLevel(O);
    run(p, 3, { on: true, ready: 1 });
    expect(run(p, 2, { on: true, ready: 0.8 })).toBeCloseTo(1, 6);
    expect(run(p, 0.5, { on: true, ready: 0.5 })).toBeCloseTo(0.5, 6);
    expect(run(p, 0.5, { on: true, ready: 0.5 })).toBeCloseTo(0, 6);
  });
  it('검토 1/2: 숨김 기준은 늘 모임 기준보다 낮음 — 슬라이더 최솟값 0.5에서도 기다린 뒤 떠오름', () => {
    const lo = { ...O, readyFrac: 0.5 }; // 조정 패널 모임 기준 최솟값
    expect(hideFracFor(lo)).toBeCloseTo(0.5 - HIDE_GAP, 9);
    expect(hideFracFor(O)).toBe(0.75); // 기본(0.9)에서는 그대로
    const p = createPhotoLevel(lo);
    expect(run(p, 1.9, { on: true, ready: 0.5 })).toBe(0);
    expect(run(p, 3.1, { on: true, ready: 0.5 })).toBeGreaterThan(0.5);
    expect(p.shown).toBe(true);
  });
  it('망원을 풀면 옅어짐', () => {
    const p = createPhotoLevel(O);
    run(p, 3, { on: true, ready: 1 });
    expect(run(p, 1, { on: false, ready: 1 })).toBeCloseTo(0, 6);
  });
});

describe('#390 Q182 배율이 커지면 사진만 옅어짐(상한 ×400은 그대로)', () => {
  const O = { ...HIPS, fadeZoomFrom: 190, fadeZoomTo: 300 };
  it('×190까지 1, ×300부터 0, 가운데는 0.5, 커질수록 줄어듦', () => {
    expect(zoomFade(50, O)).toBe(1);
    expect(zoomFade(190, O)).toBe(1);
    expect(zoomFade(245, O)).toBeCloseTo(0.5, 6);
    expect(zoomFade(300, O)).toBe(0);
    expect(zoomFade(400, O)).toBe(0);
    expect(zoomFade(220, O)).toBeGreaterThan(zoomFade(270, O));
  });
});

describe('#396 ×6 깜빡임: 단계 버팀·타일 수 상한·숨기 전 기다림', () => {
  const O = { ...HIPS, maxTiles: 40, orderHold: 1.25, orderUpFrac: 0.8 };
  const px = 912; // 이 PC 화면(1536×730 논리 픽셀) × 픽셀 비율 1.25, 화질 full
  const few = () => 10; // 타일 수 상한에 안 걸림
  // 4 → 5단계 바뀌는 시야: tileDeg(0)·px / (512·16) — hipsOrder 규칙에서 계산
  const edge45 = (tileDeg(0) * px) / (512 * 16);
  it('넓은 단계로는 시야가 orderHold배 넓어져야 내려감(조금 줄였다 당기며 단계가 오가지 않게)', () => {
    expect(hipsOrder(edge45 * 0.99, px, O)).toBe(5);
    expect(hipsOrder(edge45 * 1.01, px, O)).toBe(4);
    expect(pickOrder(5, edge45 * 1.01, px, few, O)).toBe(5); // 버팀
    expect(pickOrder(5, edge45 * 1.2, px, few, O)).toBe(5);
    expect(pickOrder(5, edge45 * 1.3, px, few, O)).toBe(4); // 1.25배 넘게 넓어지면 내려감
    expect(pickOrder(null, edge45 * 1.01, px, few, O)).toBe(4); // 처음이면 규칙 그대로
    expect(pickOrder(4, edge45 * 0.99, px, few, O)).toBe(5); // 당길 때는 바로 좁은 단계(넓은 단계 타일이 덮임으로 셈)
  });
  it('원하는 타일이 상한을 넘으면 한 단계 넓게, 다시 올라가는 것은 상한의 orderUpFrac 아래일 때만', () => {
    const fov = edge45 * 0.9; // 5단계가 필요한 시야
    expect(pickOrder(null, fov, px, (k) => (k === 5 ? 41 : 11), O)).toBe(4);
    expect(pickOrder(4, fov, px, (k) => (k === 5 ? 39 : 11), O)).toBe(4); // 39장(상한 안)이어도 32장 넘으면 버팀
    expect(pickOrder(4, fov, px, (k) => (k === 5 ? 31 : 11), O)).toBe(5);
    expect(pickOrder(5, fov, px, (k) => (k === 5 ? 41 : 11), O)).toBe(4); // 지금 단계도 상한을 넘으면 내려감
  });
  it('실제 화면 넓이에서 ×6쯤(4·5단계 경계)은 상한 40장을 넘어 4단계로', () => {
    const view = [0.3, 0.5, 0.81].map((x, _, a) => x / Math.hypot(...a));
    const fov = edge45 * 0.98, aspect = 1536 / 730;
    expect(countInView(view, fov, aspect, 5, O)).toBeGreaterThan(40);
    expect(tilesInView(view, fov, aspect, 5, O).length).toBe(40); // 예전: 가운데 40장만 — 가장자리가 비고 들락거림
    expect(pickOrder(null, fov, px, (k) => countInView(view, fov, aspect, k, O), O)).toBe(4);
  });
  it('보이는 중 덮인 몫이 잠깐(hideWaitSec 안) 기준 아래로 내려가도 그대로, 이어지면 옅어짐', () => {
    const P = { ...HIPS, appearSec: 3, hideSec: 1, readyFrac: 0.9, readyWaitSec: 2, hideFrac: 0.75, hideWaitSec: 1.5 };
    const run = (p, sec, args, dt = 0.05) => { let v = 0; for (let t = 0; t < sec - 1e-9; t += dt) v = p.step(dt, args); return v; };
    const p = createPhotoLevel(P);
    run(p, 3, { on: true, ready: 1 });
    expect(run(p, 1.2, { on: true, ready: 0.6 })).toBeCloseTo(1, 6); // 가장자리 몇 장이 잠깐 빔
    expect(run(p, 2, { on: true, ready: 1 })).toBeCloseTo(1, 6);
    expect(p.shown).toBe(true);
    expect(run(p, 1.5, { on: true, ready: 0.6 })).toBeGreaterThan(0.95); // 1.5초 이어짐 → 이제 옅어지기 시작
    expect(p.shown).toBe(false);
    expect(run(p, 1, { on: true, ready: 0.6 })).toBeCloseTo(0, 6);
  });
  it('떠오르는 동안 흐림: 보이기 0에서 appearBlur, 1에서 0, 사이는 줄어듦', () => {
    const P = { ...HIPS, appearBlur: 3 };
    expect(appearBlurBias(0, P)).toBe(3);
    expect(appearBlurBias(1, P)).toBe(0);
    expect(appearBlurBias(0.5, P)).toBeGreaterThan(0);
    expect(appearBlurBias(0.5, P)).toBeLessThan(appearBlurBias(0.2, P));
    expect(appearBlurBias(0.5, { ...P, appearBlur: 0 })).toBe(0);
  });
  it('기본값: 떠오르기 8초·흐림 2·숨기 전 1.5초·옅어짐 ×50 → ×190(사람이 ?tune=1로 고르기 전 후보)', () => {
    expect(HIPS.appearSec).toBe(8);
    expect(HIPS.appearBlur).toBe(2);
    expect(HIPS.hideWaitSec).toBe(1.5);
    expect([HIPS.fadeZoomFrom, HIPS.fadeZoomTo]).toEqual([50, 190]);
    expect(zoomFade(50)).toBe(1);
    expect(zoomFade(190)).toBe(0);
  });
});

describe('#396 검토 1/2: 크게 떨어지면 바로 숨김·미리 받기 버팀·흐림 셰이더·옅어짐 범위', () => {
  const P = { ...HIPS, appearSec: 3, hideSec: 1, readyFrac: 0.9, readyWaitSec: 2, hideFrac: 0.75, hideWaitSec: 1.5, hideWaitMin: 0.5 };
  const run = (p, sec, args, dt = 0.05) => { let v = 0; for (let t = 0; t < sec - 1e-9; t += dt) v = p.step(dt, args); return v; };
  it('덮인 몫이 hideWaitMin 아래로 크게 떨어지면(크게 줄여 넓은 단계 타일이 아직 없음) 기다리지 않고 바로 옅어짐', () => {
    const p = createPhotoLevel(P);
    run(p, 3, { on: true, ready: 1, order: 5 });
    p.step(0.05, { on: true, ready: 0.1, order: 5 });
    expect(p.shown).toBe(false); // 첫 프레임에 숨김 시작 — 가운데 네모가 1.5초 남지 않음
    expect(run(p, 1, { on: true, ready: 0.1, order: 5 })).toBeCloseTo(0, 6);
  });
  it('단계가 바뀌어 덜 덮였으면 덮인 몫이 기다림 범위여도 바로 옅어짐', () => {
    const p = createPhotoLevel(P);
    run(p, 3, { on: true, ready: 1, order: 5 });
    p.step(0.05, { on: true, ready: 0.6, order: 4 });
    expect(p.shown).toBe(false);
  });
  it('당겨서 단계가 바뀌어도 넓은 단계 타일이 덮고 있으면(ready 1) 그대로', () => {
    const p = createPhotoLevel(P);
    run(p, 3, { on: true, ready: 1, order: 4 });
    expect(run(p, 1, { on: true, ready: 1, order: 5 })).toBeCloseTo(1, 6);
    expect(p.shown).toBe(true);
    // 그 뒤 같은 단계에서 가장자리 몇 장만 비면 다시 기다림(단계 바뀜 기억은 다 덮였을 때 지워짐)
    expect(run(p, 1.2, { on: true, ready: 0.6, order: 5 })).toBeCloseTo(1, 6);
    expect(p.shown).toBe(true);
  });
  it('가장자리 몇 장만 비면(같은 단계, hideWaitMin 이상) 여전히 hideWaitSec 기다림', () => {
    const p = createPhotoLevel(P);
    run(p, 3, { on: true, ready: 1, order: 5 });
    expect(run(p, 1.2, { on: true, ready: 0.55, order: 5 })).toBeCloseTo(1, 6);
    expect(p.shown).toBe(true);
  });
  it('검토 2/2: 모임 기준을 슬라이더 최솟값(0.5)까지 낮춰도 바로 숨김 기준은 숨김 기준보다 HIDE_GAP 낮아 기다림이 효과 있음', () => {
    for (let r = 0.5; r <= 1 + 1e-9; r += 0.05) {
      const Q = { ...P, readyFrac: r };
      expect(hideWaitMinFor(Q)).toBeLessThanOrEqual(hideFracFor(Q) - HIDE_GAP + 1e-12);
    }
    const lo = { ...P, readyFrac: 0.5 }; // 숨김 기준 0.4, 바로 숨김 기준 0.3
    expect(hideWaitMinFor(lo)).toBeCloseTo(0.3, 9);
    const p = createPhotoLevel(lo);
    run(p, 3, { on: true, ready: 1, order: 5 });
    expect(run(p, 1.2, { on: true, ready: 0.35, order: 5 })).toBeCloseTo(1, 6); // 숨기 전 기다림(1.5초) 동안 그대로
    expect(p.shown).toBe(true);
    run(p, 0.5, { on: true, ready: 0.35, order: 5 });
    expect(p.shown).toBe(false); // 기다림이 지나면 숨음
  });
  it('검토 2/2: 단계가 타일 수 때문에만 내려갔는가(countDrop)', () => {
    const px = 912, edge45 = (tileDeg(0) * px) / (512 * 16);
    const fov5 = edge45 * 0.9; // 배율로는 5단계
    expect(hipsOrder(fov5, px)).toBe(5);
    expect(countDrop(5, 4, fov5, px)).toBe(true); // 같은 배율에서 4로 = 타일 수 때문
    expect(countDrop(5, 5, fov5, px)).toBe(false);
    expect(countDrop(null, 4, fov5, px)).toBe(false);
    const fov4 = edge45 * 1.5; // 크게 줄여 배율로도 4단계(버팀 1.25배 밖)
    expect(hipsOrder(fov4 / HIPS.orderHold, px)).toBe(4);
    expect(countDrop(5, 4, fov4, px)).toBe(false); // 배율 때문 → 지금처럼 바로
  });
  it('기본값: 기다림은 덮인 몫 0.5 이상일 때만', () => {
    expect(HIPS.hideWaitMin).toBe(0.5);
    expect(HIPS.hideWaitMin).toBeLessThan(hideFracFor(HIPS));
  });

  const O = { ...HIPS, maxTiles: 40, orderHold: 1.25, orderUpFrac: 0.8 };
  it('미리 받기도 그리는 쪽의 지난 단계로 같은 버팀 — 지난 단계 4가 버티면 도착 시야도 4단계 타일', () => {
    const view = [0.3, 0.5, 0.81].map((x, _, a) => x / Math.hypot(...a));
    const px = 912, aspect = 1536 / 730;
    const edge45 = (tileDeg(0) * px) / (512 * 16);
    // 5단계가 필요한 시야 중 5단계 타일이 32~40장(버팀 구간)인 곳을 찾음
    let fov = null;
    for (let f = edge45 * 0.99; f > edge45 * 0.5; f *= 0.98) { const n = countInView(view, f, aspect, 5, O); if (n > 32 && n <= 40) { fov = f; break; } }
    expect(fov).not.toBeNull();
    const v = { viewEq: view, fovDeg: fov, aspect, screenPx: px };
    expect(viewTiles(null, v, O).order).toBe(5); // 지난 단계를 안 넘기면(예전 미리 받기) 5단계 — 그려질 단계와 다름
    const held = viewTiles(4, v, O);
    expect(held.order).toBe(4);
    expect(held.keys.every((k) => k.startsWith('4/'))).toBe(true);
  });
  it('흐림: three의 map_fragment에 바꿀 텍스처 읽기가 있고, 바꾼 결과에 uHipsBlur가 들어감', () => {
    expect(ShaderChunk.map_fragment).toContain(HIPS_MAP_READ);
    const out = blurMapFragment(ShaderChunk.map_fragment);
    expect(out).toContain('uHipsBlur');
    expect(out).not.toContain(HIPS_MAP_READ);
    expect(blurMapFragment('vec4 x = texture( map, uv );')).toBeNull(); // 문자열이 다르면 null(흐림 없이 그대로)
  });
  it('옅어지는 배율: 끝이 시작 이하여도 FADE_ZOOM_GAP 폭으로 서서히, 슬라이더는 끝 ≥ 시작 + 폭', () => {
    const O2 = { ...HIPS, fadeZoomFrom: 100, fadeZoomTo: 80 };
    expect(zoomFade(100, O2)).toBe(1);
    expect(zoomFade(100 + FADE_ZOOM_GAP / 2, O2)).toBeCloseTo(0.5, 6); // 한 번에 0이 아님
    expect(zoomFade(100 + FADE_ZOOM_GAP, O2)).toBe(0);
    const O3 = { ...HIPS, fadeZoomFrom: 100, fadeZoomTo: 190 };
    expect(clampFadeZoom('to', 60, O3)).toBe(100 + FADE_ZOOM_GAP);
    expect(clampFadeZoom('to', 150, O3)).toBe(150);
    expect(clampFadeZoom('from', 250, O3)).toBe(190 - FADE_ZOOM_GAP);
    expect(clampFadeZoom('from', 120, O3)).toBe(120);
  });
});
