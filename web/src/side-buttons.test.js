import { describe, expect, it, vi } from 'vitest';

vi.mock('./side-buttons.css', () => ({}));
const { SIDE_PANELS, KEY_HELP, KEY_HINT, mountSideButtons, toggleOpen, afterPress } = await import('./side-buttons.js');
const { DOCK_ORDER } = await import('./hud-dock.js');
const { FACE_IDS } = await import('./led-faces.js');
const { TURN_KEYS } = await import('./pointer-look.js');

describe('오른쪽 아래 단추(#294): 누르면 열리고 다시 누르거나 바깥을 누르면 닫힘', () => {
  it('닫힌 상태에서 누르면 그 창이 열림', () => {
    expect(toggleOpen(null, 'radio')).toBe('radio');
  });
  it('열린 창의 단추를 다시 누르면 닫힘', () => {
    expect(toggleOpen('radio', 'radio')).toBeNull();
  });
  it('다른 단추를 누르면 그 창으로 바뀜(한 번에 하나)', () => {
    expect(toggleOpen('radio', 'key-help')).toBe('key-help');
  });
  it('바깥을 누르면 닫히고, 창·단추 안이면 그대로', () => {
    expect(afterPress('room-faces', false)).toBeNull();
    expect(afterPress('room-faces', true)).toBe('room-faces');
    expect(afterPress(null, false)).toBeNull();
  });
  it('단추 4개: 라디오·표정·조작 키·하늘 보기(#312 ⑧), 각 창은 단추 줄 위에 쌓임', () => {
    expect(SIDE_PANELS.map((p) => p.panel)).toEqual(['radio', 'room-faces', 'key-help', 'sky-list']);
    const row = DOCK_ORDER.indexOf('side-buttons');
    for (const { panel } of SIDE_PANELS) expect(DOCK_ORDER.indexOf(panel)).toBeGreaterThanOrEqual(0);
    for (const { panel } of SIDE_PANELS) expect(DOCK_ORDER.indexOf(panel)).toBeLessThan(row);
  });
});

describe('조작 키 창: 실제 코드의 키', () => {
  const keys = KEY_HELP.map(([k]) => k).join(' | ');
  it('표정 숫자 키 범위는 FACE_IDS와 같음', () => {
    expect(keys).toContain(`${FACE_IDS[0]}~${FACE_IDS.at(-1)}`);
  });
  it('돌기 키(pointer-look TURN_KEYS)가 모두 있음', () => {
    for (const code of Object.keys(TURN_KEYS)) expect(keys).toContain(code.replace('Key', ''));
  });
  it('이동·점프·분사·앉기·시점·화면만 보기·끌기·휠이 있음', () => {
    for (const k of ['W A S D', 'Space', '공중에서 Space 다시', 'F', 'V', 'H', '왼쪽 끌기', '오른쪽 끌기', '휠']) expect(keys).toContain(k);
  });
  it('줄마다 키와 하는 일이 둘 다 있음', () => {
    for (const row of KEY_HELP) expect(row.every((s) => typeof s === 'string' && s.length > 0)).toBe(true);
  });
});

// ── 실제로 붙여 보기(Codex 검토 1/2 지적 3): 이 저장소 시험은 DOM 없이 돌므로 필요한 만큼만 흉내 낸 작은 문서 ──
function fakeDoc() {
  const listeners = {};
  const make = (tag) => {
    const n = {
      tagName: tag.toUpperCase(), id: '', children: [], attrs: {}, handlers: {}, textContent: '',
      cls: new Set(),
      append(...cs) { for (const c of cs) { c.parent = n; n.children.push(c); } },
      setAttribute(k, v) { n.attrs[k] = String(v); },
      getAttribute(k) { return n.attrs[k] ?? null; },
      addEventListener(t, f) { (n.handlers[t] ??= []).push(f); },
      click() { for (const f of n.handlers.click ?? []) f({ target: n }); },
      fire(t) { for (const f of n.handlers[t] ?? []) f({ target: n }); },
      contains(o) { for (let x = o; x; x = x.parent) if (x === n) return true; return false; },
    };
    n.classList = { toggle: (c, on) => (on ? n.cls.add(c) : n.cls.delete(c)), contains: (c) => n.cls.has(c) };
    return n;
  };
  const find = (n, id) => (n.id === id ? n : n.children.map((c) => find(c, id)).find(Boolean) ?? null);
  const body = make('body');
  const doc = {
    body,
    createElement: make,
    getElementById: (id) => find(body, id),
    addEventListener: (t, f) => (listeners[t] ??= []).push(f),
    fire: (t, e) => { for (const f of listeners[t] ?? []) f(e); },
  };
  for (const id of ['radio', 'room-faces']) { const p = make('section'); p.id = id; p.append(make('button')); body.append(p); }
  const sky = make('details'); sky.id = 'sky-list'; sky.open = false; sky.append(make('button')); body.append(sky); // #312 ⑧ 하늘 보기 목록(<details>)
  const canvas = make('canvas');
  body.append(canvas);
  return { doc, canvas };
}
function mounted() {
  const { doc, canvas } = fakeDoc();
  const ui = mountSideButtons(doc);
  const btn = (panel) => doc.getElementById(`sb-${panel}`);
  const shown = () => SIDE_PANELS.map((p) => p.panel).filter((id) => !doc.getElementById(id).classList.contains('sb-closed'));
  const expanded = () => SIDE_PANELS.map((p) => p.panel).filter((id) => btn(id).getAttribute('aria-expanded') === 'true');
  return { doc, canvas, ui, btn, shown, expanded };
}

