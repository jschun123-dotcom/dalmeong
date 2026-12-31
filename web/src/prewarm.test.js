// 미리 준비(#170 ②③): 숨은 물체·꺼진 패스까지 컴파일, 텍스처 올림, 숨김·렌더 타깃은 원래대로
import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { collectTextures, passMaterials, prewarm } from './prewarm.js';

function fakeRenderer() {
  let target = null;
  const calls = [];
  return {
    calls,
    info: { programs: [] },
    getRenderTarget: () => target,
    setRenderTarget: (t) => { target = t; },
    compileAsync(scene, camera) {
      const seen = [];
      scene.traverseVisible((o) => { if (o.material) seen.push(o.material); });
      calls.push({ kind: 'compile', target, materials: seen });
      return Promise.resolve();
    },
    initTexture(t) { calls.push({ kind: 'texture', t }); },
  };
}

describe('collectTextures·passMaterials', () => {
  it('재질 속성·uniform·배경 텍스처를 한 번씩, 렌더 타깃 텍스처는 뺌', () => {
    const scene = new THREE.Scene();
    const a = new THREE.Texture();
    const b = new THREE.Texture();
    const rt = new THREE.WebGLRenderTarget(4, 4);
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: a })));
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.ShaderMaterial({ uniforms: { t: { value: b }, r: { value: rt.texture }, n: { value: 1 } } })));
    scene.add(new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: a })));
    const bg = new THREE.CubeTexture();
    scene.background = bg;
    expect(new Set(collectTextures(scene))).toEqual(new Set([a, b, bg]));
  });
  it('패스 재질: material 또는 fsQuad.material', () => {
    const m1 = new THREE.ShaderMaterial();
    const m2 = new THREE.ShaderMaterial();
    expect(passMaterials({ passes: [{ material: m1 }, { fsQuad: { material: m2 } }, {}] })).toEqual([m1, m2]);
  });
});

describe('prewarm', () => {
  it('숨은 물체도 컴파일(중간 버퍼 기준), 꺼진 패스는 화면·중간 버퍼 두 가지, 끝나면 숨김·렌더 타깃 원래대로', async () => {
    const r = fakeRenderer();
    const scene = new THREE.Scene();
    const shown = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial());
    const group = new THREE.Group();
    group.visible = false;
    const inner = new THREE.Mesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial({ map: new THREE.Texture() }));
    group.add(inner);
    scene.add(shown, group);
    const readBuffer = new THREE.WebGLRenderTarget(4, 4);
    const passMat = new THREE.ShaderMaterial();
    const composer = { readBuffer, passes: [{ material: passMat, enabled: false }] };
    const before = new THREE.WebGLRenderTarget(2, 2);
    r.setRenderTarget(before);
    await prewarm({ renderer: r, scene, camera: new THREE.PerspectiveCamera(), composer });
    const compiles = r.calls.filter((c) => c.kind === 'compile');
    expect(compiles[0].target).toBe(readBuffer);
    expect(compiles[0].materials).toEqual(expect.arrayContaining([shown.material, inner.material]));
    const passTargets = compiles.filter((c) => c.materials.includes(passMat)).map((c) => c.target);
    expect(passTargets).toEqual([null, readBuffer]);
    expect(group.visible).toBe(false);
    expect(inner.visible).toBe(true);
    expect(r.getRenderTarget()).toBe(before);
    expect(r.calls.some((c) => c.kind === 'texture' && c.t === inner.material.map)).toBe(true);
  });
});
