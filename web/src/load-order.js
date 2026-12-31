// 처음 받는 양 줄이기 (#99 ④, 사람 방향 "지금 보이는 사진 먼저, 나머지는 천천히, 곡은 재생할 때"):
// '첫 화면' = 지구 사진(작은 것) + 흐린 은하수(1024px). 그게 뜬 뒤에(또는 6초가 지나면) 나머지를 받는다:
// 지구 4d·은하수 4096·지구 구름 목록·태양 목록. 태양은 기본 자리가 등 뒤라 화면 가까이 올 때만 새 사진을 받는다.
// 곡은 이미 재생할 때 받는다(radio.js preload 'none').
export const FIRST_SCREEN = { timeoutMs: 6000, pollMs: 250 };
export const SUN_NEAR_MARGIN_DEG = 30; // 해가 화면 가장자리에서 이만큼 안쪽까지 오면 받기 시작(돌아보는 동안 받을 여유)

/** 첫 화면이 다 됐나: 준비됐거나 시간이 다 됨(느린 망에서도 나머지가 영영 밀리지 않게) */
export function firstScreenDone(ready, elapsedMs, timeoutMs = FIRST_SCREEN.timeoutMs) {
  return !!ready || elapsedMs >= timeoutMs;
}

/** isReady()가 참이 되거나 시간이 다 되면 풀리는 약속 */
export function whenFirstScreen(isReady, { now = () => performance.now(), wait = (ms) => new Promise((r) => setTimeout(r, ms)), cfg = FIRST_SCREEN } = {}) {
  const t0 = now();
  return (async () => {
    while (!firstScreenDone(isReady(), now() - t0, cfg.timeoutMs)) await wait(cfg.pollMs);
  })();
}

/** 해 사진을 새로 받을지: 시선과 해 사이 각(라디안)이 화면 반대각 + 여유 안쪽 */
export function sunNearView(angleRad, halfDiagRad, marginDeg = SUN_NEAR_MARGIN_DEG) {
  return angleRad < halfDiagRad + (marginDeg * Math.PI) / 180;
}

/** 밖에서 풀 수 있는 약속(만드는 순서가 꼬일 때: 지구가 '첫 화면 뒤'를 기다리는데 첫 화면은 지구를 기다림) */
export function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}
