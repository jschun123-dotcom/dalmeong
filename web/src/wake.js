// 처음 들어갈 때 눈 뜨는 느낌(#202 Q135, 사람 11/21 밤): 들어가기 전에는 장면이 어둡게(제목 뒤), 들어가면
// 2.5초에 걸쳐 천천히 밝아지며 지구가 드러남(결정 008 갑작스러운 변화 없이). 움직임 줄이기 설정이면 바로 밝게.
// 화면 노출(renderer.toneMappingExposure)에 곱하는 값 하나 — 장면 빛·색은 그대로.

export const WAKE = { sec: 2.5, from: 0.12 };

/** 들어간 뒤 tSec초의 노출(from → 1, smoothstep). tSec가 null(아직 안 들어감)이면 from, reduced면 1 */
export function wakeExposure(tSec, reduced = false) {
  if (reduced) return 1;
  if (tSec === null || !Number.isFinite(tSec)) return WAKE.from;
  const x = Math.min(1, Math.max(0, tSec / WAKE.sec));
  return WAKE.from + (1 - WAKE.from) * x * x * (3 - 2 * x);
}
