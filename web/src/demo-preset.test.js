// 시연 화질 A·B(#99 ③): 묶음별 값(총괄 지시 그대로) — 기본은 지금 그대로, A는 덜어낸 값, B는 A에서 우주·지구 사진은 그대로
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { Vector2 } from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {
  BLOOM_CLAMP, BLOOM_NAN_GLSL, BLOOM_SAFE_GLSL, BLOOM_WIDE_FULL, LIVE_KEYS, bloomMipsFor, bloomSafe, wideBloomAt, PRESETS, QUALITY, RATIO_MAX, SWAP_FADE_SEC, ULTRA_SCALE, fadeStep, loadQuality, milkyUrl, msaaSamples, presetFor, presetFromQuery, qualityChanges, saveQuality, setBloomMode,
} from './demo-preset.js';

const SKY = { url: '/sky/4096.jpg', medium: '/sky/2048.jpg' };

describe('presetFromQuery: 묶음별 값', () => {
  it('주소 없음 + 고화질(full)로 저장 → full(원본)', () => {
    const p = presetFromQuery('', 'full');
    expect(p).toMatchObject({ aa: 'msaa', pixelScale: 1, bloom: 'full', helmetMerge: false, terrain: 'high', milkyFace: 2048, earthFull: 'first', visorEvery: 1, illust: true });
    expect(msaaSamples(p)).toBe(4);
    expect(milkyUrl(p, SKY)).toBe(SKY.url);
    expect(p.label).toBe('full');
  });
  it('A: MSAA→FXAA·블룸 가볍게·픽셀 0.85·헬멧 한 패스·지형 low·은하수 2048·지구 4d는 망원 때·바이저 10프레임·일러스트 끔', () => {
    const p = presetFromQuery('?preset=a');
    expect(p).toMatchObject({ aa: 'fxaa', pixelScale: 0.85, bloom: 'lite', helmetMerge: true, terrain: 'low', milkyFace: 512, earthFull: 'telescope', visorEvery: 10, illust: false });
    expect(msaaSamples(p)).toBe(0);
    expect(milkyUrl(p, SKY)).toBe(SKY.medium);
  });
  it('B: A와 같되 은하수·지구 사진은 full 그대로, 픽셀 1.0', () => {
    const a = presetFromQuery('?preset=a');
    const b = presetFromQuery('?preset=b');
    expect(b).toMatchObject({ pixelScale: 1, milkyFace: 2048, earthFull: 'first' });
    expect(milkyUrl(b, SKY)).toBe(SKY.url);
    for (const k of ['aa', 'bloom', 'helmetMerge', 'terrain', 'visorEvery', 'illust']) expect(b[k]).toBe(a[k]);
    expect(b.label).toBe('b');
  });
  it('?bench=1과 같이 써도 같은 값', () => {
    expect(presetFromQuery('?preset=a&bench=1')).toMatchObject({ name: 'a', label: 'a' });
  });
  it('항목 덮어쓰기는 이름표에 남음', () => {
    const p = presetFromQuery('?preset=b&aa=none&pr=0.6&bloom=off&terrain=high');
    expect(p).toMatchObject({ aa: 'none', pixelScale: 0.6, bloom: 'off', terrain: 'high' });
    expect(p.label).toBe('b(aa=none,pixelScale=0.6,bloom=off,terrain=high)');
  });
  it.each([
    ['?preset=demo', 'b'], // 모르는 묶음 → 설정(없으면 기본 b)
    ['?preset=a&aa=taa', 'a'],
    ['?preset=a&pr=0.4', 'a'],
    ['?preset=a&pr=1.5', 'a'],
    ['?preset=a&pr=', 'a'],
    ['?preset=a&bloom=yes', 'a'],
  ])('이상한 값은 무시: %s → %s', (q, label) => {
    expect(presetFromQuery(q).label).toBe(label);
  });
  it('경계: pr=0.5·1은 받음', () => {
    expect(presetFromQuery('?preset=a&pr=0.5').pixelScale).toBe(0.5);
    expect(presetFromQuery('?preset=a&pr=1').pixelScale).toBe(1);
  });
  it('묶음 정의는 바뀌지 않음(덮어쓰기가 원본을 고치지 않음)', () => {
    presetFromQuery('?preset=a&aa=none');
    expect(PRESETS.a.aa).toBe('fxaa');
  });
});

