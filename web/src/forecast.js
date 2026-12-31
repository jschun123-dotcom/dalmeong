// 오로라 예보 표시 (#13): /forecast 응답 → 화면 문구와 오로라 단계. DOM·three.js와 무관한 순수 함수.
// 기준: docs/contracts-1A.md 3절(/forecast 상태 5개 + 화면 쪽 "응답 없음"), 5절(Kp → 오로라 5단계).
// 화면은 받은 kp를 다시 반올림하지 않는다(3절). 반올림은 api가 한다 — 아래 roundKp는 가짜 응답용.

/** 5절 표: 단계별 밝기(0~1)와 고리 아래 끝 자기위도(도). 경계는 "이상(≥)": 2·4·5·7 */
export const AURORA_STAGES = [
  { stage: 0, minKp: 0, brightness: 0.15, edgeLatDeg: 64 },
  { stage: 1, minKp: 2, brightness: 0.35, edgeLatDeg: 60 },
  { stage: 2, minKp: 4, brightness: 0.6, edgeLatDeg: 57 },
  { stage: 3, minKp: 5, brightness: 0.85, edgeLatDeg: 54 },
  { stage: 4, minKp: 7, brightness: 1.0, edgeLatDeg: 50 },
];

export const STATUSES = ['ok', 'issuing', 'input_missing', 'expired', 'no_model'];

/** 표시 Kp → 단계 번호(0~4). 숫자가 아니거나 0~9 밖이면 null(= 오로라 끔) */
export function kpToStage(kp) {
  if (typeof kp !== 'number' || !Number.isFinite(kp) || kp < 0 || kp > 9) return null;
  let s = 0;
  for (const st of AURORA_STAGES) if (kp >= st.minKp) s = st.stage;
  return s;
}

/** 상태별 머리 문구 (3절 표). ok는 머리 문구 대신 "예보 시각화(연출)" 줄을 쓴다 */
export const HEADLINES = {
  ok: '',
  issuing: '다음 예보 준비 중',
  input_missing: '입력 부족으로 새 예보를 내지 못함',
  expired: '예보가 만료됨',
  no_model: '모델 준비 중',
  unreachable: '예보를 받지 못함',
};
export const NO_FORECAST = '예보 없음';

