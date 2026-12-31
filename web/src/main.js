// 1단계 A 첫 장면: 정지궤도 전망대(작은 달 바닥, 연출)에서 올려다보는 지구 + 입장 버튼.
// 하늘(지구 사진·별·은하수)은 실제 자료이고 실제 방향, 바닥·조명은 연출 (결정 004).
// 화질이 핵심(결정 009), 움직임은 느리게(결정 008).
import { settingsStorage, settingsStore } from './settings-store.js'; // #169 내 설정 기억하기
import { arrangeSettings, devSettingsShown } from './settings-layout.js';
import { channelGain, loadVolumes, sliderToGain } from './volume.js';
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { BLOOM_WIDE_FULL, QUALITY_NAMES, dprFor, reflectionRatio, loadQuality, milkyUrl, msaaSamples, presetFor, presetFromQuery, qualityChanges, saveQuality, setBloomMode } from './demo-preset.js';
import { createSkyFade, prepareTerrainSwap } from './quality-swap.js';
import { diskSizeForAngle, verticalFovDeg } from './geometry.js';
import { GALACTIC_TO_EQUATORIAL, PANORAMA_CORRECTION, mulMat, raDecToVector, transpose } from './sky.js';
import { SPACE_SOUND, WEATHER_VOICE_FILES, DSS_CREDIT, EARTH_SAMPLE, MOON_TERRAIN, MY_STAR_SOURCES, PLANET_MAPS, PLANET_CARD_PHOTOS, SKY_LANDMARK_PHOTOS } from './sources.js';
import { createSea } from './sea.js';
import { calmSoundFromQuery } from './calm-sea.js';
import { createDomeEdge } from './dome-edge.js';
import { createMonumentsView } from './monuments-view.js';
import { monumentsCredit } from './monuments.js';
import { landHeight } from './land-height.js';
import { createMoonTerrain } from './moon-terrain.js';
import { createRegolith } from './regolith-material.js';
import { createSeaSound, loadSeaSoundOn, saveSeaSoundOn } from './sea-sound.js';
import { wakeExposure } from './wake.js';
import { MOOD_PARAMS, STEP_SEC, createMoodState, moodFromForecast, moodFromKp, moodLevel, loadSeaView, saveSeaView, seaFixedFrom } from './sea-mood.js';
import { REPLAY_STEP_SEC, bottomLabel, replayFromSearch, replayIndexAt, replayResponse } from './storm-replay.js';
import { LUNAR_G, SEA_VIEW } from './sea-waves.js';
import { createSpaceWeatherSound } from './space-weather-sound.js';
import { SOUND_HINT, createSoundHint, stepSoundHint } from './space-sound-hint.js';
import { createVisorSparkle, mountSparkleSetting } from './visor-sparkle.js';
import { AURORA_DIM, cmeCreditText, feelParams } from './storm-feel.js';
import { createCmeHalo } from './cme-halo.js';
import { createEarth } from './earth.js';
import { createEarthFirst, stepEarthFirstParts } from './earth-first.js';
import { POINT_RATIO, createStarPoints } from './stars.js';
import { createConstellations } from './constellations-view.js';
import { createTunePanel, tuneEnabled } from './tune-panel.js';
import { distanceNote } from './distance-note.js';
import { cardInfo, cardPhotos } from './sky-card.js';
import { mountInfoCard } from './sky-card-ui.js';
import { GLOW, MY_STAR_POS_KEY, createMyStarGlow, readMyStarPos, writeMyStarPos } from './my-star-glow.js';
import { PHOTO_FAIL_TEXT, eqUnit, hipOf, isPickable, myStarListItem, nearestStar, addScopeStar, officialName, sceneToEq, starCard, starKey, starPhotos, starRow } from './my-star.js';
import { mountMyStar } from './my-star-ui.js';
import { bakeMilkyWayCube, milkyWayPlan } from './milkyway.js';
import { deferred, whenFirstScreen } from './load-order.js';
import {
  LOOK, clamp, createLookState, isTelescope, minFovDeg, stepLook, telescopeAllowed, telescopeLabel, viewBreathOffset,
} from './look.js';
import { ZOOM } from './view.js';
import { ORBIT, createOrbit, orbitApproach, orbitMove, orbitOffset, orbitPress, orbitRelease, orbitWheel, stepOrbit } from './orbit-look.js';
import { createAurora } from './aurora.js';
import { createSkyEvents, skyEventOptionsFromQuery } from './sky-events.js';
import {
  EARTH_RADIUS_KM, HIMAWARI_LON_DEG, ecefToEq, eqToDisc, lapMsFor, orbitFor, realEarthDeg, screenTimeMs, seamDim, siteFor, skyAt,
  skyOptionsFromQuery, startPitchDeg,
} from './sky-clock.js';
import { moonShadow, nextEclipseMs, ringOptionsFromQuery, serverMsForScreen, sunBehindEarth } from './eclipse.js';
import { createEclipseRing } from './eclipse-ring.js';
import { installSkyClockUi } from './sky-clock-ui.js';
import { sceneLight } from './day-night.js';
import { createFollow, dirToYawPitch, followLabel, isLockClick, lockTarget, nearestTarget, pressMove, pressStart, stepFollow, toggleLock } from './scope-follow.js';
import { altitudeDeg, azimuthDeg, cameraYaw, compassFrame, compassLayout, compassModeFrom, compassShown, viewAzimuthDeg } from './sky-compass.js';
import { GOTO, gotoZoom, gotoZoomCapped, startGoto, stepGoto } from './sky-goto.js';
import { COMPASS_NAMES, mountCompass, mountSkyList } from './sky-guide-ui.js';
import { PLANET_KEYS, planetsAt } from './planets.js';
import { hudForecastState, scopeLine, targetDistance } from './hud-info.js';
import { SUN_DISK_FRAC, crispFromQuery, diskPhotoPx, earthShownPx, himawariLookK, himawariShownPx, knownPx, minFovForTarget, zoomFloorDeg } from './zoom-limit.js';
import { CONSTELLATION_LICENSE_URL, loadConstellationsOn, saveConstellationsOn } from './constellations.js';
import { LANDMARKS, NAKED_EYE, PLANET_ZOOM, TARGET_NAMES, aboveHorizon, planetScaleAt, scopeMix, scopeZoomFromQuery, toScene } from './sky-objects.js';
import { createSkyObjects, targetDirsAt } from './sky-objects-view.js';
import { cometOptionsFromQuery, createComets } from './comets.js';
import { elevationDeg, sunAngularDiameterDeg } from './sun-geo.js';
import { createEarthShade } from './earth-shade.js';
import { AURORA, bandFor, latLonToEcef } from './aurora-geo.js';
import { AURORA_STAGES, fakeForecast, forecastLines, forecastView, isDemoMode, kpToStage } from './forecast.js';
import { createSpaceWeatherViz } from './space-weather-viz.js';
import { MOOD_KP, SHELL_DIM, spaceWeatherCredit, windFor, windSource } from './space-weather-geo.js';
import { auroraTarget, loadAuroraEnabled, saveAuroraEnabled } from './aurora-setting.js';
import { installSun } from './sun.js';
import { LIVE as SUN_LIVE } from './sun-live.js';
import { createEarthGlobe } from './earth-globe.js';
import { GIBS, GIBS_LAYERS, createGibsQueue, gibsBox, gibsCreditText, gibsDate, gibsDiscPx, gibsFromQuery, gibsParts, gibsUrl, viewBox } from './gibs.js';
import { mountHudDock } from './hud-dock.js';
import { KEY_HINT, mountSideButtons } from './side-buttons.js';
import { VOICE as WX_VOICE, createVoiceFilePlayer, createWeatherVoice, loadVoiceOn, saveVoiceOn, voiceForecast } from './weather-voice.js';
import { createRoom, mountConnBand } from './room.js';
import { createLatestReport, createNetLine } from './net-line.js';
import { POINTER, installPointerLook } from './pointer-look.js';
import { camlogEnabled, createCamLog, mountCamLogButton } from './camlog.js';
import { mountRadio } from './radio-ui.js';
import { mountMyYouTube } from './my-youtube-ui.js';
import { miniPlayer } from './my-youtube.js';
import { connectListening } from './listen-switch.js';
import { mountVolumeSettings } from './volume-ui.js';
import { createHelmetPass, mountHelmetSetting } from './helmet-view.js';
import { mountHelmetHud } from './helmet-hud.js';
import { createVisorReflection, mountVisorSetting } from './visor-reflect.js';
import { getHelmetAudio, peekHelmetAudio } from './helmet-audio.js';
import { loadFrameSetting, normalizeCap, saveFrameSetting } from './frame-pacing.js';
import { createFrameLoop, createFrameMeter } from './frame-loop.js';
import { createIllustSky } from './illust-sky.js';
import { easeSkyMix, loadSkyStyle, saveSkyStyle, skyTarget, stepSkyMix } from './illust-sky-setting.js';
import { BENCH, benchFromQuery, startBench, toMarkdown } from './bench.js';
import { SEA_LABEL, TOUR, TOUR_CROWD, startTour, tourFromQuery, tourMarkdown } from './bench-tour.js';
import { resetTourLook } from './bench-tour-state.js';
import { hudShadowFromQuery } from './helmet-hud.js';
import { createBenchCrowd } from './bench-crowd.js';
import { prewarm, uploadTextures } from './prewarm.js';
import { createReadyGate, markTasksDone, stepReadyGate } from './ready-gate.js';
import { benchToggles, gpuName, mountBenchPanel, setViewByKey } from './bench-toggles.js';
import { EARTH_RECENT_URL, earthCreditText, earthMiddayFromRecent, earthSample } from './earth-latest.js';
import { FORECAST_URL, OBSERVATORY_URL, SOLAR_WIND_URL } from './api-path.js';
import { nowForecastKp, parseObservatory, screenKp } from './screen-weather.js';
import { JUMP_KIND, MOTION, jumpPeak } from './motion.js';
import { earthSupply, plainGroups, timeLine } from './plain-credits.js';
import { JET } from './jet.js';
import { mountGotoArrow } from './goto-arrow.js';
import { installScreenOnly } from './screen-only.js';
import { setFaceKeySource } from './face-sound.js';

const DEG = Math.PI / 180;
// 시점 신호: #10(room.js)이 body의 data-view에 'first' | 'third'를 쓴다. 신호가 없으면 1인칭(눈높이 카메라)으로 본다.
// 1인칭만 망원(결정 015), 3인칭은 일반 한계 10°에서 멈춤
const telescopeNow = () => telescopeAllowed(document.body.dataset.view);
const H_FOV_DEG = SEA_VIEW.hFovDeg; // 기본 가로 시야 (바다 돔: 지구와 수면 반사를 함께)
const EYE_HEIGHT = SEA_VIEW.eyeHeight; // 바다 돔 언덕 위 (#48)
const EARTH_DISTANCE = 1000; // 장면 단위. 크기는 각도로 맞추므로 거리 값 자체는 의미 없음
const STAR_RADIUS = 6000;

// ── 렌더러: 기기 픽셀 비율 반영(상한 2), HDR 렌더 타깃 + ACES 톤 매핑 + MSAA ──
const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' });
// #99: 시연 화질 A·B(?preset=a|b, demo-preset.js). Q108(#167): 주소 옵션이 없으면 설정 '화질'에 저장된 값, 처음이면 b
const qualityStorage = settingsStorage();
// #167 후속: 설정에서 화질을 고르면 실행 중에 바뀐다(applyQuality) — 그래서 preset·dpr은 let
let preset = presetFromQuery(window.location.search, loadQuality(qualityStorage));
let dpr = dprFor(window.devicePixelRatio, preset); // 화질 b는 상한 1.0(fix/perf-b)
renderer.setPixelRatio(dpr);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.0;
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x000000);

let baseFov = verticalFovDeg(H_FOV_DEG, window.innerWidth / window.innerHeight);
const camera = new THREE.PerspectiveCamera(baseFov, window.innerWidth / window.innerHeight, 0.5, STAR_RADIUS * 1.3);
camera.position.set(0, EYE_HEIGHT, 0);
camera.rotation.order = 'YXZ'; // 좌우 먼저, 그다음 위아래. roll은 항상 0(지평선 수평)

const hdrTarget = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: msaaSamples(preset) });
const composer = new EffectComposer(renderer, hdrTarget);
composer.setPixelRatio(dpr);
composer.setSize(window.innerWidth, window.innerHeight);
composer.addPass(new RenderPass(scene, camera));
composer.addPass(new OutputPass()); // 톤 매핑 + sRGB 변환
// #99: MSAA(×4, 비쌈) 대신 FXAA — 다 그린 화면에서 가장자리만 한 번 부드럽게(가벼움).
// #167 후속: 화질을 실행 중에 바꿀 수 있게 패스는 늘 넣어 두고, fxaa가 아닌 묶음에서는 꺼 둠(꺼진 패스는 그리지 않음)
const fxaaPass = new ShaderPass(FXAAShader);
const setFxaaSize = () => fxaaPass.material.uniforms.resolution.value.set(1 / (window.innerWidth * dpr), 1 / (window.innerHeight * dpr));
fxaaPass.userData = { off: false }; // off: 측정 모드가 끔(헬멧 한 패스와 따로)
fxaaPass.enabled = preset.aa === 'fxaa';
setFxaaSize();
composer.addPass(fxaaPass);

// ── 지구 바탕 사진(#79): 수집기 최근 24시간 목록(계약 10절)의 가장 최근 한낮 사진, 없거나 못 쓰면 저장소 샘플(한낮) ──
// 별·은하수 방향, 해, 오로라 밤 쪽, 구름의 낮밤이 모두 이 사진의 촬영 시각을 기준으로 하므로 장면보다 먼저 정한다(최대 3초)
async function loadEarthPhoto() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 3000);
  try {
    // 바탕은 가장 최근 한낮 사진(#79, 하나의 시계가 낮밤을 계산하므로). 최근 24시간 목록(계약 10절)에서 고름
    const r = await fetch(EARTH_RECENT_URL, { cache: 'no-cache', signal: ctrl.signal });
    return (r.ok && earthMiddayFromRecent(await r.json(), Date.now())) || earthSample();
  } catch {
    return earthSample();
  } finally {
    clearTimeout(timer);
  }
}
const earthPhoto = await loadEarthPhoto();

// ── 하늘 시계 하나(#187, 결정 018, sky-clock.js): 진짜 달을 진짜 거리의 1/5에 두고 실제처럼 공전 ──
// 관측자는 지구가 약 20° 높이로 뜨는 달 가장자리(위도 60°). 화면 시각 = 지금 − 해 한 바퀴(≈59시간) × (1 − 바퀴 위치), 빨리 감기 95배(사람 11/22 확정).
// 별·은하수·해·지구 낮밤·지구 자전·구름이 모두 이 화면 시각 하나를 따른다. 기준은 room 서버 시각(모두 같은 하늘).
// 비교: ?moon=N|60k(거리) ?speed=N(배율) ?earth=real|도(지구 크기) ?earthAlt=도(지구 높이) ?lat=도(쉼터 위도). 확인용 ?skyAt=2026-11-24T06:00:00Z(그 시각을 '지금'으로)
const skyOpt = skyOptionsFromQuery(window.location.search);
LOOK.teleMaxZoom = scopeZoomFromQuery(window.location.search, LOOK.teleMaxZoom); // #179 비교: ?scope=400 (크기는 실제 그대로, 더 큰 배율)
const moonOrbit = orbitFor(skyOpt.distanceKm);
const EARTH_ELEVATION_DEG = skyOpt.earthElevDeg; // 지평선 위 지구 중심 높이: 기본 20°(?earthAlt=), 이 높이가 되는 달 가장자리에 쉼터를 둠(높이는 사실)
const site = siteFor(skyOpt.distanceKm, skyOpt.latDeg, EARTH_ELEVATION_DEG); // 쉼터: 달 위도 60°N 가장자리(?lat=)
const lapMs = lapMsFor(moonOrbit, skyOpt.speed);
const skyAtParam = Date.parse(new URLSearchParams(window.location.search).get('skyAt') ?? '');
let skyOffsetMs = Number.isFinite(skyAtParam) ? skyAtParam - Date.now() : 0;
// #90 시연: ?eclipse=sun(해가 지구 뒤로) | shadow(달 그림자가 지구에) — ?skyAt(없으면 지금) 뒤 첫 '깊은' 일식이 열고 약 2분 뒤 오도록 화면 시각을 옮김
const eclipseDemo = new URLSearchParams(window.location.search).get('eclipse');
if (eclipseDemo === 'sun' || eclipseDemo === 'shadow') {
  const from = Date.now() + skyOffsetMs;
  const drawnDeg = skyOpt.earthDeg === 'real' ? realEarthDeg(skyAt(from, moonOrbit, site).distanceToEarthKm) : skyOpt.earthDeg;
  const t = nextEclipseMs(eclipseDemo, from, moonOrbit, {
    discAt: (ms) => skyAt(ms, moonOrbit, site).disc, drawnDeg, minDepth: eclipseDemo === 'sun' ? 3 : 1,
  });
  if (t !== null) skyOffsetMs = serverMsForScreen(t, moonOrbit, skyOpt.speed) - Date.now();
}
let room = null; // 아래에서 만듦(입장 전·연결 전에는 이 PC 시각)
const serverNow = () => (room ? room.serverNow() : Date.now()) + skyOffsetMs;
const screenNow = () => screenTimeMs(serverNow(), moonOrbit, skyOpt.speed);
const skyBaseFrame = skyAt(screenNow(), moonOrbit, site);
const earthDirScene = skyBaseFrame.earthDirScene; // 조석 고정: 지구 방향·지구 북쪽은 장면에서 늘 그대로
const imageUpScene = skyBaseFrame.earthNorthScene; // 위도 60°면 지구 북쪽이 위에서 약 30° 기욺(사실)
const eqToScene = skyBaseFrame.eqToScene; // 별·은하수를 구운 기준(그 뒤로는 회전만)
// ── 은하수·별: 무엇을 몇 픽셀로 구울지 (#122, ?sky=eso 예전 것, ?mwface=1024|2048) ──
const skyPlan = milkyWayPlan(window.location.search, {
  maxTextureSize: renderer.capabilities.maxTextureSize,
  maxCubemapSize: renderer.capabilities.maxCubemapSize,
});
const SKY_PANORAMA = skyPlan.panorama;
const STAR_CATALOG = skyPlan.stars;
// 장면 → 파노라마 좌표 = (파노라마 보정) · (은하 → 적도 → 장면)의 역(= 전치)
const sceneToGalactic = transpose(mulMat(eqToScene, GALACTIC_TO_EQUATORIAL));
const sceneToPanorama = SKY_PANORAMA.correction === 'eso' ? mulMat(PANORAMA_CORRECTION, sceneToGalactic) : sceneToGalactic;

// ── 처음 받는 순서(#99 ④): 첫 화면 = 지구 작은 사진 + 흐린 은하수. 그 뒤에 지구 4d·은하수 4096·구름·태양 ──
const afterFirst = deferred();
const telescopeSeen = deferred(); // #99 A: 처음 망원으로 당긴 순간
const earthFullGo = deferred(); // 지구 4d를 받기 시작할 때(묶음의 earthFull에 따라)
let skyPreviewReady = false;

// ── 은하수: 큐브맵으로 구워 배경에. 1024px로 먼저(흐리게), 첫 화면 뒤 4096px(면 1024) → 8192px(면 2048, #122) ──
const milkyWay = { face: 0, url: '' };
// #167 후속: 은하수를 바꿀 때(처음 흐린 판 → 큰 판, 화질 바꾸기) 옛 은하수를 위에 얹어 1.5초에 걸쳐 지움(툭 바뀌지 않게)
const skyFade = createSkyFade();
scene.add(skyFade.mesh);
/**
 * #170: 은하수 사진을 그리기 밖에서 풀고 뒤집어 둠(createImageBitmap). 8192 px 사진을 보통 방법으로 올리면 그 프레임에
 * 풀기·뒤집기를 해서 1~2초 멈췄다. 미리 뒤집어 두므로 flipY는 끔 → 보통 방법과 같은 방향·색. 안 되는 브라우저는 보통 방법
 */
function loadPanorama(url, onLoad, onError) {
  if (typeof createImageBitmap !== 'function') return new THREE.TextureLoader().load(url, onLoad, undefined, onError);
  fetch(url)
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
    .then((blob) => createImageBitmap(blob, { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'default' }))
    .then((bitmap) => {
      const tex = new THREE.Texture(bitmap);
      tex.flipY = false;
      tex.needsUpdate = true;
      onLoad(tex);
    })
    .catch(onError);
}
function bakeSky(url, faceSize, done) {
  loadPanorama(url, (tex) => {
    tex.colorSpace = THREE.SRGBColorSpace;
    const old = scene.background;
    scene.background = bakeMilkyWayCube(renderer, tex, sceneToPanorama, faceSize);
    tex.dispose();
    if (old?.isCubeTexture) skyFade.start(old); // 다 지운 뒤 버림
    tex.image?.close?.(); // 구운 뒤 사진(ImageBitmap) 메모리 바로 돌려줌
    Object.assign(milkyWay, { face: faceSize, url });
    done?.();
  }, () => done?.()); // 못 받아도 첫 화면을 막지 않음
}
const bakeSkyAsync = (url, face) => new Promise((r) => bakeSky(url, face, r));
bakeSky(SKY_PANORAMA.tiny, 256, () => { skyPreviewReady = true; });
/**
 * 묶음의 은하수 크기까지 굽기. 시연 화질 A(면 512 이하)는 2048px 한 장. 그 밖에는 계획대로 작은 판 → 큰 판(이미 구운 크기는 건너뜀).
 * #356: 큰 판(zoom)은 망원·확대로 처음 당긴 뒤에만(skyZoomed). 굽기는 한 줄로 세워 같은 판을 두 번 받지 않음
 */
