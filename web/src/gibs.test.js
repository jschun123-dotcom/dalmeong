// 계약(#243): 원판 → 위경도(셰이더와 같은 식), 보이는 구역, 받을 상자(넓히기·자르기·해상도 상한), 덮음 판정, 주소, 받기 순서.
// 기대값은 규칙에서: 원판 한가운데 = 그 지점 위경도, 원판 밖·가장자리가 보이면 null, 원본 500 m보다 자세히 받지 않음.
import { describe, expect, it } from 'vitest';
import { GIBS, GIBS_LAYERS, covers, createGibsQueue, discToLatLon, gibsBox, gibsCreditText, gibsDate, gibsDiscPx, gibsFromQuery, gibsParts, gibsUrl, viewBox } from './gibs.js';

const OBS = 12; // 1/5 거리 달 ≈ 지구 반지름 12배
const SUB = { lonDeg: 127, latDeg: 10 };

describe('원판 → 위경도', () => {
  it('원판 한가운데 = 원판 한가운데 지점, 원판 밖은 null', () => {
    const c = discToLatLon([0, 0], OBS, SUB);
    expect(c.latDeg).toBeCloseTo(10, 6);
    expect(c.lonDeg).toBeCloseTo(127, 6);
    expect(discToLatLon([0.8, 0.7], OBS, SUB)).toBeNull();
  });
  it('x = 동쪽(경도 커짐), y = 북쪽(위도 커짐)', () => {
    expect(discToLatLon([0.1, 0], OBS, SUB).lonDeg).toBeGreaterThan(127);
    expect(discToLatLon([0, 0.1], OBS, SUB).latDeg).toBeGreaterThan(10);
  });
  it('적도 한가운데에서 원판 가장자리 = 경도 90° − 시선 각(보이는 반구가 조금 작음)', () => {
    const edge = discToLatLon([0.999999, 0], OBS, { lonDeg: 0, latDeg: 0 });
    expect(edge.lonDeg).toBeCloseTo(90 - Math.asin(1 / OBS) * (180 / Math.PI), 0); // 가장자리는 기울기가 커서 0.1° 안쪽까지만
  });
});

describe('보이는 구역', () => {
  it('가운데 작은 창: 가운데 지점을 품는 좁은 상자', () => {
    const v = viewBox([0, 0], 0.05, 0.03, OBS, SUB);
    expect(v.latMin).toBeLessThan(10);
    expect(v.latMax).toBeGreaterThan(10);
    expect(v.lonMin).toBeLessThan(127);
    expect(v.lonMax).toBeGreaterThan(127);
    expect(v.lonMax - v.lonMin).toBeLessThan(10);
  });
  it('가장자리가 보이면(덜 당김) null', () => {
    expect(viewBox([0, 0], 1.2, 0.8, OBS, SUB)).toBeNull();
    expect(viewBox([0.95, 0], 0.1, 0.1, OBS, SUB)).toBeNull();
  });
  it('날짜변경선 근처에서도 경도가 이어짐(폭이 360°로 튀지 않음)', () => {
    const v = viewBox([0, 0], 0.05, 0.05, OBS, { lonDeg: 179.9, latDeg: 0 });
    expect(v.lonMax - v.lonMin).toBeLessThan(10);
  });
});

