// 망원으로 보는 행성 7개·목성 위성·하늘 명소 그리기 (#179). 계산은 planets.js·sky-objects.js(순수), 여기는 three.js만.
// - 맨눈: 행성은 별과 같은 점(실제 등급 → 밝기, sky-objects와 같은 셰이더). 명소는 지금처럼(은하수·별 점)
// - 망원: 원반이 4 px를 넘으면 실제 크기의 공(사진 지도, 해 쪽에서 빛 → 위상이 저절로). 토성 고리(실제 반지름·기울기), 목성 위성 점.
//   명소는 실제 시야각의 사진이 천천히 나타남. 사진은 망원으로 그 근처를 볼 때 처음 받음
// 행성·명소는 깊이를 쓰지 않음(먼 거리 깊이 정밀도) — 지구·땅이 앞이면 깊이 시험으로 가려짐, 고리와 공 사이는 셰이더가 직접 가림
import * as THREE from 'three';
import { PLANETS, PLANET_KEYS, SATURN_RINGS, galileanMoons, planetsAt, sepDeg } from './planets.js';
import { LANDMARKS, NAKED_EYE, aboveHorizon, landmarkLook, discMix, discPx, photoFetch, scopeMix, skyPlaneBasis, spinDeg, toScene, wantPhoto } from './sky-objects.js';
import { starBrightness, starPointMaterial, starSizePx } from './stars.js';

const FADE_TAU = 1.2; // 사진이 나타나는 시간 상수(초) — 갑자기 바뀌지 않게

