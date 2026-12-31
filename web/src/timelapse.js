// 하늘 타임랩스 "최근 → 지금" (순수 함수, 태양 #12·지구 #43 공용 코드). 결정 008·011·015·016.
// - 실제 사진을 촬영 시각 순으로 빨리 돌리고 항상 '지금'(가장 최근 사진)에서 끝난다.
// - 지금에서 holdSec초 머문 뒤 returnSec초에 걸쳐 처음 장면으로 천천히 겹쳐 돌아간다(툭 바뀌지 않게).
// - 사진 사이는 두 장을 섞기만 한다. 없는 장면을 만들지 않는다. 섞는 비율은 실제 촬영 시각 간격으로 정한다.
// - 시계는 층마다 따로(결정 016): 지구 구름과 태양이 각자 범위·속도를 가진다(LAPSE). 코드는 같은 것을 쓴다.
//   속도는 층마다 한 가지, URL로만 바꿀 수 있다: 지구 ?tl=N, 태양 ?stl=N (둘 다 '하루를 N초에').

export const TIMELAPSE = {
  holdSec: 8, // '지금'에서 머무는 시간
  returnSec: 4, // 지금 → 처음 장면으로 겹쳐 돌아가는 시간
  offSpeed: 6, // 끄면 이 배속으로 '지금'까지 이어 간 뒤 멈춘다(장면이 툭 바뀌지 않게)
};

/**
 * 층마다 시계 설정(결정 016). secPerHour = 실제 1시간이 화면 몇 초인지, windowHours = 최근 몇 시간을 돌리는지,
 * query = 속도를 바꾸는 URL 이름(값은 '하루를 N초에', perDayMin~perDayMax 밖이면 기본값).
 */
export const LAPSE = {
  // 지구 구름: 최근 24시간 적외선 10분 간격, 하루 3분(실제 1시간 = 7.5초, 결정 016). ?tl=로 비교 후 사람이 조정
  earth: { query: 'tl', secPerHour: 7.5, windowHours: 24, perDayMin: 24, perDayMax: 3600 },
  // 태양 표면: 최근 7일, 하루 10초(실제 1시간 ≈ 0.42초)
  sun: { query: 'stl', secPerHour: 10 / 24, windowHours: 7 * 24, perDayMin: 2, perDayMax: 600 },
};

const HOUR_MS = 3_600_000;

/** URL 검색 문자열의 ?{lapse.query}=N(하루를 N초에) → 1시간당 초. 없거나 범위 밖이면 그 층의 기본값 */
export function secPerHourFromQuery(search, lapse = LAPSE.earth) {
  const raw = new URLSearchParams(search ?? '').get(lapse.query);
  if (raw === null || raw.trim() === '') return lapse.secPerHour;
  const perDay = Number(raw);
  if (!Number.isFinite(perDay) || perDay < lapse.perDayMin || perDay > lapse.perDayMax) return lapse.secPerHour;
  return perDay / 24;
}

/** 촬영 시각 순으로 정렬, 깨진 시각(Z 없음 포함)·같은 시각 제거. 원래 배열은 바꾸지 않는다. t = ms */
export function sortFrames(frames) {
  const seen = new Set();
  return frames
    .map((f) => ({ ...f, t: Date.parse(f.observedAtUtc) }))
    .filter((f) => typeof f.observedAtUtc === 'string' && f.observedAtUtc.endsWith('Z') && Number.isFinite(f.t))
    .sort((a, b) => a.t - b.t)
    .filter((f) => (seen.has(f.t) ? false : (seen.add(f.t), true)));
}

/** 가장 최근 사진에서 windowHours 안쪽 사진만 (정렬된 배열을 받는다). 기본은 지구 범위(24시간) */
export function recentFrames(sorted, windowHours = LAPSE.earth.windowHours) {
  if (sorted.length === 0) return [];
  const last = sorted[sorted.length - 1].t;
  return sorted.filter((f) => last - f.t <= windowHours * HOUR_MS);
}

