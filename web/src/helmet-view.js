// 1인칭 헬멧 화면(#70 ③, 사람 확인 11/20 '헬멧 쓴 느낌'·'바이저 반사'): 화면 전체 후처리 패스 하나, 맨 마지막(sRGB 표시값)에서.
//   - 테두리: 헬멧 껍데기·안쪽 패딩 실루엣(불투명, 어둡게). 아래는 턱, 위는 가운데에 겨우 닿게(지구), 경계에 고무 패킹 한 줄
//   - 바이저 유리: 아주 옅은 금빛 색조, 가장자리 굴절(살짝 휘고 색이 아주 조금 갈라짐), 아주 옅은 먼지·잔흠(빛을 받을 때만 보임)
//   - 김 서림: 숨 리듬(결정 011, helmet-audio.js breathLevel)에 맞춰 아래쪽에 아주 옅게
//   - 안쪽 반사: 바다처럼 실제로 있는 것이 비친다. 머리 자리 환경 큐브(visor-reflect.js, 낮은 해상도·가끔 갱신)를
//     시선 방향에 맞춰 반사 방향으로 읽어 아주 옅게 — 등 뒤·주변 풍경. 해는 반사 방향이 해를 향할 때만(sunGlint)
// 3인칭에서는 해 눈부심 번짐(sun-glare.js, 화면 한 번 읽기)만 하고, 번짐이 없으면 꺼져 있어 비용 없음. 시점 전환(0.5초)에 맞춰 blend 0→1로 서서히 나타남(결정 008). 글자 없음.
// 가운데는 그대로(위치·크기 변형 없음): 지구·해 같은 실제 자료는 화면 가운데에서 바뀌지 않는다.
// 설정 '헬멧 느낌' 세기(0~100%): 유리 효과(색조·굴절·먼지·김·반사)와 테두리 두께가 함께 줄어듦.
// GLSL과 같은 식을 JS(helmetSample·innerReflectDir·sunGlint)로도 두어 테스트한다.
import { settingsStorage } from './settings-store.js'; // #169 내 설정 기억하기
import * as THREE from 'three';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { breathLevel } from './helmet-audio.js';
import { GLARE, GLARE_GLSL, glareFrom, stepGlare } from './sun-glare.js';

/**
 * 김 서림에 쓸 숨 세기(0~1). 숨소리가 나고 있으면 그 시계(breathSec)로 — 늦게 입장하거나 탭을 숨겼다 와도
 * 들리는 숨과 같은 박자(Codex 검토 0f9c939). 소리 전에는 장면 시간. 움직임 줄이기면 고정 0.3
 */
export function fogBreath(tSec, breathSec, reduced) {
  if (reduced) return 0.3;
  return breathLevel(Number.isFinite(breathSec) ? breathSec : tSec);
}

