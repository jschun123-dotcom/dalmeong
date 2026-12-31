// 오른쪽 아래 화면 요소 정리(#70 ①): 라디오·표정 줄·프레임 표시·안내가 각자 fixed로 놓여 서로 겹치고,
// 오른쪽 위 설정 패널의 아래쪽(해 자리 등)을 가리던 문제. → 한 세로 줄(dock)에 차례로 쌓고,
// 설정 패널은 dock 위에서 끝나게 높이를 제한한다(넘치면 패널 안에서 스크롤). 창이 너무 낮으면 패널이 위에 오고 dock은 흐려짐.
import './hud-dock.css';

export const DOCK = {
  panelTop: 48, // #settings top (index.html)
  gap: 12, // 패널 끝과 dock 사이
  minPanel: 220, // 이보다 낮게 줄여야 하면 줄이지 않고 dock 위로 덮음
  margin: 12, // 겹칠 때 아래 여백(index.html 원래 값: 100vh − 60px)
};

/**
 * 설정 패널 최대 높이(px)와 겹침 여부. viewportH: 창 높이, dockH: 오른쪽 아래 줄 높이(+ 아래 여백 포함)
 * @returns {{ maxHeight: number, overlap: boolean }}
 */
export function settingsLayout(viewportH, dockH, cfg = DOCK) {
  const fit = viewportH - cfg.panelTop - dockH - cfg.gap;
  if (fit >= cfg.minPanel) return { maxHeight: Math.floor(fit), overlap: false };
  return { maxHeight: Math.max(0, Math.floor(viewportH - cfg.panelTop - cfg.margin)), overlap: true };
}

/** 위에서 아래 순서로 dock에 넣을 요소 id. 없으면 건너뜀 */
// #294: 라디오·표정·조작 키 창은 단추 줄(side-buttons.js) 바로 위에서 열림(닫히면 자리 차지 안 함)
export const DOCK_ORDER = ['radio', 'room-faces', 'key-help', 'sky-list', 'side-buttons', 'frame-meter', 'hint'];

/** 브라우저 전용: 요소를 dock으로 옮기고 설정 패널 높이를 계속 맞춘다. createRoom·mountRadio 뒤에 부른다 */
export function mountHudDock() {
  const dock = document.createElement('div');
  dock.id = 'br-dock';
  for (const id of DOCK_ORDER) {
    const node = document.getElementById(id);
    if (node) dock.append(node);
  }
  document.body.append(dock);
  const panel = document.getElementById('settings');
  const toggle = document.getElementById('settings-toggle');

  function fit() {
    if (!panel) return;
    const rect = dock.getBoundingClientRect();
    const dockH = rect.height > 0 ? window.innerHeight - rect.top : 0; // 아래 여백까지
    const { maxHeight, overlap } = settingsLayout(window.innerHeight, dockH);
    panel.style.maxHeight = `${maxHeight}px`;
    document.body.classList.toggle('dock-under', overlap && !panel.hidden);
  }
  if (typeof ResizeObserver === 'function') new ResizeObserver(fit).observe(dock);
  window.addEventListener('resize', fit);
  toggle?.addEventListener('click', () => requestAnimationFrame(fit)); // main.js가 hidden을 바꾼 뒤
  fit();
  return { fit, element: dock };
}
