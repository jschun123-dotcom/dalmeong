// 지구 바탕 사진(#79). 하나의 시계(결정 017 Q91)가 해 방향으로 낮밤을 계산해 덮으므로, 바탕은 거의 다 밝은
// **가장 최근 한낮 사진**(위성 바로 아래가 한낮일 때)이어야 한다 — 밤 사진이면 이중으로 어두워진다(사람 결정).
// - earthMiddayFromRecent: 수집기 최근 24시간 목록(계약 10절 recent.json)에서 해가 위성 바로 아래에 가장 가까운 장
// - earthNowFromLatest: 최신 사진 한 장(계약 6절 latest.json) — 예전 방식, 비교·테스트용으로 남김
// 순수 함수. 못 쓰면 null → 저장소 샘플(EARTH_SAMPLE, 11/18 03:00 UTC 한낮 사진)로 조용히 대신.
import { EARTH_SAMPLE } from './sources.js';
import { realSunDisc } from './day-night.js';

export const EARTH_LATEST_URL = '/images/earth/latest.json';
export const EARTH_RECENT_URL = '/images/earth/recent.json';
// 계약 18절(결정 017 Q77): 수집기가 PNG → JPEG로 바뀌는 동안 둘 다 받는다
const IMAGE_RE = /^\/images\/earth\/\d{8}T\d{6}Z\.(png|jpg)$/;
const DAY_MS = 24 * 3_600_000;
export const LATE_MS = 60 * 60_000; // 계약 6절: 촬영 후 60분이 넘으면 "사진 갱신 지연"

/**
 * latest.json 본문 → 사진 설명(EARTH_SAMPLE과 같은 모양, live = true) 또는 null.
 * null: 객체 아님, schema ≠ 1, satellite ≠ Himawari-9, observed_at이 Z로 끝나는 UTC 시각 아님,
 *       image가 /images/earth/<시각>.jpg(또는 .png) 아님, width가 양수 아님,
 *       지금보다 24시간 넘게 지난 사진(수집기가 오래 멈춤 — 처음 여는 화면은 샘플이 낫다).
 * 확대용 4d·8d 타일은 캐시에 없으므로 full·tiles = null(1100px 한 장).
 */
export function earthNowFromLatest(json, nowMs) {
  if (json === null || typeof json !== 'object') return null;
  if (json.schema !== 1 || json.satellite !== 'Himawari-9') return null;
  const t = Date.parse(json.observed_at);
  if (typeof json.observed_at !== 'string' || !json.observed_at.endsWith('Z') || !Number.isFinite(t)) return null;
  if (typeof json.image !== 'string' || !IMAGE_RE.test(json.image)) return null;
  if (!Number.isInteger(json.width) || json.width <= 0) return null;
  if (nowMs - t > DAY_MS) return null;
  return {
    ...EARTH_SAMPLE,
    live: true,
    observedAtUtc: new Date(t).toISOString().replace('.000Z', 'Z'),
    source: typeof json.credit === 'string' ? json.credit : EARTH_SAMPLE.source,
    provider: typeof json.source?.via === 'string' ? json.source.via : EARTH_SAMPLE.provider,
    processed: '수집기가 타일 4장을 이어 붙임',
    preview: { url: json.image, px: json.width },
    full: null,
    tiles: null,
  };
}

/**
 * 계약 10절 recent.json → 가장 최근 한낮 사진 설명(live = true, midday = true) 또는 null.
 * 받는 법은 10절 그대로: 목록 전체가 틀리면(schema·satellite·frames) null, 형식 틀린 장은 그 장만 빼고,
 * 가장 최근 장이 지금보다 24시간 넘게 지났거나 남은 장이 없으면 null.
 * 고르기: 위성(동경 satLonDeg) 쪽 원판에서 해가 가장 정면에 가까운 장 = 실제 해 방향의 관측자 쪽 성분(realSunDisc z)이 가장 큼.
 * 24시간 목록에는 한낮이 한 번 있으므로 그 시각의 장(매시 정각이라 한낮에서 30분 안)이 골라진다.
 * newestAtUtc = 목록의 가장 최근 장(수집기가 살아 있는지 — 구석 '사진 갱신 지연'에 씀)
 */
