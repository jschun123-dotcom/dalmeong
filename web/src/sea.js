// 바다 돔(#48, 연출): 곧게 뻗은 해변 뒤 언덕(눈높이 20 m). 앞쪽은 탁 트인 수평선, 발 앞은 밀려오는 파도와 거품,
// 멀리는 잔잔해져 지구·별·은하수가 평면 반사(Reflector)로 비친다. 해 쪽에는 반짝임.
// 파도 규칙은 sea-waves.js의 순수 함수와 같은 숫자로 셰이더를 만든다.
import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import {
  BEACH_SLOPE,
  HILL,
  SHORE,
  WAVES,
} from './sea-waves.js';
import { TERRAIN_MASK_GLSL, domeLandSink } from './moon-terrain-geo.js';
import { applySurfToLand } from './surf-shore.js';
import { SET_GLSL, SURF_BODY_GLSL } from './surf-shader.js';
import { createBreaker } from './surf-breaker.js';
import { RINGS, breakerVisible } from './calm-sea.js';
import { sandShade } from './regolith.js';
import { landHeight, vnoise } from './land-height.js';
import { SUN_GLINT } from './sun-glare.js';

const WATER_RADIUS = 6000;
const LAND_RADIUS = 6500; // 물보다 넓게(뭍 끝 너머로 물이 보이지 않게)
export const REFLECTION_SCALE = 0.5; // 반사 해상도 = 화면의 절반(내장 그래픽에서도 돌게 낮게 시작)

const f = (v) => (Number.isInteger(v) ? `${v}.0` : String(v)); // GLSL float 리터럴

// ── 공용 GLSL: sea-waves.js와 같은 식 ──
const GLSL_COMMON = /* glsl */ `
  const float FRONT = ${f(SHORE.front)};
  const float CURVE_R = ${f(SHORE.curveRadius)};
  const float DECAY = ${f(SHORE.decay)};
  const float BEACH_SLOPE = ${f(BEACH_SLOPE)};
  const float HILL_TOP = ${f(HILL.top)};
  const float HILL_SIGMA = ${f(HILL.sigma)};
  uniform float uTime;
  ${SET_GLSL}

  float shoreDist(vec2 p) { // p = (x, z). sea-waves.js shoreDistance와 같음(곧은 해변)
    float zs = -FRONT + p.x * p.x / (2.0 * CURVE_R);
    float sl = p.x / CURVE_R;
    return (zs - p.y) / sqrt(1.0 + sl * sl);
  }
  float alongShore(vec2 p) { return p.x; } // sea-waves.js alongShore와 같음
  float att(float d) { return d <= 0.0 ? 1.0 : exp(-d / DECAY); }
  float landFade(float d) { return smoothstep(-25.0, -12.0, d); } // 뭍 밑 깊숙한 곳은 파도 없음(보이지 않는 곳)
  float beachH(float d) { float H = d > 0.0 ? 6.0 : 5.0; return -H * tanh(BEACH_SLOPE * d / H); }
  float hillH(vec2 p) { return HILL_TOP * exp(-dot(p, p) / (2.0 * HILL_SIGMA * HILL_SIGMA)); }
  float terrainH(vec2 p) { return beachH(shoreDist(p)) + hillH(p); }
  ${TERRAIN_MASK_GLSL}

  // 파도 합: h = Σ a·sin(θ), c = Σ a·cos(θ)(마루 쪽으로 점을 모으는 게르스트너 수평 이동용), main = 기본 성분 sin
  void waves(vec2 p, out float h, out float c, out float mainS) {
    float d = shoreDist(p);
    float s = alongShore(p);
    h = 0.0; c = 0.0;
    ${WAVES.map(
      (w, i) => `float th${i} = ${f(w.k)} * (d + ${f(w.tilt)} * s) + ${f(w.omega)} * uTime + ${f(w.phase)};
    h += ${f(w.amp)} * sin(th${i}); c += ${f(w.amp)} * cos(th${i});`,
    ).join('\n    ')}
    mainS = sin(th0);
    // #56 세트(Codex fb7519c): 큰 파도 몇 개 → 잔잔함을 수면 높이·수평 이동에도(surf.js surfWaveHeight와 같은 식)
    float A = att(d) * landFade(d) * setSwell(swellCycle(d, s, uTime));
    h *= A; c *= A;
  }
  float waveH(vec2 p) { float h, c, m; waves(p, h, c, m); return h; }
`;

