// 태양 '불멍' (#12, 결정 011·012·015): SDO AIA 193Å 실제 사진 타임랩스. 사진·촬영 시각·크기(약 0.54°)는 실제,
// 하늘에서의 자리: 하나의 시계(결정 017 Q91)의 시각에 따라 하늘을 천천히 돈다. 하루 중 자리(시각)는 실제, 높이(적위)만
// 연출이라 대부분 지평선 위(day-night.js). 방향은 main.js가 매 프레임 넘긴다.
// - 방향·크기·태양 북극 방향은 sun-geo.js, 재생(최근 7일 → 지금, 결정 016)은 timelapse.js의 태양 시계 (둘 다 순수 함수, 테스트 있음)
// - 크기를 키우지 않는다. 크게 보려면 1인칭 망원(휠 계속 확대)
// - 빛 번짐(블룸)과 눈부심 후광은 연출 (출처 패널 '연출'에 표시)
// DOM(설정·출처·캡션)은 이 파일이 직접 붙인다. index.html·main.js를 덜 건드리려고.
import * as THREE from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { diskSizeForAngle } from './geometry.js';
import { elevationDeg, sunAngularDiameterDeg, sunPAngleDeg, sunUpAt } from './sun-geo.js';
import { mulMatVec } from './sky.js';
import { loadImageTexture } from './image-texture.js';
import { LAPSE, blendAt, recentFrames, secPerHourFromQuery, sortFrames, spanHours } from './timelapse.js';
import { FLARE, FLARE_URL, createLabelState, flareAt, flareText, holdMsFor, parseFlares, shownTime, stepLabel } from './flares.js';
import { framesToFetch, pairReady } from './frame-cache.js';
import { SUN_RECENT_URL, parseSunRecent, shownTakenIso } from './sun-list.js';
import { SUN_NEAR_MARGIN_DEG, sunNearView } from './load-order.js';
import { SUN_ROTATION, SUN_ROTATION_GLSL, rotationTimes } from './sun-rotation.js';
import { SUN_GLINT, sunGlow } from './sun-glare.js';
import { LIVE, createLiveFeed, createLivePlayer, liveStatus } from './sun-live.js';
import { SUN304, createSun304Cache, flareGlowAt, flareGlowFromQuery, parseSun304, step304, use304, want304 } from './sun-304.js';

export const SUN_FRAMES_URL = '/sun/frames.json'; // 저장소 샘플(11/19, 약 11시간, 512px)
const LOOKAHEAD = 3; // 미리 받아 둘 다음 사진 수(하루 10초면 한 장 ≈ 0.4초)

