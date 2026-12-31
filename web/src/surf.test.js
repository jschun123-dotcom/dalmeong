// 계약: 스워시(쓸고 올라감)·젖은 모래·세트 리듬(#56). 기대값은 규칙(주기·식)에서 직접 계산한다.
import { describe, expect, it } from 'vitest';
import { LUNAR_G, SWELL_PERIOD, WAVES, surfEnvelope, waveHeight } from './sea-waves.js';
import {
  SURF_SOUND,
  backwashEnvelope,
  breakTime,
  roarSetGain,
  thumpEnvelope,
  BREAK,
  BREAKER,
  breakerOffset,
  breakerStage,
  crestDistance,
  nextCrest,
  sstep,
  FIRST_CREST,
  breakDistance,
  breakFoam,
  SET,
  SWASH,
  cycleAt,
  sandWetness,
  setStrength,
  setSwell,
  surfWaveHeight,
  swellCycle,
  swashCovers,
  swashDelay,
  swashFront,
  swashReach,
  swashShape,
} from './surf.js';
import { SET_GLSL, SURF_GLSL } from './surf-shader.js';

const T = SWELL_PERIOD;

describe('파도 차례와 박자', () => {
  it('차례 0의 시작은 기본 마루가 해안선에 닿는 시각 = 주기의 1/4 (sin(ωt) = 1)', () => {
    expect(FIRST_CREST).toBeCloseTo(T / 4, 9);
  });

  it('소리 세기가 0에서 커지기 시작하는 순간(마루 도착)이 스워시 차례의 시작과 같다 (지연 0인 곳)', () => {
    // surfEnvelope(t)는 마루 도착 직후 커짐: 도착 직전은 거의 0, 도착 직후 0.8초 안에 1 근처
    expect(surfEnvelope(FIRST_CREST + 2 * T - 0.01)).toBeLessThan(0.01);
    expect(surfEnvelope(FIRST_CREST + 2 * T + 0.8)).toBeGreaterThan(0.95);
  });

  it('해안을 따라 늦는 정도는 0 ~ delayMax초, 1 m 옆과 거의 같다(부드럽게)', () => {
    for (let s = -500; s <= 500; s += 7) {
      const v = swashDelay(s);
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThanOrEqual(SWASH.delayMax + 1e-12);
      expect(Math.abs(swashDelay(s + 1) - v)).toBeLessThan(0.05);
    }
  });

  it('cycleAt: 한 주기 지나면 차례가 1 늘고 위치 u는 같다', () => {
    const a = cycleAt(30, 123.4);
    const b = cycleAt(30, 123.4 + T);
    expect(b.n).toBe(a.n + 1);
    expect(b.u).toBeCloseTo(a.u, 9);
    expect(a.u).toBeGreaterThanOrEqual(0);
    expect(a.u).toBeLessThan(1);
  });
});

describe('세트(큰 파도 몇 개가 몰려오고 잠잠)', () => {
  it(`${SET.cycles}번마다 같은 모양으로 반복(흔들림 몫 제외)`, () => {
    for (let n = 0; n < 30; n++) {
      expect(Math.abs(setStrength(n + SET.cycles) - setStrength(n))).toBeLessThanOrEqual(SET.jitter);
    }
  });

  it('가장 큰 파도는 세트의 peak번째, 잠잠할 때보다 약 1.6배', () => {
    const peak = setStrength(SET.peak);
    const calm = setStrength(SET.peak + 4);
    expect(peak).toBeGreaterThan(1 - SET.jitter);
    expect(calm).toBeLessThan(SET.calm + SET.jitter);
    expect(peak / calm).toBeGreaterThan(1.45);
  });

  it('큰 파도는 연달아 3개(peak-1, peak, peak+1), 나머지는 잠잠', () => {
    const big = [];
    for (let m = 0; m < SET.cycles; m++) if (setStrength(m) > SET.calm + 0.1) big.push(m);
    expect(big).toEqual([SET.peak - 1, SET.peak, SET.peak + 1]);
  });

  it('이웃한 파도끼리 세기 차이는 0.25 미만(갑작스럽지 않게, 결정 008)', () => {
    for (let n = -20; n < 40; n++) expect(Math.abs(setStrength(n + 1) - setStrength(n))).toBeLessThan(0.25);
  });

  it('음수 차례도 같은 규칙(시간 0 이전에도 끊김 없음)', () => {
    expect(Math.abs(setStrength(-SET.cycles + SET.peak) - setStrength(SET.peak))).toBeLessThanOrEqual(SET.jitter);
  });
});

