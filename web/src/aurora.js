// 오로라 (#13): 지구 원판 위에 겹치는 원판 하나(반지름 × 1.06)에 셰이더로 그린다.
// 위치·모양은 계산(aurora-geo.js), 밝기만 연출. 픽셀마다 위성에서 나가는 시선이 발광층(녹색 100~150 km,
// 붉은 150~300 km)을 지나는 구간을 몇 번 나눠 샘플한다. 비스듬히 지나는 가장자리일수록 구간이 길어
// 저절로 두꺼워 보인다(최대 8배). 지구를 빗나가는 시선은 껍질 뒤쪽도 더한다. 밤(태양 천정각 92°~100°부터)인 곳에만 빛난다.
import * as THREE from 'three';
// Q84(결정 017, #49 ④): 옆으로(띠 위치·폭)는 계산 그대로, 위로만 몇 배(heightMult) — 망원으로 극 쪽 가장자리를 보면 커튼처럼 천천히 너울거림.
// 예보 단계 level(바다와 같은 신호)이 높이·밝기 배율을 정한다(storm-feel.js). 높이는 연출(출처 패널).
import { AURORA, AURORA_COLOR, AURORA_HEIGHT_MAX, SAT_R, TAN_LIMB, auroraBreath, auroraLayersKm, auroraMeshScale, createTransition, ecefToDisc, kmToR, latLonToEcef, subsolarPoint } from './aurora-geo.js';

const GLOW_GAIN = AURORA_COLOR.glowGain; // 연출 배율: 실제 비율로는 보이지 않으므로 키운다(조사 5절 안 B). Q107로 0.3 → 0.22
const SAMPLES_GREEN = 6;
const SAMPLES_RED = 4;

