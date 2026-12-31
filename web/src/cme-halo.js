// CME(#49 ③): SOHO LASCO C2 실제 코로나그래프 사진(2024-05-09 10:00 UT)을 해 둘레에 은은하게.
// 망원으로 해를 볼 때만(teleAmount), 단계가 높을수록(feelParams.cme) — 바다와 같은 신호라 몇 분에 걸쳐 나타나고 사라진다.
// 사진의 가림판 안쪽(정보 없음)·모서리·시각 글자는 셰이더에서 가리고, 밝기(녹색 채널 = 주황→흰 부분)만 흰빛으로 더한다.
// 판은 해 원판과 같은 자리·같은 방향(해의 북쪽 = 사진 위쪽)에 두어야 하므로, 해를 그리는 쪽(sun.js의 group)에 자식으로 붙인다.
import * as THREE from 'three';
import { CME, cmeOpacity, cmePlaneSize } from './storm-feel.js';
import { LASCO_CME } from './sources.js';

const vert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const frag = /* glsl */ `
  uniform sampler2D map;
  uniform float opacity;
  uniform float inner;   // 가림판 가장자리(사진 반폭 = 1)
  varying vec2 vUv;
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    vec3 c = texture2D(map, vUv).rgb;
    // 배경(어두운 빨강)은 녹색이 거의 0, 코로나·CME는 주황→흰으로 녹색이 올라감
    float lum = pow(smoothstep(0.08, 1.0, c.g), 1.5); // 밝은 CME만 살짝, 중간 밝기 코로나는 더 옅게
    float mask = smoothstep(inner, inner + 0.25, r) * (1.0 - smoothstep(0.62, 0.9, r));
    float a = lum * mask * opacity;
    gl_FragColor = vec4(vec3(1.0, 0.97, 0.92) * a, 1.0);
  }
`;

export function createCmeHalo({ url = LASCO_CME.url } = {}) {
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, opacity: { value: 0 }, inner: { value: CME.occulterFrac } },
    vertexShader: vert,
    fragmentShader: frag,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), mat);
  mesh.renderOrder = 0; // 해 원판·눈부심보다 먼저(뒤에)
  mesh.visible = false;
  mesh.name = 'cme-halo';
  new THREE.TextureLoader().load(url, (tex) => {
    tex.colorSpace = THREE.NoColorSpace; // 녹색 값을 그대로 읽음
    mat.uniforms.map.value = tex;
  });
  let opacity = 0;
  return {
    mesh,
    /** 해 원판 지름(판 단위) — 사진 속 해 원이 장면의 해와 겹치게 판 크기를 맞춘다 */
    setSunDiameter(d) {
      mesh.scale.setScalar(cmePlaneSize(d));
    },
    /** level(0~2), fovRatio = 지금 시야 / 기본 시야, sunVisible: 해가 그려지는 중인지 */
    update(level, fovRatio, sunVisible = true) {
      opacity = sunVisible ? cmeOpacity(level, fovRatio) : 0;
      mat.uniforms.opacity.value = opacity;
      mesh.visible = opacity > 0.001 && !!mat.uniforms.map.value;
    },
    stats: () => ({ opacity: +opacity.toFixed(3), visible: mesh.visible }),
  };
}
