// #356 넓게 볼 때 은하수 4096판 vs 8192판 화면 비교(헤드리스). 로컬 개발 서버에만.
// 사용(playwright-core·pngjs를 설치한 저장소 밖 폴더로 복사한 뒤):
//   node galaxy-wide.mjs shot <url> <out.png> <face>   입장 → 은하수 면이 <face>가 될 때까지 → 지구 쪽 넓게 → 입장 25초 뒤 캡처 2장(<out>, <out>-b)
//   node galaxy-wide.mjs diff <a.png> <b.png>          하늘 영역(위 막대·지구·사람·땅·글자 제외)만 화소 차이
// 8192판 화면은 망원 없이 굽는 옛 순서(main)를 같은 절차로 띄워 얻는다. 하늘 회전은 ?speed=2로 거의 멈춤.
import { readFileSync } from 'node:fs';

const [cmd, ...rest] = process.argv.slice(2);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 1280×720 기준 하늘만: 위 막대 아래 ~ 지평선 위, 지구·사람 상자 제외
const SKY = [
  [0, 70, 1280, 200],
  [0, 200, 470, 420],
  [810, 200, 1280, 420],
];

if (cmd === 'shot') {
  const { chromium } = await import('playwright-core');
  const [base, outPng, face] = rest;
  const url = `${base}${base.includes('?') ? '&' : '?'}speed=2`;
  const browser = await chromium.launch({
    channel: 'chrome',
    headless: true,
    args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=user-gesture-required'],
  });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    await page.goto(url, { waitUntil: 'load', timeout: 120000 });
    await page.waitForSelector('#enter', { state: 'visible', timeout: 60000 });
    await page.click('#enter');
    const tEnter = Date.now();
    await page.waitForFunction(
      (f) => { const s = window.__dalmeong?.stats?.(); return s && s.milkyWay.face === f && !s.quality.swapping.sky; },
      Number(face),
      { timeout: 90000, polling: 250 },
    );
    await page.evaluate(() => window.__dalmeong.aim('earth', 0));
    await sleep(Math.max(0, 25000 - (Date.now() - tEnter)));
    const s = await page.evaluate(() => { const x = window.__dalmeong.stats(); return { milkyWay: x.milkyWay, fov: x.fov, yaw: x.yawDeg, pitch: x.pitchDeg }; });
    await page.screenshot({ path: outPng });
    await sleep(2000);
    await page.screenshot({ path: outPng.replace(/\.png$/, '-b.png') });
    console.log(JSON.stringify({ outPng, ...s }));
  } finally {
    await browser.close();
  }
} else if (cmd === 'diff') {
  // 두 번 연 화면은 지구를 겨눈 방향이 0.1~0.4° 다를 수 있음(지구가 움직임) → 하늘은 거의 평행 이동이므로
  // 가로 ±12·세로 ±4 화소 안에서 가장 잘 맞는 이동을 찾은 뒤 차이를 잰다
  const { PNG } = await import('pngjs');
  const [a, b] = rest.map((p) => PNG.sync.read(readFileSync(p)));
  const M = 12;
  const measure = (dx, dy, step) => {
    let sum = 0, big = 0, n = 0;
    for (const [x0, y0, x1, y1] of SKY) {
      for (let y = Math.max(y0, M); y < Math.min(y1, a.height - M); y += step) {
        for (let x = Math.max(x0, M); x < Math.min(x1, a.width - M); x += step) {
          const i = (y * a.width + x) * 4;
          const j = ((y + dy) * b.width + (x + dx)) * 4;
          let d = 0;
          for (let c = 0; c < 3; c++) d = Math.max(d, Math.abs(a.data[i + c] - b.data[j + c]));
          sum += d; n++;
          if (d > 8) big++;
        }
      }
    }
    return { meanAbs: +(sum / n).toFixed(3), over8Pct: +((100 * big) / n).toFixed(3), pixels: n };
  };
  let best = null;
  for (let dy = -4; dy <= 4; dy++) {
    for (let dx = -M; dx <= M; dx++) {
      const r = measure(dx, dy, 2);
      if (!best || r.meanAbs < best.r.meanAbs) best = { dx, dy, r };
    }
  }
  const r = measure(best.dx, best.dy, 1);
  console.log(JSON.stringify({ a: rest[0].replace(/^.*[\\/]/, ''), b: rest[1].replace(/^.*[\\/]/, ''), shift: [best.dx, best.dy], ...r }));
} else {
  console.error('사용: shot <url> <out.png> <face> | diff <a.png> <b.png>');
  process.exit(2);
}