describe('받을 상자', () => {
  const view = { latMin: 30, latMax: 40, lonMin: 120, lonMax: 135 };
  it('margin배 넓힘, 위도·경도 순서 그대로', () => {
    const b = gibsBox(view, 1000);
    expect(b.latMax - b.latMin).toBeCloseTo(10 * GIBS.margin, 6);
    expect(b.lonMax - b.lonMin).toBeCloseTo(15 * GIBS.margin, 6);
  });
  it('붙인 사진은 maxTexPx를 넘지 않고, 원본보다 자세하지 않음', () => {
    const b = gibsBox(view, 5000);
    expect(Math.max(b.width, b.height)).toBeLessThanOrEqual(GIBS.maxTexPx + 1);
    const tiny = gibsBox({ latMin: 35, latMax: 35.2, lonMin: 127, lonMax: 127.3 }, 1080);
    expect(tiny.degPerPx).toBeGreaterThanOrEqual(GIBS.nativeDegPerPx);
  });
  it('너무 넓으면 받지 않음', () => {
    expect(gibsBox({ latMin: -30, latMax: 30, lonMin: 100, lonMax: 160 }, 1000)).toBeNull();
  });
  it('날짜변경선을 넘으면 보이는 구역 가운데 그대로(한쪽으로 밀지 않음), lonMin은 −180~180', () => {
    const b = gibsBox({ latMin: 0, latMax: 5, lonMin: 178, lonMax: 183 }, 1000);
    expect(b.lonMin).toBeGreaterThanOrEqual(-180);
    expect(b.lonMin).toBeLessThan(180);
    expect((b.lonMin + b.lonMax) / 2).toBeCloseTo(180.5, 6);
    expect(b.lonMax - b.lonMin).toBeCloseTo(5 * GIBS.margin, 6);
    const w = gibsBox({ latMin: 0, latMax: 5, lonMin: -182, lonMax: -177 }, 1000); // 같은 구역을 서쪽 경도로 적어도 같은 상자
    expect(w.lonMin).toBeCloseTo(b.lonMin, 6);
  });
});

describe('날짜변경선 나누기', () => {
  // 화면에서 보이는 경도 178~183°(= 178~180°, −180~−177°): 두 요청이 그 양쪽을 다 덮어야 함
  const b = gibsBox({ latMin: 0, latMax: 5, lonMin: 178, lonMax: 183 }, 500); // 7° × 7° 700px — 한 행, 날짜변경선으로만 두 열
  const parts = gibsParts(b);
  it('넘지 않고 maxPx 안이면 상자 하나 그대로', () => {
    const one = gibsBox({ latMin: 30, latMax: 40, lonMin: 120, lonMax: 135 }, 400);
    expect(Math.max(one.width, one.height)).toBeLessThanOrEqual(GIBS.maxPx);
    expect(gibsParts(one)).toEqual([{ ...one, x: 0, y: 0 }]);
    expect(gibsParts(null)).toEqual([]);
  });
  it('넘으면 두 요청: 동쪽 끝(…~180°)과 서쪽 끝(−180°~…), 둘 다 GIBS 범위 안', () => {
    expect(parts).toHaveLength(2);
    expect(parts[0].lonMin).toBeCloseTo(b.lonMin, 9);
    expect(parts[0].lonMax).toBe(180);
    expect(parts[1].lonMin).toBe(-180);
    expect(parts[1].lonMax).toBeCloseTo(b.lonMax - 360, 9);
    for (const p of parts) {
      const [, lonMin, , lonMax] = new URL(gibsUrl(p, 'viirs', '2026-11-22')).searchParams.get('BBOX').split(',').map(Number);
      expect(lonMin).toBeGreaterThanOrEqual(-180);
      expect(lonMax).toBeLessThanOrEqual(180);
    }
  });
  it('보이는 경도 양쪽(179°, −178°)이 각각 한 요청 안', () => {
    const inside = (p, lon) => p.lonMin <= lon && lon <= p.lonMax;
    expect(parts.filter((p) => inside(p, 179))).toHaveLength(1);
    expect(parts.filter((p) => inside(p, -178))).toHaveLength(1);
  });
  it('픽셀은 경도 비율대로 나누고 합 = 상자 너비, 두 번째는 첫 번째 바로 오른쪽', () => {
    expect(parts[0].width + parts[1].width).toBe(b.width);
    expect(parts[1].x).toBe(parts[0].width);
    const perDeg = b.width / (b.lonMax - b.lonMin);
    expect(Math.abs(parts[0].width - (180 - b.lonMin) * perDeg)).toBeLessThanOrEqual(0.5);
    expect(parts[0].height).toBe(b.height);
  });
});