const KST_MS = 9 * 3600 * 1000;
/** ISO UTC 문자열 → KST "HH:MM" (Intl 없이 고정 +9시간). 읽을 수 없으면 null */
export function kstTime(iso) {
  const t = typeof iso === 'string' ? Date.parse(iso) : NaN;
  if (!Number.isFinite(t)) return null;
  const d = new Date(t + KST_MS);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}`;
}

/** 시각 형식: ISO 8601 UTC(`Z`)만 (계약 3절). 예: 2026-11-24T06:00:00Z, 소수 초 허용 */
const ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;
const isIsoUtc = (v) => typeof v === 'string' && ISO_UTC.test(v) && Number.isFinite(Date.parse(v));

/**
 * forecast 객체 검증(계약 9절) 후 화면에 쓸 값. 하나라도 어긋나면 null(= 손상):
 * 필수 `issued_at`·`target_start`·`valid_until`·`kp`, 시각은 ISO UTC, kp는 0~9 숫자,
 * `storm`·`g_scale`은 kp에서 계산한 값과 같아야 함(3절: storm = kp ≥ 5, G1 ≥ 5 … G5 = 9).
 * `target_end`는 표시용이라 없으면 `valid_until`(= target_end, 3절)을 쓰지만, 있는데 형식이 틀리면 손상.
 */
export function readForecast(f) {
  if (!f || typeof f !== 'object' || Array.isArray(f)) return null;
  const stage = kpToStage(f.kp);
  if (stage === null) return null;
  if (!isIsoUtc(f.issued_at) || !isIsoUtc(f.target_start) || !isIsoUtc(f.valid_until)) return null;
  if (f.target_end !== undefined && !isIsoUtc(f.target_end)) return null;
  if (f.storm !== f.kp >= 5 || f.g_scale !== gScale(f.kp)) return null;
  return {
    kp: f.kp, stage, storm: f.storm, g: f.g_scale,
    start: kstTime(f.target_start), end: kstTime(f.target_end ?? f.valid_until),
    until: kstTime(f.valid_until), issued: kstTime(f.issued_at),
  };
}

const kpText = (kp) => kp.toFixed(2); // 이미 소수 2자리로 온 값을 그대로 보여 준다(다시 반올림하지 않음)

/**
 * /forecast 응답(또는 실패) → 화면 상태.
 * @param {object|null} res 응답 JSON. 응답 없음·5xx·시간 초과·JSON 아님이면 null
 * @returns {{status: string, stage: number|null, headline: string, detail: string}}
 *   stage null = 오로라 끔. '예보 시각화(연출) · 밝기 과장'은 화면에 늘 띄우지 않고 출처 패널에만(#312 ⑥, 계약 3절)
 */
export function forecastView(res) {
  const off = (status, headline, detail = '') => ({ status, stage: null, headline, detail });
  if (!res || typeof res !== 'object' || !STATUSES.includes(res.status)) {
    return off('unreachable', HEADLINES.unreachable);
  }
  const { status } = res;
  if (status === 'no_model') return off(status, HEADLINES.no_model);

  const f = readForecast(res.forecast);
  if (status === 'ok') {
    if (!f) return off('unreachable', HEADLINES.unreachable); // 계약 9절: ok인데 예보가 없거나 깨짐 → 받지 못함 + 즉시 끔
    const storm = f.storm ? ` · 폭풍 G${f.g}` : '';
    const issued = ` · 발행 ${f.issued}`;
    return {
      status, stage: f.stage, headline: '', summary: `예보 Kp ${kpText(f.kp)}${storm} · 대상 ${f.start}~${f.end} KST`,
      detail: `예보 Kp ${kpText(f.kp)}${storm} · 대상 ${f.start}~${f.end} KST${issued} · ${f.until} 만료`,
    };
  }
  // issuing · input_missing · expired: 상태 문구 + 이전 예보(P) 유지, P가 없으면 끔 + "예보 없음".
  // P가 있는데 깨졌으면(9절 검증 실패) 지어내지 않고 끔 — 5절 "kp가 숫자 아님 → 끔"과 같은 처리, 상태 문구는 유지
  if (!f) return off(status, HEADLINES[status], NO_FORECAST);
  return {
    status, stage: f.stage, headline: HEADLINES[status],
    detail: `이전 예보 Kp ${kpText(f.kp)} · 대상 ${f.start}~${f.end} KST · ${f.until} 만료`,
  };
}

/**
 * 예보 상자 세 줄(#312 ⑥ Codex 지적 ①): [머리 줄, 자세한 줄(마우스를 올리면), 가짜 표시].
 * 정상(ok)은 상태 문구가 없으므로 머리 줄에 요약(Kp·대상 시각)을 둠 — 연출 문구를 뺀 뒤에도 상자가 비지 않게
 */
export function forecastLines(view, fake = false) {
  return [view.headline || view.summary || '', view.detail, fake ? '가짜 응답 · 개발·시연용 (설정에서 바꿈)' : ''];
}

// ── 가짜 응답 (개발·시연용) ─────────────────────────────

/**
 * 가짜 응답을 쓸 수 있는가: 개발 서버(vite dev)이거나 주소에 `?demo`가 있을 때만.
 * 그 밖(운영 빌드)은 항상 실제 서버 /forecast를 부른다(Codex P1).
 * @param {{dev: boolean, search: string}} o search = location.search
 */
export function isDemoMode({ dev, search }) {
  if (dev === true) return true;
  try {
    return new URLSearchParams(search ?? '').has('demo');
  } catch {
    return false;
  }
}

/**
 * api의 표시 Kp 규칙(3절)을 그대로 따라 한 값: ① 0~9로 자름 ② 소수 2자리 ROUND_HALF_UP.
 * 3절은 Decimal(repr(값))을 쓰므로 float 오차 없이 "적힌 십진수"를 반올림한다 — JS에서는 String(값)으로 같은 것을 한다.
 */
export function roundKp(x) {
  if (typeof x !== 'number' || !Number.isFinite(x)) throw new TypeError('kp must be a finite number');
  const c = Math.min(9, Math.max(0, x));
  // String(값)은 Python repr처럼 "그 float를 나타내는 가장 짧은 십진수"다(4.995 → "4.995").
  // c * 100 같은 계산은 float 오차(4.995 * 100 = 499.49999…)로 경계에서 틀리므로 글자로 자른다.
  const s = String(c);
  if (/e/i.test(s)) return 0; // 0~9 사이에서 지수 표기는 아주 작은 수(1e-7 등)뿐 → 0.00
  const [ip, fp = ''] = s.split('.');
  const cents = Number(ip) * 100 + Number((fp + '00').slice(0, 2)) + (Number(fp[2] ?? '0') >= 5 ? 1 : 0);
  return cents / 100;
}

/** 표시 Kp → G 등급 (3절: G1 ≥ 5, G2 ≥ 6, G3 ≥ 7, G4 ≥ 8, G5 = 9) */
export function gScale(kp) {
  if (kp >= 9) return 5;
  if (kp >= 8) return 4;
  if (kp >= 7) return 3;
  if (kp >= 6) return 2;
  if (kp >= 5) return 1;
  return 0;
}

const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
const BLOCK_MS = 3 * 3600 * 1000;

/**
 * 계약 3절 모양 그대로의 가짜 /forecast 응답.
 * ok는 now가 속한 블록(t)의 예보(t+10분 발행), 나머지는 이전 블록(t−3h)의 예보를 P로 둔다.
 * @param {{status: string, kp: number, now?: Date, withForecast?: boolean}} o
 */
export function fakeForecast({ status, kp, now = new Date(), withForecast = true }) {
  if (!STATUSES.includes(status)) throw new RangeError(`unknown status: ${status}`);
  const model = '2026-11-23-01';
  const base = { status, now: iso(Math.floor(now.getTime() / 1000) * 1000), model_version: status === 'no_model' ? 'none' : model };
  if (status === 'no_model' || (status !== 'ok' && !withForecast)) return { ...base, forecast: null };
  const t = Math.floor(now.getTime() / BLOCK_MS) * BLOCK_MS;
  const start = status === 'ok' ? t : t - BLOCK_MS;
  const k = roundKp(kp);
  return {
    ...base,
    forecast: {
      kp: k, storm: k >= 5, g_scale: gScale(k),
      target_start: iso(start), target_end: iso(start + BLOCK_MS),
      issued_at: iso(start + 10 * 60 * 1000 + 12 * 1000), valid_until: iso(start + BLOCK_MS),
      model_version: model,
    },
  };
}
