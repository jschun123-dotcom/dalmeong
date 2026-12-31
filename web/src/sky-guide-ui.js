// 하늘 안내 화면 (#232 ①②): 천체 나침반 띠와 설정 안 '하늘 보기' 목록. 계산은 sky-compass.js·sky-goto.js(순수), 여기는 DOM만.
import { PLANET_KEYS } from './planets.js';

/** 나침반에 쓰는 짧은 이름(글자는 적게) */
export const COMPASS_NAMES = {
  sun: '해', earth: '지구', mercury: '수성', venus: '금성', mars: '화성', jupiter: '목성', saturn: '토성', uranus: '천왕성', neptune: '해왕성',
  m31: '안드로메다', m42: '오리온 성운', m45: '플레이아데스', m13: 'M13', lmc: '대마젤란', smc: '소마젤란',
};

/** 나침반 아이콘 종류(사람 11/23 #274 '아이콘 따로'): 해·지구·행성(행성마다 색점)·명소(별 모양 아닌 작은 마름모) */
export function markKind(key) {
  if (key === 'sun' || key === 'earth') return key;
  if (PLANET_KEYS.includes(key)) return `planet ${key}`;
  return 'mark';
}
/** 화면 위·아래 밖 표시 */
const VERT_SIGN = { up: ' ▲', down: ' ▼' };

const POOL_TICKS = 12;
const POOL_MARKS = 16;

/** 띠: 눈금·글자와 천체 점을 미리 만들어 두고 자리만 바꿈(매 프레임 DOM을 새로 만들지 않음) */
export function mountCompass(el) {
  const ticks = Array.from({ length: POOL_TICKS }, () => { const i = document.createElement('i'); i.append(document.createElement('b')); el.append(i); return i; });
  const marks = Array.from({ length: POOL_MARKS }, () => { const s = document.createElement('s'); el.append(s); return s; });
  let on = false;
  const pct = (x) => `${((x + 0.5) * 100).toFixed(2)}%`;
  return {
    /** shown = 보이나, layout = compassLayout() 결과(안 보이면 생략) */
    update(shown, layout) {
      if (shown !== on) { on = shown; el.classList.toggle('on', shown); }
      if (!shown || !layout) return;
      ticks.forEach((t, k) => {
        const d = layout.ticks[k];
        t.hidden = !d;
        if (!d) return;
        t.style.left = pct(d.x);
        t.className = d.major ? 'major' : '';
        t.firstChild.textContent = d.label ?? '';
      });
      marks.forEach((s, k) => {
        const m = layout.marks[k];
        s.hidden = !m;
        if (!m) return;
        s.style.left = pct(m.x);
        s.className = `${markKind(m.key)}${m.below ? ' below' : ''}`;
        const text = `${m.label}${VERT_SIGN[m.vert] ?? ''}`;
        if (s.textContent !== text) s.textContent = text;
      });
    },
  };
}

/**
 * 하늘 보기 목록: items = [{ key, name }]. onPick(key)는 사용자가 누를 때만. refresh(visible)로 지평선 아래를 흐리게(누를 수 없음).
 * #300(사람 11/23): 줄은 이름만 — '보임/지평선 아래' 같은 글은 빼고, 지평선 아래는 흐림(:disabled)과 마우스 올림 설명(title)으로만.
 * 방향·높이는 정보 카드를 펼쳤을 때만(sky-card.js tabWhere). 목록이 닫혀 있으면 고치지 않음
 */
export function mountSkyList(details, items, onPick) {
  const ul = details.querySelector('ul');
  const rows = items.map(({ key, name }) => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.type = 'button';
    b.append(name);
    b.addEventListener('click', () => onPick(key));
    li.append(b);
    ul.append(li);
    return { key, b, vis: null };
  });
  // #295 '내 별' 줄: 맨 위 한 줄(내 별이 없으면 없음). 누르면 다른 대상처럼 onPick
  let mine = null;
  return {
    get open() { return details.open; },
    /** item = { key, name } | null */
    setMine(item) {
      if ((mine?.key ?? null) === (item?.key ?? null) && mine?.name === item?.name) return;
      mine?.li.remove();
      mine = null;
      if (!item) return;
      const li = document.createElement('li');
      li.className = 'mine';
      const b = document.createElement('button');
      b.type = 'button';
      b.append(item.name);
      b.addEventListener('click', () => onPick(item.key));
      li.append(b);
      ul.prepend(li);
      mine = { key: item.key, name: item.name, li, b, vis: null };
    },
    refresh(visible) {
      if (!details.open) return;
      for (const r of mine ? [mine, ...rows] : rows) {
        const v = !!visible[r.key];
        if (v === r.vis) continue;
        r.vis = v;
        r.b.disabled = !v;
        r.b.title = v ? '' : '지평선 아래';
      }
    },
  };
}
