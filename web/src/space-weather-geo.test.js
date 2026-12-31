// 계약 테스트(#150, Q95): 태양풍 압력 → 자기권계면 거리(Shue 외 1998), 그리는 크기, 단계별 값.
// 기대값은 식에서 직접 계산하고, 알려진 값(평소 약 10~11 Re, 큰 폭풍 때 정지궤도 6.6 Re 안쪽)으로 확인한다.
import { describe, expect, it } from 'vitest';
import {
  GEO_RE, LOOK, MOOD_KP, SHELL_DIM, STREAM, TYPICAL_WIND, approach, dynamicPressure, lookFor, magnetopauseAlpha,
  magnetopauseR, magnetopauseR0, magnetosphereFor, BEAM, beamBrightness, streamCount, streamSpeed, visRadius, windFor, FLOW, flowBrightness, flowPoint, RESHAPE, needsReshape, spaceWeatherCredit, windSource,
} from './space-weather-geo.js';
import { moodFromKp } from './sea-mood.js';

describe('태양풍 동압', () => {
  it('P = m_p · n · v²: n 5 cm⁻³, v 400 km/s → 1.338 nPa', () => {
    expect(dynamicPressure(5, 400)).toBeCloseTo(1.6726e-27 * 5e6 * 400e3 * 400e3 * 1e9, 9);
    expect(dynamicPressure(5, 400)).toBeCloseTo(1.338, 3);
  });
  it('밀도·속도가 0 이하·숫자 아님이면 null', () => {
    expect(dynamicPressure(0, 400)).toBeNull();
    expect(dynamicPressure(5, -1)).toBeNull();
    expect(dynamicPressure(NaN, 400)).toBeNull();
  });
});

describe('자기권계면(Shue 외 1998)', () => {
  it('r0 = (10.22 + 1.29·tanh(0.184·(Bz + 8.14)))·P^(−1/6.6)', () => {
    const p = 2, bz = -3;
    expect(magnetopauseR0(p, bz)).toBeCloseTo((10.22 + 1.29 * Math.tanh(0.184 * 5.14)) * Math.pow(2, -1 / 6.6), 12);
  });
  it('평소 태양풍(400 km/s, 5 cm⁻³, Bz 0)이면 약 10.9 Re — 정지궤도 밖', () => {
    const m = magnetosphereFor(TYPICAL_WIND.calm);
    expect(m.r0).toBeGreaterThan(10.5);
    expect(m.r0).toBeLessThan(11.2);
    expect(m.insideGeo).toBe(false);
  });
  it('큰 폭풍(750 km/s, 20 cm⁻³, Bz −12)이면 정지궤도(6.6 Re) 안쪽까지 눌림', () => {
    const m = magnetosphereFor(TYPICAL_WIND.storm);
    expect(m.r0).toBeLessThan(GEO_RE);
    expect(m.insideGeo).toBe(true);
  });
  it('압력이 클수록·Bz가 남쪽(음)일수록 가까워짐(단조)', () => {
    expect(magnetopauseR0(4, 0)).toBeLessThan(magnetopauseR0(2, 0));
    expect(magnetopauseR0(2, -10)).toBeLessThan(magnetopauseR0(2, 5));
  });
  it('Bz 없음(null)은 0으로', () => {
    expect(magnetopauseR0(2, null)).toBe(magnetopauseR0(2, 0));
    expect(magnetopauseAlpha(2, undefined)).toBe(magnetopauseAlpha(2, 0));
  });
  it('모양: θ = 0이면 r0, 옆(90°)이면 r0·2^α', () => {
    expect(magnetopauseR(0, 10, 0.6)).toBeCloseTo(10, 12);
    expect(magnetopauseR(Math.PI / 2, 10, 0.6)).toBeCloseTo(10 * Math.pow(2, 0.6), 12);
  });
  it('α = (0.58 − 0.007·Bz)(1 + 0.024·ln P)', () => {
    expect(magnetopauseAlpha(Math.E, -10)).toBeCloseTo(0.65 * 1.024, 12);
  });
});

describe('그리는 크기(연출)', () => {
  it('지구 반지름 1은 그대로, 바깥만 줄임', () => {
    expect(visRadius(1)).toBe(1);
    expect(visRadius(11, 0.15)).toBeCloseTo(2.5, 12);
  });
  it('폭풍이면 평소보다 막이 지구 쪽으로 눌려 보임', () => {
    expect(magnetosphereFor(TYPICAL_WIND.storm).visR0).toBeLessThan(magnetosphereFor(TYPICAL_WIND.calm).visR0);
  });
});

