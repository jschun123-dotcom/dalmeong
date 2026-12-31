// 우주 날씨 예보가 바다 분위기를 바꾼다(#113, 결정 014): three.js와 무관한 순수 계산 (계약 테스트 대상).
// 단계 경계는 계약 12절(달 라디오 곡 묶음)과 같다 — room(PR #101 stage_from_forecast)과 같은 규칙:
//   kp < 4.00 잔잔 · 4.00 ≤ kp < 5.00 활동 · kp ≥ 5.00 폭풍. 이전 예보(P)가 있으면 status가 ok가 아니어도 그 kp.
//   no_model · forecast 없음 · 응답 없음 · 형식 오류 · kp가 숫자 아님 → 잔잔.
// 변화 폭은 작게(결정 014), 단계가 바뀌면 몇 분에 걸쳐 천천히(결정 008·011).

export const MOODS = ['calm', 'active', 'storm'];
export const MOOD_LABEL = { calm: '잔잔', active: '활동', storm: '폭풍' };
export const ACTIVE_KP = 4.0; // 오로라 단계 2의 시작(계약 5절)
export const STORM_KP = 5.0; // storm·G1과 같은 경계(계약 3·5절)
const STATUSES = ['ok', 'issuing', 'input_missing', 'expired', 'no_model'];

/** 표시 Kp → 단계. 숫자가 아니면(NaN·문자·불리언 포함) 잔잔 */
export function moodFromKp(kp) {
  if (typeof kp !== 'number' || !Number.isFinite(kp)) return 'calm';
  if (kp >= STORM_KP) return 'storm';
  if (kp >= ACTIVE_KP) return 'active';
  return 'calm';
}

/** /forecast 응답(계약 3절) 또는 null(응답 없음) → 단계 */
export function moodFromForecast(res) {
  if (!res || typeof res !== 'object' || Array.isArray(res)) return 'calm';
  if (!STATUSES.includes(res.status) || res.status === 'no_model') return 'calm';
  const f = res.forecast;
  if (!f || typeof f !== 'object' || Array.isArray(f)) return 'calm';
  return moodFromKp(f.kp);
}

/** 주소 옵션 `?sea=calm|active|storm` → 단계(시연용으로 예보 대신 고정). 없거나 다른 값이면 null */
export function seaOverride(search) {
  try {
    const v = new URLSearchParams(search ?? '').get('sea');
    return MOODS.includes(v) ? v : null;
  } catch {
    return null;
  }
}

// #202 ⑤(사람 11/21 밤): 설정의 '우주 날씨 보기' — 'live'(실제 예보) | calm | active | storm, 이 브라우저에 저장.
// 주소 옵션 ?sea=가 있으면 그것이 먼저(시연용). 고른 값은 ?sea=와 같은 단계로 바다·오로라·막·태양풍에 쓰임
const SEA_VIEW_KEY = 'dalmeong.seaView';
export const SEA_VIEWS = ['live', ...MOODS];
export function loadSeaView(storage) {
  try {
    const v = storage?.getItem(SEA_VIEW_KEY);
    return SEA_VIEWS.includes(v) ? v : 'live';
  } catch {
    return 'live';
  }
}
export function saveSeaView(storage, v) {
  try {
    if (SEA_VIEWS.includes(v)) storage?.setItem(SEA_VIEW_KEY, v);
  } catch {
    /* 저장 못 하면 이번만 */
  }
}
/** 지금 고정할 단계(없으면 null = 실제 예보)와 출처('url' | 'setting' | null) */
export function seaFixedFrom(search, view) {
  const q = seaOverride(search);
  if (q) return { mood: q, from: 'url' };
  return MOODS.includes(view) ? { mood: view, from: 'setting' } : { mood: null, from: null };
}

