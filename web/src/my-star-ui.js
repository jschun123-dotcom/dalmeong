// 내 별 화면 (#241): 정보 카드(sky-card-ui) 아래에 붙는 작은 칸 — 이 대상을 고른 사람 수, '내 별로 고르기' 단추,
// 내 별이면 내가 붙인 이름 칸(이 브라우저에만 저장, 서버로 안 보냄), 별이면 해와 크기 비교 그림(연출).
// 계산·저장 모양은 my-star.js(순수), 수는 api /my-star(계약 28절). 수를 못 받으면 그 줄만 숨김.
import { apiUrl } from './api-path.js';
import { MY_STAR_KEY, NICK_MAX, cleanNick, readMyStar, tempColor, writeMyStar } from './my-star.js';

const MY_STAR_URL = apiUrl('/my-star');
const SVG_NS = 'http://www.w3.org/2000/svg';

/** 크기 비교 그림의 원 반지름(px): 큰 쪽 = maxR, 작은 쪽은 비율대로(너무 작으면 점 하나) */
export function compareRadii(sizeSun, maxR = 22, minR = 0.8) {
  const big = Math.max(1, sizeSun);
  return { sun: Math.max(minR, maxR / big), star: Math.max(minR, (maxR * sizeSun) / big) };
}

/** POST 응답이 이만큼 안 오면 실패로 봄(PR #257 검토 3) — 대기열이 막히지 않게 */
export const PICK_TIMEOUT_MS = 8000;

/**
 * '내 별로 고르기' 요청을 하나씩 차례로 보냄(PR #257 검토): A를 고르고 곧바로 B로 바꿔도 서버에는 A(+1) → B(+1, A −1) 순서로만 닿음.
 * 각 요청은 timeoutMs 안에 끝남(넘으면 요청을 끊고 실패) — 한 요청이 멈춰도 다음 요청은 감.
 * 돌려주는 약속은 늘 성공으로 풀림: { ok: true, count } | { ok: false }(503·통신 실패·이상한 응답·시간 초과).
 * 시간 초과는 서버 반영 여부를 모름 — 실패로 보고 로컬 선택을 확정하지 않음(서버는 0 아래로 줄이지 않음, 계약 28절).
 */
export function createPicker({ fetchImpl, url, timeoutMs = PICK_TIMEOUT_MS }) {
  let chain = Promise.resolve();
  return (k, prev) => {
    const send = () => {
      const ctl = typeof AbortController === 'function' ? new AbortController() : null;
      let timer;
      const late = new Promise((res) => { timer = setTimeout(() => { ctl?.abort(); res(null); }, timeoutMs); });
      const req = Promise.resolve()
        .then(() => fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key: k, prev }), signal: ctl?.signal }))
        .then((r) => (r.ok ? r.json() : null))
        .catch(() => null);
      return Promise.race([req, late]).then((b) => {
        clearTimeout(timer);
        if (k === null) return b && b.key === null ? { ok: true, count: null } : { ok: false }; // #295 그만두기 응답 {key: null, count: null}
        return b && b.key === k && Number.isFinite(b.count) ? { ok: true, count: b.count } : { ok: false };
      });
    };
    chain = chain.then(send);
    return chain;
  };
}

/** 서버 수에 반영이 확인된 내 별 열쇠(이 브라우저에만, PR #257 세 번째 검토 ①) — 다음 고르기의 prev */
export const MY_STAR_COUNTED_KEY = 'dalmeong.myStarCounted';

/**
 * 내 별 상태(DOM 없음, 시험 대상). PR #257 검토 반영:
 * 1) 내 별(브라우저 저장)과 서버 수 반영(counted)을 따로 둠(세 번째 검토 ①, 계약 28절 "DB 장애에도 고르기·브라우저 저장 유지"):
 *    POST가 실패해도 내 별·이름은 저장, 다음 고르기의 prev는 서버가 받았다고 답한 별만(어긋난 별을 줄이지 않게)
 * 2) 고른 대상의 수: 고르기 전·고르는 중에 보낸 그 대상의 GET 응답만 버림 — 다른 카드의 GET은 그대로(세 번째 검토 ②)
 * 3) POST 제한 시간(createPicker)
 * onCount(n): 수 줄(NaN = 숨김) · onState({ my, pending, failed }): 단추·이름 칸 다시 그리기
 */
