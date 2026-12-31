// 돌아가는 지구 공(#187, 결정 018): 1/5 거리 달에서 보는 지구를 원판 하나의 셰이더로 그린다(구 메시 대신 — 가볍게).
// 원판의 픽셀마다 관측자 거리(obsR, 지구 반지름 단위)에서 시선을 쏘아 지구 표면 점을 찾고(earth-shade.js와 같은 방법),
// 그 점의 위경도로 등장방형 지도들을 읽는다:
//   낮 = Blue Marble(월별이면 화면 시각의 달) · 구름 = GMGSI 장파 적외선(화면 시각의 실제 사진, 밝을수록 차가움 → 구름)
//   · 보이는 면 = 히마와리-9 실제 컬러(화면 시각의 사진이 있을 때) · 밤 = Black Marble 도시 불빛(구름이 가리면 덜 보임)
// 낮밤 경계는 화면 시각의 해(원판 좌표, sky-clock.js)로. 원판 한가운데 경도(subLon)가 바뀌면 지구가 돈다.
// 원판 좌표: x = 동쪽, y = 북쪽, z = 관측자 쪽(aurora-geo.js와 같음). 이음매 흐림(dim)·처음 나타남(fade)도 여기서.
import * as THREE from 'three';
import { EARTH_SHADE } from './day-night.js';
import { SAT_R, TAN_LIMB, latLonToEcef, subsolarPoint } from './aurora-geo.js';
import { HIMAWARI_LON_DEG } from './sky-clock.js';
import { createDetailFade } from './detail-fade.js';
import { loadImageTexture } from './image-texture.js';
import { BASE_URL, GLOBAL_RECENT_URL, HIMAWARI_RECENT_URL, createMapSwitch, dayMapFor, framesFrom, keepFor, parseBase, trackAt } from './earth-globe-data.js';

/**
 * #43 밝은 띠·밤 붉은 호주(사람 11/22): 히마와리 사진은 **찍힌 시각의 해**로 밝다. 화면 시각과 몇 시간 다르거나(가장 최근 사진 유지)
 * 낮밤 경계 근처(해가 낮아 사진이 어두움)면, 화면의 낮밤과 사진의 낮밤이 어긋나 '밤 → 밝은 띠 → 어두움 → 낮'이 생김.
 * 그래서 히마와리는 사진 시각에 해가 충분히 높았던 곳(해 고도 sin 값 lo → hi)에만 얹고, 나머지는 바탕을 화면 시각의 해 하나로 밝힘
 */
export const HIM_LIT = { lo: Math.sin((3 * Math.PI) / 180), hi: Math.sin((15 * Math.PI) / 180) };
/** 시각 ms의 해 바로 아래 방향(지구 고정: x 경도 0°, z 북극 — 셰이더의 e와 같은 틀) */
export function photoSunEcef(ms) {
  const s = subsolarPoint(new Date(ms));
  return latLonToEcef(s.latDeg, s.lonDeg);
}
/** 셰이더와 같은 식: 지구 고정 점 e(단위)에서 사진 시각 해 sunE로 히마와리를 얹는 정도 0~1 */
export function himawariLit(e, sunE) {
  const c = e[0] * sunE[0] + e[1] * sunE[1] + e[2] * sunE[2];
  const t = Math.min(1, Math.max(0, (c - HIM_LIT.lo) / (HIM_LIT.hi - HIM_LIT.lo)));
  return t * t * (3 - 2 * t);
}
/**
 * 셰이더와 같은 식(#43 검토 1): 두 사진을 **각자 찍힌 시각의 해**로 밤 가림을 한 뒤 섞는다.
 * 섞은 평균 시각 하나로 가리면 사진 간격이 길 때(수집 누락) 한 장의 밤이 비친다.
 * 반환: wA·wB = 각 사진이 얹히는 몫(0~1, 합 ≤ 1). 사진의 밤 쪽(그 장의 lit = 0)은 몫이 0.
 */
export function himawariBlend(e, sunA, sunB, mix) {
  const wA = (1 - mix) * himawariLit(e, sunA), wB = mix * himawariLit(e, sunB);
  return { wA, wB };
}

