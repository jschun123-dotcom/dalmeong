// #113 계약 테스트: 예보 → 바다 분위기 단계(계약 12절 경계), 주소 옵션, 천천히 바뀌기, 셰이더가 같은 배율을 씀.
import { describe, expect, it } from 'vitest';
import {
  MOOD_PARAMS,
  MOODS,
  STEP_SEC,
  createMoodState,
  moodFromForecast,
  moodFromKp,
  moodParams,
  seaOverride,
  SEA_VIEWS,
  loadSeaView,
  saveSeaView,
  seaFixedFrom,
  stepLevel,
} from './sea-mood.js';
import { fakeForecast } from './forecast.js';
import { SET_GLSL, SURF_GLSL } from './surf-shader.js';

describe('예보 단계 경계(계약 12절 표와 같음)', () => {
  it('kp 3.99 / 4.00 / 4.99 / 5.00 → 잔잔 / 활동 / 활동 / 폭풍', () => {
    expect([3.99, 4.0, 4.99, 5.0].map(moodFromKp)).toEqual(['calm', 'active', 'active', 'storm']);
  });
  it('kp 0 / 9 → 잔잔 / 폭풍', () => {
    expect(moodFromKp(0)).toBe('calm');
    expect(moodFromKp(9)).toBe('storm');
  });
  it('정상 응답(ok)의 kp를 씀', () => {
    expect(moodFromForecast(fakeForecast({ status: 'ok', kp: 4.33 }))).toBe('active');
    expect(moodFromForecast(fakeForecast({ status: 'ok', kp: 6.0 }))).toBe('storm');
  });
  it('status: expired + 이전 예보 kp 5.33 → 폭풍 (issuing·input_missing도 같음)', () => {
    for (const status of ['expired', 'issuing', 'input_missing']) {
      expect(moodFromForecast(fakeForecast({ status, kp: 5.33 }))).toBe('storm');
    }
  });
  it('no_model, forecast: null, 응답 없음, kp 숫자 아님 → 잔잔', () => {
    expect(moodFromForecast(fakeForecast({ status: 'no_model', kp: 8 }))).toBe('calm');
    expect(moodFromForecast(fakeForecast({ status: 'expired', kp: 8, withForecast: false }))).toBe('calm');
    expect(moodFromForecast(null)).toBe('calm');
    const bad = fakeForecast({ status: 'ok', kp: 6 });
    for (const kp of ['6', null, true, Number.NaN, Infinity]) {
      expect(moodFromForecast({ ...bad, forecast: { ...bad.forecast, kp } })).toBe('calm');
    }
  });
  it('형식 오류(모르는 status, 배열, 숫자) → 잔잔', () => {
    const ok = fakeForecast({ status: 'ok', kp: 6 });
    expect(moodFromForecast({ ...ok, status: 'storm' })).toBe('calm');
    expect(moodFromForecast([ok])).toBe('calm');
    expect(moodFromForecast(5)).toBe('calm');
    expect(moodFromForecast({ ...ok, forecast: [6] })).toBe('calm');
  });
});

describe('주소 옵션 ?sea=calm|active|storm', () => {
  it('세 값만 받음', () => {
    expect(seaOverride('?sea=calm')).toBe('calm');
    expect(seaOverride('?demo&sea=active')).toBe('active');
    expect(seaOverride('?sea=storm')).toBe('storm');
  });
  it('없거나 다른 값이면 null(예보를 따름)', () => {
    expect(seaOverride('')).toBeNull();
    expect(seaOverride('?sea=STORM')).toBeNull();
    expect(seaOverride('?sea=')).toBeNull();
    expect(seaOverride(undefined)).toBeNull();
  });
});

describe('단계 전환은 몇 분에 걸쳐 천천히', () => {
  it('한 단계는 STEP_SEC(180초 = 3분)에 걸쳐 일정하게 옮김', () => {
    expect(STEP_SEC).toBeGreaterThanOrEqual(120);
    expect(stepLevel(0, 1, STEP_SEC / 2)).toBeCloseTo(0.5, 12);
    expect(stepLevel(0, 1, STEP_SEC)).toBe(1);
    expect(stepLevel(2, 0, STEP_SEC)).toBe(1); // 내려갈 때도 같은 속도
  });
  it('넘치지 않음, 거꾸로 가지 않음', () => {
    expect(stepLevel(0.99, 1, 10)).toBe(1);
    expect(stepLevel(1, 1, 10)).toBe(1);
    expect(stepLevel(0.5, 1, -5)).toBe(0.5);
  });
  it('잔잔 → 폭풍을 1/30초 프레임으로: 첫 프레임 변화는 아주 작고, 6분 뒤 도착', () => {
    const s = createMoodState();
    s.setTarget('calm');
    const p0 = s.step(1 / 30);
    s.setTarget('storm');
    const p1 = s.step(1 / 30);
    expect(Math.abs(p1.swell - p0.swell)).toBeLessThan(1e-4);
    let maxJump = 0;
    let prev = p1;
    for (let i = 0; i < 2 * STEP_SEC * 30; i++) {
      const p = s.step(1 / 30);
      maxJump = Math.max(maxJump, Math.abs(p.swell - prev.swell), Math.abs(p.glow - prev.glow));
      prev = p;
    }
    expect(prev).toEqual(MOOD_PARAMS.storm);
    expect(maxJump).toBeLessThan(0.002); // 한 프레임에 0.2% 넘게 변하지 않음
  });
  it('처음 정해진 목표는 바로(페이지를 열 때 ?sea=storm이면 처음부터 폭풍)', () => {
    const s = createMoodState();
    s.setTarget('storm');
    expect(s.step(1 / 30)).toEqual(MOOD_PARAMS.storm);
  });
  it('모르는 단계는 잔잔', () => {
    const s = createMoodState();
    s.setTarget('hurricane');
    expect(s.target).toBe('calm');
  });
});

