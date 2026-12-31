import { describe, expect, it } from 'vitest';
import { HUD, edgeArrow, hudOpacity, kpBars, loadHudOn, saveHudOn, weatherIcon } from './helmet-hud.js';

// 화면 1000×500, 세로 시야 90°(tanV = 1), aspect 2 → tanH = 2. 가장자리 안쪽 20px
const SCREEN = { tanV: 1, aspect: 2, w: 1000, h: 500, margin: 20 };
const HALF_W = 500 - 20;
const HALF_H = 250 - 20;
const close = (a, b) => expect(a).toBeCloseTo(b, 6);
// 방향은 각도 값(π와 −π는 같은 방향)이 아니라 cos·sin으로 비교
const sameDir = (a, b) => { close(Math.cos(a), Math.cos(b)); close(Math.sin(a), Math.sin(b)); };

describe('edgeArrow: 해·지구가 화면 밖일 때만, 그쪽 가장자리에', () => {
  it('바로 앞(화면 가운데)이면 화살표 없음', () => {
    expect(edgeArrow([0, 0, -1], SCREEN)).toBeNull();
  });

  it('화면 안쪽 끝(투영 1.0)은 아직 안, 조금 넘으면 화살표', () => {
    // 오른쪽 끝: x / −z / tanH = 1 → x = 2
    expect(edgeArrow([2, 0, -1], SCREEN)).toBeNull();
    const p = edgeArrow([2.01, 0, -1], SCREEN);
    close(p.x, HALF_W);
    close(p.y, 0);
    sameDir(p.angle, 0);
  });

  it('바로 오른쪽 옆(z = 0)이면 오른쪽 가장자리 가운데, 오른쪽을 가리킴', () => {
    const p = edgeArrow([1, 0, 0], SCREEN);
    close(p.x, HALF_W);
    close(p.y, 0);
    sameDir(p.angle, 0);
  });

  it('위에 있으면 위 가장자리, 위를 가리킴(화면 y는 아래가 +)', () => {
    const p = edgeArrow([0, 5, -1], SCREEN);
    close(p.x, 0);
    close(p.y, -HALF_H);
    sameDir(p.angle, -Math.PI / 2);
  });

  it('왼쪽 아래 앞쪽: 가운데에서 그 점으로 가는 선이 가장자리와 만나는 곳', () => {
    // 투영 px = −6/1/2 = −3, py = −1.5 → 화면 픽셀 sx = −1500, sy = +375
    // 배율 = min(480/1500, 230/375) = 0.32 → (−480, 120)
    const p = edgeArrow([-6, -1.5, -1], SCREEN);
    close(p.x, -480);
    close(p.y, 120);
    sameDir(p.angle, Math.atan2(375, -1500));
  });

  it('뒤쪽(z > 0)이어도 옆 성분 방향으로 — 그쪽으로 돌면 보임', () => {
    const p = edgeArrow([-1, 0, 3], SCREEN);
    close(p.x, -HALF_W);
    close(p.y, 0);
    sameDir(p.angle, Math.PI);
  });

  it('정확히 뒤면 아래 가장자리 가운데', () => {
    const p = edgeArrow([0, 0, 1], SCREEN);
    close(p.x, 0);
    close(p.y, HALF_H);
    sameDir(p.angle, Math.PI / 2);
  });

  it('화살표는 늘 화면 안(가장자리 안쪽) — 여러 방향', () => {
    for (let i = 0; i < 36; i++) {
      const a = (i * 10 * Math.PI) / 180;
      for (const z of [-0.2, 0, 0.7]) {
        const p = edgeArrow([Math.cos(a) * 9, Math.sin(a) * 9, z], SCREEN);
        expect(p).not.toBeNull();
        expect(Math.abs(p.x)).toBeLessThanOrEqual(HALF_W + 1e-9);
        expect(Math.abs(p.y)).toBeLessThanOrEqual(HALF_H + 1e-9);
        // 한쪽 가장자리에 붙어 있음
        expect(Math.max(Math.abs(p.x) / HALF_W, Math.abs(p.y) / HALF_H)).toBeCloseTo(1, 9);
      }
    }
  });
});

