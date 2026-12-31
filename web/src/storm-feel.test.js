// 계약 테스트(#49): 예보 단계(바다와 같은 신호) → 우주 날씨 소리·바이저 반짝임·CME. 기대값은 규칙(결정 017 Q82)에서 계산.
import { describe, expect, it } from 'vitest';
import { moodLevel } from './sea-mood.js';
import {
  AURORA_DIM, CME, FEEL_PARAMS, SOUND, SPARKLE, chorusGain, cmeOpacity, cmePlaneSize, createSparkles, feelParams,
  loadSparkleEnabled, loopSchedule, nextGapSec, saveSparkleEnabled, sparkleEnvelope, teleAmount,
} from './storm-feel.js';

// #312 ⑪ 활동·폭풍은 오로라 밝기만 배율을 곱한 값
const dimmed = (s) => ({ ...FEEL_PARAMS[s], auroraGlow: FEEL_PARAMS[s].auroraGlow * AURORA_DIM.k });

const memStorage = () => {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) };
};

describe('단계 → 값 (바다와 같은 level 0~2)', () => {
  it('정수 level은 표 값 그대로', () => {
    expect(feelParams(moodLevel('calm'))).toEqual(FEEL_PARAMS.calm);
    expect(feelParams(moodLevel('active'))).toEqual(dimmed('active'));
    expect(feelParams(moodLevel('storm'))).toEqual(dimmed('storm'));
  });
  it('단계가 높을수록 코러스가 더 들림(잔잔에도 아주 작게 있음)', () => {
    expect(FEEL_PARAMS.calm.chorus).toBeGreaterThan(0);
    expect(FEEL_PARAMS.calm.chorus).toBeLessThan(FEEL_PARAMS.active.chorus);
    expect(FEEL_PARAMS.active.chorus).toBeLessThan(FEEL_PARAMS.storm.chorus);
  });
  it('바이저 반짝임은 폭풍 때만', () => {
    expect(FEEL_PARAMS.calm.sparklePerMin).toBe(0);
    expect(FEEL_PARAMS.active.sparklePerMin).toBe(0);
    expect(FEEL_PARAMS.storm.sparklePerMin).toBeGreaterThan(0);
  });
  it('단계 사이는 이어지고 단조(급변 없음)', () => {
    let prev = feelParams(0);
    for (let i = 1; i <= 200; i++) {
      const cur = feelParams(i / 100);
      for (const k of Object.keys(prev)) {
        expect(cur[k]).toBeGreaterThanOrEqual(prev[k] - 1e-12);
        expect(Math.abs(cur[k] - prev[k])).toBeLessThan(0.05 * Math.max(1, FEEL_PARAMS.storm[k])); // 1% 이동에 5% 미만
      }
      prev = cur;
    }
  });
  it('범위 밖·숫자 아님 → 잘라서, NaN은 잔잔', () => {
    expect(feelParams(-1)).toEqual(FEEL_PARAMS.calm);
    expect(feelParams(9)).toEqual(dimmed('storm'));
    expect(feelParams(NaN)).toEqual(FEEL_PARAMS.calm);
    expect(feelParams(undefined)).toEqual(FEEL_PARAMS.calm);
  });
});

describe('#312 ⑪ 오로라 진하기(활동·폭풍만 옅게)', () => {
  it('활동·폭풍 오로라 밝기 = 표 × 배율(임시 0.6), 다른 값은 그대로', () => {
    expect(AURORA_DIM.k).toBeCloseTo(0.6, 12);
    expect(feelParams(2).auroraGlow).toBeCloseTo(FEEL_PARAMS.storm.auroraGlow * 0.6, 12);
    expect(feelParams(1).auroraGlow).toBeCloseTo(FEEL_PARAMS.active.auroraGlow * 0.6, 12);
    expect(feelParams(2).auroraHeight).toBe(FEEL_PARAMS.storm.auroraHeight);
  });
  it('잔잔 모습은 그대로, 배율을 바꿔도', () => {
    const k = AURORA_DIM.k;
    AURORA_DIM.k = 1.4;
    expect(feelParams(0)).toEqual(FEEL_PARAMS.calm);
    AURORA_DIM.k = k;
  });
  it('단계가 오를수록 여전히 밝아짐(잔잔 < 활동 < 폭풍)', () => {
    expect(feelParams(1).auroraGlow).toBeGreaterThan(feelParams(0).auroraGlow);
    expect(feelParams(2).auroraGlow).toBeGreaterThan(feelParams(1).auroraGlow);
  });
});

