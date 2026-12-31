// 지구 낮밤 그림자 (#43, 결정 017 Q91): 낮 사진(해가 정면일 때의 실제 히마와리 천연색, earth.js) 위에
// 시계 시각의 해 방향으로 낮밤 경계를 계산해 밤 쪽을 어둡게 한다. 경계는 부드럽게(해 천정각 84°→98°).
// 해가 등 뒤면 꽉 참, 옆이면 반달, 지구 뒤쪽 가까이면 초승달.
// 비용(저사양 PC): 사진을 읽지 않는 원판 한 장, 화면의 지구 픽셀만 곱하기 한 번(블렌딩으로, 셰이더 계산 몇 줄).
import * as THREE from 'three';
import { SAT_R, TAN_LIMB } from './aurora-geo.js';
import { EARTH_SHADE } from './day-night.js';

const LAYER_Z = 0.65; // 8d 타일(0.5)보다 앞, 구름(0.8)보다 뒤
const NIGHT_TINT = [0.85, 0.95, 1.2]; // 밤 쪽을 아주 조금 푸르게(검은 구멍처럼 보이지 않게)

export function createEarthShade({ radius }) {
  const k = (deg) => Math.cos((deg * Math.PI) / 180).toFixed(6);
  const mat = new THREE.ShaderMaterial({
    uniforms: { uSun: { value: new THREE.Vector3(0, 0, 1) }, uRadius: { value: radius } },
    vertexShader: /* glsl */ `
      uniform float uRadius;
      varying vec2 vDisc;
      void main() { vDisc = position.xy / uRadius; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uSun;
      varying vec2 vDisc;
      void main() {
        // 위성에서 이 점을 지나는 시선이 지구(반지름 1)에 닿는 곳 p (earth-timelapse.js와 같은 계산)
        vec3 ro = vec3(0.0, 0.0, ${SAT_R.toFixed(6)});
        vec3 rd = normalize(vec3(vDisc * ${TAN_LIMB.toFixed(6)}, -1.0));
        float b = dot(ro, rd);
        float h = max(b * b - (dot(ro, ro) - 1.0), 0.0);
        vec3 p = normalize(ro + rd * (-b - sqrt(h)));
        float day = smoothstep(${k(EARTH_SHADE.nightDeg)}, ${k(EARTH_SHADE.dayFullDeg)}, dot(p, uSun));
        vec3 night = ${EARTH_SHADE.night.toFixed(3)} * vec3(${NIGHT_TINT.join(', ')});
        gl_FragColor = vec4(mix(night, vec3(1.0), day), 1.0);
      }`,
    transparent: true,
    depthWrite: false,
    // 곱하기: 결과 = 아래 사진 색 × 이 색
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 192), mat);
  mesh.position.z = LAYER_Z;
  mesh.renderOrder = 1.5; // 타일(1) 뒤, 구름(1.7)·오로라(2) 앞
  return {
    mesh,
    /** 시계 시각의 해 방향(원판 좌표 단위 벡터) */
    setSunDisc(v) {
      mat.uniforms.uSun.value.set(v[0], v[1], v[2]);
    },
  };
}
