// 계약(#241): 크기 비교 그림 — 큰 쪽이 maxR, 작은 쪽은 지름 비율대로(너무 작으면 점 하나 minR).
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MY_STAR_COUNTED_KEY, compareRadii, createMyStarState, createPicker, mountMyStar, pickButton } from './my-star-ui.js';
import { MY_STAR_KEY, writeMyStar } from './my-star.js';

describe('크기 비교 그림 반지름', () => {
  it('해보다 큰 별: 별 = maxR, 해 = maxR ÷ 배율', () => {
    expect(compareRadii(10, 22)).toEqual({ sun: 2.2, star: 22 });
  });
  it('해보다 작은 별: 해 = maxR, 별 = maxR × 배율', () => {
    expect(compareRadii(0.5, 22)).toEqual({ sun: 22, star: 11 });
  });
  it('아주 큰 별이면 해는 점 하나(minR)', () => {
    expect(compareRadii(1000, 22, 0.8).sun).toBe(0.8);
  });
});

/** 응답을 손으로 풀어 주는 가짜 fetch(GET·POST 모두 기록) */
function fakeFetch() {
  const calls = [];
  const fetchImpl = (url, init = {}) => new Promise((resolve, reject) => {
    calls.push({ url, method: init.method ?? 'GET', body: init.body ? JSON.parse(init.body) : null, signal: init.signal, resolve, reject });
  });
  return { calls, fetchImpl };
}
const reply = (status, body) => ({ ok: status >= 200 && status < 300, json: async () => body });
const flush = () => new Promise((r) => setTimeout(r, 0));
const posts = (calls) => calls.filter((c) => c.method === 'POST');
function memStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k), map: m };
}

describe('내 별로 고르기 요청 차례 (PR #257 검토)', () => {
  afterEach(() => { vi.useRealTimers(); }); // 시험이 시간 초과로 끊겨도 다음 시험에 가짜 시계가 남지 않게

  it('A 다음 곧바로 B: B 요청은 A 응답이 온 뒤에야 보냄(서버에 순서대로)', async () => {
    const { calls, fetchImpl } = fakeFetch();
    const pick = createPicker({ fetchImpl, url: '/my-star' });
    const a = pick('hip:1', null);
    const b = pick('hip:2', 'hip:1');
    await flush();
    expect(calls.map((c) => c.body)).toEqual([{ key: 'hip:1', prev: null }]); // B는 아직 안 감
    calls[0].resolve(reply(200, { key: 'hip:1', count: 1 }));
    await expect(a).resolves.toEqual({ ok: true, count: 1 });
    await flush();
    expect(calls.map((c) => c.body)).toEqual([{ key: 'hip:1', prev: null }, { key: 'hip:2', prev: 'hip:1' }]);
    calls[1].resolve(reply(200, { key: 'hip:2', count: 4 }));
    await expect(b).resolves.toEqual({ ok: true, count: 4 });
  });

  it('503·통신 실패·다른 열쇠 응답이면 실패, 앞 요청이 실패해도 다음 요청은 감', async () => {
    const { calls, fetchImpl } = fakeFetch();
    const pick = createPicker({ fetchImpl, url: '/my-star' });
    const r1 = pick('hip:1', null);
    const r2 = pick('hip:1', null);
    const r3 = pick('hip:1', null);
    await flush();
    calls[0].resolve(reply(503, { detail: 'db' }));
    await flush(); await flush();
    calls[1].reject(new TypeError('network'));
    await flush(); await flush();
    calls[2].resolve(reply(200, { key: 'hip:9', count: 3 }));
    expect(await Promise.all([r1, r2, r3])).toEqual([{ ok: false }, { ok: false }, { ok: false }]);
  });

  it('검토 3: 응답이 끝나지 않으면 제한 시간 뒤 실패·요청 끊기, 다음 요청은 막히지 않음', async () => {
    vi.useFakeTimers();
    const { calls, fetchImpl } = fakeFetch();
    const pick = createPicker({ fetchImpl, url: '/my-star', timeoutMs: 1000 });
    const stuck = pick('hip:1', null);
    const next = pick('hip:2', null);
    await vi.advanceTimersByTimeAsync(999);
    expect(posts(calls)).toHaveLength(1);
    await vi.advanceTimersByTimeAsync(1);
    await expect(stuck).resolves.toEqual({ ok: false });
    expect(calls[0].signal?.aborted).toBe(true);
    expect(posts(calls)).toHaveLength(2); // 다음 요청이 감
    calls[1].resolve(reply(200, { key: 'hip:2', count: 1 }));
    await expect(next).resolves.toEqual({ ok: true, count: 1 });
  });
});

