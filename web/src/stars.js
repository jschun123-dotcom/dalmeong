// 별: Hipparcos 목록(8등급까지, #122)의 실제 방향에 점(Points)을 찍는다. 화면 픽셀 단위 크기라 확대해도 또렷하다.
import * as THREE from 'three';
import { mulMatVec, raDecToVector } from './sky.js';

/**
 * 등급 → 밝기(HDR 배율). 실제 밝기비는 등급 1 차이에 10^0.4 ≈ 2.512배지만, 화면 밝기 범위가 좁아
 * 지수를 STAR_MAG_COMPRESSION배로 줄여 어두운 별도 보이게 한다(연출 아님: 상대 순서는 그대로). 1등급 ≈ 1.0.
 * #122: 사진에 구워진 별을 뺀 뒤 별 점만으로는 하늘이 비어 보여 0.55 → 0.4 (6등급 ≈ 0.16, 예전 0.08)
 * 아래 한계 0.02: 8등급(#122, ≈ 0.076)까지 어두운 별일수록 더 어둡게 남도록(예전 6.5등급 목록일 때는 0.05).
 */
export const STAR_MAG_COMPRESSION = 0.4;
export const STAR_MIN_BRIGHTNESS = 0.02;
export function starBrightness(vMag) {
  return Math.min(6, Math.max(STAR_MIN_BRIGHTNESS, Math.pow(10, -0.4 * STAR_MAG_COMPRESSION * (vMag - 1))));
}

/** 등급 → 점 크기(CSS px). 6.5등급보다 어두운 별은 모두 1.6px(밝기로만 구분), 밝을수록 커져 −1.5등급 이상은 5px */
export function starSizePx(vMag) {
  const t = Math.min(1, Math.max(0, (6.5 - vMag) / 8)); // 6.5등급 → 0, −1.5등급 → 1
  return 1.6 + 3.4 * t * t;
}

/** 색지수 B−V → sRGB 색 (파란 별 ~ 붉은 별). 대략값 */
const BV_STOPS = [
  [-0.4, [0.62, 0.71, 1.0]],
  [0.0, [0.8, 0.86, 1.0]],
  [0.6, [1.0, 0.97, 0.92]],
  [1.0, [1.0, 0.87, 0.7]],
  [1.5, [1.0, 0.76, 0.5]],
  [2.0, [1.0, 0.64, 0.38]],
];
export function bvToSRGB(bv) {
  if (bv <= BV_STOPS[0][0]) return BV_STOPS[0][1];
  for (let i = 1; i < BV_STOPS.length; i++) {
    const [b1, c1] = BV_STOPS[i];
    if (bv <= b1) {
      const [b0, c0] = BV_STOPS[i - 1];
      const t = (bv - b0) / (b1 - b0);
      return c0.map((c, k) => c + (c1[k] - c) * t);
    }
  }
  return BV_STOPS[BV_STOPS.length - 1][1];
}

/** 별 Points 만들기. R: 적도 → 장면 회전(행 우선 3×3), radius: 별을 놓을 구의 반지름 */
export function createStarPoints(stars, R, radius, pixelRatio) {
  const n = stars.length;
  const pos = new Float32Array(n * 3);
  const col = new Float32Array(n * 3);
  const size = new Float32Array(n);
  const c = new THREE.Color();
  stars.forEach(([ra, dec, v, bv], i) => {
    const p = mulMatVec(R, raDecToVector(ra, dec));
    pos.set([p[0] * radius, p[1] * radius, p[2] * radius], i * 3);
    const [r, g, b] = bvToSRGB(bv);
    c.setRGB(r, g, b, THREE.SRGBColorSpace); // 선형으로 바꿔 저장
    const k = starBrightness(v);
    col.set([c.r * k, c.g * k, c.b * k], i * 3);
    size[i] = starSizePx(v);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  // #377 별마다 밝기 배율(망원 사진이 그 자리를 덮은 만큼 옅게·숨김, main.js가 hips.js drawnStarGains로 씀). 기본 1
  geo.setAttribute('gain', new THREE.BufferAttribute(new Float32Array(n).fill(1), 1));
  const mat = starPointMaterial(pixelRatio, { perStarGain: true });
  const points = new THREE.Points(geo, mat);
  points.frustumCulled = false;
  points.renderOrder = -1; // 하늘 바로 위, 지구·바닥보다 먼저
  return points;
}

/**
 * #312 별 점들이 함께 쓰는 픽셀 비율(uniform 한 개). 화질을 바꾸면 main.js가 새 비율로, 바다 반사를 그리는 동안에는
 * sea.js가 반사의 비율로 잠깐 바꿈 — 점 크기(px)가 그리는 곳의 해상도를 따라가야 화면·반사에서 같은 CSS 크기
 */
export const POINT_RATIO = { value: 1 };

/**
 * 별 점 재질(가우스 점, 더하기 섞기). 속성 position·color(선형, 밝기 곱함)·size(CSS px). 행성 점(sky-objects.js)도 같이 씀.
 * perStarGain = 꼭짓점 속성 gain(별마다 밝기 배율, #377)을 곱함 — 별 점만. 행성·혜성·내 별 점은 1 고정
 */
export function starPointMaterial(pixelRatio, { perStarGain = false } = {}) {
  if (Number.isFinite(pixelRatio)) POINT_RATIO.value = pixelRatio;
  return new THREE.ShaderMaterial({
    defines: perStarGain ? { PER_STAR_GAIN: '' } : {},
    uniforms: { uPixelRatio: POINT_RATIO },
    vertexShader: /* glsl */ `
      attribute float size;
      attribute vec3 color;
      uniform float uPixelRatio;
      varying vec3 vColor;
      #ifdef PER_STAR_GAIN
      attribute float gain;
      #endif
      void main() {
        vColor = color;
        #ifdef PER_STAR_GAIN
        vColor *= gain;
        #endif
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = size * uPixelRatio * 2.0; // 가장자리가 부드럽게 사라질 여유
      }`,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      void main() {
        float d = length(gl_PointCoord - 0.5) * 2.0;   // 0(가운데) ~ 1(가장자리)
        float a = exp(-d * d * 7.0);                    // 가우스 모양 점: 계단 없이 둥글게
        if (a < 0.01) discard;
        gl_FragColor = vec4(vColor * a, 1.0);
      }`,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false,
  });
}