describe('스워시 앞머리', () => {
  it('모양: 시작 0, 올라감 끝에서 1, 빠짐 끝에서 0, 그 뒤 쉼', () => {
    expect(swashShape(0)).toBe(0);
    expect(swashShape(SWASH.uprushEnd)).toBeCloseTo(1, 9);
    expect(swashShape(SWASH.backwashEnd - 1e-9)).toBeCloseTo(0, 6);
    expect(swashShape(0.97)).toBe(0);
  });

  it('올라갈 때는 커지기만, 빠질 때는 줄기만 한다', () => {
    let prev = -1;
    const a = SWASH.uprushEnd;
    const b = SWASH.backwashEnd;
    for (let i = 0; i <= 50; i++) {
      const u = (a * i) / 50;
      expect(swashShape(u)).toBeGreaterThanOrEqual(prev);
      prev = swashShape(u);
    }
    for (let i = 0; i < 50; i++) {
      const u = a + ((b - a) * i) / 50;
      expect(swashShape(u)).toBeLessThanOrEqual(prev + 1e-12);
      prev = swashShape(u);
    }
  });

  it('올라가는 데 걸리는 시간(3.4초)이 빠지는 시간(5.8초)보다 짧다', () => {
    const upSec = SWASH.uprushEnd * T;
    const downSec = (SWASH.backwashEnd - SWASH.uprushEnd) * T;
    expect(upSec).toBeCloseTo(3.4, 9);
    expect(downSec).toBeCloseTo(5.8, 9);
  });

  it('앞머리 거리는 0 이상, 그 파도의 최대 거리 이하', () => {
    for (let t = 0; t < 200; t += 0.37) {
      const s = (t * 13) % 400 - 200;
      const { n } = cycleAt(s, t);
      const F = swashFront(s, t);
      expect(F).toBeGreaterThanOrEqual(0);
      expect(F).toBeLessThanOrEqual(swashReach(n, s) + 1e-9);
    }
  });

  it('최대 거리: 보통 파도 reach × 세기 × 해안 따라 ±23% 안', () => {
    for (let n = 0; n < 20; n++) {
      for (let s = -300; s <= 300; s += 25) {
        const r = swashReach(n, s) / (SWASH.reach * setStrength(n));
        expect(r).toBeGreaterThanOrEqual(1 - 0.23 - 1e-9);
        expect(r).toBeLessThanOrEqual(1 + 0.23 + 1e-9);
      }
    }
  });

  it('올라감이 끝나는 순간(지연 반영) 앞머리 = 그 파도의 최대 거리', () => {
    const s = 0;
    const n = 7;
    const t = FIRST_CREST + swashDelay(s) + (n + SWASH.uprushEnd) * T;
    expect(swashFront(s, t)).toBeCloseTo(swashReach(n, s), 6);
  });

  it('바다 쪽(d > 0)은 앞머리와 상관없이 늘 덮임, 앞머리보다 먼 뭍은 안 덮임', () => {
    const s = 0;
    const t = FIRST_CREST + swashDelay(s) + (3 + SWASH.uprushEnd) * T;
    const F = swashFront(s, t);
    expect(swashCovers(0.5, s, t)).toBe(true);
    expect(swashCovers(-(F - 0.1), s, t)).toBe(true);
    expect(swashCovers(-(F + 0.1), s, t)).toBe(false);
  });
});

