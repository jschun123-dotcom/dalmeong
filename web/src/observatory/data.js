// 관측소 페이지(#85) 자료 해석: contracts-1A 15절 `/observatory` 응답을 부분별로 검사한다.
// 한 부분이 계약과 다르면 그 부분만 "기록을 받지 못함"으로 보이고, 다른 부분은 그대로 보인다.
// 값을 지어내지 않는다: 형식이 틀린 행을 고치거나 빼지 않고 그 부분 전체를 거부한다.

export const SERIES_BLOCKS = 56; // 최근 7일 = 3시간 블록 56개
export const BLOCK_MS = 3 * 3600 * 1000;
export const MAX_RETRAINS = 14;
export const MAX_EVENTS = 20;

export const OUTCOMES = ['no_new_samples', 'no_gate', 'gate_failed', 'parity_failed', 'promotable', 'error'];
export const EVENT_KINDS = ['promote', 'rollback', 'reconcile'];
export const LABEL_STATUSES = ['provisional_swpc', 'provisional_gfz', 'definitive'];
// 게이트를 돌린 결과에만 gate가 있다(재학습 안 함·예외는 null)
const GATE_REQUIRED = ['gate_failed', 'parity_failed', 'promotable'];

const ISO_Z = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isIso = (v) => typeof v === 'string' && ISO_Z.test(v) && !Number.isNaN(Date.parse(v));
const isStr = (v) => typeof v === 'string' && v.length > 0;
const isKp = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 9;
const isUrlOrNull = (v) => v === null || (typeof v === 'string' && /^https:\/\//.test(v));

const ok = (value) => ({ ok: true, value });
const bad = (reason) => ({ ok: false, reason });

export function parseModel(m) {
  if (!isObj(m) || !isStr(m.version)) return bad('model 형식');
  if (!(m.since === null || isIso(m.since))) return bad('model.since 형식');
  if (m.version === 'none' && m.since !== null) return bad('모델 없음인데 since가 있음');
  return ok({ version: m.version, since: m.since === null ? null : Date.parse(m.since) });
}

export function parseSeries(s, now) {
  if (!isObj(s) || !isIso(s.from) || !isIso(s.to) || !Array.isArray(s.blocks)) return bad('series 형식');
  const from = Date.parse(s.from);
  const to = Date.parse(s.to);
  if (to % BLOCK_MS !== 0 || to - from !== SERIES_BLOCKS * BLOCK_MS) return bad('series 구간이 7일 블록이 아님');
  if (now !== undefined && !(to <= now && now < to + BLOCK_MS)) return bad('series.to가 지금 블록 시작이 아님');
  if (s.blocks.length !== SERIES_BLOCKS) return bad(`블록 수 ${s.blocks.length}개(56개여야 함)`);
  const blocks = [];
  for (let i = 0; i < s.blocks.length; i++) {
    const b = s.blocks[i];
    if (!isObj(b) || !isIso(b.target_start)) return bad(`블록 ${i} 형식`);
    if (Date.parse(b.target_start) !== from + i * BLOCK_MS) return bad(`블록 ${i} 시각 순서`);
    if (!(b.forecast_kp === null || isKp(b.forecast_kp))) return bad(`블록 ${i} 예보 Kp`);
    if (!(b.actual_kp === null || isKp(b.actual_kp))) return bad(`블록 ${i} 실제 Kp`);
    const statusOk = b.actual_kp === null ? b.actual_status === null : LABEL_STATUSES.includes(b.actual_status);
    if (!statusOk) return bad(`블록 ${i} 정답 상태`);
    blocks.push({ t: Date.parse(b.target_start), forecast: b.forecast_kp, actual: b.actual_kp, status: b.actual_status });
  }
  return ok({ from, to, blocks });
}

function parseGate(g) {
  if (!isObj(g) || typeof g.pass !== 'boolean' || !Array.isArray(g.checks)) return null;
  const checks = [];
  for (const c of g.checks) {
    if (!isObj(c) || !isStr(c.id) || typeof c.pass !== 'boolean' || typeof c.reason !== 'string') return null;
    checks.push({ id: c.id, pass: c.pass, reason: c.reason });
  }
  // 합격이면 모든 조건이 합격이어야 한다(반대로, 불합격인데 실패 조건이 없으면 이유를 보일 수 없다)
  if (g.pass !== checks.every((c) => c.pass)) return null;
  if (!g.pass && checks.length === 0) return null;
  return { pass: g.pass, checks };
}

function newestFirst(list) {
  for (let i = 1; i < list.length; i++) if (list[i - 1].at < list[i].at) return false;
  return true;
}

export function parseRetrains(list) {
  if (!Array.isArray(list)) return bad('retrains 형식');
  if (list.length > MAX_RETRAINS) return bad(`재학습 기록 ${list.length}개(최대 ${MAX_RETRAINS})`);
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (!isObj(r) || !isIso(r.at) || !OUTCOMES.includes(r.outcome)) return bad(`재학습 ${i} 형식`);
    if (!(r.candidate_version === null || isStr(r.candidate_version))) return bad(`재학습 ${i} 후보 버전`);
    if (!(r.new_blocks === null || (Number.isInteger(r.new_blocks) && r.new_blocks >= 0))) return bad(`재학습 ${i} 새 블록 수`);
    if (!isUrlOrNull(r.run_url)) return bad(`재학습 ${i} 실행 링크`);
    let gate = null;
    if (GATE_REQUIRED.includes(r.outcome)) {
      gate = parseGate(r.gate);
      if (!gate) return bad(`재학습 ${i} 게이트 결과`);
      if (r.outcome === 'gate_failed' && gate.pass) return bad(`재학습 ${i}: 게이트 불합격인데 pass`);
      if (r.outcome !== 'gate_failed' && !gate.pass) return bad(`재학습 ${i}: 게이트 합격이어야 함`);
    } else if (r.gate !== null) {
      return bad(`재학습 ${i}: 게이트를 돌리지 않은 결과에 gate가 있음`);
    }
    out.push({ at: Date.parse(r.at), outcome: r.outcome, candidate: r.candidate_version,
               newBlocks: r.new_blocks, gate, runUrl: r.run_url });
  }
  if (!newestFirst(out)) return bad('재학습 기록이 최근 것부터가 아님');
  return ok(out);
}