describe('내 별 상태 (PR #257 검토 1·2)', () => {
  function setup(storageInit) {
    const { calls, fetchImpl } = fakeFetch();
    const storage = memStorage(storageInit);
    let key = 'hip:1';
    const counts = [];
    const states = [];
    const st = createMyStarState({
      fetchImpl, url: '/my-star', storage, currentKey: () => key,
      onCount: (n) => counts.push(n), onState: (s) => states.push(s),
    });
    return { calls, storage, st, counts, states, setKey: (k) => { key = k; } };
  }

  it('세 번째 검토 ①: POST 실패(503)여도 내 별·저장은 유지(계약 28절), 다음 고르기의 prev는 서버가 받은 별(A)', async () => {
    const { calls, storage, st, setKey } = setup({ [MY_STAR_KEY]: writeMyStar({ key: 'hip:7', nick: '노을' }) });
    expect(st.counted).toBe('hip:7'); // 예전 저장(반영 표시 없음) = 서버가 받은 별
    setKey('hip:1');
    const p1 = st.pick('hip:1');
    await flush();
    calls[0].resolve(reply(503, { detail: { code: 'db_unavailable' } }));
    expect(await p1).toBe(false);
    expect(st.my).toEqual({ key: 'hip:1', nick: null }); // 브라우저에는 골라짐
    expect(JSON.parse(storage.map.get(MY_STAR_KEY)).key).toBe('hip:1');
    expect(st.counted).toBe('hip:7');
    st.setNick('새벽');
    expect(JSON.parse(storage.map.get(MY_STAR_KEY)).nick).toBe('새벽'); // 이름도 저장
    setKey('hip:2');
    const p2 = st.pick('hip:2');
    await flush();
    expect(posts(calls)[1].body).toEqual({ key: 'hip:2', prev: 'hip:7' }); // 수에 없는 hip:1을 줄이지 않음
    calls[1].resolve(reply(200, { key: 'hip:2', count: 1 }));
    expect(await p2).toBe(true);
    expect(st.my).toEqual({ key: 'hip:2', nick: null });
    expect(st.counted).toBe('hip:2');
  });

  it('세 번째 검토 ①: 통신 실패여도 저장, 다시 열어도(새로 고침) 내 별과 반영 상태가 이어짐', async () => {
    const { calls, storage, st, states } = setup();
    const p = st.pick('hip:5');
    await flush();
    posts(calls)[0].reject(new TypeError('network'));
    expect(await p).toBe(false);
    expect(st.my?.key).toBe('hip:5');
    expect(states.at(-1)).toMatchObject({ failed: 'hip:5', pending: false });
    const again = createMyStarState({ fetchImpl: fakeFetch().fetchImpl, url: '/my-star', storage, currentKey: () => null, onCount: () => {}, onState: () => {} });
    expect(again.my?.key).toBe('hip:5');
    expect(again.counted).toBe(null); // 서버에는 안 들어감 → 다음 prev는 null
  });

  it('세 번째 검토 ②: A 고르는 중 B 카드로 옮겨 B를 물으면, A POST가 끝난 뒤 온 B GET도 보임', async () => {
    const { calls, st, counts, setKey } = setup();
    setKey('hip:1');
    const p = st.pick('hip:1');
    setKey('hip:2');
    const g = st.ask('hip:2');
    await flush();
    posts(calls)[0].resolve(reply(200, { key: 'hip:1', count: 3 }));
    await p;
    calls.find((c) => c.method === 'GET').resolve(reply(200, { key: 'hip:2', count: 9 }));
    await g; await flush();
    expect(counts.filter(Number.isFinite)).toEqual([9]);
  });

  it('세 번째 검토 ②: 고르는 중에 보낸 같은 대상 GET이 POST 뒤에 와도 POST 수를 덮지 않음', async () => {
    const { calls, st, counts, setKey } = setup();
    setKey('hip:1');
    const p = st.pick('hip:1');
    setKey('hip:2'); st.ask('hip:2');
    setKey('hip:1'); const g = st.ask('hip:1');
    await flush();
    posts(calls)[0].resolve(reply(200, { key: 'hip:1', count: 3 }));
    await p;
    calls.filter((c) => c.method === 'GET')[1].resolve(reply(200, { key: 'hip:1', count: 2 })); // 옛 수
    await g; await flush();
    expect(counts.filter(Number.isFinite)).toEqual([3]);
  });

  it('검토 1: 응답 전에는 확정 안 함(고르는 중), 고르는 중에 또 누르면 무시', async () => {
    const { calls, st } = setup();
    const p = st.pick('hip:1');
    expect(st.my).toBe(null);
    expect(st.pending).toBe(true);
    await expect(st.pick('hip:1')).resolves.toBe(false);
    await flush();
    expect(posts(calls)).toHaveLength(1);
    calls[0].resolve(reply(200, { key: 'hip:1', count: 2 }));
    await p;
    expect(st.pending).toBe(false);
    expect(st.my?.key).toBe('hip:1');
  });

  it('검토 2: 고르기 전에 보낸 GET이 POST보다 늦게 와도 POST의 수를 덮지 않음', async () => {
    const { calls, st, counts } = setup();
    const g = st.ask('hip:1');
    const p = st.pick('hip:1');
    await flush();
    const get = calls.find((c) => c.method === 'GET');
    const post = posts(calls)[0];
    post.resolve(reply(200, { key: 'hip:1', count: 1 }));
    await p;
    get.resolve(reply(200, { key: 'hip:1', count: 0 })); // 늦게 온 옛 GET
    await g; await flush();
    expect(counts.filter(Number.isFinite)).toEqual([1]);
  });

  it('검토 2: 새로 물은 GET만 보임 — 앞선 GET 응답은 버림', async () => {
    const { calls, st, counts, setKey } = setup();
    st.ask('hip:1');
    setKey('hip:2'); st.ask('hip:2');
    setKey('hip:1'); const g3 = st.ask('hip:1');
    await flush();
    calls[2].resolve(reply(200, { key: 'hip:1', count: 5 }));
    calls[0].resolve(reply(200, { key: 'hip:1', count: 4 }));
    calls[1].resolve(reply(200, { key: 'hip:2', count: 9 }));
    await g3; await flush();
    expect(counts.filter(Number.isFinite)).toEqual([5]);
  });

  it('고른 뒤 다른 카드를 보고 있으면 수를 그 카드에 쓰지 않음, 실패면 수 줄 숨김(NaN)', async () => {
    const { calls, st, counts, setKey } = setup();
    const p = st.pick('hip:1');
    setKey('hip:2');
    await flush();
    posts(calls)[0].resolve(reply(200, { key: 'hip:1', count: 3 }));
    await p;
    expect(counts).toEqual([]);
    setKey('hip:3');
    const q = st.pick('hip:3');
    await flush();
    posts(calls)[1].reject(new TypeError('network'));
    await q;
    expect(counts.map(Number.isNaN)).toEqual([true]);
  });
});

