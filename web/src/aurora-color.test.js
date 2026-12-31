// Q107(#162): 오로라 색을 실제처럼 옅게 — 옅은 연두빛 초록이 주, 위쪽 빨강은 아주 희미하게.
// 기대값은 규칙에서 계산: 색상(hue)·채도(HSV)·sRGB → 선형 밝기(Rec.709). 예전 값(#5CFF8A·#FF4D6A·빨강 0.2·배율 0.3)과 비교.
import { describe, expect, it } from 'vitest';
import { AURORA, AURORA_COLOR } from './aurora-geo.js';
import { FEEL_PARAMS as FEEL } from './storm-feel.js';

const OLD = { green: '#5CFF8A', red: '#FF4D6A', redRatio: 0.2, glowGain: 0.3 };

function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
}
function hsv(hex) {
  const [r, g, b] = rgb(hex);
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  let h = 0;
  if (d > 0) {
    if (max === r) h = ((g - b) / d) % 6;
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  return { h: (h * 60 + 360) % 360, s: max ? d / max : 0, v: max };
}
const lin = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const luminance = (hex) => {
  const [r, g, b] = rgb(hex).map(lin);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

describe('오로라 색 (Q107)', () => {
  it('초록은 노란빛 도는 연두(색상 100~125°, 557.7 nm 쪽) — 예전 137°보다 노란 쪽', () => {
    const { h } = hsv(AURORA_COLOR.green);
    expect(h).toBeGreaterThanOrEqual(100);
    expect(h).toBeLessThanOrEqual(125);
    expect(h).toBeLessThan(hsv(OLD.green).h);
  });
  it('초록 채도는 0.4 이하(형광 아님) — 예전 0.64', () => {
    expect(hsv(AURORA_COLOR.green).s).toBeLessThanOrEqual(0.4);
    expect(hsv(OLD.green).s).toBeGreaterThan(0.6);
  });
  it('빨강은 붉은 계열(색상 345°~20°)에 채도 0.5 이하 — 예전 진한 분홍(0.70)', () => {
    const { h, s } = hsv(AURORA_COLOR.red);
    expect(h >= 345 || h <= 20).toBe(true);
    expect(s).toBeLessThanOrEqual(0.5);
  });
  it('빨강이 더하는 밝기는 초록의 5% 이하(아주 희미하게) — 예전 약 6%보다 낮음', () => {
    const share = (c) => (luminance(c.red) * c.redRatio) / luminance(c.green);
    const now = share({ ...AURORA_COLOR, redRatio: AURORA.redRatio });
    expect(now).toBeLessThanOrEqual(0.05);
    expect(now).toBeLessThan(share(OLD) * 0.5);
  });
  it('최대 밝기는 낮추되(배율 < 0.3), 단계별 밝아지는 폭(잔잔:활동:폭풍)은 그대로', () => {
    expect(AURORA_COLOR.glowGain).toBeLessThan(OLD.glowGain);
    expect(AURORA_COLOR.glowGain).toBeGreaterThan(0.1); // 너무 낮추면 폭풍에도 안 보임
    const maxNow = luminance(AURORA_COLOR.green) * AURORA_COLOR.glowGain * FEEL.storm.auroraGlow;
    const maxOld = luminance(OLD.green) * OLD.glowGain * FEEL.storm.auroraGlow;
    expect(maxNow).toBeLessThan(maxOld * 0.85);
    expect(FEEL.calm.auroraGlow / FEEL.storm.auroraGlow).toBeCloseTo(0.3, 6);
    expect(FEEL.active.auroraGlow / FEEL.storm.auroraGlow).toBeCloseTo(0.7, 6);
  });
  it('높이 연출(Q84)·층 높이는 그대로', () => {
    expect(AURORA.greenKm).toEqual([100, 150]);
    expect(AURORA.redKm).toEqual([150, 300]);
    expect([FEEL.calm.auroraHeight, FEEL.active.auroraHeight, FEEL.storm.auroraHeight]).toEqual([2, 3.5, 5]);
  });
});
