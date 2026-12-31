// #187: 화면 시각의 오로라·바다 Kp — 계약 15절 관측소 블록에서, 규칙(오로라 = 관측 우선, 바다 = 그때 예보 우선)대로.
// 관측소 응답은 계약 그대로일 때만 받는다(Codex e5d3156 P2): 어긋나면 전체 거부 → 지금 예보로 대신.
import { describe, expect, it } from 'vitest';
import { SERIES_BLOCKS, nowForecastKp, parseObservatory, screenKp } from './screen-weather.js';

const H = 3_600_000;
const TO = Date.UTC(2026, 10, 21, 6);
const FROM = TO - 7 * 24 * H;
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
/** 계약 15절대로 56블록(기본: 예보 없음·관측 1.0 확정), over(i, 블록)로 몇 개만 바꿈 */
function series(over = () => {}) {
  const blocks = Array.from({ length: SERIES_BLOCKS }, (_, i) => {
    const b = { target_start: iso(FROM + i * 3 * H), forecast_kp: null, actual_kp: 1.0, actual_status: 'definitive' };
    over(i, b);
    return b;
  });
  return { now: iso(TO + 12 * 60_000), series: { from: iso(FROM), to: iso(TO), blocks } };
}
const at = (h) => TO + h * H; // TO 기준 시각
// 마지막 블록(TO−3h): 예보 4.33·관측 아직 없음 / TO−9h: 예보 2.1·관측 3.0 / TO−15h: 예보 없음·관측 5.67 / TO−21h: 둘 다 없음
const good = series((i, b) => {
  if (i === 55) Object.assign(b, { forecast_kp: 4.33, actual_kp: null, actual_status: null });
  if (i === 53) Object.assign(b, { forecast_kp: 2.1, actual_kp: 3.0 });
  if (i === 51) Object.assign(b, { forecast_kp: null, actual_kp: 5.67 });
  if (i === 49) Object.assign(b, { forecast_kp: null, actual_kp: null, actual_status: null });
});

