// 달멍 운영 화면(#195 개편)의 계산 — DOM 없음, 계약 테스트 대상(web/src/ops-skin.test.js).
// 상태등·큰 숫자·오늘 흐름은 이 파일이 Grafana 조회 결과(/grafana/api/ds/query, 데이터 원본마다 한 요청)를 읽어 정한다. 그래프는 index.html이 끼움.
// 색은 운영 화면 관례 그대로: ok 초록, warn 노랑, bad 빨강, unknown 회색(못 읽음), idle 옅게(오늘 아직 없음)

const PROM = { type: 'prometheus', uid: 'prometheus' };
const DB = { type: 'grafana-postgresql-datasource', uid: 'dalmeong-db' };

/**
 * queries.json → 데이터 원본별 ds/query 요청 본문 목록(PR #261 세 번째 검토 ①).
 * Grafana 일반 조회(/api/ds/query)는 한 요청 안의 식이 같은 데이터 원본이어야 해서 Prometheus 즉시 값·DB 표를 따로 묻는다.
 * 반환 [{ ds: 'prom' | 'db', refIds, body }] — 식이 없는 원본은 빠짐
 */
export function dsQueryBodies(queries, nowMs) {
  const groups = { prom: [], db: [] };
  for (const [refId, q] of Object.entries(queries)) {
    if (refId === '_') continue;
    if (q.ds === 'prom') groups.prom.push({ refId, datasource: PROM, expr: q.expr, instant: true, range: false, format: 'table' });
    else groups.db.push({ refId, datasource: DB, rawSql: q.sql, format: 'table', rawQuery: true });
  }
  return Object.entries(groups).filter(([, list]) => list.length).map(([ds, list]) => ({
    ds, refIds: list.map((q) => q.refId), body: { queries: list, from: String(nowMs - 3_600_000), to: String(nowMs) },
  }));
}

/**
 * 데이터 원본별 응답 합치기(PR #261 세 번째 검토 ①): [{ refIds, status, json }] → { kind, results }.
 * kind: 하나라도 401이면 'login', 모든 원본이 실패면 'fail'(화면 전체 회색), 그 밖 'ok'.
 * results: readResults를 합친 것 — 실패한 원본의 식은 모두 null(그 칸만 회색)
 */
export function combineResponses(parts) {
  const results = {};
  let failed = 0;
  let login = false;
  for (const { refIds, status, json } of parts) {
    const kind = responseKind(status, json);
    if (kind === 'login') login = true;
    if (kind === 'login' || kind === 'fail') {
      failed++;
      for (const id of refIds) results[id] = null;
      continue;
    }
    const got = readResults(json);
    for (const id of refIds) results[id] = id in got ? got[id] : null;
  }
  return { kind: login ? 'login' : failed === parts.length ? 'fail' : 'ok', results };
}

/**
 * ds/query 응답 → { refId: 줄 목록 | null(그 식이 오류) }. 줄 = { 열 이름: 값 }, 라벨이 있으면 labels, 숫자 값 열이 있으면 value
 * (Grafana 프레임: schema.fields[i].name·type·labels, data.values[i][j]. Prometheus 즉시 값 표는 라벨이 열로 오기도 함)
 */
export function readResults(json) {
  const out = {};
  for (const [refId, r] of Object.entries(json?.results ?? {})) {
    if (r.error || (r.status && r.status >= 400)) { out[refId] = null; continue; }
    const rows = [];
    for (const f of r.frames ?? []) {
      const fields = f.schema?.fields ?? [];
      const cols = f.data?.values ?? [];
      const n = cols[0]?.length ?? 0;
      const valueField = fields.find((fd) => fd.type === 'number' && fd.name !== 'Time');
      for (let j = 0; j < n; j++) {
        const row = { labels: {} };
        fields.forEach((fd, i) => {
          row[fd.name] = cols[i]?.[j];
          if (fd.labels) Object.assign(row.labels, fd.labels);
          if (fd.type === 'string') row.labels[fd.name] = cols[i]?.[j];
        });
        if (valueField) row.value = row[valueField.name];
        rows.push(row);
      }
    }
    out[refId] = rows;
  }
  return out;
}

/** 조회 한 번의 제한 시간(ms). 30초 바퀴보다 짧게 — 멈춘 응답이 다음 바퀴까지 남지 않게(PR #261 검토 ①) */
export const QUERY_TIMEOUT_MS = 10_000;

