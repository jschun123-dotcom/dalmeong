// #356 은하수 8192 망원 때 받기 점검(헤드리스). 브라우저 하나, 로컬 개발 서버에만 — 운영 서버에 돌리지 않는다.
// 사용: playwright-core·pngjs를 설치한 저장소 밖 폴더로 복사한 뒤 node galaxy-swap.mjs <url> <shotDir>
// 하는 일: 입장 → 같은 방향(지구)·넓게 캡처 2장(4096판) → 망원으로 당김 → 8192판으로 바뀔 때까지 → 다시 넓게 → 캡처 2장(8192판).
// 넓게 볼 때 4096판과 8192판의 차이를, 같은 판 2장 사이 흔들림(파도·반짝임)과 비교한다. ?speed=2로 하늘 회전을 거의 멈춤.
// 검증(어기면 종료 코드 1, 결과 json에 fails): 대기 시간 초과 없음 · 확대 전 8192 요청 0회 · 확대 전 면 2048 아님 ·
// 확대 뒤 면 2048로 교체 · 끝까지 8192 요청 정확히 1회(다시 넓게 봐도 다시 받지 않음).
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';
import { mkdirSync, writeFileSync } from 'node:fs';

const [base = 'http://localhost:5356/', shotDir = '.'] = process.argv.slice(2);
const url = `${base}${base.includes('?') ? '&' : '?'}speed=2`;
mkdirSync(shotDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=user-gesture-required'],
});
const out = { url, fails: [] };
const check = (ok, msg) => { if (!ok) out.fails.push(msg); };
const BIG = /milkyway_2020_gal_8192\.jpg/;
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const sky = []; // 은하수 파일 응답(받은 때·크기)
  const t0 = Date.now();
  let bigAsked = 0; // 8192 요청 수(응답 전에 셈 — 받다 끊겨도 요청은 요청)
  page.on('request', (r) => { if (BIG.test(r.url())) bigAsked++; });
  page.on('response', async (r) => {
    if (!/milkyway_2020_gal_\d+\.jpg/.test(r.url())) return;
    const len = Number(r.headers()['content-length'] || 0) || (await r.body().catch(() => Buffer.alloc(0))).length;
    sky.push({ file: r.url().replace(/^.*\//, ''), status: r.status(), bytes: len, atMs: Date.now() - t0 });
  });
  const stats = () => page.evaluate(() => { const s = window.__dalmeong.stats(); return { milkyWay: s.milkyWay, fov: +s.fov.toFixed(2), swapping: s.quality.swapping.sky }; });
  // 시간 초과는 실패: 기다린 것(what)과 마지막 상태를 남기고 멈춤
  const waitFor = async (what, cond, ms) => {
    const end = Date.now() + ms;
    for (;;) {
      const s = await stats();
      if (cond(s)) return s;
      if (Date.now() > end) throw new Error(`시간 초과(${ms} ms): ${what} — 마지막 ${JSON.stringify(s)}`);
      await sleep(250);
    }
  };
  const shot = async (name) => {
    const buf = await page.screenshot({ path: `${shotDir}/${name}.png` });
    return PNG.sync.read(buf);
  };

  await page.goto(url, { waitUntil: 'load', timeout: 120000 });
  await page.waitForSelector('#enter', { state: 'visible', timeout: 60000 });
  await page.click('#enter');
  await page.waitForFunction(() => window.__dalmeong?.stats?.().ready?.waitSec != null, null, { timeout: 60000 }).catch(() => {});
  out.afterEnter = await waitFor('입장 뒤 은하수 면 1024', (s) => s.milkyWay.face >= 1024 && !s.swapping, 30000);
  await page.evaluate(() => window.__dalmeong.aim('earth', 0)); // 넓게, 지구 쪽
  await sleep(5000);
  out.wide = await stats();
  out.skyBeforeZoom = sky.map((x) => x.file);
  out.bigAskedBeforeZoom = bigAsked;
  check(bigAsked === 0, `확대 전 8192 요청 ${bigAsked}회(0회여야 함)`);
  check(out.wide.milkyWay.face !== 2048, `확대 전 면 ${out.wide.milkyWay.face}(2048이 아니어야 함)`);
  const w1 = await shot('1-wide-4096-a');
  await sleep(2000);
  const w2 = await shot('2-wide-4096-b');

  const tZoom = Date.now();
  await page.evaluate(() => window.__dalmeong.aim('earth', 8000)); // 망원으로 당김
  const tele = await waitFor('확대 뒤 면 2048 교체', (s) => s.milkyWay.face === 2048, 60000);
  out.tele = { ...tele, swapAfterZoomMs: Date.now() - tZoom };
  await waitFor('교체 크로스페이드 끝', (s) => !s.swapping, 10000); // 1.5초 크로스페이드 끝
  await sleep(1000);
  await shot('3-tele-8192');

  await page.evaluate(() => window.__dalmeong.aim('earth', -40000)); // 다시 넓게
  out.wideAgain = await waitFor('다시 넓게', (s) => Math.abs(s.fov - out.wide.fov) < 0.01, 15000);
  await sleep(5000);
  const w3 = await shot('4-wide-8192-a');
  await sleep(2000);
  const w4 = await shot('5-wide-8192-b');

  // 화소 차이: 평균 절대 차(0~255)와 8 넘게 다른 화소 비율
  const diff = (a, b) => {
    let sum = 0, big = 0;
    const n = a.width * a.height;
    for (let i = 0; i < n; i++) {
      let d = 0;
      for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(a.data[i * 4 + c] - b.data[i * 4 + c]));
      sum += d;
      if (d > 8) big++;
    }
    return { meanAbs: +(sum / n).toFixed(3), over8Pct: +((100 * big) / n).toFixed(3) };
  };
  out.diff = {
    same4096: diff(w1, w2), // 흔들림(같은 판)
    same8192: diff(w3, w4), // 흔들림(같은 판)
    wide4096vs8192: diff(w2, w3), // 판 차이 + 흔들림
  };
  out.sky = sky;
  out.bigAsked = bigAsked;
  check(bigAsked === 1, `8192 요청 ${bigAsked}회(확대 뒤 정확히 1회여야 함)`);
  check(out.wideAgain.milkyWay.face === 2048, `다시 넓게 본 뒤 면 ${out.wideAgain.milkyWay.face}(2048 유지여야 함)`);
} catch (e) {
  out.fails.push(String(e?.message || e));
} finally {
  await browser.close();
}
writeFileSync(`${shotDir}/galaxy-swap.json`, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
if (out.fails.length) {
  console.error(`실패 ${out.fails.length}건:\n- ${out.fails.join('\n- ')}`);
  process.exit(1);
}
console.log('통과: 확대 전 8192 요청 0회 · 확대 뒤 1회 · 면 2048 교체');