describe('① 우주 날씨 소리', () => {
  it('음량 = 기본 × 채널 × 단계 배율, 끄면 0', () => {
    expect(chorusGain(2, 1)).toBeCloseTo(SOUND.baseGain * 1.0, 10);
    expect(chorusGain(0, 0.5)).toBeCloseTo(SOUND.baseGain * 0.5 * FEEL_PARAMS.calm.chorus, 10);
    expect(chorusGain(2, 1, false)).toBe(0);
    expect(chorusGain(2, 0)).toBe(0);
    expect(chorusGain(2, 7)).toBeCloseTo(SOUND.baseGain, 10); // 채널 음량은 0~1로 자름
    expect(chorusGain(2, NaN)).toBe(0);
  });
  it('은은하게: 가장 클 때도 0.2를 넘지 않음', () => {
    expect(chorusGain(2, 1)).toBeLessThanOrEqual(0.2);
  });
  it('겹쳐 이어 틀기: 조각 간격 = 길이 − 겹침, 짧은 녹음은 겹침을 1/3로', () => {
    expect(loopSchedule(10, 20, 0)).toEqual({ start: 10, fade: SOUND.crossfadeSec });
    expect(loopSchedule(10, 20, 3).start).toBeCloseTo(10 + 3 * (20 - SOUND.crossfadeSec), 10);
    expect(loopSchedule(0, 6, 2)).toEqual({ start: 2 * (6 - 2), fade: 2 });
  });
});

describe('드문 사건 간격', () => {
  it('평균 0이면 없음(Infinity)', () => {
    expect(nextGapSec(0, 0.5)).toBe(Infinity);
    expect(nextGapSec(-1, 0.5)).toBe(Infinity);
    expect(nextGapSec(NaN, 0.5)).toBe(Infinity);
  });
  it('지수 분포 −ln(u)·60/perMin, 최소 간격보다 짧지 않음', () => {
    expect(nextGapSec(2, Math.exp(-1))).toBeCloseTo(30, 10);
    expect(nextGapSec(60, 0.99, 6)).toBe(6);
    expect(Number.isFinite(nextGapSec(1, 0))).toBe(true); // u = 0이어도 유한
  });
});

describe('② 바이저 반짝임', () => {
  it('밝기는 0에서 시작해 가운데 1, 끝에서 0 — 시작·끝 기울기 0(깜빡임 없음)', () => {
    const L = SPARKLE.lifeSec;
    expect(sparkleEnvelope(0)).toBe(0);
    expect(sparkleEnvelope(L / 2)).toBeCloseTo(1, 10);
    expect(sparkleEnvelope(L)).toBe(0);
    expect(sparkleEnvelope(-1)).toBe(0);
    expect(sparkleEnvelope(0.01 * L)).toBeLessThan(0.001);
  });
  it('한 프레임(1/30초) 사이 밝기 변화가 작다', () => {
    const L = SPARKLE.lifeSec;
    for (let t = 0; t < L; t += 1 / 30) {
      expect(Math.abs(sparkleEnvelope(t + 1 / 30) - sparkleEnvelope(t))).toBeLessThan(0.06);
    }
  });
  it('폭풍이 아니면 점이 생기지 않음', () => {
    const s = createSparkles(1);
    let seen = 0;
    for (let i = 0; i < 30 * 600; i++) seen += s.step(1 / 30, feelParams(1).sparklePerMin).length;
    expect(seen).toBe(0);
  });
  it('폭풍이면 드물게: 10분에 평균 횟수 근처, 점 사이 최소 간격, 동시에 거의 하나', () => {
    const s = createSparkles(7);
    const perMin = feelParams(2).sparklePerMin;
    let born = 0;
    let lastBorn = -Infinity;
    let maxAlive = 0;
    let t = 0;
    for (let i = 0; i < 30 * 600; i++) {
      t += 1 / 30;
      const dots = s.step(1 / 30, perMin);
      maxAlive = Math.max(maxAlive, dots.length);
      if (dots.some((p) => p.age === 0)) {
        expect(t - lastBorn).toBeGreaterThanOrEqual(SPARKLE.minGapSec - 1e-9);
        lastBorn = t;
        born += 1;
      }
    }
    // 최소 간격 때문에 평균보다 조금 적음. 10분 × 2.5회 = 25 → 10~30회
    expect(born).toBeGreaterThanOrEqual(10);
    expect(born).toBeLessThanOrEqual(30);
    expect(maxAlive).toBe(1); // 수명(1.8초) < 최소 간격(6초)
  });
  it('점은 작고 은은하게, 화면 가장자리 안쪽', () => {
    const s = createSparkles(3);
    for (let i = 0; i < 30 * 600; i++) {
      for (const p of s.step(1 / 30, 10)) {
        expect(p.r).toBeLessThanOrEqual(SPARKLE.radiusPx[1]);
        expect(p.alpha).toBeLessThanOrEqual(SPARKLE.peak[1] + 1e-12);
        expect(p.x).toBeGreaterThanOrEqual(SPARKLE.margin);
        expect(p.x).toBeLessThanOrEqual(1 - SPARKLE.margin);
        expect(p.y).toBeGreaterThanOrEqual(SPARKLE.margin);
        expect(p.y).toBeLessThanOrEqual(1 - SPARKLE.margin);
      }
    }
  });
  it('같은 시드·같은 dt 순서 = 같은 반짝임(재현)', () => {
    const run = () => {
      const s = createSparkles(42);
      const out = [];
      for (let i = 0; i < 30 * 120; i++) for (const p of s.step(1 / 30, 3)) if (p.age === 0) out.push([p.x, p.y, p.r, p.peak]);
      return out;
    };
    expect(run()).toEqual(run());
    expect(run().length).toBeGreaterThan(0);
  });
  it('설정: 기본 켜짐, 끈 값을 기억, 저장소가 막혀도 켜짐', () => {
    const st = memStorage();
    expect(loadSparkleEnabled(st)).toBe(true);
    saveSparkleEnabled(st, false);
    expect(loadSparkleEnabled(st)).toBe(false);
    saveSparkleEnabled(st, true);
    expect(loadSparkleEnabled(st)).toBe(true);
    const broken = { getItem: () => { throw new Error('막힘'); }, setItem: () => { throw new Error('막힘'); } };
    expect(loadSparkleEnabled(broken)).toBe(true);
    expect(() => saveSparkleEnabled(broken, false)).not.toThrow();
    expect(loadSparkleEnabled(undefined)).toBe(true);
  });
});