/** 레일리 산란 세기 ∝ λ⁻⁴ → 파랑(마지막 파장)을 1로 둔 비율. 대기 빛 색(Q133, 결정 018) */
export function rayleighRatio(nm) {
  const ref = nm[nm.length - 1];
  return nm.map((l) => (ref / l) ** 4);
}
const srgbToLinear = (c) => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
/** 대기 빛 세기 k: 선형 색에서 Blue Marble 바다 + k·rim ≈ 히마와리 바다(최소제곱). 입력은 sRGB 0~255 */
export function oceanMatchHaze(blueMarbleSrgb, himawariSrgb, rim) {
  const b = blueMarbleSrgb.map(srgbToLinear), h = himawariSrgb.map(srgbToLinear);
  return rim.reduce((s, r, i) => s + r * (h[i] - b[i]), 0) / rim.reduce((s, r) => s + r * r, 0);
}
// 맑은 바다 색 실측(sRGB 중앙값, 2026-11-21): 히마와리 True Color 02·03·04시 UTC 원판 가운데(반지름 60% 안)의 맑은 바다,
// Blue Marble 11월 서태평양(위도 ±35°, 동경 110~175°)의 맑은 바다. 잰 방법은 PR 본문
export const OCEAN_SAMPLE = { himawari: [19, 50, 78], blueMarble: [3, 6, 21] };
const RIM = rayleighRatio([650, 550, 450]); // 빨강·초록·파랑 ≈ 0.23 : 0.45 : 1

export const GLOBE = {
  cloud: [0.3, 0.72], // GMGSI 밝기(0~1) → 구름 불투명도 경계(차가울수록 진함). 0 = 값 없음 → 구름 없음
  cloudMax: 0.92,
  lightsFloor: 0.08, // Black Marble 바탕(어두운 땅)을 빼고 불빛만
  lightsGain: 1.8,
  rim: RIM, // 대기 빛 색 = 실제 하늘색 비율(레일리 λ⁻⁴). 낮 쪽 가장자리는 rimGain만큼 더 진하게
  rimGain: 0.35,
  // 낮 쪽 전체의 대기 산란 세기: Blue Marble(대기 없음) 바다가 히마와리 실제 사진의 바다색이 되게 실측으로 맞춤(≈ 0.067).
  // 히마와리 사진에는 대기가 이미 들어 있어 그 위에는 더하지 않는다(셰이더 himK). 채도 연출 없음
  haze: oceanMatchHaze(OCEAN_SAMPLE.blueMarble, OCEAN_SAMPLE.himawari, RIM),
  dimMax: 0.85, // 이음매에서 가장 흐릴 때
  fadeSec: 1.5,
  photoWaitSec: 5, // #274: 바탕을 받은 뒤 구름·히마와리 첫 사진을 이만큼까지 기다렸다 나타남(못 받으면 그때 바탕만으로)
  // 지구가 이미 보이는 동안 사진 층(구름·히마와리)이 생기거나 사라질 때 이만큼에 걸쳐 서서히(Codex fd05d8a ①).
  // #305: 3초는 늦게 온 구름·히마와리 사진(위치가 다른 구름)이 '순간이동'처럼 보여 8초로 — 천천히 섞기(결정 008)
  photoFadeSec: 8,
  refreshMs: 5 * 60_000,
  himDiskFraction: 0.96, // 히마와리 사진 속 원판 지름 / 사진 너비(sources.js EARTH_SAMPLE과 같은 값으로 main.js가 넘김)
};

/**
 * #274 처음 켤 때 지구 사진이 한 번 바뀌던 문제: 공이 바탕 지도(Blue Marble)만 받은 채 나타나고, 히마와리 실제 사진 겹이
 * 나중에 바로 얹혔음. 그래서 공은 '보여 줄 사진이 다 준비된 뒤'에만 나타나기 시작함 — 목록을 한 번 받아 봤고(listsTried),
 * 구름·히마와리 층이 화면 시각의 사진을 다 받았거나 그 시각에 사진이 없을 때(settled), 또는 photoWaitSec이 지났을 때
 */
/**
 * 사진 층 무게(uW)를 목표로: 지구가 아직 안 보이면(snap) 바로, 보이는 동안은 1초에 1/photoFadeSec까지만 —
 * 최대 대기(photoWaitSec) 뒤 늦게 온 히마와리 사진이 툭 얹히지 않고 서서히 바뀜(Codex fd05d8a ①)
 */