export const HELMET_VIEW = {
  // #202(사람 11/21 밤 '추천대로'): 구멍은 화면 비율과 상관없이 같은 모양의 둥근 네모(초타원 |x|^n + |y|^n = 1) — 모양은 연출.
  // 예전엔 가로를 화면 너비 비율로 정해 16:9에서 가로로 늘어난 타원이었음. 실제 LEVA 창 모양은 1차 자료로 확인 못 함
  hx: 0.9, // 가로 반지름(화면 높이 단위 — 화면비와 무관). 16:9(반폭 0.89)에서 좌우 가장자리는 살짝만 어두움
  squircle: 4, // 초타원 지수: 2 = 타원, 클수록 네모(4 = 모서리가 둥근 네모)
  ryTop: 0.5, // 위쪽 세로 반지름(화면 높이 비율): 이마 패딩이 위 가장자리 가운데에 겨우 닿음(위쪽 지구를 가리지 않게)
  ryBottom: 0.47, // 아래쪽: 턱 쪽 테두리가 아래 가장자리에 띠로 보임
  rimFrom: 0.97, // 이 타원 거리부터 테두리(경계는 또렷하게, 불투명)
  rimTo: 1.03,
  open: 0.14, // 세기 0이면 구멍이 이만큼(비율) 넓어져 테두리가 거의 모서리로 물러남
  warp: 0.035, // 곡면 왜곡: 가장자리에서 가운데 쪽으로 이만큼 당김(가운데는 0)
  refract: 0.012, // 가장자리 굴절: 테두리 가까이(e 0.7~1)에서 더 당김
  chroma: 0.0035, // 가장자리 색 갈라짐(빨강·파랑을 읽는 자리 차이 비율)
  tint: [1.0, 0.985, 0.95], // 금빛 코팅의 아주 옅은 색조(곱함)
  reflect: 0.05, // 안쪽 반사(환경 큐브) 세기
  curve: 0.35, // 바이저 곡률: 0 = 평평한 거울(바로 뒤가 화면 가운데), 1 = 눈 중심 구(바로 뒤만)
  glint: 0.22, // 해 반짝임 최대 세기
  glintPower: 4000, // 반짝임 날카로움: 반사 방향이 해에서 1°면 약 0.55, 2°면 약 0.09
  dust: 0.018, // 먼지·잔흠 세기(빛을 받는 곳에서만)
  fog: 0.035, // 김 서림 최대(날숨 때)
};
export const HELMET_FEEL_DEFAULT = 0.8;
const FEEL_KEY = 'dalmeong.helmetFeel';

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * 화면 점(u, v ∈ 0..1, v는 아래→위)의 바이저 구멍 거리(둥근 네모, #202). 가운데 0, 구멍 테두리 위 1. strength가 작을수록 구멍이 넓음.
 * 가로는 aspect를 곱해 화면 높이 단위로 → 화면비가 바뀌어도 구멍 모양은 그대로
 */
export function visorDistance(u, v, aspect, cfg = HELMET_VIEW, strength = 1) {
  const grow = 1 + cfg.open * (1 - strength);
  const x = Math.abs(((u - 0.5) * aspect) / (cfg.hx * grow));
  const y = Math.abs((v - 0.5) / ((v >= 0.5 ? cfg.ryTop : cfg.ryBottom) * grow));
  const n = cfg.squircle;
  return (x ** n + y ** n) ** (1 / n);
}

/**
 * 한 점의 처리 값(GLSL과 같은 식, 초록 채널 기준). blend: 0 = 3인칭(아무것도 안 함), 1 = 1인칭
 * @returns {{ u: number, v: number, rim: number }} 읽을 자리(왜곡·굴절 뒤)와 테두리 정도(0~1)
 */
export function helmetSample(u, v, aspect, blend, cfg = HELMET_VIEW, strength = 1) {
  const e = visorDistance(u, v, aspect, cfg, strength);
  const k = 1 - blend * (cfg.warp * e * e + strength * cfg.refract * smoothstep(0.7, 1.0, e));
  return {
    u: 0.5 + (u - 0.5) * k,
    v: 0.5 + (v - 0.5) * k,
    rim: blend * smoothstep(cfg.rimFrom, cfg.rimTo, e),
  };
}

const norm = ([x, y, z]) => {
  const l = Math.hypot(x, y, z) || 1;
  return [x / l, y / l, z / l];
};
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/**
 * 1인칭 안쪽 반사 방향(카메라 좌표: −z = 앞, +z = 뒤). dir = 그 화면 점의 시선 방향(카메라 좌표).
 * 바이저 안쪽 면의 법선(눈 쪽을 향함)은 평평한 면(0,0,1)과 눈 중심 구(−dir)의 사이(curve). 반사 = 거울 반사.
 * 바이저는 눈 앞에 있으므로 반사 방향은 늘 뒤쪽(z > 0) → 등 뒤 풍경이 비침
 */
export function innerReflectDir(dir, curve = HELMET_VIEW.curve) {
  const d = norm(dir);
  const n = norm([-d[0] * curve, -d[1] * curve, (1 - curve) - d[2] * curve]);
  const k = 2 * dot(d, n);
  return [d[0] - k * n[0], d[1] - k * n[1], d[2] - k * n[2]];
}

/** 해 반짝임(0~1): 반사 방향 r과 해 방향 s(같은 좌표)가 거의 같을 때만. 해가 앞이나 옆이면 0 */
export function sunGlint(r, s, power = HELMET_VIEW.glintPower) {
  const c = dot(norm(r), norm(s));
  return c > 0 ? c ** power : 0;
}

const C = HELMET_VIEW;
const f = (x) => x.toFixed(5);
const HelmetShader = {
  uniforms: {
    tDiffuse: { value: null },
    blend: { value: 0 },
    aspect: { value: 1 },
    breath: { value: 0 },
    strength: { value: HELMET_FEEL_DEFAULT },
    tEnv: { value: null },
    envOn: { value: 0 },
    envFlip: { value: 1 },
    camRot: { value: new THREE.Matrix3() },
    tanHalf: { value: new THREE.Vector2(0.6, 0.35) },
    sunDir: { value: new THREE.Vector3(0, 0, 1) },
    sunOn: { value: 0 },
    glareAmt: { value: 0 }, // 해 눈부심 세기(sun-glare.js, 천천히 따라감)
    glareSide: { value: new THREE.Vector2() }, // 빛이 들어오는 화면 쪽
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform samplerCube tEnv;
    uniform float blend, aspect, breath, strength, envOn, envFlip, sunOn, glareAmt;
    uniform mat3 camRot;
    uniform vec2 tanHalf, glareSide;
    uniform vec3 sunDir;
    varying vec2 vUv;
    ${GLARE_GLSL}
    float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    float noise(vec2 p) {
      vec2 i = floor(p), q = fract(p);
      q = q * q * (3.0 - 2.0 * q);
      return mix(mix(hash(i), hash(i + vec2(1, 0)), q.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), q.x), q.y);
    }
    void main() {
      vec2 d = vUv - 0.5;
      if (blend < 0.001) { // 3인칭: 해 눈부심 번짐만(화면 한 번 읽기). 번짐이 없으면 이 패스 자체가 꺼짐
        gl_FragColor = vec4(withGlare(texture2D(tDiffuse, vUv).rgb, d, aspect, glareAmt, glareSide), 1.0);
        return;
      }
      float grow = 1.0 + ${f(C.open)} * (1.0 - strength);
      vec2 q = abs(vec2(d.x * aspect / ${f(C.hx)}, d.y / (d.y >= 0.0 ? ${f(C.ryTop)} : ${f(C.ryBottom)})));
      float e = pow(pow(q.x, ${f(C.squircle)}) + pow(q.y, ${f(C.squircle)}), ${f(1 / C.squircle)}) / grow; // 둥근 네모(#202), 화면비와 무관
      // 곡면 + 가장자리 굴절(가운데 쪽으로만 당김). 빨강·파랑은 아주 조금 다르게 → 유리 가장자리 색 갈라짐
      float edge = smoothstep(0.7, 1.0, e);
      float k = 1.0 - blend * (${f(C.warp)} * e * e + strength * ${f(C.refract)} * edge);
      float ca = blend * strength * ${f(C.chroma)} * edge;
      vec3 c;
    #ifdef HELMET_LITE
      // #99 시연 화질: 화면을 한 번만 읽음(색 갈라짐 없음). 원본 쪽도 같은 값(blend가 0이면 이 패스는 꺼져 있음)
      c = texture2D(tDiffuse, 0.5 + d * k).rgb;
      vec3 raw = c;
    #else
      c.r = texture2D(tDiffuse, 0.5 + d * (k + ca)).r;
      c.g = texture2D(tDiffuse, 0.5 + d * k).g;
      c.b = texture2D(tDiffuse, 0.5 + d * (k - ca)).b;
      vec3 raw = texture2D(tDiffuse, vUv).rgb; // 3인칭 쪽(blend 0) 원본
    #endif
      // 유리 색조(아주 옅은 금빛)와 헬멧 안쪽 그늘(테두리 가까이 살짝 어두움)
      vec3 inside = c * mix(vec3(1.0), vec3(${C.tint.map(f).join(', ')}), strength);
      inside *= 1.0 - 0.22 * strength * smoothstep(0.78, 1.0, e);
      // 안쪽 반사: 시선 방향 → 바이저 안쪽 면에서 거울 반사 → 머리 자리 환경 큐브(등 뒤·주변 풍경)
      vec3 dir = normalize(vec3(d.x * 2.0 * tanHalf.x, d.y * 2.0 * tanHalf.y, -1.0));
      vec3 n = normalize(vec3(-dir.xy * ${f(C.curve)}, ${f(1 - C.curve)} - dir.z * ${f(C.curve)}));
      vec3 r = camRot * reflect(dir, n);
      vec3 refl = vec3(0.0);
      if (envOn > 0.5) {
        vec3 env = textureCube(tEnv, vec3(envFlip * r.x, r.yz)).rgb;
        env = env / (1.0 + env);                       // 밝은 곳이 너무 튀지 않게(톤 매핑 근사)
        refl = pow(env, vec3(1.0 / 2.2)) * ${f(C.reflect)};
      }
      // 해: 반사 방향이 해를 향할 때만 작은 반짝임(해가 앞이나 옆이면 0)
      float g = sunOn * pow(max(dot(r, sunDir), 0.0), ${f(C.glintPower)});
      refl += vec3(1.0, 0.96, 0.88) * ${f(C.glint)} * g;
      // 먼지·잔흠: 헬멧에 붙어 있으므로 화면 자리에 고정. 빛(장면 밝기·반짝임)을 받을 때만 아주 옅게
      vec2 p = vec2(d.x * aspect, d.y);
      float speck = step(0.9965, hash(floor(p * 420.0))) * (0.5 + 0.5 * hash(floor(p * 420.0) + 7.0));
      float scratch = smoothstep(0.985, 1.0, sin((p.x * 0.8 + p.y * 0.6) * 260.0 + noise(p * 6.0) * 6.0)) * step(0.72, noise(p * 3.0 + 4.0));
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      float dust = ${f(C.dust)} * (speck + 0.6 * scratch) * (0.3 + 0.7 * lum + 4.0 * g);
      // 김 서림: 아래쪽 가장자리, 날숨 때 아주 옅게. 얼룩지게(낮은 주파수 무늬)
      float mist = (0.6 + 0.4 * noise(p * 5.0)) * smoothstep(0.55, 1.0, e) * (1.0 - smoothstep(-0.45, 0.1, d.y));
      float fog = ${f(C.fog)} * (0.35 + 0.65 * breath) * mist;
      inside = inside + (refl + dust) * strength * (1.0 - inside); // 밝은 곳은 덜 더해짐(screen 합성)
      inside = mix(inside, vec3(0.8, 0.82, 0.85), fog * strength);
      // 테두리: 헬멧 껍데기 안쪽 + 누빈 패딩(각도 따라 볼록볼록) + 경계의 고무 패킹 한 줄. 불투명
      float ang = atan(d.y, d.x * aspect);
      float quilt = 0.5 + 0.5 * cos(ang * 18.0);
      float ring = 0.5 + 0.5 * cos((e - 1.0) * 60.0);
      vec3 shell = vec3(0.034, 0.036, 0.044) * (0.65 + 0.55 * quilt * ring) + c * 0.04;
      shell += vec3(0.045, 0.046, 0.052) * exp(-pow((e - 1.09) / 0.04, 2.0)) * (0.7 + 0.3 * quilt); // 패딩 둥근 턱이 빛을 받음
      shell += vec3(0.07, 0.072, 0.08) * exp(-pow((e - ${f((C.rimFrom + C.rimTo) / 2)}) / 0.012, 2.0)); // 패킹이 빛을 살짝 받음
      float rim = smoothstep(${f(C.rimFrom)}, ${f(C.rimTo)}, e);
      vec3 outc = mix(inside, shell, rim);
      // 해 눈부심(카메라 효과): 1·3인칭 같은 식으로 맨 위에 → 전환 중에도 이어짐
      gl_FragColor = vec4(withGlare(mix(raw, outc, blend), d, aspect, glareAmt, glareSide), 1.0);
    }`,
};

/**
 * 헬멧 패스를 켤지: 1인칭(전환 중 포함)이면 늘, 3인칭이면 해 눈부심 번짐이 보일 만큼일 때만(아니면 비용 0)
 */
export function helmetPassNeeded(blend, glareAmt) {
  return blend > 0.001 || glareAmt * GLARE.max > GLARE.minOn;
}

const _m4 = new THREE.Matrix4();
const _m4inv = new THREE.Matrix4();
const _s = new THREE.Vector3();
/** 패스 만들기. update(blend, camera, tSec, { env, sunDir })를 매 프레임 부른다 */
export function createHelmetPass({ lite = false } = {}) {
  const pass = new ShaderPass(HelmetShader);
  if (lite) pass.material.defines.HELMET_LITE = ''; // #99: 화면 한 번만 읽기
  pass.enabled = false;
  const U = pass.uniforms;
  let glare = 0; // 천천히 따라가는 눈부심 세기
  let lastT = null;
  return {
    pass,
    /** 1인칭 쪽 처리가 켜져 있는지(전환 중 포함). 3인칭 번짐만 켜진 때는 false */
    get firstPerson() {
      return pass.enabled && U.blend.value > 0.001;
    },
    get glare() {
      return glare;
    },
    get strength() {
      return U.strength.value;
    },
    setStrength(s) {
      U.strength.value = Math.min(1, Math.max(0, Number(s) || 0));
    },
    /** env: 머리 자리 환경 큐브(없으면 반사는 해 반짝임만), sunDir: 해 방향(장면 좌표), sunOn: 해가 보이는 정도 0~1 */
    /** breathSec: 숨소리 시계(helmet-audio breathTime) — 있으면 김 서림이 실제 숨소리와 같은 박자, 없으면(소리 전) 장면 시간 */
    update(blend, camera, tSec, { reduced = false, env = null, sunDir = null, sunOn = 1, breathSec = null } = {}) {
      // 해 눈부심(Q83): 카메라 좌표의 해 방향 → 목표 세기·빛 들어오는 쪽, 세기는 천천히 따라감
      camera.updateMatrixWorld();
      _m4.extractRotation(camera.matrixWorld);
      let target = { amount: 0, side: [0, 0] };
      if (sunDir) {
        _s.copy(sunDir).transformDirection(_m4inv.copy(_m4).transpose()); // 장면 → 카메라 좌표(회전의 역 = 전치)
        target = glareFrom([_s.x, _s.y, _s.z], sunOn);
      }
      glare = stepGlare(glare, target.amount, lastT === null ? 0 : tSec - lastT);
      if (lastT === null) glare = target.amount; // 처음엔 바로 그 값
      lastT = tSec;
      U.glareAmt.value = glare;
      U.glareSide.value.set(target.side[0], target.side[1]);
      U.blend.value = blend;
      U.aspect.value = camera.aspect;
      pass.enabled = helmetPassNeeded(blend, glare);
      if (!pass.enabled || blend <= 0.001) return; // 3인칭: 번짐에 필요한 값만
      U.breath.value = fogBreath(tSec, breathSec, reduced); // 움직임 줄이기: 김 서림 고정
      const t = Math.tan((camera.fov * Math.PI) / 360);
      U.tanHalf.value.set(t * camera.aspect, t);
      U.camRot.value.setFromMatrix4(_m4);
      U.envOn.value = env ? 1 : 0;
      if (env) {
        U.tEnv.value = env;
        U.envFlip.value = env.isRenderTargetTexture ? 1 : -1; // three.js 큐브맵 관례(렌더 타깃은 그대로, 사진 큐브는 x 뒤집음)
      }
      if (sunDir) U.sunDir.value.copy(sunDir).normalize();
      U.sunOn.value = sunDir ? sunOn : 0;
    },
  };
}

export function loadHelmetFeel(storage) {
  try {
    const raw = storage?.getItem(FEEL_KEY);
    const v = Number(raw);
    return raw != null && raw !== '' && v >= 0 && v <= 1 ? v : HELMET_FEEL_DEFAULT;
  } catch {
    return HELMET_FEEL_DEFAULT;
  }
}
export function saveHelmetFeel(storage, v) {
  try {
    storage?.setItem(FEEL_KEY, String(v));
  } catch {
    /* 저장 못 하면 이번만 */
  }
}

/** 설정에 '헬멧 느낌' 세기 슬라이더(0~100%)를 붙인다 */
export function mountHelmetSetting(helmet) {
  const storage = settingsStorage();
  const label = document.createElement('label');
  label.htmlFor = 'helmet-feel';
  label.append('헬멧 테두리·유리 (1인칭)');
  const input = Object.assign(document.createElement('input'), { id: 'helmet-feel', type: 'range', min: '0', max: '100', step: '5' });
  const v = loadHelmetFeel(storage);
  input.value = String(Math.round(v * 100));
  helmet.setStrength(v);
  input.addEventListener('input', () => {
    const s = Number(input.value) / 100;
    helmet.setStrength(s);
    saveHelmetFeel(storage, s);
  });
  label.append(input);
  const anchor = document.getElementById('visor-reflect')?.closest('label') ?? document.getElementById('frame-cap')?.closest('label');
  if (anchor) anchor.after(label);
  else document.getElementById('settings')?.append(label);
}
