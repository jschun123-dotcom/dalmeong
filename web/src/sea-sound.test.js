// 파도 소리 층의 실제 목표 음량(#202, Codex 4117afa): 잔잔(surf 0)이면 멀리 깔리는 우르르 층까지 0 — 파도가 없으면 파도 소리도 없음.
import { describe, expect, it } from 'vitest';
import { WAVE_LAYERS, waveLayerAmp } from './sea-sound.js';
import { MOOD_PARAMS } from './sea-mood.js';

const times = Array.from({ length: 200 }, (_, i) => i * 0.37); // 파도 박자 여러 지점(마루·골)

describe('파도 층 목표 음량', () => {
  it('파도 세기 0(surf 0): 우르르(steady) 층에 가는 음량이 깊이와 박자에 상관없이 0', () => {
    const steady = WAVE_LAYERS.find((l) => l.steady);
    for (const depth of [0, 0.35, 1]) for (const t of times) expect(waveLayerAmp(steady, t, 0, depth).amp).toBe(0);
  });
  it('파도 세기 0(surf 0): 부서지는 층도 모두 0', () => {
    for (const l of WAVE_LAYERS) for (const t of times) expect(waveLayerAmp(l, t, 0, 0).amp).toBe(0);
  });
  it('활동(surf 1): 우르르 층은 들림(> 0), 깊을수록 커짐', () => {
    const steady = WAVE_LAYERS.find((l) => l.steady);
    const a = waveLayerAmp(steady, 3, MOOD_PARAMS.active.surf, 0).amp;
    expect(a).toBeGreaterThan(0);
    expect(waveLayerAmp(steady, 3, 1, 1).amp).toBeGreaterThan(a);
  });
});
