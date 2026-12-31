// 측정 모드 (#99 ①, 사람 방향 11/20 "먼저 덜어내고 필요한 곳에 집중"): 주소에 ?bench=1.
// 아바타 여럿이 있는 장면에서 기능을 하나씩 끄고(기본 꺼진 것은 켜고) 프레임 시간을 재어, 기능별 비용 표를 화면·콘솔에 낸다.
// 사람이 이 PC에서 한 번(약 2분) 돌리면 '무엇을 덜어낼지' 정할 근거가 나온다. 결정은 사람이 한다.
// - 프레임 작업 시간 = 그리기 + GPU가 끝날 때까지(1픽셀 읽기로 기다림). 상한(30fps)·화면 주사에 가려지지 않는 값
// - 비용 = 같은 시점(3인칭/1인칭) 기준과의 차이. 기본 켜진 기능은 "끄면 줄어든 만큼", 기본 꺼진 기능은 "켜면 늘어난 만큼"
// 아래 순수 함수(계획·요약·표)는 테스트가 있고, startBench는 브라우저와 잇기만 한다.

export const BENCH = {
  warmSec: 8, // 처음: 사진·별·텍스처가 올라오고 셰이더가 컴파일될 때까지 버림
  settleSec: 2.5, // 바꾼 직후: 페이드·큐브 갱신·셰이더 컴파일이 섞이지 않게 버림
  measureSec: 3.5,
  maxCrowd: 30,
  defaultCrowd: 14, // 방 정원 15명 = 나 + 14명
};

/** 주소 → { on, crowd }. ?bench=1이면 측정, ?crowd=N(0~30)은 측정 없이 아바타만(눈으로 fps 확인). 측정 모드 기본 14명 */
export function benchFromQuery(search) {
  const q = new URLSearchParams(search ?? '');
  const on = q.get('bench') === '1';
  const raw = q.get('crowd');
  let crowd = on ? BENCH.defaultCrowd : 0;
  if (raw !== null && raw.trim() !== '') {
    const n = Number(raw);
    if (Number.isInteger(n) && n >= 0 && n <= BENCH.maxCrowd) crowd = n;
  }
  return { on, crowd };
}

/**
 * 측정 순서. toggles: [{ name, view: 'third'|'first', initial: bool }] (initial = 시작할 때 켜져 있었나)
 * 시점마다: 기준 → 그 시점의 기능 하나씩 뒤집기. 마지막에 3인칭 기준을 한 번 더(흔들림 확인).
 * 각 단계: { kind: 'warm'|'base'|'flip', view, toggle?, start, measureFrom, end } (초, 측정 시작 기준)
 */
export function benchPlan(toggles, cfg = BENCH) {
  const steps = [];
  let t = 0;
  const add = (s, settle = cfg.settleSec) => {
    steps.push({ ...s, start: t, measureFrom: t + settle, end: t + settle + cfg.measureSec });
    t += settle + cfg.measureSec;
  };
  steps.push({ kind: 'warm', view: 'third', start: 0, measureFrom: cfg.warmSec, end: cfg.warmSec });
  t = cfg.warmSec;
  for (const view of ['third', 'first']) {
    const mine = toggles.filter((x) => (x.view ?? 'third') === view);
    if (view === 'first' && mine.length === 0) continue;
    add({ kind: 'base', view });
    for (const toggle of mine) add({ kind: 'flip', view, toggle });
  }
  add({ kind: 'base', view: 'third' });
  return steps;
}

/** 지금 시각(초)의 단계 번호. 끝났으면 -1 */
export function stepAt(steps, t) {
  for (let i = 0; i < steps.length; i++) if (t < steps[i].end) return i;
  return -1;
}

/** 값 묶음 → { n, median, p95 } (ms, 소수 둘째 자리) */
export function summarize(values) {
  if (!values.length) return { n: 0, median: NaN, p95: NaN };
  const s = [...values].sort((a, b) => a - b);
  const at = (p) => s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
  const r = (v) => Math.round(v * 100) / 100;
  return { n: s.length, median: r(at(50)), p95: r(at(95)) };
}

/**
 * 결과 → 표의 줄. results: [{ step, work: ms[], intervals: ms[] }]
 * 기준 = 같은 시점 기준 단계들 중앙값의 평균. cost(ms) = 기능이 쓰는 시간(+면 그 기능이 무거움)
 */
