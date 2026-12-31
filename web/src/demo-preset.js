// 시연 화질 A·B (#99 ③, 사람 측정 11/20: 이 PC 6~10fps, 목표 33 ms의 약 4배).
// 큰 비용은 '화면 전체를 다시 그리는 것'(MSAA·블룸·해상도·헬멧 화면)이라 그것부터 덜어낸다.
// Q108(#167): 주소 옵션이 없으면 설정 '화질'에서 고른 값(저장), 고른 적 없으면 b. 처음 열 때는 주소 ?preset=가 우선(시연·측정용).
// #167 후속: 설정에서 고르면 실행 중에 바로 바뀜(가벼운 항목은 즉시, 무거운 항목은 크로스페이드 — LIVE_KEYS, quality-swap.js).
//   ?preset=a  총괄 첫 추천: MSAA→FXAA, 블룸 가볍게, 픽셀 0.85, 헬멧+FXAA 한 패스, 달 지형 low, 은하수 2048, 지구 4d는 망원 때만, 바이저 10프레임마다, 일러스트 하늘 끔
//   ?preset=b  사람 의견: 우주·지구는 압도감의 핵심 → A에서 은하수·지구 사진 줄이기를 빼고 픽셀 1.0
//   항목 하나씩: &aa=msaa|fxaa|none &pr=0.5~1 &bloom=full|lite|off &terrain=low|high   (?bench=1과 같이 씀)

const FULL = {
  name: 'full',
  aa: 'msaa', // 'msaa'(표본 msaa개) | 'fxaa' | 'none'
  msaa: 4, // MSAA 표본 수(aa가 'msaa'일 때). 기기가 못 하면 three가 기기 최대로 줄임
  pixelScale: 1, // 기기 픽셀 비율(상한 dprCap)에 곱함
  dprCap: 2, // 기기 픽셀 비율 상한(fix/perf-b: 화질 b만 1)
  bloom: 'full', // 'full' | 'lite'(반 해상도·3단계, 해 주변 번짐은 남음) | 'off'
  helmetMerge: false, // true: 1인칭에서 헬멧 패스가 FXAA를 대신하고(한 패스), 헬멧은 화면을 한 번만 읽음(색 갈라짐 없음)
  terrain: 'high', // 돔 바깥 실제 지형(#42) 정점·사진
  milkyFace: 2048, // 은하수 큐브 한 면 상한(px, #122: 1024 → 2048). 512면 2048px 파노라마 한 장
  earthFull: 'first', // 지구 4d(2200px): 'first' 첫 화면 뒤 / 'telescope' 망원으로 당길 때만(그 전엔 2d 1100px)
  visorEvery: 1, // 바이저 반사 갱신을 몇 프레임마다
  illust: true, // 일러스트 하늘 설정을 따름(false면 늘 원본)
};
const A = { ...FULL, name: 'a', aa: 'fxaa', pixelScale: 0.85, bloom: 'lite', helmetMerge: true, terrain: 'low', milkyFace: 512, earthFull: 'telescope', visorEvery: 10, illust: false };
// fix/perf-b(사람 11/22, #170): 화질 b는 기기 픽셀 비율을 1.0까지만 — Windows 배율 125%여도 화면 픽셀만큼만 그림(측정: 1.25→0.94가 21.5 ms)
const B = { ...A, name: 'b', pixelScale: 1, dprCap: 1, milkyFace: FULL.milkyFace, earthFull: FULL.earthFull };
/**
 * #247 초고화질(결정 018, 고사양 PC용 — 각자 브라우저에만): 원본에서 화면을 더 촘촘히 그림.
 * 픽셀 배율 ULTRA_SCALE(화면 픽셀보다 많이 그려 줄여 보임 = 계단·반짝임 줄어듦) + MSAA 8표본. 사진·지형은 원본이 이미 가장 큰 것
 * ?ultrascale=1~2로 배율을 비교(값은 사람이 고름, AGENTS 작업 방식 5)
 */