export function parseEvents(list) {
  if (!Array.isArray(list)) return bad('events 형식');
  if (list.length > MAX_EVENTS) return bad(`승격·롤백 기록 ${list.length}개(최대 ${MAX_EVENTS})`);
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const e = list[i];
    if (!isObj(e) || !isIso(e.at) || !EVENT_KINDS.includes(e.kind)) return bad(`기록 ${i} 형식`);
    if (!isStr(e.from_version) || !isStr(e.to_version)) return bad(`기록 ${i} 버전`);
    if (typeof e.ok !== 'boolean' || typeof e.reason !== 'string') return bad(`기록 ${i} 결과`);
    if (!isUrlOrNull(e.run_url)) return bad(`기록 ${i} 실행 링크`);
    out.push({ at: Date.parse(e.at), kind: e.kind, from: e.from_version, to: e.to_version,
               ok: e.ok, reason: e.reason, runUrl: e.run_url });
  }
  if (!newestFirst(out)) return bad('승격·롤백 기록이 최근 것부터가 아님');
  return ok(out);
}

/** 응답 전체 → 부분별 결과. 바깥 모양(now)이 틀리면 전부 실패. */
export function parseObservatory(json) {
  if (!isObj(json) || !isIso(json.now)) {
    const fail = bad('응답 형식');
    return { ok: false, model: fail, series: fail, retrains: fail, events: fail };
  }
  const now = Date.parse(json.now);
  return {
    ok: true,
    now,
    model: parseModel(json.model),
    series: parseSeries(json.series, now),
    retrains: parseRetrains(json.retrains),
    events: parseEvents(json.events),
  };
}

// ---- 화면 문구(숫자는 적게) ----

export const OUTCOME_TEXT = {
  no_new_samples: '새 자료가 적어 학습 안 함',
  no_gate: '게이트 준비 전 · 승격 안 함',
  gate_failed: '게이트 불합격 · 기존 모델 유지',
  parity_failed: '같은 답 확인(parity) 실패 · 기존 모델 유지',
  promotable: '게이트 합격 · 승격',
  error: '실행 중 오류 · 기존 모델 유지',
};

export const EVENT_TEXT = { promote: '승격', rollback: '롤백', reconcile: '상태 맞춤' };

/** 게이트 한 줄: 합격 / 불합격 + 처음 걸린 조건과 이유 / 게이트 안 돌림 */
export function gateLine(retrain) {
  if (!retrain || !retrain.gate) return '게이트를 돌리지 않음';
  if (retrain.gate.pass) return `합격 (${retrain.gate.checks.map((c) => c.id).join('·')})`;
  const failed = retrain.gate.checks.filter((c) => !c.pass);
  return `불합격 — ${failed.map((c) => `${c.id} ${c.reason}`).join(' / ')}`;
}

/** 예보와 실제가 둘 다 있는 블록의 평균 절대 오차(소수 2자리). 없으면 null. */
export function meanAbsError(blocks) {
  const pairs = blocks.filter((b) => b.forecast !== null && b.actual !== null);
  if (pairs.length === 0) return { n: 0, mae: null };
  const sum = pairs.reduce((s, b) => s + Math.abs(b.forecast - b.actual), 0);
  return { n: pairs.length, mae: Math.round((sum / pairs.length) * 100) / 100 };
}

const KST_MS = 9 * 3600 * 1000;
const pad = (n) => String(n).padStart(2, '0');
/** UTC ms → "11/24 15:00" (KST). 화면 시각은 모두 KST. */
export function kst(ms) {
  const d = new Date(ms + KST_MS);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
