// 측정 모드(#99 ①) 순수 함수: 주소 해석, 순서, 요약, 비용 계산(규칙: 기본 켜짐 = 기준 − 끈 값, 기본 꺼짐 = 켠 값 − 기준)
import { describe, expect, it } from 'vitest';
import { BENCH, benchFromQuery, benchPlan, costRows, stepAt, startBench, summarize, toMarkdown } from './bench.js';

describe('benchFromQuery', () => {
  it.each([
    ['', { on: false, crowd: 0 }],
    ['?bench=1', { on: true, crowd: BENCH.defaultCrowd }],
    ['?bench=1&crowd=5', { on: true, crowd: 5 }],
    ['?crowd=14', { on: false, crowd: 14 }],
    ['?crowd=0', { on: false, crowd: 0 }],
    ['?crowd=31', { on: false, crowd: 0 }],
    ['?bench=1&crowd=-1', { on: true, crowd: BENCH.defaultCrowd }],
    ['?bench=1&crowd=2.5', { on: true, crowd: BENCH.defaultCrowd }],
    ['?bench=0', { on: false, crowd: 0 }],
  ])('%s', (q, want) => expect(benchFromQuery(q)).toEqual(want));
});

const cfg = { warmSec: 8, settleSec: 2, measureSec: 3 };
const T = (name, view = 'third', initial = true) => ({ name, view, initial });

describe('benchPlan', () => {
  it('준비 → 3인칭 기준·기능 → 1인칭 기준·기능 → 3인칭 기준, 이어진 시간', () => {
    const steps = benchPlan([T('a'), T('h', 'first'), T('b')], cfg);
    expect(steps.map((s) => `${s.kind}:${s.view}:${s.toggle?.name ?? ''}`)).toEqual([
      'warm:third:', 'base:third:', 'flip:third:a', 'flip:third:b', 'base:first:', 'flip:first:h', 'base:third:',
    ]);
    expect(steps[0]).toMatchObject({ start: 0, end: 8 });
    expect(steps[1]).toMatchObject({ start: 8, measureFrom: 10, end: 13 });
    for (let i = 1; i < steps.length; i++) expect(steps[i].start).toBe(steps[i - 1].end);
    expect(steps.at(-1).end).toBe(8 + 6 * 5);
  });
  it('1인칭 기능이 없으면 1인칭 기준도 없음', () => {
    expect(benchPlan([T('a')], cfg).filter((s) => s.view === 'first')).toEqual([]);
  });
  it('stepAt: 경계는 다음 단계, 끝나면 -1', () => {
    const steps = benchPlan([T('a')], cfg);
    expect(stepAt(steps, 0)).toBe(0);
    expect(stepAt(steps, 7.99)).toBe(0);
    expect(stepAt(steps, 8)).toBe(1);
    expect(stepAt(steps, steps.at(-1).end)).toBe(-1);
  });
});

describe('summarize', () => {
  it('중앙값·p95(가까운 순위), 빈 값은 NaN', () => {
    const v = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(summarize(v)).toEqual({ n: 100, median: 50, p95: 95 });
    expect(summarize([3, 1, 2])).toEqual({ n: 3, median: 2, p95: 3 });
    expect(summarize([]).n).toBe(0);
  });
});

describe('costRows', () => {
  const step = (kind, view, toggle) => ({ kind, view, toggle });
  const res = (s, ms, iv = [20, 20]) => ({ step: s, work: [ms, ms, ms], intervals: iv });
  it('기본 켜짐은 기준 − 끈 값, 기본 꺼짐은 켠 값 − 기준, 기준은 같은 시점 기준들의 평균', () => {
    const { rows, base } = costRows([
      res(step('warm', 'third'), 99),
      res(step('base', 'third'), 10),
      res(step('flip', 'third', T('반사', 'third', true)), 7),
      res(step('flip', 'third', T('일러스트', 'third', false)), 11.5),
      res(step('base', 'first'), 14),
      res(step('flip', 'first', T('헬멧', 'first', true)), 12),
      res(step('base', 'third'), 12),
    ]);
    expect(base).toEqual({ third: 11, first: 14 });
    const by = Object.fromEntries(rows.map((r) => [r.name, r]));
    expect(by['반사']).toMatchObject({ change: '끔', cost: 4, work: 7 });
    expect(by['일러스트']).toMatchObject({ change: '켬', cost: 0.5 });
    expect(by['헬멧']).toMatchObject({ change: '끔', cost: 2 });
    expect(rows).toHaveLength(6); // 준비는 표에 없음
    expect(rows[0].fps).toBe(50); // 간격 20 ms
  });
  it('마크다운: 머리 줄과 기능마다 한 줄', () => {
    const table = costRows([res(step('base', 'third'), 10), res(step('flip', 'third', T('반사')), 7)]);
    const md = toMarkdown(table, { gpu: 'Intel UHD', crowd: 14 });
    expect(md).toContain('Intel UHD');
    expect(md).toContain('| 반사 | 끔 | 7.00 | 7.00 | 3.00 | 50.00 |');
  });
});

describe('startBench', () => {
  it('단계마다 기능을 뒤집었다가 되돌리고, 늦게 켜진 기능은 준비가 끝날 때의 상태를 기본으로 봄', () => {
    let clock = 0;
    const state = { a: true, late: false };
    const toggles = ['a', 'late'].map((k) => ({ name: k, isOn: () => state[k], set: (on) => { state[k] = on; } }));
    const caps = [];
    const loop = { stats: () => ({ cap: 30 }), setCap: (c) => caps.push(c) };
    const gl = { readPixels: () => { clock += 5; }, RGBA: 0, UNSIGNED_BYTE: 0 }; // 프레임마다 GPU 5 ms
    let done = null;
    const run = startBench({ toggles, loop, gl, setView: () => {}, now: () => clock, cfg: { warmSec: 1, settleSec: 0.1, measureSec: 0.3 }, onDone: (d) => { done = d; } });
    const seen = [];
    const frame = run.wrap(() => { seen.push({ ...state }); });
    for (let f = 0; f < 1000 && !done; f++) {
      if (clock > 500) state.late = true; // 준비 도중에 켜짐(별처럼)
      frame(0.016, 0);
      clock += 11; // 그리기 사이 간격
    }
    expect(done).not.toBeNull();
    expect(caps).toEqual([60, 30]); // 측정 동안 60, 끝나면 되돌림
    expect(state).toEqual({ a: true, late: true }); // 모두 원래대로
    expect(seen.some((s) => !s.a)).toBe(true);
    expect(seen.some((s) => !s.late)).toBe(true); // late는 '끔'으로 잼(기본 켜짐으로 봄)
    const late = done.table.rows.find((r) => r.name === 'late');
    expect(late.change).toBe('끔');
    expect(done.table.rows[0].work).toBe(5); // 작업 = 그리기 + GPU 기다림
  });
});