export const ULTRA_SCALE = 1.5;
const ULTRA = { ...FULL, name: 'ultra', pixelScale: ULTRA_SCALE, msaa: 8 };
export const PRESETS = { full: FULL, a: A, b: B, ultra: ULTRA };
/** 그릴 픽셀 비율의 마지막 상한 — 고해상도 화면(기기 비율 2)에서 초고화질이 6배 넘는 픽셀을 그리지 않게 */
export const RATIO_MAX = 2.5;

/** 그릴 픽셀 비율 = min(min(기기 픽셀 비율, 화질 상한 dprCap) × pixelScale, RATIO_MAX). 화질 b만 상한 1.0, a·full은 예전처럼 2 */
export function dprFor(deviceRatio, p) {
  const d = Number.isFinite(deviceRatio) && deviceRatio > 0 ? deviceRatio : 1;
  return Math.min(Math.min(d, p.dprCap) * p.pixelScale, RATIO_MAX);
}

/**
 * #312 바다 반사의 픽셀 비율: 화질과 상관없이 '중간(원본)'보다 거칠지 않게 = max(이 화질의 비율, 중간의 비율).
 * 반사 텍셀 하나가 화면에서 차지하는 크기(CSS px) = 1 / (이 값 × 반사 배율). 낮음(상한 1.0)이 기기 비율 1.25·1.5 화면에서
 * 반사를 더 거칠게 그려 비친 별이 크게 번져 보이던 것을 막음. 중간·높음은 예전 값 그대로(높음은 이미 중간보다 촘촘)
 */
export function reflectionRatio(deviceRatio, p) {
  return Math.max(dprFor(deviceRatio, p), dprFor(deviceRatio, FULL));
}

const ONE_OF = { aa: ['msaa', 'fxaa', 'none'], bloom: ['full', 'lite', 'off'], terrain: ['low', 'high'] };

/**
 * 설정 '화질'(Q108 → 결정 018): 낮음 b(기본) / 중간 full(예전 이름 '원본') / 높음 ultra(예전 '초고화질', #247) — 이름은 사람 11/23 #274.
 * a는 측정용(?preset=a, 설정 칸에서는 숨김).
 * 브라우저에 저장하고 고르는 즉시 바뀜(#167 후속)
 */
// choices = 설정 칸·저장에 쓰는 세 단계. 숨긴 측정용 a는 주소 ?preset=a로만(Codex 4932382 지적 1: 예전에 저화질 a를 저장한 사람도
// 다음 접속은 기본 b로 시작 — 세 단계 밖 화질로 시작하지 않게)
export const QUALITY = { key: 'dalmeong.quality', fallback: 'b', choices: ['b', 'full', 'ultra'], queryOnly: ['a'] };
const validQuality = (v) => (QUALITY.choices.includes(v) ? v : null);
const validQueryPreset = (v) => (QUALITY.choices.includes(v) || QUALITY.queryOnly.includes(v) ? v : null);
export function loadQuality(storage) {
  try {
    return validQuality(storage?.getItem(QUALITY.key)) ?? QUALITY.fallback;
  } catch {
    return QUALITY.fallback;
  }
}
export function saveQuality(storage, v) {
  if (!validQuality(v)) return;
  try {
    storage?.setItem(QUALITY.key, v);
  } catch { /* 저장 못 해도 괜찮음(다음 접속은 기본 b) */ }
}
/**
 * 실행 중에 화질을 바꿀 때(#167 후속, 사람 요청 11/21): 무엇이 바뀌는지를 둘로 나눈다.
 * light = 그 자리에서 바로(화면 전체 패스 설정: MSAA 표본·FXAA·픽셀 배율·블룸·헬멧 한 패스·바이저 간격·일러스트 하늘)
 * heavy = 뒤에서 받아 만든 뒤 1~2초 크로스페이드로 바꿔치기(지형 격자·사진, 은하수 큐브, 지구 4d 사진)
 */