const VERT = /* glsl */ `
  uniform mat4 textureMatrix;
  varying vec4 vMirror;
  varying vec3 vWorld;
  varying float vH;
  varying float vMain;
  ${GLSL_COMMON}
  void main() {
    // 로컬 (x, y, 0) → 월드 (x, 0, -y). 반사 좌표는 평평한 면 기준
    vMirror = textureMatrix * vec4(position.xy, 0.0, 1.0);
    vec2 p = vec2(position.x, -position.y);
    float h, c, m;
    waves(p, h, c, m);
    // 해안 가까이에서 마루가 뾰족해지도록 수평 이동(바다 쪽 기울기 방향 = 거리 증가 방향)
    float e = 0.5;
    vec2 grad = vec2(shoreDist(p + vec2(e, 0.0)) - shoreDist(p - vec2(e, 0.0)),
                     shoreDist(p + vec2(0.0, e)) - shoreDist(p - vec2(0.0, e))) / (2.0 * e);
    float d = shoreDist(p);
    float q = 2.5 * exp(-max(d, 0.0) / 12.0);
    p += normalize(grad + 1e-6) * q * c;
    vH = h;
    vMain = m;
    vWorld = vec3(p.x, h, p.y);
    gl_Position = projectionMatrix * viewMatrix * vec4(vWorld, 1.0);
  }
`;

