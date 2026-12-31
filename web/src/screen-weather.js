// 화면 시각의 우주 날씨(#187, 결정 018 추가 확정 11/21 04:45) — 순수 함수(계약 테스트 대상).
// 관측소 응답(계약 15절 GET /observatory: 최근 7일 3시간 블록마다 forecast_kp·actual_kp)에서 화면 시각이 든 블록을 찾는다.
// - 오로라 = 그 블록의 실제 관측 Kp. 아직 확정 안 된 최근 블록(actual 없음)은 모델 예보로
// - 바다 분위기 = 그 블록에 우리 모델이 냈던 예보. 모델 이전 구간(forecast 없음)은 실제 관측 Kp로
// - 화면 시각이 마지막 블록 뒤(지금 블록, series.to 이후)면 지금 예보(/forecast)의 Kp로 둘 다
// 둘 다 없으면 null → 화면은 예전처럼 지금 예보를 씀(관측소를 못 받았을 때도 같음).

const BLOCK_MS = 3 * 3_600_000;
const kpOk = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 9;

export const SERIES_BLOCKS = 56; // 계약 15절: 7일 × 8블록

const isoZ = (v) => (typeof v === 'string' && v.endsWith('Z') ? Date.parse(v) : NaN);
const kpOrNull = (v) => v === null || kpOk(v);

/**
 * /observatory 본문 → { blocks:[{t, forecastKp, actualKp}], toMs } 또는 null.
 * 계약 15절 그대로만 받는다(Codex e5d3156·c835bb3 P2): now = Z 시각이고 to = now가 든 3시간 블록의 시작, from = to − 7일, 블록 정확히 56개가 from부터 3시간 간격 오래된 순,
 * forecast_kp·actual_kp는 null 또는 0~9, actual_kp와 actual_status는 함께 있거나 함께 null. 하나라도 어긋나면 전체를 거부(행을 고치거나 빼지 않음)
 */
export function parseObservatory(json) {
  const s = json?.series;
  if (!s || typeof s !== 'object' || !Array.isArray(s.blocks)) return null;
  const now = isoZ(json.now);
  const from = isoZ(s.from);
  const to = isoZ(s.to);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to % BLOCK_MS !== 0 || to - from !== SERIES_BLOCKS * BLOCK_MS) return null;
  // now(Z 시각)가 든 3시간 블록의 시작 = to (Codex c835bb3 P2): now 없음·형식 틀림·한 블록 이전 to는 거부(빠진 블록을 지금 예보로 메우지 않게)
  if (!Number.isFinite(now) || Math.floor(now / BLOCK_MS) * BLOCK_MS !== to) return null;
  if (s.blocks.length !== SERIES_BLOCKS) return null;
  const blocks = [];
  for (let i = 0; i < SERIES_BLOCKS; i++) {
    const b = s.blocks[i];
    if (!b || typeof b !== 'object' || isoZ(b.target_start) !== from + i * BLOCK_MS) return null;
    if (!kpOrNull(b.forecast_kp) || !kpOrNull(b.actual_kp)) return null;
    if ((b.actual_kp === null) !== (b.actual_status === null || b.actual_status === undefined)) return null;
    blocks.push({ t: from + i * BLOCK_MS, forecastKp: b.forecast_kp, actualKp: b.actual_kp });
  }
  return { blocks, toMs: to };
}

/** 지금 예보 응답(계약 3절) → Kp 또는 null(ok가 아니거나 값이 틀림) */
export function nowForecastKp(res) {
  return res?.status === 'ok' && kpOk(res?.forecast?.kp) ? res.forecast.kp : null;
}

/**
 * 화면 시각 screenMs의 { aurora, sea, auroraFrom, seaFrom, block } (Kp는 없으면 null).
 * from: 'actual'(관측) | 'forecast'(그 블록의 모델 예보) | 'now'(지금 예보) | null
 */
export function screenKp(obs, nowKp, screenMs) {
  const none = { aurora: null, sea: null, auroraFrom: null, seaFrom: null, block: null };
  if (obs && screenMs >= obs.toMs) {
    return nowKp === null ? none : { aurora: nowKp, sea: nowKp, auroraFrom: 'now', seaFrom: 'now', block: obs.toMs };
  }
  const b = obs?.blocks.find((x) => screenMs >= x.t && screenMs < x.t + BLOCK_MS);
  if (!b) return none;
  const aurora = b.actualKp ?? b.forecastKp;
  const sea = b.forecastKp ?? b.actualKp;
  return {
    aurora, sea,
    auroraFrom: b.actualKp !== null ? 'actual' : (b.forecastKp !== null ? 'forecast' : null),
    seaFrom: b.forecastKp !== null ? 'forecast' : (b.actualKp !== null ? 'actual' : null),
    block: b.t,
  };
}
