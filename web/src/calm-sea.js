// 고요의 바다 (#158, Q98 "일단 만들어 보고 확인"): 예보 잔잔(Kp < 4)이면 부서지는 파도 없이 거울 수면 + 느린 파문,
// 활동·폭풍일 때만 파도(sea-mood.js MOOD_PARAMS.swell). three.js·Web Audio와 무관한 순수 계산(계약 테스트 대상).
// 소리(#158 댓글): 잔잔해도 물가에 잔물결이 닿는 작은 찰랑임은 남김(바다멍이 사라지지 않게). 시안 둘을 ?calmsound=1|2로 비교.

/**
 * 느린 파문: 물가 가까운 물 위 몇 곳에서 가끔 동심원이 퍼짐. 셰이더(sea.js)가 같은 숫자를 씀.
 * count 곳이 period초마다 한 번씩(서로 엇갈려) 새 자리에서 시작, speed m/s로 퍼지며 fade초에 걸쳐 잦아듦
 */
export const RINGS = {
  count: 3,
  period: 14, // 한 곳의 파문 한 번(초) — 느긋하게
  speed: 0.55, // 퍼지는 빠르기(m/s)
  fade: 5, // 세기가 1/e로 줄어드는 시간(초)
  wavelength: 0.9, // 동심원 사이 간격(m)
  amp: 0.06, // 수면 기울기 세기(잔물결 0.02~0.035보다 조금 큼 — 반사가 둥글게 일렁이게)
  shoreMin: 4, // 물가에서 바다 쪽 거리 범위(m): 언덕에서 보이는 곳
  shoreMax: 45,
  alongMax: 35, // 해안을 따라 ±(m)
};

const fract = (x) => x - Math.floor(x);
const hash = (n) => fract(Math.sin(n * 127.1 + 311.7) * 43758.5453);

/** k번째 파문 자리의 i번째 차례: { d(물가에서 바다 쪽 m), s(해안 따라 m) } — 셰이더 ringCenter와 같은 식 */
export function ringCenter(k, i) {
  const n = (i % 97) * 7.13 + k * 3.71; // 97로 감아 숫자가 커지지 않게(셰이더 정밀도)
  return {
    d: RINGS.shoreMin + (RINGS.shoreMax - RINGS.shoreMin) * hash(n),
    s: (hash(n + 1.37) * 2 - 1) * RINGS.alongMax,
  };
}

/** k번째 파문의 시각 t에서: 차례 i, 나이 age(초), 반지름 r(m), 세기 a(0~1). 곳마다 period/count씩 엇갈림 */
export function ringState(k, t) {
  const u = t / RINGS.period + k / RINGS.count;
  const i = Math.floor(u);
  const age = (u - i) * RINGS.period;
  const fadeIn = Math.min(1, age / 0.8); // 갑자기 생기지 않게
  const fadeOut = Math.min(1, (RINGS.period - age) / 1.5); // 다음 차례로 넘어가기 전에 0
  return { i, age, r: RINGS.speed * age, a: Math.exp(-age / RINGS.fade) * fadeIn * fadeOut };
}

/** 잔잔 소리 시안: ?calmsound=1|2(그 밖은 1) */
export const CALM_SOUNDS = {
  1: { name: '찰랑(물가에 잔물결이 닿는 작은 소리)', lapEverySec: [2.6, 4.4], rise: 0.12, decay: 0.7, murmur: 0.25 },
  2: { name: '속삭임(낮게 깔린 물결 소리 + 드문 찰랑)', lapEverySec: [5, 8], rise: 0.25, decay: 1.4, murmur: 0.8 },
};
export function calmSoundFromQuery(search) {
  try {
    const v = new URLSearchParams(search ?? '').get('calmsound');
    return v === '2' ? 2 : 1;
  } catch {
    return 1;
  }
}

/**
 * 찰랑 한 번들의 세기(0~1) — 시각 t(초). 간격은 lapEverySec 범위 안에서 차례마다 다름(같은 박자로 들리지 않게),
 * 각 찰랑은 rise초에 커지고 decay초 시간 상수로 잦아듦. 결정적이라 시험할 수 있음
 */
export function lapEnvelope(t, variant = 1) {
  const v = CALM_SOUNDS[variant] ?? CALM_SOUNDS[1];
  const [lo, hi] = v.lapEverySec;
  const mean = (lo + hi) / 2;
  // 차례 i의 시작 = i·mean + (hash(i) − 0.5)·(hi − lo)/2 → 이웃 간격은 [lo, hi] 안에서 차례마다 다름
  const i0 = Math.floor(t / mean);
  let best = 0;
  for (let i = i0 - 2; i <= i0 + 1; i++) {
    const start = i * mean + (hash(i + 0.5) - 0.5) * (hi - lo) * 0.5;
    const age = t - start;
    if (age < 0) continue;
    const e = age < v.rise ? age / v.rise : Math.exp(-(age - v.rise) / v.decay);
    best = Math.max(best, e * (0.7 + 0.3 * hash(i + 9.1)));
  }
  return best;
}

/**
 * 소리 섞기: surf = 파도 소리 세기(MOOD_PARAMS.surf, 잔잔 0 ~ 활동 이상 1) — 부서지는 층과 멀리 깔리는 우르르 층 모두 이 값을 따름.
 * lap = 물가 찰랑·속삭임 세기. 잔잔하면 화면 물결도 작으니(잔물결 0.3) 거의 안 들리게(lapCalm), 파도가 서면 조금 더(lapAtSurf).
 * #202(사람 11/21 밤): 파도가 안 칠 때도 파도 소리가 들림 → 소리를 실제 파도 세기에 맞춤(예전엔 잔잔에서 찰랑 1·우르르 30%)
 */
export const CALM_MIX = { lapCalm: 0.25, lapAtSurf: 0.35 };
export function calmMix(surf) {
  const s = Math.min(1, Math.max(0, Number.isFinite(surf) ? surf : 0));
  return { surf: s, lap: CALM_MIX.lapCalm + (CALM_MIX.lapAtSurf - CALM_MIX.lapCalm) * s };
}

/** 파도 띠(부서짐 메시)를 그릴 필요가 있나 — 거울 바다면 숨겨 그리기 비용을 줄임(fps 같거나 높게) */
export const BREAKER_MIN_SWELL = 0.01;
export const breakerVisible = (swell) => swell > BREAKER_MIN_SWELL;