describe('mountSideButtons: 실제 단추와 창', () => {
  it('처음은 창이 모두 닫힘, 단추 4개와 조작 키 창이 생김', () => {
    const { doc, shown, expanded } = mounted();
    expect(shown()).toEqual([]);
    expect(expanded()).toEqual([]);
    for (const { panel } of SIDE_PANELS) expect(doc.getElementById(`sb-${panel}`)).not.toBeNull();
    expect(doc.getElementById('key-help').children[0].children.length).toBe(KEY_HELP.length * 2);
  });
  it('단추를 누르면 그 창만 열리고 aria-expanded가 켜짐', () => {
    const { btn, shown, expanded } = mounted();
    btn('radio').click();
    expect(shown()).toEqual(['radio']);
    expect(expanded()).toEqual(['radio']);
  });
  it('다른 단추를 누르면 창이 하나만 열린 채 바뀜', () => {
    const { btn, shown, expanded } = mounted();
    btn('radio').click();
    btn('key-help').click();
    expect(shown()).toEqual(['key-help']);
    expect(expanded()).toEqual(['key-help']);
  });
  it('같은 단추를 다시 누르면 닫힘', () => {
    const { btn, shown, expanded } = mounted();
    btn('room-faces').click();
    btn('room-faces').click();
    expect(shown()).toEqual([]);
    expect(expanded()).toEqual([]);
  });
  it('바깥(화면)을 누르면 닫히고, 열린 창 안을 누르면 그대로', () => {
    const { doc, canvas, btn, shown } = mounted();
    btn('radio').click();
    doc.fire('pointerdown', { target: doc.getElementById('radio').children[0] });
    expect(shown()).toEqual(['radio']);
    doc.fire('pointerdown', { target: canvas });
    expect(shown()).toEqual([]);
  });
  it('#312 ④ 플레이어를 담은 깊은 칸·단추 줄을 눌러도 그대로, 진짜 바깥(화면)만 닫힘', () => {
    const { doc, canvas, btn, shown } = mounted();
    const radio = doc.getElementById('radio');
    const holder = doc.createElement('div'); // #my-yt > #my-yt-panel > #my-yt-player 같은 깊은 칸
    const deep = doc.createElement('div');
    holder.append(deep);
    radio.append(holder);
    btn('radio').click();
    doc.fire('pointerdown', { target: deep });
    doc.fire('pointerdown', { target: doc.getElementById('side-buttons') });
    expect(shown()).toEqual(['radio']);
    doc.fire('pointerdown', { target: canvas });
    expect(shown()).toEqual([]);
  });
  it('Esc를 누르면 닫힘', () => {
    const { doc, btn, shown, expanded } = mounted();
    btn('key-help').click();
    doc.fire('keydown', { code: 'Escape' });
    expect(shown()).toEqual([]);
    expect(expanded()).toEqual([]);
  });
});