/** 최근 7일 목록(계약 13절, collector 또는 개발 서버 켤 때 받은 것)을 먼저, 없거나 못 쓰면 샘플. { meta, frames, week } 또는 null */
async function loadSunList() {
  const tries = [
    [SUN_RECENT_URL, true, (data) => parseSunRecent(data)],
    [SUN_FRAMES_URL, false, (data) => data],
  ];
  for (const [url, week, parse] of tries) {
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) continue;
      const got = parse(await res.json()); // 없는 파일에 개발 서버가 index.html을 주면 여기서 실패 → 다음
      if (!got) continue;
      const frames = recentFrames(sortFrames(got.frames ?? []), LAPSE.sun.windowHours);
      if (frames.length >= 1) return { meta: got.meta ?? got, frames, week };
    } catch { /* 다음 목록 */ }
  }
  return null;
}
const SUN_DISTANCE = 5000; // 장면 단위(별 6000보다 안쪽). 크기는 각도로 맞춘다
// HDR 밝기 배율. 넓게 볼 때는 블룸 문턱(1)을 크게 넘겨 눈부시게, 확대할수록 낮춰 표면 무늬(극자외선 고리)가 보이게
const SUN_GAIN_WIDE = 5;
const SUN_GAIN_ZOOM = 1.15;
const GLARE_WIDE = 2.1; // 1.6 → 2.1: 눈부심을 조금 더 강하게(사람 요청)
const GLARE_ZOOM = 0.12;
const GLARE_DEG = 14; // 눈부심 후광 전체 폭(연출)
const diskVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
// 두 프레임을 섞고, 사진 아래쪽의 글자(관측 시각)와 네모 테두리는 둥근 가림으로 지운다.
// 망원일 때(rotAmt > 0)만 두 장을 자전 모형으로 보여 줄 시각까지 돌려 겹친다(sun-rotation.js). 넓게 볼 때는 계산하지 않음
const diskFrag = /* glsl */ `
  uniform sampler2D texA;
  uniform sampler2D texB;
  uniform float mixAB;
  uniform float gain;
  uniform float fade;
  uniform float rotAmt;
  uniform float rotMix;
  uniform float dtA;
  uniform float dtB;
  uniform float diskR;
  uniform sampler2D texC;
  uniform sampler2D texD;
  uniform float mixCD;
  uniform float amt304;
  uniform float overlayContrast; // #177 점검: 겹친 사진 대비(?tune=1, 기본 1 = 그대로). 304Å는 늘 1
  varying vec2 vUv;
  ${SUN_ROTATION_GLSL}
  void main() {
    vec3 c = mix(texture2D(texA, vUv).rgb, texture2D(texB, vUv).rgb, mixAB);
    if (rotAmt > 0.0) {
      vec4 a = sunRotSample(texA, vUv, diskR, dtA);
      vec4 b = sunRotSample(texB, vUv, diskR, dtB);
      float wa = (1.0 - rotMix) * a.w, wb = rotMix * b.w; // 한 장에 없던 곳(뒤에서 돌아 나온 곳)은 다른 장으로 채움
      vec3 rot = wa + wb > 1e-3 ? (a.rgb * wa + b.rgb * wb) / (wa + wb) : c;
      c = mix(c, rot, rotAmt);
    }
    if (amt304 > 0.0) {
      vec3 o = mix(texture2D(texC, vUv).rgb, texture2D(texD, vUv).rgb, mixCD);
      o = clamp((o - 0.5) * overlayContrast + 0.5, 0.0, 1.0);
      c = mix(c, o, amt304); // #245 망원 304Å · #177 망원 일렁임
    }
    float r = length(vUv - 0.5);
    float m = 1.0 - smoothstep(0.41, 0.465, r);
    gl_FragColor = vec4(c * gain * m * fade, 1.0);
  }
`;
// 눈부심: 가운데가 밝고 멀어질수록 1/r²에 가깝게 줄어드는 따뜻한 흰 빛 (연출)
const glareFrag = /* glsl */ `
  uniform float strength;
  uniform float diskR;
  varying vec2 vUv;
  void main() {
    float r = length(vUv - 0.5) * 2.0;
    float halo = diskR * diskR / (r * r + diskR * diskR) * 0.9 + exp(-r * 7.0) * 0.08;
    halo *= 1.0 - smoothstep(0.75, 1.0, r);
    gl_FragColor = vec4(vec3(1.0, 0.92, 0.8) * halo * strength, 1.0);
  }
`;

function additive(opts) {
  return new THREE.ShaderMaterial({
    vertexShader: diskVert,
    blending: THREE.AdditiveBlending,
    transparent: true,
    depthWrite: false, // 바닥이 해를 가리는 것은 그대로(depthTest)
    ...opts,
  });
}

