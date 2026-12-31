// #244 대상별 최대 배율: 기대값은 규칙(사진 한 픽셀 각 × 화면 세로 픽셀 ÷ crisp)과 사진 크기(파일 픽셀)에서.
import { describe, expect, it } from 'vitest';
import { CRISP_DEFAULT, PLANETS_WITH_MAP, SOURCE_PX, SUN_DISK_FRAC, crispFromQuery, degPerSourcePx, diskPhotoPx, earthShownPx, himawariLookK, himawariShownPx, mapDiscPx, minFovForTarget, zoomFloorDeg } from './zoom-limit.js';
import { SAT_R } from './aurora-geo.js';
import { HIMAWARI_LON_DEG } from './sky-clock.js';
import { SKY_LANDMARK_PHOTOS, PLANET_MAPS } from './sources.js';
import { ZOOM_U1, ZOOM, clampTele, createViewState, fovScale } from './view.js';

const info = { earthDeg: 20, sunDeg: 0.54, planetDiamDeg: { jupiter: 0.0125 }, landmarkFovDeg: { m42: 0.59, m31: 6.03 } };

describe('사진 한 픽셀 각', () => {
  it('지구 = 그린 지름 ÷ 히마와리 8d 원판 픽셀(4400 × 2181/2200)', () => {
    expect(SOURCE_PX.earth).toBeCloseTo(4362, 0);
    expect(degPerSourcePx('earth', info)).toBeCloseTo(20 / 4362, 6);
  });
  it('행성 지도 1024×512 → 원반 가운데 기준 1024/π픽셀, 명소는 가로 1024픽셀', () => {
    expect(degPerSourcePx('jupiter', info)).toBeCloseTo(0.0125 / (1024 / Math.PI), 9);
    expect(degPerSourcePx('m42', info)).toBeCloseTo(0.59 / 1024, 9);
  });
  it('지도가 있는 행성 = sources.js PLANET_MAPS와 같음, 사진 없는 대상은 제한 없음(null)', () => {
    expect([...PLANETS_WITH_MAP].sort()).toEqual(Object.keys(PLANET_MAPS).sort());
    expect(degPerSourcePx('venus', { ...info, planetDiamDeg: { venus: 0.01 } })).toBeNull();
    expect(degPerSourcePx('uranus', info)).toBeNull();
    expect(degPerSourcePx('nothing', info)).toBeNull();
  });
  it('명소 키는 sources.js 사진과 같은 이름', () => {
    for (const k of Object.keys(info.landmarkFovDeg)) expect(SKY_LANDMARK_PHOTOS[k]).toBeDefined();
  });
});

describe('가장 좁은 시야', () => {
  it('= 사진 한 픽셀 각 × 화면 세로 픽셀 ÷ crisp', () => {
    expect(minFovForTarget('earth', info, 1080)).toBeCloseTo((20 / SOURCE_PX.earth) * 1080, 9);
    expect(minFovForTarget('earth', info, 1080, 2)).toBeCloseTo((20 / SOURCE_PX.earth) * 540, 9);
    // 목성 0.0125°(약 45″)·1080px: 약 0.0414° → 기본 시야 36°의 약 1/870 — 망원 ×400(0.09°)보다 넓지 않으면 제한이 안 걸림
    expect(minFovForTarget('jupiter', info, 1080)).toBeCloseTo((0.0125 / (1024 / Math.PI)) * 1080, 9);
  });
  it('대상이 없거나 사진이 없으면 0(제한 없음)', () => {
    expect(minFovForTarget(null, info, 1080)).toBe(0);
    expect(minFovForTarget('venus', info, 1080)).toBe(0);
  });
  it('지구 20°·1080px면 약 4.95° — 망원 ×7 남짓에서 멈춤', () => {
    expect(36 / minFovForTarget('earth', info, 1080)).toBeGreaterThan(7);
    expect(36 / minFovForTarget('earth', info, 1080)).toBeLessThan(7.5);
  });
});

describe('주소 옵션 ?zoomCrisp=', () => {
  it('기본 1, 1~4만, 그 밖은 기본', () => {
    expect(CRISP_DEFAULT).toBe(1);
    expect(crispFromQuery('')).toBe(1);
    expect(crispFromQuery('?zoomCrisp=2')).toBe(2);
    expect(crispFromQuery('?zoomCrisp=9')).toBe(1);
    expect(crispFromQuery('?zoomCrisp=x')).toBe(1);
  });
});

