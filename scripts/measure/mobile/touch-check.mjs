// #346 휴대폰 터치 기본 확인(완료 기준): 세로 휴대폰 흉내에서 키 안내·'설정' 탭·두 손가락 뒤 페이지 배율·시야, PC(마우스) 화면 캡처·fps.
// 로컬 개발 서버에만 — 운영 서버에 돌리지 않는다. 사용: mobile.mjs와 같은 폴더(playwright-core 설치)에서
//   node touch-check.mjs <url> <outJson> <shotDir> <이름표(before|after)>
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const [url = 'http://localhost:5344/', outJson = 'touch-check.json', shotDir = '.', tag = 'run'] = process.argv.slice(2);
mkdirSync(shotDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const out = { tag, url };

async function enter(page, tap) {
  await page.goto(url, { waitUntil: 'load' });
  await page.waitForSelector('#enter', { state: 'visible', timeout: 60000 });
  await tap('#enter');
  for (let i = 0; i < 50; i++) {
    const r = await page.evaluate(() => window.__dalmeong?.stats?.().ready ?? null).catch(() => null);
    if (r && r.waitSec !== null) break;
    await sleep(500);
  }
  await sleep(3000);
}
const hintState = (page) => page.evaluate(() => { const e = document.getElementById('hint'); const cs = getComputedStyle(e); return { display: cs.display, opacity: +cs.opacity, text: e.textContent }; });
const view = (page) => page.evaluate(() => { const s = window.__dalmeong.stats(); return { fov: +s.fov.toFixed(2), view: document.body.dataset.view ?? null, scale: +visualViewport.scale.toFixed(2) }; });

// ── 휴대폰 세로(390×844@3, 터치) ──
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'ko-KR' });
  const page = await ctx.newPage();
  const cdp = await ctx.newCDPSession(page);
  const tapAt = async (x, y) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(60); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
  const center = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); const r = e.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: Math.round(r.width), h: Math.round(r.height), topEl: top ? (top.id || top.tagName) : null }; }, sel);
  await enter(page, async (sel) => { const c = await center(sel); await tapAt(c.x, c.y); });
  out.phone = { hint: await hintState(page) };
  const sBtn = await center('#settings-toggle');
  const skyBtn = await center('#sky-list-open');
  out.phone.settingsBtn = sBtn; out.phone.skyListBtn = skyBtn;
  await tapAt(sBtn.x, sBtn.y); await sleep(1200);
  out.phone.settings = await page.evaluate(() => { const e = document.getElementById('settings'); const r = e.getBoundingClientRect(); return { hidden: e.hidden, top: Math.round(r.top), bottom: Math.round(r.bottom) }; });
  out.phone.skyListOpenedInstead = await page.evaluate(() => { const e = document.getElementById('sky-list'); return e ? !e.hidden : null; });
  await page.screenshot({ path: `${shotDir}/${tag}-phone-settings.png`, scale: 'css' });
  await tapAt(sBtn.x, sBtn.y); await sleep(800); // 닫기
  // 두 손가락: 100px → 300px로 벌림(가운데)
  const v0 = await view(page);
  const cx = 195, cy = 460;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx - 50, y: cy, id: 1 }, { x: cx + 50, y: cy, id: 2 }] });
  for (let i = 1; i <= 20; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx - 50 - i * 5, y: cy, id: 1 }, { x: cx + 50 + i * 5, y: cy, id: 2 }] }); await sleep(30); }
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await sleep(3000);
  out.phone.pinch = { before: v0, after: await view(page) };
  await page.screenshot({ path: `${shotDir}/${tag}-phone-pinched.png`, scale: 'css' });
  await ctx.close();
}

// ── PC(1280×720, 마우스) ──
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1, locale: 'ko-KR' });
  const page = await ctx.newPage();
  await enter(page, (sel) => page.click(sel));
  out.pc = { hint: await hintState(page), settingsBtn: await page.evaluate(() => { const r = document.getElementById('settings-toggle').getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; }), skyListBtn: await page.evaluate(() => { const r = document.getElementById('sky-list-open').getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; }) };
  await sleep(4000);
  out.pc.frame = await page.evaluate(() => window.__dalmeong.stats().frame);
  await page.screenshot({ path: `${shotDir}/${tag}-pc.png` });
  await ctx.close();
}
await browser.close();
writeFileSync(outJson, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out));
