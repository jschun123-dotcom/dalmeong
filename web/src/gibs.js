// 망원 지구 자세히 (#243, 결정 018 사람 11/22 오후): 지구를 망원으로 당기면 지금 보이는 구역만큼 NASA GIBS 위성 지도를 받아
// 지구 공 바탕 위에 서서히 겹친다(당길수록 더 좁고 자세한 조각).
// 기본 = NOAA-20 VIIRS 그날 낮 사진(실제 구름 포함, 현지 오후 1시 반쯤 지나간 궤도들을 이어 붙임 — 화면 시각과 몇 시간 다를 수 있음).
//   그 사진이 덮는 곳은 GMGSI 구름·히마와리를 걷고 그 사진을 보여 줌(구름이 두 번 그려지지 않게). 궤도 사이 빈 곳(검정)은 바탕 그대로.
// 비교 ?gibs=bm = Blue Marble Next Generation(구름 없는 합성, 계절 하나라 화면 달과 다를 수 있음), ?gibs=off = 끔.
// DOM·three.js와 무관한 순수 계산(계약 테스트 대상).
const DEG = Math.PI / 180;

/** 층: name = GIBS 층 이름, degPerPx = 원본 격자(이보다 자세히 받아도 더 또렷하지 않음), clouds = 사진에 구름이 있음, dated = 날짜별 */
export const GIBS_LAYERS = {
  viirs: { name: 'VIIRS_NOAA20_CorrectedReflectance_TrueColor', degPerPx: 360 / 163840, clouds: true, dated: true, label: 'NOAA-20 VIIRS 그날 낮 사진' }, // 250 m
  bm: { name: 'BlueMarble_NextGeneration', degPerPx: 360 / 86400, clouds: false, dated: false, label: 'Blue Marble Next Generation(구름 없는 합성)' }, // 500 m
};

export const GIBS = {
  wms: 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi',
  layer: 'viirs',
  nativeDegPerPx: GIBS_LAYERS.viirs.degPerPx,
  maxPx: 1024, // 요청 하나의 가로·세로 최대 픽셀(서버 부담). 더 크면 여러 요청으로 나눠 받아 붙임(gibsParts)
  maxTexPx: 4096, // 붙인 사진의 가로·세로 최대 픽셀(텍스처 한도·메모리). 여백 1.4배를 빼도 세로 약 2,900 화면 픽셀까지 1:1
  margin: 1.4, // 보이는 구역보다 이만큼 넓게 받아 조금 움직여도 다시 받지 않게
  settleSec: 0.6, // 시점이 이만큼 멈춘 뒤에만 받음
  minGapSec: 1.5, // 두 요청 사이 최소 간격
  fadeSec: 1.5, // 새 조각이 서서히 나타나는 시간
  maxSpanDeg: 40, // 보이는 구역이 이보다 넓으면(덜 당김) 바탕 지도로 충분 — 받지 않음
};

/**
 * 원판 좌표(지구 원판 반지름 = 1, x 동쪽·y 북쪽) → 지구 고정 위도·경도(도). 원판 밖이면 null.
 * obsR = 관측자 거리(지구 반지름 단위), sub = 원판 한가운데 지점 { lonDeg, latDeg }. earth-globe.js 셰이더와 같은 식
 */
export function discToLatLon([x, y], obsR, sub) {
  const r2 = x * x + y * y;
  if (r2 > 1) return null;
  const tanLimb = 1 / Math.sqrt(obsR * obsR - 1);
  const rd = norm([x * tanLimb, y * tanLimb, -1]);
  const ro = [0, 0, obsR];
  const b = dot(ro, rd);
  const h = Math.max(b * b - (dot(ro, ro) - 1), 0);
  const t = -b - Math.sqrt(h);
  const p = norm([ro[0] + rd[0] * t, ro[1] + rd[1] * t, ro[2] + rd[2] * t]);
  const lon = sub.lonDeg * DEG, lat = sub.latDeg * DEG;
  const cl = Math.cos(lon), sl = Math.sin(lon), cp = Math.cos(lat), sp = Math.sin(lat);
  const e = [
    p[0] * -sl + p[1] * -sp * cl + p[2] * cp * cl,
    p[0] * cl + p[1] * -sp * sl + p[2] * cp * sl,
    p[1] * cp + p[2] * sp,
  ];
  return { latDeg: Math.asin(Math.max(-1, Math.min(1, e[2]))) / DEG, lonDeg: Math.atan2(e[1], e[0]) / DEG };
}

