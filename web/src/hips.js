// 망원 하늘 HiPS 타일 시험판(#370, 조사 docs/research/hips-telescope.md): DSS2 컬러 타일을 거울 서버에서 볼 때만 받아 하늘 구에 붙인다.
// 순수 계산만(DOM·three.js 없음). ?hips=1일 때만 main.js가 동적으로 불러옴 → 기본 화면은 이 파일을 받지도 않음.
// 타일 번호·꼭짓점: IVOA HiPS 1.0(NESTED, NorderK/DirD/NpixN, D = N/10000 정수 나눗셈 × 10000), HEALPix 계산은 healpix-lite.js(@hscmap/healpix MIT에서 옮김, Górski 2005).
// 타일 안 방향(사진 열·행 ↔ HEALPix 하위 칸)은 표준에 식이 없어 밝은 별 Hipparcos 위치 대조로 정함(hips.test.js 대조 표):
//   행(위 → 아래) = 북동(NE, healpix x) 칸 번호, 열(왼 → 오른) = 북서(NW, healpix y) 칸 번호.
import { pixcoord2vecNest, vec2pixNest } from './healpix-lite.js';

const DEG = Math.PI / 180;

export const HIPS = {
  // 거울 순서(조사 #1~#3, 11/25 모두 200·CORS 허용). CDS 본 서버(alasky)는 지금 404라 넣지 않음. 우리 서버·버킷에 복사하지 않음(unclonable)
  mirrors: [
    { name: 'ESA ESASky', base: 'https://skies.esac.esa.int/DSSColor' },
    { name: 'CSIRO CASDA', base: 'https://casda.csiro.au/hips/DSS2/color' },
    { name: 'IPAC IRSA', base: 'https://irsa.ipac.caltech.edu/data/hips/CDS/DSS2/color' },
    { name: 'STScI MAST', base: 'https://stpubdata.s3.us-east-1.amazonaws.com/mast/skybackgrounds/DSSColor' },
    { name: 'IAS Paris-Saclay', base: 'https://healpix.ias.u-psud.fr/CDS_P_DSS2_color' },
  ],
  tileWidth: 512, // properties hips_tile_width
  maxOrder: 9, // properties hips_order
  minOrder: 3, // 0~2단계는 표준상 생략될 수 있음(HiPS 1.0 4.3.1) → 3부터
  maxTiles: 40, // 한 번에 원하는 타일 상한 — 넘으면 한 단계 넓은 단계로(#396, 예전에는 가운데 40장만 잘라 가장자리가 비고 들락거림)
  // #396 ×6 깜빡임: 단계가 바뀌는 배율 근처에서 단계가 오가지 않게 — 줄일 때는 시야가 이만큼 더 넓어져야 넓은 단계로,
  // 타일 수 상한으로 내려간 단계는 한 단계 위 타일 수가 상한의 orderUpFrac 아래가 되어야 다시 올라감
  orderHold: 1.25,
  orderUpFrac: 0.8,
  settleSec: 0.5, // 시점이 이만큼 멈춘 뒤에 받기
  maxInFlight: 4, // 동시 요청
  perTick: 2, // 한 번에 새로 시작하는 요청
  minGapSec: 0.25, // 새 요청 묶음 사이 최소 간격 → 하늘이 흘러도 초당 8장 이하
  failToSwitch: 2, // 한 거울에서 연달아 이만큼 실패하면 다음 거울(모든 타일)
  timeoutMs: 12000, // 타일 하나 받기(응답 머리 + 본문 끝까지) 제한 시간 — 넘으면 취소하고 실패로 셈(장당 약 60 KB)
  cacheTiles: 64, // 메모리에 두는 타일 수(그 밖은 브라우저 HTTP 캐시)
  fadeSec: 1.5, // 사진이 보이는 동안 타일 하나씩 서서히 겹치고 걷기(단계 바꿀 때)
  // #390 사진 전체를 한 덩어리로(사람 11/26 Q184): 원하는 타일이 거의 다 모인 뒤 함께 떠오르고, 덮인 몫이 크게 줄면 함께 옅어짐
  // → 줄일 때 좁은 단계 타일만 가운데 네모로 남아 보이던 것을 없앰. 값은 ?tune=1로 사람이 고름
  appearSec: 8, // 함께 떠오르는 시간(#396 사람 '더 느리게' — 3에서 늘림, ?tune=1로 고름)
  appearBlur: 2, // #396 떠오르는 동안 흐림(텍스처 단계 치우침, 0 = 흐림 없음, 2 ≈ 4배 흐림) — 떠오를수록 또렷해짐
  // (흐림이 크면 별이 늦게 또렷해져 끝에서 가팔라짐: 8초·2에서 0.5초 오름 약 12 %, 6초·3이면 약 19 % — 계산, 측정 measure-hips.md #396)
  hideSec: 1, // 함께 옅어지는 시간
  readyFrac: 0.9, // 원하는 타일 중 이만큼 덮이면 …
  readyWaitSec: 2, // … 이만큼 기다린 뒤 떠오름(다 덮이면 바로)
  hideFrac: 0.75, // 보이는 중 덮인 몫이 이보다 작아지면 옅어짐(줄이거나 크게 돌렸을 때)
  hideWaitSec: 1.5, // #396 … 그 상태가 이만큼 이어질 때만(하늘이 돌며 가장자리 타일 몇 장이 잠깐 비는 것으로 숨었다 뜨지 않게)
  // #396 검토 1/2: 기다림은 가장자리 몇 장만 빈 경우(덮인 몫이 이 이상)만 — 그보다 크게 떨어지거나 단계가 바뀌었으면 바로 옅어짐
  // (크게 줄이면 넓은 단계 타일은 아직 없고 옛 좁은 단계 타일만 가운데 네모로 남음, #390)
  hideWaitMin: 0.5,
  prefetchGapSec: 0.4, // 확대·축소하는 동안 도착할 시야의 타일을 미리 받는 묶음 사이 간격(멈춘 뒤는 minGapSec)
  // #390 Q182: 배율 상한 ×400은 그대로(행성용), 사진만 서서히 옅어져 그린 하늘로. #396 사람 '×40~50부터 별 뚫을 것 같은 느낌'
  // (밝은 별이 건판에서 포화돼 큰 원반으로 찍힘)으로 기본 ×50 → ×190(9단계가 또렷한 한계, 조사 표) — 최종은 ?tune=1로 사람이 고름
  fadeZoomFrom: 50,
  fadeZoomTo: 190,
  starDim: 0.35, // #377 ?hipsstars=dim일 때 사진 위 그린 별 밝기(?tune=1로 비교)
  blackSrgb: 6, // #377 사진 검은 기준점(sRGB 0~255): 이만큼 빼서 건판마다 다른 옅은 바탕이 네모로 보이지 않게(타일 바탕 p25 0~7 실측)
  credit: 'DSS2 컬러 — Digitized Sky Survey(STScI/NASA, 1975~1999년 사진 건판), 색 입히기·HiPS CDS',
  license: { name: 'CC BY-NC-SA 4.0', url: 'https://creativecommons.org/licenses/by-nc-sa/4.0/' },
  staged: '가공: 하늘 구에 다시 펴서 붙임(재투영), 흐린 채 서서히 떠오름, 아주 어두운 바탕 조금 뺌, 확대할수록(×50~×190) 옅어짐',
};