let skyZoomed = false;
let skyQueue = Promise.resolve();
function bakeSkyFor(p) {
  skyQueue = skyQueue.then(async () => {
    if (p.milkyFace <= 512) return bakeSkyAsync(milkyUrl(p, SKY_PANORAMA), p.milkyFace);
    for (const step of skyPlan.steps) {
      if (step.face > p.milkyFace || step.face <= milkyWay.face || (step.zoom && !skyZoomed)) continue;
      await bakeSkyAsync(step.url, step.face);
    }
  });
  return skyQueue;
}
const skyBaked = afterFirst.promise.then(() => bakeSkyFor(preset)); // #170 ③: 들어갈 때 이것까지 기다렸다 밝아짐(최대 6초)

// ── 별 ──
let starPoints = null;
let starDirs = null; // #377 별 적도 단위 벡터(Float32Array 3n) — ?hips=1에서 별마다 사진 덮임을 잴 때만 씀
let hipsViewEq = [0, 0, 1];
fetch(STAR_CATALOG.url)
  .then((r) => r.json())
  .then((data) => {
    starPoints = createStarPoints(data.stars, eqToScene, STAR_RADIUS, dpr);
    if (new URLSearchParams(window.location.search).get('hips') === '1') { // hips.js hipsFromQuery와 같은 규칙(여기서 import하면 기본 묶음에 들어감)
      starDirs = new Float32Array(data.stars.length * 3);
      data.stars.forEach(([ra, dec], i) => starDirs.set(raDecToVector(ra, dec), i * 3));
    }
    scene.add(starPoints);
    updateSky();
  });

// ── 조정 패널(?tune=1): 사람이 눈으로 고르는 값 ──
const tune = createTunePanel(tuneEnabled(window.location.search));

// ── 내 별 반짝임(#295, 나에게만·연출): 별과 같은 구·같은 회전. 자리는 고를 때 이 브라우저에 저장해 둔 것(큰 목록을 기다리지 않음) ──
const myStarGlow = createMyStarGlow({ R: eqToScene, radius: STAR_RADIUS * 0.995, pixelRatio: dpr });
scene.add(myStarGlow.points);
tune.add('내 별 반짝임 주기(초)', { min: 2, max: 12, step: 0.5, value: GLOW.periodSec }, (v) => { GLOW.periodSec = v; });
tune.add('내 별 반짝임 세기', { min: 0.1, max: 2, step: 0.05, value: GLOW.peak }, (v) => { GLOW.peak = v; });
tune.add('내 별 빛 무리 크기(px)', { min: 3, max: 20, step: 0.5, value: GLOW.sizePx }, (v) => { GLOW.sizePx = v; });
tune.add('내 별 대비 색 섞는 정도', { min: 0, max: 1, step: 0.05, value: GLOW.colorMix }, (v) => { GLOW.colorMix = v; }); // #392

// ── 별자리 선·이름 (#232 ③): 별과 같은 구·같은 회전 ──
let constellations = null;
// #300: 켜고 끄기는 오른쪽 아래 단추(✦), 기본 꺼짐, 이 브라우저에 기억. 설정 패널 칸은 뺌(같은 조작이 두 군데)
const constellationStore = settingsStorage(); // 계약 21절: '내 설정 기억하기'를 켰을 때만 브라우저에 저장(끄면 지움, 이번 접속은 그대로)
let constellationsOn = loadConstellationsOn(constellationStore);
const setConstellationsOn = (on) => {
  constellationsOn = on;
  constellations?.setOn(on);
  saveConstellationsOn(constellationStore, on);
};
fetch('/stars/constellations.json')
  .then((r) => r.json())
  .then((data) => {
    constellations = createConstellations({ data, eqToScene, radius: STAR_RADIUS * 0.99 });
    scene.add(constellations.lines);
    constellations.setOn(constellationsOn);
    updateSky();
    tune.add('별자리 선 밝기', { min: 0.02, max: 0.6, step: 0.02, value: constellations.stats().lineAlpha }, constellations.setLineAlpha);
    tune.add('별자리 이름 불투명도', { min: 0.1, max: 1, step: 0.05, value: constellations.stats().labelAlpha }, constellations.setLabelAlpha);
    tune.add('별자리 반짝임 깊이', { min: 0, max: 0.8, step: 0.05, value: constellations.stats().twinkle }, constellations.setTwinkle); // #281
    tune.add('별자리 반짝임 길이(초)', { min: 1, max: 10, step: 0.5, value: constellations.stats().twinkleSec }, constellations.setTwinkleSec);
  })
  .catch(() => { /* 못 받으면 별자리 없이 */ });

// ── 행성 7개·목성 위성·하늘 명소 (#179): 화면 시각의 실제 위치·밝기·크기(planets.js), 사진은 망원으로 근처를 볼 때만 받음 ──
const skyObjects = createSkyObjects({
  radius: STAR_RADIUS * 0.8, pixelRatio: dpr, anisotropy: renderer.capabilities.getMaxAnisotropy(),
  photos: SKY_LANDMARK_PHOTOS, planetMaps: Object.fromEntries(Object.entries(PLANET_MAPS).map(([k, v]) => [k, v.url])),
});
scene.add(skyObjects.group);
// ── 밝은 혜성 (#207): 수집기가 하루 한 번 받는 Horizons 위치표(계약 25절)를 화면 시각으로 보간. 위치·꼬리 방향은 사실, 밝기·꼬리 길이는 연출 ──
const cometOpt = cometOptionsFromQuery(window.location.search); // ?cometmag=·?comettail= 비교용
const comets = createComets({ radius: STAR_RADIUS * 0.8, pixelRatio: dpr, options: cometOpt });
scene.add(comets.points);
afterFirst.promise.then(() => comets.load()).catch(() => { /* 혜성 없이 */ });
// 망원 속 행성 크게 보기(연출, 결정 018 11/22): 설정에서 끄면 실제 크기(이 브라우저에 저장), 배율은 ?tune=1로 사람이 고름
const planetZoom = { on: true, scale: PLANET_ZOOM.scale };
const planetZoomBox = document.getElementById('planet-zoom');
try { planetZoom.on = localStorage.getItem('dalmeong.planetZoom') !== '0'; } catch { /* 기본 켬 */ }
planetZoomBox.checked = planetZoom.on;
planetZoomBox.addEventListener('change', () => {
  planetZoom.on = planetZoomBox.checked;
  try { localStorage.setItem('dalmeong.planetZoom', planetZoom.on ? '1' : '0'); } catch { /* 무시 */ }
});
tune.add('망원 속 행성 배율', { min: 1, max: 8, step: 0.25, value: planetZoom.scale }, (v) => { planetZoom.scale = v; });
// 하늘 보기 점유율(#281, 사람 11/23 '행성이 작다' → 미리보기로 고름): 대상이 화면 세로를 차는 비율. 다음 고르기부터 적용,
// 망원 최대·대상별 최대 배율(#244)에 닿으면 더 커지지 않음. 명소는 사진 시야각이 화면 세로의 이만큼(= 1/landmarkFill)
tune.add('망원 해 일렁임 한 바퀴(초, 최근 1시간)', { min: 2, max: 60, step: 1, value: SUN_LIVE.loopSec }, (v) => { SUN_LIVE.loopSec = v; }); // #177 (짧을수록 빠름)
tune.add('망원 해 일렁임 대비(1 = 사진 그대로)', { min: 1, max: 4, step: 0.1, value: SUN_LIVE.contrast }, (v) => { SUN_LIVE.contrast = v; }); // #177 점검: 1시간 변화가 작아 멈춘 듯 보이는지
tune.add('하늘 보기 점유율 — 해·지구', { min: 0.1, max: 1, step: 0.05, value: GOTO.fill.sun }, (v) => { GOTO.fill.sun = v; GOTO.fill.earth = v; });
tune.add('하늘 보기 점유율 — 행성', { min: 0.05, max: 1, step: 0.05, value: GOTO.fill.planet }, (v) => { GOTO.fill.planet = v; });
tune.add('하늘 보기 점유율 — 명소', { min: 0.3, max: 1, step: 0.025, value: 1 / GOTO.landmarkFill }, (v) => { GOTO.landmarkFill = 1 / v; });
tune.add('안드로메다 넓게 볼 때 밝기 배율', { min: 0.05, max: 1, step: 0.05, value: NAKED_EYE.m31.wideScale }, (v) => { NAKED_EYE.m31.wideScale = v; }); // #300 ⑪

// ── #370 망원 하늘 HiPS 타일(?hips=1 시험판만): 모듈·HEALPix 계산도 그때만 받음 → 기본 화면·전송량 그대로 ──
// 켜는 규칙은 hips.js hipsFromQuery(테스트)와 같음. 별과 같은 기준으로 구워 같은 회전(updateSky)
let hipsSky = null;
const hipsStars = { mode: 'keep', level: 1 }; // #377 사진 위 그린 별 보이기(시험판에서만 바뀜)
let drawnStarGains = null; // hips.js(시험판 조각에서만 받음)
// #391 사진 속 별 묻기(시험판 조각에서만 받음, photo-star.js): 그린 별이 없는 자리를 누를 때만 Gaia DR3 목록에 한 번
let photoLookup = null;
let photoStarFns = null; // { lookupRadiusArcsec, photoStarCard }
let photoStar = null; // { eq, info, ver, state } — 누른 사진 속 별(카드·동그라미 자리)
if (new URLSearchParams(window.location.search).get('hips') === '1') {
  import('./hips-sky.js')
    .then(({ createHipsSky, HIPS, clampFadeZoom, drawnStarGains: gainsFn, hipsStarsFromQuery, PHOTO_STAR, createStarLookup, lookupRadiusArcsec, photoStarCard }) => {
      drawnStarGains = gainsFn;
      photoLookup = createStarLookup({ fetchFn: (url, o) => fetch(url, { ...o, credentials: 'omit' }) });
      photoStarFns = { lookupRadiusArcsec, photoStarCard };
      setPhotoStarCredit(PHOTO_STAR);
      const gain = Number(new URLSearchParams(window.location.search).get('hipsgain')); // ?hipsgain=0.5 등 밝기 비교(0~2, 기본 1 = 사진 그대로)
      // three는 쓰는 것만 골라 넘김(모듈 통째로 넘기면 묶음 도우미가 따로 쪼개져 기본 화면 요청이 하나 늘어남)
      const three = {
        Group: THREE.Group, BufferGeometry: THREE.BufferGeometry, BufferAttribute: THREE.BufferAttribute, MeshBasicMaterial: THREE.MeshBasicMaterial,
        Mesh: THREE.Mesh, Texture: THREE.Texture, DoubleSide: THREE.DoubleSide, CustomBlending: THREE.CustomBlending, MaxEquation: THREE.MaxEquation, SRGBColorSpace: THREE.SRGBColorSpace,
        mapFragment: THREE.ShaderChunk.map_fragment, // #396 떠오르는 동안 흐림(텍스처 읽기에 단계 치우침)
      };
      hipsStars.mode = hipsStarsFromQuery(window.location.search);
      hipsStars.level = HIPS.starDim;
      tune.add('망원 사진 위 그린 별 밝기(?hipsstars=dim)', { min: 0, max: 1, step: 0.05, value: hipsStars.level }, (v) => { hipsStars.level = v; });
      // #390 사진 함께 떠오르기·미리 받기·배율 옅어짐(Q184·Q182) — 사람이 눈으로 고르는 값(HIPS를 바로 바꿈, 저장 안 됨)
      // #396 떠오르는 시간 상한 12초·흐림 정도·숨기 전 기다림·옅어지는 배율 범위를 ×20부터로 넓힘
      tune.add('망원 사진 떠오르는 시간(초)', { min: 0.5, max: 12, step: 0.5, value: HIPS.appearSec }, (v) => { HIPS.appearSec = v; });
      tune.add('망원 사진 떠오를 때 흐림(0 = 없음)', { min: 0, max: 5, step: 0.25, value: HIPS.appearBlur }, (v) => { HIPS.appearBlur = v; });
      tune.add('망원 사진 모임 기준(0~1)', { min: 0.5, max: 1, step: 0.05, value: HIPS.readyFrac }, (v) => { HIPS.readyFrac = v; });
      tune.add('망원 사진 숨기 전 기다림(초)', { min: 0, max: 4, step: 0.25, value: HIPS.hideWaitSec }, (v) => { HIPS.hideWaitSec = v; });
      tune.add('망원 사진 미리 받기 간격(초)', { min: 0.25, max: 2, step: 0.05, value: HIPS.prefetchGapSec }, (v) => { HIPS.prefetchGapSec = v; });
      // 검토 1/2: 끝이 시작보다 작아지지 않게(끝 ≥ 시작 + 10) — 사진이 한 번에 사라지지 않게
      tune.add('망원 사진 옅어지기 시작(배율)', { min: 20, max: 400, step: 5, value: HIPS.fadeZoomFrom, fix: (v) => clampFadeZoom('from', v) }, (v) => { HIPS.fadeZoomFrom = v; });
      tune.add('망원 사진 다 옅어짐(배율)', { min: 40, max: 450, step: 5, value: HIPS.fadeZoomTo, fix: (v) => clampFadeZoom('to', v) }, (v) => { HIPS.fadeZoomTo = v; });
      hipsSky = createHipsSky({ THREE: three, eqToScene, radius: STAR_RADIUS * 1.02, gain: gain > 0 && gain <= 2 ? gain : 1, anisotropy: renderer.capabilities.getMaxAnisotropy() });
      scene.add(hipsSky.group);
      updateSky();
    })
    .catch(() => {}); // 못 불러와도 지금 하늘 그대로
}

// ── 하늘 회전: 매 프레임 하늘 시계의 자리로(행렬 하나, 큐브맵은 다시 굽지 않음) ──
const skyRotation = new THREE.Matrix4();
let screenMs = screenNow(); // 화면 시각(매 프레임 stepSky가 정함)
let skyFrame = skyBaseFrame; // 그 시각의 하늘 전체(sky-clock.js skyAt)
let seam = 0; // 이음매 흐림 0~1
const eqToBaseT = transpose(eqToScene);
function stepSky() {
  const server = serverNow();
  screenMs = screenTimeMs(server, moonOrbit, skyOpt.speed);
  seam = seamDim(server, lapMs);
  skyFrame = skyAt(screenMs, moonOrbit, site);
  updateSky();
}
function updateSky() {
  const m = mulMat(skyFrame.eqToScene, eqToBaseT); // 구운 기준 → 지금 자리
  skyRotation.set(m[0][0], m[0][1], m[0][2], 0, m[1][0], m[1][1], m[1][2], 0, m[2][0], m[2][1], m[2][2], 0, 0, 0, 0, 1);
  if (starPoints) starPoints.quaternion.setFromRotationMatrix(skyRotation);
  myStarGlow.points.quaternion.setFromRotationMatrix(skyRotation); // #295 내 별 반짝임도 별과 같이
  if (constellations) constellations.lines.quaternion.setFromRotationMatrix(skyRotation);
  scene.backgroundRotation.setFromRotationMatrix(skyRotation); // 은하수 큐브맵도 같은 회전
  if (hipsSky) hipsSky.group.quaternion.setFromRotationMatrix(skyRotation); // #370 HiPS 타일도
}
// #377 하늘 구들의 가운데를 눈에 둠: 원점에 두면 눈높이·3인칭 거리만큼(최대 약 11′) 실제 방향과 어긋나
// 망원에서 동그라미(카메라 기준 실제 방향)와 사진 속 별이 수백 px 벌어짐. 행성·명소(sky-objects-view.js)와 같은 방식
function followCamera(p) {
  starPoints?.position.copy(p);
  myStarGlow.points.position.copy(p);
  constellations?.lines.position.copy(p);
  hipsSky?.group.position.copy(p);
}

// ── 지구 ──
// 크기만 연출(결정 018, 사람 11/21 밤 → 20°): 1/5 거리의 실제 크기(약 9.5°)를 약 20°로 키움 — "실제 지구는 보이는 것보다 멀리 있습니다". ?earth=real이면 실제 크기
const earthRealDeg = realEarthDeg(skyBaseFrame.distanceToEarthKm);
const earthAngleDeg = skyOpt.earthDeg === 'real' ? earthRealDeg : skyOpt.earthDeg;
const earth = createEarth({
  radius: diskSizeForAngle(earthAngleDeg, EARTH_DISTANCE) / 2,
  sample: earthPhoto,
  anisotropy: renderer.capabilities.getMaxAnisotropy(),
  fullAfter: earthFullGo.promise, // A: 4d는 망원으로 당길 때만, 그 밖에는 첫 화면 뒤(아래)
});
// #167 후속: 화질을 바꿔 'first'가 되면 그때(첫 화면이 이미 떴으면 바로) 4d를 받음. 한 번 받은 4d는 낮춰도 그대로 둠
const earthFullWhenFirst = () => afterFirst.promise.then(() => { if (preset.earthFull === 'first') earthFullGo.resolve(); });
earthFullWhenFirst();
telescopeSeen.promise.then(earthFullGo.resolve);
// #356: 처음 망원·확대로 당기면 은하수 큰 판(8192)을 한 번 받아 1.5초 크로스페이드로 바꿈(skyFade)
telescopeSeen.promise.then(() => skyBaked).then(() => {
  skyZoomed = true;
  return bakeSkyFor(preset);
});
whenFirstScreen(() => skyPreviewReady && earth.stats().baseResolution > 0).then(afterFirst.resolve);
earth.group.position.set(...earthDirScene.map((c) => c * EARTH_DISTANCE));
earth.group.position.y += EYE_HEIGHT;
earth.group.up.set(...imageUpScene); // 원판의 위쪽 = 지구 북쪽
earth.group.lookAt(camera.position); // 카메라는 회전만 하므로 한 번이면 됨
scene.add(earth.group);
// #292: 첫 화면의 히마와리 원판 사진이 뒤에 받은 지구 공으로 바뀌어 보이지 않게, 지구는 공이 나타나기 시작할 때 처음 보임(earth-first.js).
// 공을 못 받으면(실패·늦음) 원판이 대체. 숨긴 동안에도 prewarm은 숨긴 물체까지 미리 컴파일함
earth.group.visible = false;

// ── 오로라 (#13): 예보 Kp → 단계. 위치·모양은 계산, 밝기만 연출. 지구 원판과 같은 그룹에 겹침 ──
const aurora = createAurora({ radius: diskSizeForAngle(earthAngleDeg, EARTH_DISTANCE) / 2, satLonDeg: EARTH_SAMPLE.longitudeDeg });
earth.group.add(aurora.mesh); // 밤 쪽 = 시계 시각의 해 방향(그리기 고리에서 지구 그림자와 같은 값)
// ── 지구 낮밤 그림자 (Q91): 낮 사진 위에 해 방향으로 계산한 밤 쪽 ──
const earthShade = createEarthShade({ radius: diskSizeForAngle(earthAngleDeg, EARTH_DISTANCE) / 2 });
earth.group.add(earthShade.mesh);
// ── 예보로 우주 날씨 보이기(#150, Q95): 태양풍 빛(#202, 선 대신 햇살 같은 빛기둥) + 자기장 막 — 잔잔하면 둘 다 안 보임. 지구 원판 좌표(해 방향 = 지구 그림자와 같은 값) ──
// 속도·밀도·Bz는 수집기의 실제 태양풍(api /solar-wind → 화면은 /api/solar-wind, 계약 17절·#154), 색·밝기는 예보 단계. ?swviz=0으로 끄고 비교
const spaceWeatherViz = createSpaceWeatherViz({ radius: diskSizeForAngle(earthAngleDeg, EARTH_DISTANCE) / 2 });
spaceWeatherViz.setVisible(new URLSearchParams(location.search).get('swviz') !== '0');
earth.group.add(spaceWeatherViz.group);
let solarWind = null; // 마지막으로 받은 실제 태양풍(없으면 단계의 대표 값)
async function refreshSolarWind() {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(SOLAR_WIND_URL, { signal: ctrl.signal, cache: 'no-store' });
    const ok = r.ok && (r.headers.get('content-type') || '').includes('application/json');
    solarWind = ok ? (await r.json()).solar_wind ?? null : null;
  } catch {
    solarWind = null; // 응답 없음 → 단계의 대표 값
  } finally {
    clearTimeout(timer);
  }
}
refreshSolarWind();
setInterval(refreshSolarWind, 5 * 60_000); // 태양풍은 1분 값이지만 천천히 따라가므로 5분이면 충분
// Q32: 오로라 그림은 기본으로 끔(설정에서 켬). 예보 처리·문구는 그대로. 꺼져 있으면 그리지 않음
let auroraBand = null; // 마지막 예보 단계(켤 때 바로 쓰려고)
let forecastStage = null; // 마지막 예보의 오로라 단계(주소 옵션·다시 보기가 끝나면 이것으로 돌아감)
const auroraInput = document.getElementById('aurora-show');
const auroraStorage = settingsStorage();
let auroraEnabled = loadAuroraEnabled(auroraStorage);
auroraInput.checked = auroraEnabled;
aurora.mesh.visible = false;
auroraInput.addEventListener('change', () => {
  auroraEnabled = auroraInput.checked;
  saveAuroraEnabled(auroraStorage, auroraEnabled);
  aurora.setStage(auroraTarget(auroraEnabled, auroraBand));
  if (!auroraEnabled) aurora.mesh.visible = false;
});

