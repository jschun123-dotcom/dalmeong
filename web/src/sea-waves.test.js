// 계약: 파도 주기·파장·감쇠·높이 범위·반사 거리. 기대값은 공식에서 직접 계산한다.
import { describe, expect, it } from 'vitest';
import {
  LUNAR_G,
  MAX_AMPLITUDE,
  SEA_VIEW,
  SHORE,
  SWELL_PERIOD,
  WAVES,
  alongShore,
  shoreZ,
  attenuation,
  reflectionDistance,
  shoreDistance,
  shoreTerrainHeight,
  surfEnvelope,
  waveHeight,
  wavenumber,
} from './sea-waves.js';

describe('파도 주기와 파장', () => {
  it('기본 너울 주기는 8~12초(숨 리듬에 맞춤)', () => {
    expect(SWELL_PERIOD).toBeGreaterThanOrEqual(8);
    expect(SWELL_PERIOD).toBeLessThanOrEqual(12);
    expect(WAVES[0].period).toBe(SWELL_PERIOD);
  });

  it('달 중력 1.62 m/s²에서 10초 파도의 파장은 g·T²/2π ≈ 25.8 m', () => {
    // λ = g T² / (2π) = 1.62 · 100 / 6.2832 = 25.78
    expect((2 * Math.PI) / wavenumber(10, LUNAR_G)).toBeCloseTo(25.78, 2);
  });

  it('지구 중력 9.81에서는 같은 주기라도 파장이 약 156 m (중력이 파장을 정함)', () => {
    expect((2 * Math.PI) / wavenumber(10, 9.81)).toBeCloseTo(156.1, 1);
  });

  it('주기·중력이 0 이하면 오류', () => {
    expect(() => wavenumber(0)).toThrow(RangeError);
    expect(() => wavenumber(10, -1)).toThrow(RangeError);
  });

  it('모든 성분 주기는 기본 주기의 정수분의 1 → 수면은 기본 주기마다 똑같이 반복', () => {
    for (const w of WAVES) expect(SWELL_PERIOD / w.period).toBeCloseTo(Math.round(SWELL_PERIOD / w.period), 10);
    for (const [d, s, t] of [[0, 0, 0], [3, -12, 1.7], [20, 40, 6.3], [-2, 5, 9.9]]) {
      expect(waveHeight(d, s, t + SWELL_PERIOD)).toBeCloseTo(waveHeight(d, s, t), 9);
      expect(waveHeight(d, s, t + 3 * SWELL_PERIOD)).toBeCloseTo(waveHeight(d, s, t), 9);
    }
  });
});

describe('수면 높이: 정해진 위치·시각의 값', () => {
  // 기대값은 식에서 직접 계산한다: h = e^(-max(d,0)/decay) · Σ aₙ sin(kₙ(d + tiltₙ·s) + ωₙt + φₙ)
  // 성분 n의 주기 Tₙ = T/divₙ, ωₙ = 2π/Tₙ, 깊은 물 분산 ω² = g·k → kₙ = ωₙ²/g (g = 달 1.62)
  function expected(d, s, t) {
    let h = 0;
    for (const w of WAVES) {
      const omega = (2 * Math.PI * w.div) / SWELL_PERIOD;
      const k = (omega * omega) / 1.62;
      h += w.amp * Math.sin(k * (d + w.tilt * s) + omega * t + w.phase);
    }
    return Math.exp(-Math.max(d, 0) / SHORE.decay) * h;
  }

  it.each([
    [0, 0, 0],
    [0, 0, 2.5],
    [-3, 7, 4.1],
    [6, -15, 7.3],
    [20, 40, 1.2],
  ])('d=%s m, s=%s m, t=%s 초', (d, s, t) => {
    expect(waveHeight(d, s, t)).toBeCloseTo(expected(d, s, t), 9);
  });

  it('해안(d=0)에서는 한 주기 동안 마루가 25 cm 넘게, 골이 25 cm 넘게 내려감 (파도가 실제로 있음)', () => {
    let hi = -Infinity;
    let lo = Infinity;
    for (let t = 0; t < SWELL_PERIOD; t += 0.05) {
      const h = waveHeight(0, 0, t);
      hi = Math.max(hi, h);
      lo = Math.min(lo, h);
    }
    expect(hi).toBeGreaterThan(0.25);
    expect(lo).toBeLessThan(-0.25);
  });
});