/** 정렬된 사진들이 덮는 시간(시간 단위) */
export function spanHours(sorted) {
  return sorted.length < 2 ? 0 : (sorted[sorted.length - 1].t - sorted[0].t) / HOUR_MS;
}

/** 한 바퀴 계획. span = 돌릴 시간 길이(시간). span이 0이면 늘 '지금' */
export function clockPlan(span, { secPerHour = LAPSE.earth.secPerHour, holdSec = TIMELAPSE.holdSec, returnSec = TIMELAPSE.returnSec } = {}) {
  const playSec = Math.max(0, span) * secPerHour;
  return { span: Math.max(0, span), playSec, holdSec, returnSec, loopSec: playSec + holdSec + returnSec };
}

/**
 * 시계 위치 tSec(초) → { phase, hoursAgo, ret }.
 * play: hoursAgo가 span에서 0으로 줄어듦 / hold: 지금(0) / return: 지금 → 처음으로 겹침(ret 0→1, 부드럽게).
 */
export function clockAt(plan, tSec) {
  if (!(plan.span > 0)) return { phase: 'hold', hoursAgo: 0, ret: 0 };
  const t = ((tSec % plan.loopSec) + plan.loopSec) % plan.loopSec;
  if (t < plan.playSec) return { phase: 'play', hoursAgo: plan.span * (1 - t / plan.playSec), ret: 0 };
  if (t < plan.playSec + plan.holdSec) return { phase: 'hold', hoursAgo: 0, ret: 0 };
  const u = (t - plan.playSec - plan.holdSec) / plan.returnSec;
  return { phase: 'return', hoursAgo: 0, ret: u * u * (3 - 2 * u) }; // smoothstep: 머물다 천천히 시작·끝
}

/**
 * 한 층(태양 또는 지구)이 시계 위치에서 섞을 두 사진 a, b와 비율 mix(0 = a만, 1 = b만), 지금 더 많이 보이는 shown.
 * 이 층의 사진이 시계보다 짧은 시간만 덮으면 그 앞은 가장 오래된 사진에 머문다.
 */
export function blendAt(sorted, clock) {
  const n = sorted.length;
  if (n === 0) return null;
  const last = n - 1;
  if (clock.phase === 'return') return { a: last, b: 0, mix: clock.ret, shown: clock.ret < 0.5 ? last : 0 };
  const target = sorted[last].t - clock.hoursAgo * HOUR_MS;
  if (n === 1 || target >= sorted[last].t) return { a: last, b: last, mix: 0, shown: last };
  if (target <= sorted[0].t) return { a: 0, b: 0, mix: 0, shown: 0 };
  let i = 0;
  while (sorted[i + 1].t <= target) i++; // sorted[i].t <= target < sorted[i+1].t
  const mix = (target - sorted[i].t) / (sorted[i + 1].t - sorted[i].t);
  return { a: i, b: i + 1, mix, shown: mix < 0.5 ? i : i + 1 };
}

/**
 * 그래픽 메모리에 올려 둘 사진 번호(큰 사진용, 저사양 PC): 지금 섞는 두 장 + 곧 쓸 한 장.
 * 지금에 머무는 동안·돌아가는 동안에는 처음 사진(0, 1)을 미리 올린다.
 */
export function framesToKeep(blend, phase, n) {
  if (!blend || n === 0) return [];
  const want = phase === 'play' ? [blend.a, blend.b, blend.b + 1] : [n - 1, 0, ...(phase === 'return' ? [1] : [])];
  return [...new Set(want.filter((i) => i >= 0 && i < n))].sort((x, y) => x - y);
}

/** 구석 시각 표시: 5분 안 = '지금', 1시간 안 = 'N0분 전', 이틀 안 = 'N시간 전', 그 밖 = 'N일 전'(태양 7일) */
export function agoLabel(ms) {
  const min = Math.max(0, ms) / 60_000;
  if (min < 5) return '지금';
  if (min < 55) return `${Math.round(min / 10) * 10}분 전`;
  if (min < 47.5 * 60) return `${Math.round(min / 60)}시간 전`;
  return `${Math.round(min / 1440)}일 전`;
}

