// 망원 하늘 HiPS 타일 그리기(#370 시험판, ?hips=1일 때만 main.js가 동적으로 불러옴).
// 받기 순서·번호·방향은 hips.js(순수 계산, 테스트). 여기서는 받아 온 타일을 하늘 구 안쪽에 붙이고 서서히 겹치고 걷는다.
// three.js는 main.js가 쓰는 것만 골라 넘김(여기서 import하면 three가 따로 쪼개져 기본 화면에도 파일 요청이 하나 늘어남)
// 타일은 브라우저 메모리(최근 HIPS.cacheTiles장)와 브라우저 HTTP 캐시에만 — 우리 서버·버킷에 저장하지 않음(unclonable)
import { HIPS, appearBlurBias, blurMapFragment, canRetire, countDrop, createHipsFetchPlan, createPhotoLevel, createTileFetcher, srgbToLinear, tileGrid, tileKey, tilePath, tilesInView, viewTiles, wantCover, zoomFade } from './hips.js';
export { HIPS, clampFadeZoom, drawnStarGains, hipsStarsFromQuery } from './hips.js'; // #377 main.js가 동적으로 함께 받음(기본 화면 묶음에 넣지 않음)
export { PHOTO_STAR, createStarLookup, lookupRadiusArcsec, photoStarCard } from './photo-star.js'; // #391 사진 속 별 묻기(같은 이유로 여기서)

/**
 * @param THREE main.js가 넘기는 three 클래스·상수 묶음(Group·BufferGeometry·BufferAttribute·MeshBasicMaterial·Mesh·Texture·DoubleSide·CustomBlending·MaxEquation·SRGBColorSpace·mapFragment)
 * @param eqToScene 타일을 구울 기준(별과 같은 기준 — 그 뒤로는 group 회전만, main.js updateSky)
 * @param radius 하늘 구 반지름(별보다 조금 바깥, 카메라 far 안)
 * @param gain 최대 밝기(1 = 사진 그대로, ?hipsgain=로 비교)
 */