describe('젖은 모래', () => {
  const s = 0;
  const n = 11;
  const delay = swashDelay(s);

  it('흰 물에 덮여 있는 동안은 젖음 1·반짝임 1', () => {
    const t = FIRST_CREST + delay + (n + SWASH.uprushEnd) * T; // 가장 멀리 올라온 순간
    const e = swashReach(n, s) * 0.5;
    expect(sandWetness(-e, s, t)).toEqual({ wet: 1, gloss: 1 });
  });

  it('물이 빠진 뒤 age초 지나면 젖음 = exp(-age/dryTau), 반짝임 = exp(-age/glossTau)', () => {
    // 세트의 큰 파도 바로 다음(잠잠해지는) 차례: 다음 파도는 거기까지 못 옴
    const m = SET.cycles + SET.peak + 1;
    const R = swashReach(m, s);
    const e = R * 0.95;
    expect(swashReach(m + 1, s)).toBeLessThan(e); // 전제: 다음 파도가 다시 적시지 않음
    const uEnd = SWASH.uprushEnd + ((SWASH.backwashEnd - SWASH.uprushEnd) * Math.acos(2 * 0.95 - 1)) / Math.PI;
    const tEnd = FIRST_CREST + delay + (m + uEnd) * T;
    for (const age of [0.5, 4, 12]) {
      const w = sandWetness(-e, s, tEnd + age);
      expect(w.wet).toBeCloseTo(Math.exp(-age / SWASH.dryTau), 6);
      expect(w.gloss).toBeCloseTo(Math.exp(-age / SWASH.glossTau), 6);
    }
  });

  it('반짝임은 젖음보다 빨리 사라진다', () => {
    const t = FIRST_CREST + delay + (n + 0.99) * T;
    const w = sandWetness(-swashReach(n, s) * 0.9, s, t);
    expect(w.gloss).toBeLessThanOrEqual(w.wet);
  });

  it('최근 lookback번의 어떤 파도도 못 온 높은 곳은 마른 모래(0)', () => {
    const t = FIRST_CREST + delay + (n + 0.5) * T;
    let maxR = 0;
    for (let k = 0; k <= SWASH.lookback; k++) maxR = Math.max(maxR, swashReach(n - k, s));
    expect(sandWetness(-(maxR + 0.5), s, t)).toEqual({ wet: 0, gloss: 0 });
  });

  it('바다 쪽(d ≥ 0)은 늘 젖음 1', () => {
    expect(sandWetness(0, s, 37).wet).toBe(1);
    expect(sandWetness(3, s, 37).wet).toBe(1);
  });

  it('젖음은 0 ~ 1, 시간이 흘러도 갑자기 튀지 않음(0.1초 사이 차이 작음, 덮이는 순간 제외)', () => {
    const e = 4;
    let prev = sandWetness(-e, s, 100).wet;
    for (let t = 100.1; t < 160; t += 0.1) {
      const w = sandWetness(-e, s, t).wet;
      expect(w).toBeGreaterThanOrEqual(0);
      expect(w).toBeLessThanOrEqual(1);
      if (w <= prev) expect(prev - w).toBeLessThan(0.02); // 마를 때는 천천히
      prev = w;
    }
  });
});