// Codex 17bee10 지적 1: 1080 화면에서 GIBS 최대 배율(원본 해상도 = 화면 1픽셀)까지 당겨도 받은 사진이 화면 1픽셀에 1픽셀 이상
describe('최대 배율에서 화면 픽셀만큼 받기(요청 나누기)', () => {
  const N = GIBS_LAYERS.viirs.degPerPx;
  const opts = { ...GIBS, nativeDegPerPx: N };
  it.each([[1080, 16 / 9], [1440, 16 / 9], [768, 4 / 3], [1600, 16 / 10]])('세로 %i px, 가로세로비 %f', (H, aspect) => {
    const spanLat = N * H; // 최대 배율: 보이는 세로 = 원본 픽셀 H개
    const view = { latMin: 35, latMax: 35 + spanLat, lonMin: 127, lonMax: 127 + spanLat * aspect };
    const b = gibsBox(view, H, opts);
    // 보이는 구역에 들어간 사진 픽셀 ≥ 화면 픽셀(1:1), 원본보다 자세하지 않음
    expect(spanLat / b.degPerPx).toBeGreaterThanOrEqual(H - 1e-6);
    expect(b.degPerPx).toBeGreaterThanOrEqual(N - 1e-15);
    const parts = gibsParts(b);
    for (const p of parts) expect(Math.max(p.width, p.height)).toBeLessThanOrEqual(GIBS.maxPx); // 요청 하나는 maxPx 이하
    // 조각을 붙이면 빈틈·겹침 없이 상자 전체
    expect(parts.reduce((a, p) => a + p.width * p.height, 0)).toBe(b.width * b.height);
    for (const p of parts) {
      expect(p.x + p.width).toBeLessThanOrEqual(b.width);
      expect(p.y + p.height).toBeLessThanOrEqual(b.height);
      expect((p.lonMax - p.lonMin) / p.width).toBeCloseTo((b.lonMax - b.lonMin) / b.width, 12); // 조각마다 상자와 같은 해상도
      expect(b.latMax - (p.y * (b.latMax - b.latMin)) / b.height).toBeCloseTo(p.latMax, 9); // 위쪽 = 북쪽
    }
    if (H === 1080) expect(parts.length).toBeGreaterThan(1); // 예전(1024 한 장)이면 731px뿐이던 경우
  });
  it('붙인 사진 한도(maxTexPx 4096)를 넘는 큰 화면(4K 16:9)은 한도만큼만 — 한도 안에서 가장 자세히', () => {
    const H = 2160, spanLat = N * H;
    const b = gibsBox({ latMin: 35, latMax: 35 + spanLat, lonMin: 127, lonMax: 127 + spanLat * (16 / 9) }, H, opts);
    expect(Math.max(b.width, b.height)).toBeLessThanOrEqual(GIBS.maxTexPx + 1);
    expect(Math.max(b.width, b.height)).toBeGreaterThanOrEqual(GIBS.maxTexPx - 1);
  });
  it('날짜변경선 + 큰 상자: 두 열 각각을 maxPx 이하로 나누고 모두 GIBS 범위 안', () => {
    const spanLat = N * 1080;
    const b = gibsBox({ latMin: 0, latMax: spanLat, lonMin: 179.5, lonMax: 179.5 + spanLat * 1.8 }, 1080, opts);
    const parts = gibsParts(b);
    for (const p of parts) {
      expect(p.lonMin).toBeGreaterThanOrEqual(-180);
      expect(p.lonMax).toBeLessThanOrEqual(180);
      expect(Math.max(p.width, p.height)).toBeLessThanOrEqual(GIBS.maxPx);
    }
    expect(parts.some((p) => p.lonMax === 180) && parts.some((p) => p.lonMin === -180)).toBe(true);
    expect(parts.reduce((a, p) => a + p.width * p.height, 0)).toBe(b.width * b.height);
  });
});