function fmtUtc(ms) {
  const d = new Date(ms);
  const p = (x) => String(x).padStart(2, '0');
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} UTC`;
}

/**
 * 장면에 해를 붙인다. 반환한 update(...)를 그리기 고리에서 부른다.
 * eqToScene: 적도 → 장면 회전(main.js의 하늘, 지구 북쪽이 위. 천구 북극 = 자전축 방향),
 * timelapse: timelapse-ui.js의 해 표면 시계(timelapse.sun, 7일. addSpan으로 덮는 시간을 알림)
 */
export function installSun({ scene, camera, composer, eqToScene, timelapse, startAfter = Promise.resolve() }) {
  const group = new THREE.Group();
  group.visible = false;
  scene.add(group);

  // 블룸: 출력(톤 매핑) 바로 앞에. 문턱 1 이상만 번진다(지구 사진·바닥은 거의 안 번짐)
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 1.0, 0.6, SUN_GLINT.bloomThreshold); // 문턱은 바다 반짝임과 같은 값(#202)
  composer.insertPass(bloom, composer.passes.length - 1);

  const diskMat = additive({
    fragmentShader: diskFrag,
    uniforms: {
      texA: { value: null }, texB: { value: null }, mixAB: { value: 0 }, gain: { value: SUN_GAIN_WIDE }, fade: { value: 0 },
      rotAmt: { value: 0 }, rotMix: { value: 0 }, dtA: { value: 0 }, dtB: { value: 0 }, diskR: { value: 0.395 },
      texC: { value: null }, texD: { value: null }, mixCD: { value: 0 }, amt304: { value: 0 }, overlayContrast: { value: 1 },
    },
  });
  const glareMat = additive({ fragmentShader: glareFrag, uniforms: { strength: { value: 0 }, diskR: { value: 0.04 } } });
  const disk = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), diskMat);
  const glare = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), glareMat);
  glare.renderOrder = 1;
  group.add(glare, disk);

  // ── 캡션: 해가 시야에 있을 때만 천천히 나타남. 아래 가운데, '망원 ×N'·바다 이름(bottom 16px)과
  //    입장 직후 마이크 안내(#48, bottom 46px)보다 위 — 왼쪽 위는 오로라 예보(#forecast) 자리라 겹치지 않게(Codex 검토 1896211) ──
  const caption = document.createElement('div');
  caption.id = 'sun-caption';
  caption.setAttribute('aria-live', 'off');
  Object.assign(caption.style, {
    position: 'fixed', left: '50%', bottom: '72px', transform: 'translateX(-50%)', whiteSpace: 'nowrap',
    font: '12px/1.5 system-ui, sans-serif', color: '#e8d6b8',
    opacity: '0', transition: 'opacity 1.5s ease', pointerEvents: 'none', textShadow: '0 0 4px #000',
  });
  document.body.append(caption);

  // ── 실제 플레어 표시(#89): 1인칭 망원으로 해를 볼 때, 타임랩스가 플레어 정점을 지나면 캡션 위에 한 줄 흐리게 ──
  const flareLabel = document.createElement('div');
  flareLabel.id = 'sun-flare';
  flareLabel.setAttribute('aria-hidden', 'true');
  Object.assign(flareLabel.style, {
    position: 'fixed', left: '50%', bottom: '94px', transform: 'translateX(-50%)', whiteSpace: 'nowrap',
    font: '12.5px/1.5 system-ui, sans-serif', color: '#ffd9a0',
    opacity: '0', transition: `opacity ${FLARE.fadeSec}s ease`, pointerEvents: 'none', textShadow: '0 0 4px #000',
  });
  document.body.append(flareLabel);
  const flare = { list: [], label: createLabelState(), shownText: '', shownVisible: false,
    holdMs: holdMsFor(secPerHourFromQuery(window.location.search, LAPSE.sun)) };
  fetch(FLARE_URL, { cache: 'no-cache' })
    .then((r) => (r.ok ? r.json() : []))
    .then((json) => { flare.list = parseFlares(json); })
    .catch(() => { /* 못 받으면 표시 없음(사진 타임랩스는 그대로) */ });

  const state = { frames: [], pair: [], week: false, ready: false, dirScene: new THREE.Vector3(0, 0, 1), shownIdx: -1, captionOn: false, pAngle: 0 };
  let eclipseCover = 0; // #90: 해가 그려진 지구 뒤로 들어간 비율(0~1). 원판은 지구가 가리고, 원판 밖으로 퍼지는 눈부심만 여기서 줄임
  const pole = mulMatVec(eqToScene, [0, 0, 1]); // 천구 북극(자전축)의 장면 방향. 하늘이 돌아도 그대로

  /** 해를 장면 방향 dir에 놓는다. 사진 위쪽 = 그 자리의 하늘 북쪽에서 P만큼(실제 기울기) */
  function place(dir) {
    state.dirScene.set(dir[0], dir[1], dir[2]).normalize();
    group.position.copy(camera.position).addScaledVector(state.dirScene, SUN_DISTANCE);
    group.up.set(...sunUpAt(dir, pole, state.pAngle));
    group.lookAt(camera.position);
  }
  const forward = new THREE.Vector3();
  const toSun = new THREE.Vector3();

  // 사진은 몇 장만 들고 있는다(결정 016): 들고 있는 사진 = framesToFetch, 나머지는 버림(그래픽 메모리도 비움)
  const cache = new Map(); // 번호 → { tex, ready } — tex는 받아진 뒤에야 생김(#170: 그리기 밖에서 풀어 둔 사진, image-texture.js)
  const isReady = (i) => cache.get(i)?.ready === true;
  function hold(want) {
    const keep = new Set(want);
    for (const [i, e] of cache) {
      if (!keep.has(i)) {
        e.tex?.dispose();
        e.dropped = true; // 받는 중이면 도착한 사진을 바로 버림
        cache.delete(i);
      }
    }
    for (const i of keep) {
      if (cache.has(i)) continue;
      const e = { tex: null, ready: false, dropped: false };
      loadImageTexture(state.frames[i].url).then((t) => {
        if (e.dropped) return t.dispose();
        t.colorSpace = THREE.SRGBColorSpace;
        e.tex = t;
        e.ready = true;
      }).catch(() => { /* 못 받은 장은 건너뜀(예전과 같이 ready false로 남음) */ });
      cache.set(i, e);
    }
  }

  // ── #245 망원 304Å(계약 27절): 망원으로 해를 볼 때만 두 장을 받아 193Å 위에 천천히 섞음. 목록이 없으면 193Å 그대로 ──
  // #281: 기본은 꺼 둠(193Å 하나로). ?sun304=1일 때만 목록을 받음
  const on304Opt = use304(window.location.search);
  const loader = new THREE.TextureLoader(); // 304Å는 기본 꺼짐(?sun304=1) — 보통 방법 그대로
  const s304 = {
    store: createSun304Cache({
      load: (url, ok, fail) => {
        const tex = loader.load(url, ok, undefined, fail);
        tex.colorSpace = THREE.SRGBColorSpace;
        return tex;
      },
      dispose: (tex) => tex.dispose(),
    }),
    pair: [], // 지금 보이는 두 장의 주소
    shownT: null, // 지금 보이는 사진의 촬영 시각(자막)
    glowAmt: flareGlowFromQuery(window.location.search),
  };
  // ── #177 망원 해 일렁임(계약 29절): 망원으로 해를 볼 때만 최근 1시간·2분 칸 실제 사진을 받아 빠르게 돌려 겹침(304Å와 같은 자리).
  //    첫 화면·넓게 보기는 받지 않음(평소 무게 그대로). 목록이 없거나 오래됐으면 4일 타임랩스 그대로 ──
  const liveCache = createSun304Cache({
    load: (url, ok, fail) => {
      const tex = loader.load(url, ok, undefined, fail);
      tex.colorSpace = THREE.SRGBColorSpace;
      return tex;
    },
    dispose: (tex) => tex.dispose(),
  });
  const live = { player: createLivePlayer(liveCache) };
  live.feed = createLiveFeed({
    player: live.player,
    fetchJson: async (url) => {
      const res = await fetch(url, { cache: 'no-cache' });
      if (!res.ok) throw new Error(`${url} ${res.status}`);
      return res.json();
    },
  });
  /** 망원 일렁임 한 걸음. 돌려주는 값 = 이 프레임에 겹치기 자리(texC·texD)를 쓰는지(쓰면 304Å는 쉼) */
  function updateLive(dt, want) {
    const u = diskMat.uniforms;
    const r = live.feed.step(dt, want); // 목록 받기(10분마다)·재생 한 걸음 — sun-live.js createLiveFeed
    live.on = r.on;
    u.overlayContrast.value = LIVE.contrast; // ?tune=1 대비(기본 1)
    if (r.show) {
      u.texC.value = liveCache.handle(r.show.a);
      u.texD.value = liveCache.handle(r.show.b);
      u.mixCD.value = r.show.mix;
    }
    if (!r.on && live.player.pair.length === 0) return false; // 쓰지 않음 → 304Å(켰을 때)
    u.amt304.value = step304(u.amt304.value, r.on, dt); // 2.5초에 걸쳐 나타나고 사라짐(실패가 이어지면 4일 타임랩스로)
    if (u.amt304.value === 0 && !r.on) {
      live.player.release(want);
      u.texC.value = null;
      u.texD.value = null;
    }
    return true;
  }
  async function load304() {
    let got = null;
    try {
      const res = await fetch(SUN304.url, { cache: 'no-cache' });
      got = res.ok ? parseSun304(await res.json()) : null;
    } catch { got = null; }
    // 없거나 무효(7일 넘음 포함)면 목록을 비움 → 망원도 2.5초에 걸쳐 193Å로(계약 27절, Codex baec6e2 지적 1)
    s304.store.setList(got ? recentFrames(sortFrames(got.frames), LAPSE.sun.windowHours) : null);
  }
  /** 화면 시각 t(ms)의 304Å 두 장 섞기(1시간 칸). 망원이 아니거나 목록이 없거나 그 두 장을 못 받았으면 섞는 양을 천천히 0으로, 0이 되면 사진을 버림 */
  function update304(dt, t, telescope) {
    const u = diskMat.uniforms;
    u.overlayContrast.value = 1; // 304Å는 사진 그대로
    const frames = s304.store.frames;
    const n = frames.length;
    const f = telescope && n && Number.isFinite(t)
      ? blendAt(frames, { phase: 'play', hoursAgo: Math.max(0, (frames[n - 1].t - t) / 3_600_000), ret: 0 })
      : null;
    const target = f ? { a: frames[f.a].url, b: frames[f.b].url } : null;
    if (target) s304.store.hold([target.a, target.b, ...s304.pair]); // 새 두 장이 받아질 때까지 지금 두 장은 버리지 않음
    if (target && s304.store.ready(target.a) && s304.store.ready(target.b)) {
      u.texC.value = s304.store.handle(target.a);
      u.texD.value = s304.store.handle(target.b);
      u.mixCD.value = f.mix;
      s304.pair = [target.a, target.b];
      s304.shownT = frames[f.shown].t;
    }
    const want = want304(target, s304.pair, s304.store.failed);
    u.amt304.value = step304(u.amt304.value, want, dt);
    if (u.amt304.value === 0 && !want) {
      // 다 내려갔으면 예전 두 장은 버림(망원이면 화면 시각의 두 장만 — 실패한 장은 RETRY_MS 뒤 다시 요청)
      s304.store.hold(target ? [target.a, target.b] : []);
      if (s304.pair.length) {
        s304.pair = [];
        u.texC.value = null;
        u.texD.value = null;
      }
    }
  }

  startAfter // 목록·사진은 첫 화면(지구·은하수) 뒤에(#99 ④)
    .then(loadSunList)
    .then((got) => {
      if (!got) return;
      const { meta, frames, week } = got;
      const mid = new Date((frames[0].t + frames[frames.length - 1].t) / 2); // 방향·크기는 촬영 구간 가운데 시각
      const angleDeg = sunAngularDiameterDeg(mid);
      state.mid = mid;

      // 크기: 사진 속 원판 지름이 겉보기 지름이 되도록 사진 한 장 전체를 키운다
      const diskSize = diskSizeForAngle(angleDeg, SUN_DISTANCE);
      state.diskSize = diskSize; // #49 CME 판이 해 지름에 맞춤
      disk.scale.setScalar(diskSize / meta.diskFraction);
      diskMat.uniforms.diskR.value = meta.diskFraction / 2; // 사진 속 원판 반지름(uv)
      glare.scale.setScalar(diskSizeForAngle(GLARE_DEG, SUN_DISTANCE));
      glareMat.uniforms.diskR.value = (angleDeg / GLARE_DEG) * 1.2;
      state.pAngle = sunPAngleDeg(mid);

      state.frames = frames;
      state.week = week;
      state.ready = true;
      timelapse?.addSpan(spanHours(frames), frames[frames.length - 1].t);
      group.visible = true;

      const span = `${fmtUtc(frames[0].t)} ~ ${fmtUtc(frames[frames.length - 1].t)}`;
      fillCredits({ meta, frames, span, angleDeg, week, with304: week && on304Opt });
      // #187: 오래 켜 두어도 최신 사진이 붙도록 5분마다 목록을 다시 읽음. 들고 있는 사진은 주소로 새 번호에 옮김
      if (week) setInterval(refreshList, 5 * 60_000);
      if (week && on304Opt) load304().then(() => setInterval(load304, SUN304.refreshMs)); // 샘플(지난 사진)일 때는 304Å도 안 씀
    })
    .catch(() => { /* 사진 정보를 못 받으면 해를 그리지 않음 */ });

  async function refreshList() {
    const got = await loadSunList().catch(() => null);
    if (!got?.week || got.frames.length === 0) return; // 실패하면 지금 목록 유지
    const byUrl = new Map(got.frames.map((f, i) => [f.url, i]));
    const moved = new Map();
    for (const [i, e] of cache) {
      const j = byUrl.get(state.frames[i]?.url);
      if (j === undefined) { e.tex?.dispose(); e.dropped = true; }
      else moved.set(j, e);
    }
    const pair = state.pair.map((i) => byUrl.get(state.frames[i]?.url));
    cache.clear();
    for (const [j, e] of moved) cache.set(j, e);
    state.pair = pair.every((j) => j !== undefined) ? pair : [];
    state.frames = got.frames;
    state.shownIdx = -1;
  }

  /** 플레어 한 줄: 망원으로 해가 화면에 있고, 보여 주는 시각이 플레어 정점 뒤 창 안일 때. 바뀔 때는 사라졌다 나타남 */
  function updateFlare(dt, clock, show) {
    const t = shownTime(state.frames[state.frames.length - 1].t, clock);
    const f = show ? flareAt(flare.list, t, flare.holdMs) : null;
    const s = stepLabel(flare.label, f ? flareText(f) : '', dt);
    if (s.text !== flare.shownText) { flare.shownText = s.text; flareLabel.textContent = s.text; }
    if (s.visible !== flare.shownVisible) { flare.shownVisible = s.visible; flareLabel.style.opacity = s.visible ? '0.8' : '0'; }
  }

  /**
   * zoom: 지금 시야 / 기본 시야 (1 = 넓게, 작을수록 확대), clock: 해 표면 시계 값(없으면 지금 사진),
   * telescope: 1인칭 망원으로 확대 중인지(플레어 표시는 이때만, #89), dirScene: 하나의 시계 시각의 해 장면 방향(main.js, day-night.js)
   */
  function update(dt, zoom = 1, surface = { phase: 'hold', hoursAgo: 0, ret: 0 }, telescope = false, dirScene = null) {
    if (dirScene) place(dirScene);
    if (!state.ready) return;
    // #187: { screenMs } = 화면 시각의 사진(가장 최근 사진보다 뒤면 가장 최근 사진 유지, 목록보다 오래되면 가장 오래된 사진)
    const clock = Number.isFinite(surface?.screenMs)
      ? { phase: 'play', hoursAgo: Math.max(0, (state.frames[state.frames.length - 1].t - surface.screenMs) / 3_600_000), ret: 0 }
      : surface;
    const f = blendAt(state.frames, clock);
    // #99 ④: 해가 화면 가까이(가장자리 + 30°) 있을 때만 새 사진을 받는다(해는 하늘을 돌므로 시야 밖일 때가 많음).
    // 멀리 있으면 지금 두 장만 들고(없으면 아무것도), 돌아보면 그때 받아 천천히 나타남(fade 2초)
    camera.getWorldDirection(forward);
    const halfDiagNow = Math.hypot(camera.fov / 2, (camera.fov * camera.aspect) / 2) * (Math.PI / 180);
    state.sunOff = forward.angleTo(state.dirScene);
    state.nearLimit = halfDiagNow + (SUN_NEAR_MARGIN_DEG * Math.PI) / 180;
    state.near = sunNearView(state.sunOff, halfDiagNow);
    state.tele = telescope;
    // 지금 화면의 두 장(state.pair)은 새 두 장이 받아질 때까지 버리지 않는다
    hold(state.near ? [...framesToFetch(f, clock.phase, state.frames.length, LOOKAHEAD), ...state.pair] : state.pair);
    // 두 장이 다 받아졌을 때만 바꾼다. 아직이면 직전 두 장 그대로(빈 사진이 보이지 않게)
    if (pairReady(f, isReady)) {
      diskMat.uniforms.texA.value = cache.get(f.a).tex;
      diskMat.uniforms.texB.value = cache.get(f.b).tex;
      diskMat.uniforms.mixAB.value = f.mix;
      state.pair = [f.a, f.b];
    }
    // 자전 모형 보간(#12): 망원일 때만, easeSec에 걸쳐 켜고 끔. 들고 있는 두 장을 보여 줄 시각까지 돌림(빠진 구간도)
    const ru = diskMat.uniforms;
    ru.rotAmt.value = Math.min(1, Math.max(0, ru.rotAmt.value + (telescope ? dt : -dt) / SUN_ROTATION.easeSec));
    if (ru.rotAmt.value > 0) {
      const r = rotationTimes(state.frames, state.pair, clock);
      ru.dtA.value = r.dtA;
      ru.dtB.value = r.dtB;
      ru.rotMix.value = r.mix;
    }
    // 처음 나타날 때 천천히(2초)
    const u = diskMat.uniforms.fade;
    if (state.pair.length === 0) u.value = 0; // 첫 사진이 받아지기 전에는 그리지 않음
    else u.value = Math.min(1, u.value + dt / 2);
    const w = Math.min(1, Math.max(0, (zoom - 0.28) / 0.72)); // 1 = 넓게, 0 = 최대 확대(10°/36°)
    diskMat.uniforms.gain.value = SUN_GAIN_ZOOM + (SUN_GAIN_WIDE - SUN_GAIN_ZOOM) * w * w;
    // #245 플레어 둘레 밝아짐(연출): 화면 시각이 GOES 실제 플레어 시작~끝 안이면 눈부심 후광에 살짝 더함(정점에서 가장 밝게)
    const shownT = shownTime(state.frames[state.frames.length - 1].t, clock);
    state.glow = flareGlowAt(flare.list, shownT);
    // 해 둘레 은은한 번짐(글로우) — 일식 때 가려진 만큼 줄어듦(#274). 렌즈 플레어 동그라미는 #300에서 뺌(사람 11/23 '번지는 빛만')
    glareMat.uniforms.strength.value = sunGlow(GLARE_ZOOM + (GLARE_WIDE - GLARE_ZOOM) * w * w + s304.glowAmt * state.glow, diskMat.uniforms.fade.value, eclipseCover);
    const liveUsed = !on304Opt && updateLive(dt, telescope && state.near); // #177 ?sun304=1(비교)일 때는 304Å
    if (!liveUsed) update304(dt, shownT, telescope && state.near);

    // 캡션: 해가 화면 안에 있고 바닥에 가려지지 않을 때
    camera.getWorldDirection(forward);
    toSun.copy(state.dirScene);
    const halfDiag = Math.hypot(camera.fov / 2, (camera.fov * camera.aspect) / 2) * (Math.PI / 180);
    const onScreen = forward.angleTo(toSun) < halfDiag * 0.9;
    const want = onScreen && elevationDeg(state.dirScene.toArray()) > -1; // 바닥 아래로 지면 캡션도 숨김
    if (want !== state.captionOn) {
      state.captionOn = want;
      caption.style.opacity = want ? '0.85' : '0';
    }
    if (f.shown !== state.shownIdx) {
      state.shownIdx = f.shown;
      state.captionRot = null; // 아래에서 다시 씀
    }
    const onLive = liveUsed && diskMat.uniforms.amt304.value > 0.5;
    const on304 = !liveUsed && diskMat.uniforms.amt304.value > 0.5;
    const rotOn = !on304 && !onLive && diskMat.uniforms.rotAmt.value > 0.5;
    const lf = live.player.frames;
    const liveSpan = onLive && lf ? `${fmtUtc(lf[0].t)} ~ ${fmtUtc(lf[lf.length - 1].t)}` : '';
    const capKey = onLive ? `live:${liveSpan}` : on304 ? `304:${s304.shownT}` : `193:${rotOn}`;
    if (capKey !== state.captionRot) {
      state.captionRot = capKey;
      caption.textContent = onLive
        ? `태양: SDO AIA 193Å · ${liveSpan} 실제 사진 빨리 감기(연출)` // 자막은 구간만(1초에 여러 번 바뀌지 않게)
        : on304
          ? `태양: SDO AIA 304Å(채층·홍염) · ${fmtUtc(s304.shownT)} 촬영`
          : `태양: SDO AIA 193Å · ${fmtUtc(state.frames[f.shown].t)} 촬영${rotOn ? ' · 사이는 자전 모형 보간(연출)' : ''}`;
    }
    updateFlare(dt, clock, want && telescope);
  }

  /** firstPerson = 1인칭인지(main.js room.blend, #177 점검 — 해 쪽은 모름) */
  function stats({ firstPerson = null } = {}) {
    const d = state.dirScene.toArray();
    return {
      sunVisible: group.visible, sunDir: d, frame: state.shownIdx,
      frames: state.frames.length, week: state.week, lastAt: state.frames.length ? new Date(state.frames[state.frames.length - 1].t).toISOString() : null, shownAt: shownTakenIso(state.frames, state.shownIdx), near: state.near, held: [...cache.keys()].sort((x, y) => x - y), pair: state.pair,
      flares: flare.list.length, flareText: flare.shownVisible ? flare.shownText : null,
      elevDeg: elevationDeg(d), rotation: Math.round(diskMat.uniforms.rotAmt.value * 100) / 100,
      live: {
        ...liveStatus({
          firstPerson, telescope: state.tele, sunOffDeg: (state.sunOff * 180) / Math.PI, nearLimitDeg: (state.nearLimit * 180) / Math.PI,
          list: live.feed.list, frames: live.player.frames?.length ?? 0,
          loaded: liveCache.held().filter((url) => liveCache.ready(url)).length,
          pos: live.player.pos, on: live.on, amt: !on304Opt ? diskMat.uniforms.amt304.value : 0,
        }),
        pair: live.player.pair.length, held: liveCache.held().length,
      },
      sun304: { frames: s304.store.frames.length, held: s304.store.held().length, pair: s304.pair.length, amt: Math.round(diskMat.uniforms.amt304.value * 100) / 100 },
      flareGlow: Math.round((state.glow ?? 0) * 100) / 100,
    };
  }

  // #49: CME 판(cme-halo.js)을 해와 같은 자리·같은 방향(해 북쪽 = 위)에 자식으로 붙이려고 group·해 지름을 내보냄
  // #254: 지금 띄운 해 사진의 너비(픽셀) — 망원 최대 배율을 실제 사진 크기로(샘플 512·서버 1024)
  const imagePx = () => diskMat.uniforms.texA.value?.image?.width ?? null;
  /** #90 일식: 해 원판이 지구에 가린 비율(eclipse.js sunBehindEarth().cover) */
  const setEclipse = (cover) => { eclipseCover = Math.min(1, Math.max(0, cover)); };
  return { update, stats, group, setEclipse, diskSize: () => state.diskSize ?? null, imagePx };
}

function fillCredits({ meta, frames, span, angleDeg, week, with304 }) {
  const sky = document.getElementById('credit-stars');
  if (sky) {
    const s = document.createElement('span');
    s.id = 'credit-sun';
    s.textContent =
      `태양: ${meta.instrument} ${meta.wavelengthA}Å 극자외선, ${week ? '화면 시각의 실제 사진(목록은 몇 분마다 새로)' : '샘플(최근 사진 목록 없음)'} ` +
      `${span} 촬영 ${frames.length}장 타임랩스 · ${meta.credit} · ${meta.processed}` +
      (with304 ? ' · 망원으로 볼 때는 304Å(헬륨, 채층·홍염) 실제 사진(1시간 칸)' : '') +
      ' · 망원으로 볼 때는 최근 1시간 2분 칸 실제 사진(SDO AIA 193Å, Courtesy of NASA/SDO and the AIA science team · via Helioviewer.org, PNG → JPEG)';
    sky.after(document.createElement('br'), s);
  }
  document.getElementById('credit-calc')?.append(
    ` · 태양 겉보기 지름 ${angleDeg.toFixed(2)}° = 2·asin(695,700 km / 그 시각 태양 거리) · 사진 위쪽 = 태양 북극(P각)`,
  );
  document.getElementById('credit-staged')?.append(
    ` · 태양 망원 일렁임: 최근 1시간 실제 사진을 약 ${Math.round(3600 / LIVE.loopSec)}배로 빨리 감아 되풀이(두 장 사이 섞기)` +
    ` · 태양 빛 번짐·눈부심(해 둘레 은은한 번짐, 일식 때 가려진 만큼 옅어짐) · 플레어 때 해 둘레 밝아짐(GOES 실제 플레어 시각·세기, 눈에 보이는 빛으로는 거의 안 보임) · 태양 망원: 사진 사이는 자전 모형 보간(차등 회전 Snodgrass & Ulrich 1990, 적도 약 25일·위도가 높을수록 느림; 앞 사진은 앞으로·뒤 사진은 뒤로 돌려 겹침, 빠진 구간·한 바퀴 끝도 같은 방법)`,
  );
}