export function earthMiddayFromRecent(json, nowMs, satLonDeg = EARTH_SAMPLE.longitudeDeg) {
  if (json === null || typeof json !== 'object') return null;
  if (json.schema !== 1 || json.satellite !== 'Himawari-9' || !Array.isArray(json.frames)) return null;
  if (!Number.isInteger(json.width) || json.width <= 0) return null;
  const frames = json.frames
    .filter((f) => f && typeof f.observed_at === 'string' && f.observed_at.endsWith('Z') && typeof f.image === 'string' && IMAGE_RE.test(f.image))
    .map((f) => ({ t: Date.parse(f.observed_at), image: f.image }))
    .filter((f) => Number.isFinite(f.t));
  if (frames.length === 0) return null;
  const newest = Math.max(...frames.map((f) => f.t));
  if (nowMs - newest > DAY_MS) return null;
  let best = null;
  for (const f of frames) {
    const z = realSunDisc(new Date(f.t), satLonDeg)[2];
    if (!best || z > best.z || (z === best.z && f.t > best.t)) best = { ...f, z };
  }
  const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');
  return {
    ...EARTH_SAMPLE,
    live: true,
    midday: true,
    observedAtUtc: iso(best.t),
    newestAtUtc: iso(newest),
    source: typeof json.credit === 'string' ? json.credit : EARTH_SAMPLE.source,
    provider: typeof json.source?.via === 'string' ? json.source.via : EARTH_SAMPLE.provider,
    processed: '수집기가 타일 4장을 이어 붙임',
    preview: { url: best.image, px: json.width },
    full: null,
    tiles: null,
  };
}

/** 샘플 사진 설명(live = false) */
export function earthSample() {
  return { ...EARTH_SAMPLE, live: false };
}

/** UTC 시각 → KST 'HH:MM' / 'MM/DD HH:MM' */
function kst(ms, withDate) {
  const s = new Date(ms + 9 * 3_600_000).toISOString();
  return withDate ? `${s.slice(5, 7)}/${s.slice(8, 10)} ${s.slice(11, 16)}` : s.slice(11, 16);
}

/**
 * 장면 구석 짧은 표시(계약 6절 "히마와리-9 · 14:50 촬영", KST).
 * 실제 사진이 촬영 후 60분 이상이면 " · 사진 갱신 지연". 샘플이면 날짜와 '샘플'을 붙인다(지금 사진으로 오인하지 않게).
 */
export function earthCaption(photo, nowMs) {
  const t = Date.parse(photo.observedAtUtc);
  if (!photo.live) return `히마와리-9 · ${kst(t, true)} 촬영 (샘플)`;
  if (photo.midday) {
    // 바탕은 한낮 사진이라 늘 몇 시간 전 — '갱신 지연'은 수집기의 가장 최근 장으로 판단
    const late = nowMs - Date.parse(photo.newestAtUtc) >= LATE_MS ? ' · 사진 갱신 지연' : '';
    return `히마와리-9 · ${kst(t, true)} 한낮 사진${late}`;
  }
  const late = nowMs - t >= LATE_MS ? ' · 사진 갱신 지연' : '';
  return `히마와리-9 · ${kst(t, false)} 촬영${late}`;
}

/** 출처 패널 지구 줄(계약 6절 문구) */
export function earthCreditText(photo) {
  const t = Date.parse(photo.observedAtUtc);
  const when = `${new Date(t + 9 * 3_600_000).toISOString().slice(0, 16).replace('T', ' ')} KST`;
  const kind = photo.live ? '실제 관측 사진' : '실제 관측 사진(샘플)';
  return `지구: 히마와리-9 ${kind}, ${when} 촬영 · 지구 바탕은 가장 최근 한낮 사진(낮밤은 시계 시각의 해 방향으로 계산) · 출처: JMA 기상위성센터 웹사이트 (${photo.source}) · ${photo.processed} · 크기를 바꾸고 화면의 원판에 입혀 가공`;
}
