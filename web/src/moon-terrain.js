// 돔 바깥 실제 달 지형(#42): 고요의 바다 아폴로 11 착륙지 LROC 높이 + 정사영상. 배치는 연출(moon-terrain-geo.js).
// 멀수록 가볍게: 격자 간격이 관측자 쪽에서 촘촘하고 멀수록 성김(lodAxis), 사진은 밉맵. 화질 '낮음'은 격자·사진을 줄임.
// 색은 돔 안 땅과 같은 달 표면 질감(regolith.js)을 나눠 써서 돔 가장자리에 이음새가 없다.
// 불러오기 전에는 평평한 회색 판(사진 평균 밝기)으로 먼저 그려 돔 바깥이 비어 보이지 않게 한다.
import * as THREE from 'three';
import {
  BOUNDS,
  TERRAIN_DETAIL,
  decodeHeights,
  lodAxis,
  sampleHeight,
  terrainY,
} from './moon-terrain-geo.js';

const BASE_URL = '/terrain/';

function buildGeometry(detail) {
  const xs = lodAxis(detail.nx, detail.power, true).map((t) => BOUNDS.xMin + t * (BOUNDS.xMax - BOUNDS.xMin));
  const zs = lodAxis(detail.nz, detail.power).map((t) => BOUNDS.zNear + t * (BOUNDS.zFar - BOUNDS.zNear));
  const nx = xs.length, nz = zs.length;
  const pos = new Float32Array(nx * nz * 3);
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      pos[k * 3] = xs[i];
      pos[k * 3 + 1] = terrainY(xs[i], zs[j]);
      pos[k * 3 + 2] = zs[j];
    }
  }
  const idx = [];
  for (let j = 0; j < nz - 1; j++) {
    for (let i = 0; i < nx - 1; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      idx.push(a, c, b, b, c, d); // x→오른쪽, z→뒤: 위에서 볼 때 반시계가 되게(법선 +y)
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}

/**
 * 돔 바깥 실제 지형 만들기. detail: 'low' | 'high'. renderer는 텍스처 비등방 필터 값을 읽는 데만 씀.
 * regolith: regolith-material.js createRegolith() — 돔 땅(sea.js)과 같은 것을 넘겨야 색이 이어진다
 * shareMap: false면 받은 사진을 regolith에 바로 넣지 않고 map()으로만 내줌(#167 후속: 화질을 바꿀 때 뒤에서 만들고
 *   크로스페이드가 끝난 뒤에 넣음 — quality-swap.js)
 * @returns {{ mesh: THREE.Mesh, ready: Promise<void>, stats: () => object, map: () => THREE.Texture|null, dispose: () => void }}
 */
export function createMoonTerrain({ renderer, regolith, detail = 'high', shareMap = true } = {}) {
  const d = TERRAIN_DETAIL[detail] ?? TERRAIN_DETAIL.high;
  const geo = buildGeometry(d);
  // 정사영상에는 촬영 때 그림자가 구워져 있다(해가 서쪽에서). 배치를 그 방향이 장면의 해 쪽이 되게 했고,
  // 거칠기 1의 확산 조명이 같은 쪽에서 비추므로 그늘이 두 겹으로 어긋나지 않는다.
  const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  regolith.apply(mat); // 색 = 사진(장면 위치로 찾음). 재질 색은 배율 1
  const mesh = new THREE.Mesh(geo, mat);
  mesh.name = 'moon-terrain';
  const state = { loaded: false, error: null, heights: null, detail: d === TERRAIN_DETAIL.low ? 'low' : 'high', ortho: d.ortho, vertices: geo.attributes.position.count };
  let map = null;

  async function load() {
    const meta = await (await fetch(`${BASE_URL}a11_terrain.json`)).json();
    const buf = await (await fetch(`${BASE_URL}${meta.height.file}`)).arrayBuffer();
    const grid = {
      data: decodeHeights(new Uint16Array(buf), meta.height.minM, meta.height.maxM),
      cols: meta.height.cols,
      rows: meta.height.rows,
      stepM: meta.height.stepM,
    };
    const tex = await new THREE.TextureLoader().loadAsync(`${BASE_URL}${d.ortho}`);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.min(8, renderer?.capabilities?.getMaxAnisotropy?.() ?? 1); // 비스듬히 보는 먼 땅이 뭉개지지 않게
    const p = geo.attributes.position;
    const at = (u, v) => sampleHeight(grid, u, v);
    for (let i = 0; i < p.count; i++) p.setY(i, terrainY(p.getX(i), p.getZ(i), at));
    p.needsUpdate = true;
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    map = tex;
    if (shareMap) regolith.setMap(tex); // 돔 땅도 같은 순간에 사진으로 바뀜
    state.loaded = true;
    state.heights = [meta.height.cols, meta.height.rows];
  }
  const ready = load().catch((e) => {
    state.error = String(e); // 못 불러오면 평평한 회색 판 그대로(화면은 계속 돈다)
  });
  /** 장면에서 뺀 뒤 그래픽 메모리 비우기. 사진은 지금 regolith가 쓰고 있지 않을 때만(바꿔치기 쪽이 정함) */
  function dispose({ keepMap = false } = {}) {
    geo.dispose();
    mat.dispose();
    if (!keepMap) map?.dispose();
  }
  return { mesh, ready, stats: () => ({ ...state }), map: () => map, dispose };
}