// 단계별 연출 값. 활동 = #56에서 사람이 확인한 지금 바다 그대로(모두 1, 초록 0).
// swell: 너울·세트 세기 배율(셰이더 setStrength에 곱함 → 수면 높이·스워시·부서짐 띠가 함께 변함)
// ripple: 잔물결(반짝임) 배율 — 잔잔은 거울처럼 / glow: 수면의 은은한 초록 일렁임(폭풍만)
// depth: 파도 소리 깊이(0 = 지금 소리, 1 = 낮은 우르릉이 커지고 필터가 내려감)
// #158(Q98) 고요의 바다: 잔잔은 너울 0(부서지는 파도·스워시 없는 거울 수면) + rings(느린 파문, calm-sea.js),
// surf: 파도 소리 세기(잔잔 0 → 물가 찰랑임만 남음, calm-sea.js calmMix). 활동·폭풍은 예전 그대로(폭풍이 조금 더 큼)
// #202 묶음 ⑤(사람 11/21 밤, 결정 018): 잔잔해도 작은 너울·파도(거울 수면 Q98을 바꿈 — 파문은 반만 남김), 폭풍은 결정 014 한계(1.3)까지
// 올려 센 단계에서 더 크게 부서짐. 소리(surf)도 너울을 따라 잔잔은 작게
// #274(사람 11/23): 잔잔해도 '작은 너울'이 아니라 파도가 보이게 — 잔잔 너울 0.35 → 0.6(?tune=1 '잔잔 파도 높이'로 사람이 고름).
// 단계 차이(잔잔 < 활동 < 폭풍)는 유지. 소리(surf)는 음량 유지 결정(사람 11/23)대로 그대로
export const MOOD_PARAMS = {
  calm: { swell: 0.6, ripple: 0.4, glow: 0, depth: 0, surf: 0.35, rings: 0.5 },
  active: { swell: 1.0, ripple: 1.0, glow: 0, depth: 0.35, surf: 1, rings: 0 },
  storm: { swell: 1.3, ripple: 1.3, glow: 1, depth: 1, surf: 1, rings: 0 },
};

/** 단계를 이어지는 수(level)로: 잔잔 0, 활동 1, 폭풍 2 */
export const moodLevel = (mood) => Math.max(0, MOODS.indexOf(mood));

/** 한 단계(잔잔→활동, 활동→폭풍)를 옮겨 가는 데 걸리는 시간(초). 잔잔→폭풍은 두 배 */
export const STEP_SEC = 180;

/** 지금 level을 목표 쪽으로 dt초만큼 일정한 속도(한 단계 stepSec초)로 옮김. 넘치지 않음 */
export function stepLevel(level, target, dt, stepSec = STEP_SEC) {
  const max = Math.max(0, dt) / stepSec;
  const diff = target - level;
  if (Math.abs(diff) <= max) return target;
  return level + Math.sign(diff) * max;
}

/** level(0~2) → 연출 값. 단계 사이는 부드러운 계단(smoothstep)으로 섞어 시작·끝이 튀지 않게 */
export function moodParams(level) {
  const x = Math.min(2, Math.max(0, level));
  const i = Math.min(1, Math.floor(x));
  const u = x - i;
  const k = u * u * (3 - 2 * u);
  const a = MOOD_PARAMS[MOODS[i]];
  const b = MOOD_PARAMS[MOODS[i + 1]];
  const out = {};
  for (const key of Object.keys(a)) out[key] = a[key] + (b[key] - a[key]) * k;
  return out;
}

/**
 * 바다 분위기 상태: 목표 단계와 지금 level. 처음 정해진 목표는 바로(아직 아무도 변화를 보지 않음), 그다음부터 천천히.
 */
export function createMoodState() {
  let level = null;
  let target = 'calm';
  let stepSec = STEP_SEC;
  return {
    /** 한 단계에 걸리는 시간(초). 지난 폭풍 다시 보기(#86)는 짧게 */
    setStepSec(sec) {
      stepSec = sec > 0 ? sec : STEP_SEC;
    },
    setTarget(mood) {
      target = MOODS.includes(mood) ? mood : 'calm';
      if (level === null) level = moodLevel(target);
    },
    step(dt) {
      if (level === null) level = moodLevel(target);
      level = stepLevel(level, moodLevel(target), dt, stepSec);
      return moodParams(level);
    },
    get target() { return target; },
    get level() { return level ?? moodLevel(target); },
  };
}
