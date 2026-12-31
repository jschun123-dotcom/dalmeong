// 모두가 같은 시계로 숨 쉬기(결정 017 Q76): 기준은 사람이 아니라 서버 시각. 누가 들고 나도 흔들리지 않는다.
// 숨 위상 = 서버 시각(room의 시각 보정, 계약 4절 방식) mod 10초 → 같은 순간이면 모든 브라우저·모든 아바타가 같은 위상.
// 아바타 가슴·어깨·헬멧 LED 밝기, 빈자리 빛, (1인칭) 숨소리·김 서림이 이 하나의 시계를 따른다.
// 서버 시각 추정은 핑 결과가 올 때마다 조금씩 바뀌므로(room-client offset), 보이는 숨은 목표 위상을
// 천천히 따라간다(갑작스러운 변화 없이, 결정 008).

export const BREATH_PERIOD_S = 10; // 결정 011: 분당 6회
/** 어긋남을 따라가는 시간 상수(초): 1초 어긋나면 처음 1초에 약 0.2초만큼만 당겨짐 */
export const BREATH_FOLLOW_TAU_S = 4;

const mod = (x, m) => ((x % m) + m) % m;

/** 서버 시각(ms) → 숨 주기 안의 시각(초, 0 이상 10 미만) */
export function breathSecAt(serverMs) {
  return mod(serverMs, BREATH_PERIOD_S * 1000) / 1000;
}

/** 숨 단계 −1~1 (0초에 0에서 들이쉬기 시작, 2.5초에 가장 크게) */
export function breathWave(sec) {
  return Math.sin((2 * Math.PI * sec) / BREATH_PERIOD_S);
}

/** 두 위상의 차이(b − a)를 (−5, 5]초로 */
export function phaseDiff(a, b) {
  const d = mod(b - a, BREATH_PERIOD_S);
  return d > BREATH_PERIOD_S / 2 ? d - BREATH_PERIOD_S : d;
}

export function createBreathClock() {
  return { sec: null };
}

/**
 * 한 프레임: 보이는 숨 시각을 dt만큼 흘리고, 목표(서버 시각의 위상) 쪽으로 천천히 당김.
 * 처음 한 번만 목표에 바로 맞춤. 반환: 보이는 숨 시각(초)
 */
export function stepBreathClock(clock, targetSec, dt) {
  if (clock.sec === null) {
    clock.sec = mod(targetSec, BREATH_PERIOD_S);
    return clock.sec;
  }
  if (!(dt > 0)) return clock.sec;
  const s = clock.sec + dt;
  const e = phaseDiff(s, targetSec);
  clock.sec = mod(s + e * (1 - Math.exp(-dt / BREATH_FOLLOW_TAU_S)), BREATH_PERIOD_S);
  return clock.sec;
}