// ── 일러스트 하늘 (#73, Q48): 하늘 배경에만 그라데이션·지구 주변 빛·옅은 성운을 더함. 기본 원본 ──
const illustSky = createIllustSky({
  radius: STAR_RADIUS * 1.15, // 별 구 바깥, 카메라 far(1.3배) 안
  earthDir: earthDirScene,
  earthRadiusRad: (earthAngleDeg / 2) * DEG,
});
scene.add(illustSky.mesh);
const skyInput = document.getElementById('sky-style');
let skyStyle = preset.illust ? loadSkyStyle(auroraStorage) : 'original'; // #99 A·B: 일러스트 하늘 끔(저장값은 그대로 둠)
let skyMix = skyTarget(skyStyle); // 처음 열 때는 저장된 설정 그대로(페이드는 바꿀 때만)
skyInput.value = skyStyle;
const skyCredit = document.getElementById('credit-illust');
skyCredit.hidden = skyStyle !== 'illust';
skyInput.addEventListener('change', () => {
  skyStyle = skyInput.value === 'illust' ? 'illust' : 'original';
  saveSkyStyle(auroraStorage, skyStyle);
  skyCredit.hidden = skyStyle !== 'illust';
});

// ── 빛과 바다 돔(#48, 연출): 언덕·해변·파도·수면 반사. 반짝임은 sun 방향을 따라감 ──
// 빛은 해를 따라(Q91, day-night.js sceneLight): 해 = 시계 시각의 해 쪽에서, 지평선 아래면 꺼짐·낮으면 따뜻하게.
// 지구광 = 바다 돔의 지구 쪽 빛(sea.js)을 지구 밝은 비율만큼(결정 011), 별빛(주변광) = 밤에도 조금
const sun = new THREE.DirectionalLight(0xffffff, 2.2);
sun.position.set(80, 60, 200);
scene.add(sun);
const regolith = createRegolith(); // #42: 돔 안 땅과 돔 바깥 실제 지형이 같은 달 표면 사진·색을 나눠 씀
const sea = createSea({ renderer, sunLight: sun, earthPosition: earth.group.position, regolith, reflectionRatioNow: () => reflectionRatio(window.devicePixelRatio, preset), pointRatio: POINT_RATIO }); // #312
scene.add(sea.group);
// 돔 가장자리(#148, Q96): 옅은 유리막(비스듬히 볼수록 밝음) + 수평선 위 얇은 안개 띠 — 바다와 우주의 경계
const domeEdge = createDomeEdge();
domeEdge.mesh.visible = new URLSearchParams(location.search).get('domeedge') !== '0'; // ?domeedge=0: 전후 비교
scene.add(domeEdge.mesh);
// 달 탐사 조형물(#233): 돔 안 빈 땅, 놓은 자리는 연출. ?monuments=0: 전후 비교(그리지 않음)
const monuments = createMonumentsView(scene, landHeight, { visible: new URLSearchParams(location.search).get('monuments') !== '0' });
// 돔 바깥 땅(#42): 실제 고요의 바다 지형. 돌아서 언덕 너머를 보면 보임. 화질은 ?terrain=low|high (기본 high)
// #99: 화질 묶음에서(?terrain=low|high는 그대로 먹음). #167 후속: 화질을 바꾸면 quality-swap.js가 새 지형으로 바꿔치기 → let
let moonTerrain = createMoonTerrain({ renderer, regolith, detail: preset.terrain });
let terrainSwap = null; // 바꿔치기 중인 지형(그리기 고리가 update, 아래 applyHeavy가 만듦)
scene.add(moonTerrain.mesh);
const seaSound = createSeaSound({ calmVariant: calmSoundFromQuery(window.location.search) }); // #158: 잔잔 소리 시안 ?calmsound=1|2
// #113 우주 날씨 연출(결정 014): 예보 단계(계약 12절 경계)가 바다 분위기를 몇 분에 걸쳐 천천히 바꿈.
// 주소 옵션 ?sea=calm|active|storm 이면 예보 대신 그 단계로 고정(시연용, 표시에 '주소 옵션'을 붙임)
const seaMood = createMoodState();
const seaStoreView = settingsStorage();
let seaView = loadSeaView(seaStoreView); // #202 ⑤: 설정 '우주 날씨 보기'
let { mood: seaFixed, from: seaFixedFrom_ } = seaFixedFrom(window.location.search, seaView);
const seaMoodEl = document.getElementById('sea-mood');
let seaMoodText = null;
let seaMoodTimer = 0;
function showSeaMoodText(text) {
  if (text === seaMoodText) return;
  const first = seaMoodText === null;
  seaMoodText = text;
  clearTimeout(seaMoodTimer);
  seaMoodEl.classList.add('fading'); // 문구도 천천히 사라졌다 바뀜(결정 008)
  seaMoodTimer = setTimeout(() => { seaMoodEl.textContent = text; seaMoodEl.classList.remove('fading'); }, first ? 0 : 1500);
}
// #86 지난 폭풍 다시 보기: 켜져 있으면 예보·주소 옵션 대신 2024-05-10 폭풍 날 모델 예보를 20초에 한 블록씩
let lastForecast = null; // 마지막으로 받은 예보 응답(다시 보기를 끄면 이것으로 돌아감)
// #187(결정 018 04:45): 화면 시각의 오로라 Kp(실제 관측)·바다 Kp(그때 모델 예보). 관측소(계약 15절)를 5분마다 받음.
// 가짜 응답(개발·시연)일 때는 쓰지 않음 → 지금 예보 그대로
let observatory = null;
let screenWx = { aurora: null, sea: null, block: null };
async function refreshObservatory() {
  try {
    const r = await fetch(OBSERVATORY_URL, { cache: 'no-store' });
    const ok = r.ok && (r.headers.get('content-type') || '').includes('application/json');
    observatory = ok ? parseObservatory(await r.json()) : observatory; // 못 받으면 지난 것 유지
  } catch { /* 유지 */ }
}
refreshObservatory();
setInterval(refreshObservatory, 5 * 60_000);
/** 매 프레임: 화면 시각이 다른 블록으로 넘어가거나 값이 바뀌면 바다·오로라 목표를 다시 정함 */
function stepScreenWeather() {
  const live = fc.source.value === 'live';
  const next = live ? screenKp(observatory, nowForecastKp(lastForecast), screenMs) : { aurora: null, sea: null, block: null };
  if (next.block === screenWx.block && next.aurora === screenWx.aurora && next.sea === screenWx.sea) return;
  screenWx = next;
  refreshSeaMood();
}
let replayStartMs = null; // 다시 보기를 켠 시각(performance.now), null = 꺼짐
let replayIndex = -1;
function refreshSeaMood() {
  if (replayStartMs !== null) {
    seaMood.setTarget(moodFromForecast(replayResponse(replayIndex)));
    showSeaMoodText(bottomLabel(replayIndex));
    applyAuroraBand();
    return;
  }
  // #187: 화면 시각에 모델이 냈던 예보(관측소 블록, screen-weather.js). 모르면 지금 예보
  const useScreen = !seaFixed && screenWx.sea !== null;
  seaMood.setTarget(seaFixed ?? (useScreen ? moodFromKp(screenWx.sea) : moodFromForecast(lastForecast)));
  showSeaMoodText(bottomLabel(-1)); // #312 ⑦ 우주 날씨 연출 단계는 출처 패널에만
  applyAuroraBand();
}
const applySeaForecast = (res) => { lastForecast = res; refreshSeaMood(); };
// ③ 오로라 고리(#150, Q95): 주소 옵션(?sea=)·지난 폭풍 다시 보기 때도 같은 단계의 Kp로(위치는 기존 Kp → 위도 관계 그대로)
function overrideKp() {
  if (replayStartMs !== null && replayIndex >= 0) return replayResponse(replayIndex).forecast.kp;
  return seaFixed ? MOOD_KP[seaFixed] : null;
}
function applyAuroraBand() {
  const kp = overrideKp();
  // #187: 화면 시각의 실제 관측 Kp(확정 전 최근 블록은 예보). 모르면 지금 예보의 단계
  const stage = kp !== null ? kpToStage(kp) : (screenWx.aurora !== null ? kpToStage(screenWx.aurora) : forecastStage);
  auroraBand = bandFor(stage === null ? null : AURORA_STAGES[stage]);
  aurora.setStage(auroraTarget(auroraEnabled, auroraBand));
}
function setReplay(on) {
  replayStartMs = on ? performance.now() : null;
  replayIndex = on ? 0 : -1;
  seaMood.setStepSec(REPLAY_STEP_SEC); // 끌 때도 같은 빠르기로 돌아오고, 도착하면 평소(3분)로(stepReplay)
  refreshSeaMood();
}
function stepReplay() {
  if (replayStartMs === null) {
    if (seaMood.level === moodLevel(seaMood.target)) seaMood.setStepSec(STEP_SEC);
    return;
  }
  const i = replayIndexAt((performance.now() - replayStartMs) / 1000);
  if (i !== replayIndex) { replayIndex = i; refreshSeaMood(); }
}
const replayInput = document.getElementById('replay');
replayInput.checked = replayFromSearch(window.location.search);
replayInput.addEventListener('change', () => setReplay(replayInput.checked));
// #202 ⑤: 설정 '우주 날씨 보기'(실제 예보 / 잔잔 / 활동 / 폭풍, 저장). 주소 옵션 ?sea=가 있으면 그것이 먼저라 잠가 둠
const seaViewSel = document.getElementById('sea-view');
seaViewSel.value = seaView;
if (seaFixedFrom_ === 'url') { seaViewSel.disabled = true; seaViewSel.title = '주소 옵션(?sea=)이 먼저 적용 중'; }
seaViewSel.addEventListener('change', () => {
  seaView = seaViewSel.value;
  saveSeaView(seaStoreView, seaView);
  ({ mood: seaFixed, from: seaFixedFrom_ } = seaFixedFrom(window.location.search, seaView));
  weatherVoice.onForecast(voiceForecast(lastLiveForecast, seaFixed)); // #312 ⑨ 고른 단계의 예보를 한 번(실제 예보로 돌아가면 그 예보)
  refreshSeaMood(); // 바다는 평소처럼 천천히(한 단계 3분) 바뀌고, 오로라·막·태양풍도 같은 단계로
});
if (replayInput.checked) setReplay(true);
else refreshSeaMood(); // 예보가 오기 전에는 잔잔(계약 12절: 응답 없음 = 잔잔)
const ambient = new THREE.AmbientLight(0x8899bb, 0.12);
scene.add(ambient);
/** 매 프레임: 시계 시각의 해 → 원판 좌표·장면 방향, 지구 그림자·구름·오로라·해·빛에 같은 값 */
const sunNow = { disc: [0, 0, 1], scene: [0, 0, 1], lit: 1, elevDeg: 0 };
let eclipseNow = { sepDeg: 180, cover: 0, sunXY: [0, 0], bend: 0.24 }; // #90 해가 그려진 지구 뒤로 들어간 정도(매 프레임)
const magPoleEcef = latLonToEcef(AURORA.magPole.latDeg, AURORA.magPole.lonDeg);
function stepSunLight() {
  // 해는 실제 천체력(14° 고정 연출 없앰, #187) — 해 한 바퀴의 절반은 지평선 아래(밤, 땅은 지구빛)
  sunNow.disc = skyFrame.disc;
  sunNow.scene = skyFrame.sunScene;
  sunNow.lit = skyFrame.lit;
  sunNow.elevDeg = elevationDeg(sunNow.scene);
  earthShade.setSunDisc(sunNow.disc);
  aurora.setSunDisc(sunNow.disc); // #176: 오로라 밤 쪽도 같은 시계
  aurora.setPoleDisc(eqToDisc(ecefToEq(magPoleEcef, screenMs), skyFrame.discBasisEq)); // 자기극도 지구와 함께 돎
  const L = sceneLight(sunNow.elevDeg, sunNow.lit);
  // #90 일식: 가림은 그려진 지구 크기에 맞춤(연출 — 해 원판이 지구 뒤로 들어가는 모습과 빛을 맞춤), 가린 비율만큼 햇빛이 줄어듦(물리 그대로)
  eclipseNow = sunBehindEarth(sunNow.disc, earthAngleDeg, earthRealDeg);
  sun.position.set(...sunNow.scene.map((c) => c * 200));
  sun.intensity = L.sun * (1 - eclipseNow.cover);
  sun.color.setRGB(...L.sunColor);
  sea.parts.earthLight.intensity = L.earth;
  ambient.intensity = L.ambient;
}

// ── 설정: 감도(기본 0.7, 사람 11/23 #274), 움직임 줄이기 (이 브라우저에만 저장) ──
const settings = { sensitivity: 0.7, reduced: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false };
try {
  const saved = JSON.parse(settingsStorage().getItem('dalmeong.look') || '{}');
  if (Number.isFinite(saved.sensitivity)) settings.sensitivity = clamp(saved.sensitivity, 0.25, 2);
  if (typeof saved.reduced === 'boolean') settings.reduced = saved.reduced;
} catch { /* 저장소를 못 쓰면 기본값 */ }
const save = () => {
  try { settingsStorage().setItem('dalmeong.look', JSON.stringify(settings)); } catch { /* 무시 */ }
};
const sensInput = document.getElementById('sensitivity');
const sensValue = document.getElementById('sensitivity-value');
const reducedInput = document.getElementById('reduced-motion');
sensInput.value = String(settings.sensitivity);
sensValue.textContent = `${settings.sensitivity.toFixed(2)}×`;
reducedInput.checked = settings.reduced;
sensInput.addEventListener('input', () => {
  settings.sensitivity = Number(sensInput.value);
  sensValue.textContent = `${settings.sensitivity.toFixed(2)}×`;
  save();
});
reducedInput.addEventListener('change', () => {
  settings.reduced = reducedInput.checked;
  save();
});
const settingsToggle = document.getElementById('settings-toggle');
settingsToggle.addEventListener('click', () => {
  const panel = document.getElementById('settings');
  panel.hidden = !panel.hidden;
  settingsToggle.setAttribute('aria-expanded', String(!panel.hidden));
});
// #274: 나침반 옆 '하늘 보기' 버튼 → 오른쪽 아래 🔭 '하늘 보기' 창을 엶(#312 ⑧, 목록·동작은 그대로). 단추 줄은 아래에서 만들어짐
let sideButtons = null;
document.getElementById('sky-list-open')?.addEventListener('click', () => { sideButtons?.set('sky-list'); });

