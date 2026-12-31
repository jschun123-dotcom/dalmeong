// 예보로 우주 날씨 보이기(#150, 결정 017 Q95): three.js와 무관한 순수 계산 (계약 테스트 대상).
//   ① 태양풍 빛줄기: 속도·밀도는 수집기의 실제 태양풍(api /solar-wind, 계약 17절), 색·밝기는 예보 단계(Q75)
//   ② 자기장 막(자기권계면): 태양풍 압력·Bz로 거리와 모양을 Shue 외(1998) 식으로 계산. 크기만 줄여 그림(연출)
//   ③ 오로라 고리: 기존 오로라(aurora.js, Kp → 단계)를 그대로 쓰고, 주소 옵션(?sea=)·다시 보기 때도 같은 단계로
// 실제로는 눈에 보이지 않는 것을 보이게 만든 연출이다(출처 패널).

/** 양성자 질량 × (cm⁻³ → m⁻³) × (km/s → m/s)² → nPa: 1.6726e-27 kg × 1e6 × 1e6 × 1e9 */
const PRESSURE_K = 1.6726e-6;

/** 태양풍 동압(nPa) = m_p · n · v². n: cm⁻³, v: km/s. 값이 이상하면 null */
export function dynamicPressure(densityCc, speedKms) {
  if (!(densityCc > 0) || !(speedKms > 0)) return null;
  return PRESSURE_K * densityCc * speedKms * speedKms;
}

/** Shue 외(1998) 자기권계면 코 거리 r0(지구 반지름). P: nPa, bz: nT(없으면 0) */
export function magnetopauseR0(pressureNpa, bzNt = 0) {
  const bz = Number.isFinite(bzNt) ? bzNt : 0;
  return (10.22 + 1.29 * Math.tanh(0.184 * (bz + 8.14))) * Math.pow(pressureNpa, -1 / 6.6);
}

/** Shue 외(1998) 꼬리 벌어짐 α */
export function magnetopauseAlpha(pressureNpa, bzNt = 0) {
  const bz = Number.isFinite(bzNt) ? bzNt : 0;
  return (0.58 - 0.007 * bz) * (1 + 0.024 * Math.log(pressureNpa));
}

/** 해 방향에서 θ(라디안)만큼 벌어진 곳의 자기권계면 거리: r = r0 · (2 / (1 + cos θ))^α */
export function magnetopauseR(theta, r0, alpha) {
  return r0 * Math.pow(2 / (1 + Math.cos(theta)), alpha);
}

/** 정지궤도 거리(지구 반지름). r0가 이보다 작으면 정지궤도 위성이 자기권 밖(큰 폭풍 때 실제로 일어남) */
export const GEO_RE = 42164 / 6371;

/**
 * 그리는 크기(연출): 실제 10 Re를 그대로 그리면 하늘을 다 덮으므로(관측자가 정지궤도 6.6 Re 거리) 줄여 그린다.
 * 지구 반지름 1을 그대로 두고 그 바깥만 scale배 → 눌리는 비율(r0가 줄어드는 정도)은 실제 식 그대로 보인다.
 */
export const VIS = { scale: 0.15 };
export function visRadius(rRe, scale = VIS.scale) {
  return 1 + scale * (rRe - 1);
}

/** 단계별(잔잔·활동·폭풍) 대표 태양풍: 실제 값이 없을 때(응답 없음·?sea= 주소 옵션·다시 보기) 쓰는 흔한 값 */
export const TYPICAL_WIND = {
  calm: { speedKms: 400, densityCc: 5, bzNt: 0 },
  active: { speedKms: 550, densityCc: 9, bzNt: -5 },
  storm: { speedKms: 750, densityCc: 20, bzNt: -12 },
};
const ORDER = ['calm', 'active', 'storm'];

/**
 * 화면에 쓸 태양풍. 실제 값(api)이 있고 주소 옵션이 아니면 실제, 아니면 단계의 대표 값.
 * real: { speed_kms, density_cc, bz_gsm_nt } | null, mood: 'calm'|'active'|'storm', useReal: boolean
 */
export function windFor(real, mood, useReal) {
  const t = TYPICAL_WIND[ORDER.includes(mood) ? mood : 'calm'];
  if (useReal && real && real.speed_kms > 0 && real.density_cc > 0) {
    const bzMissing = !Number.isFinite(real.bz_gsm_nt); // 계약상 Bz는 없을 수 있음 → 0으로 그리되 출처에 '0 가정'으로 알림
    return { speedKms: real.speed_kms, densityCc: real.density_cc, bzNt: bzMissing ? 0 : real.bz_gsm_nt, real: true, bzMissing };
  }
  return { ...t, real: false };
}

/**
 * 지금 그리는 태양풍이 어디서 왔나(출처 패널 문구용, Codex dec50e7 ②). useReal false면 주소 옵션(?sea=) 또는 다시 보기,
 * useReal인데 windFor가 대표값을 줬으면(응답 없음·관측 없음·이상한 값) 'none'
 */