describe('어떤 태양풍을 쓰나', () => {
  const real = { speed_kms: 612, density_cc: 3.2, bz_gsm_nt: null };
  it('실제 값이 있고 주소 옵션이 아니면 실제(Bz 없으면 0)', () => {
    expect(windFor(real, 'calm', true)).toEqual({ speedKms: 612, densityCc: 3.2, bzNt: 0, real: true, bzMissing: true });
    expect(windFor({ ...real, bz_gsm_nt: -4.5 }, 'calm', true)).toEqual({ speedKms: 612, densityCc: 3.2, bzNt: -4.5, real: true, bzMissing: false });
    expect(windFor({ ...real, bz_gsm_nt: undefined }, 'calm', true).bzMissing).toBe(true);
  });
  it('주소 옵션·다시 보기(useReal false)면 단계 대표 값', () => {
    expect(windFor(real, 'storm', false)).toEqual({ ...TYPICAL_WIND.storm, real: false });
  });
  it('응답 없음·이상한 값이면 대표 값, 모르는 단계는 잔잔', () => {
    expect(windFor(null, 'active', true).real).toBe(false);
    expect(windFor({ speed_kms: 0, density_cc: 5 }, 'x', true)).toEqual({ ...TYPICAL_WIND.calm, real: false });
  });
});

describe('단계별 모습', () => {
  it('정수 단계에서는 표 그대로, 잔잔은 거의 안 보임', () => {
    expect(lookFor(0)).toEqual(LOOK.calm);
    expect(lookFor(2)).toEqual({ ...LOOK.storm, shell: LOOK.storm.shell * SHELL_DIM.k }); // #312 ⑩ 막만 옅게
    expect(LOOK.calm.shell).toBeLessThan(0.02);
  });
  it('#202 잔잔(단계 0)이면 막·태양풍 빛 모두 0(안 보임), 활동·폭풍만 아주 옅게', () => {
    expect(lookFor(0).shell).toBe(0);
    expect(lookFor(0).stream).toBe(0);
    expect(lookFor(1).shell).toBeGreaterThan(0);
    expect(lookFor(1).stream).toBeGreaterThan(0);
    expect(lookFor(2).shell).toBeLessThan(0.1); // 아주 옅게(더하기 빛)
  });
  it('#202 서서히: 단계가 0에서 조금 오르면 막·빛도 아주 조금만(갑자기 켜지지 않음)', () => {
    expect(lookFor(0.1).shell).toBeLessThan(0.05 * LOOK.active.shell);
    expect(lookFor(0.1).stream).toBeLessThan(0.05 * LOOK.active.stream);
    for (let x = 0; x < 2; x += 0.01) expect(lookFor(x + 0.01).shell - lookFor(x).shell).toBeLessThan(0.05 * LOOK.storm.shell);
  });
  it('단계가 높을수록 빛줄기·막이 밝아짐, 범위 밖은 자름', () => {
    expect(lookFor(1).shell).toBeGreaterThan(lookFor(0).shell);
    expect(lookFor(2).stream).toBeGreaterThan(lookFor(1).stream);
    expect(lookFor(5)).toEqual(lookFor(2));
    expect(lookFor(NaN)).toEqual(LOOK.calm);
  });
  it('단계 사이는 smoothstep(가운데 0.5에서 반)', () => {
    expect(lookFor(0.5).stream).toBeCloseTo((LOOK.calm.stream + LOOK.active.stream) / 2, 12);
  });
});

describe('#202 태양풍 빛기둥(beamBrightness)', () => {
  const end = visRadius(10);
  it('해 쪽 시작(start) 밖과 막의 코(end) 안쪽은 0, 그 사이는 0보다 큼', () => {
    expect(beamBrightness(BEAM.start + 0.1, 0, end)).toBe(0);
    expect(beamBrightness(end - 0.1, 0, end)).toBe(0);
    expect(beamBrightness((BEAM.start + end) / 2, 0, end)).toBeGreaterThan(0);
  });
  it('막이 눌리면(코가 지구 쪽으로) 빛이 더 깊이 들어옴', () => {
    const a = visRadius(7) + 0.2;
    expect(beamBrightness(a, 0, visRadius(10))).toBe(0);
    expect(beamBrightness(a, 0, visRadius(6))).toBeGreaterThan(0);
  });
  it('보통 태양풍(코 약 10 Re)에서도 빛기둥이 지구 반지름 1 이상 길이로 보임', () => {
    expect(BEAM.start - end).toBeGreaterThan(1);
  });
});

describe('빛줄기 흐름', () => {
  it('속도에 비례: 800 km/s는 400의 두 배', () => {
    expect(streamSpeed(800)).toBeCloseTo(2 * streamSpeed(400), 12);
    expect(streamSpeed(400)).toBe(STREAM.radiiPerSecAt400);
  });
  it('밀도에 비례한 입자 수, 최소·최대에서 멈춤', () => {
    expect(streamCount(5)).toBe(50);
    expect(streamCount(0)).toBe(STREAM.min);
    expect(streamCount(100)).toBe(STREAM.max);
  });
  it('천천히 따라감: 시간 상수만큼 지나면 차이가 1/e', () => {
    expect(approach(10, 0, 4, 4)).toBeCloseTo(10 / Math.E, 12);
    expect(approach(NaN, 3, 1, 4)).toBe(3);
  });
});

