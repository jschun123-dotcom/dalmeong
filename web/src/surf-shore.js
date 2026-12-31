// 부서지는 파도 ①(#56): 하얀 물이 모래를 쓸고 올라갔다 빠지고, 지나간 자리는 젖은 모래(어둡고 반짝임)가 남았다 천천히 마름.
// 따로 메시를 겹치지 않고(겹치면 깜빡임·정점 수 증가) 기존 땅 재질(MeshStandardMaterial)의 셰이더에 끼워 넣는다.
// 식은 surf.js와 같음(surf-shader.js). 해안 거리 식은 sea-waves.js shoreDistance와 같음.
import { SHORE } from './sea-waves.js';
import { SURF_GLSL, glslFloat as f } from './surf-shader.js';
import { surfQuality } from './surf.js';

const SHORE_GLSL = /* glsl */ `
  float surfShoreDist(vec2 p) {
    float zs = -${f(SHORE.front)} + p.x * p.x / (2.0 * ${f(SHORE.curveRadius)});
    float sl = p.x / ${f(SHORE.curveRadius)};
    return (zs - p.y) / sqrt(1.0 + sl * sl);
  }
  float surfN(vec2 p) {
    vec2 i = floor(p), u = fract(p); u = u * u * (3.0 - 2.0 * u);
    float a = fract(sin(dot(i, vec2(127.1, 311.7))) * 43758.5453);
    float b = fract(sin(dot(i + vec2(1, 0), vec2(127.1, 311.7))) * 43758.5453);
    float c = fract(sin(dot(i + vec2(0, 1), vec2(127.1, 311.7))) * 43758.5453);
    float d = fract(sin(dot(i + vec2(1, 1), vec2(127.1, 311.7))) * 43758.5453);
    return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  float surfFbm(vec2 p) {
    float v = 0.0, a = 0.55, sum = 0.0;
    for (int i = 0; i < FOAM_OCTAVES; i++) { v += a * surfN(p); sum += a; p = p * 2.3 + vec2(1.7, 9.2); a *= 0.5; }
    return v / sum; // 0 ~ 1
  }
`;

const FRAG_SURF = /* glsl */ `
  #include <color_fragment>
  float surfRough = 1.0; // 1 = 그대로
  vec3 surfGlow = vec3(0.0); // 거품이 하늘·지구 빛을 흩뜨리는 몫(물 셰이더의 거품 밝기와 맞춤)
  {
    vec2 sp = vSurfWorld.xz;
    float sd = surfShoreDist(sp);
    if (sd > -16.0 && sd < 7.0) {
      float ss = sp.x; // 해안을 따라(곧은 해변, sea-waves.js alongShore와 같음)
      float e = -sd;
      vec2 cyc = surfCycle(ss, uSurfTime);
      float F = swashReach(cyc.x, ss) * swashShape(cyc.y); // 앞머리(뭍 쪽 m)
      float up = cyc.y < SWASH_A ? 1.0 : 0.0;
      float back = clamp((cyc.y - SWASH_A) / (SWASH_B - SWASH_A), 0.0, 1.0); // 빠지는 진행
      // 젖은 모래: 어둡게, 막 빠진 곳은 물 막으로 반짝
      vec2 w = sandWet(sd, ss, uSurfTime);
      diffuseColor.rgb *= mix(1.0, 0.52, w.x);
      diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(0.86, 0.93, 1.05), w.x * 0.6);
      surfRough = mix(1.0, 0.28, w.y);
      // 흰 물 막(스워시): 앞머리는 부드러운 가장자리
      float cover = 1.0 - smoothstep(F - 0.45, F + 0.05, e);
      cover *= step(0.02, F);
      if (cover > 0.0) {
        // 올라갈 때는 해안을 따라 늘인 레이스, 빠질 때는 바다 쪽으로 늘인 줄무늬(물이 흘러내림)
        vec2 lace = vec2(ss * 0.55, e * 1.4 - F * 1.1);
        vec2 streak = vec2(ss * 1.8, e * 0.35 + uSurfTime * 0.25);
        float nz = mix(surfFbm(lace), surfFbm(streak), back);
        float edge = smoothstep(F - 1.6, F - 0.15, e); // 앞머리 쪽 흰 띠
        float body = mix(0.9, 0.25, back) * (1.0 - 0.5 * smoothstep(0.0, 3.0, F - e));
        float foam = clamp(edge * mix(0.95, 0.55, back) + body, 0.0, 1.0);
        foam *= smoothstep(0.28, 0.62, nz + 0.2 * edge);
        // 얇은 물: 모래가 비치는 어두운 물빛 + 거품
        vec3 film = diffuseColor.rgb * vec3(0.55, 0.68, 0.82);
        vec3 foamCol = vec3(0.82, 0.85, 0.88);
        diffuseColor.rgb = mix(diffuseColor.rgb, film, cover * 0.6);
        diffuseColor.rgb = mix(diffuseColor.rgb, foamCol, cover * foam);
        surfGlow = vec3(0.16, 0.18, 0.22) * cover * foam;
        surfRough = min(surfRough, mix(0.22, 0.6, foam));
      }
    }
  }
`;

/**
 * 땅 재질에 스워시·젖은 모래를 끼워 넣는다. 반환: update(tSec)
 * quality: 'low' | 'high' (#32 화질 단계 자리)
 */
export function applySurfToLand(material, { quality = 'low', swellScale = { value: 1 } } = {}) {
  const q = surfQuality(quality);
  const uSurfTime = { value: 0 };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSurfTime = uSurfTime;
    shader.uniforms.uSwellScale = swellScale; // #113: 물과 같은 객체를 나눠 써서 스워시 거리도 함께 변함
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vSurfWorld;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSurfWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>\n#define FOAM_OCTAVES ${q.foamOctaves}\nuniform float uSurfTime;\nvarying vec3 vSurfWorld;\n${SURF_GLSL}\n${SHORE_GLSL}`,
      )
      .replace('#include <color_fragment>', FRAG_SURF)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= surfRough;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += surfGlow;');
  };
  material.customProgramCacheKey = () => `surf-land-${quality}`;
  material.needsUpdate = true;
  return {
    update(tSec) {
      uSurfTime.value = tSec;
    },
  };
}
