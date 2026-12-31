// #370 망원 하늘 HiPS 시험판 점검(헤드리스). 브라우저 하나, 로컬 빌드 미리보기(vite preview)에만 — 운영 서버에 돌리지 않는다.
// 사용: playwright-core·pngjs를 설치한 저장소 밖 폴더로 복사한 뒤 node hips-check.mjs <url> <shotDir> [대상=m31]
// 하는 일: ?hips 없이 한 번, ?hips=1로 한 번 같은 순서 — 입장 → 넓게 캡처 → 대상 쪽 망원 ×400 → ×190 → ×50(배율 = 넓게 볼 때 시야 ÷ 시야, 목표 ±3 %) → 다시 넓게.
// 검증(어기면 종료 코드 1): ?hips 없을 때 거울 서버 요청 0회 · 넓게 볼 때까지(망원 전) 두 경우의 요청 목록이 같음 ·
// ?hips=1 망원 ×190·×50에서 타일이 보임(shown > 0)·×400은 사진이 옅어져 걷힘(#390 Q182) · 두 실행의 시야가 목표 ±3 % 안이고 서로 5 % 안(같은 배율끼리 비교) · 다시 넓게 보면 걷힘(shown = 0) · 대기 시간 초과 없음.
// 측정(참고값, 헤드리스): 단계·화면당 타일 수·받은 양·요청 수·fps·p95 프레임 시간.
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';

const [base = 'http://localhost:4173/', shotDir = '.', target = 'm31'] = process.argv.slice(2);
mkdirSync(shotDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const MIRROR = /skies\.esac\.esa\.int|casda\.csiro\.au|irsa\.ipac\.caltech\.edu|stpubdata\.s3|healpix\.ias\.u-psud\.fr|alasky/;

const browser = await chromium.launch({
  channel: 'chrome',
  headless: true,
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=user-gesture-required'],
});
const out = { base, target, fails: [] };
const check = (ok, msg) => { if (!ok) out.fails.push(msg); };

async function run(mode) {
  const url = `${base}${base.includes('?') ? '&' : '?'}speed=2${mode === 'on' ? '&hips=1' : ''}`;
  const r = { url, phases: {} };
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const reqs = []; // { path, mirror, phase }
  let phase = 'enter';
  const mirrorBytes = { n: 0, bytes: 0 };
  page.on('request', (q) => { const u = new URL(q.url()); reqs.push({ path: `${u.host}${u.pathname}`, mirror: MIRROR.test(u.host), phase }); });
  page.on('response', async (q) => {
    if (!MIRROR.test(q.url())) return;
    const len = Number(q.headers()['content-length'] || 0);
    mirrorBytes.n += 1;
    mirrorBytes.bytes += len;
  });
  const stats = () => page.evaluate(() => { const s = window.__dalmeong.stats(); return { fov: +s.fov.toFixed(3), milkyWay: s.milkyWay, swapping: s.quality.swapping.sky, frame: s.frame, hips: s.hips }; });
  const waitFor = async (what, cond, ms) => {
    const end = Date.now() + ms;
    for (;;) {
      const s = await stats();
      if (cond(s)) return s;
      if (Date.now() > end) throw new Error(`[${mode}] 시간 초과(${ms} ms): ${what} — 마지막 ${JSON.stringify({ fov: s.fov, hips: s.hips })}`);
      await sleep(250);
    }
  };
  // 시야가 멈출 때까지(0.4초 사이 0.3 % 안으로 두 번) — 휠 뒤 시야는 천천히 따라감(zoomTau)
  const settled = async () => {
    let prev = (await stats()).fov, calm = 0;
    for (let i = 0; i < 40 && calm < 2; i++) {
      await sleep(400);
      const f = (await stats()).fov;
      calm = Math.abs(f - prev) <= prev * 0.003 ? calm + 1 : 0;
      prev = f;
    }
    return prev;
  };
  // 대상 쪽 최대 망원(aim 8000)에서 시작해 휠을 풀고 당기며 목표 시야 ±TOL 안으로(상·하한 모두, 넘치면 걸음을 반으로)
  const TOL = 0.03;
  const zoomTo = async (fovDeg) => {
    const aim = (px) => page.evaluate(([k, p]) => window.__dalmeong.aim(k, p), [target, px]);
    if (!(await aim(8000))) throw new Error(`[${mode}] 대상 ${target}을 겨눌 수 없음`);
    let step = 120, dir = 0;
    for (let i = 0; i < 30; i++) {
      const f = await settled();
      if (f >= fovDeg * (1 - TOL) && f <= fovDeg * (1 + TOL)) return f;
      const want = f < fovDeg ? -1 : 1; // 좁으면 풀기(−), 넓으면 당기기(+)
      if (dir && want !== dir) step = Math.max(4, step / 2);
      dir = want;
      await aim(want * step);
    }
    throw new Error(`[${mode}] 시야 ${fovDeg}° ±${TOL * 100}%로 못 맞춤(지금 ${(await stats()).fov}°)`);
  };
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 120000 });
    await page.waitForSelector('#enter', { state: 'visible', timeout: 60000 });
    await page.click('#enter');
    await waitFor('입장 뒤 은하수 면 1024', (s) => s.milkyWay.face >= 1024 && !s.swapping, 40000);
    await sleep(3000);
    r.wideRequests = reqs.filter((x) => x.phase === 'enter').map((x) => x.path);
    const baseFov = await settled(); // 넓게 볼 때 세로 시야 = 배율 1
    await page.screenshot({ path: `${shotDir}/${mode}-1-wide.png` });
    for (const [name, zoom] of [['x400', 400], ['x190', 190], ['x50', 50]]) {
      const fov = baseFov / zoom;
      phase = name;
      await zoomTo(fov);
      // 시점이 멈추고 타일이 다 올 때까지(켰을 때), 그다음 5초 프레임 재기
      // #390 Q182: ×400(fadeZoomTo 넘음)은 사진이 옅어져 원하는 타일이 없음 → 걷힐 때까지만
      if (mode === 'on' && name === 'x400') await waitFor(`${name} 사진 옅어짐`, (s) => s.hips && s.hips.want === 0 && s.hips.shown === 0, 30000);
      else if (mode === 'on') await waitFor(`${name} 타일`, (s) => s.hips && s.hips.want > 0 && s.hips.loading === 0 && s.hips.wantFull >= s.hips.want && s.hips.photo >= 1, 30000);
      await sleep(5000);
      const s = await stats();
      r.phases[name] = { targetFov: +fov.toFixed(4), fov: s.fov, zoom: +(baseFov / s.fov).toFixed(1), fps: s.frame.fps && +s.frame.fps.toFixed(1), frameMsP95: s.frame.frameMsP95 && +s.frame.frameMsP95.toFixed(1), hips: s.hips };
      await page.screenshot({ path: `${shotDir}/${mode}-2-${name}.png` });
    }
    phase = 'wideAgain';
    await page.evaluate((k) => window.__dalmeong.aim(k, -40000), target);
    await sleep(4000); // 망원을 풀고 1.5초 걷기 + 여유
    const s = await stats();
    r.phases.wideAgain = { fov: s.fov, hips: s.hips };
    r.mirrorRequests = reqs.filter((x) => x.mirror).length;
    r.mirrorResponses = mirrorBytes;
  } catch (e) {
    out.fails.push(String(e?.message || e));
  } finally {
    await page.close();
  }
  return r;
}

