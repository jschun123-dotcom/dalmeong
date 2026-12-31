// 셰이더 미리 컴파일·텍스처 미리 올리기(#170 ②③). three.js는 물체가 처음 화면에 들어올 때 셰이더를 컴파일하고 텍스처를 올리는데,
// 저사양에서는 그 한 프레임이 1초 넘게 멈춘다(처음 뒤돌아볼 때, 폭풍·오로라처럼 나중에 켜지는 것). 들어갈 때 어두운 동안 미리 해 둔다.
//   - 장면: 숨겨 둔 물체까지 잠깐 보이게 한 채 컴파일을 시작하고 바로 되돌림(그리지는 않음). 본 장면은 중간 버퍼로 그리므로 그 버퍼 기준
//   - 후처리 패스(FXAA·헬멧 번짐 등): 꺼져 있어도, 화면으로 그릴 때·중간 버퍼로 그릴 때 두 가지
//   - 텍스처: 재질·uniform·배경이 가진 것을 GPU에 올림(이미 올린 것은 건너뜀)
import * as THREE from 'three';

/** 장면(과 패스 재질)이 쓰는 텍스처 목록(렌더 타깃 텍스처 제외) */
export function collectTextures(root, extraMaterials = []) {
  const out = new Set();
  const take = (v) => {
    if (v?.isTexture && !v.isRenderTargetTexture) out.add(v);
  };
  const fromMaterial = (m) => {
    for (const v of Object.values(m)) take(v);
    for (const u of Object.values(m.uniforms ?? {})) take(u?.value);
  };
  root.traverse((o) => {
    const ms = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
    ms.forEach(fromMaterial);
  });
  extraMaterials.forEach(fromMaterial);
  take(root.background);
  take(root.environment);
  return [...out];
}

/** 컴포저 패스들의 재질(ShaderPass·OutputPass 등) */
export function passMaterials(composer) {
  const out = [];
  for (const p of composer?.passes ?? []) {
    if (p.material?.isMaterial) out.push(p.material);
    else if (p.fsQuad?.material?.isMaterial) out.push(p.fsQuad.material);
  }
  return out;
}

/** 텍스처만 다시 올리기(나중에 받은 사진 등). 돌려주는 값 = 넘긴 텍스처 수 */
export function uploadTextures(renderer, root, extraMaterials = []) {
  const list = collectTextures(root, extraMaterials);
  for (const t of list) renderer.initTexture(t);
  return list.length;
}

/** 전부 미리. 끝나면 { programs, textures, ms } */
export async function prewarm({ renderer, scene, camera, composer }) {
  const t0 = performance.now();
  const before = renderer.info.programs?.length ?? 0;
  const prevTarget = renderer.getRenderTarget();
  const jobs = [];
  const hidden = [];
  scene.traverse((o) => {
    if (!o.visible) {
      hidden.push(o);
      o.visible = true;
    }
  });
  try {
    renderer.setRenderTarget(composer?.readBuffer ?? null); // 본 장면은 중간 버퍼로(색 공간·톤 매핑이 그 기준)
    jobs.push(renderer.compileAsync(scene, camera)); // 재질은 부르는 순간 모음 → 바로 되돌려도 됨
  } finally {
    for (const o of hidden) o.visible = false;
  }
  const mats = passMaterials(composer);
  const quadScene = new THREE.Scene();
  const quadCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quadScene.add(quad);
  for (const target of [null, composer?.readBuffer ?? null]) {
    renderer.setRenderTarget(target);
    for (const m of mats) {
      quad.material = m;
      jobs.push(renderer.compileAsync(quadScene, quadCam));
    }
  }
  renderer.setRenderTarget(prevTarget);
  const textures = uploadTextures(renderer, scene, mats);
  await Promise.all(jobs);
  quad.geometry.dispose();
  return { programs: (renderer.info.programs?.length ?? 0) - before, textures, ms: Math.round(performance.now() - t0) };
}