// #295 내 별 그만두기(계약 28절 key = null, 사람 11/23 23:3x)
describe('내 별 그만두기', () => {
  function setup(storageInit) {
    const { calls, fetchImpl } = fakeFetch();
    const storage = memStorage(storageInit);
    const states = [];
    const st = createMyStarState({ fetchImpl, url: '/my-star', storage, currentKey: () => 'hip:7', onCount: () => {}, onState: (x) => states.push(x) });
    return { calls, storage, st, states };
  }
  const saved = { [MY_STAR_KEY]: writeMyStar({ key: 'hip:7', nick: '노을' }), [MY_STAR_COUNTED_KEY]: JSON.stringify({ key: 'hip:7' }) };

  it('내 별·붙인 이름을 바로 지우고, 서버에는 {key: null, prev: 그 별}', async () => {
    const { calls, storage, st } = setup(saved);
    const p = st.cancel();
    expect(st.my).toBeNull();
    expect(storage.map.has(MY_STAR_KEY)).toBe(false); // 이름도 같이 지움
    await flush();
    expect(posts(calls)[0].body).toEqual({ key: null, prev: 'hip:7' });
    posts(calls)[0].resolve(reply(200, { key: null, count: null }));
    expect(await p).toBe(true);
    expect(st.counted).toBeNull();
    expect(JSON.parse(storage.map.get(MY_STAR_COUNTED_KEY)).key).toBeNull();
  });

  it('요청이 실패하면 반영된 별을 남겨, 다음에 고를 때 prev로 −1이 감(수가 부풀지 않게)', async () => {
    const { calls, st } = setup(saved);
    const p = st.cancel();
    await flush();
    posts(calls)[0].resolve(reply(503, { detail: { code: 'db_unavailable' } }));
    expect(await p).toBe(false);
    expect(st.my).toBeNull();
    expect(st.counted).toBe('hip:7');
    const q = st.pick('hip:9');
    await flush();
    expect(posts(calls)[1].body).toEqual({ key: 'hip:9', prev: 'hip:7' });
    posts(calls)[1].resolve(reply(200, { key: 'hip:9', count: 1 }));
    expect(await q).toBe(true);
  });

  it('서버에 반영된 적 없는 내 별이면 요청 없이 지움, 내 별이 없으면 아무것도 안 함', async () => {
    const { calls, st } = setup({ [MY_STAR_KEY]: writeMyStar({ key: 'hip:7', nick: null }), [MY_STAR_COUNTED_KEY]: JSON.stringify({ key: null }) });
    expect(await st.cancel()).toBe(true);
    expect(st.my).toBeNull();
    expect(await st.cancel()).toBe(false);
    await flush();
    expect(posts(calls)).toHaveLength(0);
  });

  it('Codex 지적 2: 그만두기 성공 뒤 열린 카드(그 별)의 고른 사람 수를 다시 물어 갱신, 실패면 묻지 않음', async () => {
    const { calls, fetchImpl } = fakeFetch();
    const counts = [];
    const st = createMyStarState({ fetchImpl, url: '/my-star', storage: memStorage(saved), currentKey: () => 'hip:7', onCount: (c) => counts.push(c), onState: () => {} });
    const p = st.cancel();
    await flush();
    posts(calls)[0].resolve(reply(200, { key: null, count: null }));
    await p;
    await flush();
    const gets = calls.filter((c) => c.method === 'GET');
    expect(gets.map((c) => c.url)).toEqual(['/my-star?key=hip%3A7']);
    gets[0].resolve(reply(200, { key: 'hip:7', count: 4 }));
    await flush();
    expect(counts.at(-1)).toBe(4);
    const f = fakeFetch();
    const st2 = createMyStarState({ fetchImpl: f.fetchImpl, url: '/my-star', storage: memStorage(saved), currentKey: () => 'hip:7', onCount: () => {}, onState: () => {} });
    const q = st2.cancel();
    await flush();
    posts(f.calls)[0].resolve(reply(503, {}));
    await q;
    await flush();
    expect(f.calls.filter((c) => c.method === 'GET')).toHaveLength(0);
  });
  it('그만두기 전에 보낸 그 별의 수 응답(−1 전)은 버림', async () => {
    const { calls, fetchImpl } = fakeFetch();
    const counts = [];
    const st = createMyStarState({ fetchImpl, url: '/my-star', storage: memStorage(saved), currentKey: () => 'hip:7', onCount: (c) => counts.push(c), onState: () => {} });
    st.ask('hip:7');
    const p = st.cancel();
    await flush();
    posts(calls)[0].resolve(reply(200, { key: null, count: null }));
    await p;
    await flush();
    const gets = calls.filter((c) => c.method === 'GET');
    gets[0].resolve(reply(200, { key: 'hip:7', count: 5 })); // 옛 응답
    await flush();
    expect(counts.filter((c) => !Number.isNaN(c))).toEqual([]);
    gets[1].resolve(reply(200, { key: 'hip:7', count: 4 }));
    await flush();
    expect(counts.at(-1)).toBe(4);
  });

  it('그만두기 응답 모양이 다르면(key가 별) 실패로 봄', async () => {
    const { calls, fetchImpl } = fakeFetch();
    const pick = createPicker({ fetchImpl, url: '/my-star' });
    const r = pick(null, 'hip:7');
    await flush();
    calls[0].resolve(reply(200, { key: 'hip:7', count: 0 }));
    await expect(r).resolves.toEqual({ ok: false });
  });
});