describe('② 부서짐 거품', () => {
  const s = 0;
  const n = 20 + SET.peak; // 세트의 가장 큰 파도
  const db = breakDistance(n, s);
  const crestAt = (d) => FIRST_CREST + n * T - d / BREAK.speed; // 마루 n이 해안 거리 d를 지나는 시각

  it('마루 속도 = 깊은 물 위상 속도 gT/2π (달 중력 10초 → 2.58 m/s)', () => {
    expect(BREAK.speed).toBeCloseTo((LUNAR_G * T) / (2 * Math.PI), 9);
    expect(BREAK.speed).toBeCloseTo(2.578, 2);
  });

  it('crestAt(d)에 기본 성분이 정말 마루(sin = 1)', () => {
    const d = 3;
    const w = WAVES[0];
    expect(Math.sin(w.k * d + w.omega * crestAt(d) + w.phase)).toBeCloseTo(1, 9);
    // 전체 높이도 그 근처에서 양수(마루 쪽)
    expect(waveHeight(d, s, crestAt(d))).toBeGreaterThan(0);
  });

  it('부서지기 시작하는 거리: 큰 파도는 dist × 1 × (해안 따라 ±26%), 잠잠한 파도는 더 가까이', () => {
    expect(db / BREAK.dist).toBeGreaterThan(0.74 - 0.03);
    expect(db / BREAK.dist).toBeLessThan(1.26 + 0.03);
    expect(breakDistance(n + 4, s)).toBeLessThan(breakDistance(n, s) + 1e-9 + BREAK.dist * 0.08 * 2);
  });

  it('부서지는 곳보다 먼 바다는 거품 0 (마루가 지나가도)', () => {
    const d = Math.max(db, breakDistance(n - 1, s)) + 1; // 이번 파도와 앞 파도 모두 아직 안 부서진 곳
    expect(breakFoam(d, s, crestAt(d) + 0.5)).toBe(0);
  });

  it('마루가 막 지나간 순간은 0에서 시작해 rise초 안에 차오름(갑자기 켜지지 않음)', () => {
    const d = db * 0.4;
    const t0 = crestAt(d);
    const a = breakFoam(d, s, t0 + 0.01);
    const b = breakFoam(d, s, t0 + 1.0);
    expect(b).toBeGreaterThan(0.3);
    expect(a).toBeLessThan(b * 0.15); // 직전 마루의 남은 거품 몫만
  });

  it('지나간 뒤에는 fade초 시간 상수로 줄어듦: age 2초 → 6초 비율 = exp(-4/fade)·(차오름 보정)', () => {
    const d = db * 0.4;
    const t0 = crestAt(d);
    const f2 = breakFoam(d, s, t0 + 2);
    const f6 = breakFoam(d, s, t0 + 6);
    const grow = (a) => 1 - Math.exp(-a / BREAK.rise);
    const expect6 = (f2 * Math.exp(-4 / BREAK.fade) * grow(6)) / grow(2);
    expect(f6).toBeCloseTo(expect6, 6);
  });

  it('뭍 쪽(d < 0)은 0(스워시가 맡음), 값은 늘 0 ~ 1', () => {
    expect(breakFoam(-0.5, s, 77)).toBe(0);
    for (let t = 0; t < 120; t += 0.53) {
      for (const d of [0, 1, 3, 5, 8]) {
        const v = breakFoam(d, (t * 7) % 300, t);
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1);
      }
    }
  });
});