try {
  out.off = await run('off');
  out.on = await run('on');
  check(out.off.mirrorRequests === 0, `?hips 없이 거울 요청 ${out.off.mirrorRequests}회(0회여야 함)`);
  const a = [...(out.off.wideRequests ?? [])].sort(), b = [...(out.on.wideRequests ?? [])].sort();
  out.wideRequestDiff = { onlyOff: a.filter((x) => !b.includes(x)), onlyOn: b.filter((x) => !a.includes(x)) };
  // ?hips=1은 hips-sky 조각 파일 하나만 더 받아야 함
  check(out.wideRequestDiff.onlyOff.length === 0, `?hips=1에서 빠진 요청: ${out.wideRequestDiff.onlyOff.join(', ')}`);
  check(out.wideRequestDiff.onlyOn.every((x) => /hips-sky/.test(x)), `?hips=1에서 더 받은 요청: ${out.wideRequestDiff.onlyOn.join(', ')}`);
  for (const name of ['x400', 'x190', 'x50']) {
    const a = out.off.phases?.[name], b = out.on.phases?.[name];
    if (name === 'x400') check(b?.hips?.shown === 0 && b?.hips?.zoomFade === 0, `?hips=1 x400에서 사진이 옅어지지 않음(shown ${b?.hips?.shown}, zoomFade ${b?.hips?.zoomFade})`); // #390 Q182
    else check((b?.hips?.shown ?? 0) > 0, `?hips=1 ${name}에서 타일이 안 보임`);
    // 같은 배율끼리 비교하려고: 두 실행 모두 목표 ±3 % 안, 서로 5 % 안
    for (const [m, p] of [['off', a], ['on', b]]) check(p && Math.abs(p.fov / p.targetFov - 1) <= 0.03 + 1e-9, `[${m}] ${name} 시야 ${p?.fov}°가 목표 ${p?.targetFov}° ±3 % 밖`);
    check(a && b && Math.abs(b.fov / a.fov - 1) <= 0.05, `${name} 두 실행 시야가 다름(${a?.fov}° / ${b?.fov}°)`);
  }
  check(out.on.phases?.wideAgain?.hips?.shown === 0, `다시 넓게 본 뒤 타일 ${out.on.phases?.wideAgain?.hips?.shown}장(0장이어야 함)`);
} finally {
  await browser.close();
}
writeFileSync(`${shotDir}/hips-check.json`, JSON.stringify(out, null, 2));
console.log(JSON.stringify({ ...out, off: { ...out.off, wideRequests: out.off?.wideRequests?.length }, on: { ...out.on, wideRequests: out.on?.wideRequests?.length } }, null, 2));
if (out.fails.length) {
  console.error(`실패 ${out.fails.length}건:\n- ${out.fails.join('\n- ')}`);
  process.exit(1);
}
console.log('통과: ?hips 없이 거울 요청 0회·넓게 볼 때 요청 같음 · ?hips=1 망원에서 타일 보임·넓게 보면 걷힘');
