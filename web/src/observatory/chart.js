// 예보·실제 Kp 겹친 선 그래프(SVG, 라이브러리 없음). 축 하나(Kp 0~9), 값 없는 블록은 선을 끊는다.
// 마우스를 올리면 세로선과 그 블록의 두 값(KST)을 보인다.
import { BLOCK_MS, kst } from './data.js';

const NS = 'http://www.w3.org/2000/svg';
const W = 760, H = 280;
const M = { l: 34, r: 14, t: 14, b: 30 };
const PW = W - M.l - M.r, PH = H - M.t - M.b;

function el(name, attrs = {}, parent) {
  const e = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  if (parent) parent.appendChild(e);
  return e;
}

/** 값 배열 → 끊어진 구간마다 하나씩의 path d (null에서 끊음). 시험 가능하게 순수 함수. */
export function segments(points) {
  const out = [];
  let cur = [];
  for (const p of points) {
    if (p.y === null) { if (cur.length) out.push(cur); cur = []; continue; }
    cur.push(p);
  }
  if (cur.length) out.push(cur);
  return out.map((seg) => seg.map((p, i) => `${i ? 'L' : 'M'}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(''));
}

export function drawChart(svg, tip, series) {
  svg.replaceChildren();
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  const { from, to, blocks } = series;
  // 각 블록은 구간 가운데에 점을 찍는다
  const x = (t) => M.l + ((t + BLOCK_MS / 2 - from) / (to - from)) * PW;
  const y = (kp) => M.t + (1 - kp / 9) * PH;

  const grid = el('g', { class: 'grid' }, svg);
  for (const kp of [0, 3, 6, 9]) {
    el('line', { x1: M.l, x2: W - M.r, y1: y(kp), y2: y(kp) }, grid);
    el('text', { x: M.l - 8, y: y(kp) + 4, 'text-anchor': 'end' }, grid).textContent = kp;
  }
  // 폭풍 기준(Kp 5, G1)
  el('line', { class: 'storm', x1: M.l, x2: W - M.r, y1: y(5), y2: y(5) }, svg);
  el('text', { class: 'storm-label', x: W - M.r, y: y(5) - 5, 'text-anchor': 'end' }, svg).textContent = '폭풍 기준 5';
  // 날짜 눈금: KST 자정마다
  const KST = 9 * 3600 * 1000, DAY = 24 * 3600 * 1000;
  for (let d = Math.ceil((from + KST) / DAY) * DAY - KST; d <= to; d += DAY) {
    const xx = M.l + ((d - from) / (to - from)) * PW;
    el('line', { x1: xx, x2: xx, y1: M.t, y2: M.t + PH }, grid);
    el('text', { x: xx, y: H - 10, 'text-anchor': 'middle' }, grid).textContent = kst(d).split(' ')[0];
  }

  const pts = (key) => blocks.map((b) => ({ x: x(b.t), y: b[key] === null ? null : y(b[key]) }));
  for (const [key, cls] of [['actual', 'line-actual'], ['forecast', 'line-forecast']]) {
    for (const d of segments(pts(key))) el('path', { class: cls, d }, svg);
    // 앞뒤가 비어 혼자 남은 점은 선으로 안 보이므로 점으로
    blocks.forEach((b, i) => {
      const lone = b[key] !== null && (blocks[i - 1]?.[key] ?? null) === null && (blocks[i + 1]?.[key] ?? null) === null;
      if (lone) el('circle', { class: `dot ${cls}`, cx: x(b.t), cy: y(b[key]), r: 3 }, svg);
    });
  }

  // 마우스: 가장 가까운 블록
  const cross = el('line', { class: 'cross', y1: M.t, y2: M.t + PH, visibility: 'hidden' }, svg);
  const mA = el('circle', { class: 'marker marker-actual', r: 4, visibility: 'hidden' }, svg);
  const mF = el('circle', { class: 'marker marker-forecast', r: 4, visibility: 'hidden' }, svg);
  const hit = el('rect', { x: M.l, y: M.t, width: PW, height: PH, fill: 'transparent' }, svg);
  const fmt = (v) => (v === null ? '없음' : v.toFixed(2));
  const hide = () => { for (const e of [cross, mA, mF]) e.setAttribute('visibility', 'hidden'); tip.hidden = true; };
  hit.addEventListener('pointerleave', hide);
  hit.addEventListener('pointermove', (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    const i = Math.max(0, Math.min(blocks.length - 1, Math.floor(((px - M.l) / PW) * blocks.length)));
    const b = blocks[i];
    const xx = x(b.t);
    cross.setAttribute('x1', xx); cross.setAttribute('x2', xx); cross.setAttribute('visibility', 'visible');
    for (const [m, v] of [[mA, b.actual], [mF, b.forecast]]) {
      m.setAttribute('visibility', v === null ? 'hidden' : 'visible');
      if (v !== null) { m.setAttribute('cx', xx); m.setAttribute('cy', y(v)); }
    }
    tip.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'tip-head';
    head.textContent = `${kst(b.t)}~${kst(b.t + BLOCK_MS).split(' ')[1]} KST`;
    const rowA = document.createElement('div');
    rowA.innerHTML = `<span class="sw sw-actual"></span>실제 <b></b>`;
    rowA.querySelector('b').textContent = fmt(b.actual) + (b.status && b.status !== 'definitive' ? ' (잠정)' : '');
    const rowF = document.createElement('div');
    rowF.innerHTML = `<span class="sw sw-forecast"></span>예보 <b></b>`;
    rowF.querySelector('b').textContent = fmt(b.forecast);
    tip.append(head, rowA, rowF);
    tip.hidden = false;
    const left = (xx / W) * r.width;
    tip.style.left = `${Math.min(r.width - 150, Math.max(0, left + 12))}px`;
    tip.style.top = `${(M.t / H) * r.height}px`;
  });
}