describe('③ CME', () => {
  it('망원이 아니면 0, 충분히 당기면 1, 사이는 단조', () => {
    expect(teleAmount(1)).toBe(0);
    expect(teleAmount(CME.teleStart)).toBe(0);
    expect(teleAmount(CME.teleFull)).toBe(1);
    expect(teleAmount(0.05)).toBe(1);
    expect(teleAmount(NaN)).toBe(0);
    let prev = 0;
    for (let r = CME.teleStart; r >= CME.teleFull; r -= 0.01) {
      const v = teleAmount(r);
      expect(v).toBeGreaterThanOrEqual(prev - 1e-12);
      prev = v;
    }
  });
  it('불투명도 = 최대 × 단계 세기 × 망원 — 잔잔이면 0, 폭풍+망원이면 최대(은은하게 0.5 이하)', () => {
    expect(cmeOpacity(0, 0.1)).toBe(0);
    expect(cmeOpacity(2, 1)).toBe(0);
    expect(cmeOpacity(2, 0.1)).toBeCloseTo(CME.maxOpacity, 10);
    expect(cmeOpacity(1, 0.1)).toBeCloseTo(CME.maxOpacity * FEEL_PARAMS.active.cme, 10);
    expect(CME.maxOpacity).toBeLessThanOrEqual(0.5);
  });
  it('판 크기: 사진 속 해 원(반지름 82/512)이 장면의 해 지름과 같아짐', () => {
    const d = 3.7;
    const size = cmePlaneSize(d);
    expect(size * CME.sunRadiusFrac).toBeCloseTo(d, 10); // 판 반폭 × 비율 = 해 반지름 → 판 × 비율 = 해 지름
    expect(CME.occulterFrac).toBeGreaterThan(CME.sunRadiusFrac); // 가림판은 해보다 큼(약 2.3배)
  });
});

describe('출처', () => {
  it('CME 문구에 SOHO 이용 조건의 출처 표시와 촬영 시각', async () => {
    const { cmeCreditText } = await import('./storm-feel.js');
    const s = cmeCreditText();
    expect(s).toContain('SOHO (ESA & NASA)');
    expect(s).toContain('LASCO C2 2024-05-09 10:00 UT');
  });
});

describe('④ 오로라 높이·밝기 (Q84)', () => {
  it('단계가 높을수록 위로 더 크고 밝게, 잔잔은 아주 희미하게', () => {
    const [c, a, s] = [FEEL_PARAMS.calm, FEEL_PARAMS.active, FEEL_PARAMS.storm];
    expect(c.auroraHeight).toBeGreaterThan(1);
    expect(c.auroraHeight).toBeLessThan(a.auroraHeight);
    expect(a.auroraHeight).toBeLessThan(s.auroraHeight);
    expect(c.auroraGlow).toBeLessThan(0.5);
    expect(c.auroraGlow).toBeLessThan(a.auroraGlow);
    expect(a.auroraGlow).toBeLessThan(s.auroraGlow);
  });
});