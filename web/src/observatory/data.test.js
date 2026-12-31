// 계약 테스트: contracts-1A 15절(제안) `/observatory` 응답을 화면이 어떻게 받는지.
// 기대값은 계약 규칙에서 계산한다(56블록 = 7일 × 8, 3시간 경계, 최근 것부터, 게이트와 결과의 짝).
import { describe, expect, it } from 'vitest';
import { BLOCK_MS, gateLine, kst, meanAbsError, parseEvents, parseObservatory, parseRetrains, parseSeries } from './data.js';
import { fakeObservatory } from './fake.js';

const NOW = Date.parse('2026-11-24T06:12:03Z');
const TO = Date.parse('2026-11-24T06:00:00Z');
const FROM = TO - 56 * BLOCK_MS;
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');

function series(overrides = {}) {
  const blocks = Array.from({ length: 56 }, (_, i) => ({
    target_start: iso(FROM + i * BLOCK_MS), forecast_kp: 2.5, actual_kp: 2.33, actual_status: 'definitive',
  }));
  return { from: iso(FROM), to: iso(TO), blocks, ...overrides };
}
const gate = (pass, failId = 'G2') => ({ pass, checks: ['G1', 'G2', 'G3', 'G4'].map((id) => ({ id, pass: pass || id !== failId, reason: `${id} 이유` })) });
const retrain = (o = {}) => ({ at: '2026-11-24T02:41:00Z', outcome: 'promotable', candidate_version: '2026-11-24-01',
  new_blocks: 8, gate: gate(true), run_url: 'https://github.com/o/r/actions/runs/1', ...o });
const event = (o = {}) => ({ at: '2026-11-24T02:52:00Z', kind: 'promote', from_version: '2026-11-23-01',
  to_version: '2026-11-24-01', ok: true, reason: '통과', run_url: null, ...o });

describe('series: 최근 7일 3시간 블록 56개', () => {
  it('정상 응답은 56블록을 오래된 순으로', () => {
    const r = parseSeries(series(), NOW);
    expect(r.ok).toBe(true);
    expect(r.value.blocks).toHaveLength(56);
    expect(r.value.blocks[0].t).toBe(FROM);
    expect(r.value.blocks[55].t).toBe(TO - BLOCK_MS);
  });
  it('블록 55개 / 57개는 거부', () => {
    const s55 = series(); s55.blocks.pop();
    const s57 = series(); s57.blocks.push({ ...s57.blocks[55] });
    expect(parseSeries(s55, NOW).ok).toBe(false);
    expect(parseSeries(s57, NOW).ok).toBe(false);
  });
  it('to가 3시간 경계가 아니거나, 지금 블록이 아니면 거부', () => {
    expect(parseSeries(series({ to: iso(TO + 60000), from: iso(FROM + 60000) }), NOW).ok).toBe(false);
    expect(parseSeries(series(), TO + BLOCK_MS).ok).toBe(false); // now가 다음 블록
    expect(parseSeries(series(), TO).ok).toBe(true); // now = 블록 시작 정각
    expect(parseSeries(series(), TO - 1000).ok).toBe(false); // to가 now보다 미래
  });
  it('블록 순서가 바뀌면 거부', () => {
    const s = series(); [s.blocks[3], s.blocks[4]] = [s.blocks[4], s.blocks[3]];
    expect(parseSeries(s, NOW).ok).toBe(false);
  });
  it('Kp 0 / 9 / null 허용, -0.01 / 9.01 / 문자열 거부', () => {
    for (const [v, want] of [[0, true], [9, true], [null, true], [-0.01, false], [9.01, false], ['2.5', false]]) {
      const s = series(); s.blocks[10].forecast_kp = v;
      expect(parseSeries(s, NOW).ok, `forecast_kp ${v}`).toBe(want);
    }
  });
  it('실제 Kp가 null이면 actual_status도 null, 값이 있으면 상태 3가지 중 하나', () => {
    const s1 = series(); s1.blocks[0].actual_kp = null; s1.blocks[0].actual_status = null;
    const s2 = series(); s2.blocks[0].actual_kp = null;
    const s3 = series(); s3.blocks[0].actual_status = null;
    const s4 = series(); s4.blocks[0].actual_status = 'guess';
    expect(parseSeries(s1, NOW).ok).toBe(true);
    expect(parseSeries(s2, NOW).ok).toBe(false);
    expect(parseSeries(s3, NOW).ok).toBe(false);
    expect(parseSeries(s4, NOW).ok).toBe(false);
  });
});