describe('감쇠: 해안은 파도, 멀리는 잔잔', () => {
  it('해안(d=0)과 뭍 쪽은 1', () => {
    expect(attenuation(0)).toBe(1);
    expect(attenuation(-5)).toBe(1);
  });

  it('감쇠 거리만큼 가면 1/e, 그 두 배면 1/e²', () => {
    expect(attenuation(SHORE.decay)).toBeCloseTo(Math.exp(-1), 12);
    expect(attenuation(2 * SHORE.decay)).toBeCloseTo(Math.exp(-2), 12);
  });

  it('바다 쪽으로 갈수록 줄어들기만 함', () => {
    let prev = attenuation(0);
    for (let d = 1; d <= 200; d += 1) {
      const a = attenuation(d);
      expect(a).toBeLessThan(prev);
      prev = a;
    }
  });

  it('높이는 어디서나 진폭 합 × 감쇠를 넘지 않음', () => {
    for (let d = -10; d <= 120; d += 7) {
      for (let t = 0; t < SWELL_PERIOD; t += 0.37) {
        expect(Math.abs(waveHeight(d, d * 0.5, t))).toBeLessThanOrEqual(MAX_AMPLITUDE * attenuation(d) + 1e-12);
      }
    }
  });

  it('언덕(20 m)에서 17° 지구가 비치는 곳은 약 65 m 앞, 거기 물결은 5 cm 미만', () => {
    const r = reflectionDistance(SEA_VIEW.eyeHeight, 17); // 20 / tan 17° = 65.4
    expect(r).toBeCloseTo(65.42, 1);
    const d = shoreDistance(0, -r); // 바로 앞 해안이 front m 앞이므로 d = r - front
    expect(d).toBeCloseTo(r - SHORE.front, 9);
    // 진폭 합 0.434 m × e^(-20.4/9) ≈ 0.045 m
    expect(MAX_AMPLITUDE * attenuation(d)).toBeLessThan(0.05);
    expect(attenuation(d)).toBeLessThan(0.11);
    // 비치는 지구 원판의 위쪽 끝(25.7°)은 더 가깝고 아래쪽 끝(8.6°)은 훨씬 멂 → 위가 더 일렁임
    expect(reflectionDistance(SEA_VIEW.eyeHeight, 8.6)).toBeGreaterThan(reflectionDistance(SEA_VIEW.eyeHeight, 25.7));
  });

  it('첫 화면(시선 0°)의 아래쪽에 물가가 보임: 해안선이 아래 20°~23.3°(화면 아래 끝) 사이', () => {
    // 세로 시야 = 2·atan(tan(가로 시야/2) · 9/16), 16:9 화면
    const vHalf = Math.atan(Math.tan((SEA_VIEW.hFovDeg / 2) * (Math.PI / 180)) * (9 / 16)) * (180 / Math.PI); // 23.3°
    const shoreDeg = Math.atan(SEA_VIEW.eyeHeight / SHORE.front) * (180 / Math.PI); // atan(20/48) = 22.6°
    expect(vHalf).toBeCloseTo(23.3, 1);
    expect(SHORE.front).toBeGreaterThanOrEqual(45);
    expect(SHORE.front).toBeLessThanOrEqual(55);
    expect(shoreDeg).toBeGreaterThan(20);
    expect(shoreDeg).toBeLessThan(vHalf);
  });

  it('지구 반사(아래 17° ± 8.7° = 8.3°~25.7°)의 먼 쪽 절반(70 m 앞부터)은 진폭 합 2 cm 미만의 거울, 가까운 쪽은 파도', () => {
    // 지구 겉보기 반지름 = asin(6371 / 42164) = 8.69° (정지궤도에서 본 지구)
    const radius = (Math.asin(6371 / 42164) * 180) / Math.PI;
    const near = reflectionDistance(SEA_VIEW.eyeHeight, 17 + radius); // 20 / tan 25.7° = 41.6 m
    const far = reflectionDistance(SEA_VIEW.eyeHeight, 17 - radius); // 20 / tan 8.3° = 137 m
    expect(near).toBeCloseTo(41.6, 0);
    expect(far).toBeCloseTo(137, 0);
    for (let r = 70; r <= far; r += 0.5) expect(MAX_AMPLITUDE * attenuation(shoreDistance(0, -r))).toBeLessThan(0.02);
    // 물가 바로 너머(해안에서 5 m)는 10 cm 넘게 일렁임 → 반사가 깨져 보임
    expect(MAX_AMPLITUDE * attenuation(5)).toBeGreaterThan(0.1);
  });

  it('눈높이 1.7 m면 같은 반사가 5.6 m 앞(파도 구역)', () => {
    expect(reflectionDistance(1.7, 17)).toBeCloseTo(5.56, 2);
  });

  it('반사 고도가 0° 이하·90° 이상이면 오류', () => {
    expect(() => reflectionDistance(20, 0)).toThrow(RangeError);
    expect(() => reflectionDistance(20, 90)).toThrow(RangeError);
  });
});

