// 프레임 상한과 측정 (Q43, #32 첫 부분): 계산만 하는 순수 함수. 화면·시간에 손대지 않아 테스트로 확인한다.
// 장면이 거의 멈춰 있으므로 30fps로도 부드럽다. 일정한 간격으로 그려 덜컥임 없이 GPU·전력을 아낀다.

export const FRAME = {
  caps: [30, 60], // 설정에서 고를 수 있는 상한
  defaultCap: 30,
  toleranceRatio: 0.15, // 화면 주사(vsync) 흔들림 허용: 간격의 15%만큼 일찍 와도 그린다
  maxDtSec: 0.1, // 한 번에 넘어가는 시간 상한(멈칫한 뒤 장면이 튀지 않게)
  sampleSize: 120, // 측정에 쓰는 최근 프레임 수(30fps 기준 4초)
  resumeSec: 1.5, // 탭으로 돌아온 뒤 소리 등을 천천히 되돌리는 시간
};

export const FRAME_SETTING_KEY = 'dalmeong.frame';

/** 상한 값 정리: 30·60만 허용, 그 밖(빈 값·문자·다른 숫자)은 기본 30. */
export function normalizeCap(value) {
  const n = Number(value);
  return FRAME.caps.includes(n) ? n : FRAME.defaultCap;
}

/** 상한 fps → 그리기 간격(ms). */
export function frameIntervalMs(cap) {
  return 1000 / normalizeCap(cap);
}

/**
 * 이번 화면 갱신(requestAnimationFrame)에 그릴지 정한다.
 * - 처음(lastMs가 null)이면 바로 그림.
 * - 지난 그리기 기준 시각에서 간격(허용 오차 포함)이 지났으면 그림. 기준 시각은 '지금'이 아니라
 *   '지난 기준 + 간격'으로 옮겨 평균이 정확히 상한에 맞는다(오차가 쌓이지 않음).
 * - 두 간격 넘게 밀렸으면(멈칫함) 기준을 지금으로 다시 잡는다(따라잡으려 몰아 그리지 않음).
 * @returns {{ draw: boolean, nextLastMs: number|null }}
 */
export function paceFrame(nowMs, lastMs, intervalMs) {
  if (lastMs == null) return { draw: true, nextLastMs: nowMs };
  const elapsed = nowMs - lastMs;
  if (elapsed < intervalMs * (1 - FRAME.toleranceRatio)) return { draw: false, nextLastMs: lastMs };
  if (elapsed >= intervalMs * 2) return { draw: true, nextLastMs: nowMs };
  return { draw: true, nextLastMs: lastMs + intervalMs };
}

/** 장면에 넘길 dt(초): 음수는 0, 상한 maxDtSec. */
export function clampDt(sec) {
  if (!Number.isFinite(sec) || sec <= 0) return 0;
  return Math.min(sec, FRAME.maxDtSec);
}

/** 백분위(가장 가까운 순위 방식). 빈 배열은 null. p95 = 정렬해 ceil(0.95·n)번째. */
export function percentile(values, p) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(Math.max(rank, 1), sorted.length) - 1];
}

/** 최근 그리기 간격(ms)들 → fps(평균 간격의 역수), 간격 p95. */
export function summarizeIntervals(intervalsMs) {
  if (!intervalsMs.length) return { fps: null, frameMsP95: null };
  const mean = intervalsMs.reduce((s, v) => s + v, 0) / intervalsMs.length;
  return { fps: mean > 0 ? 1000 / mean : null, frameMsP95: percentile(intervalsMs, 95) };
}

/** 돌아온 뒤 경과(초) → 0..1, 부드러운 곡선(smoothstep). 소리 크기 등에 곱한다. */
export function resumeLevel(sinceResumeSec, rampSec = FRAME.resumeSec) {
  if (!(rampSec > 0)) return 1;
  const x = Math.min(Math.max(sinceResumeSec / rampSec, 0), 1);
  return x * x * (3 - 2 * x);
}

/** 저장된 설정 읽기(저장소를 못 쓰면 기본: 30fps, 표시 끔). */
export function loadFrameSetting(storage) {
  try {
    const saved = JSON.parse(storage?.getItem(FRAME_SETTING_KEY) || '{}');
    return { cap: normalizeCap(saved.cap), meter: saved.meter === true };
  } catch {
    return { cap: FRAME.defaultCap, meter: false };
  }
}

export function saveFrameSetting(storage, setting) {
  try {
    storage?.setItem(FRAME_SETTING_KEY, JSON.stringify({ cap: normalizeCap(setting.cap), meter: !!setting.meter }));
  } catch { /* 저장 못 해도 이번 화면에서는 적용 */ }
}