const vertexShader = /* glsl */ `
  uniform float uRadius;
  varying vec2 vDisc; // 원판 반지름 = 1 단위
  void main() {
    vDisc = position.xy / uRadius;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;

const fragmentShader = /* glsl */ `
  precision highp float;
  uniform vec3 uSun;      // 원판 좌표의 태양 방향(단위)
  uniform vec3 uPole;     // 원판 좌표의 자기 북극(단위)
  uniform float uEdge;    // 고리 아래 끝 자기위도(도)
  uniform float uWidth;   // 띠 폭(도)
  uniform float uLevel;   // 밝기(계약 0~1) × 연출 배율 × 숨 쉬는 일렁임
  uniform float uDrift;   // 커튼 무늬 흐름(도)
  uniform vec3 uGreen;
  uniform vec3 uRed;
  uniform vec4 uLayers;   // 녹색 r0·r1, 붉은 r0·r1 (지구 반지름 단위, 높이 배율 적용)
  uniform float uWave;    // 너울 위상(천천히 증가, 움직임 줄이기면 멈춤)
  varying vec2 vDisc;

  const float SAT_R = ${SAT_R.toFixed(6)};
  const float TAN_LIMB = ${TAN_LIMB.toFixed(6)};
  const float SOFT = ${AURORA.softDeg.toFixed(2)};
  const float NIGHT_SHIFT = ${AURORA.nightShiftDeg.toFixed(2)};
  const float COS_NIGHT0 = ${Math.cos((AURORA.nightStartDeg * Math.PI) / 180).toFixed(6)};
  const float COS_NIGHT1 = ${Math.cos((AURORA.nightFullDeg * Math.PI) / 180).toFixed(6)};
  const float MAX_GAIN = ${AURORA.maxLimbGain.toFixed(1)};
  const float RAD = 57.29577951;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }

  // 지구 위 점 p(단위)에서 나오는 빛의 세기: 띠 × 밤 × 커튼 무늬
  float emit(vec3 p) {
    float sinM = dot(p, uPole);
    float mlat = abs(asin(clamp(sinM, -1.0, 1.0))) * RAD; // 남반구도 같은 고리
    vec3 pp = normalize(p - sinM * uPole);
    vec3 mid = normalize(-(uSun - dot(uSun, uPole) * uPole)); // 자기 자정 방향
    float cosMlt = dot(pp, mid);                                // 1 = 자정, -1 = 정오
    float mlon = atan(dot(pp, cross(uPole, mid)), cosMlt) * RAD;
    mlon += 2.5 * sin(mlat * 0.9 + uWave) + 1.2 * sin(mlat * 2.3 - uWave * 1.7); // 커튼 주름이 천천히 너울거림(옆 위치는 그대로, 무늬만)
    float edge = uEdge - NIGHT_SHIFT * cosMlt;                  // 밤 쪽으로 더 내려옴
    float band = smoothstep(edge - SOFT, edge + SOFT, mlat) * (1.0 - smoothstep(edge + uWidth - SOFT, edge + uWidth + SOFT, mlat));
    float night = 1.0 - smoothstep(COS_NIGHT1, COS_NIGHT0, dot(p, uSun));
    float curtain = 0.45 + 0.55 * vnoise(vec2((mlon + uDrift) * 0.6, mlat * 0.5))
                         * (0.6 + 0.4 * vnoise(vec2((mlon - uDrift) * 2.3, 3.7)))
                         * (0.5 + 0.5 * vnoise(vec2(mlon * 7.0 + uWave * 0.4, 1.3))); // 세로 빛줄기
    return band * night * curtain;
  }

  vec2 sphere(vec3 ro, vec3 rd, float r) {
    float b = dot(ro, rd);
    float h = b * b - (dot(ro, ro) - r * r);
    if (h < 0.0) return vec2(1e9, -1e9);
    h = sqrt(h);
    return vec2(-b - h, -b + h);
  }

  // 한 구간 [t0, t1]: 평균 세기 × (구간 길이 / 두께, 최대 8배)
  float segment(vec3 ro, vec3 rd, float t0, float t1, float r0, float r1, int n) {
    float sum = 0.0;
    for (int k = 0; k < 8; k++) {
      if (k >= n) break;
      vec3 p = ro + rd * mix(t0, t1, (float(k) + 0.5) / float(n));
      float r = length(p);
      // 층의 위·아래 끝을 부드럽게: 바깥 테두리가 칼로 자른 듯 보이지 않게
      float fade = smoothstep(r0, r0 + 0.2 * (r1 - r0), r) * (1.0 - smoothstep(r1 - 0.5 * (r1 - r0), r1, r));
      fade *= 1.0 - 0.7 * clamp((r - uLayers.x) / (uLayers.w - uLayers.x), 0.0, 1.0); // 아래 끝이 밝고 위로 갈수록 옅게
      sum += emit(p / r) * fade;
    }
    return sum / float(n) * min((t1 - t0) / (r1 - r0), MAX_GAIN);
  }

  // 시선이 반지름 r0~r1 껍질을 지나는 모든 구간의 합(최대 8배).
  // - 안쪽 구(r0)를 빗나감: 껍질만 지나는 한 구간
  // - 안쪽 구에 닿고 지표(반지름 1)에도 닿음: 앞쪽 구간만(뒤는 지구에 가려짐)
  // - 안쪽 구에 닿지만 지표는 빗나감(가장자리 바로 위): 앞쪽 + 뒤쪽 두 구간
  float layer(vec3 ro, vec3 rd, float r0, float r1, int n) {
    vec2 o = sphere(ro, rd, r1);
    if (o.x > o.y) return 0.0;
    vec2 i = sphere(ro, rd, r0);
    if (i.x > i.y) return segment(ro, rd, o.x, o.y, r0, r1, n);
    float g = segment(ro, rd, o.x, i.x, r0, r1, n);
    vec2 e = sphere(ro, rd, 1.0);
    if (e.x > e.y) g += segment(ro, rd, i.y, o.y, r0, r1, n);
    return min(g, MAX_GAIN);
  }

  void main() {
    if (uLevel <= 0.0 || length(vDisc) > ${auroraMeshScale(AURORA_HEIGHT_MAX).toFixed(3)}) discard;
    vec3 ro = vec3(0.0, 0.0, SAT_R);
    vec3 rd = normalize(vec3(vDisc * TAN_LIMB, -1.0));
    float g = layer(ro, rd, uLayers.x, uLayers.y, ${SAMPLES_GREEN});
    float r = layer(ro, rd, uLayers.z, uLayers.w, ${SAMPLES_RED});
    vec3 c = (uGreen * g + uRed * r * ${AURORA.redRatio.toFixed(2)}) * uLevel;
    if (max(c.r, max(c.g, c.b)) < 1e-4) discard;
    gl_FragColor = vec4(c, 1.0);
  }`;

/**
 * @param {{radius: number, satLonDeg: number}} o radius = 지구 원판 반지름(장면 단위)
 * @returns {{mesh, setStage(band), setSunTime(date), setSunDisc(v), update(tSec, dt, reduced), stats()}}
 */
export function createAurora({ radius, satLonDeg }) {
  const uniforms = {
    uRadius: { value: radius },
    uSun: { value: new THREE.Vector3(0, 0, 1) },
    uPole: { value: new THREE.Vector3(...ecefToDisc(latLonToEcef(AURORA.magPole.latDeg, AURORA.magPole.lonDeg), satLonDeg)) },
    uEdge: { value: 64 },
    uWidth: { value: AURORA.widthDeg },
    uLevel: { value: 0 },
    uDrift: { value: 0 },
    uGreen: { value: new THREE.Color(AURORA_COLOR.green) }, // 557.7 nm. THREE.Color가 sRGB → 선형으로 바꿔 둠
    uRed: { value: new THREE.Color(AURORA_COLOR.red) }, // 630 nm
    uLayers: { value: new THREE.Vector4() },
    uWave: { value: 0 },
  };
  const mat = new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const mesh = new THREE.Mesh(new THREE.CircleGeometry(radius * auroraMeshScale(AURORA_HEIGHT_MAX), 192), mat);
  mesh.position.z = 1; // 지구 원판·8d 타일보다 카메라 쪽
  mesh.renderOrder = 2;

  const transition = createTransition();
  let current = transition.value();
  let drift = 0;
  let sunTime = null;
  let height = 1;
  let glow = 1;
  let wave = 0;
  const setLayers = () => {
    const L = auroraLayersKm(height);
    uniforms.uLayers.value.set(kmToR(L.green[0]), kmToR(L.green[1]), kmToR(L.red[0]), kmToR(L.red[1]));
  };
  setLayers();

  return {
    mesh,
    /** bandFor(...) 결과를 목표로: 30초에 걸쳐 바뀜 */
    setStage(band) {
      transition.setTarget(band);
    },
    /** 태양 위치 기준 시각(기본: 지구 사진 촬영 시각) */
    setSunTime(date) {
      sunTime = date;
      const s = subsolarPoint(date);
      uniforms.uSun.value.set(...ecefToDisc(latLonToEcef(s.latDeg, s.lonDeg), satLonDeg));
    },
    /** 하나의 시계(결정 017 Q91): 지구 그림자와 같은 해 방향(원판 좌표, day-night.js)으로 밤 쪽을 정함 */
    setSunDisc(v) {
      uniforms.uSun.value.set(v[0], v[1], v[2]);
    },
    /** #187: 지구가 돌아가는 공이면 자기 북극(원판 좌표)도 매 프레임 바뀜 */
    setPoleDisc(v) {
      uniforms.uPole.value.set(v[0], v[1], v[2]);
    },
    /** 예보 단계에 따른 높이 배율(1 = 실제 층 두께)·밝기 배율 — storm-feel.js feelParams(level) */
    setStorm({ auroraHeight, auroraGlow }) {
      const h = Math.min(AURORA_HEIGHT_MAX, Math.max(1, Number.isFinite(auroraHeight) ? auroraHeight : 1));
      if (Math.abs(h - height) > 1e-3) { height = h; setLayers(); }
      glow = Number.isFinite(auroraGlow) ? Math.max(0, auroraGlow) : 1;
    },
    update(tSec, dt, reduced) {
      current = transition.step(dt);
      if (!reduced) {
        drift += dt * AURORA.driftDegPerSec; // 움직임 줄이기: 무늬 흐름 멈춤
        wave += dt * AURORA.waveRadPerSec; // 너울도 멈춤
      }
      uniforms.uWave.value = wave;
      uniforms.uEdge.value = current.edgeLatDeg;
      uniforms.uWidth.value = current.widthDeg;
      uniforms.uDrift.value = drift;
      uniforms.uLevel.value = current.brightness * GLOW_GAIN * auroraBreath(tSec, reduced) * glow;
      mesh.visible = current.brightness > 0;
    },
    stats: () => ({ ...current, height: +height.toFixed(3), glow: +glow.toFixed(3), sunTime: sunTime?.toISOString() ?? null }),
  };
}
