// 실행 중 화질 바꾸기의 무거운 항목(#167 후속, 사람 요청 11/21): 뒤에서 새 것을 만든 뒤 1.5초에 걸쳐 바꿔치기.
// 툭 바뀌지 않게 새 것이 옛 것 위로 천천히 나타나거나(지형), 옛 것이 새 것 위에서 천천히 사라진다(은하수).
// 바꾸는 동안에만 판 하나를 더 그리고, 끝나면 옛 것을 장면에서 빼고 그래픽 메모리를 비운다.
import * as THREE from 'three';
import { createMoonTerrain } from './moon-terrain.js';
import { createRegolith } from './regolith-material.js';
import { fadeStep } from './demo-preset.js';

/**
 * 돔 바깥 지형을 다른 화질(detail)로 바꿔치기. 새 지형을 뒤에서 받아(높이·사진) 만든 뒤
 * 옛 지형 위에 점점 진하게 겹쳐 그리고(점 무늬로 섞는 alphaHash — 투명 정렬 없이 불투명 그리기 그대로),
 * 다 덮으면 돔 땅과 같이 쓰는 달 표면 사진도 새 것으로 넘기고 옛 지형을 버린다.
 * 셰이더는 겹치는 동안 쓸 것만 미리 컴파일해(compileAsync) 바꾸는 순간 멈칫하지 않게.
 * @returns {Promise<null | { terrain, update(dt): boolean }>} 못 받으면 null(옛 지형 그대로). update가 true면 끝
 */
export async function prepareTerrainSwap({ renderer, scene, camera, regolith, from, detail }) {
  const next = createMoonTerrain({ renderer, regolith, detail, shareMap: false });
  await next.ready;
  if (!next.stats().loaded) {
    next.dispose();
    return null;
  }
  const finalMat = next.mesh.material; // 옛 지형과 같은 셰이더(이미 컴파일됨) — 끝나면 이것으로
  const fadeRego = createRegolith(); // 겹치는 동안 새 지형만 새 사진으로(돔 땅은 아직 옛 사진)
  fadeRego.setMap(next.map());
  const fadeMat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: 1, metalness: 0,
    alphaHash: true, opacity: 0,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1, // 같은 자리 옛 지형보다 살짝 앞
  });
  fadeRego.apply(fadeMat);
  next.mesh.material = fadeMat;
  next.mesh.visible = from.mesh.visible; // 측정 모드가 꺼 둔 상태면 그대로
  scene.add(next.mesh);
  try {
    await renderer.compileAsync(next.mesh, camera, scene);
  } catch { /* 미리 컴파일 못 하면 첫 그리기 때 컴파일(한 번 멈칫) */ }

  let t = 0;
  return {
    terrain: next,
    update(dt) {
      t = fadeStep(t, dt);
      fadeMat.opacity = t;
      if (t < 1) return false;
      const oldMap = from.map();
      regolith.setMap(next.map()); // 돔 땅·새 지형이 같은 새 사진(같은 장면 위치 → 이음새 그대로 없음)
      next.mesh.material = finalMat;
      fadeMat.dispose();
      scene.remove(from.mesh);
      from.dispose({ keepMap: oldMap === next.map() });
      return true;
    },
  };
}

// 하늘 배경(큐브) 위에 옛 은하수를 얹어 천천히 지우는 상자. three.js 배경 상자(WebGLBackground, 0.187)와 같은 셰이더·회전 규칙에
// 투명도 하나만 더함. 깊이 1(맨 뒤)에 그려서 땅·지구·별 등 앞에 있는 것은 가리지 않는다
const _m4 = new THREE.Matrix4();
const _flipX = new THREE.Matrix3().set(-1, 0, 0, 0, 1, 0, 0, 0, 1);

export function createSkyFade() {
  const lib = THREE.ShaderLib.backgroundCube;
  const mat = new THREE.ShaderMaterial({
    name: 'SkyFadeMaterial',
    uniforms: { ...THREE.UniformsUtils.clone(lib.uniforms), uFade: { value: 0 } },
    vertexShader: lib.vertexShader,
    fragmentShader: `uniform float uFade;\n${lib.fragmentShader.replace('#include <tonemapping_fragment>', 'gl_FragColor.a *= uFade;\n\t#include <tonemapping_fragment>')}`,
    side: THREE.BackSide,
    depthTest: true, // z = w(맨 뒤): 아무것도 안 그려진 하늘 자리에만
    depthWrite: false,
    transparent: true,
    fog: false,
  });
  // 렌더러가 envMap 종류(큐브)를 셰이더에 알도록(three 배경 상자와 같은 방법)
  Object.defineProperty(mat, 'envMap', { get() { return this.uniforms.envMap.value; } });
  const geo = new THREE.BoxGeometry(1, 1, 1);
  geo.deleteAttribute('normal');
  geo.deleteAttribute('uv');
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'sky-fade';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1e6; // 투명한 것 중 맨 먼저(별·일러스트 하늘이 그 위에)
  mesh.visible = false;
  mesh.onBeforeRender = function (renderer, scene, camera) {
    this.matrixWorld.copyPosition(camera.matrixWorld);
    const u = mat.uniforms;
    u.backgroundIntensity.value = scene.backgroundIntensity;
    u.backgroundBlurriness.value = scene.backgroundBlurriness;
    u.backgroundRotation.value.setFromMatrix4(_m4.makeRotationFromEuler(scene.backgroundRotation)).transpose();
    if (u.envMap.value?.isRenderTargetTexture === false) u.backgroundRotation.value.premultiply(_flipX);
  };
  let t = 1;

  return {
    mesh,
    /** 배경을 새 큐브로 바꾼 직후 옛 큐브를 넘김. 옛 큐브는 다 지운 뒤 버림(지우는 중이던 것은 바로 버림) */
    start(oldCube) {
      const prev = mat.uniforms.envMap.value;
      if (prev && prev !== oldCube) prev.dispose();
      mat.uniforms.envMap.value = oldCube;
      mat.toneMapped = THREE.ColorManagement.getTransfer(oldCube.colorSpace) !== THREE.SRGBTransfer;
      mat.needsUpdate = true;
      t = 0;
      mat.uniforms.uFade.value = 1;
      mesh.visible = true;
    },
    update(dt) {
      if (!mesh.visible) return;
      t = fadeStep(t, dt);
      mat.uniforms.uFade.value = 1 - t;
      if (t < 1) return;
      mesh.visible = false;
      mat.uniforms.envMap.value?.dispose();
      mat.uniforms.envMap.value = null;
    },
    fading: () => mesh.visible,
  };
}