/**
 * 조회 실행기(PR #261 검토 ①): 새 조회를 시작하면 아직 안 끝난 앞 조회는 끊고(요청이 쌓이지 않음),
 * timeoutMs 안에 응답·본문을 다 못 받으면 끊어서 실패(→ 화면은 회색). 반환 run(url, init) → { status, json }
 */
export function createQueryRunner(fetchFn, timeoutMs = QUERY_TIMEOUT_MS, timers = globalThis) {
  let current = null;
  return async function run(url, init = {}) {
    current?.abort();
    const ctl = new AbortController();
    current = ctl;
    const timer = timers.setTimeout(() => ctl.abort(), timeoutMs);
    try {
      const r = await fetchFn(url, { ...init, signal: ctl.signal });
      const json = await r.json().catch(() => ({}));
      if (ctl.signal.aborted) throw new Error('조회 끊김');
      return { status: r.status, json };
    } finally {
      timers.clearTimeout(timer);
      if (current === ctl) current = null;
    }
  };
}

/**
 * 응답 종류(PR #261 검토 ②): 'ok'(2xx) / 'login'(401) / 'partial'(400이지만 조회별 results가 있음 — 식 일부만 틀림:
 * 정상 조회는 그리고 오류 조회 칸만 회색) / 'fail'(그 밖 — 모두 회색)
 */
export function responseKind(status, json) {
  if (status === 401) return 'login';
  if (status >= 200 && status < 300) return 'ok';
  const results = json?.results;
  if (status === 400 && results && typeof results === 'object' && Object.keys(results).length > 0) return 'partial';
  return 'fail';
}

const light = (level, text, detail = '') => ({ level, text, detail });

/** 꼭 있어야 하는 감시 대상(prometheus.yml job 이름) */
export const REQUIRED_JOBS = ['api', 'room', 'node', 'prometheus'];

/**
 * 서비스 상태(Codex e392c36 지적 2): 네 job이 모두 있고 모두 1이면 정상.
 * 하나라도 0이면 빨강(그 이름, 같은 job이 여러 줄이면 그중 하나라도 0이면 멈춤), 0은 없는데 빠진 job이 있으면 노랑(빠진 이름).
 * 식 오류(null)는 모름
 */
export function serviceLight(rows) {
  if (!rows) return light('unknown', '모름');
  const byJob = new Map();
  for (const r of rows) {
    const job = r.labels?.job ?? '?';
    byJob.set(job, (byJob.get(job) ?? true) && r.value === 1);
  }
  const down = [...byJob].filter(([, up]) => !up).map(([job]) => job);
  if (down.length) return light('bad', '멈춤', down.join(', '));
  const missing = REQUIRED_JOBS.filter((j) => !byJob.has(j));
  if (missing.length) return light('warn', '감시 빠짐', missing.join(', '));
  return light('ok', '정상', `${REQUIRED_JOBS.length}개 응답`);
}

/** 수집 상태: 관측(obs, 5분 바퀴) 마지막 성공부터 15분까지 정상, 60분까지 늦음, 넘으면 멈춤 */
export const COLLECT = { okMin: 15, warnMin: 60 };
export function collectLight(rows) {
  const obs = rows?.find((r) => r.labels.step === 'obs');
  if (!obs || typeof obs.value !== 'number') return light('unknown', '모름');
  // 판정은 원래 값으로(15분 29초도 늦음), 표시만 반올림(PR #261 세 번째 검토 ②)
  const lag = obs.value;
  const level = lag <= COLLECT.okMin ? 'ok' : lag <= COLLECT.warnMin ? 'warn' : 'bad';
  return light(level, { ok: '정상', warn: '늦음', bad: '멈춤' }[level], `${Math.round(lag)}분 전`);
}