export function windSource(wind, { useReal, replaying }) {
  if (!useReal) return replaying ? 'replay' : 'option';
  if (!wind?.real) return 'none';
  return wind.bzMissing ? 'real-no-bz' : 'real';
}
const WIND_WHY = { none: '지금 실제 관측을 받지 못함', option: '주소 옵션 ?sea=', replay: '지난 폭풍 다시 보기' };
/**
 * 출처 패널 '연출' 칸의 태양풍 문구: 실제 관측일 때만 "실제 측정값", 아니면 "예보 단계별 대표값".
 * 'real-no-bz'(Codex c7983a2 ②): 속도·밀도는 실제인데 Bz 관측이 없어 0으로 가정한 때 — 가정값을 실측이라 하지 않음
 */
export function spaceWeatherCredit(source) {
  const tail = '막까지 거리는 Shue 외 1998 식, 크기는 줄여 그림, 색·밝기는 예보 단계 — 잔잔하면 안 보이고 활동·폭풍 때만 옅게';
  if (source === 'real') return `태양풍 빛·자기장 막: 눈에 안 보이는 태양풍을 실제 측정값으로 그린 연출(속도·밀도·Bz는 실제 태양풍 관측, ${tail})`;
  if (source === 'real-no-bz') return `태양풍 빛·자기장 막: 눈에 안 보이는 태양풍을 실제 측정값으로 그린 연출(속도·밀도는 실제 태양풍 관측, Bz 관측 없음, 0 가정, ${tail})`;
  return `태양풍 빛·자기장 막: 눈에 안 보이는 태양풍을 예보 단계별 대표값으로 그린 연출(${WIND_WHY[source] ?? WIND_WHY.none} — 속도·밀도·Bz는 단계의 흔한 값, ${tail})`;
}

/** 막·흐름 띠를 다시 만들어야 하나(Codex dec50e7 ①): 마지막으로 그린 r0 또는 alpha에서 눈에 띄게 달라졌을 때 */
export const RESHAPE = { r0: 0.02, alpha: 0.002 };
export function needsReshape(drawn, m) {
  return !drawn || Math.abs(m.r0 - drawn.r0) > RESHAPE.r0 || Math.abs(m.alpha - drawn.alpha) > RESHAPE.alpha;
}

/** 태양풍 → 자기권계면(지구 반지름)과 그리는 크기 */
export function magnetosphereFor(wind) {
  const p = dynamicPressure(wind.densityCc, wind.speedKms) ?? dynamicPressure(5, 400);
  const r0 = magnetopauseR0(p, wind.bzNt);
  return { pressureNpa: p, r0, alpha: magnetopauseAlpha(p, wind.bzNt), visR0: visRadius(r0), insideGeo: r0 < GEO_RE };
}

/**
 * 단계별 그림 값(level 0~2, 단계 사이는 바다와 같은 smoothstep). 처음엔 옅게(잔잔은 거의 안 보임).
 * stream: 빛줄기 밝기, shell: 막 밝기, color: 빛줄기 색, shellColor: 막 색(오로라처럼 활동 초록 → 폭풍 분홍)
 */
export const LOOK = {
  calm: { stream: 0, shell: 0, color: [0.7, 0.8, 1.0], shellColor: [0.55, 0.7, 1.0] }, // #202(사람 11/21 15시): 잔잔하면 안 보임 — 활동·폭풍 때만 아주 옅게
  active: { stream: 0.18, shell: 0.022, color: [1.0, 0.92, 0.7], shellColor: [0.45, 0.95, 0.7] },
  storm: { stream: 0.3, shell: 0.045, color: [1.0, 0.7, 0.45], shellColor: [0.95, 0.5, 0.75] },
};
/** #312 ⑩(사람 11/24 '자기장 좀 연하게'): 활동·폭풍 때 막 밝기 배율(임시 0.6, ?tune=1 '자기장 막 진하기'로 사람이 고름). 잔잔은 막이 0이라 그대로 */
export const SHELL_DIM = { k: 0.6 };
export function lookFor(level) {
  const x = Number.isFinite(level) ? Math.min(2, Math.max(0, level)) : 0;
  const i = Math.min(1, Math.floor(x));
  const u = x - i;
  const k = u * u * (3 - 2 * u);
  const a = LOOK[ORDER[i]];
  const b = LOOK[ORDER[i + 1]];
  const mix = (p, q) => p + (q - p) * k;
  return {
    stream: mix(a.stream, b.stream),
    shell: mix(a.shell, b.shell) * SHELL_DIM.k,
    color: a.color.map((c, j) => mix(c, b.color[j])),
    shellColor: a.shellColor.map((c, j) => mix(c, b.shellColor[j])),
  };
}