describe('해안 거리', () => {
  it('바로 앞(x=0)은 front m에 해안, 앞쪽이 바다(+), 뒤쪽이 뭍(-)', () => {
    expect(shoreDistance(0, -SHORE.front)).toBeCloseTo(0, 12);
    expect(shoreDistance(0, -SHORE.front - 10)).toBeCloseTo(10, 12);
    expect(shoreDistance(0, 0)).toBeCloseTo(-SHORE.front, 12);
  });

  it('좌우 대칭', () => {
    expect(shoreDistance(37, -80)).toBeCloseTo(shoreDistance(-37, -80), 12);
  });

  it('정면 시야(가로 75°) 안 수평선 쪽은 어디나 바다: 각 방향으로 해안선을 지나면 계속 바다', () => {
    const half = SEA_VIEW.hFovDeg / 2;
    for (let deg = -half; deg <= half; deg += 2.5) {
      const a = (deg * Math.PI) / 180;
      const cross = SHORE.front / Math.cos(a); // 곧은 해안이라면 이 거리에서 해안을 지남
      for (const r of [cross + 5, 200, 1000, 5000]) {
        expect(shoreDistance(r * Math.sin(a), -r * Math.cos(a))).toBeGreaterThan(0);
      }
    }
  });

  it('뒤쪽 반은 뭍(모래사장·언덕): 관측자 뒤와 옆 가까운 곳', () => {
    expect(shoreDistance(0, 100)).toBeLessThan(0);
    expect(shoreDistance(0, 2000)).toBeLessThan(0);
    expect(shoreDistance(80, 0)).toBeLessThan(0); // 옆 80 m도 해변 위
    expect(shoreDistance(-80, 0)).toBeLessThan(0);
  });

  it('해안선은 좌우로 길게 거의 일직선: 좌우 300 m에서도 앞으로 나오지 않고 뒤로 12 m 안쪽만 물러남', () => {
    // z(x) = -front + x²/(2R): x = 300 → 300² / 8000 = 11.25 m
    expect(shoreZ(0)).toBeCloseTo(-SHORE.front, 12);
    expect(shoreZ(300)).toBeCloseTo(-SHORE.front + 11.25, 9);
    expect(shoreZ(-300)).toBeCloseTo(shoreZ(300), 12);
    expect(shoreDistance(300, shoreZ(300))).toBeCloseTo(0, 9);
  });

  it('해안을 따라 잰 위치는 x와 같음(앞 0, 좌우 대칭)', () => {
    expect(alongShore(0, -50)).toBe(0);
    expect(alongShore(-20, -30)).toBe(-alongShore(20, -30));
  });
});

describe('파도 소리 세기', () => {
  it('0~1 사이이고 파도와 같은 주기로 반복', () => {
    for (let t = 0; t < 2 * SWELL_PERIOD; t += 0.13) {
      const e = surfEnvelope(t);
      expect(e).toBeGreaterThanOrEqual(0);
      expect(e).toBeLessThanOrEqual(1);
      expect(surfEnvelope(t + SWELL_PERIOD)).toBeCloseTo(e, 9);
    }
  });

  it('기본 성분의 마루가 해안에 닿은 직후(1초 안)에 가장 큼', () => {
    const w = WAVES[0];
    // 해안 d=0, s=0에서 sin(ωt + φ) = 1 → t = (π/2 - φ)/ω (한 주기 안으로)
    const tCrest = ((((Math.PI / 2 - w.phase) / w.omega) % SWELL_PERIOD) + SWELL_PERIOD) % SWELL_PERIOD;
    let best = 0;
    let bestT = 0;
    for (let t = 0; t < SWELL_PERIOD; t += 0.01) {
      const e = surfEnvelope(t);
      if (e > best) [best, bestT] = [e, t];
    }
    const lag = (((bestT - tCrest) % SWELL_PERIOD) + SWELL_PERIOD) % SWELL_PERIOD;
    expect(lag).toBeGreaterThan(0);
    expect(lag).toBeLessThan(1);
    expect(best).toBeGreaterThan(0.9);
  });
});

describe('언덕', () => {
  it('관측자 발밑 땅은 눈높이보다 1.7 m 낮음(눈이 땅속에 있지 않음)', () => {
    expect(shoreTerrainHeight(0, 0)).toBeCloseTo(SEA_VIEW.eyeHeight - 1.7, 9);
  });

  it('해안선(d=0) 바로 위 땅 높이는 거의 0 (언덕 기슭이 물가에 닿음)', () => {
    expect(Math.abs(shoreTerrainHeight(0, -SHORE.front))).toBeLessThan(1.5);
  });
});
