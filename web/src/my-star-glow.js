// 내 별 반짝임 (#295, 사람 11/23 22시 "내 별 만들면 다음부터 그 별이 하늘에서 반짝이게(자기만)"):
// 내가 고른 별(hip) 자리에 옅은 빛 무리를 얹어 느긋하게 밝아졌다 어두워짐. 이 브라우저에만(다른 사람에게 안 보임).
// 연출(사람이 고름): 달에는 공기가 없어 실제 별은 반짝이지 않는다(반짝임은 지구 대기 때문). 출처 패널에 '연출'로 적음.
// 넓게 볼 때도 보이도록 화면 픽셀 크기(별 점과 같은 재질)로 그리고, 큰 별 목록(망원 때 받음)을 기다리지 않게
// 고를 때 그 별의 자리를 이 브라우저에 따로 저장해 둠(내 별 저장 모양 {key, nick}과 계약 28절은 그대로).
import * as THREE from 'three';
import { hipOf, officialName } from './my-star.js';
import { mulMatVec, raDecToVector } from './sky.js';
import { bvToSRGB, starPointMaterial } from './stars.js';

/**
 * 사람이 고르는 값(?tune=1): 한 번 밝아졌다 어두워지는 데 걸리는 초, 가장 밝을 때 세기, 빛 무리 크기(CSS px),
 * colorMix = 가장 밝을 때 대비 색으로 섞는 정도(0 = 실제 색만, 1 = 대비 색까지, #392)
 */
export const GLOW = { periodSec: 6, peak: 0.6, sizePx: 9, fadeInSec: 3, colorMix: 0.7 };

/** 주기 물결 0 ~ 1(코사인, t=0과 주기 끝 = 0, 반 주기 = 1). 밝기와 색이 같은 박자로 오감 */
const wave01 = (t, periodSec) => 0.5 - 0.5 * Math.cos((2 * Math.PI * t) / periodSec);

/**
 * 빛 무리 세기(0 ~ peak): 코사인으로 부드럽게 오르내림(바닥 = peak의 1/4, 꺼지지 않음).
 * 처음 나타날 때는 fadeInSec에 걸쳐 0에서 올라옴(갑자기 켜지지 않게). t = 나타난 뒤 지난 초
 */
export function glowLevel(t, { periodSec, peak, fadeInSec } = GLOW) {
  const wave = 0.25 + 0.75 * wave01(t, periodSec); // 0.25 ~ 1
  const fade = fadeInSec > 0 ? Math.min(1, Math.max(0, t / fadeInSec)) : 1;
  const ease = fade * fade * (3 - 2 * fade); // smoothstep
  return peak * wave * ease;
}

/**
 * 대비 색(#392, 사람 11/26 Q185 "금색과 원래색이 차이가 안나면 어떡하지?"): 금빛과 옅은 하늘빛 중
 * 별 색(sRGB 0~1)에서 CIE Lab 색 차이(ΔE76)가 더 큰 쪽. 흰·푸른 별 → 금빛, 노란·붉은 별 → 하늘빛
 * (어느 별이든 고른 쪽은 ΔE 35 이상 — 계약 시험). 연출: 실제 별 색은 바뀌지 않음
 */