const globeVert = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vN;
  uniform mat3 uNormalW; // 법선 → 장면: 납작한 공이라 mat3(modelMatrix)가 아니라 역전치(globeNormalMatrix)
  void main() {
    vUv = uv;
    vN = normalize(uNormalW * normal);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const globeFrag = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uHasMap;
  uniform vec3 uColor;
  uniform vec3 uSun;   // 행성 → 해(장면)
  uniform vec3 uView;  // 행성 → 관측자(장면)
  uniform float uK;    // 밝기(원반으로 바뀌는 정도)
  uniform float uLimb; // 가장자리 어두워짐(가스 행성)
  varying vec2 vUv;
  varying vec3 vN;
  void main() {
    vec3 n = normalize(vN);
    float lit = smoothstep(-0.03, 0.12, dot(n, uSun));            // 낮밤 경계(위상)
    float mu = clamp(dot(n, uView), 0.0, 1.0);
    vec3 albedo = mix(uColor, texture2D(uMap, vUv).rgb, uHasMap);
    vec3 c = albedo * lit * mix(1.0, 0.45 + 0.55 * mu, uLimb);
    gl_FragColor = vec4(c, uK);
  }`;
// 토성 고리: 실제 반지름(토성 적도 반지름 단위)으로 C·B·카시니 간극·A. 공 뒤는 가리고, 공 그림자가 고리에 드리움
const ringVert = /* glsl */ `
  varying vec3 vP;
  void main() {
    vP = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const ringFrag = /* glsl */ `
  uniform vec3 uSunL;   // 토성 몸 좌표(적도 반지름 1, y = 자전축)의 해 쪽
  uniform vec3 uViewL;  // 같은 좌표의 관측자 쪽
  uniform float uQ;     // 극 반지름 / 적도 반지름
  uniform float uK;
  uniform float uLitFace; // 1 = 해가 비추는 면을 봄, 0 = 뒷면(비쳐 보임)
  uniform vec4 uR;      // B 안쪽, 카시니 안쪽, A 안쪽, A 바깥(적도 반지름 단위). C 안쪽은 기하 안쪽 끝
  varying vec3 vP;
  bool hitsGlobe(vec3 p, vec3 d) {
    vec3 ps = vec3(p.x, p.y / uQ, p.z), ds = normalize(vec3(d.x, d.y / uQ, d.z));
    float b = dot(ps, ds), c = dot(ps, ps) - 1.0, h = b * b - c;
    return h > 0.0 && -b + sqrt(h) > 0.0 && (-b - sqrt(h) > 0.0 || c < 0.0);
  }
  void main() {
    float r = length(vP.xz);
    float op, br;
    if (r < uR.x) { op = 0.12; br = 0.35; }          // C고리: 옅음
    else if (r < uR.y) { op = 0.85; br = 1.0; }      // B고리: 가장 밝고 짙음
    else if (r < uR.z) { op = 0.06; br = 0.4; }      // 카시니 간극
    else if (r < uR.w) { op = 0.55; br = 0.8; }      // A고리
    else discard;
    if (hitsGlobe(vP, uViewL)) discard;              // 공 뒤
    float shadow = hitsGlobe(vP, uSunL) ? 0.08 : 1.0; // 공 그림자
    float face = mix(0.25, 1.0, uLitFace);
    vec3 col = vec3(0.92, 0.84, 0.70) * br * shadow * face;
    gl_FragColor = vec4(col, op * uK);
  }`;
// 명소 사진: 더하기 섞기, 가장자리를 부드럽게 지움, 사진 바탕의 옅은 하늘빛은 빼서 하늘이 밝아지지 않게
const photoVert = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
const photoFrag = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uK;
  uniform float uFloor;
  uniform float uBias; // #300 ⑪ 맨눈 얼룩: 넓게 볼 때 흐리게(밉맵 단계), 당길수록 0
  varying vec2 vUv;
  void main() {
    vec2 q = abs(vUv - 0.5) * 2.0;
    float edge = (1.0 - smoothstep(0.7, 1.0, q.x)) * (1.0 - smoothstep(0.7, 1.0, q.y));
    vec3 c = max(texture2D(uMap, vUv, uBias).rgb - uFloor, 0.0) / (1.0 - uFloor);
    gl_FragColor = vec4(c * uK * edge, 1.0);
  }`;

const v3 = (a) => new THREE.Vector3(a[0], a[1], a[2]);

/**
 * 공 법선 → 장면 행렬. 공은 holder 회전 R(몸 좌표 → 장면) · 축척 S = diag(1, 극/적도, 1)(+ 같은 크기 배율)이라
 * 법선은 (R·S)의 역전치 = R·S⁻¹로 옮겨야 실제 타원체 표면에 수직(같은 배율은 normalize로 지워짐).
 * mat3(modelMatrix)로 옮기면 목성·토성처럼 납작한 공에서 위상 경계·가장자리 밝기가 어긋남(#215 검토).
 * 결과는 장면 좌표 — 조명 벡터 uSun·uView도 장면 좌표(group은 scene 바로 아래, 회전 없음)
 */
export function globeNormalMatrix(quaternion, polarRatio, out = new THREE.Matrix3()) {
  const m = new THREE.Matrix4().makeRotationFromQuaternion(quaternion).scale(new THREE.Vector3(1, 1 / polarRatio, 1));
  return out.setFromMatrix4(m);
}

/** 명소의 적도 단위 벡터(J2000) */
const landmarkEq = (l) => [Math.cos(l.decDeg * Math.PI / 180) * Math.cos(l.raDeg * Math.PI / 180), Math.cos(l.decDeg * Math.PI / 180) * Math.sin(l.raDeg * Math.PI / 180), Math.sin(l.decDeg * Math.PI / 180)];

/**
 * 고를 수 있는 행성·명소의 장면 방향(관측자 기준 단위 벡터, 지평선 아래면 null — all이면 아래도 그대로) — 화면 시각 ms 그대로.
 * 망원 잠금이 그 프레임의 방향으로 정확히 따라가도록(#232 ⑤) 그리기(update)와 따로 부를 수 있게 둠
 */
export function targetDirsAt(ms, eqToScene, observerKm, { all = false } = {}) {
  const pl = planetsAt(ms, observerKm);
  const out = {};
  for (const k of PLANET_KEYS) { const d = toScene(eqToScene, pl[k].dirEq); out[k] = all || aboveHorizon(d) ? d : null; }
  for (const l of LANDMARKS) {
    const d = toScene(eqToScene, landmarkEq(l));
    out[l.key] = all || aboveHorizon(d) ? d : null;
  }
  return out;
}

/**
 * radius: 행성·명소를 놓을 거리(장면 단위, 카메라 기준), photos: { 키: { url, fovDeg: [가로, 세로], floor? } }(sources.js),
 * planetMaps: { 행성 키: url }(없으면 단색). loadTexture(url, 성공(t), 실패())는 시험용 바꿔 끼우기(기본 TextureLoader).
 * 반환 { group, update(), targets(), stats() }
 */
export function createSkyObjects({ radius, pixelRatio, anisotropy = 4, photos = {}, planetMaps = {}, loadTexture }) {
  const group = new THREE.Group();
  const loader = loadTexture ? null : new THREE.TextureLoader();
  const loadRaw = loadTexture ?? ((url, ok, bad) => loader.load(url, ok, undefined, bad));
  // 받기: 실패하면 상태를 되돌려 잠시 뒤 다시 물음(photoFetch — 최대 3번)
  const fetchTex = (f, url, done) => {
    f.start();
    loadRaw(url, (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.anisotropy = anisotropy;
      f.ok();
      done(t);
    }, () => f.fail());
  };

  // ── 점: 행성 7 + 목성 위성 4 ──
  const nPts = PLANET_KEYS.length + 4;
  const pos = new Float32Array(nPts * 3);
  const col = new Float32Array(nPts * 3);
  const size = new Float32Array(nPts);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const points = new THREE.Points(geo, starPointMaterial(pixelRatio));
  points.frustumCulled = false;
  points.renderOrder = -1;
  group.add(points);
  const lin = (rgb) => new THREE.Color().setRGB(rgb[0], rgb[1], rgb[2], THREE.SRGBColorSpace);
  const pColor = Object.fromEntries(PLANET_KEYS.map((k) => [k, lin(PLANETS[k].color)]));
  const moonColor = lin([0.95, 0.92, 0.85]);

  // ── 원반(공): 행성마다. 위상은 해 쪽 빛으로 저절로 ──
  const sphere = new THREE.SphereGeometry(1, 48, 24);
  const globes = {};
  for (const k of PLANET_KEYS) {
    const holder = new THREE.Group(); // 크기(적도 반지름)·자전축 방향
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uMap: { value: null }, uHasMap: { value: 0 }, uColor: { value: lin(PLANETS[k].color) },
        uSun: { value: new THREE.Vector3() }, uView: { value: new THREE.Vector3() }, uK: { value: 0 },
        uLimb: { value: ['jupiter', 'saturn', 'uranus', 'neptune'].includes(k) ? 1 : 0.3 }, uNormalW: { value: new THREE.Matrix3() },
      },
      vertexShader: globeVert, fragmentShader: globeFrag, transparent: true, depthWrite: false,
    });
    const mesh = new THREE.Mesh(sphere, mat);
    mesh.scale.set(1, PLANETS[k].polarKm / PLANETS[k].eqKm, 1);
    mesh.renderOrder = 1;
    mesh.frustumCulled = false;
    holder.add(mesh);
    holder.visible = false;
    group.add(holder);
    globes[k] = { holder, mesh, mat, url: planetMaps[k], fetch: photoFetch(), q: PLANETS[k].polarKm / PLANETS[k].eqKm };
  }
  // 토성 고리(토성 holder의 자식: 적도면 = holder의 xz 평면)
  const R = SATURN_RINGS;
  const req = PLANETS.saturn.eqKm / 2;
  const ringGeo = new THREE.RingGeometry(R.cInner / req, R.aOuter / req, 160, 1);
  ringGeo.rotateX(-Math.PI / 2);
  const ringMat = new THREE.ShaderMaterial({
    uniforms: {
      uSunL: { value: new THREE.Vector3() }, uViewL: { value: new THREE.Vector3() }, uQ: { value: PLANETS.saturn.polarKm / PLANETS.saturn.eqKm },
      uK: { value: 0 }, uLitFace: { value: 1 }, uR: { value: new THREE.Vector4(R.bInner / req, R.cassiniInner / req, R.aInner / req, R.aOuter / req) },
    },
    vertexShader: ringVert, fragmentShader: ringFrag, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.renderOrder = 2;
  ring.frustumCulled = false;
  globes.saturn.holder.add(ring);

  // ── 명소 사진 판 ──
  const plane = new THREE.PlaneGeometry(1, 1);
  const marks = LANDMARKS.map((l) => {
    const p = photos[l.key];
    const mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: null }, uK: { value: 0 }, uFloor: { value: p?.floor ?? 0.05 }, uBias: { value: 0 } },
      vertexShader: photoVert, fragmentShader: photoFrag, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const mesh = new THREE.Mesh(plane, mat);
    mesh.visible = false;
    mesh.frustumCulled = false;
    mesh.renderOrder = 0;
    group.add(mesh);
    const eq = landmarkEq(l);
    // 사진 가운데가 대상과 다르면(sources의 center) 판은 사진 가운데에 놓음
    const c = p?.center ? [Math.cos(p.center[1] * Math.PI / 180) * Math.cos(p.center[0] * Math.PI / 180), Math.cos(p.center[1] * Math.PI / 180) * Math.sin(p.center[0] * Math.PI / 180), Math.sin(p.center[1] * Math.PI / 180)] : eq;
    return { ...l, eq, centerEq: c, photo: p, mesh, mat, fetch: photoFetch(), loaded: false, fade: 0, dir: null };
  });

  let targetDirs = {};
  let enlargedInView = [];
  const m4 = new THREE.Matrix4();

  /**
   * 매 프레임. ms = 화면 시각, eqToScene = 그 시각의 적도 → 장면, observerKm = 지구 중심 → 관측자(km, 적도),
   * camPos = 카메라 위치, viewDir = 시선(장면 단위), fovDeg·heightPx = 세로 시야·그리는 높이, tele = 망원인가, dim = 이음매 흐림,
   * planetScale = 행성 크기 배율(망원 속 크게 보기, 연출 — sky-objects.js planetScaleAt, 1 = 실제)
   */
  function update(dt, { ms, eqToScene, observerKm, camPos, viewDir, fovDeg, heightPx, tele, dim = 0, planetScale = 1 }) {
    group.position.copy(camPos); // 카메라 기준(3인칭에서 몇 m 옮겨도 별 사이 자리가 그대로)
    const pl = planetsAt(ms, observerKm);
    const north = toScene(eqToScene, [0, 0, 1]);
    const zoom = scopeMix(fovDeg);
    const bright = 1 - 0.85 * dim;
    targetDirs = {};
    enlargedInView = [];
    let i = 0;
    for (const k of PLANET_KEYS) {
      const p = pl[k];
      const d = toScene(eqToScene, p.dirEq);
      const diam = p.diamArcsec * planetScale; // 위치는 그대로, 크기만(모든 행성 같은 배율)
      const px = discPx(diam, fovDeg, heightPx);
      const mix = discMix(px);
      pos.set([d[0] * radius, d[1] * radius, d[2] * radius], i * 3);
      const b = starBrightness(p.mag) * (1 - mix) * bright;
      col.set([pColor[k].r * b, pColor[k].g * b, pColor[k].b * b], i * 3);
      size[i] = starSizePx(p.mag);
      i++;
      targetDirs[k] = aboveHorizon(d) ? d : null;
      // 공
      const g = globes[k];
      g.holder.visible = mix > 0.001;
      g.fetch.tick(dt);
      if (tele && g.url && g.fetch.canAsk() && sepDeg(viewDir, d) < fovDeg) { // 망원으로 근처를 볼 때 받음
        fetchTex(g.fetch, g.url, (t) => { g.mat.uniforms.uMap.value = t; g.mat.uniforms.uHasMap.value = 1; });
      }
      if (!g.holder.visible) continue;
      if (planetScale > 1.01 && mix > 0.5 && sepDeg(viewDir, d) < fovDeg * 0.75 + diam / 7200) enlargedInView.push(k);
      const rEq = radius * Math.tan((diam / 3600 / 2) * Math.PI / 180);
      g.holder.position.set(d[0] * radius, d[1] * radius, d[2] * radius);
      g.holder.scale.setScalar(rEq);
      // 몸 좌표: y = 자전축, x = 본초 자오선(IAU: 적도 위 승교점에서 W만큼), z = x × y
      const pole = toScene(eqToScene, p.poleEq);
      const nodeEq = [-p.poleEq[1], p.poleEq[0], 0]; // 천구 북극 × 자전축
      const node = v3(toScene(eqToScene, nodeEq)).normalize();
      const y = v3(pole).normalize();
      const x = node.clone().applyAxisAngle(y, (spinDeg(k, ms) * Math.PI) / 180);
      const z = x.clone().cross(y);
      m4.makeBasis(x, y, z);
      g.holder.quaternion.setFromRotationMatrix(m4);
      globeNormalMatrix(g.holder.quaternion, g.q, g.mat.uniforms.uNormalW.value);
      const sun = v3(toScene(eqToScene, p.toSunEq));
      const view = v3(d).multiplyScalar(-1);
      Object.assign(g.mat.uniforms.uSun.value, sun);
      Object.assign(g.mat.uniforms.uView.value, view);
      g.mat.uniforms.uK.value = mix * bright;
      if (k === 'saturn') {
        const inv = g.holder.quaternion.clone().invert();
        ringMat.uniforms.uSunL.value.copy(sun).applyQuaternion(inv);
        ringMat.uniforms.uViewL.value.copy(view).applyQuaternion(inv);
        ringMat.uniforms.uK.value = mix * bright;
        ringMat.uniforms.uLitFace.value = Math.sign(sun.dot(y)) === Math.sign(view.dot(y)) ? 1 : 0;
      }
    }
    // 목성 위성: 망원으로 당길수록 나타남
    for (const m of galileanMoons(ms, pl.jupiter)) {
      const d = toScene(eqToScene, m.dirEq);
      pos.set([d[0] * radius, d[1] * radius, d[2] * radius], i * 3);
      const b = starBrightness(m.mag) * zoom * bright;
      col.set([moonColor.r * b, moonColor.g * b, moonColor.b * b], i * 3);
      size[i] = Math.max(2.2, starSizePx(m.mag)); // 점 크기는 화면 표시(별과 같음) — 망원으로 또렷한 점
      i++;
    }
    geo.attributes.position.needsUpdate = true;
    geo.attributes.color.needsUpdate = true;
    geo.attributes.size.needsUpdate = true;

    // 명소
    for (const l of marks) {
      const d = toScene(eqToScene, l.eq);
      targetDirs[l.key] = aboveHorizon(d) ? d : null;
      const p = l.photo;
      if (!p) continue;
      const sizeDeg = Math.max(p.fovDeg[0], p.fovDeg[1]);
      l.fetch.tick(dt);
      const look = landmarkLook(l.key, zoom, NAKED_EYE[l.key] ? starBrightness(NAKED_EYE[l.key].vMag) : 0); // #300 ⑪
      if (l.fetch.canAsk() && (look.always || wantPhoto({ tele, sepDeg: sepDeg(viewDir, d), fovDeg, sizeDeg }))) {
        fetchTex(l.fetch, p.url, (t) => { l.mat.uniforms.uMap.value = t; l.loaded = true; });
      }
      const want = l.loaded ? look.k : 0;
      l.mat.uniforms.uBias.value = look.bias;
      l.fade += (want - l.fade) * (1 - Math.exp(-Math.max(0, dt) / FADE_TAU));
      l.mesh.visible = l.fade > 0.003;
      if (!l.mesh.visible) continue;
      const c = toScene(eqToScene, l.centerEq);
      const basis = skyPlaneBasis(c, north);
      m4.makeBasis(v3(basis.right), v3(basis.up), v3(basis.back));
      l.mesh.quaternion.setFromRotationMatrix(m4);
      l.mesh.position.set(c[0] * radius, c[1] * radius, c[2] * radius);
      const w = 2 * radius * Math.tan((p.fovDeg[0] / 2) * Math.PI / 180);
      const h = 2 * radius * Math.tan((p.fovDeg[1] / 2) * Math.PI / 180);
      l.mesh.scale.set(w, h, 1);
      l.mat.uniforms.uK.value = l.fade * (p.gain ?? 0.8) * bright;
    }
  }

  return {
    group,
    update,
    /** 고를 수 있는 대상: { 키: 장면 방향 | null(지평선 아래) } — 마지막 update 기준 */
    targets: () => targetDirs,
    /** 크게 보이게 한 행성 중 지금 화면 가운데 근처에 원반으로 보이는 것(키) — 거리 문구용, 마지막 update 기준 */
    enlarged: () => enlargedInView,
    stats: () => ({
      planetMaps: Object.fromEntries(PLANET_KEYS.map((k) => [k, globes[k].fetch.state().done])),
      photos: Object.fromEntries(marks.map((l) => [l.key, l.loaded])),
    }),
  };
}
