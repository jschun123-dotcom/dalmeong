// 계약(#195 개편): 운영 화면 상태등·큰 숫자·오늘 흐름 계산(deploy/ops/skin/ops.js). 기대값은 규칙에서:
// 서비스 넷 다 1 = 정상, 관측 수집 15분·60분, 예보 4시간·8시간, 24시간 자동 복귀, 디스크 75·85 %·7일 뒤 0 아래.
// web 이미지 빌드(deploy/ 없음)에서는 건너뜀 — check.sh·CI check에서 돈다.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

const SKIN = resolve(import.meta.dirname, '../../deploy/ops/skin');
const has = existsSync(`${SKIN}/ops.js`);
const ops = has ? await import(pathToFileURL(`${SKIN}/ops.js`).href) : {};
const queries = has ? JSON.parse(readFileSync(`${SKIN}/queries.json`, 'utf8')) : {};

const H = 3_600_000;
const NOW = Date.UTC(2026, 10, 23, 6, 0);
/** Grafana 프레임 하나: fields = [[이름, 종류, 라벨?]], cols = 열마다 값 */
const frame = (fields, cols) => ({ schema: { fields: fields.map(([name, type, labels]) => ({ name, type, labels })) }, data: { values: cols } });
const promRows = (pairs) => pairs.map(([labels, v]) => ({ labels, value: v }));