// #312 ⑤ 한 단추(사람 11/24 03시): 내 별이 아니면 고르기, 지금 내 별이면 같은 단추가 그만두기(계약 28절 key = null)
describe('카드 단추 하나 — 고르기·그만두기', () => {
  it('내 별 아님: 내 별로 고르기(pick), 대기 중이면 고르는 중…·눌리지 않음', () => {
    expect(pickButton({ mine: false, pending: false })).toEqual({ text: '내 별로 고르기', disabled: false, action: 'pick' });
    expect(pickButton({ mine: false, pending: true })).toEqual({ text: '고르는 중…', disabled: true, action: 'pick' });
  });
  it('지금 내 별: 같은 단추가 내 별 그만두기(cancel), 대기 중이면 눌리지 않음', () => {
    expect(pickButton({ mine: true, pending: false })).toEqual({ text: '내 별 그만두기', disabled: false, action: 'cancel' });
    expect(pickButton({ mine: true, pending: true })).toMatchObject({ disabled: true, action: 'cancel' });
  });
});

// Codex 94b4dbd 지적(중간): 소스 정규식 대신 실제 카드를 만들어 같은 단추를 두 번 눌러 고르기 → 그만두기.
// jsdom이 없어(무거운 설치 금지) mountMyStar가 쓰는 DOM만 흉내 낸 작은 가짜 document를 씀 — 카드 마크업의 태그·class를 그대로 읽음
function fakeDocument() {
  const make = (tag, cls = '') => {
    const listeners = {};
    const el = {
      tagName: tag.toUpperCase(), className: cls, hidden: false, disabled: false, textContent: '', value: '', dataset: {}, style: {}, children: [],
      addEventListener: (t, f) => { (listeners[t] ??= []).push(f); },
      click() { if (!el.disabled) (listeners.click ?? []).forEach((f) => f({ stopPropagation() {} })); },
      setAttribute() {}, replaceChildren() {}, append() {},
      querySelector(sel) {
        const all = [];
        const walk = (n) => n.children.forEach((c) => { all.push(c); walk(c); });
        walk(el);
        return all.find((c) => (sel.startsWith('.') ? c.className.split(' ').includes(sel.slice(1)) : c.tagName === sel.toUpperCase())) ?? null;
      },
      set innerHTML(html) { // 시작·끝 태그만 읽어 나무를 만듦(카드 마크업 정도면 충분)
        el.children = [];
        const stack = [el];
        for (const m of html.matchAll(/<(\/?)(\w+)([^>]*)>/g)) {
          if (m[1]) { stack.pop(); continue; }
          const c = make(m[2], /class="([^"]*)"/.exec(m[3])?.[1] ?? '');
          c.hidden = /\shidden/.test(m[3]);
          stack.at(-1).children.push(c);
          if (!/^(input)$/.test(m[2])) stack.push(c);
        }
      },
    };
    return el;
  };
  return { createElement: (t) => make(t), createElementNS: (_, t) => make(t), activeElement: null };
}

