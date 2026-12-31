// 측정 모드 '투어'(#170 조사 ③, 사람 승인 11/22): 주소 ?bench=tour(전체, 5분 안) · ?bench=tour-quick(빠른, 약 2분).
// 사람 입력 없이 카메라·움직임을 정해진 대로 하며 구간마다 잰다 — 수정 전후를 같은 투어로 비교할 수 있게.
// 구간 = { quality: 'b'|'full'|'ultra'(TOUR_QUALITIES — 사람 11/23 #274: 측정용 a 대신 실제 고르는 낮음·중간, #281: 높음도), sea: 'calm'|'active'|'storm', crowd: 14|0, view: 'third'|'first', action, label }
// action: still 가만히 · walk 앞으로 걷기 · look360 한 바퀴 돌아보기 · sea/sky/ground 바다·하늘·땅 보기 ·
//         sunWide 해 쪽 넓게 · sunTele 해 망원·잠금 · earthTele 지구 망원 · play 놀기(점프·좌우·뒤로·앉기·표정·시점·둘레 돌기)
// 아래 순수 함수(계획·요약·표·환경 줄)는 시험이 있고, startTour는 브라우저와 잇기만 한다(움직임은 main.js의 act).
import { stepAt, summarize } from './bench.js';
import { QUALITY_NAMES } from './demo-preset.js';

export const TOUR = { warmSec: 8, switchSec: 4, settleSec: 1.5, measureSec: 3.5 };
/** 투어가 재는 화질: 낮음(b, 기본) → 중간(full, 예전 '원본') → 높음(ultra, #281). 측정용 a는 빼고 사람이 실제로 고르는 단계를 잼(#274) */
export const TOUR_QUALITIES = ['b', 'full', 'ultra'];
/** 5분 안에 들게 줄여 재는 화질(#281): 날씨마다 3인칭 가만히·1인칭 돌아보기 + 잔잔 때 주요 움직임만 */
const TOUR_SHORT = new Set(['ultra']);
export const TOUR_CROWD = 14; // 방 정원 15명 = 나 + 14명(측정 모드와 같음)

export const ACTION_LABEL = {
  still: '가만히', walk: '앞으로 걷기', look360: '360° 돌아보기', sea: '바다 보기', sky: '하늘 보기', ground: '땅 보기',
  sunWide: '해 보기(넓게)', sunTele: '해 망원·잠금', earthTele: '지구 망원', play: '놀기(점프·좌우·뒤로·앉기·표정·시점·둘레)',
};
export const SEA_LABEL = { calm: '잔잔', active: '활동', storm: '폭풍' };

/** ?bench=tour → 'full', ?bench=tour-quick → 'quick', 그 밖 null */
export function tourFromQuery(search) {
  try {
    const v = new URLSearchParams(search ?? '').get('bench');
    return v === 'tour' ? 'full' : v === 'tour-quick' ? 'quick' : null;
  } catch {
    return null;
  }
}

const seg = (quality, sea, view, action, crowd = TOUR_CROWD) => ({ quality, sea, view, action, crowd, label: ACTION_LABEL[action] });

/** 구간 목록(순서대로). 빠른 투어는 화질 b만, 전체 투어는 낮음·중간 모두 + 높음은 줄여서 */
export function tourSegments(mode) {
  const out = [];
  const extras = (q) => [
    seg(q, 'calm', 'third', 'walk'), seg(q, 'calm', 'third', 'sea'), seg(q, 'calm', 'third', 'sky'), seg(q, 'calm', 'third', 'ground'),
    seg(q, 'calm', 'third', 'sunWide'), seg(q, 'calm', 'third', 'sunTele'), seg(q, 'calm', 'third', 'play'),
    seg(q, 'calm', 'first', 'walk'), seg(q, 'calm', 'first', 'earthTele'),
    seg(q, 'calm', 'third', 'still', 0), // 다른 사람 0명과 비교
  ];
  if (mode === 'quick') {
    out.push(seg('b', 'calm', 'third', 'still'), seg('b', 'calm', 'third', 'look360'), seg('b', 'calm', 'third', 'earthTele'), seg('b', 'calm', 'first', 'look360'));
    out.push(...extras('b'));
    out.push(seg('b', 'active', 'third', 'still'), seg('b', 'storm', 'third', 'still'), seg('b', 'storm', 'third', 'look360'));
    return out;
  }
  for (const q of TOUR_QUALITIES) {
    if (TOUR_SHORT.has(q)) {
      for (const sea of ['calm', 'active', 'storm']) out.push(seg(q, sea, 'third', 'still'), seg(q, sea, 'first', 'look360'));
      out.push(seg(q, 'calm', 'third', 'look360'), seg(q, 'calm', 'third', 'earthTele'), seg(q, 'calm', 'third', 'walk'),
        seg(q, 'calm', 'third', 'sunTele'), seg(q, 'calm', 'third', 'play'), seg(q, 'calm', 'third', 'still', 0));
      continue;
    }
    for (const sea of ['calm', 'active', 'storm']) {
      out.push(seg(q, sea, 'third', 'still'), seg(q, sea, 'third', 'look360'), seg(q, sea, 'first', 'look360'), seg(q, sea, 'third', 'earthTele'));
    }
    out.push(...extras(q));
  }
  return out;
}

/**
 * 시간표. 처음 warmSec(사진·셰이더 올리기), 화질이 바뀌는 곳마다 switchSec(바꿔치기 페이드)를 재지 않고 둠.
 * 각 단계: { kind: 'warm'|'switch'|'seg', seg?, start, measureFrom, end } (초)
 */
