// 지구: 히마와리 사진을 붙인 원판(빌보드). 사진 안에 원근·낮밤 경계가 이미 있으므로 구에 감싸지 않는다.
// 화질(결정 009): 2d(작음)를 먼저 보이고 4d(2200px)로 바꾼다(먼저 흐리게 곧 선명하게).
// 확대해서 지구가 4d보다 크게 보이면 8d(4400px) 타일 중 화면에 보이는 것만 불러 덮는다.
import * as THREE from 'three';
import { tileRect } from './tiles.js';

const TILE_Z = 0.5; // 타일을 원판보다 카메라 쪽으로 살짝 띄움(깊이 겹침 방지). 거리 1000에서 0.05% 차이
const SHOW_8D_ABOVE = 0.9; // 지구 지름이 4d 픽셀 수(2200)의 90%보다 크게 보이면 8d 타일
const HIDE_8D_BELOW = 0.7; // 이보다 작아지면 숨김 (사이 구간은 그대로: 깜빡임 방지)
/** 겹쳐 바뀌는 시간(초, 결정 008 느긋하게). tile: 8d 조각이 켜지고 꺼짐(#41: 0.5 → 1.5), full: 2d → 4d 바꿔치기(#167 후속, 사람 요청 1~2초) */
export const EARTH_FADE = { tile: 1.5, full: 1.5 };
const FADE_SEC = EARTH_FADE.tile;
const FULL_FADE_SEC = EARTH_FADE.full;
const MAX_LOADING = 6;
const DISPOSE_AFTER_SEC = 10;

