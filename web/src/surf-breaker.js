// 부서지는 파도 ③(#56): 해안과 나란한 띠 메시 한 장. 다가오는 마루가 솟고 → 꼭대기가 앞으로 기울며 말리고 → 무너진다.
// 기본 너울(sea.js 물)과 같은 높이 식 위에 surf.js breakerOffset만큼 더한다. 더한 높이가 거의 0인 곳은 그리지 않아
// (투명) 아래 물이 그대로 보이고, 겹친 면이 깜빡이지 않는다. 반사는 물(Reflector)의 반사 텍스처를 같이 쓴다.
// 꼭대기 청록빛(조사 ④): 솟은 물이 얇을수록 햇빛·지구빛이 비쳐 청록.
import * as THREE from 'three';
import { SHORE, shoreZ } from './sea-waves.js';
import { SURF_BODY_GLSL } from './surf-shader.js'; // 세트 부분(SET_GLSL)은 sea.js 공용 GLSL에 이미 들어 있음
import { BREAKER, surfQuality } from './surf.js';

const BAND_NEAR = -1.5; // 띠가 덮는 해안 거리(m): 해안선 조금 뭍 쪽부터
const BAND_FAR = 15; // 가장 멀리서 솟기 시작하는 곳(부서짐 거리 최대 약 9 m + 6 m)
const BAND_HALF = 360; // 해안을 따라 좌우(m). 그 밖은 멀어서 기본 물로 충분

