// 계약(#122): 은하수를 무엇을 몇 픽셀로 구울지. 한 면 = 파노라마 너비 / 4(90°), 작은 판 먼저 → 큰 판,
// 그래픽 한계·?mwface 상한을 넘는 판은 건너뜀, ?sky=eso는 예전 사진과 6.5등급 별.
import { describe, expect, it } from 'vitest';
import { milkyWayPlan, WIDE_FACE } from './milkyway.js';
import { SKY_PANORAMA, SKY_PANORAMA_ESO, STAR_CATALOG, STAR_CATALOG_V65 } from './sources.js';

const BIG = { maxTextureSize: 16384, maxCubemapSize: 16384 };
const faces = (plan) => plan.steps.map((s) => s.face);

describe('milkyWayPlan', () => {
  it('기본: 4096판 → 면 1024, 그다음 8192판 → 면 2048, 별은 8등급 목록', () => {
    const p = milkyWayPlan('', BIG);
    expect(p.steps).toEqual([
      { url: SKY_PANORAMA.preview.url, face: SKY_PANORAMA.preview.px / 4, zoom: false },
      { url: SKY_PANORAMA.full.url, face: SKY_PANORAMA.full.px / 4, zoom: true },
    ]);
    expect(faces(p)).toEqual([1024, 2048]);
    expect(p.panorama.correction).toBeNull();
    expect(p.stars).toBe(STAR_CATALOG);
    expect(p.stars.limitMag).toBe(8);
  });

  it('그래픽이 8192 텍스처를 못 받으면(경계: 8191) 작은 판만, 8192면 둘 다', () => {
    expect(faces(milkyWayPlan('', { maxTextureSize: 8191, maxCubemapSize: 16384 }))).toEqual([1024]);
    expect(faces(milkyWayPlan('', { maxTextureSize: 8192, maxCubemapSize: 16384 }))).toEqual([1024, 2048]);
  });

  it('큐브맵 한 면 한계가 2048보다 작으면 작은 판만', () => {
    expect(faces(milkyWayPlan('', { maxTextureSize: 16384, maxCubemapSize: 2047 }))).toEqual([1024]);
  });

  it('?mwface=1024는 작은 판만, ?mwface=2048은 기본과 같음, 다른 값은 무시', () => {
    expect(faces(milkyWayPlan('?mwface=1024', BIG))).toEqual([1024]);
    expect(faces(milkyWayPlan('?mwface=2048', BIG))).toEqual([1024, 2048]);
    expect(faces(milkyWayPlan('?mwface=512', BIG))).toEqual([1024, 2048]);
    expect(faces(milkyWayPlan('?mwface=abc', BIG))).toEqual([1024, 2048]);
  });

  it('?sky=eso: 예전 ESO 사진(보정 회전 적용) 한 판 → 면 1024, 별은 6.5등급 목록', () => {
    const p = milkyWayPlan('?sky=eso&bench=1', BIG);
    expect(p.panorama).toBe(SKY_PANORAMA_ESO);
    expect(p.panorama.correction).toBe('eso');
    expect(p.steps).toEqual([{ url: SKY_PANORAMA_ESO.full.url, face: 1024, zoom: false }]);
    expect(p.stars).toBe(STAR_CATALOG_V65);
    expect(p.stars.limitMag).toBe(6.5);
  });

  it('받을 수 있는 판이 없으면 굽지 않음(검은 하늘 + 별 점)', () => {
    expect(milkyWayPlan('', { maxTextureSize: 2048, maxCubemapSize: 16384 }).steps).toEqual([]);
  });

  // #356: 입장 때는 넓게 볼 판(면 WIDE_FACE 이하)까지만, 더 큰 판은 망원·확대로 처음 당길 때
  it('넓게 볼 때 받는 판은 면 1024까지, 8192판(면 2048)만 망원 때', () => {
    expect(WIDE_FACE).toBe(1024);
    const now = milkyWayPlan('', BIG).steps.filter((s) => !s.zoom);
    expect(now.map((s) => s.url)).toEqual([SKY_PANORAMA.preview.url]);
    expect(now.every((s) => s.face <= WIDE_FACE)).toBe(true);
    expect(milkyWayPlan('', BIG).steps.filter((s) => s.zoom).map((s) => s.url)).toEqual([SKY_PANORAMA.full.url]);
  });

  it('?mwface=1024·그래픽 한계로 작은 판만이면 망원 때 받을 판 없음', () => {
    expect(milkyWayPlan('?mwface=1024', BIG).steps.some((s) => s.zoom)).toBe(false);
    expect(milkyWayPlan('', { maxTextureSize: 8191, maxCubemapSize: 16384 }).steps.some((s) => s.zoom)).toBe(false);
  });
});