describe('단계별 연출 값', () => {
  it('정수 level은 표 값 그대로, 활동은 #56에서 확인한 바다(모두 1, 초록 0)', () => {
    MOODS.forEach((m, i) => expect(moodParams(i)).toEqual(MOOD_PARAMS[m]));
    expect(MOOD_PARAMS.active).toMatchObject({ swell: 1, ripple: 1, glow: 0 });
  });
  it('잔잔 < 활동 < 폭풍 (너울·잔물결·소리 깊이), 초록 일렁임은 폭풍만', () => {
    for (const k of ['swell', 'ripple', 'depth']) {
      expect(MOOD_PARAMS.calm[k]).toBeLessThan(MOOD_PARAMS.active[k]);
      expect(MOOD_PARAMS.active[k]).toBeLessThan(MOOD_PARAMS.storm[k]);
    }
    expect(MOOD_PARAMS.calm.glow).toBe(0);
    expect(MOOD_PARAMS.storm.glow).toBeGreaterThan(0);
  });
  it('활동·폭풍의 너울 변화 폭은 작게(결정 014): 0.7 ~ 1.3 안 — #202 ⑤: 잔잔도 너울(0보다 크고 활동보다 작게 — #274 사람 11/23에 절반 아래를 바꿈), 소리도 작게', () => {
    expect(MOOD_PARAMS.calm.swell).toBeGreaterThan(0);
    expect(MOOD_PARAMS.calm.swell).toBeLessThan(MOOD_PARAMS.active.swell);
    expect(MOOD_PARAMS.calm.surf).toBeGreaterThan(0);
    expect(MOOD_PARAMS.calm.surf).toBeLessThan(MOOD_PARAMS.active.surf / 2);
    expect(MOOD_PARAMS.storm.swell).toBe(1.3); // 결정 014 한계까지 — 센 단계에서 더 크게 부서짐
    expect(MOOD_PARAMS.active).toMatchObject({ rings: 0, surf: 1 });
    expect(MOOD_PARAMS.storm).toMatchObject({ rings: 0, surf: 1 });
    for (const m of ['active', 'storm']) {
      expect(MOOD_PARAMS[m].swell).toBeGreaterThanOrEqual(0.7);
      expect(MOOD_PARAMS[m].swell).toBeLessThanOrEqual(1.3);
    }
  });
  it('단계 사이는 두 값 사이, level 범위 밖은 끝 값', () => {
    const mid = moodParams(1.5);
    expect(mid.swell).toBeGreaterThan(MOOD_PARAMS.active.swell);
    expect(mid.swell).toBeLessThan(MOOD_PARAMS.storm.swell);
    expect(moodParams(-1)).toEqual(MOOD_PARAMS.calm);
    expect(moodParams(5)).toEqual(MOOD_PARAMS.storm);
  });
});

describe('셰이더도 같은 배율', () => {
  it('세트 세기(setStrength)에 uSwellScale을 곱함 → 수면·스워시·부서짐 띠가 함께 변함', () => {
    expect(SET_GLSL).toContain('uniform float uSwellScale;');
    expect(SET_GLSL).toMatch(/\) \* uSwellScale;/);
    expect(SURF_GLSL.startsWith(SET_GLSL)).toBe(true);
  });
});

describe('#202 ⑤ 설정 우주 날씨 보기', () => {
  const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
  it('고를 수 있는 값은 실제(예보)·잔잔·활동·폭풍, 저장 없거나 이상하면 실제', () => {
    expect(SEA_VIEWS).toEqual(['live', 'calm', 'active', 'storm']);
    const s = mem();
    expect(loadSeaView(s)).toBe('live');
    saveSeaView(s, 'storm');
    expect(loadSeaView(s)).toBe('storm');
    saveSeaView(s, 'hurricane'); // 모르는 값은 저장 안 함
    expect(loadSeaView(s)).toBe('storm');
    expect(loadSeaView({ getItem: () => { throw new Error('x'); } })).toBe('live');
  });
  it('설정의 단계는 ?sea=와 같은 단계로 고정, 실제면 고정 없음, 주소 옵션이 있으면 그것이 먼저', () => {
    expect(seaFixedFrom('', 'active')).toEqual({ mood: 'active', from: 'setting' });
    expect(seaFixedFrom('', 'live')).toEqual({ mood: null, from: null });
    expect(seaFixedFrom('?sea=calm', 'storm')).toEqual({ mood: 'calm', from: 'url' });
    expect(seaFixedFrom('?sea=calm', 'storm').mood).toBe(seaOverride('?sea=calm'));
  });
});
describe('잔잔해도 파도가 보이게(사람 11/23 #274)', () => {
  it('잔잔 너울은 예전 작은 너울(0.35)보다 크고, 단계 차이 잔잔 < 활동 < 폭풍은 유지', () => {
    expect(MOOD_PARAMS.calm.swell).toBeGreaterThan(0.35);
    expect(MOOD_PARAMS.calm.swell).toBeLessThan(MOOD_PARAMS.active.swell);
    expect(MOOD_PARAMS.active.swell).toBeLessThan(MOOD_PARAMS.storm.swell);
  });
});