function makeVert(glslCommon) {
  return /* glsl */ `
  uniform mat4 textureMatrix;
  varying vec4 vMirror;
  varying vec3 vWorld;
  varying vec4 vBreak; // x 더한 높이, y 쏠림, z 말림, w 무너짐
  varying float vShape;
  varying float vD;
  ${glslCommon}
  ${SURF_BODY_GLSL}
  void main() {
    vec2 p = position.xy; // (x, z) 월드
    float d = shoreDist(p);
    float h, c, m;
    waves(p, h, c, m);
    float e = 0.5;
    vec2 grad = vec2(shoreDist(p + vec2(e, 0.0)) - shoreDist(p - vec2(e, 0.0)),
                     shoreDist(p + vec2(0.0, e)) - shoreDist(p - vec2(0.0, e))) / (2.0 * e);
    vec2 dir = normalize(grad + 1e-6); // 바다 쪽
    float q = 2.5 * exp(-max(d, 0.0) / 12.0);
    float shape;
    vec4 b = breakerOffset(d, alongShore(p), uTime, shape);
    vec2 pw = p + dir * (q * c - b.y); // 물과 같은 수평 이동 + 꼭대기는 해안 쪽으로 쏠림
    vBreak = b;
    vShape = shape;
    vD = d;
    vWorld = vec3(pw.x, h + b.x, pw.y);
    vMirror = textureMatrix * vec4(pw.x, -pw.y, 0.0, 1.0); // 물(Reflector) 로컬 좌표 = (x, -z, 0)
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;
}

function makeFrag(glslCommon, octaves) {
  return /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uEarthDir;
  varying vec4 vMirror;
  varying vec3 vWorld;
  varying vec4 vBreak;
  varying float vShape;
  varying float vD;
  ${glslCommon}
  ${SURF_BODY_GLSL}
  float bHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float bNoise(vec2 p) {
    vec2 i = floor(p), u = fract(p); u = u * u * (3.0 - 2.0 * u);
    return mix(mix(bHash(i), bHash(i + vec2(1, 0)), u.x), mix(bHash(i + vec2(0, 1)), bHash(i + vec2(1, 1)), u.x), u.y);
  }
  float bFbm(vec2 p) {
    float v = 0.0, a = 0.55, sum = 0.0;
    for (int i = 0; i < ${octaves}; i++) { v += a * bNoise(p); sum += a; p = p * 2.3 + vec2(3.1, 7.7); a *= 0.5; }
    return v / sum;
  }
  void main() {
    float lift = vBreak.x;
    float alpha = smoothstep(0.02, 0.16, lift); // 가장자리는 아래 물과 부드럽게 섞임
    if (alpha <= 0.0) discard;
    vec3 n = normalize(cross(dFdx(vWorld), dFdy(vWorld)));
    if (n.y < 0.0) n = -n; // 말린 꼭대기 아랫면도 위쪽 기준으로
    vec3 v = normalize(cameraPosition - vWorld);
    float cosT = abs(dot(n, v));
    float fres = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
    float dist = length(cameraPosition - vWorld);
    vec2 distort = n.xz * (0.002 + 2.0 / max(dist, 1.0)) * 1.2;
    vec3 refl = texture2D(tDiffuse, vMirror.xy / vMirror.w + distort).rgb;

    vec3 deep = vec3(0.006, 0.026, 0.065);
    // 청록빛: 솟은 물이 얇은 꼭대기·앞면일수록 빛이 비침. 해(뒤)·지구(앞) 둘 다
    float thin = clamp(lift / ${BREAKER.height}, 0.0, 1.0) * (0.35 + 0.65 * vShape);
    float facing = 0.5 + 0.5 * max(dot(-v, uEarthDir), 0.0);
    // 앞면(해안·관측자 쪽을 보는 면)은 물이 얇아 더 밝게
    float front = clamp(dot(n, normalize(vec3(0.0, 0.4, 1.0))), 0.0, 1.0);
    vec3 sss = vec3(0.035, 0.2, 0.17) * thin * (0.5 + 0.8 * front) * facing * (0.6 + 0.4 * max(uSunDir.y, 0.0));
    vec3 col = deep + sss;
    col = mix(col, refl, fres * 0.75); // 솟은 면은 평면 반사와 어긋나므로 조금 덜 비춤(검게 뚫려 보이지 않게)
    col += vec3(0.003, 0.013, 0.034) * (1.0 - 0.75 * fres);
    vec3 rd = reflect(-v, n);
    float sd = max(dot(rd, uSunDir), 0.0);
    col += uSunColor * (pow(sd, 1200.0) * 60.0 + pow(sd, 90.0) * 0.6) * fres * 4.0;

    // 거품: 말리는 꼭대기 끝(입술)에서 생겨 무너질수록 앞면 전체로. 해안 따라 늘인 노이즈
    vec2 g = vec2(vWorld.x * 0.45, vD * 1.1);
    float fn = bFbm(g + vec2(uTime * 0.07, -uTime * 0.25));
    float lip = vBreak.z * smoothstep(0.55, 0.95, vShape);
    // 아래 물과 같은 부서짐 거품(②)도 이어서 — 띠가 덮어도 흰 물이 끊기지 않게
    float bf = breakFoam(vD, vWorld.x, uTime);
    float white = clamp(max(lip * 0.9 + vBreak.w * 0.8 * smoothstep(0.1, 0.6, vShape), bf), 0.0, 1.0);
    float foam = white * smoothstep(0.55 - 0.35 * white, 0.85 - 0.2 * white, fn);
    vec3 foamLit = vec3(0.55, 0.58, 0.6) * (0.25 + 0.75 * max(uSunDir.y, 0.0)) + vec3(0.03, 0.05, 0.09);
    col = mix(col, foamLit, foam * 0.85);
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;
}

/** 해안선을 따라 놓은 띠 격자: 열 = 해안 따라, 행 = 바다 쪽으로. position = (x, z, 0) 월드 */
function bandGrid(alongStep, acrossStep) {
  const cols = Math.round((2 * BAND_HALF) / alongStep) + 1;
  const rows = Math.round((BAND_FAR - BAND_NEAR) / acrossStep) + 1;
  const pos = new Float32Array(cols * rows * 3);
  let k = 0;
  for (let j = 0; j < rows; j++) {
    const d = BAND_NEAR + ((BAND_FAR - BAND_NEAR) * j) / (rows - 1);
    for (let i = 0; i < cols; i++) {
      const x = -BAND_HALF + (2 * BAND_HALF * i) / (cols - 1);
      // 해안이 거의 곧아서(반지름 4 km) 해안선에서 -z 쪽으로 d만큼
      pos[k++] = x;
      pos[k++] = shoreZ(x) - d;
      pos[k++] = 0;
    }
  }
  const idx = [];
  for (let j = 0; j < rows - 1; j++) {
    for (let i = 0; i < cols - 1; i++) {
      const a = j * cols + i;
      idx.push(a, a + 1, a + cols, a + 1, a + cols + 1, a + cols);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  // 정점 셰이더가 높이를 바꾸므로 넉넉한 경계(가려짐 계산이 띠를 잘못 빼지 않게)
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -SHORE.front), BAND_HALF + 50);
  return { geo, count: cols * rows };
}

/**
 * 띠 만들기. water: sea.js의 Reflector(반사 텍스처·행렬·시간·해 방향을 같이 씀), glslCommon: sea.js 공용 GLSL
 */
export function createBreaker({ water, glslCommon, quality = 'low' }) {
  const q = surfQuality(quality);
  const { geo, count } = bandGrid(q.breakerAlong, q.breakerAcross);
  const wu = water.material.uniforms;
  const mat = new THREE.ShaderMaterial({
    uniforms: {
      tDiffuse: wu.tDiffuse,
      textureMatrix: wu.textureMatrix,
      uTime: wu.uTime,
      uSwellScale: wu.uSwellScale, // #113 우주 날씨 너울 배율(물과 같은 값)
      uSunDir: wu.uSunDir,
      uSunColor: wu.uSunColor,
      uEarthDir: wu.uEarthDir,
    },
    vertexShader: makeVert(glslCommon),
    fragmentShader: makeFrag(glslCommon, q.foamOctaves),
    transparent: true,
    side: THREE.DoubleSide, // 말린 꼭대기 아랫면
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 2; // 물 다음
  mesh.frustumCulled = true;

  // 물의 반사를 그리는 동안에는 띠를 숨김(반사 텍스처를 읽는 띠가 그 텍스처에 그려지면 안 됨)
  const reflectBefore = water.onBeforeRender;
  water.onBeforeRender = function (...args) {
    const was = mesh.visible;
    mesh.visible = false;
    reflectBefore.apply(this, args);
    mesh.visible = was;
  };
  return { mesh, vertices: count };
}