describe('retrains: 결과와 게이트의 짝', () => {
  it('게이트를 돌린 결과(gate_failed·parity_failed·promotable)는 gate 필수', () => {
    expect(parseRetrains([retrain()]).ok).toBe(true);
    expect(parseRetrains([retrain({ outcome: 'gate_failed', gate: gate(false) })]).ok).toBe(true);
    expect(parseRetrains([retrain({ outcome: 'parity_failed' })]).ok).toBe(true);
    expect(parseRetrains([retrain({ gate: null })]).ok).toBe(false);
  });
  it('gate_failed인데 pass:true / promotable인데 pass:false 는 거부', () => {
    expect(parseRetrains([retrain({ outcome: 'gate_failed' })]).ok).toBe(false);
    expect(parseRetrains([retrain({ gate: gate(false) })]).ok).toBe(false);
  });
  it('게이트를 안 돌린 결과(no_new_samples·no_gate·error)는 gate null만', () => {
    for (const outcome of ['no_new_samples', 'no_gate', 'error']) {
      expect(parseRetrains([retrain({ outcome, gate: null, candidate_version: null })]).ok, outcome).toBe(true);
      expect(parseRetrains([retrain({ outcome, gate: gate(true) })]).ok, outcome).toBe(false);
    }
  });
  it('pass와 조건들이 어긋나면 거부(합격인데 실패 조건 있음, 불합격인데 조건 없음)', () => {
    const g = gate(true); g.checks[1].pass = false;
    expect(parseRetrains([retrain({ gate: g })]).ok).toBe(false);
    expect(parseRetrains([retrain({ outcome: 'gate_failed', gate: { pass: false, checks: [] } })]).ok).toBe(false);
  });
  it('모르는 outcome 거부, 최근 것부터가 아니면 거부, 15개 거부', () => {
    expect(parseRetrains([retrain({ outcome: 'promoted' })]).ok).toBe(false);
    expect(parseRetrains([retrain({ at: '2026-11-22T02:00:00Z' }), retrain()]).ok).toBe(false);
    expect(parseRetrains(Array.from({ length: 14 }, () => retrain())).ok).toBe(true);
    expect(parseRetrains(Array.from({ length: 15 }, () => retrain())).ok).toBe(false);
  });
  it('빈 배열은 정상(기록 없음)', () => {
    expect(parseRetrains([])).toEqual({ ok: true, value: [] });
  });
  it('실행 링크는 https 또는 null', () => {
    expect(parseRetrains([retrain({ run_url: null })]).ok).toBe(true);
    expect(parseRetrains([retrain({ run_url: 'javascript:alert(1)' })]).ok).toBe(false);
  });
});

describe('events: 승격·롤백', () => {
  it('kind 3가지, 실패한 시도도 기록(ok:false)', () => {
    for (const kind of ['promote', 'rollback', 'reconcile']) expect(parseEvents([event({ kind })]).ok).toBe(true);
    expect(parseEvents([event({ ok: false, reason: '/predict 확인 실패 → 자동 복귀' })]).ok).toBe(true);
    expect(parseEvents([event({ kind: 'deploy' })]).ok).toBe(false);
  });
  it('버전 "none"에서 첫 승격 허용, 빈 문자열 거부', () => {
    expect(parseEvents([event({ from_version: 'none' })]).ok).toBe(true);
    expect(parseEvents([event({ from_version: '' })]).ok).toBe(false);
  });
  it('20개 / 21개', () => {
    expect(parseEvents(Array.from({ length: 20 }, () => event())).ok).toBe(true);
    expect(parseEvents(Array.from({ length: 21 }, () => event())).ok).toBe(false);
  });
});