describe('덮음', () => {
  const have = { latMin: 30, latMax: 40, lonMin: 120, lonMax: 135, degPerPx: 0.01 };
  it('상자 안이고 해상도가 필요의 1.5배 안이면 덮음', () => {
    expect(covers(have, { latMin: 32, latMax: 38, lonMin: 122, lonMax: 130, degPerPx: 0.008 })).toBe(true);
    expect(covers(have, { latMin: 32, latMax: 38, lonMin: 122, lonMax: 130, degPerPx: 0.005 })).toBe(false); // 더 당김
    expect(covers(have, { latMin: 29, latMax: 38, lonMin: 122, lonMax: 130, degPerPx: 0.01 })).toBe(false); // 밖
    expect(covers(null, have)).toBe(false);
    expect(covers({ ...have, date: '2026-11-21' }, { latMin: 32, latMax: 38, lonMin: 122, lonMax: 130, degPerPx: 0.01, date: '2026-11-22' })).toBe(false); // 날짜가 바뀜
  });
  it('날짜변경선을 넘는 조각은 360° 돌려 적은 경도도 덮음', () => {
    const wrap = { latMin: 0, latMax: 5, lonMin: 176, lonMax: 186, degPerPx: 0.01 };
    expect(covers(wrap, { latMin: 1, latMax: 4, lonMin: -179, lonMax: -176, degPerPx: 0.01 })).toBe(true);
    expect(covers(wrap, { latMin: 1, latMax: 4, lonMin: -175, lonMax: -170, degPerPx: 0.01 })).toBe(false);
  });
});