export function createEarth({ radius, sample, anisotropy, fullAfter = Promise.resolve() }) {
  const group = new THREE.Group();
  const loader = new THREE.TextureLoader();
  const f = sample.diskFraction; // 사진 너비 대비 원판 지름
  const imageSide = (2 * radius) / f; // 사진 한 장(정사각형) 전체가 차지하는 크기

  // ── 기본 원판 ──
  const geo = new THREE.CircleGeometry(radius, 192);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    // 원 가장자리가 사진 속 원판 가장자리에 오도록 UV를 가운데 기준으로 줄인다
    uv.setXY(i, 0.5 + (uv.getX(i) - 0.5) * f, 0.5 + (uv.getY(i) - 0.5) * f);
  }
  const baseMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
  const base = new THREE.Mesh(geo, baseMat);
  group.add(base);

  const prep = (t) => {
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = anisotropy;
    return t;
  };
  let baseResolution = 0;
  loader.load(sample.preview.url, (t) => {
    if (baseResolution > 0) return t.dispose(); // 4d가 먼저 왔으면 버림
    baseMat.map = prep(t);
    baseMat.needsUpdate = true;
    baseResolution = sample.preview.px;
  });
  // 캐시 최신 사진(#79)은 1100px 한 장뿐: full·tiles가 null이면 4d·8d 없이 그 한 장(확대하면 덜 선명)
  // 4d는 첫 화면(2d + 흐린 은하수)이 뜬 뒤에(#99 ④). fullAfter가 없으면 바로
  // #167 후속: 4d는 2d 위에 같은 원판을 겹쳐 FULL_FADE_SEC초에 걸쳐 진하게 → 다 덮으면 바탕으로 넘기고 겹친 판을 버림(툭 선명해지지 않게)
  let fullFade = null;
  if (sample.full) {
    fullAfter.then(() => loader.load(sample.full.url, (t) => {
      prep(t);
      baseResolution = sample.full.px;
      if (!baseMat.map) {
        baseMat.map = t; // 2d가 아직 없으면 겹칠 것도 없음
        baseMat.needsUpdate = true;
        return;
      }
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: t, transparent: true, opacity: 0, depthWrite: false }));
      mesh.position.z = TILE_Z / 2; // 원판과 8d 타일 사이
      mesh.renderOrder = 1; // 8d 타일과 같은 차례(오로라·밤 그림자와의 순서도 같게)
      group.add(mesh);
      fullFade = { mesh, t: 0 };
    }));
  }
  function stepFullFade(dt) {
    if (!fullFade) return;
    fullFade.t = Math.min(1, fullFade.t + dt / FULL_FADE_SEC);
    fullFade.mesh.material.opacity = fullFade.t;
    if (fullFade.t < 1) return;
    const old = baseMat.map;
    baseMat.map = fullFade.mesh.material.map;
    baseMat.needsUpdate = true;
    if (old && old !== baseMat.map) old.dispose();
    group.remove(fullFade.mesh);
    fullFade.mesh.material.dispose(); // 원판 모양(geo)은 바탕과 같이 쓰므로 그대로
    fullFade = null;
  }

  // ── 8d 타일 ──
  const n = sample.tiles?.grid ?? 0;
  const tiles = [];
  for (let x = 0; x < n; x++) {
    for (let y = 0; y < n; y++) {
      const r = tileRect(x, y, n, imageSide);
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uMap: { value: null },
          uOpacity: { value: 0 },
          uCenter: { value: new THREE.Vector2(r.cx, r.cy) },
          uRadius: { value: radius },
        },
        vertexShader: /* glsl */ `
          varying vec2 vUv;
          varying vec2 vLocal;
          uniform vec2 uCenter;
          void main() {
            vUv = uv;
            vLocal = position.xy + uCenter;   // 원판 중심 기준 좌표
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }`,
        fragmentShader: /* glsl */ `
          uniform sampler2D uMap;
          uniform float uOpacity;
          uniform float uRadius;
          varying vec2 vUv;
          varying vec2 vLocal;
          void main() {
            if (length(vLocal) > uRadius) discard;  // 원판 밖(우주의 검은 부분)은 그리지 않음
            gl_FragColor = vec4(texture2D(uMap, vUv).rgb, uOpacity);
          }`,
        transparent: true,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(r.size, r.size), mat);
      mesh.position.set(r.cx, r.cy, TILE_Z);
      mesh.visible = false;
      mesh.renderOrder = 1;
      group.add(mesh);
      tiles.push({ x, y, mesh, mat, state: 'empty', fade: 0, unusedFor: 0, onScreen: false });
    }
  }

  let active = false;
  let loading = 0;
  let checkTimer = 0;
  const corner = new THREE.Vector3();

  function isOnScreen(tile, camera) {
    // 타일 네 모서리를 화면 좌표(NDC)로 투영해 화면 사각형과 겹치는지 본다
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    const h = tile.mesh.geometry.parameters.width / 2;
    for (const [sx, sy] of [[-h, -h], [h, -h], [-h, h], [h, h]]) {
      corner.set(sx, sy, 0);
      tile.mesh.localToWorld(corner).project(camera);
      if (corner.z > 1) return false; // 카메라 뒤
      minX = Math.min(minX, corner.x); maxX = Math.max(maxX, corner.x);
      minY = Math.min(minY, corner.y); maxY = Math.max(maxY, corner.y);
    }
    return maxX > -1.05 && minX < 1.05 && maxY > -1.05 && minY < 1.05;
  }

  function load(tile) {
    tile.state = 'loading';
    loading++;
    loader.load(
      sample.tiles.url(tile.x, tile.y),
      (t) => {
        loading--;
        prep(t);
        t.generateMipmaps = true;
        tile.mat.uniforms.uMap.value = t;
        tile.state = 'ready';
        tile.fade = 0;
        tile.onScreen = true; // 화면에 보여서 불렀으므로. 다음 검사(0.25초마다)에서 다시 확인
      },
      undefined,
      () => {
        loading--;
        tile.state = 'error';
      },
    );
  }

  /** 매 프레임: 지구가 화면에서 몇 픽셀로 보이는지에 따라 8d 타일을 켜고 끈다 */
  function update(camera, drawingBufferHeight, earthAngleDeg, dt) {
    stepFullFade(dt);
    const earthPx = (earthAngleDeg / camera.fov) * drawingBufferHeight;
    if (n > 0) {
      if (!active && baseResolution > 0 && earthPx > sample.full.px * SHOW_8D_ABOVE) active = true;
      if (active && earthPx < sample.full.px * HIDE_8D_BELOW) active = false;
    }

    checkTimer -= dt;
    const recheck = checkTimer <= 0;
    if (recheck) checkTimer = 0.25;

    for (const tile of tiles) {
      if (active && recheck && tile.state === 'empty' && loading < MAX_LOADING && isOnScreen(tile, camera)) load(tile);
      if (tile.state !== 'ready') continue;
      if (recheck) tile.onScreen = isOnScreen(tile, camera);
      const target = active ? 1 : 0;
      tile.fade += Math.sign(target - tile.fade) * Math.min(Math.abs(target - tile.fade), dt / FADE_SEC);
      tile.mat.uniforms.uOpacity.value = tile.fade;
      tile.mesh.visible = tile.fade > 0;
      // 실제로 화면에 안 보인 지 오래되면(축소해서 꺼졌거나, 확대한 채 다른 곳을 봄) 그래픽 메모리에서 내림.
      // mesh.visible은 '그릴 대상'일 뿐 화면 안이라는 뜻이 아니라서 따로 화면 검사 결과를 쓴다
      const used = tile.mesh.visible && tile.onScreen;
      tile.unusedFor = used ? 0 : tile.unusedFor + dt;
      if (tile.unusedFor > DISPOSE_AFTER_SEC) {
        tile.mat.uniforms.uMap.value.dispose();
        tile.mat.uniforms.uMap.value = null;
        tile.state = 'empty';
        tile.unusedFor = 0;
        tile.fade = 0;
        tile.mesh.visible = false;
      }
    }
  }

  function stats() {
    const loaded = tiles.filter((t) => t.state === 'ready').length;
    return { active, loaded, loading, baseResolution, earthTiles: tiles.length };
  }

  return { group, update, stats };
}