/** 예보 상태: 마지막 발행이 issued이고 4시간 안이면 정상(3시간 블록마다 발행), 입력 없음·4~8시간이면 노랑, 8시간 넘으면 멈춤 */
export const FORECAST = { okH: 4, warnH: 8 };
export function forecastLight(rows, nowMs) {
  if (!rows) return light('unknown', '모름');
  const r = rows[0];
  if (!r) return light('warn', '기록 없음');
  const ageMs = nowMs - r.issued_at;
  const ageH = ageMs / 3_600_000;
  const ago = ageH < 1 ? `${Math.round(ageMs / 60_000)}분 전` : `${Math.floor(ageH)}시간 전`;
  if (ageH > FORECAST.warnH) return light('bad', '멈춤', ago);
  if (r.status !== 'issued') return light('warn', '입력 없음', ago);
  return ageH <= FORECAST.okH ? light('ok', '정상', ago) : light('warn', '늦음', ago);
}

/** 배포 상태: 지난 24시간 자동 복귀가 없으면 정상, 있으면 되돌아간 release 이름 */
export function deployLight(rows) {
  if (!rows) return light('unknown', '모름');
  return rows.length ? light('bad', '자동 복귀', rows[0].to_version ?? '') : light('ok', '정상', '24시간 자동 복귀 없음');
}

/** 재학습 결과 이름(model_runs.outcome) */
export const OUTCOME = {
  no_new_samples: '새 표본 부족', no_gate: '게이트 오류', // no_gate = 게이트 자체 오류로 판정 없음(계약 1A, Codex e392c36 지적 1)
  gate_failed: '게이트 불합격',
  parity_failed: '일치 확인 실패', promotable: '합격', error: '오류',
};

/** 큰 숫자 네 개: 접속 인원·현재 모델·마지막 재학습·배포 버전(못 읽으면 '–') */
export function bigNumbers(res) {
  const info = res.versions?.[0]?.labels ?? {};
  const run = res.lastRun?.[0];
  const clients = res.clients?.[0]?.value;
  return {
    clients: typeof clients === 'number' ? String(Math.round(clients)) : '–',
    model: info.model_version ?? '–',
    lastRun: run ? (OUTCOME[run.outcome] ?? run.outcome) : '–',
    lastRunAt: run?.at ?? null,
    app: info.app_version ?? '–',
  };
}

/**
 * 오늘 흐름(한국 시각 0시부터): 수집 → 재학습 → 게이트 → 승격·배포. 칸마다 { name, level, text, at }.
 * 재학습이 오늘 없으면 뒤 칸은 '아직', 학습하지 않았으면(새 표본 부족) 게이트는 '건너뜀'
 */
export function todayFlow(res) {
  const step = (name, level, text, at = null) => ({ name, level, text, at });
  const c = res.todayCollect?.[0];
  const ok = c?.ok ?? 0, fail = c?.fail ?? 0;
  const collect = !res.todayCollect ? step('수집', 'unknown', '모름')
    : ok + fail === 0 ? step('수집', 'warn', '아직 없음')
      : step('수집', fail > 0 && ok === 0 ? 'bad' : fail > 0 ? 'warn' : 'ok', `성공 ${ok}, 실패 ${fail}`, c.last ?? null);
  if (!res.todayRun) return [collect, step('재학습', 'unknown', '모름'), step('게이트', 'unknown', '모름'), eventStep(res.todayEvent, step)];
  const run = res.todayRun[0];
  if (!run) return [collect, step('재학습', 'idle', '아직'), step('게이트', 'idle', '아직'), eventStep(res.todayEvent, step)];
  const trained = run.outcome !== 'no_new_samples' && run.outcome !== 'error';
  const retrain = step('재학습', run.outcome === 'error' ? 'bad' : trained ? 'ok' : 'idle',
    run.outcome === 'no_new_samples' ? '새 표본 부족' : run.outcome === 'error' ? '오류' : `학습 ${run.new_blocks ?? 0}블록`, run.at);
  const gate = !trained ? step('게이트', 'idle', '건너뜀')
    : run.outcome === 'promotable' ? step('게이트', 'ok', '합격', run.at)
      : run.outcome === 'no_gate' ? step('게이트', 'bad', '게이트 오류', run.at)
        : step('게이트', 'warn', OUTCOME[run.outcome] ?? run.outcome, run.at);
  return [collect, retrain, gate, eventStep(res.todayEvent, step)];
}
function eventStep(rows, step) {
  if (!rows) return step('승격·배포', 'unknown', '모름');
  const ev = rows[0];
  if (!ev) return step('승격·배포', 'idle', '없음');
  const name = { promote: '승격', rollback: '롤백', reconcile: '맞춤', auto_revert: '자동 복귀' }[ev.kind] ?? ev.kind;
  const level = !ev.ok ? 'bad' : ev.kind === 'auto_revert' || ev.kind === 'rollback' ? 'warn' : 'ok';
  return step('승격·배포', level, `${name} ${ev.to_version ?? ''}`.trim(), ev.at);
}

