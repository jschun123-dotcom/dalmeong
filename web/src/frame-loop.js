// 그리기 루프 (Q43, #32): 상한 fps로 일정하게 그리기 + 탭이 안 보이면 쉬기 + 측정.
// 규칙(언제 그릴지·통계)은 frame-pacing.js의 순수 함수, 여기는 브라우저와 잇기만 한다.
import { FRAME, clampDt, frameIntervalMs, normalizeCap, paceFrame, percentile, resumeLevel, summarizeIntervals } from './frame-pacing.js';

/**
 * @param {{ renderer: { setAnimationLoop(fn|null): void }, draw(dtSec: number, elapsedSec: number): void,
 *           cap?: number, doc?: Document, now?: () => number }} opt
 */
export function createFrameLoop({ renderer, draw, cap = FRAME.defaultCap, doc = document, now = () => performance.now() }) {
  let capFps = normalizeCap(cap);
  let intervalMs = frameIntervalMs(capFps);
  let lastPaceMs = null; // 상한 계산용 기준 시각
  let lastDrawMs = null; // 실제로 그린 시각(dt·측정용)
  let elapsedSec = 0; // 장면 시간: 쉬는 동안은 흐르지 않음(돌아와도 숨 흔들림·오로라가 튀지 않음)
  let resumedAtMs = null;
  let paused = false;
  const intervals = [];
  const works = [];
  const listeners = new Set();

  const push = (arr, v) => {
    arr.push(v);
    if (arr.length > FRAME.sampleSize) arr.shift();
  };

  function tick(timeMs) {
    const t = timeMs ?? now();
    const pace = paceFrame(t, lastPaceMs, intervalMs);
    lastPaceMs = pace.nextLastMs;
    if (!pace.draw) return;
    // 처음·돌아온 직후는 dt 0에서 시작 → 그 뒤부터 이어서 움직임
    const dt = lastDrawMs == null ? 0 : clampDt((t - lastDrawMs) / 1000);
    if (lastDrawMs != null) push(intervals, t - lastDrawMs);
    lastDrawMs = t;
    elapsedSec += dt;
    const start = now();
    draw(dt, elapsedSec);
    push(works, now() - start);
  }

  function pause() {
    if (paused) return;
    paused = true;
    renderer.setAnimationLoop(null);
    listeners.forEach((fn) => fn({ paused: true }));
  }
  function resume() {
    if (!paused) return;
    paused = false;
    lastPaceMs = null;
    lastDrawMs = null;
    intervals.length = 0; // 쉬던 시간이 측정에 섞이지 않게
    resumedAtMs = now();
    renderer.setAnimationLoop(tick);
    listeners.forEach((fn) => fn({ paused: false }));
  }
  const onVisibility = () => (doc.hidden ? pause() : resume());
  doc.addEventListener('visibilitychange', onVisibility);
  renderer.setAnimationLoop(tick);
  if (doc.hidden) pause();

  return {
    setCap(next) {
      capFps = normalizeCap(next);
      intervalMs = frameIntervalMs(capFps);
      lastPaceMs = null;
      intervals.length = 0;
    },
    /** 쉬기·재개 알림(소리 처리가 생기면 여기서 멈추고, resumeLevel()로 천천히 키운다). */
    onPauseChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    /** 돌아온 뒤 0→1(FRAME.resumeSec 동안). 쉬는 중이면 0. */
    resumeLevel: () => (paused ? 0 : resumedAtMs == null ? 1 : resumeLevel((now() - resumedAtMs) / 1000)),
    stats() {
      const { fps, frameMsP95 } = summarizeIntervals(intervals);
      return { cap: capFps, paused, fps, frameMsP95, workMsP95: percentile(works, 95) };
    },
    dispose() {
      doc.removeEventListener('visibilitychange', onVisibility);
      renderer.setAnimationLoop(null);
    },
  };
}

/** 구석의 작은 프레임 표시. 1초에 한 번만 글자를 바꾼다(표시 자체가 부담이 되지 않게). */
export function createFrameMeter(el, loop) {
  let timer = null;
  const render = () => {
    const s = loop.stats();
    el.textContent = s.fps == null ? `— fps` : `${Math.round(s.fps)} fps · p95 ${s.frameMsP95.toFixed(1)} ms`;
  };
  return {
    setVisible(on) {
      el.hidden = !on;
      clearInterval(timer);
      timer = on ? setInterval(render, 1000) : null;
      if (on) render();
    },
  };
}