export function layerWeight(cur, target, dt, snap = false) {
  if (snap) return target;
  const step = Math.max(0, dt) / GLOBE.photoFadeSec;
  return cur + Math.min(step, Math.max(-step, target - cur));
}

export function globePhotoReady({ listsTried, cloudSettled, himSettled, waitedSec }) {
  if (waitedSec >= GLOBE.photoWaitSec) return true;
  return !!listsTried && !!cloudSettled && !!himSettled;
}

const vertexShader = /* glsl */ `
  uniform float uRadius;
  varying vec2 vDisc;
  void main() { vDisc = position.xy / uRadius; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

export function fragmentShader(obsR) {
  const tanLimb = 1 / Math.sqrt(obsR * obsR - 1);
  const k = (deg) => Math.cos((deg * Math.PI) / 180).toFixed(6);
  const f = (x) => Number(x).toFixed(6);
  return /* glsl */ `
  uniform sampler2D uDay, uNight, uCloudA, uCloudB, uHimA, uHimB, uDetA, uDetB;
  uniform float uCloudMix, uCloudW, uHimMix, uHimW, uHimF, uSubLon, uSubLat, uDim, uFade, uHasNight;
  uniform float uDetWA, uDetWB, uDetClouds;
  uniform vec4 uDetBoxA, uDetBoxB; // 망원 지구 조각(#243): 경도 최소·위도 최소·경도 최대·위도 최대(라디안)
  uniform vec3 uSun;
  uniform vec3 uHimSunA, uHimSunB;
  // #90 우리 달 그림자(원판 좌표, 지구 반지름 단위): 달 중심·그림자 방향·달 반지름·원뿔 기울기(본·반), uShOn 0이면 없음 — eclipse.js shadowAt과 같은 식
  uniform vec3 uShMoon, uShAxis;
  uniform float uShRm, uShKu, uShKp, uShOn;
  varying vec2 vDisc;
  const float PI = 3.14159265;
  const float HIM_LON = ${f((HIMAWARI_LON_DEG * Math.PI) / 180)};
  // 조각 하나를 바탕 위에: 상자 안·가장자리 4 %는 부드럽게, 위성 사진의 빈 곳(검정)은 바탕 그대로. k = 조각이 덮은 정도
  void detLayer(sampler2D t, vec4 box, float w, vec2 ll, inout vec3 c, inout float k) {
    if (w <= 0.0) return;
    vec2 q = ll;
    if (q.x < box.x) q.x += 2.0 * PI; // 날짜변경선을 넘는 조각(경도 최대 > π)
    vec2 d = (q - box.xy) / (box.zw - box.xy);
    if (d.x < 0.0 || d.y < 0.0 || d.x > 1.0 || d.y > 1.0) return;
    vec2 ed = min(d, 1.0 - d);
    float edge = smoothstep(0.0, 0.04, min(ed.x, ed.y));
    vec3 s = texture2D(t, d).rgb;
    float a = w * edge * smoothstep(0.01, 0.04, max(s.r, max(s.g, s.b)));
    c = mix(c, s, a);
    k = k + (1.0 - k) * a;
  }
  void main() {
    float r2 = dot(vDisc, vDisc);
    if (r2 > 1.0) discard;
    vec3 ro = vec3(0.0, 0.0, ${f(obsR)});
    vec3 rd = normalize(vec3(vDisc * ${f(tanLimb)}, -1.0));
    float b = dot(ro, rd);
    float h = max(b * b - (dot(ro, ro) - 1.0), 0.0);
    vec3 p = normalize(ro + rd * (-b - sqrt(h)));
    // 원판 → 지구 고정(x 경도 0°, z 북극)
    // 원판 한가운데 지점(위도 φ, 경도 λ)의 동·북·위 축(쉼터가 달 적도 밖이면 φ가 1° 남짓)
    float cl = cos(uSubLon), sl = sin(uSubLon), cp = cos(uSubLat), sp = sin(uSubLat);
    vec3 e = p.x * vec3(-sl, cl, 0.0) + p.y * vec3(-sp * cl, -sp * sl, cp) + p.z * vec3(cp * cl, cp * sl, sp);
    vec2 uv = vec2(atan(e.y, e.x) / (2.0 * PI) + 0.5, asin(clamp(e.z, -1.0, 1.0)) / PI + 0.5);
    // 날짜변경선(u 0↔1)에서 밉맵이 튀지 않게 이음매 없는 쪽의 기울기를 씀
    vec2 dx = dFdx(uv), dy = dFdy(uv);
    float u2 = fract(uv.x + 0.5);
    vec2 dx2 = vec2(dFdx(u2), dx.y), dy2 = vec2(dFdy(u2), dy.y);
    if (abs(dx2.x) + abs(dy2.x) < abs(dx.x) + abs(dy.x)) { dx = dx2; dy = dy2; }
    vec3 surf = textureGrad(uDay, uv, dx, dy).rgb;
    float detK = 0.0; // 망원 지구 조각(GIBS)이 덮은 정도 — 그 사진에 구름이 있으면(uDetClouds) 화면 시각 구름은 그 자리에서 걷음
    vec2 ll = vec2(atan(e.y, e.x), asin(clamp(e.z, -1.0, 1.0)));
    detLayer(uDetA, uDetBoxA, uDetWA, ll, surf, detK);
    detLayer(uDetB, uDetBoxB, uDetWB, ll, surf, detK);
    float g = mix(textureGrad(uCloudA, uv, dx, dy).r, textureGrad(uCloudB, uv, dx, dy).r, uCloudMix);
    float cloud = smoothstep(${f(GLOBE.cloud[0])}, ${f(GLOBE.cloud[1])}, g) * ${f(GLOBE.cloudMax)} * uCloudW * (1.0 - detK * uDetClouds);
    surf = mix(surf, vec3(0.92), cloud);
    float himK = 0.0; // 히마와리 실제 컬러가 얹힌 정도(0~1) — 그 사진엔 대기가 이미 들어 있음
    float dayK = smoothstep(${k(EARTH_SHADE.nightDeg)}, ${k(EARTH_SHADE.dayFullDeg)}, dot(p, uSun));
    if (uShOn > 0.5) {
      vec3 v = p - uShMoon;
      float t = dot(v, uShAxis);
      if (t > 0.0) {
        float perp = length(v - t * uShAxis);
        float ru = uShRm - t * uShKu, rp = uShRm + t * uShKp;
        float k = clamp((rp - perp) / max(rp - ru, 1e-6), 0.0, 1.0); // 본그림자 안 = 1(밤처럼), 반그림자는 부드럽게
        dayK *= 1.0 - k * k * (3.0 - 2.0 * k);
      }
    }
    // 히마와리 실제 컬러: 정지궤도(동경 140.7°)에서 보이는 곳만, 그 가장자리는 부드럽게, 낮 쪽만(밤 사진은 검음)
    if (uHimW > 0.0) {
      vec3 sat = vec3(cos(HIM_LON), sin(HIM_LON), 0.0);
      float pu = dot(e, sat);
      float edge = smoothstep(${f(1 / SAT_R)}, ${f(1 / SAT_R + 0.3)}, pu);
      if (edge > 0.0) {
        vec3 se = vec3(-sin(HIM_LON), cos(HIM_LON), 0.0);
        vec2 hd = vec2(dot(e, se), e.z) / ((${f(SAT_R)} - pu) * ${f(TAN_LIMB)});
        vec2 huv = 0.5 + 0.5 * hd * uHimF;
        // 두 사진을 각자 찍힌 시각의 해로 가린 뒤 섞음(#43 — 간격이 길어도 한 장의 밤이 비치지 않게)
        float wA = (1.0 - uHimMix) * smoothstep(${f(HIM_LIT.lo)}, ${f(HIM_LIT.hi)}, dot(e, uHimSunA));
        float wB = uHimMix * smoothstep(${f(HIM_LIT.lo)}, ${f(HIM_LIT.hi)}, dot(e, uHimSunB));
        float wS = wA + wB;
        vec3 hc = (wA * texture2D(uHimA, huv).rgb + wB * texture2D(uHimB, huv).rgb) / max(wS, 1e-4);
        himK = uHimW * edge * dayK * wS * (1.0 - detK); // 조각이 더 자세하므로 그 자리는 조각(#243)
        surf = mix(surf, hc, himK);
      }
    }
    vec3 nightTint = ${f(EARTH_SHADE.night)} * vec3(0.85, 0.95, 1.2);
    vec3 col = surf * mix(nightTint, vec3(1.0), dayK);
    if (uHasNight > 0.5) {
      vec3 lights = max(textureGrad(uNight, uv, dx, dy).rgb - ${f(GLOBE.lightsFloor)}, 0.0) * ${f(GLOBE.lightsGain)};
      col += lights * (1.0 - dayK) * (1.0 - cloud);
    }
    col += vec3(${GLOBE.rim.map(f).join(', ')}) * (${f(GLOBE.haze)} + pow(1.0 - p.z, 4.0) * ${f(GLOBE.rimGain)}) * dayK * (1.0 - himK);
    gl_FragColor = vec4(col * (1.0 - ${f(GLOBE.dimMax)} * uDim), uFade);
  }`;
}

/**
 * radius = 장면 원판 반지름, obsR = 관측자 거리(지구 반지름 단위), anisotropy, himDiskFraction = 히마와리 사진 속 원판 비율.
 * load()가 바탕을 받으면 ready = true(그 전에는 그리지 않음 → main.js가 예전 히마와리 원판을 대체로 둠).
 */
export function createEarthGlobe({ radius, obsR, anisotropy = 1, himDiskFraction = GLOBE.himDiskFraction }) {
  const black = new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  black.needsUpdate = true;
  const uniforms = {
    uRadius: { value: radius },
    uDay: { value: black }, uNight: { value: black }, uHasNight: { value: 0 },
    uCloudA: { value: black }, uCloudB: { value: black }, uCloudMix: { value: 0 }, uCloudW: { value: 0 },
    uHimA: { value: black }, uHimB: { value: black }, uHimMix: { value: 0 }, uHimW: { value: 0 }, uHimF: { value: himDiskFraction },
    uSun: { value: new THREE.Vector3(0, 0, 1) }, uHimSunA: { value: new THREE.Vector3(0, 0, 1) }, uHimSunB: { value: new THREE.Vector3(0, 0, 1) }, uSubLon: { value: 0 }, uSubLat: { value: 0 }, uDim: { value: 0 }, uFade: { value: 0 },
    uShMoon: { value: new THREE.Vector3() }, uShAxis: { value: new THREE.Vector3(0, 0, 1) }, uShRm: { value: 0 }, uShKu: { value: 0 }, uShKp: { value: 0 }, uShOn: { value: 0 },
    uDetA: { value: black }, uDetB: { value: black }, uDetWA: { value: 0 }, uDetWB: { value: 0 }, uDetClouds: { value: 0 },
    uDetBoxA: { value: new THREE.Vector4(0, 0, 1, 1) }, uDetBoxB: { value: new THREE.Vector4(0, 0, 1, 1) },
  };
  // #243 망원 지구 조각: 새 조각은 B에 넣고 fadeSec 동안 서서히, 다 나타나면 A로 옮김(예전 A는 버림)
  // 망원 지구 조각 두 칸(#243): 바꾸기 순서는 detail-fade.js(PR #258 검토 ①·②). 여기서는 칸 값을 uniform으로 옮김
  const det = createDetailFade({ fadeSec: 1.5, dispose: (t) => { if (t !== black) t.dispose(); } });
  const shownBox = { A: null, B: null };
  function syncDetail() {
    const st = det.state;
    for (const k of ['A', 'B']) {
      const c = st[k];
      uniforms[`uDet${k}`].value = c.tex ?? black;
      uniforms[`uDetW${k}`].value = c.w;
      if (c.box && c.box !== shownBox[k]) uniforms[`uDetBox${k}`].value.copy(boxRad(c.box));
      shownBox[k] = c.box;
    }
    uniforms.uDetClouds.value = (st.B.tex ? st.B.clouds : st.A.clouds) ? 1 : 0;
  }
  const boxRad = (b) => new THREE.Vector4(b.lonMin * Math.PI / 180, b.latMin * Math.PI / 180, b.lonMax * Math.PI / 180, b.latMax * Math.PI / 180);
  const mat = new THREE.ShaderMaterial({ uniforms, vertexShader, fragmentShader: fragmentShader(obsR), transparent: true, depthWrite: false });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius, 192), mat);
  mesh.position.z = 0.6; // 예전 원판·타일(0~0.5) 앞, 오로라(1) 뒤
  mesh.renderOrder = 1.6;
  mesh.visible = false;

  // #170: 그리기 밖에서 풀어 둔 사진(image-texture.js) — 구름·히마와리가 화면 시각 따라 계속 새로 올라와도 그 프레임이 멈추지 않게
  const loadTex = (url, color) => loadImageTexture(url).then((t) => {
    t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = THREE.RepeatWrapping;
    t.anisotropy = anisotropy;
    return t;
  });

  const state = { ready: false, base: null, dayUrl: null, clouds: [], him: [], credit: '', listsTried: false, waited: 0, photoReady: false };
  let fadedInResolve;
  const fadedInP = new Promise((r) => { fadedInResolve = r; });
  let dayMapSwitch = createMapSwitch();
  /** 사진 층 하나(구름 또는 히마와리): 화면 시각의 두 장을 들고, 다 받아진 뒤에만 바꿈(빈 사진이 보이지 않게) */
  function makeLayer(color, uA, uB, uMix, uW) {
    const cache = new Map(); // url → { tex, ready }
    let shown = [];
    let shownTs = null; // 보이는 두 장의 찍힌 시각 [a, b](ms) — 히마와리는 장마다 그 시각의 해로 밤을 가림(#43)
    let settled = false; // 지난 step에 화면 시각의 사진이 다 받아졌거나(또는 그 시각 사진이 없음) — globePhotoReady
    return {
      cache,
      shownTs: () => shownTs,
      get settled() { return settled; },
      step(frames, t, prefetchT, dt = 0, snap = true) {
        const setW = (w) => { uW.value = layerWeight(uW.value, w, dt, snap); };
        const tr = trackAt(frames, t);
        const want = new Set(keepFor(tr, frames.length).map((i) => frames[i].url));
        if (Number.isFinite(prefetchT)) for (const i of keepFor(trackAt(frames, prefetchT), frames.length, 0)) want.add(frames[i].url);
        for (const u of shown) want.add(u);
        for (const [u, e] of cache) if (!want.has(u)) { e.tex?.dispose(); cache.delete(u); }
        for (const u of want) {
          if (cache.has(u)) continue;
          const e = { tex: null, ready: false };
          cache.set(u, e);
          loadTex(u, color).then((tex) => {
            if (cache.get(u) !== e) return tex.dispose(); // 그사이 버려짐
            e.tex = tex;
            e.ready = true;
          }).catch(() => { /* 못 받은 장은 건너뜀(직전 두 장 유지) */ });
        }
        if (!tr) { setW(0); settled = true; return; }
        const a = cache.get(frames[tr.a].url), b = cache.get(frames[tr.b].url);
        settled = !!(a?.ready && b?.ready);
        if (a?.ready && b?.ready) {
          uA.value = a.tex;
          uB.value = b.tex;
          uMix.value = tr.mix;
          shown = [frames[tr.a].url, frames[tr.b].url];
          shownTs = [frames[tr.a].t, frames[tr.b].t];
          setW(tr.w);
        } else if (shown.length === 0) setW(0);
      },
      held: () => [...cache.values()].filter((e) => e.ready).length,
    };
  }
  const cloudLayer = makeLayer(false, uniforms.uCloudA, uniforms.uCloudB, uniforms.uCloudMix, uniforms.uCloudW);
  const himLayer = makeLayer(true, uniforms.uHimA, uniforms.uHimB, uniforms.uHimMix, uniforms.uHimW);

  const getJson = async (url) => {
    const r = await fetch(url, { cache: 'no-cache' });
    if (!r.ok || !(r.headers.get('content-type') || '').includes('json')) throw new Error(String(r.status));
    return r.json();
  };
  async function refreshLists() {
    // 못 받으면 지금 목록 유지(처음이면 빈 목록 → 구름 없이 바탕, 히마와리 겹 없음)
    try { state.clouds = framesFrom(await getJson(GLOBAL_RECENT_URL), '/images/earth/global/'); } catch { /* 유지 */ }
    try { state.him = framesFrom(await getJson(HIMAWARI_RECENT_URL), '/images/earth/'); } catch { /* 유지 */ }
  }

  /** 바탕(낮·밤)과 목록을 받음. 낮 바탕을 못 받으면 false(대체: 예전 히마와리 원판) */
  async function load(screenMs) {
    try {
      const base = parseBase(await getJson(BASE_URL));
      if (!base) return false;
      state.base = base;
      state.dayUrl = dayMapFor(base, screenMs);
      uniforms.uDay.value = await loadTex(state.dayUrl, true);
      dayMapSwitch = createMapSwitch(state.dayUrl);
      if (base.night) {
        loadTex(base.night, true).then((t) => { uniforms.uNight.value = t; uniforms.uHasNight.value = 1; }).catch(() => {});
      }
    } catch {
      return false;
    }
    state.ready = true;
    mesh.visible = true; // 투명(uFade 0)인 채 — 사진이 준비되면 나타나기 시작(#274)
    await refreshLists();
    state.listsTried = true;
    setInterval(refreshLists, GLOBE.refreshMs);
    return true;
  }

  return {
    mesh,
    load,
    get ready() { return state.ready; },
    get fadedIn() { return uniforms.uFade.value >= 1; },
    /** 다 나타났을 때 풀리는 약속(#274 준비 게이트가 기다림). 바탕을 못 받으면 풀리지 않음 — 게이트 최대 시간이 막아 줌 */
    whenFadedIn: () => fadedInP,
    get base() { return state.base; },
    get counts() { return { clouds: state.clouds.length, himawari: state.him.length }; },
    /** #254: 지금 보이는 사진 크기(히마와리 무게·너비, 바탕 지도 너비) — 망원 최대 배율 계산용(zoom-limit.js earthShownPx) */
    shownSource: () => ({
      himawariW: uniforms.uHimW.value, himWidthPx: uniforms.uHimA.value?.image?.width ?? null, himDiskFrac: uniforms.uHimF.value,
      dayMapWidthPx: uniforms.uDay.value?.image?.width ?? null,
    }),
    /**
     * 매 프레임: screenMs = 화면 시각, subLonDeg·subLatDeg = 원판 한가운데 경도·위도, sunDisc = 원판 좌표의 해, dim = 이음매 흐림(0~1),
     * prefetchMs = 곧 올 이음매 뒤의 화면 시각(그 사진을 미리 받아 둠, 없으면 undefined), shadow = 달 그림자(#90, 원판 좌표) 또는 null
     */
    update(dt, { screenMs, subLonDeg, subLatDeg = 0, sunDisc, dim = 0, prefetchMs, shadow = null }) {
      if (!state.ready) return;
      uniforms.uSubLon.value = (subLonDeg * Math.PI) / 180;
      uniforms.uSubLat.value = (subLatDeg * Math.PI) / 180;
      uniforms.uSun.value.set(sunDisc[0], sunDisc[1], sunDisc[2]);
      uniforms.uDim.value = dim;
      // #90 달 그림자: shadow = { moon, axis(원판 좌표), rm, ku, kp } 또는 null(지구에 닿지 않음)
      uniforms.uShOn.value = shadow ? 1 : 0;
      if (shadow) {
        uniforms.uShMoon.value.set(...shadow.moon);
        uniforms.uShAxis.value.set(...shadow.axis);
        uniforms.uShRm.value = shadow.rm;
        uniforms.uShKu.value = shadow.ku;
        uniforms.uShKp.value = shadow.kp;
      }
      syncDetail(det.step(dt));
      const snap = uniforms.uFade.value <= 0; // 아직 안 보이면 바로, 보이는 중·뒤에는 서서히
      cloudLayer.step(state.clouds, screenMs, prefetchMs, dt, snap);
      himLayer.step(state.him, screenMs, prefetchMs, dt, snap);
      const hts = himLayer.shownTs();
      if (hts) {
        uniforms.uHimSunA.value.set(...photoSunEcef(hts[0]));
        uniforms.uHimSunB.value.set(...photoSunEcef(hts[1]));
      }
      // #274: 층을 이번 시각으로 고친 뒤에 판단(목록을 막 받은 프레임에 빈 목록의 settled로 먼저 나타나지 않게)
      state.waited += Math.max(0, dt);
      if (!state.photoReady) {
        state.photoReady = globePhotoReady({ listsTried: state.listsTried, cloudSettled: cloudLayer.settled, himSettled: himLayer.settled, waitedSec: state.waited });
      }
      if (state.photoReady) uniforms.uFade.value = Math.min(1, uniforms.uFade.value + dt / GLOBE.fadeSec);
      if (uniforms.uFade.value >= 1) fadedInResolve();
      // 화면 시각의 달이 바뀌면 그달 바탕으로. 받는 중·보이는 주소를 나눠, 실패하면 30초 뒤 다시, 늦게 온 예전 요청은 버림
      const url = dayMapSwitch.request(dayMapFor(state.base, screenMs), performance.now());
      if (url) {
        loadTex(url, true).then((t) => {
          if (!dayMapSwitch.settle(url, true, performance.now())) return t.dispose();
          const old = uniforms.uDay.value;
          uniforms.uDay.value = t;
          if (old !== black) old.dispose();
          state.dayUrl = url;
        }).catch(() => { dayMapSwitch.settle(url, false, performance.now()); });
      }
    },
    /**
     * #243: 망원 지구 조각 하나를 서서히 얹음. tex = 받은 사진(위 = 북쪽), box = { latMin, latMax, lonMin, lonMax }(도),
     * hasClouds = 그 사진에 구름이 있음(있으면 그 자리 화면 시각 구름을 걷음). 앞 조각이 아직 나타나는 중이면 그것부터 마저 A로
     */
    setDetail(tex, box, hasClouds) {
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      det.set(tex, box, !!hasClouds); // 전환 중이면 끝난 뒤 이어서(가중치가 튀지 않게)
    },
    /** #243: 얹힌 조각을 모두 서서히 걷음(화면 날짜가 바뀌거나 되감김 — 그날 사진이 아님) */
    clearDetail() {
      det.clear();
    },
    /**
     * #243: 조각 사진을 받아 얹음. parts = [{ url, x, width }](날짜변경선을 넘으면 둘 — 한 장으로 이어 붙임), box = 합친 상자.
     * accept() = 도착한 때 아직 얹어도 되나(화면 날짜가 그새 바뀌었으면 false → 버림). 반환 'shown' | 'dropped' | 'failed'
     */
    async loadDetail(parts, box, hasClouds, accept = () => true) {
      const got = await Promise.allSettled(parts.map((p) => loadTex(p.url, true)));
      const texs = got.filter((r) => r.status === 'fulfilled').map((r) => r.value);
      if (texs.length < parts.length) { texs.forEach((t) => t.dispose()); return 'failed'; }
      let tex = texs[0];
      if (texs.length > 1) {
        const c = document.createElement('canvas');
        c.width = box.width; c.height = box.height;
        const g = c.getContext('2d');
        texs.forEach((t, i) => g.drawImage(t.image, parts[i].x, parts[i].y ?? 0, parts[i].width, parts[i].height ?? box.height)); // gibsParts 격자(날짜변경선·maxPx)
        texs.forEach((t) => t.dispose());
        tex = new THREE.CanvasTexture(c);
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.anisotropy = anisotropy;
      }
      if (!accept()) { tex.dispose(); return 'dropped'; }
      this.setDetail(tex, box, hasClouds);
      return 'shown';
    },
    /** 지금 얹힌 조각(다 나타난 것) */
    get detail() { return det.state.A.box; },
    stats: () => ({
      ready: state.ready, fade: uniforms.uFade.value, day: state.dayUrl, clouds: state.clouds.length, himawari: state.him.length,
      cloudW: uniforms.uCloudW.value, himW: uniforms.uHimW.value, held: { clouds: cloudLayer.held(), himawari: himLayer.held() },
      detail: det.state.A.box && { ...det.state.A.box }, detailFading: !!det.state.B.tex, detailClearing: det.state.A.out || det.state.B.out,
      detailPending: !!det.state.pending,
    }),
  };
}
