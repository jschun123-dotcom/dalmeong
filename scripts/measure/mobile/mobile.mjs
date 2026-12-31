// #344 휴대폰 흉내 점검(조사용). 브라우저 하나, 시나리오는 차례로. 로컬 개발 서버에만 — 운영 서버에 돌리지 않는다.
// 사용: playwright-core를 설치한 저장소 밖 폴더로 복사한 뒤 node mobile.mjs <url> <outDir> <shotDir>
// 실행 방법·측정 구간: docs/research/mobile-check.md
import { chromium } from 'playwright-core';
import { writeFileSync, mkdirSync } from 'node:fs';

const [url = 'http://localhost:5344/', outDir = '.', shotDir = '.'] = process.argv.slice(2);
mkdirSync(shotDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const PHONE = { w: 390, h: 844, dpr: 3 }; // 흔한 휴대폰 세로 화면(CSS px)
const SCENARIOS = [
  { name: 'portrait-cpu1', ...PHONE, cpu: 1, shots: true },
  { name: 'portrait-cpu4', ...PHONE, cpu: 4, shots: false },
  { name: 'landscape-cpu4', w: 844, h: 390, dpr: 3, cpu: 4, shots: true },
];

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=user-gesture-required'],
});

async function fpsWindow(page, sec) {
  return page.evaluate(async (sec) => {
    const ts = [];
    const t0 = performance.now();
    await new Promise((res) => {
      const f = (t) => { ts.push(t); if (t - t0 < sec * 1000) requestAnimationFrame(f); else res(); };
      requestAnimationFrame(f);
    });
    const d = ts.slice(1).map((t, i) => t - ts[i]).sort((a, b) => a - b);
    const avg = d.reduce((a, b) => a + b, 0) / d.length;
    const p = (q) => d[Math.min(d.length - 1, Math.floor(q * d.length))];
    return { frames: d.length, fps: +(1000 / avg).toFixed(1), p50ms: +p(0.5).toFixed(1), p95ms: +p(0.95).toFixed(1), maxms: +d[d.length - 1].toFixed(1) };
  }, sec);
}

async function overflow(page) {
  return page.evaluate(() => {
    const W = innerWidth, H = innerHeight;
    const out = [];
    for (const el of document.querySelectorAll('body *')) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden' || el.closest('[hidden]')) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      if (r.right > W + 1 || r.left < -1 || r.bottom > H + 1) {
        if (el.id) out.push({ id: el.id, l: Math.round(r.left), r: Math.round(r.right), t: Math.round(r.top), b: Math.round(r.bottom) });
      }
    }
    return { scrollW: document.documentElement.scrollWidth, innerW: W, offscreenWithId: out.slice(0, 15) };
  });
}