describe('휠이 쌓이지 않음(clampTele)', () => {
  it('1인칭에서 시야 배율이 minScale 아래로 안 감, 반대로 굴리면 바로 풀림', () => {
    const v = createViewState('first');
    v.u = ZOOM_U1 + 5000; // 많이 당김
    clampTele(v, 0.1);
    expect(fovScale(v)).toBeCloseTo(0.1, 9);
    const before = v.u;
    v.u -= 10;
    expect(fovScale(v)).toBeGreaterThan(0.1);
    expect(before - v.u).toBe(10);
  });
  it('이미 넓으면 그대로, 3인칭은 건드리지 않음', () => {
    const v = createViewState('first');
    v.u = ZOOM_U1 + 100;
    clampTele(v, 0.01);
    expect(v.u).toBe(ZOOM_U1 + 100);
    const t = createViewState('third');
    t.u = 42;
    clampTele(t, 0.5);
    expect(t.u).toBe(42);
    expect(ZOOM.telePerPx).toBeGreaterThan(0);
  });
});

describe('원반 가운데 투영(Codex 574b04f ①)', () => {
  it('제한 배율에서 원반 한가운데 지도 한 픽셀이 화면 한 픽셀을 넘지 않음(구면 투영으로 실제 계산)', () => {
    const W = 1024;
    const diamDeg = 0.0125;
    const screenPx = 1080;
    const fov = minFovForTarget('jupiter', { planetDiamDeg: { jupiter: diamDeg } }, screenPx);
    const R = (diamDeg / 2 / fov) * screenPx; // 화면에서 원반 반지름(픽셀)
    const onePx = R * Math.sin((2 * Math.PI) / W); // 가운데에서 경도 한 픽셀이 화면에 차지하는 길이
    expect(onePx).toBeLessThanOrEqual(1 + 1e-6);
    expect(onePx).toBeGreaterThan(0.999); // 딱 맞는 데서 멈춤(지나치게 막지 않음)
    expect(mapDiscPx(W)).toBeCloseTo(W / Math.PI, 9);
  });
});

describe('지금 띄운 사진 크기로(Codex 574b04f ②)', () => {
  it('해: 샘플 512면 1024 사진보다 2배 넓은 데서 멈춤, 모르면 샘플 크기(작은 쪽)', () => {
    const big = minFovForTarget('sun', { ...info, sunPx: diskPhotoPx(1024, SUN_DISK_FRAC) }, 1080);
    const small = minFovForTarget('sun', { ...info, sunPx: diskPhotoPx(512, SUN_DISK_FRAC) }, 1080);
    expect(small / big).toBeCloseTo(2, 9);
    expect(minFovForTarget('sun', info, 1080)).toBeCloseTo(small, 9);
  });
  it('지구: 히마와리를 얹었으면 그 사진, 아니면 바탕 지도(원반 가운데 기준), 자리 채움 1×1은 모름', () => {
    expect(earthShownPx({ himawariW: 1, himWidthPx: 2200, himDiskFrac: 0.96, dayMapWidthPx: 2048 })).toBeCloseTo(2200 * 0.96, 9);
    expect(earthShownPx({ himawariW: 0, himWidthPx: 2200, himDiskFrac: 0.96, dayMapWidthPx: 2048 })).toBeCloseTo(2048 / Math.PI, 9);
    expect(earthShownPx({ himawariW: 1, himWidthPx: 1, himDiskFrac: 0.96, dayMapWidthPx: 2048 })).toBeCloseTo(2048 / Math.PI, 9);
    expect(earthShownPx({ himawariW: 0, dayMapWidthPx: 1 })).toBeNull();
    const baseOnly = minFovForTarget('earth', { ...info, earthPx: earthShownPx({ dayMapWidthPx: 2048 }) }, 1080);
    expect(baseOnly).toBeGreaterThan(minFovForTarget('earth', info, 1080)); // 바탕만 보이면 덜 당겨짐
  });
});

// #254 Codex 533f66c ①: 히마와리 무게 하나로 정하지 않고 실제로 보는 곳 기준 — 정지궤도에서 안 보이는 곳·밤은 바탕 지도 해상도
describe('보는 곳의 히마와리', () => {
  const OBS = 12;
  const noonAt = (lonDeg) => ({ sub: { lonDeg, latDeg: 0 }, sun: [0, 0, 1] }); // 원판 한가운데가 한낮
  it('히마와리 바로 아래(동경 140.7°) 한낮 한가운데 = 1에 가까움', () => {
    const { sub, sun } = noonAt(HIMAWARI_LON_DEG);
    expect(himawariLookK([0, 0], OBS, sub, sun)).toBeGreaterThan(0.99);
  });
  it('정지궤도에서 안 보이는 곳(경도 반대편 −39°) = 0, 밤 쪽 = 0, 원판 밖 = 0', () => {
    const far = noonAt(HIMAWARI_LON_DEG - 180);
    expect(himawariLookK([0, 0], OBS, far.sub, far.sun)).toBe(0);
    const night = { sub: { lonDeg: HIMAWARI_LON_DEG, latDeg: 0 }, sun: [0, 0, -1] };
    expect(himawariLookK([0, 0], OBS, night.sub, night.sun)).toBeLessThan(0.01);
    expect(himawariLookK([0.9, 0.9], OBS, far.sub, far.sun)).toBe(0);
  });
  it('히마와리 무게 1이어도 밖을 보면 바탕 지도 해상도 → 덜 당겨짐', () => {
    const src = { himawariW: 1, himWidthPx: 2200, himDiskFrac: 0.96, dayMapWidthPx: 2048 };
    const far = noonAt(HIMAWARI_LON_DEG - 180);
    const k = himawariLookK([0, 0], OBS, far.sub, far.sun);
    expect(earthShownPx({ ...src, lookK: k })).toBeCloseTo(2048 / Math.PI, 9);
    const near = noonAt(HIMAWARI_LON_DEG);
    expect(earthShownPx({ ...src, lookK: himawariLookK([0, 0], OBS, near.sub, near.sun) })).toBeCloseTo(2200 * 0.96, 9);
  });
});

