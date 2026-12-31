// 지구 둘레 붉은 고리(#90·#187): 해가 지구 뒤로 숨었을 때 대기를 스쳐 휜 햇빛. 밝기 식은 eclipse.js ringAt과 같다.
// 지구 원판과 같은 평면(earth.group, x 동·y 북)에 놓는 판 하나. 가장자리 바깥으로 얇게, 해 쪽 호만 밝게.
// 두께(기본: 그려진 반지름의 약 2.5%)는 보이게 키운 연출 — 실제 대기 두께는 반지름의 0.3% 남짓. 두께·밝기는 ?ringWidth=·?ringGain=로 비교(eclipse.js).
import * as THREE from 'three';
import { RING_DEFAULTS } from './eclipse.js';

export const RING = {
  color: [1.0, 0.36, 0.14], // 노을빛(빨강 쪽)
};

const vertexShader = /* glsl */ `
  uniform float uRadius;
  varying vec2 vQ;
  void main() { vQ = position.xy / uRadius; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const fragmentShader = /* glsl */ `
  uniform vec2 uSunXY;
  uniform float uBend, uStrength, uWidth, uGain;
  uniform vec3 uColor;
  varying vec2 vQ;
  void main() {
    float r = length(vQ);
    if (r < 0.97 || uStrength <= 0.0) discard;
    vec2 limb = vQ / r;
    float k = clamp(1.0 - distance(limb, uSunXY) / uBend, 0.0, 1.0);
    k = k * k * (3.0 - 2.0 * k);
    float x = (r - 1.0) / uWidth;
    float band = exp(-x * x) * step(-0.03, r - 1.0);
    float a = k * band * uStrength;
    if (a <= 0.001) discard;
    gl_FragColor = vec4(uColor * uGain * a, 1.0);
  }`;

/** radius = 장면에서 그린 지구 원판 반지름, opts = { width, gain }(eclipse.js ringOptionsFromQuery). update(eb) = sunBehindEarth()의 결과 */
export function createEclipseRing(radius, { width = RING_DEFAULTS.width, gain = RING_DEFAULTS.gain } = {}) {
  const uniforms = {
    uRadius: { value: radius }, uSunXY: { value: new THREE.Vector2() }, uBend: { value: 0.24 }, uStrength: { value: 0 },
    uWidth: { value: width }, uGain: { value: gain }, uColor: { value: new THREE.Vector3(...RING.color) },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const size = radius * 2 * (1 + 4 * width);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), mat);
  mesh.position.z = 0.7; // 지구 공(0.6) 앞, 오로라(1) 뒤
  mesh.renderOrder = 1.7;
  mesh.visible = false;
  let strength = 0;
  return {
    mesh,
    update(eb) {
      strength = eb.cover > 0 ? Math.min(1, eb.cover * 4) : 0; // ringAt과 같은 세기
      uniforms.uStrength.value = strength;
      uniforms.uSunXY.value.set(eb.sunXY[0], eb.sunXY[1]);
      uniforms.uBend.value = eb.bend;
      mesh.visible = strength > 0;
    },
    stats: () => ({ strength: +strength.toFixed(3), bend: +uniforms.uBend.value.toFixed(3), width, gain }),
  };
}