describe('hudOpacity: 1인칭에서만, 아주 옅게, 가만히 있으면 더 옅게', () => {
  it('1인칭·켜짐·움직이는 중 = 기본 진하기', () => {
    expect(hudOpacity({ on: true, blend: 1, idleSec: 0 })).toBe(HUD.full);
  });
  it(`가만히 ${HUD.idleSec}초부터 더 옅게(그 직전까지는 기본)`, () => {
    expect(hudOpacity({ on: true, blend: 1, idleSec: HUD.idleSec - 0.01 })).toBe(HUD.full);
    expect(hudOpacity({ on: true, blend: 1, idleSec: HUD.idleSec })).toBe(HUD.idle);
    expect(HUD.idle).toBeLessThan(HUD.full);
  });
  it('3인칭(전환 절반 이하)이나 설정에서 끄면 안 보임', () => {
    expect(hudOpacity({ on: true, blend: 0.5, idleSec: 0 })).toBe(0);
    expect(hudOpacity({ on: true, blend: 0, idleSec: 0 })).toBe(0);
    expect(hudOpacity({ on: false, blend: 1, idleSec: 0 })).toBe(0);
  });
  it('아주 옅게: 절반보다 흐림, 3초에 걸쳐 나타남', () => {
    expect(HUD.full).toBeLessThan(0.5);
    expect(HUD.fadeSec).toBe(3);
  });
});

describe('설정 저장과 우주 날씨 아이콘', () => {
  const mem = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
  it('처음엔 켜짐, 끄면 기억', () => {
    const s = mem();
    expect(loadHudOn(s)).toBe(true);
    saveHudOn(s, false);
    expect(loadHudOn(s)).toBe(false);
    saveHudOn(s, true);
    expect(loadHudOn(s)).toBe(true);
  });
  it('저장소를 못 쓰면 켜짐', () => {
    expect(loadHudOn(undefined)).toBe(true);
    expect(loadHudOn({ getItem: () => { throw new Error('x'); } })).toBe(true);
  });
  it('단계가 오를수록 자기장 호가 하나씩(잔잔 1 · 활동 2 · 폭풍 3), 모르면 1', () => {
    const arcs = (m) => (weatherIcon(m).match(/<path/g) ?? []).length;
    expect([arcs('calm'), arcs('active'), arcs('storm'), arcs(undefined)]).toEqual([1, 2, 3, 1]);
  });
});

import { hudShadowFromQuery, withOutline } from './helmet-hud.js';
describe('fix/perf-b 화살표 그림자(#170)', () => {
  it('기본은 SVG 테두리(outline), 비교용 ?hudShadow=filter|none', () => {
    expect(hudShadowFromQuery('')).toBe('outline');
    expect(hudShadowFromQuery('?hudShadow=filter')).toBe('filter');
    expect(hudShadowFromQuery('?hudShadow=none')).toBe('none');
    expect(hudShadowFromQuery('?hudShadow=x')).toBe('outline');
  });
  it('테두리는 같은 모양을 한 번 더(.ol) 앞에 그림 — CSS filter 없이', () => {
    const svg = '<svg viewBox="0 0 8 10"><path d="M1 1 L6 5"/></svg>';
    expect(withOutline(svg)).toBe('<svg viewBox="0 0 8 10"><g class="ol"><path d="M1 1 L6 5"/></g><path d="M1 1 L6 5"/></svg>');
  });
});

describe('Kp 작은 게이지(#169)', () => {
  it('9칸, 찬 칸만 진하게', () => {
    for (const n of [0, 4, 9]) {
      const svg = kpBars(n);
      expect((svg.match(/<rect/g) ?? []).length).toBe(9);
      expect((svg.match(/opacity="0.95"/g) ?? []).length).toBe(n);
    }
  });
});
