// #344 2차: 시선 끌기 양(늦게 따라오는 것 감안), 설정·망원 단추, 두 손가락 벌리기 → 페이지 확대 여부
// 사용: mobile.mjs와 같은 폴더에서 node mobile2.mjs <url> <shotDir> (docs/research/mobile-check.md 참고)
import { chromium } from 'playwright-core';
const [url = 'http://localhost:5344/', shotDir = './shots'] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, isMobile: true, hasTouch: true, locale: 'ko-KR' });
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
const out = {};
const tapAt = async (x, y) => { await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(60); await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] }); };
const center = (sel) => page.evaluate((sel) => { const e = document.querySelector(sel); if (!e) return null; const r = e.getBoundingClientRect(); const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return { x: r.left + r.width / 2, y: r.top + r.height / 2, topEl: top ? (top.id || top.tagName) : null }; }, sel);
const vv = () => page.evaluate(() => ({ scale: +visualViewport.scale.toFixed(2), scrollY: Math.round(scrollY) }));
const yaw = () => page.evaluate(() => { const s = window.__dalmeong.stats(); return { yaw: +s.yawDeg.toFixed(1), pitch: +s.pitchDeg.toFixed(1), fov: +s.fov.toFixed(1) }; });

await page.goto(url, { waitUntil: 'load' });
await page.waitForSelector('#enter', { state: 'visible', timeout: 60000 });
const e = await center('#enter'); await tapAt(e.x, e.y);
await sleep(12000);
out.y0 = await yaw();
// 화면 폭의 40%(156px)를 오른쪽→왼쪽으로 끌기
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 273, y: 420 }] });
for (let i = 1; i <= 12; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 273 - 13 * i, y: 420 }] }); await sleep(30); }
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await sleep(2500);
out.y1 = await yaw(); out.vvAfterSwipe = await vv();

// 버튼 목록(아래 줄) 제목
out.bottomButtons = await page.evaluate(() => [...document.querySelectorAll('button')].filter((b) => { const r = b.getBoundingClientRect(); return r.width > 0 && r.top > innerHeight - 140; }).map((b) => `${b.id || '-'}|${b.title || b.getAttribute('aria-label') || b.textContent.trim().slice(0, 12)}`));

// 설정 단추
const s = await center('#settings-toggle'); out.settingsBtn = s;
await tapAt(s.x, s.y); await sleep(1200);
out.settings = await page.evaluate(() => { const e = document.getElementById('settings'); const b = e.getBoundingClientRect(); return { hidden: e.hidden, cls: e.className, top: Math.round(b.top), bottom: Math.round(b.bottom), w: Math.round(b.width), scrollH: e.scrollHeight, clientH: e.clientHeight, innerH: innerHeight }; });
await page.screenshot({ path: `${shotDir}/portrait-settings.png`, scale: 'css' });
await tapAt(s.x, s.y); await sleep(800);

// 망원 단추(🔭로 보이는 것)
const tele = await page.evaluate(() => { const b = [...document.querySelectorAll('button')].find((b) => /망원|scope|🔭/.test((b.title || '') + (b.getAttribute('aria-label') || '') + b.textContent + b.id)); if (!b) return null; const r = b.getBoundingClientRect(); return { id: b.id, label: b.title || b.getAttribute('aria-label'), x: r.left + r.width / 2, y: r.top + r.height / 2 }; });
out.teleBtn = tele;
if (tele) { const f0 = await yaw(); await tapAt(tele.x, tele.y); await sleep(2500); out.tele = { before: f0, after: await yaw() }; await page.screenshot({ path: `${shotDir}/portrait-tele.png`, scale: 'css' }); }

// 두 손가락 벌리기
const cx = 195, cy = 420;
out.vvBeforePinch = await vv(); const fp0 = await yaw();
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx - 20, y: cy, id: 1 }, { x: cx + 20, y: cy, id: 2 }] });
for (let i = 1; i <= 10; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx - 20 - i * 10, y: cy, id: 1 }, { x: cx + 20 + i * 10, y: cy, id: 2 }] }); await sleep(30); }
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await sleep(1500);
out.pinch = { before: fp0, after: await yaw(), vv: await vv() };
console.log(JSON.stringify(out, null, 1));
await browser.close();
