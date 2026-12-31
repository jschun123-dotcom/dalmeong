// 은하수: 은하 좌표 파노라마(ESO eso0932a)를 큐브맵(6면)으로 한 번 구워 하늘 배경으로 쓴다.
// 구에 붙이던 #5 방식은 머리 위(극)에서 사진이 모여 찌그러지고 좌우가 뒤집혔다.
// 여기서는 화면의 각 방향마다 "그 방향의 은경·은위 → 파노라마 좌표"를 직접 계산해 칠하므로
// 찌그러짐·반전이 없고, 은하→적도→장면 회전도 같은 자리에서 적용된다.
import * as THREE from 'three';
import { SKY_PANORAMA, SKY_PANORAMA_ESO, STAR_CATALOG, STAR_CATALOG_V65 } from './sources.js';

const FACE_CHOICES = [1024, 2048];
/** #356: 넓게 볼 때 쓰는 면 크기 상한. 이보다 큰 판은 망원·확대로 처음 당길 때 받음(입장 때 8192 7.7 MB를 받지 않게) */
export const WIDE_FACE = 1024;

/**
 * 무엇을 어떤 크기로 구울지(#122). 순수 함수: 주소·그래픽 한계 → 계획.
 * - 큐브맵 한 면 = 파노라마 너비 / 4 (한 면이 90°). 원본보다 크게 구워도 선명해지지 않으므로.
 * - 작은 판(4096 → 면 1024)을 먼저 굽고, 큰 판(8192 → 면 2048)이 오면 다시 구워 바꾼다.
 * - 그래픽이 받을 수 없는 크기(maxTextureSize·maxCubemapSize)는 건너뛴다.
 * - ?sky=eso: 예전 ESO 사진 + 6.5등급 별(전후 비교, ?bench=1과 함께 쓸 수 있음)
 * - ?mwface=1024|2048: 면 크기 상한(그래픽 메모리·측정 비교용). 다른 값은 무시
 * - #356: 앞 판이 있고 면이 WIDE_FACE보다 큰 판은 zoom: true(망원·확대 때 처음 한 번 받음). 앞 판이 없으면 바로 받음
 */
export function milkyWayPlan(search, { maxTextureSize, maxCubemapSize }) {
  const q = new URLSearchParams(search);
  const old = q.get('sky') === 'eso';
  const panorama = old ? SKY_PANORAMA_ESO : SKY_PANORAMA;
  const asked = Number(q.get('mwface'));
  const faceCap = Math.min(maxCubemapSize, FACE_CHOICES.includes(asked) ? asked : Infinity);
  const steps = [];
  for (const img of [panorama.preview, panorama.full]) {
    if (!img || img.px > maxTextureSize) continue;
    const face = img.px / 4;
    if (face > faceCap) continue;
    if (steps.length && face <= steps[steps.length - 1].face) continue; // 더 선명해지지 않으면 받지 않음
    steps.push({ url: img.url, face, zoom: steps.length > 0 && face > WIDE_FACE });
  }
  return { panorama, stars: old ? STAR_CATALOG_V65 : STAR_CATALOG, steps };
}

/**
 * @param renderer three.js 렌더러
 * @param panorama 파노라마 텍스처 (sRGB)
 * @param sceneToGalactic 장면 좌표 → 은하 좌표 회전(행 우선 3×3 배열)
 * @param faceSize 큐브맵 한 면의 픽셀 수
 */
export function bakeMilkyWayCube(renderer, panorama, sceneToGalactic, faceSize) {
  // 밉맵이 있으면 경도 ±180° 이음매에서 선이 생길 수 있어, 원본은 밉맵 없이 선형 보간만
  panorama.generateMipmaps = false;
  panorama.minFilter = THREE.LinearFilter;
  panorama.magFilter = THREE.LinearFilter;
  panorama.needsUpdate = true;

  const m = sceneToGalactic;
  const toGal = new THREE.Matrix3().set(m[0][0], m[0][1], m[0][2], m[1][0], m[1][1], m[1][2], m[2][0], m[2][1], m[2][2]);
  const material = new THREE.ShaderMaterial({
    uniforms: { uMap: { value: panorama }, uToGal: { value: toGal } },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = position;                       // 원점에 있는 상자의 안쪽 면 = 방향
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: /* glsl */ `
      #define PI 3.141592653589793
      uniform sampler2D uMap;
      uniform mat3 uToGal;
      varying vec3 vDir;
      void main() {
        vec3 g = normalize(uToGal * normalize(vDir));  // 은하 좌표 방향
        float l = atan(g.y, g.x);                     // 은경 (−π ~ π)
        float b = asin(clamp(g.z, -1.0, 1.0));        // 은위
        vec2 uv = vec2(0.5 - l / (2.0 * PI), 0.5 + b / PI); // sky.js panoramaUV와 같은 식
        gl_FragColor = vec4(texture2D(uMap, uv).rgb, 1.0);
      }`,
    side: THREE.BackSide,
    depthTest: false,
    depthWrite: false,
  });
  const box = new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10), material);
  const bakeScene = new THREE.Scene();
  bakeScene.add(box);

  const target = new THREE.WebGLCubeRenderTarget(faceSize, {
    colorSpace: THREE.SRGBColorSpace, // 8비트에 sRGB로 저장해 어두운 하늘의 계단(밴딩)을 줄임
    generateMipmaps: true,
    minFilter: THREE.LinearMipmapLinearFilter,
  });
  const cubeCamera = new THREE.CubeCamera(0.1, 100, target);
  const prevToneMapping = renderer.toneMapping;
  renderer.toneMapping = THREE.NoToneMapping; // 굽는 동안은 원본 색 그대로
  cubeCamera.update(renderer, bakeScene);
  renderer.toneMapping = prevToneMapping;

  box.geometry.dispose();
  material.dispose();
  panorama.dispose(); // 원본 파노라마는 GPU에서 내림
  return target.texture;
}