export const LIVE_KEYS = {
  light: ['aa', 'msaa', 'pixelScale', 'dprCap', 'bloom', 'helmetMerge', 'visorEvery', 'illust'],
  heavy: ['terrain', 'milkyFace', 'earthFull'],
};
export function qualityChanges(from, to) {
  const diff = (keys) => keys.filter((k) => from[k] !== to[k]);
  return { light: diff(LIVE_KEYS.light), heavy: diff(LIVE_KEYS.heavy) };
}

/** 설정에서 고른 묶음(주소의 항목 덮어쓰기 없이 묶음 그대로) */
export function presetFor(name) {
  const base = PRESETS[validQueryPreset(name) ?? QUALITY.fallback]; // ?preset=a로 연 칸의 a도 그대로(저장은 안 함)
  return { ...base, label: base.name, fromQuery: false };
}

/** 바꿔치기 크로스페이드 시간(초). 사람 요청 1~2초 */
export const SWAP_FADE_SEC = 1.5;
/** 크로스페이드 한 걸음: 0 → 1을 sec초에 곧게(끝은 정확히 1) */
export const fadeStep = (t, dt, sec = SWAP_FADE_SEC) => Math.min(1, t + Math.max(0, dt) / sec);

/** 주소 → 화질 값. 주소에 묶음이 없으면 saved(설정 '화질'). 모르는 값·범위 밖은 무시하고 묶음 값 그대로. label = 측정 표에 적을 이름 */
export function presetFromQuery(search, saved = QUALITY.fallback) {
  const q = new URLSearchParams(search ?? '');
  const fromQuery = validQueryPreset(q.get('preset')) !== null;
  const base = PRESETS[fromQuery ? q.get('preset') : validQuality(saved) ?? QUALITY.fallback];
  const p = { ...base };
  for (const [k, ok] of Object.entries(ONE_OF)) if (ok.includes(q.get(k))) p[k] = q.get(k);
  const raw = q.get('pr');
  const pr = Number(raw);
  if (raw !== null && raw.trim() !== '' && Number.isFinite(pr) && pr >= 0.5 && pr <= 1) p.pixelScale = pr;
  const rawUs = q.get('ultrascale'); // #247: 초고화질 배율 비교(초고화질일 때만, 1~2)
  const us = Number(rawUs);
  if (base === ULTRA && rawUs !== null && rawUs.trim() !== '' && Number.isFinite(us) && us >= 1 && us <= 2) p.pixelScale = us;
  const changed = Object.keys(p).filter((k) => k !== 'name' && p[k] !== base[k]);
  p.label = changed.length ? `${base.name}(${changed.map((k) => `${k}=${p[k]}`).join(',')})` : base.name;
  p.fromQuery = fromQuery;
  return p;
}

/** MSAA 표본 수(화면 렌더 타깃) */
export const msaaSamples = (p) => (p.aa === 'msaa' ? p.msaa ?? 4 : 0);

/** 은하수 파노라마 주소(얼굴 크기 512 이하면 2048px로 충분) */
export const milkyUrl = (p, sky) => (p.milkyFace <= 512 ? sky.medium : sky.url);

/**
 * 원본(full) 블룸의 큰 번짐 두 단계(1/16·1/32 해상도, 화면 전체 크기) 세기 배율(#246). 0 = 끔.
 * 원본에서 밝기가 튀던 까닭[추론, 코드로 확인]: 이 두 단계는 해(HDR 5배)를 화면 전체 너울로 퍼뜨려,
 * 해가 화면 끝을 드나들거나 작은 해가 1/32 격자 사이를 지날 때 화면 전체 밝기가 같이 오르내림. 낮음(lite)은 이 두 단계가 없어 안 튐.
 * ?tune=1 '원본 큰 번짐'으로 비교(main.js)
 */
export const BLOOM_WIDE_FULL = 0;