describe('setBloomMode: 블룸 단계(되돌릴 수 있게, #167 후속)', () => {
  const FACTORS = [1, 0.8, 0.6, 0.4, 0.2];
  const fakeBloom = (sizes) => ({
    enabled: true,
    nMips: 5,
    setSize(w, h) { sizes.push([w, h]); },
    compositeMaterial: { uniforms: { bloomFactors: { value: [...FACTORS] }, bloomTintColors: { value: FACTORS.map(() => tintVec()) } } },
  });
  /** three Vector3 흉내(set만) */
  const tintVec = () => ({ x: 1, y: 1, z: 1, set(x, y, z) { Object.assign(this, { x, y, z }); return this; } });
  const tints = (bloom) => bloom.compositeMaterial.uniforms.bloomTintColors.value.map((t) => t.x);
  it('lite: 반 해상도로 크기를 넘기고 3단계만, 큰 번짐 두 단계는 0', () => {
    const sizes = [];
    const bloom = fakeBloom(sizes);
    setBloomMode(bloom, 'lite');
    bloom.setSize(1707, 811);
    expect(sizes).toEqual([[854, 406]]);
    expect(bloom.nMips).toBe(3);
    expect(bloom.enabled).toBe(true);
    expect(bloom.compositeMaterial.uniforms.bloomFactors.value).toEqual(FACTORS); // 번짐 모양은 그대로
    expect(tints(bloom)).toEqual([1, 1, 1, 0, 0]); // 큰 번짐 두 단계는 색 배율 0으로 끔(#246)
  });
  it('#246 full: 큰 번짐 두 단계는 기본 BLOOM_WIDE_FULL(0)배 — 화면 전체 너울로 밝기가 튀지 않게, wide로 비교', () => {
    const bloom = fakeBloom([]);
    setBloomMode(bloom, 'full');
    expect(BLOOM_WIDE_FULL).toBe(0);
    expect(tints(bloom)).toEqual([1, 1, 1, 0, 0]);
    setBloomMode(bloom, 'full', 0.5);
    expect(tints(bloom)).toEqual([1, 1, 1, 0.5, 0.5]);
    setBloomMode(bloom, 'lite', 0.5); // lite는 wide와 상관없이 끔
    expect(tints(bloom)).toEqual([1, 1, 1, 0, 0]);
    setBloomMode(bloom, 'full', -1); // 음수는 0
    expect(tints(bloom)).toEqual([1, 1, 1, 0, 0]);
  });
  it('실제 UnrealBloomPass: 첫 렌더 전 부른 값이 render가 쓰는 bloomTintColors에 들어감(Codex 2b6d465 지적 1)', () => {
    const bloom = new UnrealBloomPass(new Vector2(64, 64), 1, 0.6, 0.8);
    setBloomMode(bloom, 'full');
    expect(bloom.bloomTintColors.map((t) => t.x)).toEqual([1, 1, 1, 0, 0]);
    bloom.compositeMaterial.uniforms.bloomTintColors.value = null; // 렌더 전 uniform이 비어 있는 경우
    setBloomMode(bloom, 'full', 0.5);
    bloom.compositeMaterial.uniforms.bloomTintColors.value = bloom.bloomTintColors; // render()가 하는 일(three UnrealBloomPass.render)
    expect(bloom.compositeMaterial.uniforms.bloomTintColors.value.map((t) => t.x)).toEqual([1, 1, 1, 0.5, 0.5]);
  });
  it('lite → full: 원래 크기·5단계·번짐 세기로 돌아옴(두 번 바꿔도 반의 반이 되지 않음)', () => {
    const sizes = [];
    const bloom = fakeBloom(sizes);
    setBloomMode(bloom, 'lite');
    setBloomMode(bloom, 'lite');
    bloom.setSize(1000, 600);
    setBloomMode(bloom, 'full');
    bloom.setSize(1000, 600);
    expect(sizes).toEqual([[500, 300], [1000, 600]]);
    expect(bloom.nMips).toBe(3); // #312 ⑫ 큰 번짐 배율 0이면 끈 두 단계는 계산하지 않음
    setBloomMode(bloom, 'full', 0.5);
    expect(bloom.nMips).toBe(5); // 큰 번짐을 켜면(조정 패널) 원래 5단계
    expect(bloom.compositeMaterial.uniforms.bloomFactors.value).toEqual(FACTORS);
  });
  it('off는 끄기만, 다시 lite·full로 켜짐', () => {
    const bloom = fakeBloom([]);
    setBloomMode(bloom, 'off');
    expect(bloom.enabled).toBe(false);
    setBloomMode(bloom, 'lite');
    expect(bloom.enabled).toBe(true);
    setBloomMode(bloom, 'full');
    expect(bloom.enabled).toBe(true);
    expect(bloom.nMips).toBe(3);
  });
});