describe('주소', () => {
  const box = { latMin: 30, lonMin: 120, latMax: 40, lonMax: 135, width: 600, height: 400 };
  it('WMS 1.3.0, EPSG:4326 BBOX는 위도,경도 순서, 기본은 VIIRS 그날 사진(TIME)', () => {
    const u = new URL(gibsUrl(box, 'viirs', '2026-11-22'));
    expect(u.origin + u.pathname).toBe('https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi');
    expect(u.searchParams.get('BBOX')).toBe('30.0000,120.0000,40.0000,135.0000');
    expect(u.searchParams.get('LAYERS')).toBe('VIIRS_NOAA20_CorrectedReflectance_TrueColor');
    expect(u.searchParams.get('TIME')).toBe('2026-11-22');
    expect(u.searchParams.get('WIDTH')).toBe('600');
  });
  it('Blue Marble은 날짜 없음', () => {
    const u = new URL(gibsUrl(box, 'bm', '2026-11-22'));
    expect(u.searchParams.get('LAYERS')).toBe('BlueMarble_NextGeneration');
    expect(u.searchParams.has('TIME')).toBe(false);
  });
  it('날짜 = 화면 시각 18시간 앞의 UTC 날짜', () => {
    expect(gibsDate(Date.UTC(2026, 10, 23, 17, 59))).toBe('2026-11-22');
    expect(gibsDate(Date.UTC(2026, 10, 23, 18, 0))).toBe('2026-11-23');
  });
  it('?gibs=: 기본 viirs, bm, off면 null, 모르는 값은 기본', () => {
    expect(gibsFromQuery('?gibs=off')).toBeNull();
    expect(gibsFromQuery('')).toBe('viirs');
    expect(gibsFromQuery('?gibs=bm')).toBe('bm');
    expect(gibsFromQuery('?gibs=xx')).toBe('viirs');
    for (const k of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf']) expect(gibsFromQuery(`?gibs=${k}`)).toBe('viirs'); // 상속 속성은 층이 아님(Codex 17bee10 지적 2)
    expect(GIBS_LAYERS.viirs.clouds).toBe(true);
    expect(GIBS_LAYERS.bm.clouds).toBe(false);
    expect(gibsDiscPx(1)).toBeCloseTo(2 / (Math.PI / 180), 6);
  });
  it('출처 한 줄 = 지금 보이는 조각의 날짜(날짜가 다르면 다른 줄), Blue Marble은 날짜 없음', () => {
    expect(gibsCreditText('viirs', '2026-11-21')).toContain('2026-11-21(UTC)');
    expect(gibsCreditText('viirs', '2026-11-22')).toContain('2026-11-22(UTC)');
    expect(gibsCreditText('viirs', '2026-11-22')).not.toContain('2026-11-21');
    expect(gibsCreditText('bm', '2026-11-22')).not.toContain('2026-11-22');
    expect(gibsCreditText('xx')).toBe('');
  });
});

describe('받기 순서', () => {
  const box = (s) => ({ latMin: 30, latMax: 30 + s, lonMin: 120, lonMax: 120 + s, degPerPx: s / 500 });
  it('멈춘 뒤 settleSec 지나야, 하나씩, 덮으면 다시 안 받음', () => {
    const q = createGibsQueue();
    const w = box(5);
    expect(q.tick(0.3, w, true)).toBeNull(); // 움직이는 중
    expect(q.tick(0.3, w)).toBeNull(); // 멈춘 지 0.3초
    expect(q.tick(0.4, w)).toBe(w); // 0.7초 → 요청
    expect(q.tick(2, w)).toBeNull(); // 받는 중
    q.done(w, true);
    expect(q.tick(2, w)).toBeNull(); // 덮음
    const zoomed = box(1);
    expect(q.tick(2, zoomed)).toBe(zoomed); // 더 당기면 다시
  });
  it('실패하면 minGapSec 뒤 다시 물음', () => {
    const q = createGibsQueue();
    const w = box(5);
    q.tick(1, w);
    q.done(w, false);
    expect(q.tick(0.5, w)).toBeNull();
    expect(q.tick(1.1, w)).toBe(w);
  });
  it('도착한 때 화면 날짜가 요청과 다르면 버림(얹지 않음), 그 뒤 새 날짜로 다시 받음', () => {
    const q = createGibsQueue();
    const w = { ...box(5), date: '2026-11-21' };
    expect(q.tick(1, w)).toBe(w);
    expect(q.done(w, true, '2026-11-22')).toBe(false); // 받는 사이 날짜가 넘어감
    expect(q.have).toBeNull();
    const w2 = { ...box(5), date: '2026-11-22' };
    expect(q.tick(2, w2)).toBe(w2);
    expect(q.done(w2, true, '2026-11-22')).toBe(true);
    expect(q.have).toBe(w2);
  });
  it('얹힌 조각의 날짜가 화면 날짜와 다르면(넘어감·되감김) stale → reset 뒤 다시 받음', () => {
    const q = createGibsQueue();
    const w = { ...box(5), date: '2026-11-22' };
    q.tick(1, w);
    q.done(w, true, '2026-11-22');
    expect(q.stale('2026-11-22')).toBe(false);
    expect(q.stale('2026-11-23')).toBe(true); // 넘어감
    expect(q.stale('2026-11-20')).toBe(true); // 되감김
    q.reset();
    expect(q.stale('2026-11-20')).toBe(false);
    const back = { ...box(5), date: '2026-11-20' };
    expect(q.tick(2, back)).toBe(back);
  });
  it('날짜 없는 층(Blue Marble)은 늘 그대로', () => {
    const q = createGibsQueue();
    const w = box(5);
    q.tick(1, w);
    expect(q.done(w, true, null)).toBe(true);
    expect(q.stale(null)).toBe(false);
  });
});

describe('PR #258 검토 ③: 덮음은 받은 상자가 실제 보이는 구역을 덮는지', () => {
  const view = { latMin: 30, latMax: 36, lonMin: 120, lonMax: 128 };
  const have = gibsBox(view, 1000);
  const move = (dLon, dLat = 0) => gibsBox({ latMin: view.latMin + dLat, latMax: view.latMax + dLat, lonMin: view.lonMin + dLon, lonMax: view.lonMax + dLon }, 1000);
  it('여백 안에서 조금 움직임(지구 자전) → 덮음, 다시 받지 않음', () => {
    expect(have.view).toEqual(view);
    expect(covers(have, move(1))).toBe(true); // 경도 여백 = 8 × 0.4 / 2 = 1.6°
    expect(covers(have, move(-1.5, 0.5))).toBe(true);
    const q = createGibsQueue({ ...GIBS, settleSec: 0, minGapSec: 0 });
    const first = q.tick(1, have);
    q.done(first, true);
    expect(q.tick(1, move(1))).toBeNull();
  });
  it('여백 밖으로 나감 → 못 덮음(다시 받음)', () => {
    expect(covers(have, move(1.7))).toBe(false);
    expect(covers(have, move(0, 1.3))).toBe(false); // 위도 여백 = 6 × 0.4 / 2 = 1.2°
  });
});