/** ?hips=1일 때만 켬 */
export const hipsFromQuery = (search) => new URLSearchParams(search).get('hips') === '1';

/**
 * #377 사진 위에서 그린 별(Hipparcos 점)을 어떻게 보일지(사람이 고를 선택지): keep 그대로(기본) · dim 옅게 · hide 숨김.
 * ?hipsstars=dim 처럼, 모르는 값은 keep
 */
export const HIPS_STARS = ['keep', 'dim', 'hide'];
export const hipsStarsFromQuery = (search) => {
  const v = new URLSearchParams(search).get('hipsstars');
  return HIPS_STARS.includes(v) ? v : 'keep';
};
/** 그린 별 밝기 배율: 그 별 자리를 사진이 덮은 정도(cover 0~1, coverAt)만큼 서서히 — keep 1, dim → level, hide → 0 */
export function drawnStarGain(mode, cover, level = HIPS.starDim) {
  const c = Math.min(1, Math.max(0, Number(cover) || 0));
  const to = mode === 'hide' ? 0 : mode === 'dim' ? level : 1;
  return 1 - (1 - to) * c;
}

/** 단계 K의 타일 한 변 각(도) = √(4π / (12·4^K)) */
export const tileDeg = (order) => Math.sqrt((4 * Math.PI) / (12 * 4 ** order)) / DEG;