export function createMyStarState({ fetchImpl, url, storage, currentKey, onCount, onState, timeoutMs }) {
  let my = null;
  let counted = null;
  try {
    my = readMyStar(storage?.getItem(MY_STAR_KEY));
    const c = storage?.getItem(MY_STAR_COUNTED_KEY);
    // 예전 저장(반영 표시 없음)은 서버가 받은 뒤에만 저장했으므로 그 별이 반영된 것
    counted = c == null ? (my?.key ?? null) : (readMyStar(c)?.key ?? null);
  } catch { /* 저장 못 씀 — 이번 방문만 */ }
  let pending = false;
  let failed = null; // 마지막 고르기가 서버 수에 반영되지 못한 열쇠
  let seq = 0; // GET 차례표: 가장 나중에 물은 GET만 보임
  const staleUpTo = new Map(); // 열쇠 → 이 차례 이하의 그 열쇠 GET 응답은 버림(고르기 때 무효화)
  const sendPick = createPicker({ fetchImpl, url, timeoutMs });
  const save = () => {
    try {
      if (my) storage?.setItem(MY_STAR_KEY, writeMyStar(my));
      else storage?.removeItem?.(MY_STAR_KEY); // #295 그만두면 저장·붙인 이름도 지움
      storage?.setItem(MY_STAR_COUNTED_KEY, JSON.stringify({ key: counted }));
    } catch { /* 무시 */ }
  };
  const tell = () => onState({ my, pending, failed });
  /** 이 대상을 고른 사람 수 묻기 — 가장 나중에 물은 것만, 고르기·그만두기 전에 보낸 것은 버림 */
  const ask = (k) => {
    const mine = ++seq;
    onCount(NaN);
    return Promise.resolve()
      .then(() => fetchImpl(`${url}?key=${encodeURIComponent(k)}`))
      .then((r) => (r.ok ? r.json() : null))
      .then((b) => {
        if (seq !== mine || mine <= (staleUpTo.get(k) ?? 0)) return;
        if (currentKey() === k && b && b.key === k && Number.isFinite(b.count)) onCount(b.count);
      })
      .catch(() => { /* 수 줄만 숨김 */ });
  };
  return {
    get my() { return my; },
    get pending() { return pending; },
    /** 서버 수에 반영된 내 별 열쇠 */
    get counted() { return counted; },
    /** 이 대상을 고른 사람 수 묻기(카드를 열 때) */
    ask,
    /** '내 별로 고르기' — 응답(성공·실패) 뒤 내 별로 저장, 서버가 받았을 때만 counted. 돌려주는 약속 = 서버 반영 여부 */
    pick(k) {
      if (!k || pending || my?.key === k) return Promise.resolve(false);
      const prev = counted; // 서버에 반영이 확인된 별만 prev로
      pending = true;
      failed = null;
      staleUpTo.set(k, seq); // 그 전에 보낸 이 대상의 GET 무효
      tell();
      return sendPick(k, prev).then((res) => {
        pending = false;
        staleUpTo.set(k, seq); // 고르는 중에 보낸 이 대상의 GET도 무효(옛 수일 수 있음) — 다른 대상 GET은 그대로
        my = { key: k, nick: null }; // 다른 별로 바꾸면 이름은 새로 붙임
        if (res.ok) counted = k;
        else failed = k;
        save();
        if (currentKey() === k) onCount(res.ok ? res.count : NaN);
        tell();
        return res.ok;
      });
    },
    /**
     * #295 내 별 그만두기(사람 11/23 23:3x, 계약 28절 key = null): 이 브라우저의 내 별·붙인 이름을 바로 지우고,
     * 서버에 반영됐던 별(counted)만 −1 요청. 요청이 실패하면 counted를 남겨 다음 고르기의 prev로 −1이 가게 함(수가 부풀지 않게)
     */
    cancel() {
      if (!my || pending) return Promise.resolve(false);
      const prev = counted;
      my = null;
      failed = null;
      save();
      tell();
      if (!prev) return Promise.resolve(true);
      pending = true;
      staleUpTo.set(prev, seq); // 그만두기 전에 보낸 그 별의 수 GET은 버림(−1 전 수일 수 있음)
      tell();
      return sendPick(null, prev).then((res) => {
        pending = false;
        staleUpTo.set(prev, seq);
        if (res.ok && counted === prev) counted = null; // 그사이 다른 별을 골랐으면 그대로
        save();
        tell();
        // #295 Codex 지적 2: 그만둔 별의 카드가 열려 있으면 고른 사람 수를 다시 물어 −1이 바로 보이게
        if (res.ok && currentKey() === prev) ask(prev);
        return res.ok;
      });
    },
    /** 내 별 이름 바꾸기(이 브라우저에만) */
    setNick(raw) {
      if (!my) return;
      my = { key: my.key, nick: cleanNick(raw) };
      save();
      tell();
    },
  };
}

/**
 * 카드 단추 하나(#312 ⑤, 사람 11/24 03시 "같은 버튼으로 한 번 더 누르면 취소"): 내 별이 아니면 '내 별로 고르기'(pick),
 * 지금 내 별이면 같은 단추가 '내 별 그만두기'(cancel, 계약 28절 key = null). 요청 대기 중에는 눌리지 않음
 */
