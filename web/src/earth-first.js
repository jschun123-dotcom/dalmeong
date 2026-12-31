// #292 첫 화면 지구가 한 번 바뀌던 문제: 첫 화면의 히마와리 원판 사진(사진 시각의 모습)이 뒤에 받은 지구 공(화면 시각의 모습)으로
// 바뀌었음. 그래서 지구는 공이 나타나기 시작할 때 처음 보인다 — 원판은 공을 못 받을 때(실패·늦음)의 대체로만. 순수 계산.

export const EARTH_FIRST = {
  fallbackSec: 12, // 이만큼(첫 화면부터) 지나도 공이 나타나기 시작하지 않으면 원판으로 보여 줌
};

/**
 * 지구를 무엇으로 보이기 시작할지. 한 번 'globe'·'disc'가 되면 부르는 쪽이 그대로 둔다.
 * globeFade = 공의 나타남(0~1), globeFailed = 공 바탕을 못 받음, waitedSec = 첫 화면부터 지난 시간.
 * 돌려주는 값: 'wait'(아직 지구 숨김) | 'globe'(공으로 — 원판은 계속 숨김) | 'disc'(대체 원판)
 */
export function earthFirstLook({ globeFade, globeFailed, waitedSec }, cfg = EARTH_FIRST) {
  if (globeFade > 0) return 'globe';
  if (globeFailed || waitedSec >= cfg.fallbackSec) return 'disc';
  return 'wait';
}

/** 매 프레임 상태. look은 한 번 'globe'·'disc'가 되면 바뀌지 않음 */
export function createEarthFirst() {
  return { look: 'wait', waited: 0, globeFailed: false, firstShown: false, tookOver: false };
}

/**
 * 한 프레임 진행(state를 고침). 돌려주는 값:
 * groupVisible = 지구 묶음을 보임, hideDisc = 원판 조각 숨김, hideGlobe = 공 숨김,
 * takeOver = 공이 다 나타나 넘겨받을 수 있음.
 * 검토 1/2: 원판 대체를 고른 뒤 늦게 도착한 공으로는 바꾸지 않음(보이던 원판이 다른 사진으로 바뀌지 않게) — 그 접속 동안 원판 유지.
 */
export function stepEarthFirst(state, { dt, globeFade, globeFadedIn }, cfg = EARTH_FIRST) {
  if (state.look === 'wait' && state.firstShown) {
    state.waited += Math.max(0, dt);
    state.look = earthFirstLook({ globeFade, globeFailed: state.globeFailed, waitedSec: state.waited }, cfg);
  }
  const disc = state.look === 'disc';
  return {
    groupVisible: state.look !== 'wait',
    hideDisc: state.look === 'globe',
    hideGlobe: disc,
    takeOver: !disc && globeFadedIn,
  };
}

/**
 * 검토 2/2: 공을 쓰는 동안(hide) 원판 부품을 **매 프레임** 숨김 — 공이 다 나타나 넘겨받은 뒤 비동기로 늦게 붙는
 * 원판 부품(4d 겹침 판 등)도 보이지 않게. children = 지구 묶음의 자식, isDiscPart = 원판 부품인지. 숨긴 수를 돌려줌
 */
export function hideDiscParts(children, isDiscPart, hide) {
  if (!hide) return 0;
  let n = 0;
  for (const c of children) if (isDiscPart(c) && c.visible) { c.visible = false; n += 1; }
  return n;
}

/**
 * 한 프레임: stepEarthFirst + 원판 부품 숨기기 + 넘겨받기(state.tookOver, 한 번 true면 그대로). main.js stepGlobe가 부름.
 * 넘겨받은 뒤에도 매 프레임 숨김(검토 2/2) — 공 표시 완료 → 4d 겹침 판 도착 순서에서도 원판이 다시 보이지 않게
 */
export function stepEarthFirstParts(state, input, children, isDiscPart, cfg = EARTH_FIRST) {
  const ef = stepEarthFirst(state, input, cfg);
  if (!state.tookOver && ef.takeOver) state.tookOver = true;
  hideDiscParts(children, isDiscPart, ef.hideDisc || state.tookOver);
  return ef;
}