const FRAG = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec3 color;
  uniform vec3 uSunDir;
  uniform vec3 uSunColor;
  uniform vec3 uEarthDir;
  uniform float uReflect;
  uniform float uRipple; // #113 잔물결 배율(잔잔은 거울처럼)
  uniform float uGlow; // #113 폭풍 때 수면의 은은한 초록 일렁임(0~1)
  uniform float uRings; // #158 고요의 바다: 느린 파문 세기(잔잔 1 → 활동 0, calm-sea.js와 같은 식)
  varying vec4 vMirror;
  varying vec3 vWorld;
  varying float vH;
  varying float vMain;
  ${GLSL_COMMON}
  ${SURF_BODY_GLSL}

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), u = fract(p); u = u * u * (3.0 - 2.0 * u);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }

  // #158 느린 파문: calm-sea.js ringState·ringCenter와 같은 식. 물가 가까운 몇 곳에서 동심원이 퍼짐(수면 기울기만, 높이는 그대로)
  float rhash(float n) { return fract(sin(n * 127.1 + 311.7) * 43758.5453); }
  vec2 ringSlope(vec2 p, float t) {
    vec2 sum = vec2(0.0);
    for (int k = 0; k < ${RINGS.count}; k++) {
      float u = t / ${f(RINGS.period)} + float(k) / ${f(RINGS.count)};
      float i = floor(u);
      float age = (u - i) * ${f(RINGS.period)};
      float a = exp(-age / ${f(RINGS.fade)}) * min(1.0, age / 0.8) * min(1.0, (${f(RINGS.period)} - age) / 1.5);
      float n = mod(i, 97.0) * 7.13 + float(k) * 3.71;
      float rd = ${f(RINGS.shoreMin)} + ${f(RINGS.shoreMax - RINGS.shoreMin)} * rhash(n);
      float rs = (rhash(n + 1.37) * 2.0 - 1.0) * ${f(RINGS.alongMax)};
      vec2 c = vec2(rs, -FRONT + rs * rs / (2.0 * CURVE_R) - rd); // 해안 좌표 → (x, z), shoreDist와 같은 해변
      vec2 q = p - c;
      float dist = length(q);
      float x = dist - ${f(RINGS.speed)} * age;
      sum += (q / max(dist, 1e-3)) * a * exp(-x * x / 2.0) * cos(x * 6.2831853 / ${f(RINGS.wavelength)});
    }
    return sum * ${f(RINGS.amp)};
  }

  void main() {
    vec2 p = vWorld.xz;
    if (terrainMask(p) > 0.0) discard; // 돔 바깥(#42 실제 지형)에는 물이 없음 — 크레이터가 물 높이보다 깊어도 물이 비치지 않게
    float dist = length(cameraPosition - vWorld);
    float d = shoreDist(p);

    // 법선: 파도 높이장 차분 + 잔물결(멀수록 약하게: 반짝임이 깜빡이지 않게)
    float e = 0.12;
    float h0 = waveH(p);
    vec2 slope = vec2(waveH(p + vec2(e, 0.0)) - h0, waveH(p + vec2(0.0, e)) - h0) / e;
    float rippleFade = 1.0 / (1.0 + dist / 120.0);
    float t = uTime;
    vec2 r = vec2(0.0);
    r += 0.035 * cos(dot(p, vec2(0.83, 0.55)) * 1.7 + t * 1.1) * vec2(0.83, 0.55);
    r += 0.028 * cos(dot(p, vec2(-0.6, 0.8)) * 2.9 + t * 1.6) * vec2(-0.6, 0.8);
    r += 0.020 * cos(dot(p, vec2(0.2, -0.98)) * 5.3 + t * 2.3) * vec2(0.2, -0.98);
    r *= (0.55 + 0.45 * vnoise(p * 0.05 + t * 0.02)) * rippleFade * uRipple;
    slope += r + vec2(0.004 * sin(p.x * 0.31 + t * 0.4), 0.004 * sin(p.y * 0.27 - t * 0.33)); // 먼 곳도 아주 조금 살아 있게
    if (uRings > 0.001) slope += ringSlope(p, t) * uRings; // #158 잔잔: 거울 수면에 느린 동심원
    vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));

    vec3 v = normalize(cameraPosition - vWorld);
    float cosT = max(dot(n, v), 0.0);
    float fres = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);

    // 평면 반사(하늘·지구·별). 법선으로 살짝 일그러뜨림, 가까울수록 크게
    vec2 distort = n.xz * (0.002 + 2.0 / max(dist, 1.0)) * 1.2;
    vec3 refl = texture2D(tDiffuse, vMirror.xy / vMirror.w + distort).rgb;

    // 물 자체 색: 거의 검은 청록. 지구 빛(푸른)과 해가 마루를 살짝 비춤(속빛)
    // 연출(PR #55 사람 확인: 더 파랗게): 물 속에서 산란된 깊은 파랑. 검은 우주를 비추는 곳도 남색으로 보이게
    vec3 deep = vec3(0.006, 0.026, 0.065);
    // 마루가 높을수록(물이 얇아져) 청록 속빛. 해안 가까운 큰 너울이 줄지어 밀려오는 게 보이게
    float swell = clamp(vH / 0.3, 0.0, 1.2);
    vec3 sss = vec3(0.025, 0.11, 0.10) * swell * swell * (0.45 + 0.55 * max(uSunDir.y, 0.0)) * exp(-max(d, 0.0) / 25.0);
    vec3 earthGlow = vec3(0.006, 0.012, 0.024) * max(dot(n, uEarthDir), 0.0);
    vec3 col = deep + sss + earthGlow;
    col = mix(col, refl * uReflect, fres);
    // 우주를 비추는 곳에도 물빛을 조금 더함(더하기라 지구·별 반사는 그대로 보임).
    // 수평선 쪽(프레넬 ≈ 1)은 덜 더해 하늘과 바다가 칼같이 갈리지 않고 어둡게 이어지게
    col += vec3(0.003, 0.013, 0.034) * (1.0 - 0.75 * fres);
    // #113 폭풍 예보: 수면 아래에서 은은한 초록이 넓게 일렁임(오로라 빛이 스민 듯, 연출). 아주 느리게 흐르고 멀수록 옅게
    if (uGlow > 0.0) {
      float gn = vnoise(p * 0.018 + vec2(t * 0.012, -t * 0.008)) * 0.65 + vnoise(p * 0.05 - vec2(t * 0.02, 0.0)) * 0.35;
      float breathe = 0.75 + 0.25 * sin(t * 0.21 + p.x * 0.004); // 약 30초에 한 번 부풀었다 가라앉음
      col += vec3(0.002, 0.018, 0.010) * uGlow * smoothstep(0.5, 0.9, gn) * breathe * (1.0 - 0.6 * fres) * exp(-dist / 400.0);
    }

    // 해 반짝임: 날카로운 점 + 넓은 띠(띠는 블룸 문턱 아래 — #202 밝기 튐, sun-glare.js SUN_GLINT)
    vec3 rd = reflect(-v, n);
    float sd = max(dot(rd, uSunDir), 0.0);
    col += uSunColor * (pow(sd, 1200.0) * ${f(SUN_GLINT.sharp)} + pow(sd, 90.0) * ${f(SUN_GLINT.broad)}) * fres * ${f(SUN_GLINT.gain)};

    // 거품: 물가(얕은 곳) + 해안 가까운 마루. 노이즈로 성기게, 천천히 흐름
    float depth = vWorld.y - terrainH(p);
    float shoreFoam = 1.0 - smoothstep(0.0, 0.35, depth);
    // #56 ②: 부서짐 거품 — 부서지는 곳부터 마루 뒤로 흰 물이 따라오고, 지나간 뒤 성기게 풀림(surf.js breakFoam)
    float crest = breakFoam(d, alongShore(p), t);
    // #158: 거울 바다(너울 0)에서는 부서짐 거품이 없고 물가 거품도 얇은 선만(찰랑이는 물가)
    float surfK = smoothstep(0.0, 0.5, uSwellScale);
    crest *= surfK;
    shoreFoam *= 0.3 + 0.7 * surfK;
    // 해안을 따라 길게 늘인 노이즈(거품 띠가 점박이가 아니라 레이스처럼)
    vec2 g = vec2(p.x * 0.35, d * 0.9);
    float fn = vnoise(g + vec2(t * 0.05, 0.0)) * 0.55 + vnoise(g * 2.7 - vec2(0.0, t * 0.08)) * 0.3 + vnoise(p * 3.1) * 0.15;
    // 흰 물이 옅어질수록 레이스 구멍이 커짐(문턱이 올라감) → 한 번에 꺼지지 않고 풀리듯 사라짐
    float foam = shoreFoam * 0.85 * smoothstep(0.25, 0.8, fn + shoreFoam * 0.35)
               + crest * smoothstep(0.62 - 0.45 * crest, 0.9 - 0.3 * crest, fn);
    foam = clamp(foam, 0.0, 1.0) * (1.0 - smoothstep(60.0, 220.0, dist) * 0.5); // 멀면 부드럽게
    vec3 foamLit = vec3(0.55, 0.58, 0.6) * (0.25 + 0.75 * max(dot(vec3(0, 1, 0), uSunDir), 0.0)) + vec3(0.03, 0.05, 0.09);
    col = mix(col, foamLit, foam * 0.75);

    // 얕은 곳은 살짝 비침(해변이 물 밑으로 보임)
    float alpha = mix(0.55, 1.0, smoothstep(0.05, 1.6, depth));
    alpha = max(alpha, foam);
    gl_FragColor = vec4(col, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

/** 관측자를 중심으로 한 극좌표 격자: 가까울수록 촘촘(파도·해안이 가까이 있음), 멀수록 성김 */
function polarGrid(rMin, rMax, rings, segments) {
  const pos = [];
  const idx = [];
  const ratio = Math.pow(rMax / rMin, 1 / rings);
  pos.push(0, 0, 0); // 가운데
  for (let i = 0; i <= rings; i++) {
    const r = rMin * Math.pow(ratio, i);
    for (let j = 0; j < segments; j++) {
      const a = (j / segments) * Math.PI * 2;
      pos.push(Math.cos(a) * r, Math.sin(a) * r, 0);
    }
  }
  for (let j = 0; j < segments; j++) idx.push(0, 1 + j, 1 + ((j + 1) % segments));
  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segments; j++) {
      const a = 1 + i * segments + j;
      const b = 1 + i * segments + ((j + 1) % segments);
      const c = a + segments;
      const d = b + segments;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  return geo;
}

function createLand() {
  const geo = polarGrid(0.6, LAND_RADIUS, 200, 320);
  geo.rotateX(-Math.PI / 2); // (x, y, 0) → (x, 0, -y)
  const pos = geo.attributes.position;
  // 색은 달 표면 사진(regolith.js, 돔 바깥 실제 지형과 같은 회색)에 곱하는 밝기 배율: 물가는 젖어 어둡게
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = landHeight(x, z); // 걷기(room.js)와 같은 식(land-height.js) — 몸이 땅에 묻히지 않게
    pos.setY(i, y - domeLandSink(x, z)); // 돔 바깥은 실제 지형(#42) 밑으로 내림. 돔 안(걷는 땅)은 0이라 그대로
    const wetness = 1 - THREE.MathUtils.smoothstep(y, 0.1, 0.9);
    const shade = sandShade(wetness) * (0.96 + 0.08 * vnoise(x * 0.7, z * 0.7));
    colors.set([shade, shade, shade], i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  return new THREE.Mesh(geo, mat);
}

/**
 * 바다 돔 만들기. quality: 화질 단계('low' | 'high', #32 자리). sunLight: 반짝임 방향을 따라갈 DirectionalLight, earthPosition: 지구 위치(지구 빛 방향)
 */
/**
 * #312 반사 텍스처 크기(px) = 화면 CSS 크기 × 반사 픽셀 비율(demo-preset.js reflectionRatio) × REFLECTION_SCALE, 작아도 256.
 * 예전에는 그리는 해상도(화질마다 다름)를 따라가 '낮음'에서 반사 텍셀이 커지고 비친 별이 크게 번졌음
 */
export function reflectionSize(cssW, cssH, ratio) {
  return [Math.max(256, Math.round(cssW * ratio * REFLECTION_SCALE)), Math.max(256, Math.round(cssH * ratio * REFLECTION_SCALE))];
}

/** #312 반사에 비친 별 점의 화면 크기(CSS px): 반사를 그릴 때 점 px = 크기×2×반사 비율, 반사 텍셀 하나 = 1/(반사 비율×배율) CSS px */
export function reflectedStarCss(sizeCss, ratio) {
  return { pointCss: (sizeCss * 2 * ratio) / (ratio * REFLECTION_SCALE), texelCss: 1 / (ratio * REFLECTION_SCALE) };
}

/**
 * #312 ① 실제 Reflector에 붙이기: resize()는 반사 렌더 타깃을 지금 화질의 반사 크기로, 반사를 그리는 동안(onBeforeRender)만
 * 별 점 픽셀 비율(pointRatio)을 반사 비율로 바꿨다가 끝나면 화면 비율로 되돌림. createSea가 쓰고, 시험이 실제 Reflector로 확인
 */
export function attachReflectionSizing({ renderer, water, reflectionRatioNow, pointRatio = null }) {
  const size = { x: 0, y: 0, set(x, y) { this.x = x; this.y = y; return this; } };
  if (pointRatio) {
    const drawReflection = water.onBeforeRender;
    water.onBeforeRender = function (...args) {
      const screenRatio = pointRatio.value;
      pointRatio.value = reflectionRatioNow();
      try { drawReflection.apply(this, args); } finally { pointRatio.value = screenRatio; }
    };
  }
  function resize() {
    renderer.getSize(size);
    water.getRenderTarget().setSize(...reflectionSize(size.x, size.y, reflectionRatioNow()));
  }
  return { resize };
}

/** reflectionRatioNow: 반사 픽셀 비율을 돌려주는 함수(main.js, 화질을 바꾸면 달라짐). pointRatio: 별 점 픽셀 비율 uniform(stars.js POINT_RATIO) */
export function createSea({ renderer, sunLight, earthPosition, quality = 'low', regolith, reflectionRatioNow = () => renderer.getPixelRatio(), pointRatio = null }) {
  const group = new THREE.Group();
  const land = createLand();
  group.add(land);
  // #113 우주 날씨 연출: 물·부서짐 띠·땅이 같은 객체를 나눠 씀(setMood로 바뀜). 1 = #56 사람 확인 때의 바다
  const swellScale = { value: 1 };
  const shoreSurf = applySurfToLand(land.material, { quality, swellScale }); // #56 ①: 스워시·젖은 모래
  regolith?.apply(land.material); // #42: 돔 바깥 실제 지형과 같은 달 표면 사진·색(스워시·젖은 모래보다 먼저 곱함)

  const size = renderer.getSize(new THREE.Vector2());
  const [texW, texH] = reflectionSize(size.x, size.y, reflectionRatioNow());
  const water = new Reflector(polarGrid(1, WATER_RADIUS, 220, 288), {
    textureWidth: texW,
    textureHeight: texH,
    multisample: 0,
    clipBias: 0.003,
    shader: {
      name: 'SeaDomeWater',
      uniforms: {
        tDiffuse: { value: null },
        color: { value: null },
        textureMatrix: { value: null },
        uTime: { value: 0 },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) },
        uSunColor: { value: new THREE.Color(1, 0.97, 0.92) },
        uEarthDir: { value: new THREE.Vector3(0, 0.3, -1).normalize() },
        uReflect: { value: 1.0 },
        uSwellScale: swellScale,
        uRipple: { value: 1.0 },
        uGlow: { value: 0.0 },
        uRings: { value: 0.0 },
      },
      vertexShader: VERT,
      fragmentShader: FRAG,
    },
  });
  water.rotation.x = -Math.PI / 2;
  water.material.transparent = true;
  water.renderOrder = 1;
  group.add(water);
  // #312 반사를 그리는 동안만 별 점 크기를 반사 해상도에 맞춤(끝나면 화면 비율로 되돌림)
  const reflSizing = attachReflectionSizing({ renderer, water, reflectionRatioNow, pointRatio });

  const u = water.material.uniforms;
  if (earthPosition) u.uEarthDir.value.copy(earthPosition).normalize();

  // #56 ③: 해안 부서짐 띠(솟음 → 말림 → 무너짐). 물의 반사·시간·해 방향을 같이 씀
  const breaker = createBreaker({ water, glslCommon: GLSL_COMMON, quality });
  group.add(breaker.mesh);

  // 지구 빛(연출 세기): 앞에 크게 뜬 낮의 지구가 언덕·해변을 푸르스름하게 비춤. 해를 등진 언덕 앞면이 새까맣지 않게
  const earthLight = new THREE.DirectionalLight(0xa9c2ff, 0.55);
  earthLight.position.copy(u.uEarthDir.value).multiplyScalar(100);
  group.add(earthLight);

  // 프레임 기록(내장 그래픽 확인용): 최근 2초 평균
  let frames = 0;
  let acc = 0;
  let fps = 0;

  function update(tSec, dt) {
    u.uTime.value = tSec;
    shoreSurf.update(tSec);
    if (sunLight) u.uSunDir.value.copy(sunLight.position).normalize();
    frames++;
    acc += dt;
    if (acc >= 2) {
      fps = frames / acc;
      frames = 0;
      acc = 0;
    }
  }
  const resize = reflSizing.resize;
  /** #113 우주 날씨 연출 값(sea-mood.js moodParams). Reflector가 uniforms를 복제하므로 물과 땅 객체를 둘 다 바꿈 */
  let breakerOn = null;
  function setMood({ swell, ripple, glow, rings = 0 }) {
    u.uSwellScale.value = swell;
    swellScale.value = swell;
    u.uRipple.value = ripple;
    u.uGlow.value = glow;
    u.uRings.value = rings;
    // #158: 거울 바다면 파도 띠 메시를 그리지 않음(가볍게). 바뀔 때만 건드려 측정 모드(#99)의 켜고 끄기와 다투지 않게
    const on = breakerVisible(swell);
    if (on !== breakerOn) { breaker.mesh.visible = on; breakerOn = on; }
  }
  function stats() {
    const rt = water.getRenderTarget();
    return {
      fps: Math.round(fps * 10) / 10, reflection: [rt.width, rt.height], quality, breakerVertices: breaker.vertices,
      mood: { swell: u.uSwellScale.value, ripple: u.uRipple.value, glow: u.uGlow.value, rings: u.uRings.value, breaker: breaker.mesh.visible },
    };
  }
  // parts: 측정 모드(#99)가 하나씩 끄고 켜 비용을 잰다(bench-toggles.js)
  return { group, update, resize, stats, setMood, parts: { land, water, breaker: breaker.mesh, earthLight } }; // earthLight: 밝기는 main.js가 지구 밝은 비율로(Q91)
}
