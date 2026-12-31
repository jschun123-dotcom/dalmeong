// #158(Q98) 고요의 바다: 잔잔이면 거울 수면 + 느린 파문(파도 띠 없음 → 가볍게), 활동·폭풍만 파도.
// 소리: 잔잔해도 물가 찰랑임은 남김(바다멍), 시안 ?calmsound=1|2. 기대값은 규칙에서 계산.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BREAKER_MIN_SWELL, CALM_MIX, CALM_SOUNDS, RINGS, breakerVisible, calmMix, calmSoundFromQuery, lapEnvelope, ringCenter, ringState,
} from './calm-sea.js';
import { MOOD_PARAMS, moodParams } from './sea-mood.js';

describe('느린 파문', () => {
  it('곳마다 period/count초씩 엇갈려 시작, 시작은 0에서 서서히(갑자기 생기지 않음), 다음 차례 전에 0', () => {
    for (let k = 0; k < RINGS.count; k++) {
      const t0 = (1 - k / RINGS.count) * RINGS.period; // k번째의 다음 차례 시작
      const st = ringState(k, t0 + 1e-6);
      expect(st.age).toBeCloseTo(0, 4);
      expect(st.a).toBeLessThan(0.01);
      expect(ringState(k, t0 - 1e-6).a).toBeLessThan(0.01);
      expect(ringState(k, t0 + 0.8).a).toBeCloseTo(Math.exp(-0.8 / RINGS.fade), 6);
    }
  });
  it('반지름 = 빠르기 × 나이(느긋하게: 14초에 약 7.7 m)', () => {
    const st = ringState(0, 5);
    expect(st.r).toBeCloseTo(RINGS.speed * 5, 9);
    expect(RINGS.speed * RINGS.period).toBeLessThan(10);
  });
  it('자리는 언덕에서 보이는 물가 가까운 물 위(바다 쪽 4~45 m, 해안 따라 ±35 m), 차례마다 바뀜', () => {
    const seen = new Set();
    for (let i = 0; i < 50; i++) {
      for (let k = 0; k < RINGS.count; k++) {
        const c = ringCenter(k, i);
        expect(c.d).toBeGreaterThanOrEqual(RINGS.shoreMin);
        expect(c.d).toBeLessThanOrEqual(RINGS.shoreMax);
        expect(Math.abs(c.s)).toBeLessThanOrEqual(RINGS.alongMax);
        seen.add(Math.round(c.d));
      }
    }
    expect(seen.size).toBeGreaterThan(10);
  });
  it('셰이더가 같은 숫자를 씀(sea.js ringSlope)', () => {
    const src = readFileSync(new URL('./sea.js', import.meta.url), 'utf8');
    expect(src).toContain('uniform float uRings;');
    expect(src).toMatch(/for \(int k = 0; k < \$\{RINGS\.count\}; k\+\+\)/);
    expect(src).toContain('mod(i, 97.0) * 7.13 + float(k) * 3.71');
    expect(src).toContain('if (uRings > 0.001) slope += ringSlope(p, t) * uRings;');
  });
});