/**
 * 화면 세로 픽셀에 맞는 단계: 타일 한 픽셀(tileDeg/512) ≤ 화면 한 픽셀(시야/세로 픽셀)이 되는 가장 작은 K, minOrder~maxOrder
 * fovDeg = 세로 시야, screenPx = 그리는 판의 세로 픽셀
 */
export function hipsOrder(fovDeg, screenPx, opts = HIPS) {
  if (!(fovDeg > 0) || !(screenPx > 0)) return opts.minOrder;
  const k = Math.ceil(Math.log2((tileDeg(0) * screenPx) / (opts.tileWidth * fovDeg)) - 1e-9);
  return Math.min(opts.maxOrder, Math.max(opts.minOrder, k));
}

/**
 * #396 단계 고르기(그리기 쪽): hipsOrder에 두 가지 버팀을 더함 — ×6처럼 단계가 바뀌는 배율 근처에서 단계가 오가며
 * 사진이 숨었다 뜨거나 가장자리 타일이 들락거리지 않게.
 * ① 줄일 때: 지금 단계(prev)가 필요한 단계 이상이고, 시야가 orderHold배 좁았어도 그 단계면 그대로(넓은 단계로 바로 내리지 않음)
 * ② 타일 수: 원하는 타일(countAt(k), 자르지 않은 수)이 maxTiles를 넘으면 한 단계 넓게. 그렇게 내려간 단계는 한 단계 위가
 *    maxTiles × orderUpFrac 아래일 때만 다시 올라감(하늘이 돌며 39↔41장으로 오갈 때 단계가 오가지 않게)
 * prev = 지난 단계(처음이면 null), countAt(k) = 단계 k에서 화면에 걸치는 타일 수
 */
export function pickOrder(prev, fovDeg, screenPx, countAt, opts = HIPS) {
  const raw = hipsOrder(fovDeg, screenPx, opts);
  const ok = (k) => countAt(k) <= opts.maxTiles;
  if (prev != null && prev >= opts.minOrder) {
    const tight = hipsOrder(fovDeg / opts.orderHold, screenPx, opts);
    if (prev >= raw && prev <= tight && ok(prev)) return prev; // ① 줄이는 중 버팀
    if (prev < raw && ok(prev) && countAt(prev + 1) > opts.maxTiles * opts.orderUpFrac) return prev; // ② 타일 수로 내려간 단계 버팀
  }
  let k = raw;
  while (k > opts.minOrder && !ok(k)) k -= 1;
  return k;
}

/**
 * #396 검토 2/2: 단계가 타일 수 때문에만 내려가는가 — 배율만 보면(타일 수 상한 없이) 지난 단계(prev)가 그대로인데
 * 고른 단계(next)가 더 넓음. 멈춘 채 하늘이 돌아 40 → 41장이 된 경우. 그때 그리는 쪽은 새 단계 타일이 다 겹칠 때까지
 * 지난 단계를 그대로 그림(hips-sky.js) — 줄여서 내려간 경우(배율 때문)는 아니므로 지금처럼 바로
 */
export function countDrop(prev, next, fovDeg, screenPx, opts = HIPS) {
  return prev != null && next < prev && pickOrder(prev, fovDeg, screenPx, () => 0, opts) >= prev;
}

/** 타일 경로(HiPS 1.0 4.1) */
export function tilePath(order, ipix) {
  return `Norder${order}/Dir${Math.floor(ipix / 10000) * 10000}/Npix${ipix}.jpg`;
}
export const tileUrl = (mirror, order, ipix) => `${mirror.base}/${tilePath(order, ipix)}`;

