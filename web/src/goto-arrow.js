// 하늘 목록에서 고른 대상 하나에 화면 가장자리 화살표 (사람 11/23 #274, 결정 018 끝).
// 근거: SkySafari·Star Walk·Sky Map 공식 안내 — 고른 대상이 화면 밖이면 가장자리 화살표로 그쪽을 알려 줌.
// 자동 회전(sky-goto)은 그대로 두고, 화살표는 그 사이 '어디로 도는지'만 보여 줌. 대상이 화면 안에 한 번 들어오면
// 서서히 사라지고 끝(다시 고를 때까지 다시 나오지 않음 — 글자·표시는 적게, 결정 008).
// 자리 계산은 헬멧 화면의 해·지구 화살표와 같은 edgeArrow(helmet-hud.js).
import { edgeArrow } from './helmet-hud.js';

export const GOTO_ARROW = {
  fadeSec: 1.2, // 나타나고 사라지는 시간
  opacity: 0.6,
};

/**
 * 한 프레임: 고른 대상(key)의 카메라 좌표 방향 v로 화살표 자리를 정함.
 * 반환 { key, place } — place = edgeArrow 결과(null이면 화면 안이거나 고른 것 없음). 화면 안에 들어오면 key는 null(끝)
 */
export function stepGotoArrow(key, v, view) {
  if (!key || !v) return { key, place: null };
  const place = edgeArrow(v, view);
  return { key: place ? key : null, place };
}

const CHEVRON = '<svg width="8" height="10" viewBox="0 0 8 10"><path d="M1 1 L6.5 5 L1 9" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';

/** 브라우저 전용. pick(key)로 고르고, update(dirScene | null, camera, THREE)를 매 프레임(카메라 행렬이 정해진 뒤) */
export function mountGotoArrow(THREE) {
  const el = document.createElement('div');
  el.id = 'goto-arrow';
  el.setAttribute('aria-hidden', 'true');
  Object.assign(el.style, {
    position: 'fixed', left: '50%', top: '50%', width: '0', height: '0', opacity: '0', pointerEvents: 'none',
    transition: `opacity ${GOTO_ARROW.fadeSec}s ease`, color: '#e8d9b8', zIndex: '6',
  });
  el.innerHTML = '<span class="dot" style="position:absolute;transform:translate(-50%,-50%);width:6px;height:6px;border-radius:50%;background:currentColor;box-shadow:0 0 3px #000"></span>'
    + `<span class="chev" style="position:absolute">${CHEVRON}</span>`;
  document.body.append(el);
  const chev = el.querySelector('.chev');
  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  let key = null;
  let op = -1;
  let pos = '';
  const setOp = (o) => { if (o !== op) { op = o; el.style.opacity = String(o); } };
  return {
    get key() { return key; },
    /** 하늘 목록에서 고름(null이면 지움) */
    pick(k) { key = k ?? null; pos = ''; },
    update(dirScene, camera) {
      if (!key || !dirScene) { setOp(0); return; }
      q.copy(camera.quaternion).invert();
      v.set(dirScene[0], dirScene[1], dirScene[2]).applyQuaternion(q);
      const step = stepGotoArrow(key, [v.x, v.y, v.z], {
        tanV: Math.tan((camera.fov * Math.PI) / 360), aspect: camera.aspect, w: window.innerWidth, h: window.innerHeight,
      });
      key = step.key;
      if (!step.place) { setOp(0); return; }
      const p = step.place;
      const next = `${Math.round(p.x)},${Math.round(p.y)},${Math.round((p.angle * 180) / Math.PI)}`;
      if (next !== pos) {
        pos = next;
        el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
        const cx = Math.cos(p.angle) * 11;
        const cy = Math.sin(p.angle) * 11;
        chev.style.transform = `translate(calc(-50% + ${cx.toFixed(1)}px), calc(-50% + ${cy.toFixed(1)}px)) rotate(${p.angle.toFixed(3)}rad)`;
      }
      setOp(GOTO_ARROW.opacity);
    },
  };
}