export function createHipsSky({ THREE, eqToScene, radius, gain = 1, anisotropy = 1, opts = HIPS }) {
  const group = new THREE.Group();
  group.name = 'hips-sky';
  const tiles = new Map(); // key → { key, order, ipix, mesh, mat, opacity, target, lastWanted }
  // 제한 시간·취소·거울 바꾸기·타일별 다음 거울·사진 풀기 실패도 그 거울 실패(hips.js, 테스트)
  const decode = (blob) => createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none' });
  const fetcher = createTileFetcher({ opts, decode });
  const plan = createHipsFetchPlan(opts);
  const photo = createPhotoLevel(opts); // #390 사진 전체 한 덩어리 보이기
  let want = [], wantOrder = 0, tick = 0, ready = 0, fade = 1, order = null; // order = 지난 단계(#396 pickOrder 버팀)
  let hold = null; // #396 검토 2/2: 타일 수로 내려갈 새 단계 { order, keys } — 다 겹칠 때까지 받기·겹치기만, 그리는 것은 지난 단계
  const black = { value: srgbToLinear(opts.blackSrgb ?? 0) }; // 모든 타일이 함께 쓰는 검은 기준점(선형)
  const blur = { value: 0 }; // #396 떠오르는 동안 흐림(텍스처 단계 치우침, 모든 타일 함께)
  const st = { requests: 0, loaded: 0, failed: 0, bytes: 0, mirror: null, lastServer: null };

  const toScene = (v) => [0, 1, 2].map((r) => eqToScene[r][0] * v[0] + eqToScene[r][1] * v[1] + eqToScene[r][2] * v[2]);

  function buildMesh(order, ipix, texture) {
    const g = tileGrid(order, ipix, order <= 4 ? 16 : 8); // 큰 타일은 더 잘게(구면에 붙게)
    const pos = new Float32Array(g.dirs.length * 3);
    const uv = new Float32Array(g.uvs.length * 2);
    g.dirs.forEach((d, i) => { const s = toScene(d); pos.set([s[0] * radius, s[1] * radius, s[2] * radius], i * 3); });
    g.uvs.forEach((t, i) => uv.set(t, i * 2));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(g.index);
    geo.computeBoundingSphere();
    const mat = new THREE.MeshBasicMaterial({
      map: texture, transparent: true, opacity: 0, side: THREE.DoubleSide,
      // #377 더하기 대신 '더 밝은 쪽'(max): 단계를 바꾸는 동안 옛 타일과 새 타일이 겹친 칸만 두 배로 밝아져 네모로 보이던 것을 없앰.
      // premultipliedAlpha → 색 = 사진 × 불투명도, 검은 바탕은 아래(은하수·별)를 그대로 둠
      blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, premultipliedAlpha: true,
      depthWrite: false, // 깊이 검사는 함(지구·행성·땅 뒤에서는 가려짐)
    });
    // #377 검은 기준점: 건판마다 다른 옅은 바탕(sRGB 0~11)을 조금 빼서 타일 경계가 네모로 비치지 않게
    // #396 흐림: map_fragment의 텍스처 읽기에 단계 치우침(bias)을 더해 떠오르는 동안 흐린 채로(밉맵 — 512 정사각이라 자동 생성)
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uHipsBlack = black;
      sh.uniforms.uHipsBlur = blur;
      const mapFragment = blurMapFragment(THREE.mapFragment) ?? '#include <map_fragment>'; // 문자열이 안 맞으면 흐림 없이(hips.test.js가 봄)
      sh.fragmentShader = `uniform float uHipsBlack;\nuniform float uHipsBlur;\n${sh.fragmentShader}`.replace(
        '#include <map_fragment>',
        `${mapFragment}\n\tdiffuseColor.rgb = max(diffuseColor.rgb - vec3(uHipsBlack), vec3(0.0)) / (1.0 - uHipsBlack);`,
      );
    };
    mat.customProgramCacheKey = () => 'hips-black-blur';
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = -2; // 하늘 바로 위, 별 점(-1)보다 먼저
    return { mesh, mat };
  }

  async function load(order, ipix) {
    const key = tileKey(order, ipix);
    st.requests += 1;
    const got = await fetcher.fetch(key, tilePath(order, ipix));
    if (!got) { st.failed += 1; return; } // 다음 거울에서 다시(fetcher), 다 실패하면 조용히 지금 하늘 그대로
    const tex = new THREE.Texture(got.image);
    tex.flipY = false; // 이미 뒤집어 둠(main.js loadPanorama와 같음) → 사진 위쪽이 v = 1
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = anisotropy;
    tex.needsUpdate = true;
    const { mesh, mat } = buildMesh(order, ipix, tex);
    group.add(mesh);
    tiles.set(key, { key, order, ipix, mesh, mat, opacity: 0, target: 0, lastWanted: tick });
    st.loaded += 1;
    st.bytes += got.blob.size;
    st.lastServer = got.mirror.name;
  }

  function evict() {
    if (tiles.size <= opts.cacheTiles) return;
    const idle = [...tiles.values()].filter((t) => t.target === 0 && t.opacity === 0).sort((a, b) => a.lastWanted - b.lastWanted);
    for (const t of idle.slice(0, tiles.size - opts.cacheTiles)) {
      group.remove(t.mesh);
      t.mesh.geometry.dispose();
      t.mat.map?.image?.close?.();
      t.mat.map?.dispose();
      t.mat.dispose();
      tiles.delete(t.key);
    }
  }

  return {
    group,
    credit: { text: opts.credit, license: opts.license, staged: opts.staged },
    /**
     * 매 프레임. on = 망원 구간이고 켤 때, viewEq·upEq = 시선·화면 위쪽의 적도 단위 벡터, fovDeg = 세로 시야,
     * aspect = 가로/세로, screenPx = 그리는 판 세로 픽셀, moving = 시점을 움직이는 중, dim = 이음매 흐림(0~1),
     * zoom = 배율(넓게 볼 때 시야 ÷ 시야, #390 Q182 옅어짐), aheadFovDeg = 확대·축소 중이면 도착할 세로 시야(#390 미리 받기, 아니면 null)
     */
    update(dt, { on, viewEq, upEq, fovDeg, aspect, screenPx, moving = false, dim = 0, zoom = 1, aheadFovDeg = null }) {
      tick += 1;
      fade = zoomFade(zoom, opts);
      const live = !!(on && fetcher.mirror && fade > 0); // ×fadeZoomTo 넘으면 사진이 안 보이므로 받지도 않음
      if (live) {
        // #396 단계가 바뀌는 배율 근처에서 오가지 않게·타일 수 상한을 넘으면 한 단계 넓게(가장자리를 잘라 비우지 않음)
        const next = viewTiles(order, { viewEq, upEq, fovDeg, aspect, screenPx }, opts);
        // #396 검토 2/2: 멈춘 채 하늘이 돌아 타일 수 상한을 넘어 내려갈 때, 사진이 보이는 중이면 새 단계 타일이 다 겹칠(또는
        // 모든 거울에서 실패할) 때까지 지난 단계를 자르지 않고 그대로 그림 → 덮인 몫이 0으로 떨어져 바로 숨었다 8초 뒤 뜨지 않게
        const done = (k) => tiles.get(k)?.opacity >= 1 || fetcher.exhausted(k);
        if (photo.shown && countDrop(order, next.order, fovDeg, screenPx, opts) && !next.keys.every(done)) {
          hold = next;
          want = tilesInView(viewEq, fovDeg, aspect, order, { ...opts, maxTiles: Infinity }, upEq).map((p) => tileKey(order, p));
        } else {
          hold = null;
          ({ order, keys: want } = next);
        }
        wantOrder = order;
      } else {
        want = [];
        order = null;
        hold = null;
      }
      // #390 확대·축소하는 동안 도착할 시야의 타일(도착 배율에서도 사진이 보일 때만)
      let ahead = null;
      if (fetcher.mirror && aheadFovDeg > 0 && zoomFade((zoom * fovDeg) / aheadFovDeg, opts) > 0) {
        // #396 검토 1/2: 그리는 쪽의 지난 단계를 넘겨 같은 버팀으로(버티는 동안 좁은 단계를 헛받지 않게)
        ahead = viewTiles(order, { viewEq, upEq, fovDeg: aheadFovDeg, aspect, screenPx }, opts).keys;
      }
      const wantSet = new Set(want), aheadSet = new Set(ahead ?? []), holdSet = new Set(hold?.keys ?? []);
      for (const key of plan.tick(dt, hold ? [...hold.keys, ...want] : want, { moving, inFlight: fetcher.inFlight, has: (k) => tiles.has(k) || fetcher.blocked(k), aheadKeys: ahead })) {
        const [o, p] = key.split('/').map(Number);
        load(o, p);
      }
      // #377 옛 타일은 그 자리를 덮을 원하는 타일이 다 겹쳐진 뒤에만 걷음(받는 중·실패한 칸은 옛 타일·캐시의 다른 단계로 메움).
      // #390 걷지 않고 남기는 것은 이미 보이던 타일만(미리 받은 타일은 원하는 때가 되어야 겹침).
      // 사진 전체가 안 보일 때(photo 0)는 타일 겹치기·걷기를 바로(보이지 않으니) → 떠오를 때는 모두 다 겹친 상태로 함께
      const wantFull = want.map((k) => { const t = tiles.get(k); const [o, p] = k.split('/').map(Number); return { order: o, ipix: p, full: !!t && t.opacity >= 1 }; });
      const instant = photo.level <= 0;
      for (const t of tiles.values()) {
        if (wantSet.has(t.key) || holdSet.has(t.key)) { t.target = 1; t.lastWanted = tick; } else t.target = live && t.opacity > 0 && !canRetire(t, wantFull) ? 1 : 0;
        if (aheadSet.has(t.key)) t.lastWanted = tick;
        const step = instant ? 1 : dt / opts.fadeSec;
        t.opacity = t.target > t.opacity ? Math.min(t.target, t.opacity + step) : Math.max(t.target, t.opacity - step);
      }
      ready = wantCover(want, (k) => tiles.get(k)?.opacity >= 1, opts);
      const all = photo.step(dt, { on: live, ready, order: live ? wantOrder : null }) * fade * gain * (1 - dim);
      blur.value = appearBlurBias(photo.level, opts); // #396 떠오를수록 또렷해짐(옅어질 때는 거꾸로 흐려지며)
      for (const t of tiles.values()) {
        // 부드럽게 시작·끝(smoothstep) — 갑작스러운 변화 없이
        const s = t.opacity * t.opacity * (3 - 2 * t.opacity);
        t.mat.opacity = s * all;
        t.mesh.visible = t.mat.opacity > 0.002;
      }
      evict();
      st.mirror = fetcher.mirror?.name ?? null;
    },
    /** 지금 보이는(조금이라도) 타일이 있는지 — 출처 줄을 쓰고 지울 때 */
    showing: () => [...tiles.values()].some((t) => t.mesh.visible),
    /** #377 타일 하나가 지금 보이는 정도 0~1(이음매 흐림 반영, 없으면 undefined) — 별 자리마다 사진 덮임(hips.js coverAt) */
    opacityOf: (key) => { const t = tiles.get(key); return t && gain > 0 ? t.mat.opacity / gain : undefined; },
    stats: () => ({
      order: wantOrder, hold: hold?.order ?? null, want: want.length, shown: [...tiles.values()].filter((t) => t.mesh.visible).length, cached: tiles.size,
      // #377 shown은 옛 단계 타일도 셈 → 원하는 타일 중 다 겹친 수·아직 없는 타일을 따로(측정 대본이 '다 왔다'를 이것으로 판단)
      wantFull: want.filter((k) => tiles.get(k)?.opacity >= 1).length,
      // #390 사진 전체 보이기(0~1, 배율 옅어짐 전)·원하는 타일 덮인 몫·배율 옅어짐 배율
      photo: +photo.level.toFixed(3), ready: +ready.toFixed(3), zoomFade: +fade.toFixed(3), blur: +blur.value.toFixed(2),
      missing: want.filter((k) => !tiles.has(k)).slice(0, 8),
      partial: want.filter((k) => tiles.has(k) && tiles.get(k).opacity < 1).slice(0, 4).map((k) => { const t = tiles.get(k); return `${k} ${t.opacity.toFixed(3)}→${t.target}`; }),
      loading: fetcher.inFlight, ...st, kb: Math.round(st.bytes / 1024),
    }),
  };
}