/**
 * 지금 보이는 구역(위경도 상자). center = 시선이 원판에 닿는 자리(원판 좌표), halfW·halfH = 화면 절반 너비·높이(원판 반지름 단위).
 * 네 모서리·네 변 가운데가 모두 원판 안일 때만(가장자리가 보이면 덜 당긴 것 → null). 경도는 가운데 경도 기준으로 이어 붙임
 * 반환 { latMin, latMax, lonMin, lonMax } (경도는 −180~180을 넘을 수 있음 — gibsBox가 lonMin을 −180~180으로 맞춤)
 */
export function viewBox(center, halfW, halfH, obsR, sub) {
  const c = discToLatLon(center, obsR, sub);
  if (!c) return null;
  const pts = [];
  for (const sx of [-1, 0, 1]) for (const sy of [-1, 0, 1]) {
    const q = discToLatLon([center[0] + sx * halfW, center[1] + sy * halfH], obsR, sub);
    if (!q) return null;
    pts.push(q);
  }
  const unwrap = (l) => c.lonDeg + ((((l - c.lonDeg) % 360) + 540) % 360) - 180;
  const lats = pts.map((q) => q.latDeg), lons = pts.map((q) => unwrap(q.lonDeg));
  return { latMin: Math.min(...lats), latMax: Math.max(...lats), lonMin: Math.min(...lons), lonMax: Math.max(...lons) };
}

/**
 * 받을 상자와 크기: 보이는 구역을 margin배 넓히고(위도 −90~90 안으로. 경도는 lonMin을 −180~180에 두고 그대로 — 날짜변경선을 넘으면
 * lonMax가 180을 넘음, gibsParts가 두 요청으로 나눔),
 * 픽셀 = 화면에서 그 구역이 차지하는 픽셀(screenPx = 보이는 구역 세로의 화면 픽셀)만큼, 원본 해상도·maxTexPx를 넘지 않게.
 * 너무 넓으면(maxSpanDeg) null
 */
export function gibsBox(view, screenPx, opts = GIBS) {
  if (!view) return null;
  const spanLat = view.latMax - view.latMin;
  const spanLon = view.lonMax - view.lonMin;
  if (Math.max(spanLat, spanLon) > opts.maxSpanDeg) return null;
  const m = opts.margin;
  const cLat = (view.latMin + view.latMax) / 2, cLon = (view.lonMin + view.lonMax) / 2;
  const hLat = Math.min(90, (spanLat * m) / 2), hLon = Math.min(180, (spanLon * m) / 2);
  const latMin = Math.max(-90, cLat - hLat), latMax = Math.min(90, cLat + hLat);
  const lonMin = ((((cLon - hLon + 180) % 360) + 360) % 360) - 180;
  const lonMax = lonMin + 2 * hLon;
  // 보이는 구역 세로가 화면 screenPx → 1픽셀에 필요한 도
  const need = Math.max(opts.nativeDegPerPx, spanLat / Math.max(1, screenPx));
  let degPerPx = need;
  const w0 = (lonMax - lonMin) / degPerPx, h0 = (latMax - latMin) / degPerPx;
  // 요청 한도(maxPx)가 아니라 붙인 사진 한도(maxTexPx)로만 줄임 — 여백까지 1024로 줄이면 1080 화면에서 보이는 구역이 약 731px뿐(Codex 17bee10 지적 1)
  if (Math.max(w0, h0) > opts.maxTexPx) degPerPx *= Math.max(w0, h0) / opts.maxTexPx;
  return {
    latMin, latMax, lonMin, lonMax,
    width: Math.max(16, Math.round((lonMax - lonMin) / degPerPx)),
    height: Math.max(16, Math.round((latMax - latMin) / degPerPx)),
    degPerPx,
    view: { latMin: view.latMin, latMax: view.latMax, lonMin: view.lonMin, lonMax: view.lonMax }, // 여백 없는 실제 보이는 구역(covers가 씀)
  };
}