describe('#312 ⑫ 해가 보여도 화면 전체가 하얘지지 않게(중간·높음)', () => {
  const NOT_LOW = ['full', 'ultra'];
  it('중간·높음: 해 부근에 Inf·NaN·아주 밝은 픽셀이 있어도 먼 화면이 받는 큰 번짐은 0', () => {
    for (const q of NOT_LOW) {
      for (const source of [Infinity, NaN, 1e6, 5]) {
        expect(wideBloomAt({ mode: PRESETS[q].bloom, source })).toBe(0);
      }
    }
  });
  it('예전 방식(끈 단계도 계산·입력 그대로)이면 Inf·NaN이 화면 전체로(NaN) — 고친 이유', () => {
    const old = ({ source }) => {
      let sum = 0;
      for (const f of [0.4, 0.2]) sum += (f + (1.2 - 2 * f) * 0.6) * 0 * source; // 5단계 모두 계산, 3·4단계 색 배율 0
      return sum;
    };
    expect(old({ source: Infinity })).toBeNaN();
    expect(old({ source: NaN })).toBeNaN();
  });
  it('낮음은 그대로: 3단계, 큰 번짐 0', () => {
    expect(bloomMipsFor(PRESETS.b.bloom)).toBe(3);
    expect(wideBloomAt({ mode: 'lite', source: Infinity })).toBe(0);
  });
  it('중간·높음도 계산 단계 3(끈 두 단계 없음), 큰 번짐을 켜면 상한 안의 유한한 값', () => {
    for (const q of NOT_LOW) expect(bloomMipsFor(PRESETS[q].bloom)).toBe(3);
    const v = wideBloomAt({ mode: 'full', wide: 0.5, source: Infinity });
    expect(Number.isFinite(v)).toBe(true);
    expect(v).toBeLessThanOrEqual(BLOOM_CLAMP * 2);
  });
  it('번짐 입력 상한은 해의 평소 최대 밝기보다 큼(평소 모습 그대로), NaN은 0', () => {
    expect(BLOOM_CLAMP).toBeGreaterThan(5 + 2.1);
    expect(bloomSafe(3)).toBe(3);
    expect(bloomSafe(Infinity)).toBe(BLOOM_CLAMP);
    expect(bloomSafe(NaN)).toBe(0);
    expect(bloomSafe(-1)).toBe(0);
  });
  it('실제 UnrealBloomPass: 밝은 곳 뽑기 셰이더에 NaN·상한 처리가 한 번만 들어가고, 화질을 오가도 그대로', () => {
    const bloom = new UnrealBloomPass(new Vector2(64, 64), 1, 0.6, 1);
    setBloomMode(bloom, 'full');
    setBloomMode(bloom, 'lite');
    setBloomMode(bloom, 'full');
    const fs = bloom.materialHighPassFilter.fragmentShader;
    expect(fs.match(/BLOOM_SAFE/g)).toHaveLength(1);
    expect(fs).toContain(BLOOM_SAFE_GLSL);
    expect(fs.indexOf(BLOOM_NAN_GLSL)).toBeLessThan(fs.indexOf('void main()')); // 함수는 main 앞에
    expect(fs.match(/float bloomNanTo0/g)).toHaveLength(1);
    expect(bloom.nMips).toBe(3);
  });
});