describe('③ 부서짐 띠(솟음 → 말림 → 무너짐)', () => {
  const s = 0;
  const n = 30 + SET.peak;
  const db = breakDistance(n, s);
  const tAt = (dc) => FIRST_CREST + n * T - dc / BREAK.speed; // 마루 n이 해안 거리 dc에 있는 시각

  it('sstep: 양 끝 0·1, 반대 방향(a > b)도 됨', () => {
    expect(sstep(0, 1, -1)).toBe(0);
    expect(sstep(0, 1, 2)).toBe(1);
    expect(sstep(0, 1, 0.5)).toBeCloseTo(0.5, 9);
    expect(sstep(5, 2, 6)).toBe(0);
    expect(sstep(5, 2, 1)).toBe(1);
  });

  it('nextCrest: 지금 다가오는 마루의 위치는 -0.5 m ~ 한 파장(25.8 m) 사이', () => {
    const L = BREAK.speed * T;
    for (let t = 0; t < 60; t += 0.31) {
      const dc = crestDistance(nextCrest(t), t);
      expect(dc).toBeGreaterThanOrEqual(-0.5 - 1e-9);
      expect(dc).toBeLessThan(L - 0.5 + 1e-9);
    }
  });

  it('부서지는 곳보다 growFrom m 넘게 먼 마루는 솟지 않음, 부서지는 곳에서 가장 높음(= height × 세기)', () => {
    expect(breakerStage(db + BREAKER.growFrom + 0.1, db, 1).A).toBe(0);
    const top = breakerStage(db, db, setStrength(n));
    expect(top.A).toBeCloseTo(BREAKER.height * setStrength(n), 9);
    expect(top.lean).toBe(0); // 아직 기울지 않음
  });

  it('부서진 뒤 plunge m 동안 기울기 0 → 1, 그다음 무너지며 높이가 bore 비율까지 줄어듦', () => {
    const st = (dc) => breakerStage(dc, db, 1);
    expect(st(db - BREAKER.plunge).lean).toBe(1);
    expect(st(db - BREAKER.plunge / 2).lean).toBeCloseTo(0.5, 9);
    expect(st(0).A).toBeCloseTo(BREAKER.height * BREAKER.bore, 9);
    expect(st(-0.5).A).toBe(0); // 해안선을 넘으면 스워시가 맡음
  });

  it('부서질 때 앞면(해안 쪽)이 뒷면보다 가파름: 마루에서 같은 거리면 앞쪽이 더 낮음', () => {
    const t = tAt(db - 0.5);
    const dc = crestDistance(n, t);
    const front = breakerOffset(dc - 0.6, s, t).lift;
    const back = breakerOffset(dc + 0.6, s, t).lift;
    expect(front).toBeLessThan(back * 0.6);
  });

  it('말릴 때 꼭대기가 앞면 폭보다 더 앞으로 쏠림(넘어가는 모양), 아래쪽은 덜 쏠림', () => {
    const t = tAt(db - BREAKER.plunge);
    const dc = crestDistance(n, t);
    const top = breakerOffset(dc, s, t);
    const lower = breakerOffset(dc + 1.5, s, t);
    expect(top.shift).toBeCloseTo(BREAKER.lean, 6);
    expect(top.shift).toBeGreaterThan(BREAKER.frontSteep);
    // 쏠림 = lean × shape³, 마루 뒤 1.5 m의 shape = exp(-(1.5/backWidth)²)
    expect(lower.shift).toBeCloseTo(BREAKER.lean * Math.exp(-3 * (1.5 / BREAKER.backWidth) ** 2), 6);
    expect(lower.shift).toBeLessThan(top.shift * 0.5);
  });

  it('솟은 높이는 늘 0 ~ height, 끊김 없음: 0.05초 사이 변화 ≤ 가장 가파른 앞면이 마루 속도로 지나갈 때의 변화', () => {
    // 가우스 앞면 기울기 최대 = A·√(2/e)/w → 한 점의 높이 변화 속도 최대 = 그 × 마루 속도. 여유 30%
    const maxStep = ((BREAKER.height * (1 + SET.jitter) * Math.sqrt(2 / Math.E)) / BREAKER.frontSteep) * BREAK.speed * 0.05 * 1.3;
    for (const d of [0.5, 3, 6, 9]) {
      let prev = breakerOffset(d, s, 200).lift;
      for (let t = 200.05; t < 230; t += 0.05) {
        const v = breakerOffset(d, s, t).lift;
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(BREAKER.height * (1 + SET.jitter));
        expect(Math.abs(v - prev)).toBeLessThan(maxStep);
        prev = v;
      }
    }
  });
});

describe('소리 세 겹(쿵 → 쏴아 → 빠짐)', () => {
  const n = 40 + SET.peak;

  it('쿵은 부서지는 순간부터 attack초(≥ 80 ms)에 걸쳐 커짐 — 갑작스럽지 않게', () => {
    expect(SURF_SOUND.thumpAttack).toBeGreaterThanOrEqual(0.08);
    const tb = breakTime(n);
    expect(thumpEnvelope(tb - 0.001)).toBeLessThan(0.05); // 직전 파도의 꼬리만
    expect(thumpEnvelope(tb + 0.02)).toBeLessThan(0.1 * setStrength(n) + 0.05);
    expect(thumpEnvelope(tb + SURF_SOUND.thumpAttack)).toBeCloseTo(setStrength(n), 6);
  });

  it('쿵 크기는 쏴아의 약 1/4 이하(−12 dB 이하)', () => {
    expect(SURF_SOUND.thumpGain).toBeLessThanOrEqual(0.25 + 1e-12);
  });

  it('한 파도 안 순서: 쿵 정점 → 쏴아 시작(마루가 해안에 닿음) → 빠지는 소리 정점', () => {
    const tb = breakTime(n);
    const tShore = FIRST_CREST + n * T; // surfEnvelope가 커지기 시작하는 시각
    const tBack = FIRST_CREST + (n + (SWASH.uprushEnd + SWASH.backwashEnd) / 2) * T; // 지연 반영 전 대략
    expect(tb + SURF_SOUND.thumpAttack).toBeLessThan(tShore);
    expect(tShore).toBeLessThan(tBack);
    expect(backwashEnvelope(tShore + 0.5)).toBe(0); // 올라가는 동안은 조용
    expect(backwashEnvelope(tBack + swashDelay(0))).toBeCloseTo(setStrength(n), 6);
  });

  it('세트의 큰 파도가 잠잠한 파도보다 쿵·빠짐 모두 큼', () => {
    const big = SET.cycles * 50 + SET.peak;
    const calm = big + 4;
    expect(thumpEnvelope(breakTime(big) + 0.12)).toBeGreaterThan(thumpEnvelope(breakTime(calm) + 0.12) * 1.4);
    expect(roarSetGain(FIRST_CREST + big * T + 1)).toBeGreaterThan(roarSetGain(FIRST_CREST + calm * T + 1));
  });

  it('세 값 모두 0 ~ 1 (조금의 흔들림 몫 포함)', () => {
    for (let t = 0; t < 200; t += 0.07) {
      for (const v of [thumpEnvelope(t), backwashEnvelope(t)]) {
        expect(v).toBeGreaterThanOrEqual(0);
        expect(v).toBeLessThanOrEqual(1 + SET.jitter);
      }
    }
  });
});

