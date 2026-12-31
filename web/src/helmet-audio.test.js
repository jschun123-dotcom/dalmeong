import { describe, expect, it } from 'vitest';
import {
  HELMET, breathCurve, breathGain, breathLevel, helmetImpulse, nextSharedBreathStart, rememberSettings, saveBreathEnabled, startSettings,
} from './helmet-audio.js';

const energy = (a, from, to) => {
  let s = 0;
  for (let i = from; i < to; i++) s += a[i] * a[i];
  return s;
};

describe('가까운 잔향(헬멧 안)', () => {
  const sr = 48000;
  const ir = helmetImpulse(sr);
  it('길이 = 잔향 시간 × 샘플레이트, 짧다(0.5초 미만)', () => {
    expect(ir.left.length).toBe(Math.round(sr * HELMET.reverbSec));
    expect(HELMET.reverbSec).toBeLessThan(0.5);
  });
  it('첫 샘플 0(직접음은 따로), 값은 모두 유한하고 |x| ≤ 1', () => {
    expect(ir.left[0]).toBe(0);
    for (const a of [ir.left, ir.right]) for (const v of a) expect(Math.abs(v)).toBeLessThanOrEqual(1);
  });
  it('끝 10%의 에너지는 처음 10%의 1/1000 아래(−30 dB 이상 줄어듦)', () => {
    const n = ir.left.length;
    const k = Math.round(n / 10);
    expect(energy(ir.left, n - k, n)).toBeLessThan(energy(ir.left, 0, k) / 1000);
  });
  it('같은 시드는 같은 응답, 왼쪽·오른쪽은 다름(넓게)', () => {
    expect(helmetImpulse(sr).left).toEqual(ir.left);
    expect(ir.right).not.toEqual(ir.left);
  });
});

describe('숨소리 곡선', () => {
  const P = HELMET.breath.periodSec;
  it('주기는 10초(분당 6회, 결정 011)', () => {
    expect(P).toBe(10);
    for (const t of [0.7, 2.3, 5.1, 7.9]) expect(breathLevel(t + P)).toBeCloseTo(breathLevel(t), 10);
  });
  it('0~1 사이, 날숨이 가장 큼(1), 들숨은 그보다 작음', () => {
    let max = 0;
    let inhaleMax = 0;
    for (let i = 0; i <= 1000; i++) {
      const t = (i / 1000) * P;
      const v = breathLevel(t);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(1);
      max = Math.max(max, v);
      if (t < 0.32 * P) inhaleMax = Math.max(inhaleMax, v);
    }
    expect(max).toBeCloseTo(1, 3);
    expect(inhaleMax).toBeLessThan(max);
  });
  it('들숨·날숨 사이와 주기 끝은 완전히 조용함(계속되는 잡음 없음)', () => {
    expect(breathLevel(0.35 * P)).toBe(0);
    for (const u of [0.81, 0.9, 0.99]) expect(breathLevel(u * P)).toBe(0);
  });
  it('곡선의 처음·끝이 0 → 주기를 이어 붙여도 툭 끊기지 않음', () => {
    const c = breathCurve(128);
    expect(c[0]).toBe(0);
    expect(c[c.length - 1]).toBeCloseTo(0, 10);
  });
  it('숨 음량: 전체 음량을 따르고 아주 작다, 끄면 0', () => {
    expect(breathGain({ master: 1 }, true)).toBe(HELMET.breath.gain);
    expect(HELMET.breath.gain).toBeLessThan(0.1);
    expect(breathGain({ master: 0.5 }, true)).toBeCloseTo(HELMET.breath.gain * 0.25, 10);
    expect(breathGain({ master: 1 }, false)).toBe(0);
  });
});

describe('고음 줄임은 "살짝"', () => {
  it('셸프는 −3 ~ −9 dB, 2 kHz 위에서 시작', () => {
    expect(HELMET.shelfDb).toBeLessThanOrEqual(-3);
    expect(HELMET.shelfDb).toBeGreaterThanOrEqual(-9);
    expect(HELMET.shelfHz).toBeGreaterThanOrEqual(2000);
  });
});

describe('소리 장치 전에 바꾼 설정(Codex 검토 82b7134)', () => {
  const blocked = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); } };
  it('저장소가 막혀도 화면에서 바꾼 전체 음량 0·숨소리 끔으로 시작', () => {
    const memory = { vol: null, breathOn: null };
    const base = startSettings(blocked, memory);
    saveBreathEnabled(blocked, false); // 저장은 조용히 실패
    rememberSettings({ vol: { ...base.vol, master: 0 } }, memory);
    rememberSettings({ breathOn: false }, memory);
    const s = startSettings(blocked, memory);
    expect(s.vol.master).toBe(0);
    expect(s.breathOn).toBe(false);
    expect(breathGain(s.vol, s.breathOn)).toBe(0);
  });
  it('바꾼 적이 없으면 저장된 값(없으면 기본)', () => {
    const memory = { vol: null, breathOn: null };
    const store = new Map([['dalmeong.breath', '0']]);
    const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
    expect(startSettings(storage, memory).breathOn).toBe(false);
    expect(startSettings(blocked, memory).breathOn).toBe(true);
  });
  it('기억한 값은 복사본(나중에 화면 객체를 바꿔도 섞이지 않음)', () => {
    const memory = { vol: null, breathOn: null };
    const vol = { master: 0.5, music: 0.5, mic: 0.5, face: 0.5 };
    rememberSettings({ vol }, memory);
    vol.master = 1;
    expect(startSettings(blocked, memory).vol.master).toBe(0.5);
  });
});
describe('숨소리 시작점 = 공통 숨 시계의 0초 (결정 017 Q76)', () => {
  it('소리 시계 100초에 공통 숨이 3초면, 지금 주기 시작은 97초 → 100초 뒤 첫 시작은 107초', () => {
    expect(nextSharedBreathStart(100, 3, 100, 10)).toBeCloseTo(107, 9);
  });
  it('경계: afterSec이 마침 시작 시각이면 그 시각', () => {
    expect(nextSharedBreathStart(100, 3, 107, 10)).toBeCloseTo(107, 9);
    expect(nextSharedBreathStart(100, 0, 100, 10)).toBeCloseTo(100, 9);
  });
  it('두 사람의 소리 시계가 달라도, 같은 순간 공통 숨이 같으면 시작이 같은 순간(지금부터 같은 거리)', () => {
    const a = nextSharedBreathStart(5, 7.5, 5, 10) - 5;
    const b = nextSharedBreathStart(1234.5, 7.5, 1234.5, 10) - 1234.5;
    expect(a).toBeCloseTo(2.5, 9);
    expect(b).toBeCloseTo(2.5, 9);
  });
  it('기본 주기는 헬멧 숨 주기(10초)', () => {
    expect(nextSharedBreathStart(0, 1, 0)).toBeCloseTo(HELMET.breath.periodSec - 1, 9);
  });
});