describe('관측소 응답 읽기(계약 15절 그대로만)', () => {
  it('정상: 56블록, 3시간 간격', () => {
    const o = parseObservatory(good);
    expect(o.blocks).toHaveLength(56);
    expect(o.blocks[0].t).toBe(FROM);
    expect(o.blocks[55]).toEqual({ t: TO - 3 * H, forecastKp: 4.33, actualKp: null });
    expect(o.toMs).toBe(TO);
  });
  it('now: Z 시각이고 to = now가 든 3시간 블록의 시작일 때만(Codex c835bb3 P2, 계약 15절 경계값)', () => {
    const withNow = (now) => ({ ...good, now });
    expect(parseObservatory(withNow(iso(TO)))).not.toBeNull(); // now = to 정각 → 정상
    expect(parseObservatory(withNow(iso(TO + 3 * H - 1000)))).not.toBeNull(); // 같은 블록 끝
    expect(parseObservatory(withNow(iso(TO + 3 * H)))).toBeNull(); // to가 now 블록보다 한 블록 앞
    expect(parseObservatory(withNow(iso(TO - 1000)))).toBeNull(); // to가 now보다 뒤
    const { now: _drop, ...noNow } = good;
    expect(parseObservatory(noNow)).toBeNull(); // now 없음
    expect(parseObservatory(withNow('2026-11-21T06:12:03'))).toBeNull(); // Z 없음
    expect(parseObservatory(withNow('어제'))).toBeNull();
    expect(parseObservatory(withNow(Date.parse(iso(TO))))).toBeNull(); // 숫자
  });
  it('블록 55개·57개는 거부', () => {
    const short = series();
    short.series.blocks.pop();
    expect(parseObservatory(short)).toBeNull();
    const long = series();
    long.series.blocks.push({ ...long.series.blocks[55], target_start: iso(TO) });
    expect(parseObservatory(long)).toBeNull();
  });
  it('중복·역순·빠진 블록(간격이 3시간이 아님)은 거부 — 고치거나 다시 줄 세우지 않음', () => {
    expect(parseObservatory(series((i, b) => { if (i === 10) b.target_start = iso(FROM + 9 * 3 * H); }))).toBeNull();
    const rev = series();
    rev.series.blocks.reverse();
    expect(parseObservatory(rev)).toBeNull();
    expect(parseObservatory(series((i, b) => { if (i === 30) b.target_start = iso(FROM + 30 * 3 * H + 60_000); }))).toBeNull();
  });
  it('잘못된 Kp(범위 밖·글자·NaN)는 null로 바꾸지 않고 전체 거부', () => {
    expect(parseObservatory(series((i, b) => { if (i === 5) b.forecast_kp = 12; }))).toBeNull();
    expect(parseObservatory(series((i, b) => { if (i === 5) b.actual_kp = 'x'; }))).toBeNull();
    expect(parseObservatory(series((i, b) => { if (i === 5) b.actual_kp = Number.NaN; }))).toBeNull();
  });
  it('관측과 상태는 함께: 관측 있는데 상태 없음 / 관측 없는데 상태 있음 → 거부', () => {
    expect(parseObservatory(series((i, b) => { if (i === 5) b.actual_status = null; }))).toBeNull();
    expect(parseObservatory(series((i, b) => { if (i === 5) b.actual_kp = null; }))).toBeNull();
  });
  it('from·to가 틀리면 거부(7일이 아님, 3시간 경계 아님, Z 없음), series 없음도 거부', () => {
    const g = series();
    expect(parseObservatory({ series: { ...g.series, from: iso(FROM + 3 * H) } })).toBeNull();
    expect(parseObservatory({ series: { ...g.series, to: iso(TO + 60_000) } })).toBeNull();
    expect(parseObservatory({ series: { ...g.series, to: '2026-11-21T06:00:00' } })).toBeNull();
    expect(parseObservatory({})).toBeNull();
    expect(parseObservatory(null)).toBeNull();
  });
  it('지금 예보는 ok일 때만', () => {
    expect(nowForecastKp({ status: 'ok', forecast: { kp: 3.5 } })).toBe(3.5);
    expect(nowForecastKp({ status: 'expired', forecast: { kp: 3.5 } })).toBeNull();
    expect(nowForecastKp(null)).toBeNull();
  });
});

describe('화면 시각의 Kp', () => {
  const obs = parseObservatory(good);
  it('둘 다 있으면: 오로라 = 실제, 바다 = 그때 모델 예보', () => {
    expect(screenKp(obs, 1, at(-7.5))).toEqual({ aurora: 3.0, sea: 2.1, auroraFrom: 'actual', seaFrom: 'forecast', block: at(-9) });
  });
  it('모델 이전 구간(예보 없음): 바다도 실제 관측', () => {
    const k = screenKp(obs, 1, at(-15));
    expect([k.aurora, k.sea, k.seaFrom]).toEqual([5.67, 5.67, 'actual']);
  });
  it('확정 전 최근 블록(관측 없음): 오로라도 예보', () => {
    const k = screenKp(obs, 1, at(0) - 1);
    expect([k.aurora, k.auroraFrom, k.sea]).toEqual([4.33, 'forecast', 4.33]);
  });
  it('지금 블록(series.to 뒤): 지금 예보로 둘 다, 없으면 null', () => {
    expect(screenKp(obs, 2.5, at(0)).aurora).toBe(2.5);
    expect(screenKp(obs, null, at(1)).aurora).toBeNull();
  });
  it('블록이 비었거나 범위 밖, 관측소 없음(거부됨) → null(지금 예보로 대신)', () => {
    expect(screenKp(obs, 1, at(-20)).sea).toBeNull();
    expect(screenKp(obs, 1, FROM - 1).aurora).toBeNull();
    expect(screenKp(null, 1, at(-8)).aurora).toBeNull();
  });
});