describe.skipIf(!has)('운영 화면 계산 (#195)', () => {
  it('요청 본문: 데이터 원본마다 한 요청(Grafana 규칙), Prometheus는 즉시 값, DB는 표, 설명 줄(_)은 빠짐', () => {
    const parts = ops.dsQueryBodies(queries, NOW);
    // 한 요청 안의 식은 모두 같은 데이터 원본(PR #261 세 번째 검토 ①)
    for (const p of parts) expect(new Set(p.body.queries.map((q) => q.datasource.uid)).size).toBe(1);
    const all = parts.flatMap((p) => p.body.queries);
    expect(all.map((q) => q.refId).sort()).toEqual(Object.keys(queries).filter((k) => k !== '_').sort());
    for (const p of parts) expect(p.refIds).toEqual(p.body.queries.map((q) => q.refId));
    const s = all.find((q) => q.refId === 'services');
    expect(s).toMatchObject({ instant: true, expr: queries.services.expr, datasource: { uid: 'prometheus' } });
    const f = all.find((q) => q.refId === 'forecast');
    expect(f).toMatchObject({ rawSql: queries.forecast.sql, format: 'table', datasource: { uid: 'dalmeong-db' } });
    expect(parts.map((p) => p.ds).sort()).toEqual(['db', 'prom']);
    for (const p of parts) expect(Number(p.body.to)).toBe(NOW);
    expect(ops.dsQueryBodies({ _: 'x', a: { ds: 'prom', expr: 'up' } }, NOW).map((p) => p.ds)).toEqual(['prom']);
  });
  it('응답 읽기: 라벨·값, 표 열 이름, 오류인 식은 null', () => {
    const r = ops.readResults({ results: {
      services: { frames: [frame([['Time', 'time'], ['Value', 'number', { job: 'api' }]], [[NOW], [1]])] },
      forecast: { frames: [frame([['issued_at', 'time'], ['status', 'string']], [[NOW - H], ['issued']])] },
      bad: { error: 'parse error', status: 400 },
    } });
    expect(r.services[0]).toMatchObject({ labels: { job: 'api' }, value: 1 });
    expect(r.forecast[0]).toMatchObject({ issued_at: NOW - H, status: 'issued' });
    expect(r.bad).toBeNull();
  });
  it('서비스 상태: 넷 다 1이면 정상, 하나 0이면 그 이름, 못 읽으면 모름', () => {
    const all = promRows([[{ job: 'api' }, 1], [{ job: 'room' }, 1], [{ job: 'node' }, 1], [{ job: 'prometheus' }, 1]]);
    expect(ops.serviceLight(all).level).toBe('ok');
    const one = promRows([[{ job: 'api' }, 1], [{ job: 'room' }, 0]]);
    expect(ops.serviceLight(one)).toMatchObject({ level: 'bad', detail: 'room' });
    expect(ops.serviceLight(null).level).toBe('unknown');
  });
  it('수집 상태: 관측(obs) 15분까지 정상, 60분까지 늦음, 넘으면 멈춤 — 사진 바퀴는 보지 않음', () => {
    const at = (m) => promRows([[{ step: 'obs' }, m], [{ step: 'image_earth_global' }, 999]]);
    expect(ops.collectLight(at(15)).level).toBe('ok');
    expect(ops.collectLight(at(16)).level).toBe('warn');
    expect(ops.collectLight(at(60)).level).toBe('warn');
    expect(ops.collectLight(at(61)).level).toBe('bad');
    expect(ops.collectLight(promRows([[{ step: 'sun' }, 1]])).level).toBe('unknown');
    // 경계 바로 뒤 소수 지연(PR #261 세 번째 검토 ②): 반올림하면 15분·60분이 되지만 판정은 원래 값으로
    expect(ops.collectLight(at(15.48))).toMatchObject({ level: 'warn', detail: '15분 전' });
    expect(ops.collectLight(at(60.48))).toMatchObject({ level: 'bad', detail: '60분 전' });
    expect(ops.collectLight(at(14.6))).toMatchObject({ level: 'ok', detail: '15분 전' });
  });
  it('예보 상태: issued 4시간 안 정상, 입력 없음·4~8시간 노랑, 8시간 넘으면 멈춤', () => {
    const f = (h, status = 'issued') => ops.forecastLight([{ issued_at: NOW - h * H, status }], NOW);
    expect(f(4).level).toBe('ok');
    expect(f(4.5).level).toBe('warn');
    expect(f(1, 'input_missing')).toMatchObject({ level: 'warn', text: '입력 없음' });
    expect(f(8.1).level).toBe('bad');
    expect(ops.forecastLight(null, NOW).level).toBe('unknown');
  });
  it('배포 상태: 24시간 자동 복귀가 없으면 정상, 있으면 빨강', () => {
    expect(ops.deployLight([]).level).toBe('ok');
    expect(ops.deployLight([{ at: NOW, to_version: 'v0.9.0' }])).toMatchObject({ level: 'bad', detail: 'v0.9.0' });
  });
  it('큰 숫자: 접속 인원·현재 모델·마지막 재학습 이름·배포 버전', () => {
    const n = ops.bigNumbers({
      clients: promRows([[{}, 3]]),
      versions: promRows([[{ app_version: 'v0.9.1', model_version: 'm-20261122' }, 1]]),
      lastRun: [{ at: NOW, outcome: 'gate_failed' }],
    });
    expect(n).toMatchObject({ clients: '3', model: 'm-20261122', app: 'v0.9.1', lastRun: '게이트 불합격' });
    expect(ops.bigNumbers({})).toMatchObject({ clients: '–', model: '–', app: '–', lastRun: '–' });
  });
  it('오늘 흐름: 수집 → 재학습 → 게이트 → 승격·배포 순서, 새 표본 부족이면 게이트 건너뜀, 합격·승격은 초록', () => {
    const base = { todayCollect: [{ ok: 280, fail: 0, last: NOW }], todayEvent: [] };
    const skip = ops.todayFlow({ ...base, todayRun: [{ at: NOW, outcome: 'no_new_samples' }] });
    expect(skip.map((s) => s.name)).toEqual(['수집', '재학습', '게이트', '승격·배포']);
    expect(skip.map((s) => s.level)).toEqual(['ok', 'idle', 'idle', 'idle']);
    expect(skip[2].text).toBe('건너뜀');
    const pass = ops.todayFlow({ ...base, todayRun: [{ at: NOW, outcome: 'promotable', new_blocks: 8 }],
      todayEvent: [{ at: NOW, kind: 'promote', ok: true, to_version: 'm-2' }] });
    expect(pass.map((s) => s.level)).toEqual(['ok', 'ok', 'ok', 'ok']);
    expect(pass[3].text).toBe('승격 m-2');
    const fail = ops.todayFlow({ ...base, todayRun: [{ at: NOW, outcome: 'gate_failed', new_blocks: 8 }] });
    expect(fail[2]).toMatchObject({ level: 'warn', text: '게이트 불합격' });
    const none = ops.todayFlow({ ...base, todayRun: [] });
    expect(none[1].text).toBe('아직');
    expect(ops.todayFlow({ todayCollect: [{ ok: 0, fail: 3 }], todayRun: [], todayEvent: [] })[0].level).toBe('bad');
  });
  it('서비스 상태(Codex e392c36 지적 2): 네 job 중 빠진 것이 있으면 노랑(빠진 이름), 같은 job 여러 줄은 하나라도 0이면 멈춤', () => {
    expect(ops.REQUIRED_JOBS).toEqual(['api', 'room', 'node', 'prometheus']);
    const three = promRows([[{ job: 'api' }, 1], [{ job: 'room' }, 1], [{ job: 'node' }, 1]]);
    expect(ops.serviceLight(three)).toMatchObject({ level: 'warn', detail: 'prometheus' });
    expect(ops.serviceLight([])).toMatchObject({ level: 'warn', detail: 'api, room, node, prometheus' });
    const dup = promRows([[{ job: 'api' }, 1], [{ job: 'api' }, 0], [{ job: 'room' }, 1], [{ job: 'node' }, 1], [{ job: 'prometheus' }, 1]]);
    expect(ops.serviceLight(dup)).toMatchObject({ level: 'bad', detail: 'api' });
    const dupOk = promRows([[{ job: 'api' }, 1], [{ job: 'api' }, 1], [{ job: 'room' }, 1], [{ job: 'node' }, 1], [{ job: 'prometheus' }, 1]]);
    expect(ops.serviceLight(dupOk).level).toBe('ok');
  });
  it('no_gate = 게이트 자체 오류(계약 1A): 오늘 흐름 게이트 빨강 "게이트 오류", 마지막 재학습도 "게이트 오류"(Codex e392c36 지적 1)', () => {
    const f = ops.todayFlow({ todayCollect: [{ ok: 280, fail: 0, last: NOW }], todayEvent: [], todayRun: [{ at: NOW, outcome: 'no_gate', new_blocks: 8 }] });
    expect(f[2]).toMatchObject({ level: 'bad', text: '게이트 오류' });
    expect(f[1].level).toBe('ok'); // 학습은 했음
    expect(ops.bigNumbers({ lastRun: [{ at: NOW, outcome: 'no_gate' }] }).lastRun).toBe('게이트 오류');
  });
  it('조회 실패(Codex e392c36 지적 3): 상태등·흐름·디스크 모두 회색, 시각 칸에 마지막 확인 시각, 큰 숫자는 흐리게', () => {
    const v = ops.failureView(NOW);
    expect(Object.keys(v.lights)).toEqual(['service', 'collect', 'forecast', 'deploy']);
    expect(Object.values(v.lights).every((l) => l.level === 'unknown')).toBe(true);
    expect(v.flow.map((s) => s.name)).toEqual(['수집', '재학습', '게이트', '승격·배포']);
    expect(v.flow.every((s) => s.level === 'unknown')).toBe(true);
    expect(v.disk.level).toBe('unknown');
    expect(v.when).toContain(`마지막 확인 ${ops.clock(NOW)}`);
    expect(v.stale).toBe(true);
    const never = ops.failureView(null);
    expect(never.when).not.toContain('마지막 확인');
    expect(never.stale).toBe(false);
  });
  it('조회 실패 처리가 화면에 연결됨: 5xx도 실패로, 실패 때 failureView로 그리고 성공 때 시각 기억', () => {
    const html = readFileSync(`${SKIN}/index.html`, 'utf8');
    expect(html).toMatch(/combineResponses\(parts\);[\s\S]*if \(kind === 'fail'\) throw/);
    expect(html).toMatch(/dsQueryBodies\(queries, Date\.now\(\)\)[\s\S]*await runners\[ds\]\('\/grafana\/api\/ds\/query'/);
    expect(html).toMatch(/catch \(e\) \{[\s\S]*failureView\(lastOkAt\)[\s\S]*data-light/);
    expect(html).toMatch(/lastOkAt = now;/);
  });
  it('디스크: 75 % 노랑, 85 % 빨강, 7일 뒤 여유가 0 아래면 빨강', () => {
    const d = (u, w) => ops.diskLine({ disk: promRows([[{}, u]]), diskWeek: promRows([[{}, w]]) });
    expect(d(0.5, 10e9).level).toBe('ok');
    expect(d(0.74, 10e9).level).toBe('ok');
    expect(d(0.75, 10e9).level).toBe('warn');
    expect(d(0.85, 10e9).level).toBe('bad');
    expect(d(0.5, -1).level).toBe('bad');
  });

  // ── PR #261 검토 ①: 조회 제한 시간·앞 조회 끊기 ──
  /** 응답이 멈춘 가짜 fetch: 끊기면(signal) 실패, 아니면 영영 기다림. hang = false면 바로 응답 */
  const fakeFetch = () => {
    const calls = [];
    const fn = (url, init) => new Promise((resolve, reject) => {
      const c = { init, aborted: false };
      calls.push(c);
      init.signal.addEventListener('abort', () => { c.aborted = true; reject(new Error('abort')); });
      if (!fn.hang) resolve({ status: 200, json: async () => ({ results: {} }) });
    });
    fn.hang = true;
    return { fn, calls };
  };
  it('① 응답이 멈추면 제한 시간에 끊겨 실패(→ 회색), 제한 시간은 30초 바퀴보다 짧음', async () => {
    vi.useFakeTimers();
    try {
      const { fn, calls } = fakeFetch();
      const run = ops.createQueryRunner(fn, 10_000);
      const p = run('/q', {});
      const done = expect(p).rejects.toThrow();
      await vi.advanceTimersByTimeAsync(9_999);
      expect(calls[0].aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(1);
      await done;
      expect(calls[0].aborted).toBe(true);
      expect(ops.QUERY_TIMEOUT_MS).toBeLessThan(30_000);
    } finally { vi.useRealTimers(); }
  });
  it('① 앞 조회가 안 끝났는데 새 조회 → 앞 것은 끊김(요청이 쌓이지 않음), 새 것은 정상', async () => {
    const { fn, calls } = fakeFetch();
    const run = ops.createQueryRunner(fn, 10_000);
    const first = run('/q', {});
    const firstDone = expect(first).rejects.toThrow();
    fn.hang = false;
    const second = await run('/q', {});
    await firstDone;
    expect(calls.map((c) => c.aborted)).toEqual([true, false]);
    expect(second).toEqual({ status: 200, json: { results: {} } });
  });

  // ── PR #261 검토 ②: results가 있는 400은 그 칸만 회색 ──
  it('② 응답 종류: 2xx ok, 401 login, results 있는 400 partial, 그 밖 fail', () => {
    expect(ops.responseKind(200, {})).toBe('ok');
    expect(ops.responseKind(401, {})).toBe('login');
    expect(ops.responseKind(400, { results: { A: { error: 'x' } } })).toBe('partial');
    expect(ops.responseKind(400, { results: {} })).toBe('fail');
    expect(ops.responseKind(400, { message: 'bad' })).toBe('fail');
    expect(ops.responseKind(500, { results: { A: {} } })).toBe('fail');
    expect(ops.responseKind(502, null)).toBe('fail');
  });
  it('② 일부 실패 400: 정상 조회(서비스)는 초록, 실패 조회(수집)만 회색', () => {
    const json = { results: {
      services: { status: 200, frames: [frame([['job', 'string'], ['Value', 'number']], [['api', 'room', 'node', 'prometheus'], [1, 1, 1, 1]])] },
      collectLag: { status: 400, error: 'parse error' },
    } };
    expect(ops.responseKind(400, json)).toBe('partial');
    const res = ops.readResults(json);
    expect(ops.serviceLight(res.services).level).toBe('ok');
    expect(res.collectLag).toBeNull();
    expect(ops.collectLight(res.collectLag).level).toBe('unknown');
  });
  it('원본별 응답 합치기(PR #261 세 번째 검토 ①): 한 원본 실패는 그 식만 null, 모두 실패면 fail, 401이면 login', () => {
    const promOk = { refIds: ['services'], status: 200, json: { results: {
      services: { frames: [frame([['job', 'string'], ['Value', 'number']], [['api', 'room', 'node', 'prometheus'], [1, 1, 1, 1]])] } } } };
    const dbOk = { refIds: ['forecast'], status: 200, json: { results: {
      forecast: { frames: [frame([['issued_at', 'time'], ['status', 'string']], [[NOW - H], ['issued']])] } } } };
    const dbDown = { refIds: ['forecast', 'reverts'], status: 500, json: { message: 'db down' } };
    const both = ops.combineResponses([promOk, dbOk]);
    expect(both.kind).toBe('ok');
    expect(ops.serviceLight(both.results.services).level).toBe('ok');
    expect(ops.forecastLight(both.results.forecast, NOW).level).toBe('ok');
    const half = ops.combineResponses([promOk, dbDown]);
    expect(half.kind).toBe('ok');
    expect(ops.serviceLight(half.results.services).level).toBe('ok');
    expect(half.results.forecast).toBeNull();
    expect(half.results.reverts).toBeNull();
    expect(ops.combineResponses([{ ...promOk, status: 0, json: null }, dbDown]).kind).toBe('fail');
    expect(ops.combineResponses([{ ...promOk, status: 401, json: {} }, dbOk]).kind).toBe('login');
    // 응답에 빠진 식도 null(모름)
    expect(ops.combineResponses([{ refIds: ['services', 'up2'], status: 200, json: promOk.json }]).results.up2).toBeNull();
  });
});

// ── #310: 모델 칸(/api/observatory, contracts-1A 15절) · #323 설명 삭제 ──
describe.skipIf(!has)('운영 화면 모델 칸 (#310)', () => {
  const html = has ? readFileSync(`${SKIN}/index.html`, 'utf8') : '';
  it('설명 없음(#323): 화면에 data-help·설명 칸이 없고 HELP를 내보내지 않음', () => {
    expect(html).not.toMatch(/data-help|class="help"|무엇|읽기/);
    expect(ops.HELP).toBeUndefined();
    const dash = JSON.parse(readFileSync(resolve(SKIN, '../grafana/dashboards/dalmeong-ops.json'), 'utf8'));
    for (const p of dash.panels) expect(p.description, p.title).toBeUndefined();
  });
  it('판정 기준 숫자 = 대시보드 thresholds', () => {
    // 대시보드 JSON의 thresholds와 같은지(패널 id: 4 응답, 5 오류, 6 CPU, 9 메모리, 3 수집, 8 예보 오차, 디스크는 제목)
    const dash = JSON.parse(readFileSync(resolve(SKIN, '../grafana/dashboards/dalmeong-ops.json'), 'utf8'));
    const steps = (p) => p.fieldConfig.defaults.thresholds.steps.map((s) => s.value).filter((v) => v != null);
    const byId = (id) => dash.panels.find((p) => p.id === id);
    expect(steps(byId(4))).toEqual(ops.LIMITS.latency);
    expect(steps(byId(5))).toEqual(ops.LIMITS.errors);
    expect(steps(byId(6))).toEqual(ops.LIMITS.cpu);
    expect(steps(byId(9))).toEqual(ops.LIMITS.memory);
    expect(steps(byId(3))).toEqual(ops.LIMITS.collectGraph);
    expect(steps(byId(8))).toEqual(ops.LIMITS.kpError);
    expect(steps(dash.panels.find((p) => p.title === '디스크'))).toEqual(ops.LIMITS.disk);
  });
  it('모델 칸: 응답이 없으면(실패·null) 넷 다 자료 없음·회색, 목록·선은 비어 있음', () => {
    for (const json of [null, undefined, 'x']) {
      const v = ops.modelView(json);
      for (const k of ['modelNow', 'retrain', 'events', 'kp']) {
        expect(v[k].big, k).toBe(ops.NO_DATA);
        expect(v[k].level, k).toBe('unknown');
      }
      expect(v.retrain.list).toEqual([]);
      expect(v.events.list).toEqual([]);
      expect(v.kp.forecast).toEqual([]);
    }
  });
  const T0 = Date.parse('2026-11-17T06:00:00Z');
  const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
  const blocks = Array.from({ length: 56 }, (_, i) => ({
    target_start: iso(T0 + i * 3 * H), forecast_kp: i === 55 ? null : 2, actual_kp: i >= 54 ? null : 3, actual_status: i >= 54 ? null : 'definitive',
  }));
  const gate = (pass, c, b) => ({ pass, checks: [{ id: 'G1', pass, reason: `후보 ${c} < 기준선 ${b}` }] });
  const run = (at, outcome, g, extra = {}) => ({ at, outcome, candidate_version: g ? '2026-11-24-01' : null, new_blocks: g ? 8 : 0, gate: g, run_url: null, ...extra });
  const ev = (at, kind, ok, from_version = 'a', to_version = 'b') => ({ at, kind, from_version, to_version, ok, reason: '확인', run_url: null });
  // 계약 15절에 맞는 응답(Codex b8011ac: 예전 시험은 run_url·reason 없는 응답을 정상으로 봤음)
  const sample = {
    now: '2026-11-24T06:12:03Z',
    model: { version: '2026-11-23-01', since: '2026-11-23T02:52:10Z' },
    series: { from: iso(T0), to: iso(T0 + 7 * 24 * H), blocks },
    retrains: [
      run('2026-11-24T02:41:00Z', 'gate_failed', gate(false, '0.912', '0.850')),
      run('2026-11-23T02:41:00Z', 'promotable', gate(true, '0.812', '0.950')),
      run('2026-11-22T02:41:00Z', 'no_new_samples', null),
      run('2026-11-21T02:41:00Z', 'no_gate', null, { candidate_version: 'x', new_blocks: 8 }),
      run('2026-11-20T02:41:00Z', 'error', null),
    ],
    events: [
      ev('2026-11-23T02:52:10Z', 'promote', true, '2026-11-20-01', '2026-11-23-01'),
      ev('2026-11-22T00:00:00Z', 'rollback', false),
      ev('2026-11-01T00:00:00Z', 'auto_revert', true, 'v0.9.0', 'v0.8.0'),
    ],
  };
  const withPart = (k, v) => ({ ...sample, [k]: v });
  it('모델 칸: 지금 모델·재학습 실행마다(결과·까닭·RMSE)·시간선 자리·Kp 평균 차이', () => {
    const c = ops.checkObservatory(sample);
    expect(Object.values(c).every((p) => p.ok)).toBe(true);
    const v = ops.modelView(sample);
    expect(v.modelNow).toMatchObject({ big: '2026-11-23-01', level: 'ok' });
    expect(v.retrain.big).toBe('게이트 불합격');
    expect(v.retrain.list.map((r) => [r.name, r.level, r.why])).toEqual([
      ['게이트 불합격', 'warn', 'RMSE 0.912 (기준선 0.850) · 기존 모델 유지'],
      ['합격', 'ok', 'RMSE 0.812 (기준선 0.950)'],
      ['새 표본 부족', 'idle', '학습 안 함(새 자료가 모자람)'],
      ['게이트 오류', 'bad', '학습 뒤 게이트가 판정을 못 냄'],
      ['실행 오류', 'bad', '재학습 실행 중 멈춤'],
    ]);
    // 시간선: from~to 사이 비율, 범위 밖(11/1)은 null. 승격 초록, 실패한 시도 빨강, 자동 복귀 노랑
    // 시간선 = 응답 now까지 7일(Codex 2/2 지적 1)
    const to = Date.parse(sample.now), from = to - 7 * 24 * H;
    expect(v.events.list[0].pos).toBeCloseTo((Date.parse('2026-11-23T02:52:10Z') - from) / (to - from), 6);
    expect(v.events.list.map((e) => [e.name, e.level, e.pos === null])).toEqual([['승격', 'ok', false], ['롤백', 'bad', false], ['자동 복귀', 'warn', true]]);
    // Kp: 둘 다 있는 블록 54개, 차이 |2 − 3| = 1 → 평균 1.00(1 이하 정상)
    expect(v.kp).toMatchObject({ big: '평균 차이 1.00', level: 'ok', detail: '54개 블록 비교', mae: 1 });
    expect(v.kp.forecast).toHaveLength(56);
  });
  it('시간선 끝 = 지금(now): 지금 3시간 블록 안의 승격·롤백도 점으로, 최근 변경 기록 5건(Codex 2/2 지적 1)', () => {
    // now 06:12:03, 지금 블록 시작(series.to) 06:00 — 06:05 승격·06:12:03 롤백은 예전에는 시간선 밖이었음
    const inBlock = [ev('2026-11-24T06:12:03Z', 'rollback', true), ev('2026-11-24T06:05:00Z', 'promote', true)];
    const v = ops.modelView(withPart('events', inBlock));
    const to = Date.parse(sample.now), from = to - 7 * 24 * H;
    expect(v.events.list[0].pos).toBe(1);
    expect(v.events.list[1].pos).toBeCloseTo((Date.parse('2026-11-24T06:05:00Z') - from) / (to - from), 9);
    expect(v.events.list.every((e) => e.pos !== null)).toBe(true);
    // 7일보다 앞은 점 없음(목록에는 남음)
    const old = ops.modelView(withPart('events', [ev(new Date(from - 1000).toISOString().replace('.000Z', 'Z'), 'promote', true)]));
    expect(old.events.list[0].pos).toBeNull();
    expect(old.events.recent).toHaveLength(1);
    // 최근 5건까지만, 최근 것부터
    const many = Array.from({ length: 8 }, (_, i) => ev(new Date(to - (i + 1) * H).toISOString().replace('.000Z', 'Z'), i % 2 ? 'rollback' : 'promote', true));
    const m = ops.modelView(withPart('events', many)).events;
    expect(m.recent).toHaveLength(ops.EVENT_ROWS);
    expect(m.recent.map((e) => e.name)).toEqual(['승격', '롤백', '승격', '롤백', '승격']);
    expect(ops.modelView(null).events.recent).toEqual([]);
  });
  it('재학습: 게이트를 돌렸는데 G1 RMSE를 못 읽으면 RMSE 기록 없음을 따로 보임', () => {
    const noRmse = { pass: true, checks: [{ id: 'G2', pass: true, reason: '첫 모델' }] };
    const v = ops.modelView(withPart('retrains', [run('2026-11-24T02:41:00Z', 'promotable', noRmse)]));
    expect(v.retrain.list[0]).toMatchObject({ name: '합격', why: 'RMSE 기록 없음', rmse: null });
  });
  // 계약 15절 테스트 경계값 표 — 틀린 부분만 '자료 오류'(빨강), 나머지는 그대로
  const broken = (k, value, card) => {
    const v = ops.modelView(withPart(k, value));
    expect(v[card].big, `${k}`).toBe(ops.DATA_ERROR);
    expect(v[card].level).toBe('bad');
    for (const other of ['modelNow', 'retrain', 'events', 'kp'].filter((x) => x !== card)) expect(v[other].big, other).not.toBe(ops.DATA_ERROR);
    return v[card];
  };
  it('series: 블록 55·57개, 순서 바뀜, Kp 범위 밖·글자, 실제 Kp와 상태 짝 어긋남, to가 지금 블록 아님 → Kp 칸만 자료 오류', () => {
    const S = sample.series;
    expect(broken('series', { ...S, blocks: blocks.slice(1) }, 'kp').detail).toContain('55개');
    broken('series', { ...S, blocks: [...blocks, blocks[55]] }, 'kp');
    const swapped = [...blocks]; [swapped[3], swapped[4]] = [swapped[4], swapped[3]];
    broken('series', { ...S, blocks: swapped }, 'kp');
    for (const kp of [-0.01, 9.01, '2.5']) broken('series', { ...S, blocks: blocks.map((b, i) => (i === 0 ? { ...b, forecast_kp: kp } : b)) }, 'kp');
    for (const kp of [0, 9]) expect(ops.checkObservatory(withPart('series', { ...S, blocks: blocks.map((b, i) => (i === 0 ? { ...b, forecast_kp: kp } : b)) })).series.ok).toBe(true);
    broken('series', { ...S, blocks: blocks.map((b, i) => (i === 0 ? { ...b, actual_status: null } : b)) }, 'kp');
    broken('series', { ...S, blocks: blocks.map((b, i) => (i === 55 ? { ...b, actual_status: 'definitive' } : b)) }, 'kp');
    const earlier = { from: iso(T0 - 3 * H), to: iso(T0 + 7 * 24 * H - 3 * H), blocks: blocks.map((b, i) => ({ ...b, target_start: iso(T0 - 3 * H + i * 3 * H) })) };
    expect(broken('series', earlier, 'kp').detail).toContain('지금 블록');
  });
  it('retrains: outcome과 gate.pass 불일치, 게이트 안 돌린 결과에 gate, 15개, 최근 것부터 아님, javascript: 링크 → 재학습 칸만 자료 오류', () => {
    broken('retrains', [run('2026-11-24T02:41:00Z', 'gate_failed', gate(true, '1', '2'))], 'retrain');
    broken('retrains', [run('2026-11-24T02:41:00Z', 'promotable', gate(false, '1', '2'))], 'retrain');
    for (const o of ['no_new_samples', 'no_gate', 'error']) broken('retrains', [run('2026-11-24T02:41:00Z', o, gate(true, '1', '2'))], 'retrain');
    broken('retrains', [run('2026-11-24T02:41:00Z', 'promotable', { pass: true, checks: [{ id: 'G1', pass: false, reason: 'x' }] })], 'retrain');
    broken('retrains', [run('2026-11-24T02:41:00Z', 'gate_failed', { pass: false, checks: [] })], 'retrain');
    const many = (n) => Array.from({ length: n }, (_, i) => run(iso(Date.parse('2026-11-24T00:00:00Z') - i * 24 * H), 'no_new_samples', null));
    expect(ops.checkObservatory(withPart('retrains', many(14))).retrains.ok).toBe(true);
    broken('retrains', many(15), 'retrain');
    broken('retrains', [...sample.retrains].reverse(), 'retrain');
    broken('retrains', [run('2026-11-24T02:41:00Z', 'no_new_samples', null, { run_url: 'javascript:alert(1)' })], 'retrain');
    expect(ops.checkObservatory(withPart('retrains', [run('2026-11-24T02:41:00Z', 'no_new_samples', null, { run_url: 'https://github.com/x' })])).retrains.ok).toBe(true);
  });
  it('events: 21개, 최근 것부터 아님, 모르는 kind → 시간선 칸만 자료 오류. model: none + since → 지금 모델 칸만', () => {
    const many = (n) => Array.from({ length: n }, (_, i) => ev(iso(Date.parse('2026-11-24T00:00:00Z') - i * H), 'promote', true));
    expect(ops.checkObservatory(withPart('events', many(20))).events.ok).toBe(true);
    broken('events', many(21), 'events');
    broken('events', [...sample.events].reverse(), 'events');
    broken('events', [ev('2026-11-23T00:00:00Z', 'deploy', true)], 'events');
    broken('model', { version: 'none', since: '2026-11-23T00:00:00Z' }, 'modelNow');
    expect(ops.modelView(withPart('model', { version: 'none', since: null })).modelNow).toMatchObject({ big: '모델 없음', level: 'bad' });
  });
  it('now가 없거나 Z 시각이 아니면 넷 다 자료 오류', () => {
    for (const now of [undefined, '2026-11-24T06:12:03+09:00', 'x']) {
      const v = ops.modelView({ ...sample, now });
      for (const k of ['modelNow', 'retrain', 'events', 'kp']) expect(v[k].big, k).toBe(ops.DATA_ERROR);
    }
  });
  it('기록이 비면 기록 없음, Kp 차이가 2 넘으면 빨강', () => {
    const empty = ops.modelView({ ...sample, retrains: [], events: [] });
    expect(empty.retrain.big).toBe('기록 없음');
    expect(empty.events.big).toBe('기록 없음');
    const worse = blocks.map((b) => ({ ...b, actual_kp: b.actual_kp === null ? null : 5 }));
    expect(ops.modelView(withPart('series', { ...sample.series, blocks: worse })).kp.level).toBe('bad'); // |2 − 5| = 3 > 2
  });
  it('Kp 선: 0 아래·9 위, null에서 끊김', () => {
    expect(ops.kpPath([0, 9], 100, 90)).toBe('M0 90L100 0');
    expect(ops.kpPath([0, null, 9], 100, 90)).toBe('M0 90M100 0');
    expect(ops.kpPath([4.5], 100, 90)).toBe('');
  });
  it('게이트 RMSE 읽기: G1 이유에서 후보·기준선, 없으면 null', () => {
    expect(ops.gateRmse({ checks: [{ id: 'G1', pass: true, reason: '후보 0.812 < 기준선 0.950' }] })).toEqual({ candidate: 0.812, baseline: 0.95 });
    expect(ops.gateRmse(null)).toBeNull();
    expect(ops.gateRmse({ checks: [{ id: 'G2', reason: '후보 0.8 <= 운영 0.9 + 0.01' }] })).toBeNull();
  });
  it('모델 칸이 화면에 연결됨: /api/observatory를 8초 제한으로 읽고 200이 아니면 null(자료 없음)', () => {
    expect(ops.OBSERVATORY_URL).toBe('/api/observatory');
    expect(ops.OBSERVATORY_TIMEOUT_MS).toBe(8000);
    expect(html).toMatch(/createQueryRunner\(\(u, i\) => fetch\(u, i\), OBSERVATORY_TIMEOUT_MS\)/);
    expect(html).toMatch(/if \(r\.status === 200\) json = r\.json;[\s\S]*drawModel\(modelView\(json\)\)/);
  });
});