// ── 오로라 예보: 기본은 실제 서버 /forecast. 가짜 응답은 개발 서버(vite dev)나 주소에 ?demo가 있을 때만 ──
const FORECAST_POLL_MS = 60_000;
const FORECAST_TIMEOUT_MS = 5_000;
const fc = {
  source: document.getElementById('fc-source'),
  kp: document.getElementById('fc-kp'),
  kpValue: document.getElementById('fc-kp-value'),
  prev: document.getElementById('fc-prev'),
};
const demo = isDemoMode({ dev: import.meta.env.DEV, search: window.location.search });
if (demo) {
  // 예보 미리보기 칸(#fc-demo)이 보이는 때는 개발·시연 묶음과 같이 ?dev=1일 때만(settings-layout.js)
  fc.source.value = 'ok'; // 시연: 서버 없이도 보이게 가짜 정상에서 시작(화면에 "가짜 응답" 표시)
}
async function fetchForecast() {
  // 응답 없음·5xx·시간 초과·JSON 아님은 모두 null → "예보를 받지 못함"
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FORECAST_TIMEOUT_MS);
  try {
    const r = await fetch(FORECAST_URL, { signal: ctrl.signal, cache: 'no-store' });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
const FORECAST_FADE_MS = 1200; // CSS #forecast transition과 같게
const forecastBox = document.getElementById('forecast');
// api 끊김(#196): 예보 받기가 실패하면 /api/health를 확인하고, 두 번 연달아 실패하면 위 가운데 연결 띠에(room 끊김과 같은 띠, 사람 11/21)
const connBand = mountConnBand();
const netLine = createNetLine((show) => connBand.setApi(show));
let shownText = null;
let fadeTimer = 0;
let hudForecastView = null; // #169: 1인칭 HUD가 숨긴 예보 상자 대신 보여 줄 상태(계약 3·5절)
function showForecast(view, fake) {
  hudForecastView = hudForecastState(view, fake); // 가짜 응답 표시도 HUD로(Codex d80b129 지적 2)
  // 오로라는 바로(끔은 즉시, 단계 사이는 30초 보간 — aurora-geo.js), 문구는 천천히 사라졌다 바뀐 뒤 나타남
  forecastStage = view.stage;
  applyAuroraBand(); // 주소 옵션·다시 보기 중이면 그 단계가 이김
  const lines = forecastLines(view, fake); // ok는 머리 줄에 요약(Kp·대상), 자세한 줄은 마우스를 올리면
  const text = lines.join('\n');
  if (text === shownText) return;
  const first = shownText === null;
  shownText = text;
  clearTimeout(fadeTimer);
  forecastBox.classList.add('fading');
  fadeTimer = setTimeout(() => {
    ['forecast-headline', 'forecast-detail', 'forecast-fake'].forEach((id, i) => {
      document.getElementById(id).textContent = lines[i];
    });
    forecastBox.classList.remove('fading');
  }, first ? 0 : FORECAST_FADE_MS);
}
// ── 달 라디오 우주 날씨 예보 방송(#87): 실제 예보가 새로 나오면 한 번, 차분한 브라우저 음성. 설정에서 끔 ──
// #181: AI 음성 파일은 달 라디오 버스(음악 채널 → 헬멧 울림, 전체·음악 음량 따름)로. 소리 장치가 아직 없거나 못 받으면 false → 브라우저 음성
const voicePlayer = createVoiceFilePlayer({ getAudio: peekHelmetAudio, volume: WX_VOICE.volume });
const voiceStorage = settingsStorage();
const weatherVoice = createWeatherVoice({
  isEntered: () => document.body.classList.contains('entered'),
  on: loadVoiceOn(voiceStorage),
  master: () => sliderToGain(loadVolumes(settingsStorage()).master), // #169: 전체 음량이 예보 목소리에도
  playFile: voicePlayer.play, stopFile: voicePlayer.stop, voiceBase: WEATHER_VOICE_FILES.base, // #181 미리 만든 AI 음성
});
let lastLiveForecast = null;
const wxVoiceInput = document.getElementById('wx-voice');
wxVoiceInput.checked = weatherVoice.on;
wxVoiceInput.addEventListener('change', () => {
  weatherVoice.setOn(wxVoiceInput.checked);
  saveVoiceOn(voiceStorage, wxVoiceInput.checked);
});
// 들어 보기: 지금 보이는 예보(가짜 응답 설정이면 그것)로 바로 한 번 — 목소리가 차분한지 확인용
document.getElementById('wx-voice-test').addEventListener('click', (e) => {
  e.preventDefault();
  const res = fc.source.value === 'live' ? voiceForecast(lastLiveForecast, seaFixed)
    : fc.source.value === 'unreachable' ? null : fakeForecast({ status: fc.source.value, kp: Number(fc.kp.value), withForecast: fc.prev.checked });
  weatherVoice.testSpeak(res);
});

// 최신 요청의 결과만 연결 띠에(늦게 온 예전 성공이 끊김 알림을 지우지 않게, Codex 57ef562·f1eab10)
const forecastRequests = createLatestReport((ok) => netLine.report(ok));
async function refreshForecast() {
  const mode = fc.source.value;
  fc.kpValue.textContent = Number(fc.kp.value).toFixed(2);
  if (mode === 'live') {
    const { res, isLatest } = await forecastRequests.fetch(fetchForecast);
    if (isLatest) {
      applySeaForecast(res); // 바다를 먼저: 오로라 쪽 오류(#64)가 나도 바다는 예보를 따름
      showForecast(forecastView(res), false); // 그사이 설정이 바뀌었으면 버림
    }
    lastLiveForecast = res;
    weatherVoice.onForecast(voiceForecast(res, seaFixed)); // 실제 예보만 방송(가짜 응답은 '들어 보기'로만). #312 ⑨ 단계를 고정했으면 그 단계로
    return;
  }
  forecastRequests.skip(); // 가짜 응답으로 바꾸면 앞서 보낸 실시간 요청의 답은 버림
  const res = mode === 'unreachable' ? null : fakeForecast({ status: mode, kp: Number(fc.kp.value), withForecast: fc.prev.checked });
  applySeaForecast(res);
  showForecast(forecastView(res), true);
}
for (const input of [fc.source, fc.kp, fc.prev]) input.addEventListener('input', refreshForecast);
refreshForecast();
setInterval(() => { if (fc.source.value === 'live') refreshForecast(); }, FORECAST_POLL_MS);

// ── 둘러보기: 입장 후 드래그(느리게) + 휠 확대 ──
const look = createLookState({ yawDeg: 0, pitchDeg: startPitchDeg(EARTH_ELEVATION_DEG, baseFov), fovDeg: baseFov }); // 지구가 화면 위쪽 1/3에(사람 11/21)
let entered = false;
const canvas = renderer.domElement;
// 마우스 한 가지 방식(사람 결정 11/22, 결정 018 · #202): 잠금 없음. 왼쪽 끌기 = 둘러보기(움직인 방향 그대로 — 오른쪽 끌기와 같은 방향, 사람 11/23 22시),
// 오른쪽 끌기 = 3인칭에서 카메라만 내 둘레를 돎(#161, 고개·몸·보내는 값은 그대로, 놓으면 약 2초에 돌아옴), 휠 = 확대.
// 터치는 예전 끌기 그대로. 큰 이동값 거르기·짧은 클릭 여유는 pointer-look.js
const orbit = createOrbit();
// 감도 1에서 1px당 도는 각도. #300: 오른쪽 끌기만 빠르게(왼쪽은 그대로) — 두 끌기를 따로 고름(#274의 '같은 감도 하나'에서 바뀜)
tune.add('오른쪽 끌기 빠르기(°/px, 감도 1)', { min: 0.03, max: 0.6, step: 0.01, value: ORBIT.degPerPx }, (v) => { ORBIT.degPerPx = v; });
tune.add('왼쪽 끌기 빠르기(°/px, 감도 1)', { min: 0.03, max: 0.3, step: 0.01, value: LOOK.dragDegPerPx * POINTER.gain }, (v) => { POINTER.gain = v / LOOK.dragDegPerPx; });
tune.add('자기장 막 진하기(활동·폭풍)', { min: 0, max: 1.5, step: 0.05, value: SHELL_DIM.k }, (v) => { SHELL_DIM.k = v; }); // #312 ⑩ 임시 0.6
tune.add('오로라 진하기(활동·폭풍)', { min: 0, max: 1.5, step: 0.05, value: AURORA_DIM.k }, (v) => { AURORA_DIM.k = v; }); // #312 ⑪ 임시 0.6
tune.add('잔잔 파도 높이(너울 배율)', { min: 0.2, max: 0.95, step: 0.05, value: MOOD_PARAMS.calm.swell }, (v) => { MOOD_PARAMS.calm.swell = v; }); // #274
tune.add('분사 최대 시간(초)', { min: 0.5, max: 1, step: 0.05, value: JET.maxSec }, (v) => { JET.maxSec = v; }); // 2단 점프식(#274)
tune.add('오른쪽 끌기 복귀(초)', { min: 0.8, max: 15, step: 0.1, value: ORBIT.returnSec }, (v) => { ORBIT.returnSec = v; });
const moveOrbit = (dx, dy) => orbitMove(orbit, dx, dy, { sensitivity: settings.sensitivity, lookPitch: look.pitch });
const camlog = camlogEnabled(window.location.search) ? createCamLog() : null; // ?camlog=1 진단 기록(#202 ⑥)
let pointerLook = null;
let orbitFade = 0; // 지난 프레임의 1인칭 섞임(room.blend) — 둘레 각도를 그만큼 줄임
if (camlog) mountCamLogButton(camlog, () => ({ ua: navigator.userAgent, size: `${window.innerWidth}×${window.innerHeight}`, sensitivity: settings.sensitivity }));
const endOrbit = () => { orbitRelease(orbit); if (pointerLook?.gesture === 'orbit') pointerLook.end(); };
pointerLook = installPointerLook({
  target: canvas, look, settings, baseFov: () => baseFov, isActive: () => entered,
  orbit: { press: () => orbitPress(orbit, { mode: room.view, blend: room.blend }), move: moveOrbit, release: () => orbitRelease(orbit) },
  log: camlog ? (e) => camlog.input(e) : null,
  // #346 ② 휴대폰 두 손가락 벌리기 = 휠 당기기와 같은 길(3인칭 다가가기 → 1인칭 → 망원)
  pinch: { telePerPx: ZOOM.telePerPx, wheel: (deltaY) => room.wheel(deltaY, teleSpanPx()) },
});
const hintEl = document.getElementById('hint');
if (hintEl) hintEl.textContent = KEY_HINT; // #294 자세한 키는 조작 키 창(KEY_HELP)으로 모음
installScreenOnly({ isEntered: () => entered }); // #274: 입장 뒤 오른쪽 클릭 메뉴 막기(글 입력 칸 예외), H = 화면만 보기
// #346 ①: iOS Safari는 viewport 확대 금지를 무시하고 두 손가락 확대를 'gesture' 이벤트로 보냄 → 페이지 확대만 막음(다른 브라우저에는 없는 이벤트)
document.addEventListener('gesturestart', (e) => e.preventDefault());
/** 망원 구간 길이(휠 px): 기본 시야 → 가장 좁은 시야 */
const teleSpanPx = () => Math.log(baseFov / minFovDeg(baseFov, true)) / ZOOM.telePerPx;
canvas.addEventListener(
  'wheel',
  (e) => {
    if (!entered) return;
    e.preventDefault();
    // 줄 단위 휠은 픽셀로 환산. 휠 한 줄(Q57): 3인칭은 머리 쪽으로 다가가다 1인칭(헬멧 안)으로, 1인칭은 계속 당기면 망원(결정 015).
    // 반대로 굴리면 망원이 풀리고 더 굴리면 3인칭으로. 시야 목표는 그리기 고리에서 room.fovScale로
    // Q126: 오른쪽 버튼으로 도는 중이면 휠은 내 헬멧 쪽으로 다가가기(orbit-look.js), 평소 휠은 그대로
    if (orbitWheel(orbit, e.deltaY * (e.deltaMode === 1 ? 33 : 1))) return;
    room.wheel(e.deltaY * (e.deltaMode === 1 ? 33 : 1), teleSpanPx());
  },
  { passive: false },
);

// ── 입장 + room 연결(#10: 다른 사람 아바타·헬멧 표정·걷기) ──
// #70 ④: 바이저에 앞 풍경 반사(낮은 해상도 큐브 카메라, 가끔·한 면씩). 설정 '바이저 반사'
const visorReflect = createVisorReflection({ renderer, scene, far: STAR_RADIUS * 1.3 });
mountVisorSetting(visorReflect);
let radio = null; // 아래에서 만듦. room이 서버 시계를 새로 정하면 음악 위치를 바로 맞춤(계약 4절)
room = createRoom({ scene, camera, look, settings, eyeHeight: EYE_HEIGHT, visorEnv: () => visorReflect.envMap, onClock: () => radio?.resync(), camOffset: () => orbitOffset(orbit, orbitFade), camApproach: (cam, head) => orbitApproach(orbit, cam, head), band: connBand }); // 3인칭 기본·V로 1인칭, 카메라 x·z·높이는 room이
// #99: 측정 모드(?bench=1)·아바타 시험 장면(?crowd=N) — room 서버 없이 가짜 사람을 실제 아바타 코드로
const benchOpt = benchFromQuery(window.location.search);
const tourMode = tourFromQuery(window.location.search); // #170 측정 투어(?bench=tour | tour-quick)
const benchCrowd = benchOpt.crowd > 0 || tourMode ? createBenchCrowd(scene, { count: tourMode ? TOUR_CROWD : benchOpt.crowd }) : null;
const enterBtn = document.getElementById('enter');
let wakeAt = null; // Q135: 밝아지기 시작한 시각(ms) — 그때부터 2.5초에 걸쳐 화면이 밝아짐(wake.js)
// #170 ③(사람 승인 11/22) '준비가 끝난 뒤 보여 주기': 들어가면 어두운 채로 셰이더 미리 컴파일·텍스처 미리 올리기·은하수 굽기 →
// 프레임 간격이 고르게 되면 그때 밝아지기 시작(ready-gate.js, 최대 6초). 처음 뒤돌아볼 때 끊김(②)도 같은 미리 컴파일로
let readyGate = null;
let prewarmStats = null;
function startReady() {
  readyGate = createReadyGate(performance.now() / 1000);
  const warm = prewarm({ renderer, scene, camera, composer }).then((r) => { prewarmStats = r; });
  // 첫 화면 뒤 받은 사진도 올림. 하나가 실패해도 나머지가 끝날 때까지 기다림(늦으면 최대 6초 뒤 보임)
  markTasksDone(readyGate, [warm, skyBaked.then(() => uploadTextures(renderer, scene)), globeShown]);
}
enterBtn.addEventListener('click', () => {
  entered = true;
  startReady();
  document.body.classList.add('entered');
  if (seaSoundInput.checked) seaSound.setEnabled(true); // #202 ⑤: 파도 소리 기본 켜짐 — 입장 클릭 안이라 소리가 허락됨(8초에 걸쳐 커짐)
  room.start(); // #10: 함께하는 공간에 접속
  // #202 ⑤(사람 11/21 밤): 헬멧 숨소리는 뺌 — 파도처럼 들려 파도 소리가 둘로 들렸음. 눈에 보이는 숨(김 서림·우주복 숨·자리 빛)은 공통 숨 시계(Q76) 그대로
  getHelmetAudio(); // 소리 장치는 입장 클릭 안에서 만들어 둠(음악·파도·표정 소리)
  spaceSound.start(); // #49: 달 라디오 버스로 우주 날씨 소리(클릭 안이라 소리 장치가 허락됨)
  // #180(Q111): 공용 음악이 저절로 18초에 걸쳐 아주 천천히(끈 적 있으면 고요). 클릭 안이라 소리가 허락됨. 측정 모드는 소리 없이
  if (!benchOpt.on && !tourMode) radio?.autoStart();
});

// ── 우주 폭풍을 바다 말고도(#49, 결정 017 Q82): 바다 분위기와 같은 신호(seaMood.level)를 받음 ──
// ① 달 라디오 우주 날씨 소리: 실제 코러스 녹음, 단계가 높을수록 조금 더(설정에서 끔)
// 헬멧 버스(#70)의 '음악' 채널로 — 설정 '소리'의 음악 음량을 따르고 헬멧 안 잔향을 지남
const spaceSound = createSpaceWeatherSound({
  context: () => getHelmetAudio()?.context() ?? null,
  output: () => getHelmetAudio()?.input('music') ?? null,
});
// #163(Q105): 활동·폭풍에서 이 소리가 처음 들릴 때 한 번만 흐린 한 줄(무슨 소리인지, 끌 수 있음)
const soundHint = createSoundHint();
const soundHintEl = document.getElementById('sound-hint');
soundHintEl.textContent = SOUND_HINT.text;
const spaceSoundInput = document.getElementById('space-sound');
spaceSoundInput.addEventListener('change', () => spaceSound.setEnabled(spaceSoundInput.checked));
// ② 바이저 반짝임: 폭풍 때만 드물고 작고 부드럽게(설정에서 끔)
const visorSparkle = createVisorSparkle();
mountSparkleSetting(visorSparkle);
enterBtn.focus();

// ── 달 라디오 (#11): 입장하면 함께 듣는 공용 곡이 저절로 아주 천천히(#180, 끄면 기억해서 다음에도 고요) ──
// #281 달 라디오와 YouTube는 겹쳐 들리지 않게, room에 듣는 채널(YouTube = −1) 알림(listen-switch.js, 계약 21절)
// #312 ⓑ 게임 음량(전체 × '노래·우주 소리')을 YouTube 플레이어 음량에도 — 슬라이더를 움직이면 volume-ui.js가 알림
let myYouTube = null;
let gameVol = loadVolumes(settingsStorage());
window.addEventListener('dalmeong-volume', (e) => { gameVol = e.detail; myYouTube?.setVolume(); });
({ radio } = connectListening({
  mountRadio: (o) => mountRadio({ serverNow: () => room.serverNow(), ...o }), // 공용 곡 = 채널을 서버 시각으로 계산(#182, 계약 21절)
  mountYouTube: (o) => (myYouTube = mountMyYouTube(undefined, { ...o, volumeGain: () => channelGain(gameVol, 'music') })), // #182 '내 음악' YouTube: 라디오 상자 안, 나만 듣는 플레이어(링크·추천, 자동 재생 없음)
  sendChannel: (ch) => room.setChannel(ch),
}));
setFaceKeySource(() => radio?.currentTrack()?.key); // #274 표정 소리를 지금 곡 조성의 5음계로(모르면 「달빛」 D♭장조)
// #70 ①: 오른쪽 아래(라디오·표정 줄·프레임·안내)를 한 줄로 쌓고, 설정 패널이 그 위에서 끝나게
sideButtons = mountSideButtons(document, { toggles: [{ id: 'constellations', icon: '✦', label: '별자리', initial: constellationsOn, onChange: setConstellationsOn }] }); // #294 오른쪽 아래 라디오·표정·조작 키 단추 — 누르면 창이 열림(dock보다 먼저)
mountHudDock();
mountVolumeSettings(); // #70 ②: 설정 '소리' — 전체·음악·외부 마이크·표정 소리 음량(숨소리는 #202 ⑤에서 뺌)

// 출처 '연출' 칸의 태양풍 문구는 지금 쓰는 값에 따라(실제 관측 / 단계별 대표값) — 바뀔 때만 고침(Codex dec50e7 ②)
let windCreditShown = null;
function showWindCredit(source) {
  if (source === windCreditShown) return;
  windCreditShown = source;
  const node = document.getElementById('credit-sw');
  if (node) node.textContent = ` · ${spaceWeatherCredit(source)}`;
}
// ── 출처 패널: 실제 사진 / 계산 / 연출 ──
function link(href, text) {
  const a = document.createElement('a');
  a.href = href;
  a.textContent = text;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}
/**
 * 출처 패널 맨 위 '쉽게 보기': 지금 몇 배속 한 줄 + 실제·계산·연출 짧은 목록(값은 지금 쓰는 값에서).
 * supply = { earth, sun } 사진 공급 상태({ live, atUtc } — 샘플이면 샘플·촬영 시각, Codex 0151195 ①). 상태가 바뀌면 다시 부름
 */
let plainKey = '';
function fillPlainCredits(supply = {}) {
  const key = JSON.stringify(supply);
  if (key === plainKey) return;
  plainKey = key;
  document.getElementById('plain-time').textContent = timeLine({ speed: skyOpt.speed, ...moonOrbit });
  const groups = plainGroups({
    distanceKm: skyOpt.distanceKm, earthRealDeg, earthDeg: earthAngleDeg, speed: skyOpt.speed,
    jumpGravity: JUMP_KIND === 'dome' ? MOTION.gravity : null, lunarG: LUNAR_G,
  }, supply);
  const list = document.getElementById('plain-list');
  list.replaceChildren();
  for (const g of groups) {
    const dt = document.createElement('dt');
    dt.className = `k-${g.kind}`;
    dt.textContent = g.label;
    const dd = document.createElement('dd');
    dd.textContent = g.items.join(' · ');
    list.append(dt, dd);
  }
}
/**
 * #385 DSS 사진(내 별 카드·망원 하늘 시험판) 출처: 권리자(건판별 저작권 고지)·라이선스·보증 없음·원본 안내·바꾼 것·STScI 공식 출처 문단.
 * 영어 문구는 sources.js DSS_CREDIT(1차 자료 원문 그대로). 길어서 '자세한 출처·계산' 안에서 한 번 더 접어 둠
 */
function fillDssCredit(box) {
  const sum = document.createElement('summary');
  sum.textContent = 'DSS 사진(내 별 카드·망원 하늘) 권리자·공식 출처 문단';
  const p = (...parts) => { const e = document.createElement('p'); e.append(...parts); return e; };
  box.replaceChildren(
    sum,
    p(link(DSS_CREDIT.license.url, DSS_CREDIT.license.name), ' (', link(DSS_CREDIT.legalUrl, '법률 문구'), `) · ${DSS_CREDIT.use} · ${DSS_CREDIT.asIs} · 원본 안내 `, link(DSS_CREDIT.copyrightUrl, 'STScI DSS Copyright')),
    p(`바꾼 것: CDS가 색 입히고 HiPS로 나눔(${DSS_CREDIT.previous}) → 달멍은 내 별 카드에 잘라 받아 보이고, 망원 하늘(?hips=1)에서는 하늘 구에 다시 펴서 붙이고(재투영) 아주 어두운 바탕(sRGB 6/255)을 조금 뺌, 확대할수록 사진만 서서히 옅어져 그린 하늘로 넘어감(기본 ×50~×190, #390·#396), 떠오를 때는 흐린 채로 천천히(#396)`),
    p('권리자(건판별, 원문 — 컬러 DSS는 원 건판의 권리를 그대로 가짐): ', DSS_CREDIT.holders.map((h) => `${h.plates} ${h.text}`).join(' · ')),
    p('공식 출처 문단(', link(DSS_CREDIT.ackUrl, 'STScI Mission Acknowledgements'), '): ', DSS_CREDIT.ack.join(' ')),
  );
}
function fillCredits() {
  const el = (id) => document.getElementById(id);
  el('credit-earth').textContent = earthCreditText(earthPhoto);
  el('credit-sky').append(
    '은하수: ',
    link(SKY_PANORAMA.link, SKY_PANORAMA.credit),
    ' (',
    link(SKY_PANORAMA.licenseUrl, SKY_PANORAMA.license),
    `) · ${SKY_PANORAMA.processed}`,
    ' · 혜성: 위치 = ', link('https://ssd.jpl.nasa.gov/horizons/', 'JPL Horizons'), '(지구 중심 적경·적위, 6시간 표 보간), 후보 = ',
    link('https://www.minorplanetcenter.net/iau/MPCORB/CometEls.txt', 'MPC 혜성 궤도 요소'),
    ` · 꼬리 방향 = 해 반대쪽(계산) · 망원으로 당겼을 때만 보임 · 밝기(${cometOpt.showMag}등급으로 보이게)·꼬리 길이(${cometOpt.tailAu} AU)는 연출 — 지금 가장 밝은 혜성도 약 13등급이라 맨눈엔 안 보임`,
  );
  el('credit-space').append(
    '우주 날씨 소리: ',
    link(SPACE_SOUND.link, `${SPACE_SOUND.mission} 실제 녹음(코러스·휘슬러), Credits: ${SPACE_SOUND.credit}`),
    ` · ${SPACE_SOUND.processed}`,
    ' · 예보 방송 목소리: ', link(WEATHER_VOICE_FILES.terms, WEATHER_VOICE_FILES.credit), ' — 미리 만든 파일, 없으면 브라우저 음성',
  );
  // CME(LASCO) 출처는 해(sun.js, #12)가 있는 화면에서 사진을 붙일 때 cmeCreditText()로 덧붙인다
  el('credit-stars').append(
    `별: ${STAR_CATALOG.limitMag}등급까지 · Credit: `,
    link(STAR_CATALOG.link, `${STAR_CATALOG.credit}, ${STAR_CATALOG.name}`),
    ' (',
    link(STAR_CATALOG.licenseUrl, STAR_CATALOG.license),
    ')',
  );
  el('credit-stars').append(
    document.createElement('br'),
    '내 별(망원으로 별을 골라 카드): 별 목록 8등급까지(하늘의 별 전부) ',
    link(MY_STAR_SOURCES.list.link, MY_STAR_SOURCES.list.credit), ` (${MY_STAR_SOURCES.list.license}) · 이름 `,
    link(MY_STAR_SOURCES.names.link, MY_STAR_SOURCES.names.credit), ' (', link(MY_STAR_SOURCES.names.licenseUrl, MY_STAR_SOURCES.names.license), ') · 사진 ',
    link(MY_STAR_SOURCES.photo.link, MY_STAR_SOURCES.photo.credit), ' · 안 되면 ', link(MY_STAR_SOURCES.photo2.link, MY_STAR_SOURCES.photo2.credit),
    ' · 거리·온도·크기는 시차·색지수에서 계산한 어림, 크기 비교 그림은 연출 · 내 별 반짝임·색 바꾸기(나에게만)는 연출 — 달에는 공기가 없어 실제 별은 반짝이지 않음',
  );
  fillDssCredit(el('credit-dss'));
  el('credit-constellations').append(
    '별자리: IAU 88개 이름(한국어) · 선 모양은 흔히 쓰는 관습(IAU가 정한 것은 이름·경계) · ',
    link('https://github.com/ofrohn/d3-celestial', 'd3-celestial, Copyright (c) 2015 Olaf Frohn'),
    ' (',
    link(CONSTELLATION_LICENSE_URL, 'BSD-3-Clause 전문'), // 재배포 조건·면책문 보존(Codex 1941866 ①)
    ')',
  );
  el('credit-terrain').append(
    `${MOON_TERRAIN.label}: ${MOON_TERRAIN.what} · `,
    link(MOON_TERRAIN.link, `LROC NAC DTM/정사영상, ${MOON_TERRAIN.credit}`),
    ` (${MOON_TERRAIN.license})`,
  );
  // #179 행성·명소: 사진마다 출처·이용 조건(망원으로 볼 때만 받지만 출처는 늘 보임)
  const pc = el('credit-planets');
  pc.append('행성·명소(망원): ');
  [...Object.entries(PLANET_MAPS), ...Object.entries(PLANET_CARD_PHOTOS), ...Object.entries(SKY_LANDMARK_PHOTOS)].forEach(([k, v], i) => {
    if (i) pc.append(' · ');
    pc.append(`${TARGET_NAMES[k]} `, link(v.link, v.credit), ' (', link(v.licenseUrl, v.license), ')');
  });
  pc.append(` · 안드로메다 은하는 넓게 볼 때도 맨눈 밝기 기준(전체 ${NAKED_EYE.m31.vMag}등급, NED·RC3)의 희미한 얼룩, 망원으로 당길수록 사진이 또렷하게(크기·자리는 실제)`);
  pc.append(' · 금성·천왕성·해왕성은 보이는 빛에서 무늬가 거의 없어 원반은 단색(천왕성의 옅은 고리는 그리지 않음), 천왕성·해왕성 카드에는 보이저 2호 사진');
  el('credit-calc').textContent =
    `달 궤도: 지구 적도면 원궤도 ${Math.round(skyOpt.distanceKm).toLocaleString('ko-KR')} km(진짜 거리의 1/${(384_400 / skyOpt.distanceKm).toFixed(1).replace(/\.0$/, '')}), ` +
    `케플러 3법칙으로 공전 ${(moonOrbit.siderealMs / 3.6e6).toFixed(1)}시간 · 해 한 바퀴 ${(moonOrbit.synodicMs / 3.6e6).toFixed(1)}시간 · 달에서 본 지구 자전 ${(moonOrbit.earthTurnMs / 3.6e6).toFixed(1)}시간 · ` +
    `빨리 감기 ${Math.round(skyOpt.speed)}배 하나(해 한 바퀴 ${Math.round(moonOrbit.synodicMs / skyOpt.speed / 60_000)}분, 지구 자전 ${Math.round(moonOrbit.earthTurnMs / skyOpt.speed / 60_000)}분), ` +
    `화면 시각 = 지금 − ${(moonOrbit.synodicMs / 3.6e6).toFixed(0)}시간 × (1 − 바퀴 위치) · 관측 자리 = 지구가 ${EARTH_ELEVATION_DEG}°로 뜨는 달 가장자리 위도 ${skyOpt.latDeg}°(낮의 길이는 계절을 따름, 지구 북쪽은 위에서 조금 기욺) · ` +
    `해·별 = 천체력·항성시(해 높이도 실제) · 지구 실제 크기 ${earthRealDeg.toFixed(1)}° = 2·asin(${EARTH_RADIUS_KM.toLocaleString('ko-KR')} km / ${Math.round(skyBaseFrame.distanceToEarthKm).toLocaleString('ko-KR')} km) · ` +
    '오로라 위치 = Kp → 고리 경계 자기위도(66° − 2°·Kp 근사), 쌍극자 자기극, 화면 시각의 해로 밤 쪽만 · ' +
    '일식 = 이 궤도에서 해가 지구 뒤로(춘·추분 무렵만, 해 한 바퀴마다), 가린 비율만큼 햇빛이 줄어듦 · 붉은 고리 = 대기 굴절 최대 약 1.13°(지평선 대기차 34′×2)라 해 쪽 가장자리만 · 달 그림자 = 해·달 실제 반지름과 거리의 본그림자·반그림자 원뿔 · ' +
    (JUMP_KIND === 'dome'
      ? `점프 = 중력 돔 ${MOTION.gravity} m/s²(연출 — 진짜 달 중력 ${LUNAR_G}은 바다 물결에), 체공 ${MOTION.airTimeSec}초·최고 ${jumpPeak().toFixed(2)} m(존 영 0.69 m와 예전 돔 0.77 m의 중간) · `
      : `점프 = 진짜 달 중력 ${LUNAR_G} m/s²(바다 물결과 같은 값), 아폴로 16 존 영의 점프 기록 — ` +
        `${JUMP_KIND === 'normal' ? '경례 점프' : '힘껏 뛴 점프'} 체공 ${MOTION.airTimeSec}초·최고 ${jumpPeak().toFixed(2)} m · `) +
    `분사 둥실(연출) = 점프 뒤 공중에서 Space 다시(최대 ${JET.maxSec}초), 점프 처음 속도의 절반 ${JET.riseSpeed.toFixed(2)} m/s로 떠올라 최고 ${JET.maxHeight} m, 떼면 점프와 같은 중력으로 내려옴 · ` +
    '행성 7개(천왕성·해왕성 포함) = 화면 시각의 실제 위치(JPL 궤도 요소 Standish 1800~2050, 달 위 관측자 시차 포함, 목성·토성은 0.1° 안팎 오차)·밝기(등급식 Mallama 2018)·크기(실제 지름 ÷ 거리)·위상(해 쪽 빛)·자전(IAU 주기) · ' +
    '목성 위성 = Meeus 44장 저정밀식 · 토성 고리 = 실제 반지름(C·B·카시니 간극·A)과 자전축(IAU) · 명소 = 실제 적경·적위와 사진의 실제 시야각 · 정보 카드 거리 = 행성은 화면 시각의 실제 거리, 명소는 NASA 허블 메시에 목록(M31·M42·M45·M13)과 대마젤란 Pietrzyński 외 2013(49.97 kpc)·소마젤란 Graczyk 외 2020(62.44 kpc)';
  el('credit-calc').append(
    '출처: ',
    link('https://www.apollojournals.org/alsj/a16/a16.clsout3.html', 'ALSJ 아폴로 16 170:21(힘껏 뛴 점프 0.69 m·1.85초)'),
    ', ',
    link('https://www.apollojournals.org/alsj/a16/a16.alsepoff.html', 'ALSJ 아폴로 16 경례 점프(1.45초·0.42 m)'),
  );
  el('credit-staged').textContent =
    `쉼터 '고요의 바다'(달에는 바다·호수라 불리는 어두운 현무암 평원이 많다 — 그런 달의 바다 한 곳에 진짜 지구의 바다를 만들어 봄. 지형은 실제 고요의 바다 높이 자료를 본뜸, 자리는 지구 높이를 맞춘 달 가장자리) · 바다 돔(연출 — 언덕·해변·파도·물빛·파도 소리, 파장은 달 중력으로 계산)과 조명 · 돔 유리막 테두리 빛·수평선 안개 띠 · 바다 분위기(우주 날씨 연출 — 화면 시각에 모델이 냈던 Kp 예보 단계 — 모델 이전 구간은 실제 관측 Kp — 에 따라 너울·잔물결·초록 일렁임·소리 깊이; 지난 폭풍 다시 보기는 첫 모델을 2024-05-10~12 실제 태양풍(AMDA OMNI)·Kp(GFZ, CC BY 4.0) 입력에 돌린 예보, 3시간을 20초로), 달 위치(진짜 달을 진짜 거리의 1/5에 둔 상상 — 그 거리라면 생길 지구 조석 등은 그리지 않음) · 지구 크기(그 거리의 실제 ${earthRealDeg.toFixed(1)}°를 ${earthAngleDeg.toFixed(1)}°로 키움 — 실제 지구는 보이는 것보다 멀리 있습니다) · 망원 속 행성 크기(위치는 천체력 그대로, 맨눈에는 실제 점, 망원으로 당기면 모든 행성을 같은 배율로 키움 — 실제 비율 유지, 설정에서 끄면 실제 크기) · 빨리 감기 ${Math.round(skyOpt.speed)}배(비율은 실제 물리) · ${JUMP_KIND === 'dome' ? `점프 중력 돔(점프만 ${MOTION.gravity} m/s² — 연출, 바다 물결은 진짜 달 중력 ${LUNAR_G}) · ` : ''}분사 둥실(Space 길게 — 실제 아폴로 우주복엔 분사 장치가 없음, MMU 분사 배낭에서 따온 연출) · 밤 밝기(지구빛 세기는 실제 계산, 화면은 눈이 밤에 적응한 만큼 올림) · 1인칭 헬멧 테두리 모양(둥근 네모 — 모양은 연출) · 일식 가림 크기(그려진 지구에 맞춤 — 실제보다 일식 철이 넓고 길다) · 붉은 고리 두께(보이게 키움) · 우리 달 그림자(상상의 달이 드리운 그림자) · 쉼터 자리(지형·이름은 고요의 바다에서 따옴) · ${MOON_TERRAIN.staged} · 같은 단계로 우주 날씨 소리 크기·바이저 반짝임(양성자 폭풍 때 위성 카메라에 찍히는 흰 점을 본뜸)·CME 사진 세기 · 오로라 밝기(예보 시각화 — 실제로는 달에서 거의 안 보여 과장, 오로라 크기 = 화면 시각의 실제 관측 Kp, 확정 전 최근 몇 시간은 모델 예보) · 오로라 높이(띠 위치·폭은 계산 그대로, 위로만 예보 단계에 따라 2~5배 — 커튼처럼 너울거림) · ${monumentsCredit()}`;
}
fillCredits();
fillPlainCredits({ earth: { live: earthPhoto.live, atUtc: earthPhoto.observedAtUtc } });

// 출처 패널 접기·펼치기: 기본은 접힘(화면을 가리지 않게), 탭을 누르면 펼침. 상태는 이 브라우저에 저장
const creditsEl = document.getElementById('credits');
const creditsTab = document.getElementById('credits-tab');
function setCreditsOpen(open) {
  creditsEl.classList.toggle('collapsed', !open);
  creditsTab.setAttribute('aria-expanded', String(open));
}
let creditsOpen = false;
try { creditsOpen = settingsStorage().getItem('dalmeong.creditsOpen') === '1'; } catch { /* 무시 */ }
setCreditsOpen(creditsOpen);
creditsTab.addEventListener('click', () => {
  creditsOpen = !creditsOpen;
  setCreditsOpen(creditsOpen);
  try { settingsStorage().setItem('dalmeong.creditsOpen', creditsOpen ? '1' : '0'); } catch { /* 무시 */ }
});
// ── 태양 (#12, 결정 015): SDO 타임랩스, 사진·시각·크기는 실제, 자리는 하나의 시계 시각의 해 방향(Q91, sunNow.scene). 출처 문구는 sun.js가 붙인다 ──
// #187: 해 표면도 화면 시각의 실제 SDO 사진(따로 된 7일 시계는 없앰). 구석에 흐린 '화면 날짜·시각 · 배속', 바이저 가장자리 사이드미러 문구
const skyClockUi = installSkyClockUi({
  speed: skyOpt.speed, sunMin: moonOrbit.synodicMs / skyOpt.speed / 60_000, earthMin: moonOrbit.earthTurnMs / skyOpt.speed / 60_000, windowH: moonOrbit.synodicMs / 3.6e6,
});
// ── 돌아가는 지구 공(#187, earth-globe.js): 바탕(Blue Marble·Black Marble, 계약 20-3) + 화면 시각의 실제 구름(GMGSI, 20-1)
// + 보이는 면의 히마와리 실제 컬러(10절). 바탕을 못 받으면 예전 히마와리 원판 한 장(+ 낮밤 그림자)이 대신 남음 ──
const globeObsR = skyBaseFrame.distanceToEarthKm / EARTH_RADIUS_KM;
const globe = createEarthGlobe({
  radius: diskSizeForAngle(earthAngleDeg, EARTH_DISTANCE) / 2,
  obsR: globeObsR,
  anisotropy: renderer.capabilities.getMaxAnisotropy(),
  himDiskFraction: EARTH_SAMPLE.diskFraction,
});
earth.group.add(globe.mesh);
// ISS 빛점은 뺌(#300, 사람 11/23 23시): 이 거리에선 ×400 망원에서도 1 px보다 훨씬 작아 실제로 안 보이고, 커진 지구 안을 지나는 것처럼 보였음
// ── 유성·번개 (#207): 실제 기록(GMN 유성 궤적·GOES-19 GLM 번개 표본, 계약 26절)을 화면 시각이 지날 때 지구 밤 쪽에 짧게 — 위치·시각은 사실, 남는 시간·밝기는 연출 ──
const skyEventOpt = skyEventOptionsFromQuery(window.location.search);
const skyEvents = createSkyEvents({ radius: diskSizeForAngle(earthAngleDeg, EARTH_DISTANCE) / 2, options: skyEventOpt });
earth.group.add(skyEvents.points);
// #281(사람 11/23 '인위적으로 보임, 훨씬 약하게'): 세기·점 크기는 ?tune=1로 사람이 고름
tune.add('유성·번개 밝기 배율', { min: 0.05, max: 1.5, step: 0.05, value: skyEventOpt.brightness }, (v) => { skyEventOpt.brightness = v; });
tune.add('유성·번개 점 크기(px)', { min: 0.5, max: 3, step: 0.25, value: skyEvents.points.material.size }, (v) => { skyEvents.points.material.size = v; });
let globeTookOver = false; // 공이 다 나타나면 예전 원판·타일·그림자를 숨기고 더 받지 않음
const isDiscPart = (c) => c !== globe.mesh && c !== aurora.mesh && c !== spaceWeatherViz.group && c !== eclipseRing.mesh && c !== skyEvents.points;
const earthFirst = createEarthFirst(); // #292
afterFirst.promise.then(() => { earthFirst.firstShown = true; });
const globeLoad = afterFirst.promise.then(() => globe.load(screenMs)); // 바탕·목록은 첫 화면 뒤(#99 ④)
// #274: 준비 게이트(입장 뒤 어두운 동안)가 지구 공이 최종 사진으로 다 나타날 때까지도 기다림 — 처음부터 바뀌지 않는 지구
const globeShown = globeLoad.then((ok) => (ok ? globe.whenFadedIn() : null), () => null);
globeLoad.then((ok) => { if (!ok) earthFirst.globeFailed = true; }, () => { earthFirst.globeFailed = true; });
globeLoad
  .then((ok) => {
    if (!ok) return;
    const b = globe.base;
    document.getElementById('credit-earth')?.append(
      ` · 지구 공: 땅·바다 = ${b.day[0]?.source || 'NASA Blue Marble'}, 밤 불빛 = ${b.nightSource || 'NASA Black Marble'} (${b.credit}, 과거 합성 — 지금 아님) · ` +
      '구름 = NOAA GMGSI 장파 적외선(GOES·Meteosat·Himawari 합성, 화면 시각의 실제 사진) · 보이는 면 = 히마와리-9 실제 컬러(그 시각 사진이 있을 때)' +
      ' · 유성 = Global Meteor Network 궤적 기록(CC BY 4.0, 관측 뒤 약 14시간 안에 올라와 최근 몇 시간은 비어 있음) · 번개 = NOAA GOES-19 GLM(서반구만, 10분마다 20초 표본) — 그 자리의 밤 쪽에만, 1~2프레임 깜빡임(타임랩스처럼)·밝기와 20초 표본을 그 10분에 고르게 펼친 시각은 연출',
    );
    skyEvents.load();
  })
  .catch(() => { /* 대체: 예전 원판 */ });
// #90·#187 지구 둘레 붉은 고리(해가 지구 뒤로 숨었을 때 해 쪽 가장자리만)
const eclipseRing = createEclipseRing(diskSizeForAngle(earthAngleDeg, EARTH_DISTANCE) / 2, ringOptionsFromQuery(window.location.search)); // 두께·밝기 비교 ?ringWidth=·?ringGain=
earth.group.add(eclipseRing.mesh);
let shadowNow = null; // #90 우리 달 그림자(지구에 닿을 때만, 원판 좌표)
function stepGlobe(dt) {
  const nearSeam = lapMs - (((serverNow() % lapMs) + lapMs) % lapMs) < 20_000; // 이음매 20초 전부터 되돌아간 시각의 사진을 미리 받음
  const sh = moonShadow(screenMs, moonOrbit);
  const b = skyFrame.discBasisEq;
  shadowNow = sh.on ? { moon: eqToDisc(sh.moon, b), axis: eqToDisc(sh.axis, b), rm: sh.rm, ku: sh.ku, kp: sh.kp, umbraKm: sh.umbraKm } : null;
  globe.update(dt, {
    screenMs, subLonDeg: skyFrame.subObs.lonDeg, subLatDeg: skyFrame.subObs.latDeg, sunDisc: sunNow.disc, dim: seam,
    prefetchMs: nearSeam ? screenMs - moonOrbit.synodicMs : undefined, shadow: shadowNow,
  });
  eclipseRing.update(eclipseNow);
  // #292: 공으로 보이기 시작했으면 원판은 처음부터 숨김. 검토 2/2: 넘겨받은 뒤에도 매 프레임 — 늦게 붙는 4d 겹침 판 등도 숨김
  const ef = stepEarthFirstParts(earthFirst, { dt, globeFade: globe.stats().fade, globeFadedIn: globe.fadedIn }, earth.group.children, isDiscPart);
  if (ef.groupVisible) earth.group.visible = true;
  // #292 검토 1/2: 원판 대체를 골랐으면 늦게 도착한 공은 계속 숨기고 넘겨받지 않음(보이던 원판이 바뀌지 않게)
  if (ef.hideGlobe) globe.mesh.visible = false;
  globeTookOver = earthFirst.tookOver; // 공이 다 나타나 넘겨받음(한 번 true면 그대로)
  if (globeTookOver) skyEvents.update(dt, { ms: screenMs, basis: skyFrame.discBasisEq, sunEq: skyFrame.sunEq, dim: seam }); // 지구 공과 같은 축·같은 시계
}
const tunePanel = createTunePanel(tuneEnabled(window.location.search)); // ?tune=1 값 고르기(AGENTS 작업 방식 5)
// #243 망원 지구 자세히: 지구를 당겨 시점이 멈추면 지금 보이는 구역만큼 NASA GIBS 사진을 받아 공 위에 서서히(기본 VIIRS 그날 낮 사진).
// ?gibs=bm(Blue Marble 비교)·off. 시선이 원판에 닿는 자리를 원판 좌표로 바꿔 위경도 상자를 셈(gibs.js, 셰이더와 같은 식)
const gibsLayer = gibsFromQuery(window.location.search);
const gibsQueue = createGibsQueue();
const gibsOpts = gibsLayer && { ...GIBS, nativeDegPerPx: GIBS_LAYERS[gibsLayer].degPerPx };
const gibsRay = new THREE.Ray();
const gibsPlane = new THREE.Plane();
const gibsHit = new THREE.Vector3();
const gibsN = new THREE.Vector3();
const gibsDateNow = () => (GIBS_LAYERS[gibsLayer]?.dated ? gibsDate(screenMs) : null);
// 출처 한 줄은 지금 보이는 조각의 날짜로(조각이 바뀌면 다시 씀, 걷으면 지움)
function setGibsCredit(text) {
  let el = document.getElementById('credit-gibs');
  if (!el) {
    if (!text) return;
    el = document.createElement('span');
    el.id = 'credit-gibs';
    document.getElementById('credit-earth')?.append(el);
  }
  el.textContent = text;
}
function stepGibs(dt, tele) {
  if (!gibsLayer || !globeTookOver) return;
  const today = gibsDateNow();
  // 화면 날짜가 넘어가거나 되감기면 그날 사진이 아님 → 얹힌 조각을 서서히 걷고 다시 받게
  if (gibsQueue.stale(today)) {
    globe.clearDetail();
    gibsQueue.reset();
    setGibsCredit('');
  }
  let want = null;
  if (tele && zoomFocus === 'earth') {
    camera.getWorldDirection(gibsN);
    gibsRay.set(camera.position, gibsN);
    globe.mesh.updateWorldMatrix(true, false);
    gibsN.set(0, 0, 1).transformDirection(globe.mesh.matrixWorld);
    gibsPlane.setFromNormalAndCoplanarPoint(gibsN, gibsHit.setFromMatrixPosition(globe.mesh.matrixWorld));
    if (gibsRay.intersectPlane(gibsPlane, gibsHit)) {
      globe.mesh.worldToLocal(gibsHit);
      const R = globe.mesh.geometry.parameters.radius;
      const halfH = look.fov / earthAngleDeg; // (시야/2) ÷ (원판 각/2), 작은 각 근사
      const view = viewBox([gibsHit.x / R, gibsHit.y / R], halfH * camera.aspect, halfH, globeObsR, skyFrame.subObs);
      want = gibsBox(view, renderer.domElement.height, gibsOpts);
      if (want) want.date = today;
    }
  }
  const moving = Math.abs(look.velYaw) + Math.abs(look.velPitch) > 1e-3 || Math.abs(look.fov - look.targetFov) > look.fov * 0.01;
  const box = gibsQueue.tick(dt, want, moving);
  if (!box) return;
  const parts = gibsParts(box).map((p) => ({ url: gibsUrl(p, gibsLayer, box.date), x: p.x, y: p.y, width: p.width, height: p.height }));
  globe.loadDetail(parts, box, GIBS_LAYERS[gibsLayer].clouds, () => gibsQueue.done(box, true, gibsDateNow())).then((r) => {
    if (r === 'failed') gibsQueue.done(box, false);
    if (r === 'shown') setGibsCredit(gibsCreditText(gibsLayer, box.date));
  });
}
// #370 HiPS 타일: 망원 구간에서 시선·화면 위쪽을 적도 좌표로 넘김. 출처 한 줄은 타일이 보이는 동안만(받은 서버 이름 포함)
const hipsUpV = new THREE.Vector3();
function setHipsCredit(credit, server) {
  let el = document.getElementById('credit-hips');
  if (!server) { if (el) el.hidden = true; return; }
  if (!el) {
    el = document.createElement('span');
    el.id = 'credit-hips';
    document.getElementById('credit-sky')?.after(el);
  }
  el.hidden = false;
  if (el.dataset.server === server) return;
  el.dataset.server = server;
  const a = document.createElement('a');
  Object.assign(a, { href: credit.license.url, target: '_blank', rel: 'noopener', textContent: credit.license.name });
  // #385 짧게: 권리자·공식 출처 문단·보증 없음은 아래 'DSS 사진' 접힌 곳(fillDssCredit)
  el.replaceChildren(document.createElement('br'), `망원 하늘 사진: ${credit.text} · 받은 서버 ${server} · `, a, ` · ${credit.staged} · 있는 그대로 제공 · 권리자·공식 출처 문단은 아래 'DSS 사진'`);
}
function stepHips(dt, tele) {
  if (!hipsSky) return;
  hipsUpV.set(0, 1, 0).transformDirection(camera.matrixWorld);
  const moving = Math.abs(look.velYaw) + Math.abs(look.velPitch) > 1e-3 || Math.abs(look.fov - look.targetFov) > look.fov * 0.01;
  hipsViewEq = sceneToEq(skyFrame.eqToScene, [viewDirV.x, viewDirV.y, viewDirV.z]);
  hipsSky.update(dt, {
    on: tele, fovDeg: look.fov, aspect: camera.aspect, screenPx: drawSize.y, moving, dim: seam,
    // #390 배율(Q182 사진 옅어짐)·확대·축소 중이면 도착할 시야(Q184 미리 받기, 망원 구간일 때만)
    zoom: baseFov / look.fov,
    aheadFovDeg: Math.abs(look.fov - look.targetFov) > look.fov * 0.01 && isTelescope(look.targetFov) ? look.targetFov : null,
    viewEq: hipsViewEq,
    upEq: sceneToEq(skyFrame.eqToScene, [hipsUpV.x, hipsUpV.y, hipsUpV.z]),
  });
  setHipsCredit(hipsSky.credit, hipsSky.showing() ? hipsSky.stats().lastServer : null);
  // #377 사진 위 그린 별(?hipsstars=keep|dim|hide, 기본 keep = 지금 그대로): 별마다 그 자리를 사진이 덮은 만큼 서서히
  // (검토 1/2: 타일이 늦거나 실패한 곳의 별은 그대로). keep이면 계산하지 않음, 시야 대각선 반 + 1° 안의 별만
  if (starPoints && starDirs && drawnStarGains && hipsStars.mode !== 'keep') {
    const half = Math.atan(Math.tan((look.fov * DEG) / 2) * Math.hypot(1, camera.aspect)) + DEG;
    const gainAttr = starPoints.geometry.attributes.gain;
    if (drawnStarGains({ dirs: starDirs, out: gainAttr.array, viewEq: hipsViewEq, cosLim: Math.cos(Math.min(half, Math.PI)), opacityOf: hipsSky.opacityOf, mode: hipsStars.mode, level: hipsStars.level })) gainAttr.needsUpdate = true;
  }
}
const sunView = installSun({ scene, camera, composer, eqToScene, startAfter: afterFirst.promise });
// #178 '쉽게 보기'의 사진 줄: 지금 그리는 자료별로(#250 Codex a61cac3) — 지구 공이면 구름 겹·히마와리 겹을 따로,
// 아니면 히마와리 원판 한 장(샘플이면 촬영 시각). 해는 최근 목록이면 '그 시각'
function photoSupply() {
  const g = globeTookOver ? globe.stats() : null;
  const sun = sunView.stats();
  return {
    earth: earthSupply({ globe: g && { cloudW: g.cloudW, himW: g.himW }, photo: { live: earthPhoto.live, atUtc: earthPhoto.live ? null : earthPhoto.observedAtUtc } }),
    sun: sun.frames > 0 ? { live: sun.week, atUtc: sun.week ? null : sun.shownAt } : null,
    wind: windCreditShown, // 태양풍: 실제 관측인지 대표 값인지(Codex 15f14af ②)
    hips: !!hipsSky?.showing(), // #385 망원 하늘 DSS 사진이 지금 보이는가(?hips=1 시험판)
  };
}
setInterval(() => fillPlainCredits(photoSupply()), 5000); // 바뀔 때만 다시 그림
// #49 CME: 실제 LASCO C2 사진을 해의 자식으로(해 북쪽 = 사진 위). 해 지름을 알게 되면 크기를 맞추고, 망원·예보 단계로 세기
const cmeHalo = createCmeHalo();
sunView.group.add(cmeHalo.mesh);
let cmeSized = false;
function stepCme(fovRatio) {
  const d = sunView.diskSize();
  if (!cmeSized && d) { cmeHalo.setSunDiameter(d); cmeSized = true; }
  cmeHalo.update(seaMood.level, fovRatio, cmeSized && sunView.group.visible && room.blend > 0.5);
}
document.getElementById('credit-space')?.append(document.createElement('br'), cmeCreditText());
// #99: 블룸(해 빛 번짐, 화면 전체를 여러 번 다시 그림)을 끄면 해 둘레 후광(가벼운 판 하나)만 남음
const bloomPass = composer.passes.find((p) => p instanceof UnrealBloomPass);
let bloomWide = BLOOM_WIDE_FULL; // #246: 원본 큰 번짐 배율(?tune=1로 비교)
const applyBloom = () => {
  if (!bloomPass) return;
  setBloomMode(bloomPass, preset.bloom, bloomWide); // 'lite'·'off'·'full' 사이를 오가도 원래 값에서 다시 만듦(#167 후속)
  bloomPass.setSize(window.innerWidth * dpr, window.innerHeight * dpr);
};
applyBloom(); // #246: 원본도 큰 번짐 두 단계를 끄려고 늘 부름
tunePanel.add('원본 큰 번짐(블룸 3·4단계)', { min: 0, max: 1, step: 0.05, value: bloomWide }, (v) => { bloomWide = v; applyBloom(); });
// #70 ③: 1인칭 헬멧 화면(테두리·은은한 안쪽 반사·김 서림). 맨 마지막 패스, 3인칭에서는 꺼짐
const helmetView = createHelmetPass({ lite: preset.helmetMerge });
composer.addPass(helmetView.pass);
mountHelmetSetting(helmetView); // 설정 '헬멧 느낌' 세기(테두리·유리 효과)
// #204(Q124): 1인칭 헬멧 화면(우주 날씨 단계·화면 시각, 아주 옅게) + 1·3인칭 해·지구 방향 화살표(화면 밖일 때만)
const helmetHud = mountHelmetHud({ speed: skyOpt.speed });

function onResize() {
  const aspect = window.innerWidth / window.innerHeight;
  baseFov = verticalFovDeg(H_FOV_DEG, aspect);
  look.targetFov = clamp(look.targetFov, minFovDeg(baseFov, telescopeNow()), baseFov);
  look.fov = clamp(look.fov, minFovDeg(baseFov, true), baseFov); // 지금 시야는 stepLook이 목표로 천천히 옮김
  camera.aspect = aspect;
  renderer.setSize(window.innerWidth, window.innerHeight);
  composer.setSize(window.innerWidth, window.innerHeight);
  setFxaaSize();
  sea.resize();
}
window.addEventListener('resize', onResize);

// ── 그리기: 상한 fps로 일정하게, 탭이 안 보이면 쉼 (#32, Q43) ──
const teleEl = document.getElementById('tele');
let teleShown = null;
// #156: 망원으로 해·지구를 볼 때 가운데 근처면 잡고 천천히 따라감(하나의 시계로 해가 흘러가므로). 손으로 움직이면 놓음
const scopeFollow = createFollow();
let following = null;
const viewDirV = new THREE.Vector3();
// 거리 문구(결정 018, 사람 11/22): 망원일 때 배율 표시 위 — 크게 보이게 한 지구(늘 연출 크기)·행성이 화면 가운데 근처에 있을 때만
const distNoteEl = document.getElementById('dist-note');
let distNoteShown = null;
// 접는 정보 카드(#232, 결정 018 11/22): 망원으로 행성·명소를 잠갔거나 가운데 표시가 있을 때. 사진은 지금 쓰는 실제 사진(행성은 표면 지도)
const infoCard = mountInfoCard();
const CARD_PHOTOS = cardPhotos({ planetMaps: PLANET_MAPS, cardPhotos: PLANET_CARD_PHOTOS, landmarkPhotos: SKY_LANDMARK_PHOTOS });
let cardAt = -1;
// #241 내 별: 별·은하·성운 카드 아래에 고른 사람 수·'내 별로 고르기'·내 이름 칸(이 브라우저에만)·크기 비교(연출)
const myStar = mountMyStar();
myStar.onChange(() => { cardAt = -1; syncMyStarGlow(); }); // 고르거나 이름을 바꾸면 카드 제목을 바로 다시
/**
 * #295 내 별 반짝임: 내 별이 별(hip)이면 그 자리에. 큰 목록에 있으면 자리를 이 브라우저에 저장(다음 방문은 첫 화면부터),
 * 아직 목록이 없으면 저장해 둔 자리로. 은하·성운을 고르거나 고른 것이 없으면 숨김
 */
let myStarPos = null; // 내 별(hip) 자리 { key, raDeg, decDeg, bv, name } — 반짝임·하늘 보기 방향
let syncSkyListMine = null; // 하늘 보기 목록이 생긴 뒤 붙음(아래)
function syncMyStarGlow() {
  const key = myStar.my?.key ?? null;
  const star = key ? starsByKey.get(key) : null;
  if (star) {
    try { localStorage.setItem(MY_STAR_POS_KEY, writeMyStarPos(star)); } catch { /* 이번 방문만 */ }
    myStarPos = { key, raDeg: star.raDeg, decDeg: star.decDeg, bv: star.bv, name: officialName(star) };
  } else {
    myStarPos = null;
    try { myStarPos = readMyStarPos(localStorage.getItem(MY_STAR_POS_KEY), key); } catch { /* 없음 */ }
  }
  myStarGlow.set(myStarPos);
  syncSkyListMine?.();
}
const cardV = new THREE.Vector3();
let photoShownVer = -1;
function stepInfoCard(tele, key, elapsed) {
  if (!tele) photoStar = null; // 망원을 풀면 사진 속 별도 닫음
  if (tele && !key && photoStar) { stepPhotoStarCard(); return; }
  photoShownVer = -1;
  if (!tele || !key) { infoCard.show(null); return; }
  // #281: 대상 옆 이름표 — 매 프레임 자리만(화면 밖·뒤면 왼쪽 아래)
  const at = scopeTargets()[key];
  if (at) cardV.set(at[0], at[1], at[2]).add(camera.position).project(camera);
  const inView = at && cardV.z < 1 && Math.abs(cardV.x) <= 1 && Math.abs(cardV.y) <= 1;
  infoCard.place(inView ? ((cardV.x + 1) / 2) * window.innerWidth : null, inView ? ((1 - cardV.y) / 2) * window.innerHeight : null);
  if (key === infoCard.stats().key && elapsed - cardAt < 1) return; // 거리는 1초에 한 번만 다시 셈
  cardAt = elapsed;
  const star = hipOf(key) !== null ? starsByKey.get(key) : null;
  let info;
  if (star) {
    info = { ...starCard(star, new Date(screenMs).getUTCFullYear()), photos: starPhotos(star), photoFailText: PHOTO_FAIL_TEXT }; // #295 CDS → SkyView
  } else {
    const dir = scopeTargets()[key];
    const frame = dir ? compassFrame(skyFrame.spinAxisScene) : null; // #274 방위·높이: 나침반과 같은 북쪽
    const sky = frame ? { azDeg: azimuthDeg(dir, frame), altDeg: altitudeDeg(dir) } : null;
    info = cardInfo(key, planetsAt(screenMs, skyFrame.discBasisEq.toObs.map((c) => c * skyFrame.distanceToEarthKm)), sky);
    if (info) info = { ...info, ...CARD_PHOTOS[key] };
  }
  if (info && isPickable(key)) {
    myStar.show(key, { sizeSun: info.sizeSun ?? null, color: info.color ?? null });
    const my = myStar.my;
    // 내 별에 붙인 이름은 나에게만, 공식 이름과 구분해서
    if (my?.key === key && my.nick) info = { ...info, title: `★ ${my.nick}`, lines: [`공식 이름: ${info.title}`, ...info.lines] };
    else if (my?.key === key) info = { ...info, title: `★ ${info.title}` };
    info = { ...info, extra: myStar.el };
  }
  infoCard.show(info);
}
/** #391 사진 속 별 카드: 그 별 옆(화면 밖으로 나가면 닫음). 글은 바뀔 때만 다시 씀 */
function stepPhotoStarCard() {
  const d = starToScene(photoStar.eq);
  cardV.set(d[0], d[1], d[2]).add(camera.position).project(camera);
  if (!(cardV.z < 1 && Math.abs(cardV.x) <= 1 && Math.abs(cardV.y) <= 1)) { photoStar = null; photoShownVer = -1; infoCard.show(null); return; }
  infoCard.place(((cardV.x + 1) / 2) * window.innerWidth, ((1 - cardV.y) / 2) * window.innerHeight);
  if (photoShownVer !== photoStar.ver) { photoShownVer = photoStar.ver; infoCard.show(photoStar.info); }
}
function stepDistNote(tele) {
  const names = [];
  if (tele) {
    const earthSep = Math.acos(clamp(earthFromCam.dot(viewDirV), -1, 1)) / DEG;
    if (skyOpt.earthDeg !== 'real' && earthSep < look.fov * 0.75 + earthAngleDeg / 2) names.push(TARGET_NAMES.earth);
    for (const k of skyObjects.enlarged()) names.push(TARGET_NAMES[k]);
  }
  const text = distanceNote(names);
  if (text === distNoteShown) return;
  distNoteShown = text;
  if (text) distNoteEl.textContent = text; // 사라질 때는 글자를 둔 채 흐려짐
  distNoteEl.classList.toggle('on', !!text);
}
/**
 * 고를 수 있는 대상(Q128): 해·지구 + 행성·명소, 카메라에서 본 방향. 지평선 아래면 null.
 * #232 ⑤: 매 프레임 하늘 시계(stepSky)와 카메라 자리(room.update) 뒤에 그 프레임 화면 시각으로 다시 계산 →
 * 잠금이 한 프레임 늦은 방향을 쫓지 않음. 지구는 장면 원점이 아니라 카메라에서 본 방향(1,000 단위 거리라 몇 m만 옮겨도 ×400에서 어긋남)
 */
let scopeNow = {};
const earthFromCam = new THREE.Vector3();
// #241·#295 내 별 후보(하늘에 그리는 별 전부, 8등급까지 41,057개, 번호·시차·IAU 이름): 처음 망원으로 당길 때 한 번 받음(첫 화면은 안 받음). 망원 가운데 근처에 행성·명소가 없을 때만
// 가장 가까운 별 하나를 고를 수 있는 대상에 넣음(잠긴 별은 계속)
let myStars = null;
const starsByKey = new Map();
let myStarsAsked = false;
function loadMyStars() {
  myStarsAsked = true;
  fetch('/stars/my_stars.json').then((r) => (r.ok ? r.json() : Promise.reject(r.status))).then((j) => {
    myStars = j.stars.map((row) => { const s = starRow(row); s.eq = eqUnit(s.raDeg, s.decDeg); s.key = starKey(s.hip); starsByKey.set(s.key, s); return s; });
    syncMyStarGlow(); // 예전에 골라 자리를 저장하지 않은 내 별도 이제 반짝임
  }).catch(() => { myStarsAsked = false; }); // 다음 망원 때 다시
}
syncMyStarGlow(); // #295 첫 화면부터: 저장해 둔 내 별 자리로(큰 목록은 망원 때)
const starToScene = (eq) => toScene(skyFrame.eqToScene, eq);
// #244 대상별 최대 배율: 잠긴(또는 가운데 근처) 대상의 사진 한 픽셀이 화면 한 픽셀(?zoomCrisp=N이면 N픽셀)보다 커지지 않는 데까지만
const zoomCrisp = crispFromQuery(window.location.search);
const LANDMARK_FOV = Object.fromEntries(Object.entries(SKY_LANDMARK_PHOTOS).map(([k, v]) => [k, v.fovDeg[0]]));
let zoomFocus = null;
// #254 Codex 533f66c ①: 시선이 지구 원판에 닿는 자리(원판 좌표)에 히마와리가 얹혔는지 — 밖(바탕 지도)을 보면 그 해상도로 제한
const zoomRay = new THREE.Ray();
const zoomPlane = new THREE.Plane();
const zoomHit = new THREE.Vector3();
const zoomN = new THREE.Vector3();
/** 화면 가운데가 가리키는 지구 원판 좌표 [x, y](반지름 1) — 모르면 null */
function earthLookPoint() {
  camera.getWorldDirection(zoomN);
  zoomRay.set(camera.position, zoomN);
  globe.mesh.updateWorldMatrix(true, false);
  zoomN.set(0, 0, 1).transformDirection(globe.mesh.matrixWorld);
  zoomPlane.setFromNormalAndCoplanarPoint(zoomN, zoomHit.setFromMatrixPosition(globe.mesh.matrixWorld));
  if (!zoomRay.intersectPlane(zoomPlane, zoomHit)) return null;
  globe.mesh.worldToLocal(zoomHit);
  const R = globe.mesh.geometry.parameters.radius;
  return [zoomHit.x / R, zoomHit.y / R];
}
/** 지구 공이 지금 보는 곳에 보여 주는 사진의 원판 픽셀: 히마와리면 보는 곳의 투영 배율로(#254 Codex 64bead5 ①) */
function earthShownNow() {
  const src = globe.shownSource();
  const pt = earthLookPoint();
  if (!pt) return earthShownPx(src); // 모르면 원판 전체 기준(예전 그대로)
  const obsR = skyBaseFrame.distanceToEarthKm / EARTH_RADIUS_KM;
  return earthShownPx({
    ...src, lookK: himawariLookK(pt, obsR, skyFrame.subObs, sunNow.disc),
    himLookPx: knownPx(src.himWidthPx) ? himawariShownPx(pt, obsR, skyFrame.subObs, src.himWidthPx, src.himDiskFrac) : null,
  });
}
/** key = 제한을 볼 대상(기본: 지금 잠긴·가운데 대상, 하늘 보기는 고른 대상) */
function zoomLimitFov(key = zoomFocus) {
  if (!key) return 0;
  const info = { earthDeg: earthAngleDeg, landmarkFovDeg: LANDMARK_FOV };
  // 지금 실제로 띄운 사진 크기로(Codex 574b04f ②): 지구 공이 넘겨받았으면 히마와리 또는 바탕 지도, 해는 띄운 사진 너비
  if (key === 'earth' && globeTookOver) {
    // #243: GIBS를 켜면 그 사진의 원본 해상도까지 당길 수 있음(당긴 뒤 멈추면 그만큼 자세한 조각이 옴)
    info.earthPx = gibsLayer ? Math.max(earthShownNow() ?? 0, gibsDiscPx(GIBS_LAYERS[gibsLayer].degPerPx)) : earthShownNow();
  }
  if (key === 'sun') {
    info.sunDeg = sunAngularDiameterDeg(new Date(screenMs));
    const w = sunView.imagePx();
    if (knownPx(w)) info.sunPx = diskPhotoPx(w, SUN_DISK_FRAC);
  }
  else if (PLANET_KEYS.includes(key)) {
    const p = planetsAt(screenMs, skyFrame.discBasisEq.toObs.map((c) => c * skyFrame.distanceToEarthKm))[key];
    if (p) info.planetDiamDeg = { [key]: (p.diamArcsec / 3600) * planetScaleAt(look.fov, planetZoom.scale, planetZoom.on) };
  }
  return minFovForTarget(key, info, renderer.domElement.height, zoomCrisp);
}
function updateScopeTargets() {
  earthFromCam.copy(earth.group.position).sub(camera.position).normalize();
  scopeNow = {
    sun: aboveHorizon(skyFrame.sunScene) ? skyFrame.sunScene : null,
    earth: [earthFromCam.x, earthFromCam.y, earthFromCam.z],
    ...targetDirsAt(screenMs, skyFrame.eqToScene, skyFrame.discBasisEq.toObs.map((c) => c * skyFrame.distanceToEarthKm)),
  };
  // #295 하늘 보기 '내 별': 큰 목록 없이도 저장해 둔 자리로 방향을 앎(지평선 위일 때만)
  if (myStarPos) { const d = starToScene(eqUnit(myStarPos.raDeg, myStarPos.decDeg)); if (aboveHorizon(d)) scopeNow[myStarPos.key] = d; }
  if (!isTelescope(look.fov)) return;
  if (!myStarsAsked) loadMyStars();
  if (!myStars) return;
  const locked = scopeFollow.target && hipOf(scopeFollow.target) !== null ? starsByKey.get(scopeFollow.target) : null;
  if (locked) { const d = starToScene(locked.eq); if (aboveHorizon(d)) scopeNow[locked.key] = d; return; }
  // 행성·명소가 먼저(별은 빼고 판정 — 미리 넣은 내 별 때문에 후보 찾기를 건너뛰지 않게), 별끼리는 nearestTarget이 가운데 거리로
  addScopeStar(scopeNow, (t) => nearestTarget(look, t), () => {
    camera.getWorldDirection(viewDirV);
    const view = [viewDirV.x, viewDirV.y, viewDirV.z];
    const s = nearestStar(myStars, starToScene, view, look.fov, undefined, sceneToEq(skyFrame.eqToScene, view));
    return s ? { key: s.key, dir: starToScene(s.eq) } : null;
  });
}
/** 표시 이름: 해·지구·행성·명소, 별은 공식 이름 */
const targetName = (key) => TARGET_NAMES[key] ?? (starsByKey.has(key) ? officialName(starsByKey.get(key)) : key === myStarPos?.key ? (myStarPos.name ?? '') : ''); // #295 큰 목록 전에도 내 별 이름
const scopeTargets = () => scopeNow;
const lockScope = () => toggleLock(scopeFollow, look, { active: isTelescope(look.fov), targets: scopeTargets() });
// 망원 표시(Q128): 가운데 근처 대상에 옅은 동그라미와 이름, 잠기면 조금 또렷하게. 글자는 이름 하나만
const markEl = document.getElementById('scope-mark');
const markName = markEl.querySelector('span');
const markV = new THREE.Vector3();
let markShown = null;
function showScopeMark(hint, target) {
  const dir = hint ? scopeTargets()[hint] : photoStar ? starToScene(photoStar.eq) : null; // #391 대상이 없으면 누른 사진 속 별
  const on = !!dir && room.blend > 0.5;
  if (on) {
    markV.set(dir[0], dir[1], dir[2]).add(camera.position).project(camera);
    markEl.style.transform = `translate(${((markV.x + 1) / 2) * window.innerWidth}px, ${((1 - markV.y) / 2) * window.innerHeight}px)`;
    if (hint !== markShown) { markShown = hint; markName.textContent = targetName(hint); }
    markName.hidden = !hint || infoCard.stats().key === hint; // #281: 옆 이름표(카드)가 이름을 보이면 동그라미 옆 이름은 겹치지 않게 숨김
  }
  markEl.classList.toggle('on', on);
  markEl.classList.toggle('locked', Boolean(on && hint && target === hint)); // #391 사진 속 별(대상 없음, null === null)은 잠긴 모양 아님
}
// 클릭(끌지 않고 눌렀다 뗌) 또는 F로 잠금/풀기. F는 망원으로 고를 것이 있을 때만 — 아니면 원래대로 앉기(room.js)
let clickFrom = null;
canvas.addEventListener('pointerdown', (e) => { if (e.button === 0) clickFrom = pressStart(e.clientX, e.clientY, performance.now()); });
// 누르는 동안 움직인 양(movementX/Y)도 더해 둠 — 끌며 누른 것은 클릭이 아님(잠금은 없앴지만 커서 이동과 함께 봄)
canvas.addEventListener('pointermove', (e) => pressMove(clickFrom, e.movementX, e.movementY));
canvas.addEventListener('pointerup', (e) => {
  if (e.button !== 0 || !clickFrom || !entered) return;
  const still = isLockClick(clickFrom, e.clientX, e.clientY, performance.now());
  clickFrom = null;
  if (!still || !isTelescope(look.fov)) return;
  const had = scopeFollow.target;
  const got = lockScope();
  // #391 ?hips=1: 잠글 대상(행성·명소·그린 별)이 없는 자리를 누르면 그 자리 사진 속 별을 목록에 물음(누를 때만)
  if (had === null && got === null && photoLookup) askPhotoStar(e.clientX, e.clientY);
  else photoStar = null;
});
const photoV = new THREE.Vector3();
let photoSeq = 0;
function askPhotoStar(x, y) {
  photoV.set((x / window.innerWidth) * 2 - 1, 1 - (y / window.innerHeight) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
  const eq = sceneToEq(skyFrame.eqToScene, [photoV.x, photoV.y, photoV.z]);
  const raDeg = ((Math.atan2(eq[1], eq[0]) / DEG) + 360) % 360;
  const decDeg = Math.asin(clamp(eq[2], -1, 1)) / DEG;
  const seq = ++photoSeq;
  const set = (state, info, at = eq) => { photoStar = { eq: at, info, state, ver: seq * 10 + (state === 'loading' ? 0 : 1) }; };
  set('loading', photoStarFns.photoStarCard('loading'));
  photoLookup.lookup({ raDeg, decDeg, rArcsec: photoStarFns.lookupRadiusArcsec(look.fov, window.innerHeight) }).then((r) => {
    if (seq !== photoSeq || r.state === 'aborted' || !photoStar) return; // 그사이 다시 눌렀거나 닫힘
    const s = r.pick?.star;
    set(r.state, photoStarFns.photoStarCard(r.state, r.pick), s ? eqUnit(s.raDeg, s.decDeg) : eq);
  });
}
/** 출처 패널 한 줄(?hips=1일 때만): 목록·라이선스·묻는 곳 */
function setPhotoStarCredit(P) {
  const host = document.getElementById('credit-stars');
  if (!host || document.getElementById('credit-photo-star')) return;
  const el = document.createElement('span');
  el.id = 'credit-photo-star';
  const a = document.createElement('a');
  Object.assign(a, { href: P.license.url, target: '_blank', rel: 'noopener', textContent: P.license.name });
  const d = document.createElement('a'); // 거리 목록(Bailer-Jones et al. 2021)은 CC BY 4.0(#391)
  Object.assign(d, { href: P.distLicense.source, target: '_blank', rel: 'noopener', textContent: P.distLicense.name });
  el.append(document.createElement('br'), `망원 사진 속 별 번호·밝기·거리(누를 때만 물음): ${P.credit} ${P.doi} · `, a, ` · ${P.distCredit}, `, d, ' · 광년은 pc에서 계산 · 목록 좌표는 2016년, 사진은 1975~1999년');
  host.after(el);
}
window.addEventListener('keydown', (e) => {
  if (!entered || e.code !== 'KeyF' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target instanceof Element && e.target.matches('input, select, textarea')) return;
  if (!isTelescope(look.fov) || (scopeFollow.target === null && !markEl.classList.contains('on'))) return;
  lockScope();
  e.preventDefault();
  e.stopImmediatePropagation(); // 앉기(room.js)로 넘기지 않음
}, { capture: true });
// ── 하늘 안내(#232 ①②) ──
// ① 천체 나침반: 위쪽 얇은 띠(동서남북 + 해·지구·행성·명소, 지평선 아래는 흐리게). 설정: 망원일 때만(기본)·늘·끔 — 매번 기본값으로 시작
const compassUi = mountCompass(document.getElementById('sky-compass'));
const compassSel = document.getElementById('compass-mode');
let compassMode = compassModeFrom(compassSel.value);
compassSel.addEventListener('change', () => { compassMode = compassModeFrom(compassSel.value); });
function stepCompass(tele, off) {
  const shown = entered && compassShown(compassMode, tele);
  if (!shown) { compassUi.update(false); return; }
  const frame = compassFrame(skyFrame.spinAxisScene); // 이 쉼터 달의 자전축(sky-clock MOON_SPIN_AXIS_EQ, 연출)을 지평면에 내린 쪽 = 북
  if (!frame) { compassUi.update(false); return; }
  const raw = targetDirsAt(screenMs, skyFrame.eqToScene, skyFrame.discBasisEq.toObs.map((c) => c * skyFrame.distanceToEarthKm), { all: true });
  const items = [
    { key: 'sun', label: COMPASS_NAMES.sun, dir: skyFrame.sunScene },
    { key: 'earth', label: COMPASS_NAMES.earth, dir: [earthFromCam.x, earthFromCam.y, earthFromCam.z] },
    ...Object.entries(raw).map(([key, dir]) => ({ key, label: COMPASS_NAMES[key], dir })),
  ];
  const view = { yaw: cameraYaw(look, off), pitch: look.pitch + off.pitch, tanV: Math.tan((look.fov * Math.PI) / 360) }; // 화면 위·아래 밖 ▲·▼(#274, 카메라와 같은 회전)
  compassUi.update(true, compassLayout(viewAzimuthDeg(cameraYaw(look, off), frame), items, frame, undefined, view));
}
// ② 하늘 보기 목록(#312 ⑧부터 오른쪽 아래 🔭 창): 사용자가 누를 때만 천천히 돌아 → 망원으로 당김 → 잠금. 손으로 움직이면 그만둠(결정 008·Q128)
let skyGoto = null;
const skyList = mountSkyList(document.getElementById('sky-list'),
  ['sun', ...PLANET_KEYS, ...LANDMARKS.map((l) => l.key)].map((key) => ({ key, name: TARGET_NAMES[key] })), // #281: 해도 목록에
  (key) => {
    const d = scopeTargets()[key];
    if (!entered || !d) return;
    if (scopeFollow.target !== null) lockScope(); // 다른 대상 잠금은 풀고
    skyGoto = startGoto(look, key, d);
    gotoArrow.pick(key); // #274: 화면 밖이면 가장자리 화살표, 화면 안에 들어오면 서서히 사라짐(자동 회전은 그대로)
  });
const gotoArrow = mountGotoArrow(THREE);
// #295 하늘 보기 맨 위 '내 별' 줄(붙인 이름 → 공식 이름 → HIP 번호). 내 별이 없으면 줄 없음
syncSkyListMine = () => skyList.setMine(myStarListItem(myStar.my, (k) => (k === myStarPos?.key ? myStarPos.name : null) ?? TARGET_NAMES[k] ?? null));
syncSkyListMine();
// #169: 모든 설정 칸이 붙은 뒤 묶음으로 정리(기능은 그대로, 자리만) + '내 설정 기억하기'(결정 018: 기본 꺼짐, 켰을 때만 저장)
arrangeSettings({ dev: devSettingsShown({ search: window.location.search }) }); // 개발 서버에서도 ?dev=1일 때만
const rememberBox = document.getElementById('remember');
rememberBox.checked = settingsStore().remember;
rememberBox.addEventListener('change', () => settingsStore().setRemember(rememberBox.checked));
let skyListAt = 0;
// #169 헬멧 화면에 모으는 값: 화면 시각의 Kp(바다 분위기와 같은 값 → 고정·다시 보기 → 지금 예보 순), 망원 한 줄(배율·잠근 대상·거리)
function hudKp() {
  return overrideKp() ?? screenWx.sea ?? lastForecast?.forecast?.kp ?? null;
}
let hudDist = { key: null, at: -Infinity, text: null };
function hudScope(tele) {
  const key = scopeFollow.target;
  if (!tele || !key) return scopeLine(tele, null, null);
  if (key !== hudDist.key || Math.abs(screenMs - hudDist.at) > 60_000) { // 행성 거리는 화면 1분마다만 다시(가벼움)
    const observerKm = skyFrame.discBasisEq.toObs.map((c) => c * skyFrame.distanceToEarthKm);
    const planetsAu = PLANET_KEYS.includes(key) ? { [key]: planetsAt(screenMs, observerKm)[key].deltaAu } : {};
    hudDist = { key, at: screenMs, text: targetDistance(key, { planetsAu, earthKm: skyFrame.distanceToEarthKm }) };
  }
  return scopeLine(tele, TARGET_NAMES[key] ?? null, hudDist.text);
}
/** 망원 배율 z로 당김(휠 한 줄과 같은 길: 1인칭 + 망원 구간). 가장 깊이 당긴 뒤 필요한 만큼 뺌 */
function zoomTo(z) {
  const maxZoom = baseFov / minFovDeg(baseFov, true);
  room.wheel(-1e7, teleSpanPx());
  room.wheel(Math.max(0, Math.log(maxZoom / Math.min(z, maxZoom))) / ZOOM.telePerPx, teleSpanPx());
}
/** 고른 대상에 알맞은 배율(#281): 해·행성은 지금 보이는 지름(행성은 '크게' 배율 포함), 명소는 사진 시야각 */
function gotoZoomFor(key) {
  if (key === 'sun') return gotoZoom('sun', baseFov, sunAngularDiameterDeg(new Date(screenMs)));
  if (key === 'earth') return gotoZoom('earth', baseFov, earthAngleDeg);
  if (PLANET_KEYS.includes(key)) {
    const p = planetsAt(screenMs, skyFrame.discBasisEq.toObs.map((c) => c * skyFrame.distanceToEarthKm))[key];
    return gotoZoom('planet', baseFov, p ? (p.diamArcsec / 3600) * (planetZoom.on ? planetZoom.scale : 1) : 0);
  }
  const lm = SKY_LANDMARK_PHOTOS[key];
  // #295 내 별(hip): 카드 사진과 같은 시야쯤(점 하나라 크기 대신 둘레 1°)
  return gotoZoom('landmark', baseFov, lm ? Math.max(...lm.fovDeg) : hipOf(key) !== null ? 1 : undefined);
}
function stepSkyGoto(dt) {
  if (!skyGoto) return;
  const was = skyGoto.phase;
  const phase = stepGoto(skyGoto, look, dt, scopeTargets()[skyGoto.key], { reduced: settings.reduced });
  if (phase === 'stop') { skyGoto = null; return; }
  if (phase === 'zoom' && was === 'turn') {
    zoomTo(gotoZoomCapped(gotoZoomFor(skyGoto.key), baseFov, minFovDeg(baseFov, true), zoomLimitFov(skyGoto.key))); // 대상별 최대 배율(#244) 안에서
  }
  // 다 당겨지면(목표 시야의 1.2배 안, 망원 구간) 잠금 — 그 뒤로는 잠금이 정확히 따라감
  if (phase === 'zoom' && isTelescope(look.fov) && look.fov < look.targetFov * 1.2) {
    lockTarget(scopeFollow, skyGoto.key, look);
    skyGoto = null;
  }
}
const drawSize = new THREE.Vector2();
const frameSetting = loadFrameSetting(auroraStorage);
// #99 측정 모드: 그리기 고리를 감싸 프레임 작업 시간을 잰다(측정이 아니면 그대로)
let rawDraw = null;
let frameNo = 0;
let benchWrapped = null;
let tourWeatherInstant = false;
const benchDraw = (draw) => { rawDraw = draw; return (dt, elapsed) => (benchWrapped ?? draw)(dt, elapsed); };
const loop = createFrameLoop({
  renderer,
  cap: frameSetting.cap,
  draw: benchDraw((dt, elapsed) => {
    // Q135 눈 뜨는 느낌: 들어가기 전 어둡게 → 들어가면 천천히 밝게(움직임 줄이기면 바로). 측정 모드는 늘 1
    if (readyGate && wakeAt === null && stepReadyGate(readyGate, performance.now() / 1000, dt * 1000)) wakeAt = performance.now();
    renderer.toneMappingExposure = benchOpt.on || tourMode ? 1 : wakeExposure(wakeAt === null ? null : (performance.now() - wakeAt) / 1000, settings.reduced);
    const zoomFloor = zoomFloorDeg(baseFov, minFovDeg(baseFov, true), zoomLimitFov()); // #244 대상별 최대 배율(사진이 또렷한 데까지), 기본 시야 넘지 않음
    room.clampTele(zoomFloor / baseFov); // 막힌 뒤 휠이 쌓이지 않게
    look.targetFov = clamp(baseFov * room.fovScale, zoomFloor, baseFov); // 휠 한 줄(Q57): 3인칭 1배, 1인칭은 당긴 만큼 망원
    pointerLook.update(dt); // Q/E 돌기
    stepSkyGoto(dt); // #232 ②: 목록에서 고른 대상 쪽으로 천천히(손이 움직이면 그만둠)
    stepLook(look, dt, { reduced: settings.reduced, baseFov }); // 확대할수록 따라가기·관성이 짧아짐(망원 조종)
    stepSky();
    if (orbit.active && (room.view !== 'third' || room.blend > 0.01)) endOrbit(); // 1인칭으로 바뀌면 돌아오기 시작
    stepOrbit(orbit, dt, { reduced: settings.reduced });
    orbitFade = room.blend; // #202 ⑤: 1인칭으로 바뀌는 만큼 둘레 각도도 줄어 1인칭에서 0(회전·자리 같은 값)
    const off = orbitOffset(orbit, orbitFade);
    camera.rotation.set(look.pitch + off.pitch, cameraYaw(look, off), 0); // #161: 카메라에만 더함(잠금 뒤 아래에서 한 번 더)
    const roomY = room.update(dt, elapsed); // x·z는 시점(room.js). room.blend는 이 update 뒤의 값
    if (camlog) {
      const r = window.__dalmeongRoom?.() ?? {};
      camlog.frame({ yaw: look.yaw, pitch: look.pitch, targetYaw: look.targetYaw, targetPitch: look.targetPitch, camYaw: camera.rotation.y, camPitch: camera.rotation.x, body: r.yaw ?? 0, head: r.head ?? 0, headRel: r.headRel ?? 0, orbitYaw: orbit.yaw, view: room.view, blend: room.blend });
    }
    // 숨 흔들림은 1인칭에서만(다듬기 11/21): 3인칭 화면은 흔들리지 않음, 우주복의 숨(가슴·어깨·LED, avatars.js)은 그대로
    camera.position.y = roomY + EYE_HEIGHT + viewBreathOffset(elapsed, settings.reduced, room.blend);
    // #232 ⑤: 하늘 시계·카메라 자리가 정해진 뒤 그 프레임의 대상 방향으로 잠금 → 시선을 정확히 맞추고 카메라를 돌림
    updateScopeTargets();
    const scope = stepFollow(scopeFollow, look, dt, { active: isTelescope(look.fov), targets: scopeTargets(), reduced: settings.reduced });
    following = scope.target;
    zoomFocus = scope.target ?? scope.hint ?? null; // #244: 다음 프레임 배율 제한의 기준(잠긴 대상, 없으면 가운데 근처)
    stepCompass(isTelescope(look.fov), off);
    if (skyList.open && elapsed - skyListAt > 1) { skyListAt = elapsed; skyList.refresh(scopeTargets()); }
    camera.rotation.set(look.pitch + off.pitch, cameraYaw(look, off), 0); // #161: 카메라에만 더함(나침반도 같은 값, 1인칭 섞임만큼 줄인 둘레 각도)
    camera.fov = look.fov;
    // 은은하게(별 점이 주인공), 확대하면 시야에 비례해 더 은은하게 (별 점은 그대로 또렷)
    scene.backgroundIntensity = SKY_PANORAMA.intensity * (look.fov / baseFov);
    camera.updateProjectionMatrix();
    renderer.getDrawingBufferSize(drawSize);
    if (!globeTookOver && earthFirst.look !== 'globe') earth.update(camera, drawSize.y, earthAngleDeg, dt); // 공이 넘겨받으면(#292: 나타나기 시작하면) 예전 원판 타일은 받지 않음
    camera.getWorldDirection(viewDirV);
    camera.updateMatrixWorld();
    followCamera(camera.position); // #377 별·별자리·내 별·망원 사진 구의 가운데 = 눈(행성·명소처럼), 동그라미와 같은 방향
    constellations?.update(camera, skyRotation, window.innerWidth, window.innerHeight, dt, elapsed); // 켜져 있으면 넓게 볼 때도(#300)
    gotoArrow.update(entered && gotoArrow.key ? scopeTargets()[gotoArrow.key] ?? null : null, camera);
    skyObjects.update(dt, {
      ms: screenMs, eqToScene: skyFrame.eqToScene, observerKm: skyFrame.discBasisEq.toObs.map((c) => c * skyFrame.distanceToEarthKm),
      camPos: camera.position, viewDir: [viewDirV.x, viewDirV.y, viewDirV.z], fovDeg: look.fov, heightPx: window.innerHeight,
      tele: isTelescope(look.fov), dim: seam, planetScale: planetScaleAt(look.fov, planetZoom.scale, planetZoom.on),
    });
    myStarGlow.update(dt);
    comets.update(dt, { ms: screenMs, eqToScene: skyFrame.eqToScene, sunEq: skyFrame.sunEq, dim: seam, scope: scopeMix(look.fov) }); // #281 망원 때만
    showScopeMark(scope.hint, scope.target);
    stepReplay();
    stepScreenWeather(); // #187: 화면 시각의 Kp로 바다·오로라
    const mood = seaMood.step(dt); // 한 단계에 3분(sea-mood.js STEP_SEC), 탭이 숨으면 멈췄다 이어짐
    sea.setMood(mood);
    seaSound.setDepth(mood.depth);
    seaSound.setSurf(mood.surf); // #158: 잔잔이면 파도 소리 대신 물가 찰랑임
    sea.update(elapsed, dt);
    seaSound.update(elapsed);
    stepSunLight();
    const surface = { screenMs }; // 해 표면 = 화면 시각의 실제 사진(sun.js)
    stepGlobe(dt);
    const teleOn = isTelescope(look.fov); // 망원 구간(표시 글자는 확대 ×1.2부터 — telescopeLabel)
    stepGibs(dt, teleOn); // #243 망원 지구 조각
    stepHips(dt, teleOn); // #370 망원 하늘 HiPS(?hips=1)
    skyClockUi.update(screenMs);
    const tele = followLabel(telescopeLabel(look.fov, baseFov), following); // '확대 ×1.5'·'망원 ×N', 따라가는 중이면 '… · 따라가는 중'
    // #312 ②③ 영상이 열려 있는데 라디오 창으로 안 보이면(창 닫음·H·설정이 덮음) 왼쪽 아래 작은 창으로 — 보이지 않는 재생 금지(YouTube 정책)
    const ytMini = miniPlayer({ open: !!myYouTube?.isOpen(), radioOpen: sideButtons.open() === 'radio', screenOnly: document.body.classList.contains('screen-only'), dockUnder: document.body.classList.contains('dock-under') });
    if (ytMini !== document.body.classList.contains('yt-mini')) document.body.classList.toggle('yt-mini', ytMini);
    sunView.setEclipse(eclipseNow.cover); // #90 원판 밖으로 퍼지는 눈부심도 가린 만큼 줄임
    sunView.update(dt, look.fov / baseFov, surface, teleOn, sunNow.scene); // 망원일 때만 실제 플레어 한 줄(#89)
    if (tele !== teleShown) {
      teleShown = tele;
      if (tele) teleEl.textContent = tele; // 사라질 때는 글자를 그대로 둔 채 흐려짐
      teleEl.classList.toggle('on', !!tele);
    }
    stepDistNote(teleOn);
    stepInfoCard(teleOn && room.blend > 0.5, scope.target ?? scope.hint, elapsed);
    spaceSound.update(dt, seaMood.level); // #49: 바다와 같은 level
    if (!soundHint.done) soundHintEl.classList.toggle('show', stepSoundHint(soundHint, dt, { ...spaceSound.stats(), level: seaMood.level }));
    visorSparkle.update(dt, seaMood.level, room.blend); // #49: 바이저 안(1인칭)에서만
    stepCme(look.fov / baseFov); // #49: 망원으로 해를 볼 때 해 둘레에 실제 CME 사진
    if (auroraEnabled) aurora.setStorm(feelParams(seaMood.level)); // Q84: 위로만 키운 높이·밝기는 예보 단계(바다와 같은 신호)
    skyMix = stepSkyMix(skyMix, skyTarget(skyStyle), dt);
    illustSky.update(camera, easeSkyMix(skyMix)); // 섞임 0(원본)이면 그리지 않음
    if (auroraEnabled) aurora.update(elapsed, dt, settings.reduced); // 꺼져 있으면 셰이더를 그리지 않음
    // #150 ①②: 실제 태양풍(주소 옵션·다시 보기 때는 단계의 대표 값), 색·밝기는 바다와 같은 level
    const useRealWind = !seaFixed && replayStartMs === null;
    const wind = windFor(solarWind, seaMood.target, useRealWind);
    spaceWeatherViz.update(dt, { sunDisc: sunNow.disc, wind, level: seaMood.level, reduced: settings.reduced, immediate: tourWeatherInstant });
    showWindCredit(windSource(wind, { useReal: useRealWind, replaying: replayStartMs !== null }));
    // 1인칭 안쪽 반사: 머리 자리 환경 큐브(바이저 반사 끔이면 하늘 큐브), 해 반짝임은 빛 방향(= 해 자리)이 반사 방향일 때만
    helmetView.update(room.blend, camera, elapsed, {
      reduced: settings.reduced,
      env: visorReflect.envMap ?? (scene.background?.isCubeTexture ? scene.background : null),
      sunDir: sun.position,
      breathSec: room.breathSec, // 김 서림 = 공통 숨 시계(Q76) — 숨소리도 같은 시계의 0초에 시작
    });
    // #99 A·B: 1인칭에서 헬멧 패스가 켜지면 FXAA 패스는 쉼(한 패스로), 바이저 반사는 visorEvery 프레임마다.
    // 3인칭 해 눈부심 번짐(#70 Q83)만 켜진 때는 FXAA를 그대로(firstPerson)
    fxaaPass.enabled = preset.aa === 'fxaa' && !fxaaPass.userData.off && !(preset.helmetMerge && helmetView.firstPerson);
    skyFade.update(dt); // #167 후속: 옛 은하수 지우기(바꾸는 중일 때만)
    if (terrainSwap?.update(dt)) {
      moonTerrain = terrainSwap.terrain;
      terrainSwap.done.resolve();
      terrainSwap = null;
    }
    if (look.fov < baseFov * 0.7) telescopeSeen.resolve();
    if (frameNo++ % preset.visorEvery === 0) visorReflect.update(elapsed, room.selfHead, [room.selfBody]);
    benchCrowd?.update(dt, elapsed, visorReflect.envMap ?? (scene.background?.isCubeTexture ? scene.background : null));
    // #204: 화살표 방향 = 장면의 실제 자리(해 = 하늘 시계의 해 방향, 지구 = 지구 위치 − 카메라). 카메라 회전·시야가 정해진 뒤
    helmetHud.update({
      blend: room.blend, mood: seaMood.target, screenMs, camera, earthPos: earth.group.position, sunDir: sunNow.scene, sunBelow: sunNow.elevDeg < 0, entered,
      kp: hudKp(), forecast: hudForecastView, music: radio?.music && radio.nowTrack ? radio.nowTrack.title : null, scope: hudScope(tele),
    });
    composer.render(dt);
  }),
});
// Q108 + #167 후속(사람 요청 11/21): 설정 '화질'을 고르면 바로 바뀜(저장도 해서 다음 접속에도).
// 가벼운 항목(MSAA 표본·FXAA·픽셀 배율·블룸·헬멧 한 패스·바이저 간격·일러스트 하늘)은 그 자리에서,
// 무거운 항목(지형·은하수·지구 4d)은 뒤에서 받아 1.5초 크로스페이드로(quality-swap.js, earth.js). 주소 ?preset=는 처음 값만 정함
let terrainFor = preset.terrain; // 마지막으로 맞춘(또는 맞추려 한) 값 — 실패해도 같은 값으로 되풀이하지 않게
let skyFor = preset.milkyFace;
let heavyBusy = false;
async function applyHeavy() {
  if (heavyBusy) return; // 하는 중이면 끝난 뒤 아래 고리가 지금 묶음을 다시 봄
  heavyBusy = true;
  try {
    for (;;) {
      const want = preset;
      if (want.terrain !== terrainFor) {
        terrainFor = want.terrain;
        await moonTerrain.ready; // 처음 지형이 아직 받는 중이면 끝난 뒤에(사진을 나중에 덮어쓰지 않게)
        const swap = await prepareTerrainSwap({ renderer, scene, camera, regolith, from: moonTerrain, detail: want.terrain });
        if (swap) {
          terrainSwap = Object.assign(swap, { done: deferred() });
          await terrainSwap.done.promise;
        }
        continue;
      }
      if (want.milkyFace !== skyFor) {
        skyFor = want.milkyFace;
        await afterFirst.promise;
        await bakeSkyFor(want);
        continue;
      }
      break;
    }
  } finally {
    heavyBusy = false;
  }
}
function applyQuality(name) {
  const next = presetFor(name);
  const { light } = qualityChanges(preset, next);
  preset = next; // visorEvery·FXAA 켜짐은 그리기 고리가 매 프레임 preset에서 읽음
  if (light.includes('aa') || light.includes('msaa')) {
    const samples = msaaSamples(preset);
    for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
      if (rt.samples === samples) continue;
      rt.samples = samples;
      rt.dispose(); // 다음 그리기에서 새 표본 수로 다시 만들어짐(측정 모드 토글과 같은 방법)
    }
  }
  if (light.includes('pixelScale') || light.includes('dprCap')) {
    dpr = dprFor(window.devicePixelRatio, preset);
    renderer.setPixelRatio(dpr);
    composer.setPixelRatio(dpr);
    POINT_RATIO.value = dpr; // #312: 별 점 크기도 새 비율로(예전에는 처음 연 화질의 비율에 머묾)
    onResize(); // 크기·FXAA·바다·블룸(composer가 패스마다 setSize) 다시
  }
  if (light.includes('bloom')) applyBloom();
  if (light.includes('helmetMerge')) {
    const m = helmetView.pass.material; // 헬멧 셰이더의 한 패스 분기(HELMET_LITE)만 바꿔 다시 컴파일
    if (preset.helmetMerge) m.defines.HELMET_LITE = '';
    else delete m.defines.HELMET_LITE;
    m.needsUpdate = true;
  }
  if (light.includes('illust')) {
    skyStyle = preset.illust ? loadSkyStyle(auroraStorage) : 'original'; // 하늘 섞임은 stepSkyMix가 천천히
    skyInput.value = skyStyle;
    skyCredit.hidden = skyStyle !== 'illust';
  }
  earthFullWhenFirst();
  applyHeavy();
}
const qualityInput = document.getElementById('quality');
qualityInput.value = preset.name;
qualityInput.addEventListener('change', () => {
  saveQuality(qualityStorage, qualityInput.value);
  applyQuality(qualityInput.value);
});
const frameCapInput = document.getElementById('frame-cap');
const frameMeterInput = document.getElementById('frame-meter-show');
const frameMeter = createFrameMeter(document.getElementById('frame-meter'), loop);
frameCapInput.value = String(frameSetting.cap);
frameMeterInput.checked = frameSetting.meter;
frameMeter.setVisible(frameSetting.meter);
frameCapInput.addEventListener('change', () => {
  frameSetting.cap = normalizeCap(frameCapInput.value);
  loop.setCap(frameSetting.cap);
  saveFrameSetting(auroraStorage, frameSetting);
});
frameMeterInput.addEventListener('change', () => {
  frameSetting.meter = frameMeterInput.checked;
  frameMeter.setVisible(frameSetting.meter);
  saveFrameSetting(auroraStorage, frameSetting);
});

if (benchOpt.on) {
  // 입장한 상태(3인칭)에서 시작. 기능 목록은 지금 만들어진 것들로, 끝나면 표를 화면·콘솔·__dalmeong.bench에
  enterBtn.click();
  const panel = mountBenchPanel();
  const gl = renderer.getContext();
  const toggles = benchToggles({ scene, renderer, composer, dpr, sea, earth, earthLapse: globe, helmetView, visorReflect, crowd: benchCrowd, fxaaPass: preset.aa === 'fxaa' ? fxaaPass : null, moonTerrain, spaceWeatherViz, domeEdge });
  const run = startBench({
    toggles, loop, gl, setView: setViewByKey, cfg: BENCH,
    onProgress: panel.progress,
    onDone: ({ table, results }) => {
      const md = toMarkdown(table, {
        gpu: gpuName(gl), size: `${window.innerWidth}×${window.innerHeight}`, dpr, preset: preset.label, crowd: benchOpt.crowd, when: new Date().toLocaleString('ko-KR'),
      });
      window.__dalmeong.bench = { table, results: results.map((r) => ({ kind: r.step.kind, name: r.step.toggle?.name, view: r.step.view, work: r.work })), markdown: md };
      console.log(md);
      console.table(table.rows);
      panel.done(md);
    },
  });
  benchWrapped = run.wrap(rawDraw);
}

// ── 측정 투어(#170 ③, 사람 승인 11/22): ?bench=tour(전체, 5분 안) · ?bench=tour-quick(빠른) ──
// 사람 입력 없이 bench-tour.js의 구간대로 화질·우주 날씨·다른 사람·시점을 바꾸고, 키 입력(걷기·점프·앉기·표정·시점)과
// 시선·망원·둘레 돌기를 흉내 내며 잰다. 수정 전후를 같은 주소로 비교. 끝나면 표 + '표 복사', window.__dalmeong.tour
if (tourMode) {
  enterBtn.click();
  const panel = mountBenchPanel();
  const gl = renderer.getContext();
  const yaw0 = look.targetYaw;
  const pitch0 = look.targetPitch;
  const key = (code, down, k = '') => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: k }));
  const tap = (code, k = '') => { key(code, true, k); key(code, false, k); };
  const held = new Set();
  const hold = (code, on) => { if (on && !held.has(code)) { held.add(code); key(code, true); } else if (!on && held.has(code)) { held.delete(code); key(code, false); } };
  const releaseAll = () => { for (const c of [...held]) hold(c, false); if (orbit.active) endOrbit(); };
  const lookAt = (yaw, pitch) => Object.assign(look, { targetYaw: yaw, targetPitch: pitch, velYaw: 0, velPitch: 0 });
  const aimDir = (d) => { if (!d) return; const a = dirToYawPitch(d); lookAt(a.yaw, a.pitch); };
  const zoomOut = () => { room.wheel(40000, teleSpanPx()); }; // 망원·1인칭에서 3인칭 기본 거리로
  let fired = new Set();
  const env = { size: `${window.innerWidth}×${window.innerHeight}`, cap: loop.stats().cap, gpu: gpuName(gl), hudShadow: hudShadowFromQuery(window.location.search), charging: undefined };
  navigator.getBattery?.().then((b) => { env.charging = b.charging; }).catch(() => {});
  seaMood.setStepSec(0.3); // 투어 동안 우주 날씨 단계를 빨리(구간 settle 안에)
  tourWeatherInstant = true;
  const run = startTour({
    mode: tourMode, loop, gl,
    setup: (seg) => {
      releaseAll();
      fired = new Set();
      if (scopeFollow.target !== null) lockScope(); // 잠금 풀기
      resetTourLook(look, orbit, { yaw: yaw0, pitch: pitch0, fov: baseFov });
      room.resetForTour({ yaw: yaw0, mode: seg.view });
      if (preset.name !== seg.quality) applyQuality(seg.quality);
      if (seaFixed !== seg.sea) { seaFixed = seg.sea; seaFixedFrom_ = 'url'; refreshSeaMood(); }
      seaMood.step(1); // 0.3초/단계이므로 목표 단계까지 즉시(최대 두 단계)
      benchCrowd?.setVisible(seg.crowd > 0);
      lookAt(yaw0, pitch0);
      if (seg.action === 'walk') hold('KeyW', true);
      else if (seg.action === 'sea') lookAt(yaw0, -10 * DEG);
      else if (seg.action === 'sky') lookAt(yaw0, 70 * DEG);
      else if (seg.action === 'ground') lookAt(yaw0 + Math.PI, -40 * DEG);
      else if (seg.action === 'sunWide' || seg.action === 'sunTele') aimDir(sunNow.scene);
      else if (seg.action === 'earthTele') { aimDir(earthDirScene); room.wheel(-8000, teleSpanPx()); }
      if (seg.action === 'sunTele') room.wheel(-8000, teleSpanPx());
    },
    act: (seg, t, dt) => {
      const once = (name, at, fn) => { if (t >= at && !fired.has(name)) { fired.add(name); fn(); } };
      if (seg.action === 'look360') look.targetYaw += ((2 * Math.PI) / (TOUR.settleSec + TOUR.measureSec)) * dt;
      else if (seg.action === 'sunTele') once('lock', 0.6, () => lockScope());
      else if (seg.action === 'play') {
        once('jump1', 0.1, () => tap('Space', ' '));
        once('left', 0.4, () => hold('KeyA', true));
        once('jump2', 0.8, () => tap('Space', ' '));
        once('back', 1.2, () => { hold('KeyA', false); hold('KeyS', true); });
        once('orbit', 1.6, () => { hold('KeyS', false); orbitPress(orbit, { mode: room.view, blend: room.blend }); });
        if (t > 1.6 && t < 2.6 && orbit.active) moveOrbit(240 * dt, 0);
        once('orbitEnd', 2.6, () => endOrbit());
        once('face', 2.8, () => tap('Digit2', '2'));
        once('sit', 3.1, () => tap('KeyF', 'f'));
        once('stand', 3.7, () => tap('KeyF', 'f'));
        once('view1', 4.0, () => tap('KeyV', 'v'));
        once('view2', 4.6, () => tap('KeyV', 'v'));
      }
    },
    finish: () => { releaseAll(); zoomOut(); setViewByKey('third'); seaMood.setStepSec(STEP_SEC); tourWeatherInstant = false; },
    onProgress: ({ index, total, step, remainSec }) => {
      const s = step.seg;
      const what = step.kind === 'warm' ? '준비(사진·셰이더 올리는 중)' : step.kind === 'switch' ? `화질 ${QUALITY_NAMES[s.quality] ?? s.quality}로 바꾸는 중` : `화질 ${QUALITY_NAMES[s.quality] ?? s.quality} · ${SEA_LABEL[s.sea]} · ${s.view === 'first' ? '1인칭' : '3인칭'} · ${s.label} · 다른 사람 ${s.crowd}명`;
      panel.text(`측정 투어(${tourMode === 'quick' ? '빠른' : '전체'}) — ${index + 1}/${total} · ${what}\n남은 시간 약 ${Math.ceil(remainSec)}초 · 창을 건드리지 말고 기다려 주세요`);
    },
    onDone: ({ rows }) => {
      const mem = performance.memory?.usedJSHeapSize;
      const md = tourMarkdown(rows, { ...env, dpr, memMB: Number.isFinite(mem) ? Math.round(mem / 1e6) : NaN, when: new Date().toLocaleString('ko-KR') }, tourMode);
      window.__dalmeong.tour = { rows, markdown: md };
      console.log(md);
      panel.done(md);
    },
  });
  benchWrapped = run.wrap(rawDraw);
}
// 확인용(스크린샷·측정 스크립트가 읽음): 상태를 읽기만 하고 조작은 하지 않는다
window.__dalmeong = {
  /** 확인용(#179): 대상 쪽을 보고 휠로 망원까지 당김. 예) __dalmeong.aim('jupiter', 8000) */
  aim: (key, wheelPx = 8000) => {
    // #377 별 번호('hip:N')도: 망원으로 한 번 당겨 별 목록을 받은 뒤, 지평선 위인 별만(그린 별·사진 별 자리 대조용)
    // #396 측정 대본: 'yp:방위,고도'(도) — 대상별 확대 한계 없이 높은 하늘 한 곳(사람이 아무 데나 당겨 보는 것처럼)
    const yp = /^yp:(-?[\d.]+),(-?[\d.]+)$/.exec(key);
    const s = starsByKey.get(key);
    const d = yp ? null : scopeTargets()[key] ?? (s && aboveHorizon(starToScene(s.eq)) ? starToScene(s.eq) : null);
    if (!d && !yp) return false;
    const a = yp ? { yaw: Number(yp[1]) * DEG, pitch: Number(yp[2]) * DEG } : dirToYawPitch(d);
    Object.assign(look, { yaw: a.yaw, targetYaw: a.yaw, pitch: a.pitch, targetPitch: a.pitch, velYaw: 0, velPitch: 0 });
    room.wheel(-wheelPx, teleSpanPx());
    return true;
  },
  lockScope: () => lockScope(),
  skyObjects: () => ({ ...skyObjects.stats(), lock: scopeFollow.target, mark: markShown, enlarged: skyObjects.enlarged(), card: infoCard.stats(), photoStar: photoLookup ? { state: photoStar?.state ?? null, lines: photoStar?.info.lines ?? null, ...photoLookup.stats() } : null, constellations: constellations?.stats() ?? null }),
  comets: () => comets.stats(),
  myStarGlow: () => myStarGlow.stats(),
  stats: () => ({ ready: readyGate && { why: readyGate.why, waitSec: readyGate.readyAt === null ? null : +(readyGate.readyAt - readyGate.start).toFixed(2), prewarm: prewarmStats }, ...earth.stats(), aurora: aurora.stats(), spaceWeather: spaceWeatherViz.stats(), illustSky: illustSky.stats(), sea: sea.stats(), domeEdge: domeEdge.stats(), monuments: monuments.stats(), terrain: moonTerrain.stats(), quality: { name: preset.name, dpr, msaa: composer.renderTarget1.samples, swapping: { terrain: !!terrainSwap, sky: skyFade.fading() } }, seaMood: { target: seaMood.target, level: seaMood.level, fixed: seaFixed, screen: { ...screenWx } }, stormFeel: { sound: spaceSound.stats(), sparkle: visorSparkle.stats(), cme: cmeHalo.stats() }, milkyWay: { ...milkyWay }, hips: hipsSky?.stats() ?? null, fov: look.fov, pitchDeg: look.pitch / DEG, yawDeg: look.yaw / DEG, sun: sunView.stats({ firstPerson: room.blend > 0.5 }), frame: loop.stats(), radio: radio.stats(), weatherVoice: weatherVoice.stats(), audio: peekHelmetAudio()?.stats() ?? null, sky: { screenAt: new Date(screenMs).toISOString(), speed: skyOpt.speed, distanceKm: skyOpt.distanceKm, lapMin: lapMs / 60_000, seam, site, subObs: skyFrame.subObs, earthDeg: earthAngleDeg, ui: skyClockUi.stats() }, sunNow: { ...sunNow }, eclipse: { demo: eclipseDemo, sepDeg: +eclipseNow.sepDeg.toFixed(2), cover: +eclipseNow.cover.toFixed(3), ring: eclipseRing.stats(), shadow: shadowNow && { umbraKm: Math.round(shadowNow.umbraKm) } }, globe: globe.stats(), skyEvents: skyEvents.stats(), hud: helmetHud.stats() }),
};

// 파도 소리(#48): 기본 꺼짐, '외부 마이크'를 켜면 8초에 걸쳐 들림(결정 004). 끌 때 3초
// 처음 입장 때만 안내를 몇 초 띄우고 사라짐(이 브라우저에 한 번)
const seaSoundInput = document.getElementById('sea-sound');
const seaStore = settingsStorage();
seaSoundInput.checked = loadSeaSoundOn(seaStore); // #202 ⑤: 기본 켜짐, 끄면 기억
seaSoundInput.addEventListener('change', () => {
  saveSeaSoundOn(seaStore, seaSoundInput.checked);
  if (entered) seaSound.setEnabled(seaSoundInput.checked); // 입장 전에는 저장만(소리는 입장 클릭 안에서)
});
