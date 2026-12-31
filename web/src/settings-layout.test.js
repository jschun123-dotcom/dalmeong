// 설정창 묶음(#169, docs/drafts/settings-inventory-169.md 추천안을 사람이 고름 11/22)
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SETTINGS_GROUPS, arrangeSettings, devSettingsShown } from './settings-layout.js';

const all = SETTINGS_GROUPS.flatMap((g) => g.ids);
const group = (id) => SETTINGS_GROUPS.find((g) => g.id === id);

describe('설정 묶음 표', () => {
  it('칸 하나는 한 묶음에만', () => {
    expect(new Set(all).size).toBe(all.length);
  });
  it('추천안의 "주소 옵션으로만"·개발용 칸은 개발·시연 묶음(일반 화면에서 숨김)', () => {
    const dev = group('set-dev');
    expect(dev.dev).toBe(true);
    for (const id of ['frame-meter-show', 'radio-click', 'wx-voice-test', 'sky-style', 'replay', 'visor-sparkle-show', 'visor-reflect', 'fc-demo']) {
      expect(dev.ids).toContain(id);
    }
  });
  it('일반 화면의 칸: 쉬는 데 필요한 줄만(추천안 "남기기") + 내 설정 기억하기', () => {
    const shown = SETTINGS_GROUPS.filter((g) => !g.dev).flatMap((g) => g.ids);
    expect(shown).toEqual(expect.arrayContaining([
      'sensitivity', 'reduced-motion', 'quality', 'frame-cap', 'helmet-feel', 'helmet-hud-on', 'aurora-show',
      'vol-master', 'vol-music', 'vol-mic', 'vol-face', 'sea-sound', 'space-sound', 'wx-voice', 'sea-view', 'remember',
    ]));
    // 뺀 칸: 공용 음악 중복, 구석 시각 표시(헬멧 화면으로 옮김)
    expect(all).not.toContain('radio-music-on');
    expect(all).not.toContain('tl-label');
  });
  it('index.html의 고정 칸은 모두 표에 있음(표에 없는 칸이 일반 화면에 몰래 남지 않게)', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const settings = html.match(/<section id="settings"[\s\S]*?<\/section>/)[0];
    const ids = [...settings.matchAll(/<(?:input|select|button|details|fieldset) id="([\w-]+)"/g)].map((m) => m[1])
      .filter((id) => !['fc-source', 'fc-kp', 'fc-prev'].includes(id)); // 예보 미리보기 묶음(fc-demo) 안쪽
    for (const id of ids) expect(all).toContain(id);
  });
});

describe('개발·시연 묶음이 보이는 때', () => {
  it.each([
    [{ search: '' }, false],
    [{ search: '?dev=1' }, true],
    [{ search: '?dev=0' }, false],
    [{ search: '?demo' }, false], // 이슈 조건: ?dev=1일 때만(Codex d80b129 지적 3)
    [{ search: '?demo&dev=1' }, true],
    [{ search: '?quality=full' }, false],
  ])('%j → %s', (input, want) => {
    expect(devSettingsShown(input)).toBe(want);
  });
});

// Codex 008f770 지적 1: 표시 함수만이 아니라 arrangeSettings를 실제로 돌려 #fc-demo 안쪽 칸까지 보이는지 확인.
// 저장소에 DOM 라이브러리가 없어 arrangeSettings가 쓰는 만큼만 흉내 낸 작은 문서 나무를 씀(브라우저 확인은 사람 미리보기)
class El {
  constructor(tag, { id = '', hidden = false } = {}) { Object.assign(this, { tagName: tag.toUpperCase(), id, hidden, children: [], parent: null }); }
  append(...els) { for (const el of els) { el.parent?.children.splice(el.parent.children.indexOf(el), 1); el.parent = this; this.children.push(el); } }
  prepend(...els) { const keep = [...this.children]; this.children = []; this.append(...els); for (const el of keep) if (!els.includes(el)) this.children.push(el); }
  *walk() { for (const c of this.children) { yield c; yield* c.walk(); } }
  matches(sel) { return sel.split(',').map((s) => s.trim()).some((s) => (s.startsWith('#') ? this.id === s.slice(1) : this.tagName === s.toUpperCase())); }
  querySelectorAll(sel) { return [...this.walk()].filter((e) => e.matches(sel)); }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  closest(sel) { for (let e = this; e; e = e.parent) if (e.matches?.(sel)) return e; return null; }
  contains(el) { for (let e = el; e; e = e.parent) if (e === this) return true; return false; }
  get shown() { for (let e = this; e; e = e.parent) if (e.hidden) return false; return true; }
}
const el = (tag, opts, ...kids) => { const e = new El(tag, opts); e.append(...kids); return e; };

function fakeSettings() {
  const root = el('section', { id: 'settings' },
    el('label', {}, el('input', { id: 'sensitivity' })),
    el('label', {}, el('input', { id: 'frame-meter-show' })),
    el('fieldset', { id: 'fc-demo', hidden: true }, el('div', {}, el('label', {}, el('select', { id: 'fc-source' })))),
    el('label', {}, el('input', { id: 'remember' })));
  const byId = (id) => (root.id === id ? root : [...root.walk()].find((e) => e.id === id) ?? null);
  globalThis.document = { getElementById: byId, createElement: (tag) => new El(tag) };
  return byId;
}

describe('arrangeSettings: 개발 묶음과 예보 미리보기 칸', () => {
  it.each([[true], [false]])('dev=%s → 개발 묶음·#fc-demo·그 안 칸이 같이 보이거나 같이 숨음, 일반 칸은 늘 보임', (dev) => {
    const byId = fakeSettings();
    arrangeSettings({ dev });
    expect(byId('fc-demo').closest('#set-dev')).not.toBeNull();
    expect(byId('fc-source').shown).toBe(dev);
    expect(byId('frame-meter-show').shown).toBe(dev);
    expect(byId('sensitivity').shown).toBe(true);
    expect(byId('remember').shown).toBe(true);
    delete globalThis.document;
  });
});
