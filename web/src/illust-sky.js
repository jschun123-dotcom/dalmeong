// 일러스트 하늘 (#73, 시안 docs/drafts/style_compare.html 8번을 셰이더로).
// 은하수 배경 위, 지구·바닥·별보다 먼저 큰 구 하나를 "더해서(가산)" 그린다.
// 지구 원판과 바닥은 그 뒤에 불투명하게 덮으므로 하늘(지구 밖·지평선 위)에만 남는다.
// 별 점은 그 위에 그려져 그대로 보인다. 실제 자료(지구·별·은하수)는 바꾸지 않는다.
// 매 프레임 비용: 화면 한 장에 그라데이션 + 3옥타브 값 노이즈. 꺼져 있으면(섞임 0) 그리지 않는다.
import * as THREE from 'three';

// 시안 값(화면 sRGB에 더하던 값). 셰이더는 선형 공간이라 sRGB → 선형으로 바꿔 넣는다.
const SRGB = {
  top: [0.02, 0.03, 0.11], // 머리 위: 깊은 남색
  mid: [0.07, 0.09, 0.27],
  low: [0.25, 0.19, 0.4], // 지평선 근처: 보랏빛
  glow: [0.1, 0.22, 0.48], // 지구 주변 푸른 빛
  nebula: [0.12, 0.05, 0.16], // 아주 옅은 성운
};
const toLinear = (rgb) => new THREE.Color().setRGB(...rgb, THREE.SRGBColorSpace);

/**
 * @param radius 구 반지름(별 구보다 바깥, 카메라 far 안쪽)
 * @param earthDir 장면에서 지구 중심 방향(단위 벡터 [x,y,z])
 * @param earthRadiusRad 지구 원판의 겉보기 반지름(라디안)
 * @param strength 전체 세기(톤 매핑 뒤 시안과 비슷해 보이도록 맞춘 값)
 */
export function createIllustSky({ radius, earthDir, earthRadiusRad, strength = 0.8 }) {
  const uniforms = {
    uMix: { value: 0 },
    uStrength: { value: strength },
    uEarthDir: { value: new THREE.Vector3(...earthDir).normalize() },
    uEarthRad: { value: earthRadiusRad },
    uTop: { value: toLinear(SRGB.top) },
    uMid: { value: toLinear(SRGB.mid) },
    uLow: { value: toLinear(SRGB.low) },
    uGlow: { value: toLinear(SRGB.glow) },
    uNebula: { value: toLinear(SRGB.nebula) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;                     // 카메라를 중심으로 둔 구의 안쪽 = 방향
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      #define HALF_PI 1.5707963267948966
      uniform float uMix, uStrength, uEarthRad;
      uniform vec3 uEarthDir, uTop, uMid, uLow, uGlow, uNebula;
      varying vec3 vDir;

      float hash(vec3 p) {
        p = fract(p * 0.3183099 + 0.1);
        p *= 17.0;
        return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
      }
      float noise(vec3 x) {                  // 값 노이즈(격자 8점 보간)
        vec3 i = floor(x), f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
                   mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
      }
      float fbm(vec3 p) {                    // 3옥타브만 (가볍게)
        return 0.5 * noise(p) + 0.3 * noise(p * 2.03) + 0.2 * noise(p * 4.01);
      }

      void main() {
        vec3 d = normalize(vDir);
        // 세로 그라데이션: 지평선(고도 0°) t=1 → 고도 70° 이상 t=0
        float elev = asin(clamp(d.y, -1.0, 1.0));
        float t = clamp(1.0 - elev / (70.0 / 90.0 * HALF_PI), 0.0, 1.0);
        vec3 grad = t < 0.6 ? mix(uTop, uMid, t / 0.6) : mix(uMid, uLow, (t - 0.6) / 0.4);
        // 지구 주변 푸른 빛: 원판 가장자리에서 멀어질수록 옅어짐(시안: 화면 너비 8% ≈ 4.6°)
        float fromEdge = max(0.0, acos(clamp(dot(d, uEarthDir), -1.0, 1.0)) - uEarthRad);
        float near = exp(-fromEdge / 0.08);
        // 아주 옅은 성운: 방향에 고정된 노이즈라 하늘과 함께 움직이지 않고 제자리
        float n = smoothstep(0.5, 0.8, fbm(d * 3.2 + vec3(7.1, 3.3, 1.7)));
        vec3 sky = grad + uGlow * near * 0.8 + uNebula * n * 0.55;
        gl_FragColor = vec4(sky * uStrength * uMix, 1.0);
      }`,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending, // 은하수 배경에 더함 (별·은하수가 비쳐 보임)
    // 불투명 목록에 두어야 renderOrder대로 지구·바닥보다 먼저 그려진다(투명 목록은 불투명 뒤에 그림).
    // three는 불투명 재질이어도 Normal이 아닌 혼합(가산)은 그대로 적용한다.
    transparent: false,
    depthTest: false,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(radius, 48, 24), material);
  mesh.renderOrder = -10; // 배경 바로 다음, 지구·바닥·별보다 먼저 (불투명 지구·바닥이 덮음)
  mesh.frustumCulled = false;
  mesh.visible = false;

  return {
    mesh,
    /** mix: 0 원본 ~ 1 일러스트(이미 부드럽게 한 값). 0이면 그리지 않는다. */
    update(camera, mix) {
      uniforms.uMix.value = mix;
      mesh.visible = mix > 0;
      mesh.position.copy(camera.position); // 숨쉬기로 카메라가 조금 움직여도 하늘은 무한히 멀게
    },
    stats: () => ({ mix: uniforms.uMix.value, visible: mesh.visible }),
  };
}