/**
 * 블룸 단계 바꾸기(되돌릴 수 있게, #167 후속). 'full' 원래 해상도·5단계 / 'lite' 반 해상도·3단계 / 'off' 끔.
 * 큰 번짐 두 단계(3·4번)는 단계별 색 배율(bloomTintColors)로 끔 — bloomFactors를 0으로 해도 three의 lerpBloomFactor가
 * 반지름 0.6에서 0.72를 남겨(#246에서 확인) 꺼지지 않았고, 원본 → 낮음으로 바꾸면 안 그려지는 두 단계의 옛 그림이 남았음.
 * wide = full일 때 큰 번짐 배율(기본 BLOOM_WIDE_FULL). 처음 부를 때 원래 값을 기억해 두고 거기서 다시 만든다. 부른 뒤 setSize(화면 크기)를 한 번 불러야 반영됨
 */
const bloomOriginal = new WeakMap();

/**
 * #312 ⑫ 해가 보이면 중간·높음 화면 전체가 하얘지던 것[추론, 코드로 확인 — 브라우저 재현 못 함]:
 * 중간·높음(bloom 'full')만 큰 번짐 두 단계(1/16·1/32 해상도, 한 칸이 화면 전체로 퍼짐)를 계산하고 색 배율 0으로 '끔'(#246).
 * 그런데 해 부근에 Inf·NaN 픽셀(반 정밀도 65504 넘침, 음수 pow 등)이 하나라도 있으면 그 두 단계가 화면 전체를 Inf·NaN으로 채우고,
 * 0 × Inf = NaN이라 끈 단계가 화면 전체를 망가뜨림. 낮음(lite)은 그 두 단계를 아예 계산하지 않아 해 둘레만 영향.
 * 고침: ① 끈 단계(배율 0)는 계산하지 않음(낮음과 같은 3단계 — 모습은 같음, 0배였으므로) ② 번짐에 넣는 밝기를 유한한 상한으로 자르고 NaN은 0
 */
export const BLOOM_CLAMP = 16; // 번짐 입력 상한(해 원판 최대 gain 5 × 사진 밝기 ≤ 1 + 눈부심 ≤ 2.1보다 넉넉히 큼 → 평소 모습은 그대로)

/** 블룸이 실제로 계산할 단계 수: 낮음은 3, 중간·높음은 큰 번짐 배율이 0이면 3(끈 단계는 계산하지 않음), 아니면 원래 수 */
export function bloomMipsFor(mode, wide = BLOOM_WIDE_FULL, original = 5) {
  if (mode === 'lite') return Math.min(3, original);
  return Number.isFinite(wide) && wide > 0 ? original : Math.min(3, original);
}

/** 번짐 입력 한 값(셰이더 BLOOM_SAFE와 같은 규칙): NaN → 0, 0 ~ BLOOM_CLAMP로 자름(Inf도 상한으로) */
export function bloomSafe(v) {
  if (Number.isNaN(v)) return 0;
  return Math.min(BLOOM_CLAMP, Math.max(0, v));
}

/**
 * 시험용 모형: 해에서 먼 화면 픽셀이 받는 큰 번짐(3·4단계) 양 — 해 부근 픽셀 값 source가 그 두 단계를 거쳐 화면 전체로 퍼졌을 때.
 * three UnrealBloomPass 합성식: lerpBloomFactor(f) = mix(f, 1.2 − f, radius) × 색 배율 × 단계 값(계산 안 한 단계는 0으로 남음)
 */
export function wideBloomAt({ mode, wide = BLOOM_WIDE_FULL, source, safe = true, radius = 0.6, factors = [1, 0.8, 0.6, 0.4, 0.2] }) {
  const mips = bloomMipsFor(mode, wide, factors.length);
  const tint = mode === 'lite' ? 0 : Math.max(0, Number.isFinite(wide) ? wide : 0);
  const v = safe ? bloomSafe(source) : source;
  let sum = 0;
  for (let i = 3; i < factors.length; i++) {
    const m = i < mips ? v : 0;
    sum += (factors[i] + (1.2 - 2 * factors[i]) * radius) * tint * m;
  }
  return sum;
}