/** 디스크 한 줄: 지금 사용률(75% 노랑·85% 빨강, Grafana 디스크 칸과 같음), 3일 추세로 7일 뒤 남을 양이 0 아래면 빨강 */
export function diskLine(res) {
  const used = res.disk?.[0]?.value;
  const week = res.diskWeek?.[0]?.value;
  if (typeof used !== 'number') return light('unknown', '디스크 모름');
  const pct = `디스크 ${Math.round(used * 100)}%`;
  if (typeof week === 'number' && week < 0) return light('bad', pct, '7일 안에 참');
  return light(used >= 0.85 ? 'bad' : used >= 0.75 ? 'warn' : 'ok', pct,
    typeof week === 'number' ? `7일 뒤 여유 ${(week / 1e9).toFixed(1)} GB` : '');
}

/** 한국 시각 짧은 표기(at = 유닉스 ms, 없으면 빈 글자) */
export function clock(at) {
  if (at == null) return '';
  return new Date(at).toLocaleTimeString('ko-KR', { hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Seoul' });
}

/**
 * 조회 실패(통신 실패·Grafana 5xx 등, Codex e392c36 지적 3): 지난 초록불이 지금 상태처럼 남지 않게 상태등·흐름·디스크는 모두 회색,
 * 시각 칸에는 마지막으로 읽은 시각. 큰 숫자는 지난 값 그대로 두되 화면이 흐리게(stale) 보여 줌
 */
export function failureView(lastOkAt) {
  const gone = light('unknown', '못 읽음');
  const step = (name) => ({ name, level: 'unknown', text: '못 읽음', at: null });
  return {
    lights: { service: gone, collect: gone, forecast: gone, deploy: gone },
    flow: ['수집', '재학습', '게이트', '승격·배포'].map(step),
    disk: light('unknown', '디스크 모름'),
    when: lastOkAt == null ? '못 읽음 · 30초 뒤 다시' : `못 읽음 · 마지막 확인 ${clock(lastOkAt)} · 30초 뒤 다시`,
    stale: lastOkAt != null,
  };
}

// ── 판정 기준 숫자 ──
// 기준 숫자는 위 상수(수집·예보)와 Grafana 대시보드 dalmeong-ops.json의 thresholds(응답 0.5·2초, 오류 1·5 %, CPU·메모리 80·90 %,
// 디스크 75·85 %, 수집 그래프 10·30분, 예보 오차 1·2)와 같다. 바꾸면 여기와 대시보드를 같이.
export const LIMITS = {
  latency: [0.5, 2], errors: [0.01, 0.05], cpu: [0.8, 0.9], memory: [0.8, 0.9],
  collectGraph: [10, 30], kpError: [1, 2], disk: [0.75, 0.85],
};

// ── #310: 모델 칸 넷 — 같은 도메인의 공개 /api/observatory(contracts-1A 15절)를 읽음(Grafana에 DB를 새로 잇지 않음) ──
export const OBSERVATORY_URL = '/api/observatory';
export const OBSERVATORY_TIMEOUT_MS = 8_000; // 15절 화면 처리: 8초 넘으면 받지 못함
export const NO_DATA = '자료 없음';
export const RETRAIN_ROWS = 5;
export const EVENT_ROWS = 5; // 승격·롤백 칸 아래 최근 변경 기록 줄 수
const TIMELINE_MS = 7 * 86_400_000;

/** ISO 시각 → 한국 시각 '11. 24. 오전 2:41' 꼴(못 읽으면 빈 글자) */
export function dateTime(iso) {
  const t = typeof iso === 'string' ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return '';
  return new Date(t).toLocaleString('ko-KR', { month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZone: 'Asia/Seoul' });
}

/** 게이트 G1 이유 '후보 0.812 < 기준선 0.950'(training/gate.py) → { candidate, baseline } RMSE, 없으면 null */
export function gateRmse(gate) {
  const g1 = Array.isArray(gate?.checks) ? gate.checks.find((c) => c?.id === 'G1') : null;
  const m = typeof g1?.reason === 'string' ? g1.reason.match(/후보 ([0-9.]+) < 기준선 ([0-9.]+)/) : null;
  return m ? { candidate: Number(m[1]), baseline: Number(m[2]) } : null;
}

const EVENT_NAME = { promote: '승격', rollback: '롤백', reconcile: '맞춤', auto_revert: '자동 복귀' };
const card = (big, detail = '', level = 'unknown', extra = {}) => ({ big, detail, level, ...extra });
export const DATA_ERROR = '자료 오류';

// ── 계약 15절 검사(PR #311 Codex b8011ac 지적 ①): web/src/observatory/data.js와 같은 규칙(이 파일은 web 번들 밖의 정적 파일이라 옮겨 씀).
//    부분(model·series·retrains·events)마다 따로 보고, 틀리면 그 부분 전체를 '자료 오류'로 — 틀린 행을 고치거나 빼서 보이지 않음 ──
export const SERIES_BLOCKS = 56;
const BLOCK_MS = 3 * 3_600_000;
const OUTCOMES = ['no_new_samples', 'no_gate', 'gate_failed', 'parity_failed', 'promotable', 'error'];
const GATE_RUN = ['gate_failed', 'parity_failed', 'promotable'];
const EVENT_KINDS = ['promote', 'rollback', 'reconcile', 'auto_revert']; // auto_revert: 15절 Q118 덧붙임
const LABEL_STATUSES = ['provisional_swpc', 'provisional_gfz', 'definitive'];
const ISO_Z = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isIso = (v) => typeof v === 'string' && ISO_Z.test(v) && !Number.isNaN(Date.parse(v));
const isStr = (v) => typeof v === 'string' && v.length > 0;
const isKpNum = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 9;
const isUrlOrNull = (v) => v === null || (typeof v === 'string' && v.startsWith('https://'));
const good = (value) => ({ ok: true, value });
const wrong = (reason) => ({ ok: false, reason });
const newestFirst = (list) => list.every((x, i) => i === 0 || Date.parse(list[i - 1].at) >= Date.parse(x.at));

function checkModel(m) {
  if (!isObj(m) || !isStr(m.version)) return wrong('model 형식');
  if (!(m.since === null || isIso(m.since))) return wrong('model.since 형식');
  if (m.version === 'none' && m.since !== null) return wrong('모델 없음인데 since가 있음');
  return good(m);
}
function checkSeries(s, now) {
  if (!isObj(s) || !isIso(s.from) || !isIso(s.to) || !Array.isArray(s.blocks)) return wrong('series 형식');
  const from = Date.parse(s.from), to = Date.parse(s.to);
  if (to % BLOCK_MS !== 0 || to - from !== SERIES_BLOCKS * BLOCK_MS) return wrong('series 구간이 7일 블록이 아님');
  if (!(to <= now && now < to + BLOCK_MS)) return wrong('series.to가 지금 블록 시작이 아님');
  if (s.blocks.length !== SERIES_BLOCKS) return wrong(`블록 ${s.blocks.length}개(56개여야 함)`);
  for (let i = 0; i < s.blocks.length; i++) {
    const b = s.blocks[i];
    if (!isObj(b) || !isIso(b.target_start)) return wrong(`블록 ${i} 형식`);
    if (Date.parse(b.target_start) !== from + i * BLOCK_MS) return wrong(`블록 ${i} 시각 순서`);
    if (!(b.forecast_kp === null || isKpNum(b.forecast_kp))) return wrong(`블록 ${i} 예보 Kp`);
    if (!(b.actual_kp === null || isKpNum(b.actual_kp))) return wrong(`블록 ${i} 실제 Kp`);
    if (!(b.actual_kp === null ? b.actual_status === null : LABEL_STATUSES.includes(b.actual_status))) return wrong(`블록 ${i} 정답 상태`);
  }
  return good(s);
}
function checkGate(g) {
  if (!isObj(g) || typeof g.pass !== 'boolean' || !Array.isArray(g.checks)) return false;
  if (!g.checks.every((c) => isObj(c) && isStr(c.id) && typeof c.pass === 'boolean' && typeof c.reason === 'string')) return false;
  if (g.pass !== g.checks.every((c) => c.pass)) return false;
  return g.pass || g.checks.length > 0;
}
function checkRetrains(list) {
  if (!Array.isArray(list)) return wrong('retrains 형식');
  if (list.length > 14) return wrong(`재학습 기록 ${list.length}개(최대 14)`);
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (!isObj(r) || !isIso(r.at) || !OUTCOMES.includes(r.outcome)) return wrong(`재학습 ${i} 형식`);
    if (!(r.candidate_version === null || isStr(r.candidate_version))) return wrong(`재학습 ${i} 후보 버전`);
    if (!(r.new_blocks === null || (Number.isInteger(r.new_blocks) && r.new_blocks >= 0))) return wrong(`재학습 ${i} 새 블록 수`);
    if (!isUrlOrNull(r.run_url)) return wrong(`재학습 ${i} 실행 링크`);
    if (GATE_RUN.includes(r.outcome)) {
      if (!checkGate(r.gate)) return wrong(`재학습 ${i} 게이트 결과`);
      if ((r.outcome === 'gate_failed') === r.gate.pass) return wrong(`재학습 ${i}: 결과와 게이트 합격이 어긋남`);
    } else if (r.gate !== null) return wrong(`재학습 ${i}: 게이트를 돌리지 않았는데 gate가 있음`);
  }
  return newestFirst(list) ? good(list) : wrong('재학습 기록이 최근 것부터가 아님');
}
function checkEvents(list) {
  if (!Array.isArray(list)) return wrong('events 형식');
  if (list.length > 20) return wrong(`기록 ${list.length}개(최대 20)`);
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!isObj(e) || !isIso(e.at) || !EVENT_KINDS.includes(e.kind)) return wrong(`기록 ${i} 형식`);
    if (!isStr(e.from_version) || !isStr(e.to_version)) return wrong(`기록 ${i} 버전`);
    if (typeof e.ok !== 'boolean' || typeof e.reason !== 'string') return wrong(`기록 ${i} 결과`);
    if (!isUrlOrNull(e.run_url)) return wrong(`기록 ${i} 실행 링크`);
  }
  return newestFirst(list) ? good(list) : wrong('승격·롤백 기록이 최근 것부터가 아님');
}
/** 응답 → 부분별 { ok, value | reason }. now가 없거나 Z 시각이 아니면 전부 틀림(15절 화면 처리) */
export function checkObservatory(json) {
  if (!isObj(json) || !isIso(json.now)) {
    const w = wrong('now 없음·형식 틀림');
    return { model: w, series: w, retrains: w, events: w };
  }
  const now = Date.parse(json.now);
  return { model: checkModel(json.model), series: checkSeries(json.series, now), retrains: checkRetrains(json.retrains), events: checkEvents(json.events) };
}