/** 흐름 빠르기: 속도에 비례해(400 km/s → 지구 반지름 0.12 / 초, 느긋하게). 밀도는 streamCount / max = 흐름 띠의 진하기(0.15~1) */
export const STREAM = { radiiPerSecAt400: 0.12, perDensity: 10, min: 30, max: 200 };
export function streamSpeed(speedKms) {
  return STREAM.radiiPerSecAt400 * (Math.max(0, speedKms) / 400);
}
export function streamCount(densityCc) {
  return Math.round(Math.min(STREAM.max, Math.max(STREAM.min, STREAM.perDensity * Math.max(0, densityCc))));
}

/**
 * 흐름 띠(Q104, #151): 낱개 줄(머리 밝고 꼬리 흐림 — 혜성처럼 보였음) 대신 해 → 지구로 이어진 아주 옅은 선 lanes개.
 * 선 위의 밝기만 바람결처럼 천천히 일렁이며 흘러감(끊어지지 않음). 모양은 해 방향 축(+y) 좌표로 한 번 만들고
 * 축에서 minLane보다 가까운 선은 두지 않음(정면으로 막에 부딪혀 꺾이는 선이 없게).
 * 막 모양이 바뀔 때만 다시 만든다 → 매 프레임 CPU 계산·버퍼 올리기 없음. 선분 수 = lanes × segments(예전 최대 200과 같음).
 */
export const FLOW = { lanes: 20, segments: 10, start: 3.2, end: -3.0, width: 2.8, minLane: 0.4, wavelengthRe: 1.6, contrast: 0.35, fadeInRe: 0.8, fadeOutRe: 1.2, gain: 0.35 };

/**
 * 축 좌표(+y = 해 쪽) 한 점: 자리 (u, v), 축 위치 a(지구 반지름). 막(자기권계면, 그리는 크기) 안이면 **옆으로**(축에서 멀어지는 쪽)
 * 막 겉 × 1.03까지 밀어냄 — 축 위치는 그대로라 한 선이 끊기지 않고 막을 감싸며 비켜 흐름. thetaMax 뒤(꼬리)는 그 각도의 막 크기로.
 */
export function flowPoint(u, v, a, r0, alpha, thetaMax = 2.1) {
  const rho = Math.hypot(u, v);
  const inside = (r) => {
    const d = Math.hypot(r, a);
    return d < visRadius(magnetopauseR(Math.min(Math.atan2(r, a), thetaMax), r0, alpha));
  };
  if (!inside(rho)) return [u, a, v];
  let lo = rho;
  let hi = Math.max(rho, 1) * 2;
  while (inside(hi)) hi *= 2;
  for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if (inside(mid)) lo = mid; else hi = mid; }
  const k = (hi * 1.03) / Math.max(rho, 1e-6);
  return rho > 1e-6 ? [u * k, a, v * k] : [hi * 1.03, a, 0];
}
/** 흐름 띠 밝기(0~1): 양 끝은 부드럽게 나타나고 사라짐, 그 사이는 끊김 없이 옅게 일렁임. flow가 커지면 무늬가 지구 쪽(a 감소)으로 */
/**
 * #202 태양풍 빛(선 대신 햇살 같은 빛기둥, space-weather-viz.js 셰이더와 같은 식). 축 위치 a(그리는 크기의 지구 반지름, +쪽 = 해),
 * 막의 코 endRe(visRadius(r0)) 앞에서 사라지고 해 쪽 start에서 서서히 시작. 밝기 무늬는 flow만큼 흘러감
 */
export const BEAM = { start: 4.5, width: 1.8, fadeInRe: 1.2, fadeOutRe: 0.5, wavelengthRe: 2.4, contrast: 0.25, gain: 0.12 };
export function beamBrightness(a, flow, endRe) {
  const edge = Math.max(0, Math.min(1, (BEAM.start - a) / BEAM.fadeInRe, (a - endRe) / BEAM.fadeOutRe));
  const wave = 0.5 + 0.5 * Math.cos((2 * Math.PI * (a + flow)) / BEAM.wavelengthRe);
  return edge * (1 - BEAM.contrast + BEAM.contrast * wave);
}

export function flowBrightness(a, flow) {
  const edge = Math.max(0, Math.min(1, (FLOW.start - a) / FLOW.fadeInRe, (a - FLOW.end) / FLOW.fadeOutRe));
  const wave = 0.5 + 0.5 * Math.cos((2 * Math.PI * (a + flow)) / FLOW.wavelengthRe);
  return edge * (1 - FLOW.contrast + FLOW.contrast * wave);
}
/** 다음 상태로 천천히(시간 상수 tauSec): 단계·태양풍이 바뀌어도 갑자기 바뀌지 않게 */
export function approach(current, target, dt, tauSec) {
  if (!Number.isFinite(current)) return target;
  return target + (current - target) * Math.exp(-Math.max(0, dt) / tauSec);
}

/** ③ 주소 옵션·다시 보기 때 오로라에 줄 대표 Kp(단계 경계 Q75 안쪽 값) */
export const MOOD_KP = { calm: 2.3, active: 4.5, storm: 6.3 };