// Codex 1/2(높음): 셰이더 글자를 실제로 JS로 옮겨 돌려 봄 — NaN이 남지 않는지, NaN을 없앤 뒤에 자르는지
describe('#312 ⑫ 블룸 셰이더 NaN·Inf 처리(셰이더 글을 그대로 실행)', () => {
  const f32 = new Float32Array(1);
  const u32 = new Uint32Array(f32.buffer);
  const floatBitsToUint = (x) => { f32[0] = x; return u32[0]; };
  /** GLSL 몇 줄 → JS: 타입·u 접미사 지우기, clamp(hp.rgb, a, b)는 성분마다 */
  const toJs = (glsl) => glsl
    .replace(/\/\/[^\n]*/g, '')
    .replace(/float (\w+)\( float x \) \{/, 'function $1(x) {')
    .replace(/\buint b\b/g, 'let b')
    .replace(/(0x[0-9a-f]+|\b0)u\b/g, '$1')
    .replace(/vec4 hp = mix\( outputColor, texel, alpha \);/, '')
    .replace(/hp\.rgb = clamp\( hp\.rgb, ([\d.]+), ([\d.]+) \);/, "for (const c of ['r', 'g', 'b']) hp[c] = Math.min($2, Math.max($1, hp[c]));")
    .replace(/gl_FragColor = hp;/, 'return hp;');
  const run = (rgb) => {
    const fn = new Function('floatBitsToUint', 'hp', `${toJs(BLOOM_NAN_GLSL)}\n${toJs(BLOOM_SAFE_GLSL)}`); // eslint-disable-line no-new-func
    return fn(floatBitsToUint, { r: rgb[0], g: rgb[1], b: rgb[2] });
  };
  it('NaN 성분은 0, Inf는 상한, 평소 값은 그대로', () => {
    expect(run([NaN, 3, Infinity])).toEqual({ r: 0, g: 3, b: BLOOM_CLAMP });
    expect(run([NaN, NaN, NaN])).toEqual({ r: 0, g: 0, b: 0 });
    expect(run([-Infinity, 0.5, 7.1])).toEqual({ r: 0, g: 0.5, b: 7.1 });
  });
  it('NaN 판정은 비트로(지수 모두 1 + 가수 ≠ 0): Inf는 NaN이 아님', () => {
    expect(floatBitsToUint(Infinity)).toBe(0x7f800000);
    expect(run([Infinity, Infinity, Infinity])).toEqual({ r: BLOOM_CLAMP, g: BLOOM_CLAMP, b: BLOOM_CLAMP });
  });
  it('NaN을 먼저 없앤 뒤 자름(순서)', () => {
    expect(BLOOM_SAFE_GLSL.indexOf('bloomNanTo0')).toBeLessThan(BLOOM_SAFE_GLSL.indexOf('clamp('));
  });
  it('예전 셰이더(실수형 mix)는 NaN이 남았음 — 고친 이유', () => {
    const oldMix = (x) => 0 * (1 - Number(x === x)) + x * Number(x === x); // mix(0, x, float(equal(x, x)))
    expect(oldMix(NaN)).toBeNaN();
  });
});

// #167 후속(사람 요청 11/21): 설정에서 화질을 고르면 바로 — 가벼운 항목은 즉시, 무거운 항목은 뒤에서 받아 크로스페이드
describe('실행 중 화질 바꾸기', () => {
  it('항목 나눔: 가벼운 것과 무거운 것이 겹치지 않고, 묶음의 화질 항목을 모두 덮음', () => {
    const all = [...LIVE_KEYS.light, ...LIVE_KEYS.heavy];
    expect(new Set(all).size).toBe(all.length);
    expect(LIVE_KEYS.heavy).toEqual(['terrain', 'milkyFace', 'earthFull']);
    expect(new Set(all)).toEqual(new Set(Object.keys(PRESETS.full).filter((k) => k !== 'name')));
  });
  it('b → full: 가벼운 것(MSAA·블룸·헬멧 한 패스·바이저·일러스트)과 무거운 것(지형) — 은하수·지구는 b와 full이 같아 그대로', () => {
    expect(qualityChanges(PRESETS.b, PRESETS.full)).toEqual({
      light: ['aa', 'dprCap', 'bloom', 'helmetMerge', 'visorEvery', 'illust'], // fix/perf-b: b만 픽셀 비율 상한 1
      heavy: ['terrain'],
    });
  });
  it('b → a: 픽셀 배율만 가볍게, 은하수·지구 4d가 무겁게', () => {
    expect(qualityChanges(PRESETS.b, PRESETS.a)).toEqual({ light: ['pixelScale', 'dprCap'], heavy: ['milkyFace', 'earthFull'] });
  });
  it('같은 묶음이면 바뀌는 것 없음', () => {
    expect(qualityChanges(PRESETS.a, presetFor('a'))).toEqual({ light: [], heavy: [] });
  });
  it('presetFor: 설정에서 고른 묶음 그대로(주소 덮어쓰기 없음), 이상한 값은 기본 b', () => {
    expect(presetFor('full')).toMatchObject({ ...PRESETS.full, label: 'full', fromQuery: false });
    expect(presetFor('super').name).toBe('b');
    expect(presetFor('__proto__').name).toBe('b');
  });
  it('크로스페이드: 1~2초 안에 0 → 1, 끝은 정확히 1에서 멈춤, 멈춘 탭(dt 음수)에도 뒤로 가지 않음', () => {
    expect(SWAP_FADE_SEC).toBeGreaterThanOrEqual(1);
    expect(SWAP_FADE_SEC).toBeLessThanOrEqual(2);
    let t = 0;
    let frames = 0;
    while (t < 1) { t = fadeStep(t, 1 / 30); frames++; }
    expect(t).toBe(1);
    expect(frames).toBeGreaterThanOrEqual(SWAP_FADE_SEC * 30); // 30fps에서 45프레임(부동소수 끝 한 프레임 여유)
    expect(frames).toBeLessThanOrEqual(SWAP_FADE_SEC * 30 + 1);
    expect(fadeStep(0.4, 1 / 30)).toBeCloseTo(0.4 + 1 / (30 * SWAP_FADE_SEC), 12);
    expect(fadeStep(1, 5)).toBe(1);
    expect(fadeStep(0.3, -1)).toBe(0.3);
  });
});

// Q108(#167): 주소 옵션 없이 열면 b, 설정 '화질'(저화질 a / 기본 b / 고화질 full)에서 고른 값을 기억, 주소 ?preset=가 우선
describe('기본 화질과 설정 화질 (Q108)', () => {
  const mem = (init = {}) => {
    const m = new Map(Object.entries(init));
    return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), m };
  };
  it('주소 옵션도 저장값도 없으면 b', () => {
    expect(presetFromQuery('')).toMatchObject({ name: 'b', label: 'b', fromQuery: false });
    expect(presetFromQuery('', loadQuality(mem()))).toMatchObject({ name: 'b' });
  });
  it.each(['b', 'full', 'ultra'])('저장된 화질 %s로 시작', (q) => {
    expect(presetFromQuery('?bench=1', q)).toMatchObject({ name: q, fromQuery: false });
  });
  it('숨긴 측정용 a는 주소 ?preset=a로만: 예전에 저장된 a는 기본 b로 시작하고 다시 저장하지 않음(Codex 4932382 지적 1)', () => {
    const s = mem({ [QUALITY.key]: 'a' });
    expect(loadQuality(s)).toBe('b');
    expect(presetFromQuery('', loadQuality(s))).toMatchObject({ name: 'b', fromQuery: false });
    expect(presetFromQuery('', 'a')).toMatchObject({ name: 'b', fromQuery: false });
    expect(presetFromQuery('?preset=a', loadQuality(s))).toMatchObject({ name: 'a', fromQuery: true });
    saveQuality(s, 'a');
    expect(s.m.get(QUALITY.key)).toBe('a'); // 그대로(새로 쓰지 않음)
    const fresh = mem();
    saveQuality(fresh, 'a');
    expect(fresh.m.has(QUALITY.key)).toBe(false);
    expect(QUALITY.choices).toEqual(['b', 'full', 'ultra']);
  });
  it('주소 ?preset=가 저장값보다 우선', () => {
    expect(presetFromQuery('?preset=a', 'full')).toMatchObject({ name: 'a', fromQuery: true });
    expect(presetFromQuery('?preset=full', 'a')).toMatchObject({ name: 'full', fromQuery: true });
  });
  it('이상한 저장값·주소 값은 무시(객체 기본 이름 포함) → 기본 b', () => {
    expect(presetFromQuery('', 'super').name).toBe('b');
    expect(presetFromQuery('?preset=toString', 'full')).toMatchObject({ name: 'full', fromQuery: false });
    expect(presetFromQuery('?preset=__proto__').name).toBe('b');
  });
  it('저장·읽기: 셋 중 하나만 저장, 저장소가 없거나 오류면 b', () => {
    const s = mem();
    saveQuality(s, 'full');
    expect(loadQuality(s)).toBe('full');
    saveQuality(s, 'ultra');
    expect(loadQuality(s)).toBe('ultra');
    saveQuality(s, 'super');
    expect(loadQuality(s)).toBe('ultra'); // 이상한 값은 저장하지 않음
    expect(loadQuality(mem({ [QUALITY.key]: 'x' }))).toBe('b');
    expect(loadQuality(undefined)).toBe('b');
    const throwing = { getItem: () => { throw new Error('막힘'); }, setItem: () => { throw new Error('막힘'); } };
    expect(loadQuality(throwing)).toBe('b');
    expect(() => saveQuality(throwing, 'a')).not.toThrow();
  });
  it('"다음 접속부터" 안내는 없앰(고르면 바로 바뀜, #167 후속)', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).not.toContain('quality-note');
    expect(html).not.toContain('다음 접속부터');
  });
  it('설정 화면의 "화질"은 세 단계 — 낮음 b(처음 선택)·중간 full·높음 ultra(이름 사람 11/23 #274), 저화질 a는 숨김(측정용, 결정 018·#247)', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const sel = html.match(/<select id="quality">([\s\S]*?)<\/select>/)[1];
    const opts = [...sel.matchAll(/<option value="(\w+)"( hidden)?( selected)?>([^<]+)</g)].map((m) => ({ v: m[1], hidden: !!m[2], sel: !!m[3], text: m[4] }));
    expect(opts.map((o) => o.v).sort()).toEqual([...QUALITY.choices, ...QUALITY.queryOnly].sort()); // 주소로 고른 값도 칸에 보이게 a도 남김(숨김)
    expect(opts.filter((o) => o.hidden).map((o) => o.v)).toEqual(QUALITY.queryOnly);
    expect(opts.filter((o) => !o.hidden).map((o) => [o.v, o.text])).toEqual([['b', '낮음 (기본)'], ['full', '중간'], ['ultra', '높음 (고사양 PC)']]);
    expect(opts.find((o) => o.sel).v).toBe(QUALITY.fallback);
  });
});
import { PRESETS as P_, dprFor as dprFor_ } from './demo-preset.js';
describe('fix/perf-b 픽셀 비율 상한(#170)', () => {
  it('화질 b는 기기 픽셀 비율 1.25여도 1.0으로 그림, a·full은 그대로', () => {
    expect(dprFor_(1.25, P_.b)).toBe(1);
    expect(dprFor_(1.25, P_.a)).toBeCloseTo(1.25 * 0.85, 12);
    expect(dprFor_(1.25, P_.full)).toBe(1.25);
    expect(dprFor_(0.8, P_.b)).toBe(0.8); // 상한보다 작으면 그대로
    expect(dprFor_(3, P_.full)).toBe(2); // full은 예전처럼 2까지
    expect(dprFor_(undefined, P_.b)).toBe(1);
  });
});
describe('#247 초고화질(결정 018, 고사양 PC용)', () => {
  it('원본과 같되 픽셀 배율 ULTRA_SCALE·MSAA 8표본', () => {
    const u = presetFromQuery('?preset=ultra');
    const { name: _n, pixelScale: _p, msaa: _m, ...rest } = PRESETS.full;
    expect(u).toMatchObject({ ...rest, name: 'ultra', pixelScale: ULTRA_SCALE, msaa: 8, label: 'ultra' });
    expect(ULTRA_SCALE).toBeGreaterThan(1);
    expect(msaaSamples(u)).toBe(8);
    expect(msaaSamples(PRESETS.full)).toBe(4); // 원본은 그대로
  });
  it('그릴 픽셀 비율: 기기 비율 × 1.5, 고해상도 화면은 RATIO_MAX에서 멈춤 — 다른 화질은 그대로', () => {
    expect(dprFor_(1, P_.ultra)).toBe(1.5);
    expect(dprFor_(1.25, P_.ultra)).toBeCloseTo(1.875, 12);
    expect(dprFor_(2, P_.ultra)).toBe(RATIO_MAX); // 2 × 1.5 = 3 → 2.5
    expect(RATIO_MAX).toBeGreaterThanOrEqual(2); // 원본(최대 2)은 상한에 안 걸림
    expect(dprFor_(3, P_.full)).toBe(2);
  });
  it('?ultrascale=1~2는 초고화질에서만 배율을 바꿈, 범위 밖·숫자 아님·다른 화질은 무시', () => {
    expect(presetFromQuery('?preset=ultra&ultrascale=2').pixelScale).toBe(2);
    expect(presetFromQuery('?preset=ultra&ultrascale=1').pixelScale).toBe(1);
    expect(presetFromQuery('?preset=ultra&ultrascale=1.25').label).toBe('ultra(pixelScale=1.25)');
    for (const v of ['0.9', '2.1', 'x', '']) expect(presetFromQuery(`?preset=ultra&ultrascale=${v}`).pixelScale).toBe(ULTRA_SCALE);
    expect(presetFromQuery('?preset=full&ultrascale=2').pixelScale).toBe(1);
    expect(presetFromQuery('', 'ultra').pixelScale).toBe(ULTRA_SCALE); // 설정에서 고른 것도 초고화질
  });
  it('실행 중 바꾸기: 원본 ↔ 초고화질은 가벼운 항목(픽셀 배율·MSAA 표본)만 — 다시 받는 것 없음', () => {
    expect(qualityChanges(PRESETS.full, PRESETS.ultra)).toEqual({ light: ['msaa', 'pixelScale'], heavy: [] });
    expect(presetFor('ultra')).toMatchObject({ name: 'ultra', fromQuery: false });
  });
});