// ── 세트 세기를 수면 변위에도 (Codex 검토 fb7519c 중간 지적) ──
describe('세트: 수면 높이·수평 이동도 큰 파도 → 잔잔함', () => {
  const crestAt = (n, s = 0) => FIRST_CREST + swashDelay(s) + n * SWELL_PERIOD; // 차례 n 마루가 해안에 닿는 시각

  it('정수 차례에서는 그 차례 세기, 사이는 부드럽게 이음(0.01 차례마다 변화 < 0.01)', () => {
    for (let n = -3; n < 20; n++) expect(setSwell(n)).toBeCloseTo(setStrength(n), 12);
    let prev = setSwell(-3);
    for (let tau = -3; tau < 20; tau += 0.01) {
      const v = setSwell(tau);
      expect(Math.abs(v - prev)).toBeLessThan(0.01);
      prev = v;
    }
  });

  it('해안(d = 0)에서 swellCycle은 cycleAt과 같은 차례(같은 박자로 스워시와 물결이 커짐)', () => {
    for (const t of [3.3, 47.1, 123.4]) {
      const { n, u } = cycleAt(25, t);
      expect(swellCycle(0, 25, t)).toBeCloseTo(n + u, 9);
    }
  });

  it('바다 쪽 d의 물결은 k·d/ω초 뒤 해안에 닿는 차례로 셈', () => {
    const lag = (WAVES[0].k * 10) / WAVES[0].omega;
    expect(swellCycle(10, 0, 50)).toBeCloseTo(swellCycle(0, 0, 50 + lag), 9);
  });

  it('실제 수면 높이: 세트의 가장 큰 마루가 잔잔한 마루보다 1.4배 넘게 높음(같은 박자의 기본 물결 기준)', () => {
    const big = surfWaveHeight(0, 0, crestAt(SET.peak));
    const calm = surfWaveHeight(0, 0, crestAt(SET.peak + 4));
    expect(big / calm).toBeCloseTo(setStrength(SET.peak) / setStrength(SET.peak + 4), 9);
    expect(big / calm).toBeGreaterThan(1.4);
    expect(surfWaveHeight(0, 0, crestAt(SET.peak))).toBeCloseTo(waveHeight(0, 0, crestAt(SET.peak)) * setStrength(SET.peak), 12);
  });

  it('셰이더도 같은 식을 씀: SET_GLSL에 swellCycle·setSwell, 기본 너울 k/ω 상수', () => {
    expect(SET_GLSL).toContain('float setSwell(float tau)');
    expect(SET_GLSL).toContain('float swellCycle(float d, float s, float t)');
    expect(SET_GLSL).toContain(String(WAVES[0].k / WAVES[0].omega));
    expect(SURF_GLSL.startsWith(SET_GLSL)).toBe(true);
  });
});