/**
 * 재학습 한 줄의 결과 설명(PR #311 Codex b8011ac 지적 ②): outcome마다 까닭을 나누고, 게이트를 돌렸는데 RMSE를 못 읽으면 따로 알림
 * → { name, level, why, rmse }
 */
export function retrainLine(r) {
  const rmse = GATE_RUN.includes(r.outcome) ? gateRmse(r.gate) : null;
  const rmseText = rmse ? `RMSE ${rmse.candidate.toFixed(3)} (기준선 ${rmse.baseline.toFixed(3)})` : 'RMSE 기록 없음';
  const by = {
    promotable: ['합격', 'ok', rmseText],
    gate_failed: ['게이트 불합격', 'warn', `${rmseText} · 기존 모델 유지`],
    parity_failed: ['일치 확인 실패', 'warn', `${rmseText} · 기존 모델 유지`],
    no_new_samples: ['새 표본 부족', 'idle', '학습 안 함(새 자료가 모자람)'],
    no_gate: ['게이트 오류', 'bad', '학습 뒤 게이트가 판정을 못 냄'],
    error: ['실행 오류', 'bad', '재학습 실행 중 멈춤'],
  }[r.outcome];
  return { name: by[0], level: by[1], why: by[2], rmse };
}

/**
 * /api/observatory 응답(실패면 null) → 모델 칸 넷 { modelNow, retrain, events, kp }.
 * 응답 없음 = 넷 다 '자료 없음'(회색). 계약 15절과 다른 부분 = 그 칸만 '자료 오류'(빨강, 까닭은 작은 글자) — 고쳐서 보이지 않음.
 * retrain.list = 실행마다 { at, name, level, why }(최근 것부터 RETRAIN_ROWS개),
 * events.list = { name, text, at, level, pos }(pos = now까지 7일 시간선 위 자리 0~1, 범위 밖이면 null), events.recent = 앞 EVENT_ROWS개, kp.forecast·actual = 블록 값
 */
