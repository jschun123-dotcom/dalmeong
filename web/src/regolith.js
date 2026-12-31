// 달 표면 질감 하나(#42): 돔 안 언덕·해변과 돔 바깥 실제 지형이 같은 LROC 정사영상·같은 색을 쓴다.
// 두 땅이 같은 장면 위치에서 같은 색을 내므로, 돔 땅이 실제 지형 밑으로 내려가는 가장자리에서 색 이음새가 생기지 않는다.
// 사진 좌표는 장면 위치에서 바로 계산(moon-terrain-geo.js의 배치와 같은 식). 사진 범위 밖(돔 안 해변 등)은
// 거울 반복(경계에서 사진이 접혀 이어짐)이라 끊긴 줄이 없다. 이 파일은 three.js와 무관한 순수 함수 (계약 테스트 대상).
import { CROP, terrainUV, worldToTerrain } from './moon-terrain-geo.js';

export const REGOLITH = {
  // 정사영상(a11_ortho_*.jpg) 평균 밝기(선형). 사진을 불러오기 전에는 이 회색 하나로 칠함 → 불러온 뒤에도 평균 밝기가 같음
  mean: 0.328,
  // 가까운 곳 잔 질감: 같은 사진을 detailM m마다 반복해 겹침(사진 한 픽셀이 약 1.2 m라 발밑이 뭉개지지 않게)
  detailM: 24,
  detailMix: 0.4,
  detailFade: [40, 160], // 이 거리(m)부터 잔 질감을 줄임(멀리서 반복 무늬가 보이지 않게)
  // 물가 젖은 모래: 같은 회색을 이만큼 어둡게(선형 밝기 배율). 마른 곳은 1 = 실제 지형과 같은 색
  wetShade: 0.4,
};

/** 거울 반복(three MirroredRepeatWrapping과 같은 규칙): 0~1은 그대로, 1~2는 뒤집혀 되돌아옴 */
export function mirrorWrap(t) {
  const m = ((t % 2) + 2) % 2;
  return m <= 1 ? m : 2 - m;
}

/** 장면 (x, z) → 사진 좌표(거울 반복 전). 실제 지형 사각형 안에서는 moon-terrain-geo.js terrainUV와 같음 */
export function regolithUV(x, z) {
  const { u, v } = worldToTerrain(x, z);
  return terrainUV(u, v);
}

/** 젖은 정도(0 마름 ~ 1 젖음) → 밝기 배율. 무채색이라 r·g·b에 같은 값 */
export function sandShade(wetness) {
  const w = Math.min(1, Math.max(0, wetness));
  return 1 - (1 - REGOLITH.wetShade) * w;
}

const f = (v) => (Number.isInteger(v) ? `${v}.0` : String(v));
const W = CROP.west + CROP.east;
const H = CROP.south + CROP.north;
// worldToTerrain: u = Z_OFF − z, v = −x. Z_OFF는 moon-terrain-geo.js와 같은 값(regolithUV 테스트가 맞는지 확인)
const Z_OFF = worldToTerrain(0, 0).u;

/**
 * 같은 식의 GLSL. uRegolithMap(MirroredRepeatWrapping, sRGB → 셰이더에서 선형), uRegolithOn(0 = 아직 사진 없음).
 * regolithAlbedo(장면 xz, 카메라까지 거리) → 선형 색
 */
export const REGOLITH_GLSL = /* glsl */ `
  uniform sampler2D uRegolithMap;
  uniform float uRegolithOn;
  vec3 regolithAlbedo(vec2 p, float dist) {
    if (uRegolithOn < 0.5) return vec3(${f(REGOLITH.mean)});
    vec2 uv = vec2((${f(Z_OFF)} - p.y + ${f(CROP.west)}) / ${f(W)}, (-p.x + ${f(CROP.south)}) / ${f(H)});
    vec3 c = texture2D(uRegolithMap, uv).rgb;
    vec3 grain = texture2D(uRegolithMap, p / ${f(REGOLITH.detailM)}).rgb / ${f(REGOLITH.mean)};
    float near = 1.0 - smoothstep(${f(REGOLITH.detailFade[0])}, ${f(REGOLITH.detailFade[1])}, dist);
    return c * mix(vec3(1.0), grain, ${f(REGOLITH.detailMix)} * near);
  }
`;
