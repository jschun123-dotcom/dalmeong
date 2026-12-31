// 돌아가는 지구 공의 자료 고르기(#187, 결정 018) — 순수 함수(계약 테스트 대상).
// - 바탕: /earth/base/base.json(계약 20-3, schema 2: Blue Marble 2004년 1~12월 + Black Marble) — 낮은 화면 시각의 달(UTC), 밤 불빛 하나
// - 구름: /images/earth/global/recent.json(계약 20-1, GMGSI 매시 등장방형) — 화면 시각의 실제 사진
// - 히마와리 실제 컬러: /images/earth/recent.json(계약 10절, 보이는 면) — 화면 시각의 실제 사진
// 화면 시각에 사진이 없으면: 가장 최근 사진보다 뒤(수집 지연 약 30~40분)는 가장 최근 사진 유지, 목록보다 오래된 곳은 겹을 빼고 바탕만.

export const BASE_URL = '/earth/base/base.json';
export const GLOBAL_RECENT_URL = '/images/earth/global/recent.json';
export const HIMAWARI_RECENT_URL = '/images/earth/recent.json';
export const TRACK = { holdAfterMs: 3 * 3_600_000, fadeBeforeMs: 30 * 60_000 };

const isIsoZ = (s) => typeof s === 'string' && s.endsWith('Z') && Number.isFinite(Date.parse(s));

/** base.json(schema 2 월별, 예전 1도 읽음) → { day: [{url, month|null}], night: url|null, credit, note } 또는 null(낮 바탕이 없으면) */
export function parseBase(json) {
  if (!json || typeof json !== 'object' || ![1, 2].includes(json.schema) || !Array.isArray(json.maps)) return null;
  const ok = (m) => m && typeof m.file === 'string' && m.file.startsWith('/earth/base/');
  const day = json.maps
    .filter((m) => ok(m) && /day/i.test(m.role ?? '') && !/night/i.test(m.role ?? ''))
    .map((m) => ({ url: m.file, month: Number.isInteger(m.month) && m.month >= 1 && m.month <= 12 ? m.month : null, source: m.source ?? '' }));
  const night = json.maps.find((m) => ok(m) && /night/i.test(m.role ?? ''));
  if (day.length === 0) return null;
  return { day, night: night?.file ?? null, nightSource: night?.source ?? '', credit: typeof json.credit === 'string' ? json.credit : 'NASA', note: json.note ?? '' };
}

/** 화면 시각의 달(UTC 1~12)에 맞는 낮 바탕. 월별이 없으면 첫 장 */
export function dayMapFor(base, ms) {
  const month = new Date(ms).getUTCMonth() + 1;
  return (base.day.find((d) => d.month === month) ?? base.day.find((d) => d.month === null) ?? base.day[0]).url;
}

/** 목록(계약 20-1 또는 10절 모양) → [{t, url}] 오래된 순, 같은 시각 한 번. prefix 밖의 주소·시각 틀린 장은 뺌. 못 쓰면 [] */
export function framesFrom(json, prefix) {
  if (!json || typeof json !== 'object' || json.schema !== 1 || !Array.isArray(json.frames)) return [];
  const seen = new Set();
  return json.frames
    .filter((f) => f && isIsoZ(f.observed_at) && typeof f.image === 'string' && f.image.startsWith(prefix))
    .map((f) => ({ t: Date.parse(f.observed_at), url: f.image }))
    .sort((a, b) => a.t - b.t)
    .filter((f) => (seen.has(f.t) ? false : (seen.add(f.t), true)));
}

/**
 * 화면 시각 tMs에 쓸 두 장과 섞는 비율, 겹 세기 w(0 = 바탕만, 1 = 사진 그대로).
 * 사이: 앞뒤 두 장을 시각 비율로 섞음 / 가장 최근 뒤: 그 장 유지(holdAfterMs까지) / 가장 오래된 앞: fadeBeforeMs에 걸쳐 바탕으로.
 */
export function trackAt(frames, tMs, opt = TRACK) {
  const n = frames.length;
  if (n === 0) return null;
  const last = frames[n - 1];
  if (tMs >= last.t) return { a: n - 1, b: n - 1, mix: 0, w: tMs - last.t <= opt.holdAfterMs ? 1 : 0 };
  if (tMs <= frames[0].t) {
    const gap = frames[0].t - tMs;
    return { a: 0, b: 0, mix: 0, w: gap >= opt.fadeBeforeMs ? 0 : 1 - gap / opt.fadeBeforeMs };
  }
  let lo = 0, hi = n - 1; // frames[lo].t <= t < frames[hi].t
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (frames[mid].t <= tMs) lo = mid;
    else hi = mid;
  }
  return { a: lo, b: hi, mix: (tMs - frames[lo].t) / (frames[hi].t - frames[lo].t), w: 1 };
}

/**
 * 월별 바탕 바꾸기(Codex e5d3156 P2): 보이는 주소(shown)와 받는 중인 주소(pending)를 따로 둔다.
 * - request(url, now): 지금 원하는 주소. 새로 받아야 하면 그 주소, 아니면 null(이미 보이거나 받는 중, 실패 뒤 retryMs 안)
 *   원하는 것이 이미 보이는 것이면 받는 중이던 다른 주소는 버림(늦게 와도 안 씀)
 * - settle(url, ok, now): 받기 끝. 지금 받는 중인 주소일 때만 true(보여 줌). 실패면 retryMs 뒤 다시
 */
export function createMapSwitch(shown = null, retryMs = 30_000) {
  const s = { shown, pending: null, failedUrl: null, failedAt: -Infinity };
  return {
    get shown() { return s.shown; },
    get pending() { return s.pending; },
    request(url, now) {
      if (url === s.shown) { s.pending = null; return null; }
      if (url === s.pending) return null;
      if (url === s.failedUrl && now - s.failedAt < retryMs) return null;
      s.pending = url;
      return url;
    },
    settle(url, ok, now) {
      if (url !== s.pending) return false; // 늦게 온 예전 요청
      s.pending = null;
      if (!ok) { s.failedUrl = url; s.failedAt = now; return false; }
      s.shown = url;
      return true;
    },
  };
}

/** 들고 있을 사진 번호: 지금 두 장 + 다음 ahead장(화면 시각은 앞으로 흐름) */
export function keepFor(track, n, ahead = 2) {
  if (!track) return [];
  const want = [track.a, track.b];
  for (let k = 1; k <= ahead; k++) if (track.b + k < n) want.push(track.b + k);
  return [...new Set(want)];
}