describe('주소 옵션 때 오로라 대표 Kp', () => {
  it('각 단계 경계(Q75) 안쪽 값', () => {
    for (const [mood, kp] of Object.entries(MOOD_KP)) expect(moodFromKp(kp)).toBe(mood);
  });
});

// Q104(#151): 혜성처럼 보이던 낱개 줄 대신 해 → 지구로 이어진 아주 옅은 흐름 띠. 비용은 예전(선분 최대 200개)보다 같거나 적게.
describe('흐름 띠 (Q104)', () => {
  const shapes = [magnetosphereFor(TYPICAL_WIND.calm), magnetosphereFor(TYPICAL_WIND.storm)];
  const as = Array.from({ length: FLOW.segments + 1 }, (_, k) => FLOW.start + ((FLOW.end - FLOW.start) * k) / FLOW.segments);
  const lanesUV = [[FLOW.minLane, 0], [0, 0.5], [0, 1.2], [-2, 1], [2.8, 0]]; // 축 바로 위(minLane 안)에는 선을 두지 않음
  it('선분 수 = lanes × segments ≤ 예전 최대 200', () => {
    expect(FLOW.lanes * FLOW.segments).toBeLessThanOrEqual(STREAM.max);
  });
  it('모든 점이 자기장 막(그리는 크기) 안으로 들어가지 않음 — 막에 닿으면 비켜 감', () => {
    for (const m of shapes) {
      for (const [u, v] of lanesUV) {
        for (const a of as) {
          const [x, y, z] = flowPoint(u, v, a, m.r0, m.alpha);
          const d = Math.hypot(x, y, z);
          const th = Math.min(Math.acos(y / d), 2.1);
          expect(d).toBeGreaterThanOrEqual(visRadius(magnetopauseR(th, m.r0, m.alpha)) - 1e-9);
          expect(y).toBe(a); // 축 위치는 그대로(옆으로만 비킴)
        }
      }
    }
  });
  it('막 밖의 점은 그대로(바깥 자리 2.8은 움직이지 않음)', () => {
    const m = shapes[0];
    expect(flowPoint(8.4, 0.5, 0, m.r0, m.alpha)).toEqual([8.4, 0, 0.5]);
  });
  it('한 선 위 이웃 점은 끊기거나 튀지 않음(한 칸 길이의 3배 안)', () => {
    const step = (FLOW.start - FLOW.end) / FLOW.segments;
    for (const m of shapes) {
      for (const [u, v] of lanesUV) {
        const pts = as.map((a) => flowPoint(u, v, a, m.r0, m.alpha));
        for (let k = 1; k < pts.length; k++) {
          expect(Math.hypot(...pts[k].map((c, i) => c - pts[k - 1][i]))).toBeLessThan(step * 3);
        }
      }
    }
  });
  it('띠 안쪽은 끊김 없이 옅게 일렁임: 최소 1 − contrast, 밝은 곳/어두운 곳 ≤ 1/(1 − contrast) — 머리·꼬리 같은 낱개 줄이 아님', () => {
    const inner = [];
    for (let a = FLOW.end + FLOW.fadeOutRe; a <= FLOW.start - FLOW.fadeInRe; a += 0.01) inner.push(flowBrightness(a, 0.37));
    expect(Math.min(...inner)).toBeGreaterThanOrEqual(1 - FLOW.contrast - 1e-9);
    expect(Math.max(...inner) / Math.min(...inner)).toBeLessThanOrEqual(1 / (1 - FLOW.contrast) + 1e-9);
  });
  it('양 끝은 0에서 부드럽게(해 쪽 끝·지구 뒤 끝은 0)', () => {
    expect(flowBrightness(FLOW.start, 0)).toBe(0);
    expect(flowBrightness(FLOW.end, 0)).toBe(0);
    expect(flowBrightness(FLOW.start - FLOW.fadeInRe / 2, 0)).toBeLessThan(flowBrightness(FLOW.start - FLOW.fadeInRe, 0) + 1e-9);
  });
  it('흐름이 늘면 무늬가 해 → 지구 쪽(축 위치가 줄어드는 쪽)으로 이동', () => {
    const crest = (flow) => {
      let best = -Infinity, at = 0;
      for (let a = -0.8; a <= 0.8; a += 0.001) { const b = flowBrightness(a, flow); if (b > best) { best = b; at = a; } }
      return at;
    };
    expect(crest(0.2)).toBeCloseTo(crest(0) - 0.2, 2);
  });
});
// Codex dec50e7 ①: 막·흐름 띠 모양은 r0와 alpha 둘 다에 달림 → 둘 중 하나라도 바뀌면 다시 만듦
describe('모양 다시 만들기 조건', () => {
  it('처음(그린 적 없음)이면 만듦', () => {
    expect(needsReshape(null, { r0: 10, alpha: 0.6 })).toBe(true);
  });
  it('r0는 같고 alpha만 바뀌어도 다시 만듦', () => {
    expect(needsReshape({ r0: 10, alpha: 0.6 }, { r0: 10, alpha: 0.6 + RESHAPE.alpha * 2 })).toBe(true);
  });
  it('둘 다 문턱 안이면 그대로(매 프레임 다시 만들지 않음)', () => {
    expect(needsReshape({ r0: 10, alpha: 0.6 }, { r0: 10 + RESHAPE.r0 / 2, alpha: 0.6 + RESHAPE.alpha / 2 })).toBe(false);
  });
});