/**
 * 타일 칸 좌표 → 적도 단위 벡터. ne·nw ∈ [0,1]: (0,0) 남쪽 꼭짓점, (1,1) 북쪽 꼭짓점
 */
export const tileCellToEq = (order, ipix, ne, nw) => pixcoord2vecNest(2 ** order, ipix, ne, nw);

/** 타일 사진의 (열, 행) 픽셀(행은 위에서 아래, 픽셀 가운데 = 정수 + 0.5) → 적도 단위 벡터 */
export function tilePixelToEq(order, ipix, col, row, width = HIPS.tileWidth) {
  return tileCellToEq(order, ipix, row / width, col / width);
}

/**
 * 타일을 seg × seg 격자로: 꼭짓점 적도 단위 벡터와 텍스처 좌표(u = 열, v = 1 − 행: 사진 위쪽이 v = 1)
 * 반환 { dirs: [[x,y,z]...], uvs: [[u,v]...], index: [...] }
 */
export function tileGrid(order, ipix, seg = 8) {
  const dirs = [], uvs = [], index = [];
  for (let i = 0; i <= seg; i++) {
    for (let j = 0; j <= seg; j++) {
      const ne = i / seg, nw = j / seg;
      dirs.push(tileCellToEq(order, ipix, ne, nw));
      uvs.push([nw, 1 - ne]);
    }
  }
  const at = (i, j) => i * (seg + 1) + j;
  for (let i = 0; i < seg; i++) {
    for (let j = 0; j < seg; j++) index.push(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i, j + 1));
  }
  return { dirs, uvs, index };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * 화면에 걸치는 타일 번호(가운데에서 가까운 순, maxTiles까지).
 * viewEq = 시선의 적도 단위 벡터, upEq = 화면 위쪽의 적도 벡터(없으면 아무 수직 방향 — 그때는 대각선 원을 덮음),
 * fovDeg = 세로 시야, aspect = 가로/세로. 화면 사각형을 타일 한 변의 1/4만큼 넓혀, 그 안을 타일 한 변의 1/4 간격 점으로
 * 훑어 각 점이 놓인 타일을 모음(점 간격이 넓힌 폭과 같아 화면에 걸친 타일은 빠지지 않음)
 */