describe('전체 응답: 부분별로 실패', () => {
  const full = () => ({ now: iso(NOW), model: { version: '2026-11-24-01', since: '2026-11-24T02:52:00Z' },
    series: series(), retrains: [retrain()], events: [event()] });
  it('정상', () => {
    const d = parseObservatory(full());
    expect([d.ok, d.model.ok, d.series.ok, d.retrains.ok, d.events.ok]).toEqual([true, true, true, true, true]);
    expect(d.model.value).toEqual({ version: '2026-11-24-01', since: Date.parse('2026-11-24T02:52:00Z') });
    expect(kst(d.model.value.since)).toBe('11/24 11:52');
  });
  it('series만 틀리면 나머지는 그대로 보인다', () => {
    const j = full(); j.series.blocks.pop();
    const d = parseObservatory(j);
    expect([d.model.ok, d.series.ok, d.retrains.ok, d.events.ok]).toEqual([true, false, true, true]);
  });
  it('모델 none이면 since는 null만', () => {
    const j = full(); j.model = { version: 'none', since: null };
    expect(parseObservatory(j).model.ok).toBe(true);
    j.model.since = '2026-11-24T02:52:00Z';
    expect(parseObservatory(j).model.ok).toBe(false);
  });
  it('now가 없거나 Z가 아닌 시각이면 전부 실패', () => {
    const j = full(); j.now = '2026-11-24T15:12:03+09:00';
    const d = parseObservatory(j);
    expect([d.ok, d.model.ok, d.series.ok]).toEqual([false, false, false]);
    expect(parseObservatory(null).ok).toBe(false);
  });
});

describe('화면 문구와 계산', () => {
  it('게이트 한 줄: 합격 / 불합격은 걸린 조건과 이유', () => {
    expect(gateLine({ gate: gate(true) })).toBe('합격 (G1·G2·G3·G4)');
    expect(gateLine({ gate: gate(false, 'G3') })).toBe('불합격 — G3 G3 이유');
    expect(gateLine({ gate: null })).toBe('게이트를 돌리지 않음');
  });
  it('평균 차이는 두 값이 다 있는 블록만', () => {
    const blocks = [{ forecast: 2, actual: 3 }, { forecast: 5, actual: 4.5 }, { forecast: null, actual: 1 }, { forecast: 1, actual: null }];
    expect(meanAbsError(blocks)).toEqual({ n: 2, mae: 0.75 });
    expect(meanAbsError([{ forecast: null, actual: 1 }])).toEqual({ n: 0, mae: null });
  });
  it('시각은 KST: 06:00Z → 15:00, 15:00Z → 다음 날 00:00', () => {
    expect(kst(Date.parse('2026-11-24T06:00:00Z'))).toBe('11/24 15:00');
    expect(kst(Date.parse('2026-11-24T15:00:00Z'))).toBe('11/25 00:00');
  });
});

describe('가짜 자료도 계약 형식', () => {
  it('여러 시각에서 모든 부분이 통과', () => {
    for (const t of [NOW, Date.parse('2026-11-20T00:00:00Z'), Date.parse('2026-11-20T02:59:59Z'), Date.parse('2026-11-24T23:59:00Z')]) {
      const d = parseObservatory(fakeObservatory(t));
      expect([d.ok, d.model.ok, d.series.ok, d.retrains.ok, d.events.ok], iso(t)).toEqual([true, true, true, true, true]);
      for (const r of d.retrains.value) expect(r.at).toBeLessThanOrEqual(t);
      for (const e of d.events.value) expect(e.at).toBeLessThanOrEqual(t);
    }
  });
});
