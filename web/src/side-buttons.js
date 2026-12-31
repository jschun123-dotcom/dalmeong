// 오른쪽 아래 작은 단추(#294, 사람 11/23 22시): 라디오 · 표정 · 조작 키 · 하늘 보기(#312 ⑧, 사람 11/24 03시 — 설정 창에서 옮김). 누르면 그 창이 단추 위로 열리고,
// 같은 단추를 다시 누르거나 바깥을 누르면(또는 Esc) 닫힌다. 한 번에 창 하나. 평소 화면 글자를 줄임(결정 008·011).
// 닫힌 창은 display:none이 아니라 보이지 않게만(.sb-closed) — 라디오 상자 안 YouTube 플레이어가 닫혀도 계속 재생되게.
// 표정 숫자 키(1~6)·라디오 기능은 그대로(room.js·radio-ui.js). 창 자리는 오른쪽 아래 줄(hud-dock.js)이 쌓는다.
import './side-buttons.css';
import { FACE_IDS } from './led-faces.js';

/** 단추 순서(위에서 아래가 아니라 왼쪽에서 오른쪽). panel = 여는 창의 id */
export const SIDE_PANELS = [
  { panel: 'radio', icon: '📻', label: '달 라디오' },
  { panel: 'room-faces', icon: '🙂', label: '표정' },
  { panel: 'key-help', icon: '⌨', label: '조작 키' },
  { panel: 'sky-list', icon: '🔭', label: '하늘 보기' }, // #312 ⑧: 목록·동작은 sky-guide-ui.js 그대로
];

/** 단추를 눌렀을 때 열릴 창: 열린 것을 다시 누르면 닫힘(null), 다른 것이면 그것으로 바뀜 */
export function toggleOpen(open, panel) {
  return open === panel ? null : panel;
}

/** 화면 어딘가를 눌렀을 때: 열린 창이나 단추 안이면 그대로, 바깥이면 닫힘 */
export function afterPress(open, inside) {
  return inside ? open : null;
}

/** 첫 안내 한 줄(#hint): 키를 늘어놓지 않고 조작 키 단추만 알려 줌 — 자세한 키는 KEY_HELP 창 */
export const KEY_HINT = '조작 키는 오른쪽 아래 ⌨ 단추';

/** 조작 키 목록 [키, 하는 일]. 실제 코드의 키(room.js KEYS·Space·F·V·숫자, pointer-look.js Q/E·끌기, screen-only.js H, main.js 망원 F·클릭) */
export const KEY_HELP = [
  ['W A S D · 방향키', '걷기'],
  ['Q · E', '왼쪽 · 오른쪽으로 돌기'],
  ['Space', '점프'],
  ['공중에서 Space 다시', '분사로 둥실(한 번, 최대 1초)'],
  ['F', '의자에 앉기 · 일어서기'],
  ['V', '1인칭 · 3인칭 바꾸기'],
  [`${FACE_IDS[0]}~${FACE_IDS.at(-1)}`, '헬멧 표정'],
  ['H', '화면만 보기(글자 숨김) · 다시 H'],
  ['왼쪽 끌기', '둘러보기'],
  ['오른쪽 끌기', '카메라만 내 둘레 돌기(3인칭)'],
  ['휠', '확대(3인칭 → 1인칭 → 망원) · 축소'],
  ['망원에서 클릭 · F', '그 천체 따라가기'],
  ['✦ 단추', '별자리 선·이름 켜기 · 끄기'],
];

/**
 * 브라우저 전용: 단추 줄과 조작 키 창을 만들고 열고 닫기를 건다. mountHudDock 전에 부른다.
 * toggles = 창 없이 켜고 끄기만 하는 단추(#300 별자리): [{ id, icon, label, initial, onChange(on) }] — 창 단추 뒤에, aria-pressed로
 */
export function mountSideButtons(doc = document, { toggles = [] } = {}) {
  const help = doc.createElement('section');
  help.id = 'key-help';
  help.setAttribute('aria-label', '조작 키');
  const dl = doc.createElement('dl');
  for (const [k, what] of KEY_HELP) {
    const dt = doc.createElement('dt');
    dt.textContent = k;
    const dd = doc.createElement('dd');
    dd.textContent = what;
    dl.append(dt, dd);
  }
  help.append(dl);
  doc.body.append(help);

  const row = doc.createElement('div');
  row.id = 'side-buttons';
  const buttons = new Map();
  for (const { panel, icon, label } of SIDE_PANELS) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.id = `sb-${panel}`;
    b.textContent = icon;
    b.title = label;
    b.setAttribute('aria-label', label);
    b.setAttribute('aria-controls', panel);
    b.addEventListener('click', () => set(toggleOpen(open, panel)));
    buttons.set(panel, b);
    row.append(b);
  }
  for (const { id, icon, label, initial = false, onChange = () => {} } of toggles) {
    const b = doc.createElement('button');
    b.type = 'button';
    b.id = `sb-${id}`;
    b.textContent = icon;
    b.title = label;
    b.setAttribute('aria-label', label);
    let on = !!initial;
    b.setAttribute('aria-pressed', String(on));
    b.addEventListener('click', () => {
      on = !on;
      b.setAttribute('aria-pressed', String(on));
      onChange(on);
    });
    row.append(b);
  }
  doc.body.append(row);

  let open = null;
  // 하늘 보기 목록(<details>)을 제목 줄에서 키보드(Enter·Space)로 접거나 펴도 단추·창 상태가 따라감(PR #317 Codex 지적):
  // 창 상태가 기준, <details>가 스스로 바뀌면 그 상태로 창을 열고 닫음(같은 규칙 — 한 번에 하나)
  for (const { panel } of SIDE_PANELS) {
    const el = doc.getElementById(panel);
    if (!el || typeof el.open !== 'boolean') continue;
    el.addEventListener('toggle', () => {
      if (el.open && open !== panel) set(panel);
      else if (!el.open && open === panel) set(null);
    });
  }
  function set(next) {
    open = next;
    for (const { panel } of SIDE_PANELS) {
      const el = doc.getElementById(panel);
      el?.classList.toggle('sb-closed', panel !== open);
      // 하늘 보기 목록은 <details> — 열린 동안만 목록을 다시 셈(main.js skyList.open)
      if (el && typeof el.open === 'boolean') el.open = panel === open;
      buttons.get(panel).setAttribute('aria-expanded', String(panel === open));
    }
  }
  // 바깥 누르기: 캔버스 끌기도 바깥 — 닫기만 하고 끌기는 그대로 둠(preventDefault 안 함)
  doc.addEventListener('pointerdown', (e) => {
    if (open === null) return;
    const inside = row.contains(e.target) || !!doc.getElementById(open)?.contains(e.target);
    set(afterPress(open, inside));
  }, true);
  doc.addEventListener('keydown', (e) => { if (e.code === 'Escape' && open !== null) set(null); });
  set(null);
  return { open: () => open, set };
}
