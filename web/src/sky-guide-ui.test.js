// 하늘 보기 목록: 줄은 이름만, 지평선 아래는 흐리게(누를 수 없음)(#300 Codex 7c5379e 지적 1)
// #295 '내 별' 줄: 맨 위 한 줄, 없으면 줄 없음, 누르면 다른 대상처럼 onPick, 이름이 바뀌면 그 줄만 바뀜.
// 시험 환경에 DOM이 없어 이 시험에 필요한 만큼만 흉내 낸 작은 document를 씀(disabled 단추는 눌리지 않음 — 브라우저와 같게)
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mountSkyList } from './sky-guide-ui.js';

class El {
  constructor(tag) { this.tag = tag; this.children = []; this.parent = null; this.listeners = {}; this.text = ''; this.disabled = false; this.title = ''; }
  append(...xs) { for (const x of xs) { if (typeof x === 'string') this.text += x; else { x.parent = this; this.children.push(x); } } }
  prepend(x) { x.parent = this; this.children.unshift(x); }
  remove() { if (this.parent) this.parent.children = this.parent.children.filter((c) => c !== this); this.parent = null; }
  addEventListener(t, f) { this.listeners[t] = f; }
  click() { if (!this.disabled) this.listeners.click?.(); }
  set textContent(v) { this.text = v; }
  get textContent() { return this.text + this.children.map((c) => c.textContent).join(''); }
}
let saved;
beforeEach(() => { saved = globalThis.document; globalThis.document = { createElement: (t) => new El(t) }; });
afterEach(() => { globalThis.document = saved; });

function setup(items = [{ key: 'sun', name: '해' }, { key: 'm31', name: '안드로메다 은하' }]) {
  const ul = new El('ul');
  const details = { open: true, querySelector: () => ul };
  const picked = [];
  const list = mountSkyList(details, items, (k) => picked.push(k));
  const names = () => ul.children.map((li) => li.children[0].text);
  const btn = (i) => ul.children[i].children[0];
  return { ul, list, picked, names, btn };
}

describe('하늘 보기 목록: 줄은 이름만 (#300)', () => {
  const items = [{ key: 'jupiter', name: '목성' }, { key: 'm42', name: '오리온 성운' }];
  it('보이는 것·지평선 아래 모두 줄 글자는 이름 그대로(방향·높이·보임 글 없음)', () => {
    const { list, btn } = setup(items);
    list.refresh({ jupiter: true, m42: false });
    expect(btn(0).textContent).toBe('목성');
    expect(btn(1).textContent).toBe('오리온 성운');
  });
  it('지평선 아래는 흐리게(disabled)·누를 수 없음, 설명은 마우스 올림(title)에만', () => {
    const { list, btn, picked } = setup(items);
    list.refresh({ jupiter: true, m42: false });
    expect(btn(0).disabled).toBe(false);
    expect(btn(1).disabled).toBe(true);
    expect(btn(1).title).toBe('지평선 아래');
    btn(1).click();
    btn(0).click();
    expect(picked).toEqual(['jupiter']);
  });
  it('떠오르면 다시 누를 수 있음', () => {
    const { list, btn } = setup(items);
    list.refresh({ m42: false });
    list.refresh({ m42: true });
    expect(btn(1).disabled).toBe(false);
    expect(btn(1).title).toBe('');
  });
});

describe('하늘 보기 내 별 줄 (#295)', () => {
  it('내 별이 없으면 줄 없음, 생기면 맨 위 한 줄, 누르면 그 열쇠로 onPick', () => {
    const { ul, list, picked, names } = setup();
    list.setMine(null);
    expect(names()).toEqual(['해', '안드로메다 은하']);
    list.setMine({ key: 'hip:2668', name: '내 별 · HIP 2668' });
    expect(names()).toEqual(['내 별 · HIP 2668', '해', '안드로메다 은하']);
    ul.children[0].children[0].click();
    expect(picked).toEqual(['hip:2668']);
  });
  it('다른 별로 바꾸거나 이름을 붙이면 그 줄만 바뀜(두 줄이 되지 않음), 없애면 줄도 사라짐', () => {
    const { list, names } = setup();
    list.setMine({ key: 'hip:2668', name: '내 별 · HIP 2668' });
    list.setMine({ key: 'hip:2668', name: '내 별 · 노을' });
    list.setMine({ key: 'hip:7', name: '내 별 · HIP 7' });
    expect(names()).toEqual(['내 별 · HIP 7', '해', '안드로메다 은하']);
    list.setMine(null);
    expect(names()).toEqual(['해', '안드로메다 은하']);
  });
  it('지평선 아래면 다른 줄처럼 흐리게·누를 수 없음(글자는 이름만)', () => {
    const { ul, list } = setup();
    list.setMine({ key: 'hip:7', name: '내 별 · HIP 7' });
    list.refresh({ sun: [0, 1, 0] });
    const mine = ul.children[0].children[0];
    expect(mine.disabled).toBe(true);
    expect(mine.title).toBe('지평선 아래');
    expect(mine.textContent).toBe('내 별 · HIP 7');
    list.refresh({ sun: [0, 1, 0], 'hip:7': [0, 1, 0] });
    expect(mine.disabled).toBe(false);
  });
});
