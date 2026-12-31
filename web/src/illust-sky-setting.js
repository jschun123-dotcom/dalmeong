// 일러스트 하늘 설정 (#73, Q48): "하늘: 원본 / 일러스트". 기본은 원본.
// 켜고 끌 때는 몇 초에 걸쳐 천천히 바뀐다(결정 008·011: 갑작스러운 변화 없이).

export const SKY_STYLE_KEY = 'dalmeong.sky';
export const SKY_STYLES = ['original', 'illust'];
export const SKY_FADE_SECONDS = 4; // 0 → 1 전체에 걸리는 시간

/** 저장된 값이 'illust'일 때만 일러스트. 저장소가 없거나 오류·알 수 없는 값이면 원본. */
export function loadSkyStyle(storage) {
  try {
    return storage?.getItem(SKY_STYLE_KEY) === 'illust' ? 'illust' : 'original';
  } catch {
    return 'original';
  }
}

export function saveSkyStyle(storage, style) {
  try {
    storage?.setItem(SKY_STYLE_KEY, style === 'illust' ? 'illust' : 'original');
  } catch { /* 저장 못 해도 이번 화면에서는 적용 */ }
}

/** 설정 → 목표 섞임 정도(0 원본, 1 일러스트) */
export function skyTarget(style) {
  return style === 'illust' ? 1 : 0;
}

/**
 * 섞임 정도를 목표 쪽으로 일정한 빠르기로 옮긴다(한 번에 dt / seconds 만큼, 넘치지 않음).
 * 중간에 설정을 다시 바꾸면 그 자리에서 되돌아간다.
 */
export function stepSkyMix(current, target, dt, seconds = SKY_FADE_SECONDS) {
  const step = Math.max(0, dt) / seconds;
  if (current < target) return Math.min(target, current + step);
  if (current > target) return Math.max(target, current - step);
  return current;
}

/** 화면에 쓰는 세기: 시작과 끝을 부드럽게(smoothstep) */
export function easeSkyMix(x) {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
}
