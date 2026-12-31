// 망원 지구 조각 바꾸기(#243, PR #258 검토 ①·②): 가중치는 늘 곧게 fadeSec 동안 — 튀지 않고, 아래 조각도 서서히 걷힘.
import { describe, expect, it } from 'vitest';
import { createDetailFade } from './detail-fade.js';

const F = 1.5;
const box = (lon) => ({ latMin: 30, latMax: 40, lonMin: lon, lonMax: lon + 10 });
const make = () => {
  const gone = [];
  return { f: createDetailFade({ fadeSec: F, dispose: (t) => gone.push(t) }), gone };
};
/** 한 프레임마다 가중치가 dt/F보다 크게 바뀌지 않음(보이는 칸 A·B 기준) */
function runChecked(f, secs, dt = 0.05) {
  let prev = { a: f.state.A.w, b: f.state.B.w, ta: f.state.A.tex, tb: f.state.B.tex };
  for (let t = 0; t < secs; t += dt) {
    f.step(dt);
    const s = f.state;
    // 칸을 옮길 때(B → A)는 같은 사진이 같은 가중치로 남는지로 봄
    const seen = new Map([[prev.ta, prev.a], [prev.tb, prev.b]]);
    for (const [tex, w] of [[s.A.tex, s.A.w], [s.B.tex, s.B.w]]) {
      if (!tex) continue;
      const before = seen.has(tex) ? seen.get(tex) : 0;
      expect(Math.abs(w - before)).toBeLessThanOrEqual(dt / F + 1e-9);
    }
    prev = { a: s.A.w, b: s.B.w, ta: s.A.tex, tb: s.B.tex };
  }
}

describe('조각 바꾸기', () => {
  it('첫 조각: 0 → 1을 fadeSec에 곧게, 다 나타나면 A 칸으로', () => {
    const { f } = make();
    f.set('t1', box(120), false);
    f.step(F / 2);
    expect(f.state.B.w).toBeCloseTo(0.5, 12);
    f.step(F);
    expect(f.state.A).toMatchObject({ tex: 't1', w: 1 });
    expect(f.state.B.tex).toBeNull();
  });
  it('① 나타나는 도중 다음 조각이 와도 지금 가중치에서 이어서 — 1로 튀지 않음, 새 것은 끝난 뒤 0부터', () => {
    const { f } = make();
    f.set('t1', box(120), false);
    f.step(F * 0.3);
    f.set('t2', box(125), false);
    expect(f.state.B).toMatchObject({ tex: 't1' });
    expect(f.state.B.w).toBeCloseTo(0.3, 12); // 그대로
    runChecked(f, F * 4);
    expect(f.state.A.tex).toBe('t2');
  });
  it('① 연달아 셋이 와도 가장 새 것만 기다리고 사이 것은 버림', () => {
    const { f, gone } = make();
    f.set('t1', box(120), false);
    f.step(0.1);
    f.set('t2', box(121), false);
    f.set('t3', box(122), false);
    expect(gone).toEqual(['t2']);
    runChecked(f, F * 4);
    expect(f.state.A.tex).toBe('t3');
    expect(gone).toEqual(['t2', 't1']);
  });
  it('② 다른 상자로 바뀔 때 이전 조각(A)은 새 조각이 다 나타난 뒤 fadeSec에 걸쳐 걷힘(툭 사라지지 않음)', () => {
    const { f, gone } = make();
    f.set('t1', box(120), false);
    f.step(F * 2);
    f.set('t2', box(140), false); // 겹치지 않는 상자 — B 밖의 A가 보이는 곳
    f.step(F); // B 다 나타남
    expect(f.state.A).toMatchObject({ tex: 't1', out: true });
    expect(f.state.A.w).toBe(1); // 아직 다 보임
    f.step(F / 2);
    expect(f.state.A.w).toBeCloseTo(0.5, 12); // 서서히
    runChecked(f, F * 2);
    expect(f.state.A).toMatchObject({ tex: 't2', w: 1 });
    expect(gone).toEqual(['t1']);
  });
  it('clear: 둘 다 서서히 걷고, 기다리던 것은 버림', () => {
    const { f, gone } = make();
    f.set('t1', box(120), false);
    f.step(F * 0.5);
    f.set('t2', box(125), false);
    f.clear();
    expect(gone).toEqual(['t2']);
    runChecked(f, F * 2);
    expect(f.state.A.tex).toBeNull();
    expect(f.state.B.tex).toBeNull();
  });
});