// Codex dec50e7 ②: 출처 문구는 지금 쓰는 값에 따라 — 실제 관측일 때만 "실제 측정값"
describe('출처 문구', () => {
  const realApi = { speed_kms: 480, density_cc: 6, bz_gsm_nt: -2 };
  it.each([
    ['실제 관측 받음', windFor(realApi, 'calm', true), { useReal: true, replaying: false }, 'real'],
    ['실제 관측인데 Bz 없음(null)', windFor({ ...realApi, bz_gsm_nt: null }, 'calm', true), { useReal: true, replaying: false }, 'real-no-bz'],
    ['Bz 없어도 주소 옵션이면 옵션', windFor({ ...realApi, bz_gsm_nt: null }, 'storm', false), { useReal: false, replaying: false }, 'option'],
    ['API 실패(null)', windFor(null, 'calm', true), { useReal: true, replaying: false }, 'none'],
    ['관측 없음(이상한 값)', windFor({ speed_kms: 0, density_cc: 0 }, 'active', true), { useReal: true, replaying: false }, 'none'],
    ['주소 옵션 ?sea=', windFor(realApi, 'storm', false), { useReal: false, replaying: false }, 'option'],
    ['지난 폭풍 다시 보기', windFor(realApi, 'storm', false), { useReal: false, replaying: true }, 'replay'],
  ])('%s → %s', (_, wind, ctx, want) => {
    expect(windSource(wind, ctx)).toBe(want);
  });
  it('실제 관측일 때만 "실제 측정값"·"실제 태양풍 관측"', () => {
    const t = spaceWeatherCredit('real');
    expect(t).toContain('눈에 안 보이는 태양풍을 실제 측정값으로 그린 연출');
    expect(t).toContain('실제 태양풍 관측');
    expect(t).not.toContain('대표값');
  });
  it('Bz 관측이 없으면(0 가정) "Bz 관측 없음, 0 가정" — Bz를 실제 관측이라 하지 않음(Codex c7983a2 ②)', () => {
    const t = spaceWeatherCredit('real-no-bz');
    expect(t).toContain('속도·밀도는 실제 태양풍 관측');
    expect(t).toContain('Bz 관측 없음, 0 가정');
    expect(t).not.toContain('Bz는 실제');
    expect(t).not.toContain('대표값');
  });
  it.each([
    ['none', '지금 실제 관측을 받지 못함'],
    ['option', '주소 옵션 ?sea='],
    ['replay', '지난 폭풍 다시 보기'],
  ])('%s → "예보 단계별 대표값" + 까닭, "실제"라는 말 없음', (src, why) => {
    const t = spaceWeatherCredit(src);
    expect(t).toContain('예보 단계별 대표값으로 그린 연출');
    expect(t).toContain(why);
    expect(t.replace('실제 관측을 받지 못함', '')).not.toMatch(/실제/);
  });
});

describe('#312 ⑩ 자기장 막 진하기(활동·폭풍만 옅게)', () => {
  it('활동·폭풍 막 밝기 = 표 × 배율(임시 0.6), 빛줄기·색은 그대로', () => {
    expect(SHELL_DIM.k).toBeCloseTo(0.6, 12);
    expect(lookFor(1).shell).toBeCloseTo(LOOK.active.shell * 0.6, 12);
    expect(lookFor(2).shell).toBeCloseTo(LOOK.storm.shell * 0.6, 12);
    expect(lookFor(2).stream).toBe(LOOK.storm.stream);
  });
  it('잔잔 모습은 그대로(막 0), 배율을 바꿔도', () => {
    const k = SHELL_DIM.k;
    SHELL_DIM.k = 1.4;
    expect(lookFor(0)).toEqual(LOOK.calm);
    SHELL_DIM.k = k;
  });
});
