// 타임랩스 사진을 몇 장만 들고 있기(결정 016, 태양 7일 168장 × 1024px): 순수 함수라 테스트할 수 있다.
// 그래픽 메모리에 올리는 것은 timelapse.js의 framesToKeep(섞는 두 장 + 곧 쓸 한 장),
// 여기서는 거기에 '미리 받아 둘 다음 사진'을 더한다(받는 데 걸리는 시간 동안 멈칫하지 않게).
import { framesToKeep } from './timelapse.js';

/** 지금 들고 있을 사진 번호: framesToKeep + 재생 중이면 그다음 ahead장. 정렬, 중복 없음 */
export function framesToFetch(blend, phase, n, ahead = 3) {
  const keep = framesToKeep(blend, phase, n);
  if (!blend || phase !== 'play') return keep;
  const more = [];
  for (let k = 1; k <= ahead; k++) more.push(blend.b + 1 + k);
  return [...new Set([...keep, ...more.filter((i) => i < n)])].sort((x, y) => x - y);
}

/** 화면에 쓸 두 장이 모두 받아졌는지. 아니면 직전 두 장을 그대로 둔다(빈 사진이 보이지 않게) */
export function pairReady(blend, isReady) {
  return !!blend && isReady(blend.a) && isReady(blend.b);
}