export function costRows(results) {
  const baseOf = {};
  for (const view of ['third', 'first']) {
    const meds = results.filter((r) => r.step.kind === 'base' && r.step.view === view).map((r) => summarize(r.work).median);
    if (meds.length) baseOf[view] = meds.reduce((a, b) => a + b, 0) / meds.length;
  }
  const fps = (iv) => {
    const m = summarize(iv).median;
    return Number.isFinite(m) && m > 0 ? Math.round(10000 / m) / 10 : NaN;
  };
  const rows = [];
  for (const r of results) {
    if (r.step.kind === 'warm') continue;
    const w = summarize(r.work);
    const base = baseOf[r.step.view];
    const row = { view: r.step.view, work: w.median, p95: w.p95, fps: fps(r.intervals), n: w.n };
    if (r.step.kind === 'base') rows.push({ ...row, name: `기준(${r.step.view === 'first' ? '1인칭' : '3인칭'}, 모두 기본값)`, change: '—', cost: 0 });
    else {
      const { name, initial } = r.step.toggle;
      const cost = initial ? base - w.median : w.median - base;
      rows.push({ ...row, name, change: initial ? '끔' : '켬', cost: Math.round(cost * 100) / 100 });
    }
  }
  return { rows, base: baseOf };
}

/** 표 → 마크다운(PR 댓글에 그대로). env: { gpu, size, dpr, crowd, when } */
export function toMarkdown({ rows, base }, env = {}) {
  const f = (v) => (Number.isFinite(v) ? v.toFixed(2) : '—');
  const lines = [
    `### 측정 모드 결과 (#99) — ${env.when ?? ''}`,
    `- GPU: ${env.gpu ?? '모름'} · 화면 ${env.size ?? '?'} · 픽셀 비율 ${env.dpr ?? '?'} · 다른 아바타 ${env.crowd ?? '?'}명 · 화질 ${env.preset ?? 'full'}`,
    `- 기준 프레임 작업 시간: 3인칭 ${f(base.third)} ms${base.first !== undefined ? ` · 1인칭 ${f(base.first)} ms` : ''} (30fps = 33.3 ms 안)`,
    '- 비용 = 그 기능이 쓰는 시간(기본 켜짐은 끄고 줄어든 만큼, 기본 꺼짐은 켜고 늘어난 만큼). 0.3 ms 안쪽은 측정 흔들림',
    '',
    '| 기능 | 바꿈 | 작업 ms(중앙) | p95 | 비용 ms | 간격 fps |',
    '|---|---|---:|---:|---:|---:|',
    ...rows.map((r) => `| ${r.name} | ${r.change} | ${f(r.work)} | ${f(r.p95)} | ${r.change === '—' ? '—' : f(r.cost)} | ${f(r.fps)} |`),
  ];
  return lines.join('\n');
}

/**
 * 브라우저에서 돌리기. toggles: [{ name, view, isOn(), set(on) }], setView(mode): 시점 바꾸기,
 * loop: frame-loop(측정 동안 상한 60), gl: WebGL 문맥(1픽셀 읽기로 GPU 끝 기다림). wrap(draw)을 그리기 고리에 끼운다.
 */
export function startBench({ toggles, setView, loop, gl, onProgress = () => {}, onDone = () => {}, now = () => performance.now(), cfg = BENCH }) {
  // initial(시작 때 켜져 있었나)은 준비가 끝난 순간에 다시 읽는다 — 별·구름 겹처럼 늦게 올라오는 것이 있어서
  const list = toggles.map((t) => ({ ...t, initial: !!t.isOn() }));
  let captured = false;
  const steps = benchPlan(list, cfg);
  const results = steps.map((step) => ({ step, work: [], intervals: [] }));
  const px = new Uint8Array(4);
  let t0 = null;
  let lastT = null;
  let cur = -2;
  let done = false;
  const prevCap = loop.stats().cap;
  loop.setCap(60);

  function enter(i) {
    const prev = steps[cur];
    if (prev?.kind === 'flip') prev.toggle.set(prev.toggle.initial); // 되돌림
    cur = i;
    if (i < 0) {
      done = true;
      setView('third');
      loop.setCap(prevCap);
      const table = costRows(results);
      onDone({ table, results });
      return;
    }
    const s = steps[i];
    if (!captured && s.kind !== 'warm') {
      captured = true;
      for (const t of list) t.initial = !!t.isOn();
    }
    setView(s.view);
    if (s.kind === 'flip') s.toggle.set(!s.toggle.initial);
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
        draw(dt, elapsed);
        if (done) return;
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); // GPU가 이 프레임을 끝낼 때까지 기다림
        const end = now();
        const s = steps[cur];
        if (s && t >= s.measureFrom) {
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