describe('보는 곳의 히마와리 투영 배율(Codex 64bead5 ①)', () => {
  const W = 2200, F = 0.96;
  const sub = (dLon) => ({ lonDeg: HIMAWARI_LON_DEG - dLon, latDeg: 0 });
  it('정지궤도 거리에서 히마와리 바로 아래를 보면 사진 원판 픽셀 그대로', () => {
    expect(himawariShownPx([0, 0], SAT_R, sub(0), W, F)).toBeCloseTo(diskPhotoPx(W, F), 0);
  });
  it('히마와리 중심에서 약 60° 떨어진 곳을 화면 가운데에서 보면 사진이 늘어나 원판 픽셀이 절반보다 작음 → 덜 당겨짐', () => {
    const at60 = himawariShownPx([0, 0], 12, sub(60), W, F);
    expect(at60).toBeLessThan(diskPhotoPx(W, F) * 0.5);
    expect(at60).toBeGreaterThan(diskPhotoPx(W, F) * 0.2);
    const src = { himawariW: 1, himWidthPx: W, himDiskFrac: F, dayMapWidthPx: 2048, lookK: 1 };
    const info = { earthDeg: 20 };
    const whole = minFovForTarget('earth', { ...info, earthPx: earthShownPx(src) }, 1080);
    const look = minFovForTarget('earth', { ...info, earthPx: earthShownPx({ ...src, himLookPx: at60 }) }, 1080);
    expect(look).toBeGreaterThan(whole * 2);
  });
  it('가까이 볼수록(30° < 60° < 75°) 덜 촘촘, 정지궤도에서 안 보이는 곳·원판 밖은 null', () => {
    const px = [30, 60, 75].map((d) => himawariShownPx([0, 0], 12, sub(d), W, F));
    expect(px[0]).toBeGreaterThan(px[1]);
    expect(px[1]).toBeGreaterThan(px[2]);
    expect(himawariShownPx([0, 0], 12, sub(180), W, F)).toBeNull();
    expect(himawariShownPx([0.9, 0.9], 12, sub(0), W, F)).toBeNull();
  });
  it('투영 배율이 사진 전체보다 크게 나와도 사진 원판 픽셀을 넘지 않음', () => {
    const src = { himawariW: 1, himWidthPx: W, himDiskFrac: F, lookK: 1 };
    expect(earthShownPx({ ...src, himLookPx: 99999 })).toBeCloseTo(diskPhotoPx(W, F), 9);
  });
});

describe('망원 시야 하한은 기본 시야를 넘지 않음(Codex 64bead5 ②)', () => {
  it('바탕 지도 2048px·화면 1440px: 제한 시야 약 44.2°가 기본 36°보다 넓어도 하한 = 36° → 기본 시야·휠 복귀 유지', () => {
    const base = 36;
    const limit = minFovForTarget('earth', { earthDeg: 20, earthPx: earthShownPx({ dayMapWidthPx: 2048 }) }, 1440);
    expect(limit).toBeCloseTo((20 / (2048 / Math.PI)) * 1440, 6);
    expect(limit).toBeGreaterThan(base);
    const floor = zoomFloorDeg(base, 2, limit);
    expect(floor).toBe(base);
    // main.js와 같은 순서: clampTele(floor / base) → 목표 시야 clamp(base × fovScale, floor, base)
    const v = createViewState('first');
    v.u = ZOOM_U1 + 300; // 당긴 채로 들어옴
    clampTele(v, floor / base);
    const target = Math.min(base, Math.max(floor, base * fovScale(v)));
    expect(target).toBe(base);
    expect(floor).toBeLessThanOrEqual(base); // clamp 하한 ≤ 상한
    v.u -= 50; // 휠을 반대로 → 바로 넓은 쪽(쌓이지 않음)
    expect(fovScale(v)).toBeCloseTo(1, 9);
  });
  it('제한이 기본보다 좁으면 그대로, 망원 하한보다 좁으면 망원 하한', () => {
    expect(zoomFloorDeg(36, 2, 5)).toBe(5);
    expect(zoomFloorDeg(36, 2, 0)).toBe(2);
  });
});
