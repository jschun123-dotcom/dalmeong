// 3인칭 바이저에 실제 앞 풍경 반사(#70 ④): 내 헬멧 자리에 낮은 해상도 큐브 카메라를 두고, 가끔(기본 3초마다) 다시 찍는다.
// 한 번에 6면을 다 그리면 그 프레임만 무거워 끊기므로(저사양 기준, 결정 009·Q43) 한 프레임에 한 면씩 나눠 그린다.
// 그리는 동안: 내 우주복은 숨기고(헬멧 안이 비치지 않게), 바다 반사(Reflector)는 새로 그리지 않고 지난 반사 그림을 쓴다(비용).
// 이 큐브를 내 바이저와 다른 사람 바이저가 함께 쓴다(가까이 모여 있으므로 같은 풍경으로 근사). LED 표정은 그 위에 더하기 합성.
// 설정 '바이저 반사': 끔(예전처럼 하늘만) / 낮음(기본) / 높음. 1인칭에서는 같은 큐브를 바이저 안쪽 반사(등 뒤 풍경)로 씀(helmet-view.js).
// 1인칭에서는 내 우주복이 숨겨져 있어 큐브 안에 헬멧 안이 찍히지 않음.
import { settingsStorage } from './settings-store.js'; // #169 내 설정 기억하기
import * as THREE from 'three';

export const VISOR_QUALITY = {
  off: null,
  low: { size: 64, intervalSec: 3 },
  high: { size: 128, intervalSec: 1 },
};
export const VISOR_LABELS = { off: '끔 (하늘만)', low: '낮음 (기본)', high: '높음' };
export const VISOR_DEFAULT = 'low';
const KEY = 'dalmeong.visorReflect';
const FACES = 6;

export function loadVisorMode(storage) {
  try {
    const v = storage?.getItem(KEY);
    return Object.hasOwn(VISOR_QUALITY, v) ? v : VISOR_DEFAULT;
  } catch {
    return VISOR_DEFAULT;
  }
}
export function saveVisorMode(storage, mode) {
  try {
    storage?.setItem(KEY, mode);
  } catch {
    /* 저장 못 하면 이번만 */
  }
}

export function createRefreshState() {
  return { face: -1, lastDone: -Infinity }; // face −1 = 쉬는 중
}

/**
 * 이번 프레임에 그릴 면(0~5) 또는 −1(안 그림). 쉬다가 간격이 지나면 0번부터 한 프레임에 한 면씩, 6면을 다 그리면 다시 쉼.
 * 처음에는 바로 시작. 반환 값이 5면 이번에 한 바퀴가 끝남(그때 반사 그림을 새로 고침)
 */
export function nextFace(state, nowSec, intervalSec) {
  if (state.face < 0) {
    if (nowSec - state.lastDone < intervalSec) return -1;
    state.face = 0;
  }
  const f = state.face;
  state.face = f + 1;
  if (state.face >= FACES) {
    state.face = -1;
    state.lastDone = nowSec;
  }
  return f;
}

/**
 * 브라우저 전용. update(nowSec, head, hide)를 그리기 루프에서 부른다(head = 내 헬멧 중심, hide = 그릴 때 숨길 물체).
 * envMap: 지금 쓸 반사 그림(끔이거나 아직 한 바퀴를 못 그렸으면 null → 부르는 쪽이 하늘 큐브맵을 씀)
 */
export function createVisorReflection({ renderer, scene, far = 8000 }) {
  let mode = VISOR_DEFAULT;
  let rt = null;
  let cubeCam = null;
  let ready = false;
  let state = createRefreshState();
  let reflectors = null;

  function build(plan) {
    rt?.dispose();
    if (cubeCam) scene.remove(cubeCam);
    rt = new THREE.WebGLCubeRenderTarget(plan.size, { type: THREE.HalfFloatType, generateMipmaps: false });
    cubeCam = new THREE.CubeCamera(0.3, far, rt);
    scene.add(cubeCam);
    ready = false;
    state = createRefreshState();
  }

  function findReflectors() {
    reflectors = [];
    scene.traverse((o) => { if (o.isReflector) reflectors.push(o); });
  }

  function renderFace(i) {
    if (cubeCam.coordinateSystem !== renderer.coordinateSystem) {
      cubeCam.coordinateSystem = renderer.coordinateSystem;
      cubeCam.updateCoordinateSystem();
    }
    const cam = cubeCam.children[i];
    const prevTarget = renderer.getRenderTarget();
    const prevFace = renderer.getActiveCubeFace();
    const prevMip = renderer.getActiveMipmapLevel();
    const prevXr = renderer.xr.enabled;
    renderer.xr.enabled = false;
    renderer.setRenderTarget(rt, i);
    renderer.render(scene, cam);
    renderer.setRenderTarget(prevTarget, prevFace, prevMip);
    renderer.xr.enabled = prevXr;
  }

  return {
    setMode(m) {
      mode = Object.hasOwn(VISOR_QUALITY, m) ? m : VISOR_DEFAULT;
      const plan = VISOR_QUALITY[mode];
      if (!plan) {
        rt?.dispose();
        if (cubeCam) scene.remove(cubeCam);
        rt = null;
        cubeCam = null;
        ready = false;
        return;
      }
      build(plan);
    },
    get mode() {
      return mode;
    },
    get envMap() {
      return ready ? rt.texture : null;
    },
    update(nowSec, head, hide = []) {
      const plan = VISOR_QUALITY[mode];
      if (!plan || !cubeCam) return;
      const face = nextFace(state, nowSec, plan.intervalSec);
      if (face < 0) return;
      if (!reflectors) findReflectors();
      cubeCam.position.set(head.x, head.y, head.z);
      cubeCam.updateMatrixWorld(true);
      const shown = hide.map((o) => o.visible);
      hide.forEach((o) => { o.visible = false; });
      const saved = reflectors.map((r) => r.onBeforeRender);
      reflectors.forEach((r) => { r.onBeforeRender = () => {}; }); // 지난 반사 그림 그대로
      try {
        renderFace(face);
      } finally {
        reflectors.forEach((r, k) => { r.onBeforeRender = saved[k]; });
        hide.forEach((o, k) => { o.visible = shown[k]; });
      }
      if (face === FACES - 1) {
        rt.texture.needsPMREMUpdate = true; // 거친 금속 반사용 흐림(PMREM)을 이때만 다시 만듦
        ready = true;
      }
    },
  };
}

/** 설정에 '바이저 반사' 고르기를 붙인다 */
export function mountVisorSetting(reflection) {
  const storage = settingsStorage();
  const label = document.createElement('label');
  label.htmlFor = 'visor-reflect';
  label.append('바이저 반사 (주변 풍경)'); // 3인칭 바깥 반사와 1인칭 안쪽 반사(helmet-view.js)가 같은 큐브를 씀
  const select = Object.assign(document.createElement('select'), { id: 'visor-reflect' });
  for (const [k, v] of Object.entries(VISOR_LABELS)) select.append(new Option(v, k));
  select.value = loadVisorMode(storage);
  reflection.setMode(select.value);
  select.addEventListener('change', () => {
    reflection.setMode(select.value);
    saveVisorMode(storage, select.value);
  });
  label.append(select);
  const anchor = document.getElementById('frame-cap')?.closest('label');
  if (anchor) anchor.after(label);
  else document.getElementById('settings')?.append(label);
}