export function tourPlan(mode, cfg = TOUR) {
  const steps = [{ kind: 'warm', start: 0, measureFrom: cfg.warmSec, end: cfg.warmSec, seg: null }];
  let t = cfg.warmSec;
  let q = null;
  for (const s of tourSegments(mode)) {
    if (q !== null && s.quality !== q) {
      steps.push({ kind: 'switch', seg: s, start: t, measureFrom: t + cfg.switchSec, end: t + cfg.switchSec });
      t += cfg.switchSec;
    }
    q = s.quality;
    steps.push({ kind: 'seg', seg: s, start: t, measureFrom: t + cfg.settleSec, end: t + cfg.settleSec + cfg.measureSec });
    t += cfg.settleSec + cfg.measureSec;
  }
  return steps;
}

/** 결과 → 표의 줄(재지 않은 단계는 뺌). results: [{ step, work: ms[], intervals: ms[] }] */
export function tourRows(results) {
  const rows = [];
  for (const r of results) {
    if (r.step.kind !== 'seg') continue;
    const iv = summarize(r.intervals);
    const w = summarize(r.work);
    const s = r.step.seg;
    rows.push({
      quality: s.quality, sea: s.sea, view: s.view, crowd: s.crowd, label: s.label,
      fps: Number.isFinite(iv.median) && iv.median > 0 ? Math.round(10000 / iv.median) / 10 : NaN,
      p50: iv.median, p95: iv.p95, work: w.median, n: iv.n,
    });
  }
  return rows;
}

/** 환경 한 줄(맨 앞). env: { size, dpr, cap, charging, gpu, memMB, preset, hudShadow, when } */
export function envLine(env = {}) {
  const ch = env.charging === true ? '충전 중' : env.charging === false ? '배터리' : '충전 모름';
  const mem = Number.isFinite(env.memMB) ? `${env.memMB} MB` : '모름';
  return `화면 ${env.size ?? '?'} · 픽셀 비율 ${env.dpr ?? '?'} · 상한 ${env.cap ?? '?'} · ${ch} · 그래픽 ${env.gpu ?? '모름'} · JS 메모리 ${mem} · 화살표 그림자 ${env.hudShadow ?? '?'}`;
}

/** 표 → 마크다운. 화질별로 묶고, 그 안에서 우주 날씨 → 시점 순 */
export function tourMarkdown(rows, env = {}, mode = 'full') {
  const f = (v) => (Number.isFinite(v) ? v.toFixed(1) : '—');
  const view = (v) => (v === 'first' ? '1인칭' : '3인칭');
  const seaOrder = { calm: 0, active: 1, storm: 2 };
  const out = [`### 측정 투어(${mode === 'quick' ? '빠른' : '전체'}) — ${env.when ?? ''}`, `- ${envLine(env)}`, '- fps·간격 = 프레임 간격(상한 60으로 잼), 작업 = 그리기 + GPU 끝날 때까지(ms, 중앙값)'];
  for (const q of TOUR_QUALITIES) {
    const mine = rows.filter((r) => r.quality === q);
    if (!mine.length) continue;
    mine.sort((x, y) => seaOrder[x.sea] - seaOrder[y.sea] || (x.view === y.view ? 0 : x.view === 'third' ? -1 : 1));
    out.push('', `#### 화질 ${QUALITY_NAMES[q] ?? q} (${q})`, '| 우주 날씨 | 시점 | 구간 | 다른 사람 | fps | 간격 p50 | 간격 p95 | 작업 ms |', '|---|---|---|---:|---:|---:|---:|---:|');
    for (const r of mine) out.push(`| ${SEA_LABEL[r.sea]} | ${view(r.view)} | ${r.label} | ${r.crowd} | ${f(r.fps)} | ${f(r.p50)} | ${f(r.p95)} | ${f(r.work)} |`);
  }
  return out.join('\n');
}

/**
 * 브라우저에서 돌리기. setup(seg) = 구간 시작 때(화질·우주 날씨·다른 사람·시점·시선 초기화), act(seg, tSeg, dt) = 매 프레임 움직임,
 * loop = frame-loop(투어 동안 상한 60), gl = WebGL 문맥(1픽셀 읽기로 GPU 끝 기다림). wrap(draw)을 그리기 고리에 끼운다.
 */
export function startTour({ mode, setup, act, finish = () => {}, loop, gl, onProgress = () => {}, onDone = () => {}, now = () => performance.now(), cfg = TOUR }) {
  const steps = tourPlan(mode, cfg);
  const results = steps.map((step) => ({ step, work: [], intervals: [] }));
  const px = new Uint8Array(4);
  let t0 = null;
  let lastT = null;
  let cur = -2;
  let done = false;
  const prevCap = loop.stats().cap;
  loop.setCap(60);
  function enter(i) {
    cur = i;
    if (i < 0) {
      done = true;
      loop.setCap(prevCap);
      finish();
      onDone({ rows: tourRows(results), results });
      return;
    }
    const s = steps[i];
    if (s.seg) setup(s.seg, s.kind);
    onProgress({ index: i, total: steps.length, step: s, remainSec: steps[steps.length - 1].end - s.start });
  }
  return {
    wrap(draw) {
      return (dt, elapsed) => {
        if (done) return draw(dt, elapsed);
        const start = now();
        if (t0 === null) t0 = start;
        const t = (start - t0) / 1000;
        const i = stepAt(steps, t);
        if (i !== cur) enter(i);
        if (done) return draw(dt, elapsed);
        const s = steps[cur];
        if (s.kind === 'seg') act(s.seg, t - s.start, dt);
        draw(dt, elapsed);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        const end = now();
        if (s.kind === 'seg' && t >= s.measureFrom) {
          results[cur].work.push(end - start);
          if (lastT !== null) results[cur].intervals.push(start - lastT);
        }
        lastT = start;
      };
    },
    get done() { return done; },
    steps,
  };
}