export function modelView(json) {
  const none = card(NO_DATA);
  const out = { modelNow: none, retrain: { ...none, list: [] }, events: { ...none, list: [], recent: [] }, kp: { ...none, forecast: [], actual: [], mae: null } };
  if (!json || typeof json !== 'object') return out;
  const c = checkObservatory(json);
  const broken = (part, extra) => card(DATA_ERROR, part.reason, 'bad', extra);

  if (!c.model.ok) out.modelNow = broken(c.model);
  else {
    const m = c.model.value;
    out.modelNow = m.version === 'none' ? card('모델 없음', '예보 멈춤', 'bad')
      : card(m.version, m.since ? `${dateTime(m.since)}부터` : '시작 시각 모름', 'ok');
  }

  if (!c.retrains.ok) out.retrain = broken(c.retrains, { list: [] });
  else {
    const list = c.retrains.value.slice(0, RETRAIN_ROWS).map((r) => ({ at: dateTime(r.at), ...retrainLine(r) }));
    out.retrain = list.length ? card(list[0].name, `${list[0].at} · ${list[0].why}`, list[0].level, { list })
      : card('기록 없음', '', 'idle', { list });
  }

  // 시간선 범위 = 응답 now까지 7일(PR #311 Codex 2/2 지적 1: series.to는 지금 3시간 블록의 시작이라 지금 블록 안의 승격·롤백이 빠졌음)
  const to = Date.parse(json.now);
  const from = to - TIMELINE_MS;
  if (!c.events.ok) out.events = broken(c.events, { list: [], recent: [] });
  else {
    const list = c.events.value.map((e) => {
      const t = Date.parse(e.at);
      const pos = Number.isFinite(to) && to > from && t >= from && t <= to ? (t - from) / (to - from) : null;
      return {
        name: EVENT_NAME[e.kind], text: `${e.from_version} → ${e.to_version}`, at: dateTime(e.at),
        level: !e.ok ? 'bad' : e.kind === 'promote' || e.kind === 'reconcile' ? 'ok' : 'warn', pos,
      };
    });
    const recent = list.slice(0, EVENT_ROWS); // 최근 변경 기록 목록(시간선 밖 기록도)
    out.events = list.length ? card(`${list[0].name} ${list[0].at}`, list[0].text, list[0].level, { list, recent })
      : card('기록 없음', '', 'idle', { list, recent });
  }

  if (!c.series.ok) out.kp = broken(c.series, { forecast: [], actual: [], mae: null });
  else {
    const blocks = c.series.value.blocks;
    const forecast = blocks.map((b) => b.forecast_kp);
    const actual = blocks.map((b) => b.actual_kp);
    const both = blocks.filter((b) => b.forecast_kp !== null && b.actual_kp !== null);
    if (!both.length) out.kp = card('비교할 자료 없음', '예보와 실제가 함께 있는 블록이 아직 없음', 'idle', { forecast, actual, mae: null });
    else {
      const mae = both.reduce((s, b) => s + Math.abs(b.forecast_kp - b.actual_kp), 0) / both.length;
      const level = mae <= LIMITS.kpError[0] ? 'ok' : mae <= LIMITS.kpError[1] ? 'warn' : 'bad';
      out.kp = card(`평균 차이 ${mae.toFixed(2)}`, `${both.length}개 블록 비교`, level, { forecast, actual, mae });
    }
  }
  return out;
}

/** Kp 값 목록(null = 빈 곳) → SVG path d. 가로 = 칸 순서로 0~w, 세로 = Kp 0(아래)~9(위). null에서 선을 끊음 */
export function kpPath(values, w, h) {
  const n = values.length;
  if (n < 2) return '';
  let d = '';
  let pen = false;
  values.forEach((v, i) => {
    if (typeof v !== 'number') { pen = false; return; }
    d += `${pen ? 'L' : 'M'}${+(i / (n - 1) * w).toFixed(1)} ${+(h - v / 9 * h).toFixed(1)}`;
    pen = true;
  });
  return d;
}