/**
 * 받을 상자를 GIBS에 보낼 요청들로 나눔. 각 조각 = { ...box의 위경도 일부, x, y, width, height } — x·y = 붙인 사진에서 왼쪽 위 픽셀.
 * ① 날짜변경선을 넘으면(lonMax > 180) [lonMin~180, −180~lonMax−360] 두 열로(GIBS 범위 안)
 * ② 열·행이 maxPx보다 크면 maxPx 이하로 고르게 더 나눔(요청 하나 ≤ maxPx × maxPx, 조각을 다 붙이면 box.width × box.height)
 */
export function gibsParts(box, maxPx = GIBS.maxPx) {
  if (!box) return [];
  const degX = (box.lonMax - box.lonMin) / box.width, degY = (box.latMax - box.latMin) / box.height;
  // 열: 날짜변경선에서 먼저 나눔
  let cols = [{ lonMin: box.lonMin, lonMax: box.lonMax, x: 0, width: box.width }];
  if (box.lonMax > 180) {
    const w1 = Math.min(box.width - 1, Math.max(1, Math.round((box.width * (180 - box.lonMin)) / (box.lonMax - box.lonMin))));
    cols = [
      { lonMin: box.lonMin, lonMax: 180, x: 0, width: w1 },
      { lonMin: -180, lonMax: box.lonMax - 360, x: w1, width: box.width - w1 },
    ];
  }
  // 픽셀 n개를 k등분(k = ⌈n / maxPx⌉) — 앞쪽부터 한 픽셀씩 더
  const split = (n) => {
    const k = Math.ceil(n / maxPx);
    return Array.from({ length: k }, (_, i) => Math.floor(n / k) + (i < n % k ? 1 : 0));
  };
  const parts = [];
  for (const c of cols) {
    let x = c.x;
    for (const w of split(c.width)) {
      const lonMin = c.lonMin + (x - c.x) * degX;
      let y = 0;
      for (const h of split(box.height)) {
        const latMax = box.latMax - y * degY; // 사진 위쪽 = 북쪽
        parts.push({ ...box, lonMin, lonMax: lonMin + w * degX, latMin: latMax - h * degY, latMax, x, y, width: w, height: h });
        y += h;
      }
      x += w;
    }
  }
  // 경계 값은 계산 오차 없이 상자·날짜변경선 그대로
  for (const p of parts) {
    if (p.x === 0) p.lonMin = box.lonMin;
    if (p.y === 0) p.latMax = box.latMax;
    if (p.y + p.height === box.height) p.latMin = box.latMin;
  }
  for (const c of cols) for (const p of parts) {
    if (p.x + p.width === c.x + c.width) p.lonMax = c.lonMax;
    if (p.x === c.x) p.lonMin = c.lonMin;
  }
  return parts;
}

/**
 * 이미 받은(또는 받는 중인) 조각 have로 지금 필요한 want를 덮나: 받은 상자(여백 포함)가 want의 **실제 보이는 구역**(want.view, 여백 없음)을
 * 덮음 + 해상도가 필요의 1.5배 안 + 같은 날짜(경도는 360° 돌려 맞춤). 여백 상자끼리 비교하면 조금만 움직여도 못 덮어 여백이 소용없음(PR #258 검토 ③)
 */
export function covers(have, want) {
  if (!have || !want) return false;
  const v = want.view ?? want;
  const s = Math.round((have.lonMin + have.lonMax - v.lonMin - v.lonMax) / 720) * 360;
  return have.latMin <= v.latMin && have.latMax >= v.latMax && have.lonMin <= v.lonMin + s && have.lonMax >= v.lonMax + s
    && have.degPerPx <= want.degPerPx * 1.5 && (have.date ?? null) === (want.date ?? null);
}

/**
 * 날짜별 층의 날짜(UTC 'YYYY-MM-DD'): 화면 시각에서 lagH시간 앞 — 그날 낮 궤도가 다 모여 올라오기까지 몇 시간 걸려서
 * (GIBS 설명: 관측 뒤 약 3시간 안). 화면 시각이 '지금'에 가까워도 빈 사진을 받지 않게 18시간 앞 날짜
 */
