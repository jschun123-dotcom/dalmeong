// 관측소 페이지(#85, 결정 017 Q53 ①): 힐링 공간 밖 한 페이지. 과제 필수 3(재학습·게이트)·4(승격)·5(롤백)를 눈으로.
// 자료: api `GET /observatory`(contracts-1A 15절). `?fake=1`이면 같은 형식의 가짜 자료(화면에 표시).
import { drawChart } from './chart.js';
import { BLOCK_MS, EVENT_TEXT, OUTCOME_TEXT, gateLine, kst, meanAbsError, parseObservatory } from './data.js';
import { fakeObservatory } from './fake.js';
import { OBSERVATORY_URL } from '../api-path.js';

const $ = (id) => document.getElementById(id);
const FAKE = new URLSearchParams(location.search).has('fake');

function cell(tr, text, cls) {
  const td = document.createElement('td');
  if (cls) td.className = cls;
  td.textContent = text;
  tr.appendChild(td);
  return td;
}

function linkCell(tr, url) {
  const td = cell(tr, '');
  if (url) {
    const a = document.createElement('a');
    a.href = url; a.target = '_blank'; a.rel = 'noopener';
    a.textContent = '실행 기록';
    td.appendChild(a);
  }
}

function failed(sectionId, reason) {
  const box = $(sectionId);
  box.classList.add('unavailable');
  box.querySelector('.fail').textContent = `기록을 받지 못함 (${reason})`;
}

function renderModel(model, retrains) {
  if (!model.ok) return failed('model', model.reason);
  const m = model.value;
  $('model-version').textContent = m.version === 'none' ? '모델 준비 중' : m.version;
  $('model-since').textContent = m.since ? `${kst(m.since)} KST부터` : '';
  if (!retrains.ok) { $('retrain-last').textContent = '재학습 기록을 받지 못함'; return; }
  const last = retrains.value[0];
  if (!last) { $('retrain-last').textContent = '아직 재학습 기록 없음'; return; }
  $('retrain-last').textContent = `${kst(last.at)} KST · ${OUTCOME_TEXT[last.outcome]}`;
  // 게이트: 마지막으로 게이트를 돌린 재학습
  const gated = retrains.value.find((r) => r.gate);
  $('gate-when').textContent = gated ? `${kst(gated.at)} KST 재학습` : '';
  const ul = $('gate-checks');
  ul.replaceChildren();
  if (!gated) { $('gate-summary').textContent = '아직 게이트를 돌린 기록 없음'; return; }
  $('gate-summary').textContent = gated.gate.pass ? '합격' : '불합격 — 기존 모델 유지';
  $('gate-summary').className = gated.gate.pass ? 'pass' : 'fail-text';
  for (const c of gated.gate.checks) {
    const li = document.createElement('li');
    li.className = c.pass ? 'pass' : 'fail-text';
    const mark = document.createElement('span');
    mark.className = 'mark';
    mark.textContent = c.pass ? '✓' : '✗';
    mark.setAttribute('aria-label', c.pass ? '통과' : '불합격');
    li.append(mark, ` ${c.id} `);
    const why = document.createElement('span');
    why.className = 'why';
    why.textContent = c.reason;
    li.appendChild(why);
    ul.appendChild(li);
  }
}

function renderSeries(series) {
  if (!series.ok) return failed('chart', series.reason);
  const s = series.value;
  drawChart($('chart-svg'), $('chart-tip'), s);
  $('chart-range').textContent = `${kst(s.from)} ~ ${kst(s.to)} KST · 3시간 블록`;
  const { n, mae } = meanAbsError(s.blocks);
  $('chart-mae').textContent = mae === null ? '아직 비교할 블록 없음' : `평균 차이 ${mae.toFixed(2)} (블록 ${n}개)`;
  const tb = $('series-table');
  tb.replaceChildren();
  for (const b of [...s.blocks].reverse()) {
    const tr = document.createElement('tr');
    cell(tr, `${kst(b.t)}~${kst(b.t + BLOCK_MS).split(' ')[1]}`);
    cell(tr, b.forecast === null ? '—' : b.forecast.toFixed(2), 'num');
    cell(tr, b.actual === null ? '—' : b.actual.toFixed(2), 'num');
    cell(tr, b.status === null ? '' : b.status === 'definitive' ? '확정' : '잠정');
    tb.appendChild(tr);
  }
}

function renderRetrains(retrains) {
  if (!retrains.ok) return failed('retrains', retrains.reason);
  const tb = $('retrain-table');
  tb.replaceChildren();
  if (retrains.value.length === 0) $('retrains').querySelector('.empty').hidden = false;
  for (const r of retrains.value) {
    const tr = document.createElement('tr');
    cell(tr, kst(r.at));
    cell(tr, OUTCOME_TEXT[r.outcome], r.outcome === 'promotable' ? 'pass' : r.outcome === 'gate_failed' || r.outcome === 'parity_failed' || r.outcome === 'error' ? 'fail-text' : '');
    cell(tr, r.gate ? gateLine(r) : '—', 'why');
    linkCell(tr, r.runUrl);
    tb.appendChild(tr);
  }
}

function renderEvents(events) {
  if (!events.ok) return failed('events', events.reason);
  const tb = $('event-table');
  tb.replaceChildren();
  if (events.value.length === 0) $('events').querySelector('.empty').hidden = false;
  for (const e of events.value) {
    const tr = document.createElement('tr');
    cell(tr, kst(e.at));
    cell(tr, EVENT_TEXT[e.kind] + (e.ok ? '' : ' 실패'), e.ok ? '' : 'fail-text');
    cell(tr, `${e.from} → ${e.to}`, 'ver');
    cell(tr, e.reason, 'why');
    linkCell(tr, e.runUrl);
    tb.appendChild(tr);
  }
}

async function load() {
  if (FAKE) return fakeObservatory();
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const r = await fetch(OBSERVATORY_URL, { signal: ctrl.signal, cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    // api가 아직 없으면 정적 서버가 HTML을 돌려준다 → JSON이 아니면 "api 응답 없음"
    if (!(r.headers.get('content-type') || '').includes('application/json')) throw new Error('api 응답이 JSON이 아님');
    return await r.json();
  } catch (e) {
    throw new Error(e.name === 'AbortError' ? '8초 안에 응답 없음' : e instanceof SyntaxError ? 'api 응답 형식 오류' : e.message);
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  $('fake-note').hidden = !FAKE;
  let json;
  try {
    json = await load();
  } catch (e) {
    $('load-fail').hidden = false;
    $('load-fail-reason').textContent = String(e.message || e);
    for (const id of ['model', 'chart', 'retrains', 'events']) failed(id, 'api 응답 없음');
    return;
  }
  const d = parseObservatory(json);
  $('now').textContent = d.ok ? `${kst(d.now)} KST 기준` : '';
  renderModel(d.model, d.retrains);
  renderSeries(d.series);
  renderRetrains(d.retrains);
  renderEvents(d.events);
}

main();