export function pickButton({ mine, pending }) {
  if (mine) return { text: '내 별 그만두기', disabled: pending, action: 'cancel' };
  return { text: pending ? '고르는 중…' : '내 별로 고르기', disabled: pending, action: 'pick' };
}

export function mountMyStar({ storage = globalThis.localStorage, fetchImpl = (...a) => fetch(...a) } = {}) {
  const el = document.createElement('div');
  el.className = 'my-star';
  el.innerHTML = '<svg class="size" width="200" height="52" aria-hidden="true"></svg><p class="size-note"></p>'
    + '<p class="count"></p><button type="button" class="pick"></button><p class="pick-note" hidden></p>'
    + `<label class="nick" hidden>내가 붙인 이름(나에게만 보임) <input type="text" maxlength="${NICK_MAX}" /></label>`;
  const svg = el.querySelector('svg');
  const sizeNote = el.querySelector('.size-note');
  const countEl = el.querySelector('.count');
  const pickBtn = el.querySelector('.pick');
  const pickNote = el.querySelector('.pick-note');
  const nickLabel = el.querySelector('.nick');
  const nickInput = nickLabel.querySelector('input');
  let key = null;
  let asked = null; // 수를 물어본 열쇠(카드를 열 때 한 번)
  const listeners = new Set();

  const showCount = (n) => {
    countEl.hidden = !Number.isFinite(n);
    if (Number.isFinite(n)) countEl.textContent = n > 0 ? `이 별을 고른 사람 ${n.toLocaleString('ko-KR')}명` : '아직 아무도 고르지 않은 별';
  };
  let lastMy;
  let failedKey = null; // 마지막 고르기가 실패한 열쇠(그 카드에만 안내)
  const paint = () => {
    const my = state.my;
    const mine = !!my && my.key === key;
    const b = pickButton({ mine, pending: state.pending });
    pickBtn.textContent = b.text;
    pickBtn.disabled = b.disabled;
    pickBtn.dataset.action = b.action;
    pickNote.hidden = failedKey !== key;
    pickNote.textContent = '내 별로 골랐어요 — 고른 사람 수에는 지금 넣지 못했어요';
    nickLabel.hidden = !mine;
    if (mine && document.activeElement !== nickInput) nickInput.value = my.nick ?? '';
  };
  const state = createMyStarState({
    fetchImpl, url: MY_STAR_URL, storage, currentKey: () => key, onCount: showCount,
    onState: ({ my, failed }) => {
      failedKey = failed;
      paint();
      if (my !== lastMy) { lastMy = my; listeners.forEach((f) => f(my)); }
    },
  });
  lastMy = state.my;
  // 한 단추: 지금 내 별이면 그만두기, 아니면 고르기(#312 ⑤)
  pickBtn.addEventListener('click', () => { if (pickBtn.dataset.action === 'cancel') state.cancel(); else state.pick(key); });
  nickInput.addEventListener('input', () => {
    if (!state.my || state.my.key !== key) return;
    state.setNick(nickInput.value);
  });
  // 입력 중 F·WASD 같은 단축키가 장면으로 가지 않게
  nickInput.addEventListener('keydown', (e) => e.stopPropagation());

  return {
    el,
    /** 카드에 보일 대상. sizeSun = 별 지름(해 = 1, 모르면 null), color = 별 색('#rrggbb') */
    show(k, { sizeSun = null, color = null } = {}) {
      if (k !== key) {
        key = k;
        svg.replaceChildren();
        sizeNote.textContent = '';
        if (sizeSun != null) {
          const r = compareRadii(sizeSun);
          const circle = (cx, rr, fill, label) => {
            const c = document.createElementNS(SVG_NS, 'circle');
            c.setAttribute('cx', cx); c.setAttribute('cy', 26); c.setAttribute('r', rr.toFixed(2)); c.setAttribute('fill', fill);
            const t = document.createElementNS(SVG_NS, 'text');
            t.setAttribute('x', cx + 26); t.setAttribute('y', 30); t.setAttribute('fill', '#cbb89a'); t.setAttribute('font-size', '10');
            t.textContent = label;
            svg.append(c, t);
          };
          circle(26, r.sun, tempColor(5772), '해');
          circle(110, r.star, color ?? '#ffffff', '이 별');
          sizeNote.textContent = '크기 비교 그림(연출 — 지름 비율만, 어림)';
        }
        svg.hidden = sizeSun == null;
        if (asked !== k) { asked = k; state.ask(k); }
      }
      paint();
    },
    /** 지금 내 별 { key, nick } | null */
    get my() { return state.my; },
    onChange(f) { listeners.add(f); },
  };
}