async function tapTargets(page) {
  // 보이는 단추·입력의 크기: 손가락 기준(대략 44 CSS px)보다 작은 것
  return page.evaluate(() => {
    const small = [];
    for (const el of document.querySelectorAll('button, input, select, a, label')) {
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      if (r.width === 0 || cs.visibility === 'hidden' || el.closest('[hidden]')) continue;
      if (r.right < 0 || r.bottom < 0 || r.left > innerWidth || r.top > innerHeight) continue;
      if (Math.min(r.width, r.height) < 32) small.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${el.title ? '[' + el.title + ']' : ''} ${Math.round(r.width)}x${Math.round(r.height)}`);
    }
    return small.slice(0, 20);
  });
}

async function swipe(cdp, x0, y0, x1, y1, steps = 12) {
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / steps, y: y0 + ((y1 - y0) * i) / steps }] });
    await sleep(30);
  }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

const results = [];
for (const s of SCENARIOS) {
  const ctx = await browser.newContext({
    viewport: { width: s.w, height: s.h }, deviceScaleFactor: s.dpr, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36',
    locale: 'ko-KR',
  });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  await cdp.send('Performance.enable');
  if (s.cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: s.cpu });
  const errors = [];
  const failed = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + String(e.message).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text().slice(0, 200)); });
  page.on('requestfailed', (r) => failed.push(r.url().replace(url, '/').slice(0, 120)));
  page.on('response', (r) => { if (r.status() >= 400) failed.push(`${r.status()} ${r.url().replace(url, '/').slice(0, 120)}`); });

  const r = { name: s.name, viewport: `${s.w}x${s.h}@${s.dpr}`, cpu: s.cpu };
  const t0 = Date.now();
  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  r.loadMs = Date.now() - t0;
  await page.waitForSelector('#enter', { state: 'visible', timeout: 60000 });
  r.introVisibleMs = Date.now() - t0;
  r.gl = await page.evaluate(() => {
    const c = document.createElement('canvas').getContext('webgl2');
    const ext = c?.getExtension('WEBGL_debug_renderer_info');
    return ext ? c.getParameter(ext.UNMASKED_RENDERER_WEBGL) : (c ? 'webgl2 (no renderer info)' : 'no webgl2');
  });
  await sleep(1500);
  r.introOverflow = await overflow(page);
  if (s.shots) await page.screenshot({ path: `${shotDir}/${s.name}-1-intro.png`, scale: 'css' });

  // 입장 → 준비 감지: 탭을 보내기 직전부터 잼(입장 처리 중 탭 호출이 늦게 돌아올 수 있어 그 시간도 tapBlockMs로 따로)
  const tEnter = Date.now();
  await page.tap('#enter');
  r.tapBlockMs = Date.now() - tEnter;
  // 밝아질 때까지(ready gate) 기다림: stats().ready.waitSec가 생기거나 최대 25초
  let ready = null;
  for (let i = 0; i < 50; i++) {
    ready = await page.evaluate(() => window.__dalmeong?.stats?.().ready ?? null).catch(() => null);
    if (ready && ready.waitSec !== null) break;
    await sleep(500);
  }
  r.ready = ready; r.enterToReadyMs = Date.now() - tEnter;
  await sleep(4000);
  if (s.shots) await page.screenshot({ path: `${shotDir}/${s.name}-2-entered.png`, scale: 'css' });
  r.fpsIdle = await fpsWindow(page, 8);

  const before = await page.evaluate(() => { const x = window.__dalmeong.stats(); return { yaw: x.yawDeg, pitch: x.pitchDeg }; });
  const swipeStart = Date.now();
  const fpsDuring = fpsWindow(page, 3);
  await swipe(cdp, s.w * 0.7, s.h * 0.5, s.w * 0.3, s.h * 0.45);
  r.fpsSwipe = await fpsDuring;
  r.swipeMs = Date.now() - swipeStart;
  const after = await page.evaluate(() => { const x = window.__dalmeong.stats(); return { yaw: x.yawDeg, pitch: x.pitchDeg }; });
  r.lookChange = { dYaw: +(after.yaw - before.yaw).toFixed(1), dPitch: +(after.pitch - before.pitch).toFixed(1) };
  await sleep(1500);
  if (s.shots) await page.screenshot({ path: `${shotDir}/${s.name}-3-swiped.png`, scale: 'css' });

  // 대표 앱 fps·메모리: 페이지 확대 시험 전에(배율 1), 배율도 함께 저장 (검토 2/2)
  const st = await page.evaluate(() => { const x = window.__dalmeong.stats(); return { quality: x.quality, audio: x.audio, frame: x.frame, scale: visualViewport.scale }; });
  r.quality = st.quality; r.audio = st.audio; r.appFrame = st.frame; r.scaleAtMeasure = +st.scale.toFixed(2);
  const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
  r.mem = { jsHeapUsedMB: +(m.JSHeapUsedSize / 1048576).toFixed(0), jsHeapTotalMB: +(m.JSHeapTotalSize / 1048576).toFixed(0), nodes: m.Nodes };
  r.entered = { overflow: await overflow(page), smallTargets: await tapTargets(page) };

  // 두 손가락 벌리기(확대) — 앱이 받는지 fov로, 페이지가 확대되는지 visualViewport.scale로 확인. 이 뒤에는 성능을 재지 않음
  const fov0 = await page.evaluate(() => window.__dalmeong.stats().fov);
  const cx = s.w / 2, cy = s.h / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx - 20, y: cy, id: 1 }, { x: cx + 20, y: cy, id: 2 }] });
  for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx - 20 - i * 10, y: cy, id: 1 }, { x: cx + 20 + i * 10, y: cy, id: 2 }] }); await sleep(30); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(1500);
  const p1 = await page.evaluate(() => ({ fov: window.__dalmeong.stats().fov, scale: visualViewport.scale }));
  r.pinch = { fov0: +fov0.toFixed(2), fov1: +p1.fov.toFixed(2), scaleAfter: +p1.scale.toFixed(2) };
  if (s.shots) await page.screenshot({ path: `${shotDir}/${s.name}-4-pinched.png`, scale: 'css' });

  r.errors = [...new Set(errors)].slice(0, 25);
  r.failed = [...new Set(failed)].slice(0, 25);
  results.push(r);
  console.log(JSON.stringify({ name: r.name, ready: r.ready, enterToReadyMs: r.enterToReadyMs, tapBlockMs: r.tapBlockMs, appFrame: r.appFrame, scaleAtMeasure: r.scaleAtMeasure, fpsIdle: r.fpsIdle, fpsSwipe: r.fpsSwipe, look: r.lookChange, pinch: r.pinch, mem: r.mem }));
  await ctx.close();
}
await browser.close();
writeFileSync(`${outDir}/mobile-results.json`, JSON.stringify(results, null, 2));
console.log('done');