export function tilesInView(viewEq, fovDeg, aspect, order, opts = HIPS, upEq = null) {
  const nside = 2 ** order;
  const tanV = Math.tan((fovDeg * DEG) / 2);
  let up = upEq;
  let limX = tanV * aspect, limY = tanV;
  if (!up) {
    const a = Math.abs(viewEq[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    up = normalize(cross(cross(viewEq, a), viewEq));
    limX = limY = tanV * Math.hypot(1, aspect);
  }
  const right = cross(viewEq, up);
  const tileTan = Math.tan(Math.min(tileDeg(order) * DEG, Math.PI / 3));
  const pad = tileTan / 4;
  limX += pad;
  limY += pad;
  const nx = Math.min(200, Math.ceil((2 * limX) / pad)), ny = Math.min(200, Math.ceil((2 * limY) / pad));
  const found = new Set();
  for (let i = 0; i <= nx; i++) {
    for (let j = 0; j <= ny; j++) {
      const x = -limX + (2 * limX * i) / nx, y = -limY + (2 * limY * j) / ny;
      const p = [viewEq[0] + x * right[0] + y * up[0], viewEq[1] + x * right[1] + y * up[1], viewEq[2] + x * right[2] + y * up[2]];
      found.add(vec2pixNest(nside, normalize(p)));
    }
  }
  const c = (ipix) => dot(tileCellToEq(order, ipix, 0.5, 0.5), viewEq);
  return [...found].map((ipix) => [ipix, c(ipix)]).sort((a, b) => b[1] - a[1]).slice(0, opts.maxTiles).map(([ipix]) => ipix);
}
/** #396 화면에 걸치는 타일 수(자르지 않음) — pickOrder의 countAt */
export function countInView(viewEq, fovDeg, aspect, order, opts = HIPS, upEq = null) {
  return tilesInView(viewEq, fovDeg, aspect, order, { ...opts, maxTiles: Infinity }, upEq).length;
}
/**
 * #396 한 시야의 단계와 타일 키 — 그리는 쪽과 미리 받기가 같은 버팀 규칙(pickOrder)을 쓰게 한 곳에.
 * prev = 그리는 쪽의 지난 단계(검토 1/2: 미리 받기도 이것을 넘겨야 그려질 단계와 같음), 반환 { order, keys }
 */
export function viewTiles(prev, { viewEq, upEq = null, fovDeg, aspect, screenPx }, opts = HIPS) {
  const counts = new Map();
  const countAt = (k) => { if (!counts.has(k)) counts.set(k, countInView(viewEq, fovDeg, aspect, k, opts, upEq)); return counts.get(k); };
  const order = pickOrder(prev, fovDeg, screenPx, countAt, opts);
  return { order, keys: tilesInView(viewEq, fovDeg, aspect, order, opts, upEq).map((ipix) => tileKey(order, ipix)) };
}

const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const normalize = (v) => { const n = Math.hypot(v[0], v[1], v[2]); return [v[0] / n, v[1] / n, v[2] / n]; };

/** 거울 고르기: 연달아 failToSwitch번 실패하면 다음 거울, 모두 실패하면 null(조용히 지금 화면 그대로) */
export function createMirrorPicker(mirrors = HIPS.mirrors, failToSwitch = HIPS.failToSwitch) {
  let i = 0, fails = 0;
  return {
    get current() { return i < mirrors.length ? mirrors[i] : null; },
    get index() { return i; },
    ok(mirror) { if (mirror === mirrors[i]) fails = 0; },
    fail(mirror) {
      if (mirror !== mirrors[i]) return; // 이미 넘어간 거울의 늦은 실패는 셈하지 않음
      if (++fails >= failToSwitch) { i += 1; fails = 0; }
    },
  };
}

/**
 * 타일 받기(#371 검토 반영): 요청마다 제한 시간(본문 끝까지)과 취소, 타일별 시도 상태.
 * - 거울 전체: 연달아 failToSwitch번 실패하면 다음 거울(createMirrorPicker)
 * - 타일 하나: 실패한 타일은 그 거울 다음 거울에서 다시 시도(한 장만 남아 실패해도 비어 있지 않게), 모든 거울에서 실패하면 그만
 * - 200으로 와도 사진을 풀지 못하면(깨진 이미지·HTML) 그 거울의 실패로 셈(#371 검토 2/2) — decode(blob)이 던지면 실패
 * fetchImpl·decode는 테스트에서 바꿔 끼움. fetch(key, path) → { blob, image, mirror } 또는 null(실패·남은 거울 없음)
 */
export function createTileFetcher({ opts = HIPS, fetchImpl = (url, init) => fetch(url, init), decode = async (blob) => blob } = {}) {
  const mirrors = opts.mirrors;
  const picker = createMirrorPicker(mirrors, opts.failToSwitch);
  const nextTry = new Map(); // key → 이 타일이 다음에 시도할 거울 번호(실패한 거울 + 1)
  const loading = new Set();
  const mirrorIndexFor = (key) => {
    const i = Math.max(picker.index, nextTry.get(key) ?? 0);
    return i < mirrors.length ? i : -1;
  };
  return {
    get inFlight() { return loading.size; },
    /** 지금 거울 전체 기준(모두 실패했으면 null) */
    get mirror() { return picker.current; },
    /** 지금 시작할 수 없음: 받는 중이거나 이 타일에 남은 거울이 없음 */
    blocked: (key) => loading.has(key) || mirrorIndexFor(key) < 0,
    /** #396 검토 2/2: 이 타일은 모든 거울에서 실패(더 받지 않음) */
    exhausted: (key) => !loading.has(key) && mirrorIndexFor(key) < 0,
    async fetch(key, path) {
      const i = mirrorIndexFor(key);
      if (i < 0 || loading.has(key)) return null;
      const m = mirrors[i];
      loading.add(key);
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs);
      try {
        const r = await fetchImpl(`${m.base}/${path}`, { mode: 'cors', credentials: 'omit', signal: ctrl.signal });
        if (!r.ok) throw new Error(String(r.status));
        const blob = await r.blob(); // 취소 신호는 본문 읽기에도 걸림
        const image = await decode(blob); // 못 풀면 이 거울의 실패 → 이 타일은 다음 거울에서
        picker.ok(m);
        nextTry.delete(key);
        return { blob, image, mirror: m };
      } catch {
        if (!ctrl.signal.aborted) ctrl.abort(); // 남은 본문 읽기도 멈춤
        picker.fail(m);
        nextTry.set(key, i + 1);
        return null;
      } finally {
        clearTimeout(timer);
        loading.delete(key);
      }
    },
  };
}

/**
 * 무엇을 받을지 정하는 순서(타일 그리기와 분리, 테스트 대상).
 * tick(dt, wantKeys, moving) → 지금 시작할 키 배열. have(key)·loading(key)는 호출 쪽 상태
 */
export function createHipsFetchPlan(opts = HIPS) {
  let still = 0, gap = opts.minGapSec;
  return {
    // has(key): 이미 있거나 받는 중. #390 aheadKeys: 확대·축소하는 동안(시야가 목표로 따라가는 중) 도착할 시야의 타일 —
    // 움직이는 중이라도 prefetchGapSec 간격으로 이것만 받음(돌리기만 할 때는 예전처럼 멈춘 뒤에)
    tick(dt, wantKeys, { moving = false, inFlight = 0, has = () => false, aheadKeys = null } = {}) {
      gap += dt;
      still = moving ? 0 : still + dt;
      const settled = still >= opts.settleSec;
      const keys = settled ? wantKeys : aheadKeys;
      if (!keys || gap < (settled ? opts.minGapSec : opts.prefetchGapSec)) return [];
      const free = Math.min(opts.perTick, opts.maxInFlight - inFlight);
      if (free <= 0) return [];
      const start = keys.filter((k) => !has(k)).slice(0, free);
      if (start.length) gap = 0;
      return start;
    },
  };
}

export const tileKey = (order, ipix) => `${order}/${ipix}`;

/** 두 타일이 하늘에서 겹치는가(NESTED: 한 단계 깊어지면 번호 × 4 + 0~3 → 깊은 쪽 번호를 2·차이 비트 밀면 얕은 쪽) */
export function tilesOverlap(o1, p1, o2, p2) {
  if (o1 === o2) return p1 === p2;
  return o1 < o2 ? Math.floor(p2 / 4 ** (o2 - o1)) === p1 : Math.floor(p1 / 4 ** (o1 - o2)) === p2;
}

/**
 * #377 걷어도 되는 타일인가(구멍·두 번 겹침 없이 단계 바꾸기): 원하지 않는 타일은, 그 자리를 덮을 원하는 타일이
 * 모두 다 겹쳐졌을 때만 걷음. 아직 없거나(받는 중·모든 거울 실패) 겹치는 중인 원하는 타일이 하나라도 있으면 남겨 구멍을 메움.
 * tile = { order, ipix }, want = [{ order, ipix, full }] (full = 다 겹쳐짐)
 */
export function canRetire(tile, want) {
  return want.every((w) => w.full || !tilesOverlap(tile.order, tile.ipix, w.order, w.ipix));
}

/**
 * #390 원하는 타일 중 사진으로 덮인 몫 0~1: 그 타일이나 그것을 품는 더 넓은 단계 타일이 다 겹쳐졌으면 덮임.
 * (더 좁은 단계 타일 몇 장은 덮임으로 치지 않음 — 줄일 때 가운데 네모만 남는 것이 이번 문제)
 * fullOf(key) = 다 겹쳐진 타일인가. 셀 타일이 없으면 0.
 * 검토 1/2: 모든 거울에서 실패한 타일도 분모에 넣음 — 그 칸은 품는 넓은 단계 타일이 실제로 덮었을 때만 덮임
 * (예전처럼 빼면 대부분 실패해도 남은 몇 장으로 '다 모임'이 되어 조각·빈 칸 경계가 다시 보임)
 */
export function wantCover(wantKeys, fullOf, opts = HIPS) {
  let n = 0, got = 0;
  for (const k of wantKeys) {
    n += 1;
    let [o, p] = k.split('/').map(Number);
    for (; o >= opts.minOrder; o--, p = Math.floor(p / 4)) if (fullOf(tileKey(o, p))) { got += 1; break; }
  }
  return n ? got / n : 0;
}

/** #390 검토 1/2: 숨김 기준은 늘 모임 기준보다 HIDE_GAP 낮게(모임 기준을 슬라이더로 낮춰도 떠오른 프레임에 바로 숨지 않게) */
export const HIDE_GAP = 0.1;
export const hideFracFor = (opts = HIPS) => Math.min(opts.hideFrac, opts.readyFrac - HIDE_GAP);
/** #396 검토 2/2: '바로 숨김' 기준은 늘 숨김 기준보다 HIDE_GAP 낮게(모임 기준을 0.6 이하로 낮춰도 '숨기 전 기다림'이 효과 있게) */
export const hideWaitMinFor = (opts = HIPS) => Math.min(opts.hideWaitMin ?? 0, hideFracFor(opts) - HIDE_GAP);

/**
 * #390 사진 전체 보이기 정도(한 덩어리, 0~1). step(dt, { on, ready, order }) → 화면에 쓸 값(부드럽게 시작·끝).
 * 다 덮이면(ready 1) 또는 readyFrac 이상으로 readyWaitSec 기다리면 appearSec 동안 떠오름, 보이는 중 hideFrac 아래면 hideSec 동안 옅어짐.
 * order = 지금 원하는 타일 단계(없으면 단계 바뀜은 보지 않음)
 */
export function createPhotoLevel(opts = HIPS) {
  let level = 0, shown = false, wait = 0, low = 0, lastOrder = null, orderMoved = false;
  return {
    get level() { return level; },
    get shown() { return shown; },
    step(dt, { on, ready, order = null }) {
      if (!on) { shown = false; wait = 0; low = 0; } else if (ready >= 1 - 1e-9) shown = true;
      else if (ready >= opts.readyFrac) { wait += dt; if (wait >= opts.readyWaitSec) shown = true; } else wait = 0;
      // #396 검토 1/2: 보이는 중 단계가 바뀌면 다시 다 덮일 때까지 기억(바뀐 단계로 덜 덮였으면 기다리지 않음)
      if (on && order != null && lastOrder != null && order !== lastOrder && shown) orderMoved = true;
      lastOrder = on ? order : null;
      const below = shown && ready < hideFracFor(opts);
      if (!below) orderMoved = false;
      // #396 보이는 중 덮인 몫이 숨김 기준 아래로 hideWaitSec 이어질 때만 옅어짐(하늘이 돌며 가장자리 몇 장이 잠깐 비는 것은 버팀).
      // 검토 1/2: 그 기다림은 가장자리 몇 장만 빈 경우(ready ≥ hideWaitMin, 같은 단계)만 — 크게 떨어지거나 단계가 바뀌었으면 바로
      low = below ? low + dt : 0;
      const quick = ready < hideWaitMinFor(opts) || orderMoved;
      if (below && (quick || low >= (opts.hideWaitSec ?? 0) - 1e-9)) { shown = false; wait = 0; low = 0; orderMoved = false; }
      level = shown ? Math.min(1, level + dt / opts.appearSec) : Math.max(0, level - dt / opts.hideSec);
      return level * level * (3 - 2 * level);
    },
  };
}

/** #396 검토 1/2: 옅어지는 배율 구간의 최소 폭 — 끝이 시작보다 작거나 같아도 한 번에 사라지지 않게 */
export const FADE_ZOOM_GAP = 10;
/** 조정 패널 슬라이더 값 고치기: 끝(which 'to')은 시작 + FADE_ZOOM_GAP 이상, 시작('from')은 끝 − FADE_ZOOM_GAP 이하 */
export function clampFadeZoom(which, v, opts = HIPS) {
  return which === 'to' ? Math.max(v, opts.fadeZoomFrom + FADE_ZOOM_GAP) : Math.min(v, opts.fadeZoomTo - FADE_ZOOM_GAP);
}

/** #390 Q182 배율에 따른 사진 밝기 배율: fadeZoomFrom 이하 1, fadeZoomTo 이상 0, 사이는 부드럽게 */
export function zoomFade(zoom, opts = HIPS) {
  const a = opts.fadeZoomFrom, b = Math.max(opts.fadeZoomTo, a + FADE_ZOOM_GAP);
  const t = Math.min(1, Math.max(0, (zoom - a) / (b - a)));
  return 1 - t * t * (3 - 2 * t);
}

/** #396 떠오르는 동안 흐림: 사진 보이기 정도(level, 0~1 선형)가 낮을수록 텍스처 단계를 넓게 치우침(appearBlur → 0) */
export const appearBlurBias = (level, opts = HIPS) => (opts.appearBlur ?? 0) * (1 - Math.min(1, Math.max(0, level))) ** 2;

/**
 * #396 흐림을 넣은 three.js map_fragment(ShaderChunk.map_fragment 문자열) — 텍스처 읽기에 단계 치우침 uHipsBlur를 더함.
 * 바꿀 문자열이 없으면(three 업그레이드로 바뀜) null → 호출 쪽은 흐림 없이 그대로 씀(시험이 문자열이 맞는지 봄)
 */
export const HIPS_MAP_READ = 'texture2D( map, vMapUv )';
export function blurMapFragment(src) {
  if (typeof src !== 'string' || !src.includes(HIPS_MAP_READ)) return null;
  return src.replace(HIPS_MAP_READ, 'texture2D( map, vMapUv, uHipsBlur )');
}

/** sRGB 0~255 값 → 선형(three.js 재질 안 색 공간). 사진 검은 기준점에 씀 */
export const srgbToLinear = (v) => { const c = v / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };

/**
 * #377 검토 1/2: 한 방향을 사진이 덮은 정도 0~1 — 그 방향이 놓인 타일(단계마다 하나, NESTED라 가장 깊은 번호를 나누면 됨) 중
 * 가장 진한 불투명도. opacityOf(key) → 0~1(없으면 undefined). 타일이 늦거나 실패한 곳은 0 → 그 자리 그린 별은 그대로
 */
export function coverAt(dirEq, opacityOf, opts = HIPS) {
  const deep = vec2pixNest(2 ** opts.maxOrder, dirEq);
  let c = 0;
  for (let o = opts.minOrder; o <= opts.maxOrder; o++) c = Math.max(c, opacityOf(tileKey(o, Math.floor(deep / 4 ** (opts.maxOrder - o)))) ?? 0);
  return Math.min(1, Math.max(0, c));
}

/**
 * #377 그린 별마다 밝기 배율을 out(Float32Array, 별 수)에 씀: 시선에서 cosLim(코사인) 안의 별만 coverAt으로 계산,
 * 나머지는 1. dirs = 별 적도 단위 벡터(Float32Array 3n). 반환 = 값이 바뀌었는지(바뀐 때만 GPU로 올림)
 */
export function drawnStarGains({ dirs, out, viewEq, cosLim, opacityOf, mode, level = HIPS.starDim, opts = HIPS }) {
  let changed = false;
  const d = [0, 0, 0];
  for (let i = 0; i < out.length; i++) {
    let g = 1;
    if (mode !== 'keep') {
      d[0] = dirs[i * 3]; d[1] = dirs[i * 3 + 1]; d[2] = dirs[i * 3 + 2];
      if (d[0] * viewEq[0] + d[1] * viewEq[1] + d[2] * viewEq[2] >= cosLim) g = drawnStarGain(mode, coverAt(d, opacityOf, opts), level);
    }
    if (Math.abs(out[i] - g) > 1e-4) { out[i] = g; changed = true; }
  }
  return changed;
}