export const CONTRAST_COLORS = { gold: [1.0, 0.78, 0.28], sky: [0.62, 0.85, 1.0] };
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const labF = (t) => (t > 216 / 24389 ? Math.cbrt(t) : (24389 / 27 * t + 16) / 116);
/** sRGB(0~1) → CIE Lab(D65) */
export function srgbToLab(rgb) {
  const [r, g, b] = rgb.map(lin);
  const x = labF((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = labF(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = labF((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
/** 두 sRGB 색의 Lab 거리(ΔE76) */
export function deltaE(a, b) {
  const la = srgbToLab(a);
  const lb = srgbToLab(b);
  return Math.hypot(la[0] - lb[0], la[1] - lb[1], la[2] - lb[2]);
}
/** 별 색 → { name: 'gold' | 'sky', rgb, dE } */
export function pickContrastColor(starRgb) {
  const dGold = deltaE(starRgb, CONTRAST_COLORS.gold);
  const dSky = deltaE(starRgb, CONTRAST_COLORS.sky);
  return dGold >= dSky ? { name: 'gold', rgb: CONTRAST_COLORS.gold, dE: dGold } : { name: 'sky', rgb: CONTRAST_COLORS.sky, dE: dSky };
}
/** 대비 색으로 섞는 정도(0 ~ colorMix): 밝기와 같은 박자로, 가장 어두울 때 실제 색·가장 밝을 때 대비 색 쪽 */
export function glowColorMix(t, { periodSec, colorMix } = GLOW) {
  return Math.min(1, Math.max(0, colorMix)) * wave01(t, periodSec);
}

/** 내 별 자리 저장(이 브라우저에만): { key, raDeg, decDeg, bv, name } — name = 공식 이름(하늘 보기 '내 별' 줄, 큰 목록 없이) */
export const MY_STAR_POS_KEY = 'dalmeong.myStarPos';
export const writeMyStarPos = (s) => JSON.stringify({ key: `hip:${s.hip}`, raDeg: s.raDeg, decDeg: s.decDeg, bv: s.bv ?? null, name: officialName(s) });
/** 저장된 자리가 지금 내 별(myKey)의 것이고 모양이 맞을 때만. 아니면 null(은하·성운은 반짝이지 않음) */
export function readMyStarPos(raw, myKey) {
  if (hipOf(myKey) === null) return null;
  try {
    const v = JSON.parse(raw ?? 'null');
    if (!v || v.key !== myKey) return null;
    const { raDeg, decDeg } = v;
    if (!Number.isFinite(raDeg) || !Number.isFinite(decDeg) || raDeg < 0 || raDeg >= 360 || decDeg < -90 || decDeg > 90) return null;
    return { key: v.key, raDeg, decDeg, bv: Number.isFinite(v.bv) ? v.bv : null, name: typeof v.name === 'string' && v.name ? v.name.slice(0, 40) : null };
  } catch { return null; }
}

/**
 * 빛 무리 한 점. R = 별을 구운 적도 → 장면(별 점과 같은 것), radius = 별 구 반지름.
 * set(pos | null) 로 자리 바꾸기·숨기기, update(dtSec) 매 프레임. points의 회전은 별 점과 같이 main.js가 맞춤
 */
export function createMyStarGlow({ R, radius, pixelRatio }) {
  const geo = new THREE.BufferGeometry();
  const pos = new Float32Array(3);
  const col = new Float32Array(3);
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(new Float32Array([GLOW.sizePx]), 1));
  const points = new THREE.Points(geo, starPointMaterial(pixelRatio));
  points.frustumCulled = false;
  points.visible = false;
  const base = new THREE.Color();
  const contrast = new THREE.Color();
  const mixed = new THREE.Color();
  let contrastName = null;
  let t = 0;
  let key = null;
  return {
    points,
    get key() { return key; },
    set(p) {
      if ((p?.key ?? null) === key) return;
      key = p?.key ?? null;
      points.visible = !!p;
      t = 0; // 바꾸면 다시 천천히 나타남
      if (!p) return;
      const v = mulMatVec(R, raDecToVector(p.raDeg, p.decDeg));
      pos.set([v[0] * radius, v[1] * radius, v[2] * radius]);
      geo.attributes.position.needsUpdate = true;
      const [r, g, b] = bvToSRGB(p.bv ?? 0.6);
      // 별 빛깔을 흰빛 쪽으로 반쯤 섞음(빛 무리는 옅게)
      base.setRGB((r + 1) / 2, (g + 1) / 2, (b + 1) / 2, THREE.SRGBColorSpace);
      // #392 대비 색은 별 점의 실제 색에서 고름(빛 무리는 그 사이를 천천히 오감, 연출)
      const c = pickContrastColor([r, g, b]);
      contrastName = c.name;
      contrast.setRGB(c.rgb[0], c.rgb[1], c.rgb[2], THREE.SRGBColorSpace);
    },
    update(dt) {
      if (!points.visible) return;
      t += dt;
      const k = glowLevel(t);
      mixed.copy(base).lerp(contrast, glowColorMix(t));
      col.set([mixed.r * k, mixed.g * k, mixed.b * k]);
      geo.attributes.color.needsUpdate = true;
      geo.attributes.size.array[0] = GLOW.sizePx;
      geo.attributes.size.needsUpdate = true;
    },
    stats: () => ({ key, t: +t.toFixed(2), level: +glowLevel(t).toFixed(3), contrast: contrastName, mix: +glowColorMix(t).toFixed(3) }),
  };
}
