// 돔 가장자리(#148, 결정 017 Q96): 아주 옅은 유리막(프레넬) + 수평선 위 얇은 안개 띠.
// 메시 1개·셰이더 1개, 더하기 섞기(검은 곳은 그대로), 깊이는 쓰지 않음 → 지형·지구·해는 그대로 앞에 그려짐.
// 움직이지 않는다(느긋하게). 계산은 dome-edge-geo.js.
import * as THREE from 'three';
import { DOME_EDGE, domeEdgeGlsl, sphereCenterDepth } from './dome-edge-geo.js';

export function createDomeEdge(cfg = DOME_EDGE) {
  const depth = sphereCenterDepth(cfg.sphereRadius, cfg.baseRadius);
  // 바다 위만: 구의 위쪽 극에서 밑동(바다 높이)까지. 세로는 밑동 쪽이 촘촘할 필요 없음(색만 매끈하면 됨)
  const thetaBase = Math.acos(depth / cfg.sphereRadius);
  const geo = new THREE.SphereGeometry(cfg.sphereRadius, 96, 24, 0, Math.PI * 2, 0, thetaBase);
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uCenter: { value: new THREE.Vector3(0, -depth, 0) },
      uGlass: { value: cfg.glassGlow },
      uHaze: { value: cfg.hazeGlow },
      uGlassColor: { value: new THREE.Color(0.62, 0.74, 0.86) }, // 옅은 유리빛(푸른 회색)
      uHazeColor: { value: new THREE.Color(0.55, 0.6, 0.66) }, // 물안개(회색)
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0);
        vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uCenter;
      uniform float uGlass, uHaze;
      uniform vec3 uGlassColor, uHazeColor;
      varying vec3 vWorld;
      ${domeEdgeGlsl(cfg)}
      void main() {
        vec3 n = normalize(vWorld - uCenter);
        vec3 v = normalize(vWorld - cameraPosition);
        float glass = glassFresnel(dot(n, v)) * uGlass;
        float haze = hazeAt(vWorld.y) * uHaze;
        gl_FragColor = vec4(uGlassColor * glass + uHazeColor * haze, 1.0);
      }
    `,
    side: THREE.BackSide, // 안에서 봄
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: true,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = -depth; // 구의 중심을 바다 아래로
  mesh.name = 'dome-edge';
  mesh.frustumCulled = false; // 늘 둘레에 있음
  mesh.renderOrder = 1; // 물·땅 다음
  return {
    mesh,
    stats: () => ({ visible: mesh.visible, glass: mat.uniforms.uGlass.value, haze: mat.uniforms.uHaze.value }),
  };
}
