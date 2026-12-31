// #295 Codex 1/2 지적 1: 카드 사진의 실제 동작 — 이미지 오류면 다음 후보(SkyView), 8초 안에 안 오면 다음, 모두 안 되면 안내 글.
// 시험 환경에 DOM이 없어 mountInfoCard가 쓰는 만큼만 흉내 낸 작은 document, 시간은 가짜 타이머
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PHOTO_TIMEOUT_MS } from './sky-card.js';
import { mountInfoCard } from './sky-card-ui.js';

class El {
  constructor() {
    this.attrs = {}; this.listeners = {}; this.hidden = false; this.textContent = ''; this.parts = {};
    this.style = {};
    const cls = new Set();
    this.classList = { add: (c) => cls.add(c), remove: (c) => cls.delete(c), toggle: (c, on) => (on ? cls.add(c) : cls.delete(c)), contains: (c) => cls.has(c) };
  }
  set innerHTML(_) { /* 자식은 querySelector가 만듦 */ }
  querySelector(sel) { this.parts[sel] ??= new El(); return this.parts[sel]; }
  append() {}
  replaceChildren() {}
  get firstChild() { return null; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  getAttribute(k) { return this.attrs[k] ?? null; }
  removeAttribute(k) { delete this.attrs[k]; }
  set src(v) { this.attrs.src = v; }
  get src() { return this.attrs.src; }
  addEventListener(t, f) { this.listeners[t] = f; }
  fire(t) { this.listeners[t]?.(); }
}
const saved = {};
beforeEach(() => {
  vi.useFakeTimers();
  saved.document = globalThis.document;
  saved.localStorage = globalThis.localStorage;
  globalThis.document = { createElement: () => new El() };
  globalThis.localStorage = { getItem: () => '1', setItem: () => {} }; // 카드 펼친 채(사진은 펼 때만 받음)
});
afterEach(() => {
  vi.useRealTimers();
  globalThis.document = saved.document;
  globalThis.localStorage = saved.localStorage;
});

const A = { url: 'https://cds/a.jpg', credit: 'CDS 출처' };
const B = { url: 'https://skyview/b.jpg', credit: 'SkyView 출처' };
const star = (photos, key = 'hip:1') => ({ key, title: 'HIP 1', lines: [], photos, photoFailText: '사진을 불러오지 못했어요' });

function mount() {
  const parent = new El();
  let card;
  parent.append = (c) => { card = c; };

  const api = mountInfoCard(parent);
  const img = card.querySelector('img');
  return { api, card, img, credit: card.querySelector('.credit'), fail: card.querySelector('.photo-fail') };
}

describe('카드 사진 두 곳(#295)', () => {
  it('첫 사진 오류면 SkyView로, 출처 줄도 바뀜', () => {
    const { api, img, credit, fail } = mount();
    api.show(star([A, B]));
    expect(img.src).toBe(A.url);
    expect(credit.textContent).toBe(A.credit);
    img.fire('error');
    expect(img.src).toBe(B.url);
    expect(img.hidden).toBe(false);
    expect(credit.textContent).toBe(B.credit);
    expect(fail.hidden).toBe(true);
  });
  it(`${PHOTO_TIMEOUT_MS / 1000}초 안에 안 오면 다음 후보, 그 전에 오면 그대로`, () => {
    const { api, img } = mount();
    api.show(star([A, B]));
    vi.advanceTimersByTime(PHOTO_TIMEOUT_MS - 1);
    expect(img.src).toBe(A.url);
    vi.advanceTimersByTime(1);
    expect(img.src).toBe(B.url);
    img.fire('load'); // SkyView는 제때 옴
    vi.advanceTimersByTime(PHOTO_TIMEOUT_MS * 2);
    expect(img.src).toBe(B.url);
    expect(img.hidden).toBe(false);
  });
  it('둘 다 안 되면 사진·출처를 숨기고 안내 글', () => {
    const { api, img, credit, fail } = mount();
    api.show(star([A, B]));
    img.fire('error');
    vi.advanceTimersByTime(PHOTO_TIMEOUT_MS);
    expect(img.hidden).toBe(true);
    expect(credit.hidden).toBe(true);
    expect(fail.hidden).toBe(false);
    expect(fail.textContent).toBe('사진을 불러오지 못했어요');
  });
  it('안내 글이 없는 카드(행성·명소)는 사진만 숨김', () => {
    const { api, img, fail } = mount();
    api.show({ key: 'jupiter', title: '목성', lines: [], photo: A.url, photoCredit: A.credit });
    img.fire('error');
    expect(img.hidden).toBe(true);
    expect(fail.hidden).toBe(true);
  });
});