export const GIBS_LAG_H = 18;
export function gibsDate(screenMs, lagH = GIBS_LAG_H) {
  return new Date(screenMs - lagH * 3_600_000).toISOString().slice(0, 10);
}

/** GIBS WMS 1.3.0 GetMap 주소(EPSG:4326은 BBOX가 위도,경도 순서). layer = GIBS_LAYERS 키, date = 날짜별 층의 날짜 */
export function gibsUrl(box, layer = GIBS.layer, date = null) {
  const L = GIBS_LAYERS[layer];
  const f = (v) => v.toFixed(4);
  const q = new URLSearchParams({
    SERVICE: 'WMS', REQUEST: 'GetMap', VERSION: '1.3.0', LAYERS: L.name, STYLES: '', CRS: 'EPSG:4326',
    BBOX: [box.latMin, box.lonMin, box.latMax, box.lonMax].map(f).join(','),
    WIDTH: String(box.width), HEIGHT: String(box.height), FORMAT: 'image/jpeg',
  });
  if (L.dated && date) q.set('TIME', date);
  return `${GIBS.wms}?${q}`;
}

/** 출처 패널 한 줄: 지금 보이는 조각의 층·날짜(조각이 바뀌면 다시 씀) */
export function gibsCreditText(layer, date = null) {
  const L = GIBS_LAYERS[layer];
  if (!L) return '';
  return ` · 망원 지구 자세히: NASA GIBS ${L.label}${L.dated && date ? ` ${date}(UTC)` : ''}` +
    (L.clouds ? ' — 그 사진의 구름(화면 시각과 몇 시간 다를 수 있음), 그 자리는 화면 시각 구름 대신' : ' — 과거 합성, 계절 하나');
}

/** 망원 최대 배율용: GIBS를 켜면 지구 원반 가운데 기준 원본 해상도(500 m)만큼 당길 수 있음 — 원판 지름 = 2 rad ÷ 픽셀 각 */
export const gibsDiscPx = (degPerPx = GIBS.nativeDegPerPx) => 2 / (degPerPx * DEG);

/** 주소 옵션 ?gibs=: 'viirs'(기본)·'bm'(Blue Marble 비교)·'off'(끔) → 층 키 또는 null */
export function gibsFromQuery(search) {
  let v = null;
  try { v = new URLSearchParams(search ?? '').get('gibs'); } catch { /* 기본 */ }
  if (v === 'off') return null;
  return Object.hasOwn(GIBS_LAYERS, v ?? '') ? v : GIBS.layer; // in은 상속 속성(constructor·toString)도 받아 버림(Codex 17bee10 지적 2)
}

/**
 * 받기 순서(시점이 멈춘 뒤 한 번, 하나씩): 매 프레임 tick(dt, want, moving). want = gibsBox 결과(날짜별 층이면 want.date) | null,
 * moving = 사람이 시점·배율을 움직이는 중인가(지구 자전으로 상자가 조금씩 옮겨 가는 것은 움직임이 아님 — margin으로 덮음).
 * 반환 = 지금 요청할 상자 | null. 받기가 끝나면 done(box, ok, date) — date = 도착한 때의 화면 날짜, 요청과 다르면 버림(false).
 * stale(date) = 얹힌 조각의 날짜가 화면 날짜와 다름(화면 날짜가 넘어가거나 되감김 → 조각을 걷고 reset)
 */
export function createGibsQueue(opts = GIBS) {
  let still = 0, gap = opts.minGapSec, busy = null, have = null;
  return {
    tick(dt, want, moving = false) {
      gap += dt;
      still = moving ? 0 : still + dt;
      if (!want || busy || still < opts.settleSec || gap < opts.minGapSec || covers(have, want)) return null;
      busy = want;
      gap = 0;
      return want;
    },
    done(box, ok, date = box?.date ?? null) {
      if (busy !== box) return false;
      busy = null;
      if (!ok || (box.date ?? null) !== (date ?? null)) return false;
      have = box;
      return true;
    },
    stale: (date = null) => !!have && (have.date ?? null) !== (date ?? null),
    reset() { have = null; },
    get have() { return have; },
    get busy() { return busy; },
  };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
