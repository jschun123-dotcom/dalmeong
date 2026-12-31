// #312 바다에 비친 별 크기: 화질(낮음·중간·높음)과 상관없이 비슷하게, 중간(원본)은 예전 그대로
import { describe, expect, it } from 'vitest';
import { PRESETS, dprFor, reflectionRatio } from './demo-preset.js';
import { REFLECTION_SCALE, reflectedStarCss, reflectionSize } from './sea.js';

const DEVICE = [1, 1.25, 1.5, 2]; // Windows 배율 100·125·150%, 고해상도 화면
const STAR = 1.2; // 별 점 크기(CSS px) 예

describe('화질별 비친 별 크기 (#312)', () => {
  it('중간(원본): 반사 비율 = 예전과 같은 그리는 비율 → 반사 텍스처 크기도 예전 그대로', () => {
    for (const d of DEVICE) {
      const r = reflectionRatio(d, PRESETS.full);
      expect(r).toBe(dprFor(d, PRESETS.full));
      // 예전 식: 그리기 버퍼(CSS × dpr) × 0.5
      expect(reflectionSize(1280, 720, r)).toEqual([Math.round(1280 * dprFor(d, PRESETS.full) * REFLECTION_SCALE), Math.round(720 * dprFor(d, PRESETS.full) * REFLECTION_SCALE)]);
    }
  });
  it('낮음: 반사 텍셀·비친 별 크기가 중간과 같음(기기 비율 1.25·1.5에서도)', () => {
    for (const d of DEVICE) {
      const low = reflectedStarCss(STAR, reflectionRatio(d, PRESETS.b));
      const mid = reflectedStarCss(STAR, reflectionRatio(d, PRESETS.full));
      expect(low.texelCss).toBeCloseTo(mid.texelCss, 12);
      expect(low.pointCss).toBeCloseTo(mid.pointCss, 12);
    }
  });
  it('높음: 중간보다 거칠지 않음(예전처럼 더 촘촘)', () => {
    for (const d of DEVICE) {
      expect(reflectionRatio(d, PRESETS.ultra)).toBe(dprFor(d, PRESETS.ultra));
      expect(reflectedStarCss(STAR, reflectionRatio(d, PRESETS.ultra)).texelCss).toBeLessThanOrEqual(reflectedStarCss(STAR, reflectionRatio(d, PRESETS.full)).texelCss);
    }
  });
  it('예전 방식(낮음의 그리는 비율 1.0)이면 1.5배 화면에서 반사 텍셀이 1.5배 컸음 — 고친 이유', () => {
    const old = reflectedStarCss(STAR, dprFor(1.5, PRESETS.b)).texelCss;
    const now = reflectedStarCss(STAR, reflectionRatio(1.5, PRESETS.b)).texelCss;
    expect(old / now).toBeCloseTo(1.5, 12);
  });
  it('반사 텍스처는 작아도 256px', () => {
    expect(reflectionSize(100, 100, 1)).toEqual([256, 256]);
  });
});

// Codex 검토 1/2 지적 2: 실제 Reflector에 적용되는 길(렌더 타깃 크기·반사 그릴 때 별 점 비율)과 화질을 바꾼 뒤 갱신
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { attachReflectionSizing } from './sea.js';
import { POINT_RATIO, starPointMaterial } from './stars.js';

describe('실제 Reflector 적용 경로 (#312 ①)', () => {
  const fakeRenderer = (w, h) => ({ getSize: (v) => v.set(w, h) });
  function setup(device) {
    const state = { preset: PRESETS.full };
    const water = new Reflector(new THREE.PlaneGeometry(1, 1), { textureWidth: 256, textureHeight: 256 });
    const seen = [];
    water.onBeforeRender = () => seen.push(POINT_RATIO.value); // 반사 그리기(Reflector 원래 함수 자리) 동안의 별 점 비율
    const sizing = attachReflectionSizing({ renderer: fakeRenderer(1280, 720), water, reflectionRatioNow: () => reflectionRatio(device, state.preset), pointRatio: POINT_RATIO });
    return { state, water, seen, sizing };
  }
  it('렌더 타깃 = 화면 CSS 크기 × 반사 비율 × 0.5, 화질을 낮음으로 바꿔도 중간과 같음(기기 비율 1.5)', () => {
    const { state, water, sizing } = setup(1.5);
    sizing.resize();
    const mid = [water.getRenderTarget().width, water.getRenderTarget().height];
    expect(mid).toEqual(reflectionSize(1280, 720, 1.5));
    state.preset = PRESETS.b; // 화질 바꿈 → main.js가 onResize → sea.resize
    sizing.resize();
    expect([water.getRenderTarget().width, water.getRenderTarget().height]).toEqual(mid);
  });
  it('반사를 그리는 동안만 별 점 비율 = 반사 비율, 끝나면 화면 비율로 되돌림', () => {
    const { state, water, seen } = setup(1.5);
    state.preset = PRESETS.b;
    POINT_RATIO.value = dprFor(1.5, PRESETS.b); // 화면(낮음) 비율 1
    water.onBeforeRender({}, {}, {});
    expect(seen).toEqual([1.5]);
    expect(POINT_RATIO.value).toBe(1);
  });
  it('별 점 재질은 같은 비율 uniform을 씀 → 화질을 바꿔 POINT_RATIO를 고치면 이미 만든 별에도 반영', () => {
    const m = starPointMaterial(2);
    expect(m.uniforms.uPixelRatio).toBe(POINT_RATIO);
    POINT_RATIO.value = 1;
    expect(m.uniforms.uPixelRatio.value).toBe(1);
  });
});