/**
 * 지금 보이는 사진이 실제로 얼마나 전 것인지(ms, 결정 015: 시각은 실제). 시계의 hoursAgo는 '가장 최근 사진'에서 센 값이라
 * 저장소 샘플처럼 오래된 사진이면 재생 끝도 '지금'이 아니다 → 실제 지금(nowMs)과 가장 최근 촬영 시각(latestT)의 차이를 더한다.
 * latestT를 모르면 예전처럼 가장 최근 사진 기준.
 */
export function realAgoMs(nowMs, latestT, hoursAgo) {
  const base = Number.isFinite(latestT) ? Math.max(0, nowMs - latestT) : 0;
  return base + Math.max(0, hoursAgo) * HOUR_MS;
}

/**
 * 한 층(지구 또는 태양)의 시계 상태. 층마다 따로 만든다(결정 016). 순수 상태 계산이라 테스트할 수 있다.
 * on = false(끔): offSpeed배로 '지금'까지 이어 간 뒤 지금에 머문다. 처음부터 꺼져 있으면 바로 지금.
 */
export function createClock({ secPerHour = LAPSE.earth.secPerHour, windowHours = LAPSE.earth.windowHours, on = true } = {}) {
  return { secPerHour, windowHours, on, span: 0, t: 0, plan: clockPlan(0, { secPerHour }), parked: !on };
}

/**
 * 층이 덮는 시간을 알림. 시계는 덮는 시간(최대 그 층의 windowHours)에 맞춘다. 처음 알릴 때만 맨 앞에서 시작.
 * latestT(ms) = 그 층의 가장 최근 촬영 시각(구석 표시가 실제 시각 차이를 쓰도록, realAgoMs)
 */
export function addSpan(c, hours, latestT) {
  if (Number.isFinite(latestT)) c.latestT = Math.max(c.latestT ?? -Infinity, latestT);
  const span = Math.min(c.windowHours, Math.max(c.span, hours));
  if (span === c.span) return;
  const old = c.plan;
  const before = c.span > 0 ? clockAt(old, c.t) : null;
  c.span = span;
  c.plan = clockPlan(span, { secPerHour: c.secPerHour });
  if (c.parked) c.t = c.plan.playSec; // 꺼져 있으면 지금에 머묾
  else if (before?.phase === 'play') c.t = (span - before.hoursAgo) * c.secPerHour; // 같은 '몇 시간 전'을 이어 감
  else if (before) c.t = c.plan.playSec + (c.t - old.playSec); // 머묾·돌아감 구간은 그 안의 같은 자리
}

/** 켜고 끄기. 다시 켜면 지금에서 처음으로 겹쳐 돌아가는 구간부터(툭 바뀌지 않게) */
export function setClockOn(c, on) {
  if (c.on === on) return;
  c.on = on;
  if (on && c.parked) {
    c.parked = false;
    c.t = c.plan.playSec + c.plan.holdSec;
  }
}

export function stepClock(c, dt) {
  if (!(c.plan.span > 0)) return clockAt(c.plan, 0);
  if (c.parked) return clockAt(c.plan, c.plan.playSec);
  const p = c.plan;
  if (!c.on) {
    // 끔: 재생 중이면 빨리 이어 가서 지금에 멈춤. 돌아가는 중이었으면 지금 → 처음 섞기를 거꾸로 되돌림
    if (c.t < p.playSec) c.t = Math.min(p.playSec, c.t + dt * TIMELAPSE.offSpeed);
    else if (c.t >= p.playSec + p.holdSec) c.t = Math.max(p.playSec + p.holdSec, c.t - dt);
    if (c.t <= p.playSec + p.holdSec && c.t >= p.playSec) {
      c.t = p.playSec;
      c.parked = true;
    }
    return clockAt(p, c.t);
  }
  c.t = (c.t + dt) % p.loopSec;
  return clockAt(p, c.t);
}
