// #163(Q105): 활동·폭풍에서 우주 날씨 소리가 처음 들릴 때 한 번만 흐린 한 줄을 6~8초, 소리를 끄면 안 보임.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SOUND_HINT, createSoundHint, stepSoundHint } from './space-sound-hint.js';

const FADE_SEC = 1.2; // index.html #sound-hint transition
const on = { loaded: true, target: 0.3, level: 2 };
const run = (s, sec, ctx, dt = 1 / 30) => { const seen = []; for (let t = 0; t < sec; t += dt) seen.push(stepSoundHint(s, dt, ctx)); return seen; };

describe('우주 날씨 소리 안내 한 줄', () => {
  it('문구는 이슈 그대로 한 줄', () => {
    expect(SOUND_HINT.text).toBe('우주 날씨 소리 · 지구 자기권 실제 녹음 · 설정에서 끌 수 있어요');
    expect(SOUND_HINT.text).not.toMatch(/\n/);
  });
  it('폭풍에서 소리가 들리기 시작하면 바로 보이고, 보이는 시간(사라지는 동안 포함)은 6~8초', () => {
    const s = createSoundHint();
    const seen = run(s, 20, on);
    expect(seen[0]).toBe(true);
    const visibleSec = seen.filter(Boolean).length / 30 + FADE_SEC;
    expect(visibleSec).toBeGreaterThanOrEqual(6);
    expect(visibleSec).toBeLessThanOrEqual(8);
    expect(s.done).toBe(true);
  });
  it('한 번 접속에 한 번만: 끝난 뒤 다시 폭풍이 와도 안 뜸', () => {
    const s = createSoundHint();
    run(s, 10, on);
    run(s, 5, { ...on, level: 0 });
    expect(run(s, 5, on).some(Boolean)).toBe(false);
  });
  it('잔잔(단계 0~0.9 미만)의 작은 소리에는 안 뜸', () => {
    const s = createSoundHint();
    expect(run(s, 10, { ...on, level: 0.5 }).some(Boolean)).toBe(false);
    expect(s.shown).toBe(false);
  });
  it.each([
    ['설정에서 소리 끔(목표 음량 0)', { ...on, target: 0 }],
    ['녹음을 아직 못 받음', { ...on, loaded: false }],
  ])('%s → 안 뜸', (_, ctx) => {
    const s = createSoundHint();
    expect(run(s, 10, ctx).some(Boolean)).toBe(false);
  });
  it('보이는 중에 소리를 끄면 바로 사라지기 시작하고, 다시 켜도 다시 안 뜸', () => {
    const s = createSoundHint();
    run(s, 2, on);
    expect(stepSoundHint(s, 1 / 30, { ...on, target: 0 })).toBe(false);
    expect(run(s, 5, on).some(Boolean)).toBe(false);
  });
  it('화면: 마이크 안내와 같은 모양(글자 크기·색), 다른 줄(겹치지 않게), 천천히 나타나고 사라짐', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const rule = (id) => html.match(new RegExp(`#${id} \\{([^}]*)\\}`))[1];
    const mic = rule('mic-hint');
    const hint = rule('sound-hint');
    for (const k of ['font-size: 12.5px', 'color: #cfd8e6', 'opacity: 0']) {
      expect(mic).toContain(k);
      expect(hint).toContain(k);
    }
    const bottom = (r) => Number(r.match(/bottom: (\d+)px/)[1]);
    expect(bottom(hint) - bottom(mic)).toBeGreaterThanOrEqual(20); // 한 줄(약 18px) 넘게 위
    expect(hint).toContain(`transition: opacity ${FADE_SEC}s`);
    expect(html).toContain('<div id="sound-hint"></div>');
  });
});
