// #41 느긋함 다듬기(결정 008): 첫 장면에서 툭 바뀌던 곳의 전환 시간 하한
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EARTH_FADE } from './earth.js';

describe('#41 지구 사진 겹쳐 바뀌기 — 1초 이상', () => {
  it('8d 조각 켜고 끄기, 2d → 4d 바꿔치기', () => {
    expect(EARTH_FADE.tile).toBeGreaterThanOrEqual(1);
    expect(EARTH_FADE.full).toBeGreaterThanOrEqual(1);
  });
});

/** 규칙 본문 → 전환 시간(초). transition: none 이면 0. 시간이 없으면 NaN(시험 실패) */
function reducedSeconds(body) {
  if (/transition\s*:\s*none(?![\w-])/.test(body)) return 0;
  const m = /transition(?:-duration)?\s*:[^;]*?(\d*\.?\d+)(ms|s)(?![\w-])/.exec(body);
  if (!m) return NaN;
  return Number(m[1]) / (m[2] === 'ms' ? 1000 : 1);
}

describe('#41 입장 화면 — 어둠에서 2~3초에 걸쳐 장면이 떠오름', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const intro = html.split('\n').filter((l) => /#intro\s*\{/.test(l) || /^\s+background: radial-gradient/.test(l)).join(' ');
  it('opacity 전환 2~3초', () => {
    const m = /transition: opacity ([\d.]+)s/.exec(intro);
    expect(m).not.toBeNull();
    const sec = Number(m[1]);
    expect(sec).toBeGreaterThanOrEqual(2);
    expect(sec).toBeLessThanOrEqual(3);
  });
  it('움직임 줄이기(브라우저 설정)면 0.8초 이하이거나 전환 없음', () => {
    // 계약: 기본(2~3초)보다 짧게 — 0.8초 이하 또는 transition: none. 글자 모양(s·ms, 줄바꿈)에 매이지 않게 값을 읽어 비교
    const block = /@media\s*\(\s*prefers-reduced-motion:\s*reduce\s*\)\s*\{([\s\S]*?\})\s*\}/.exec(html);
    expect(block).not.toBeNull();
    const rule = /#intro\s*\{([^}]*)\}/.exec(block[1]);
    expect(rule).not.toBeNull();
    expect(reducedSeconds(rule[1])).toBeLessThanOrEqual(0.8);
  });
});