const SAFE_FROM = 'gl_FragColor = mix( outputColor, texel, alpha );';
const MAIN_FROM = 'void main() {';
/**
 * 셰이더에 넣는 NaN 판정(Codex 1/2 높음: 실수형 mix로는 NaN × 0 = NaN이 남음). 비트로 판정(지수 모두 1 + 가수 ≠ 0) —
 * x != x·isnan은 일부 GPU 컴파일러가 최적화로 없앨 수 있어서. WebGL2(GLSL ES 3.00)의 floatBitsToUint
 */
export const BLOOM_NAN_GLSL = `float bloomNanTo0( float x ) {
			uint b = floatBitsToUint( x );
			return ( ( b & 0x7f800000u ) == 0x7f800000u && ( b & 0x007fffffu ) != 0u ) ? 0.0 : x;
		}`;
/** 마지막 줄 대신 넣는 것: 성분마다 NaN → 0, 그다음 0 ~ BLOOM_CLAMP로 자름(Inf → 상한) */
export const BLOOM_SAFE_GLSL = `vec4 hp = mix( outputColor, texel, alpha ); // BLOOM_SAFE (#312 ⑫)
			hp.r = bloomNanTo0( hp.r );
			hp.g = bloomNanTo0( hp.g );
			hp.b = bloomNanTo0( hp.b );
			hp.rgb = clamp( hp.rgb, 0.0, ${BLOOM_CLAMP.toFixed(1)} );
			gl_FragColor = hp;`;
/** 블룸 밝은 곳 뽑기 셰이더에 BLOOM_SAFE를 한 번 넣음(three LuminosityHighPassShader의 마지막 줄을 바꿈). 넣었으면 true */
export function makeBloomSafe(bloom) {
  const m = bloom?.materialHighPassFilter;
  if (!m || typeof m.fragmentShader !== 'string') return false;
  if (m.fragmentShader.includes('BLOOM_SAFE')) return true;
  if (!m.fragmentShader.includes(SAFE_FROM)) return false;
  if (!m.fragmentShader.includes(MAIN_FROM)) return false;
  m.fragmentShader = m.fragmentShader.replace(MAIN_FROM, `${BLOOM_NAN_GLSL}
		${MAIN_FROM}`).replace(SAFE_FROM, BLOOM_SAFE_GLSL);
  m.needsUpdate = true;
  return true;
}

export function setBloomMode(bloom, mode, wide = BLOOM_WIDE_FULL) {
  makeBloomSafe(bloom);
  const f = bloom.compositeMaterial?.uniforms?.bloomFactors?.value;
  // render()가 매번 bloom.bloomTintColors를 uniform에 다시 넣으므로 그 배열을 고침(uniform이 아직 비어 있어도 첫 렌더부터 반영 — Codex 2b6d465 지적 1)
  const tint = bloom.bloomTintColors ?? bloom.compositeMaterial?.uniforms?.bloomTintColors?.value;
  if (!bloomOriginal.has(bloom)) bloomOriginal.set(bloom, { setSize: bloom.setSize, nMips: bloom.nMips, factors: f ? [...f] : null });
  const o = bloomOriginal.get(bloom);
  const lite = mode === 'lite';
  bloom.enabled = mode !== 'off';
  bloom.setSize = lite
    ? (w, h) => o.setSize.call(bloom, Math.max(1, Math.round(w / 2)), Math.max(1, Math.round(h / 2)))
    : o.setSize;
  bloom.nMips = bloomMipsFor(mode, wide, o.nMips); // #312 ⑫ 끈 큰 번짐 단계는 계산하지 않음
  if (f) for (let i = 0; i < f.length; i++) f[i] = o.factors[i];
  const w = lite ? 0 : Math.max(0, Number.isFinite(wide) ? wide : BLOOM_WIDE_FULL);
  if (tint) for (let i = 0; i < tint.length; i++) { const s = i >= 3 ? w : 1; tint[i].set(s, s, s); }
}

/** 화면에 보이는 화질 이름(사람 11/23 #274: 낮음·중간·높음). 코드 이름(b·full·ultra)은 저장값과 주소 옵션 때문에 그대로 */
export const QUALITY_NAMES = { a: '측정용 저화질', b: '낮음', full: '중간', ultra: '높음' };