describe('하늘 보기 창(#312 ⑧, 사람 11/24 03시 — 설정 창에서 옮김)', () => {
  it('🔭 단추를 누르면 하늘 보기 목록이 열리고(<details> open), 다른 창을 열면 닫힘', () => {
    const { doc, btn, shown, expanded } = mounted();
    const sky = doc.getElementById('sky-list');
    expect(sky.open).toBe(false);
    btn('sky-list').click();
    expect(shown()).toEqual(['sky-list']);
    expect(expanded()).toEqual(['sky-list']);
    expect(sky.open).toBe(true);
    btn('radio').click();
    expect(shown()).toEqual(['radio']);
    expect(sky.open).toBe(false);
  });
  it('목록 안을 누르면 그대로(대상 고르기), 바깥·Esc·같은 단추면 닫힘', () => {
    const { doc, canvas, btn, shown } = mounted();
    const sky = doc.getElementById('sky-list');
    btn('sky-list').click();
    doc.fire('pointerdown', { target: sky.children[0] });
    expect(shown()).toEqual(['sky-list']);
    doc.fire('pointerdown', { target: canvas });
    expect([shown(), sky.open]).toEqual([[], false]);
    btn('sky-list').click();
    doc.fire('keydown', { code: 'Escape' });
    expect([shown(), sky.open]).toEqual([[], false]);
    btn('sky-list').click();
    btn('sky-list').click();
    expect([shown(), sky.open]).toEqual([[], false]);
  });
  it('키보드로 제목 줄을 접으면(Enter·Space → <details> toggle) 창도 닫히고 단추 aria-expanded가 꺼짐, 펴면 열림', () => {
    const { doc, btn, shown, expanded } = mounted();
    const sky = doc.getElementById('sky-list');
    btn('sky-list').click();
    sky.open = false; // 브라우저가 summary 기본 동작으로 접음
    sky.fire('toggle');
    expect([shown(), expanded(), sky.open]).toEqual([[], [], false]);
    btn('radio').click();
    sky.open = true; // 다른 창이 열린 채 키보드로 폄
    sky.fire('toggle');
    expect([shown(), expanded(), sky.open]).toEqual([['sky-list'], ['sky-list'], true]);
  });
  it('창이 바꾼 open 때문에 생긴 toggle은 상태를 흔들지 않음', () => {
    const { doc, btn, shown } = mounted();
    const sky = doc.getElementById('sky-list');
    btn('sky-list').click();
    sky.fire('toggle'); // set이 open = true로 바꿔 생긴 toggle
    expect(shown()).toEqual(['sky-list']);
    btn('sky-list').click();
    sky.fire('toggle');
    expect([shown(), sky.open]).toEqual([[], false]);
  });
  it('나침반 옆 하늘 보기 단추처럼 밖에서 set으로 열 수 있음', () => {
    const { doc, ui, shown } = mounted();
    ui.set('sky-list');
    expect(shown()).toEqual(['sky-list']);
    expect(doc.getElementById('sky-list').open).toBe(true);
  });
});

describe('첫 안내 한 줄', () => {
  it('키를 늘어놓지 않고 조작 키 단추만 알려 줌', () => {
    expect(KEY_HINT).toContain('조작 키');
    for (const k of ['WASD', 'Space', '1~6', 'Q/E']) expect(KEY_HINT).not.toContain(k);
  });
});

describe('켜고 끄기 단추(#300 별자리)', () => {
  const withToggle = (initial) => {
    const { doc } = fakeDoc();
    const calls = [];
    mountSideButtons(doc, { toggles: [{ id: 'constellations', icon: '✦', label: '별자리', initial, onChange: (on) => calls.push(on) }] });
    const b = doc.getElementById('sb-constellations');
    return { doc, b, calls };
  };
  it('단추 줄 5번째(창 단추 4개 뒤), 처음 상태 = 기억된 값(기본 꺼짐)', () => {
    const { doc, b } = withToggle(false);
    const row = doc.getElementById('side-buttons');
    expect(row.children.indexOf(b)).toBe(SIDE_PANELS.length);
    expect(b.getAttribute('aria-pressed')).toBe('false');
    expect(withToggle(true).b.getAttribute('aria-pressed')).toBe('true');
  });
  it('누를 때마다 켜짐·꺼짐이 바뀌고 알림, 창은 열지 않음', () => {
    const { doc, b, calls } = withToggle(false);
    b.click();
    expect(b.getAttribute('aria-pressed')).toBe('true');
    b.click();
    expect(b.getAttribute('aria-pressed')).toBe('false');
    expect(calls).toEqual([true, false]);
    for (const { panel } of SIDE_PANELS) expect(doc.getElementById(panel).classList.contains('sb-closed')).toBe(true);
  });
  it('조작 키 창에 별자리 단추 한 줄', () => {
    expect(KEY_HELP.some(([k, what]) => k.includes('✦') && what.includes('별자리'))).toBe(true);
  });
});