describe('카드 단추 하나 — 실제 마운트·클릭 (Codex 94b4dbd)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });
  it('같은 단추를 두 번: 고르기(대기 중 잠김) → 내 별 그만두기 → 누르면 저장 삭제·{key: null} 요청 → 다시 고르기', async () => {
    vi.stubGlobal('document', fakeDocument());
    const { calls, fetchImpl } = fakeFetch();
    const storage = memStorage();
    const card = mountMyStar({ storage, fetchImpl });
    const btn = card.el.querySelector('.pick');
    expect(card.el.querySelector('.cancel')).toBeNull(); // 따로 있던 단추 없음
    card.show('hip:7');
    expect([btn.textContent, btn.disabled]).toEqual(['내 별로 고르기', false]);

    btn.click(); // 고르기
    expect([btn.textContent, btn.disabled]).toEqual(['고르는 중…', true]);
    btn.click(); // 대기 중에는 눌리지 않음 → 요청 하나뿐
    await flush();
    expect(posts(calls).map((c) => c.body)).toEqual([{ key: 'hip:7', prev: null }]);
    posts(calls)[0].resolve(reply(200, { key: 'hip:7', count: 1 }));
    await flush();
    expect([btn.textContent, btn.disabled]).toEqual(['내 별 그만두기', false]);
    expect(card.my?.key).toBe('hip:7');
    expect(storage.map.has(MY_STAR_KEY)).toBe(true);

    btn.click(); // 같은 단추 다시 = 그만두기
    expect(card.my).toBeNull();
    expect(storage.map.has(MY_STAR_KEY)).toBe(false);
    await flush();
    expect(posts(calls)[1].body).toEqual({ key: null, prev: 'hip:7' }); // 계약 28절
    posts(calls)[1].resolve(reply(200, { key: null, count: null }));
    await flush();
    expect([btn.textContent, btn.disabled]).toEqual(['내 별로 고르기', false]);
  });
  it('고르기 실패: 내 별로 저장되고 안내가 보이며, 같은 단추는 그만두기', async () => {
    vi.stubGlobal('document', fakeDocument());
    const { calls, fetchImpl } = fakeFetch();
    const card = mountMyStar({ storage: memStorage(), fetchImpl });
    const btn = card.el.querySelector('.pick');
    card.show('hip:3');
    btn.click();
    await flush();
    posts(calls)[0].resolve(reply(503, { detail: { code: 'db_unavailable' } }));
    await flush();
    expect(card.el.querySelector('.pick-note').hidden).toBe(false);
    expect(btn.textContent).toBe('내 별 그만두기');
  });
});