describe('잔잔 ↔ 파도', () => {
  it('너울 0이면 파도 띠(부서짐 메시)를 그리지 않음. 잔잔(#202 ⑤ 작은 너울)·활동·폭풍은 파도 띠', () => {
    expect(breakerVisible(MOOD_PARAMS.calm.swell)).toBe(true); // #202 ⑤: 잔잔해도 작은 파도
    expect(breakerVisible(0)).toBe(false);
    expect(breakerVisible(MOOD_PARAMS.active.swell)).toBe(true);
    expect(breakerVisible(MOOD_PARAMS.storm.swell)).toBe(true);
  });
  it('단계 전환은 지금처럼 천천히: 잔잔→활동 사이 너울·파문이 이어지게 바뀜(한 번에 0.05 넘게 튀지 않음)', () => {
    let prev = moodParams(0);
    for (let l = 0.01; l <= 1.0001; l += 0.01) {
      const p = moodParams(l);
      expect(Math.abs(p.swell - prev.swell)).toBeLessThan(0.05);
      expect(Math.abs(p.rings - prev.rings)).toBeLessThan(0.05);
      prev = p;
    }
  });
  it('파도 띠는 너울이 아주 조금이라도 생기면 다시 그림(전환 중 사라졌다 튀지 않게)', () => {
    expect(breakerVisible(BREAKER_MIN_SWELL)).toBe(false);
    expect(breakerVisible(BREAKER_MIN_SWELL * 1.5)).toBe(true);
  });
  it('거울 바다에서는 부서짐 거품 없음, 물가 거품은 얇은 선만(sea.js)', () => {
    const src = readFileSync(new URL('./sea.js', import.meta.url), 'utf8');
    expect(src).toContain('float surfK = smoothstep(0.0, 0.5, uSwellScale);');
    expect(src).toContain('crest *= surfK;');
    expect(src).toContain('shoreFoam *= 0.3 + 0.7 * surfK;');
  });
});

describe('잔잔 소리(바다멍)', () => {
  it('시안은 ?calmsound=1|2, 그 밖은 1', () => {
    expect(calmSoundFromQuery('?calmsound=2')).toBe(2);
    expect(calmSoundFromQuery('?calmsound=1')).toBe(1);
    expect(calmSoundFromQuery('?calmsound=3')).toBe(1);
    expect(calmSoundFromQuery('')).toBe(1);
    expect(Object.keys(CALM_SOUNDS)).toEqual(['1', '2']);
  });
  it('잔잔(surf 0)이면 파도 소리 0·찰랑은 작게(#202), 파도가 다 생겨도 찰랑은 조금 남음', () => {
    expect(calmMix(0)).toEqual({ surf: 0, lap: CALM_MIX.lapCalm }); // 파도 세기 0이면 파도 소리 0, 찰랑도 작게
    expect(CALM_MIX.lapCalm).toBeLessThanOrEqual(MOOD_PARAMS.calm.ripple); // 화면 잔물결(0.3)보다 크게 들리지 않음
    expect(calmMix(1).lap).toBeCloseTo(CALM_MIX.lapAtSurf, 12);
    expect(calmMix(1).surf).toBe(1);
    expect(calmMix(NaN)).toEqual({ surf: 0, lap: CALM_MIX.lapCalm });
  });
  it.each([1, 2])('시안 %i: 찰랑은 lapEverySec 간격 근처로 되풀이되고(0~1), 잦아들었다 다시 커짐', (v) => {
    const [lo, hi] = CALM_SOUNDS[v].lapEverySec;
    const xs = [];
    for (let t = 0; t < 120; t += 0.02) xs.push(lapEnvelope(t, v));
    expect(Math.max(...xs)).toBeLessThanOrEqual(1);
    expect(Math.min(...xs)).toBeGreaterThanOrEqual(0);
    // 찰랑 시작(세기가 0.5를 위로 넘는 순간) 사이 간격
    const starts = [];
    for (let i = 1; i < xs.length; i++) if (xs[i - 1] < 0.5 && xs[i] >= 0.5) starts.push(i * 0.02);
    const gaps = starts.slice(1).map((s, i) => s - starts[i]);
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    expect(mean).toBeGreaterThan(lo * 0.8);
    expect(mean).toBeLessThan(hi * 1.2);
    expect(new Set(gaps.map((g) => g.toFixed(1))).size).toBeGreaterThan(2); // 같은 박자로만 들리지 않게
  });
  it('시안 2는 찰랑이 더 드물고 낮게 깔린 속삭임이 더 큼', () => {
    expect(CALM_SOUNDS[2].lapEverySec[0]).toBeGreaterThan(CALM_SOUNDS[1].lapEverySec[1]);
    expect(CALM_SOUNDS[2].murmur).toBeGreaterThan(CALM_SOUNDS[1].murmur);
  });
});
