// #391 사진 속 별 묻기 점검(헤드리스). 로컬 빌드 미리보기(vite preview)에만 — 운영 서버에 돌리지 않는다.
// 사용: playwright-core·pngjs를 설치한 저장소 밖 폴더로 복사한 뒤 node photo-star-check.mjs <url> <shotDir> [hip번호=32349] [최소 대조 수=3]
// 하는 일: ?hips 없이 한 번, ?hips=1로 한 번 — 입장 → 그린 별(hip) 쪽 망원 약 ×100 → 끌어서 그린 별을 가운데에서 비킴(잠글 대상 없음)
// → (켰을 때) 사진이 다 오면 화면에서 밝은 얼룩(사진 속 별)을 찾아 차례로 누름 → 카드 글을 읽고 같은 번호를 목록에 따로 물어 대조.
// 검증(어기면 종료 코드 1): ?hips 없을 때 VizieR 요청 0회 · ?hips=1에서 누른 수만큼만 요청(같은 자리 다시 누르면 0회 더) ·
// 카드의 번호·G등급·거리(pc)가 목록 원본(번호로 따로 물은 값)과 같음 · 성공 조회('ok')와 원본 대조(목록에서 번호를 찾음)가 각각 최소 대조 수 이상
// (모두 실패·없음이면 대조를 못 했으니 실패 — #391 검토 2 지적 3).
// 가공 DSS가 든 캡처는 shotDir(저장소 밖 또는 incoming/)에만.
import { chromium } from 'playwright-core';
import { mkdirSync, writeFileSync } from 'node:fs';
import { PNG } from 'pngjs';

const [base = 'http://localhost:4173/', shotDir = '.', hip = '32349', minArg = '3'] = process.argv.slice(2);
const MIN_OK = Math.max(1, Number(minArg) || 3);
mkdirSync(shotDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const VIZIER = /vizier\./;
const out = { base, hip, fails: [] };
const check = (ok, msg) => { if (!ok) out.fails.push(msg); };

const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=user-gesture-required'] });

/** 화면 캡처에서 사진 속 별(둘레보다 도드라진 지역 최대) — 가장자리·글자 띠·밝은 별 번짐(둘레가 밝음)은 뺌, 서로 30px 넘게, 도드라진 순 */
function blobs(buf, w, h) {
  const png = PNG.sync.read(buf);
  const L = (x, y) => { const i = (y * png.width + x) * 4; return 0.2126 * png.data[i] + 0.7152 * png.data[i + 1] + 0.0722 * png.data[i + 2]; };
  const found = [];
  for (let y = 120; y < h - 140; y += 2) {
    for (let x = 120; x < w - 120; x += 2) {
      const v = L(x, y);
      if (v < 60) continue;
      let peak = true;
      for (let dy = -6; dy <= 6 && peak; dy += 2) for (let dx = -6; dx <= 6; dx += 2) if ((dx || dy) && L(x + dx, y + dy) > v) { peak = false; break; }
      if (!peak) continue;
      let ring = 0, n = 0;
      for (let a = 0; a < 16; a++) { ring += L(Math.round(x + 9 * Math.cos(a * Math.PI / 8)), Math.round(y + 9 * Math.sin(a * Math.PI / 8))); n++; }
      ring /= n;
      if (ring < 70 && v - ring > 50) found.push({ x, y, v: Math.round(v), ring: Math.round(ring), c: Math.round(v - ring) });
    }
  }
  found.sort((a, b) => b.c - a.c);
  const keep = [];
  for (const f of found) if (keep.every((k) => Math.hypot(k.x - f.x, k.y - f.y) > 30)) keep.push(f);
  return keep;
}

async function catalog(source) {
  const u = (src, cols) => `https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=${src}&Source=${source}&-out=${cols}`;
  const rows = async (url) => (await (await fetch(url)).text()).split('\n').filter((l) => /^\s*\d{6,}\t/.test(l)).map((l) => l.split('\t').map((c) => c.trim()));
  const g = await rows(u('I/355/gaiadr3', 'Source,Gmag'));
  const d = await rows(u('I/352/gedr3dis', 'Source,rgeo'));
  // found = Gaia 목록에서 그 번호를 찾음(못 찾으면 등급·거리 null끼리 같다고 세지 않음)
  return { found: g.some((x) => x[0] === source), gmag: g[0]?.[1] ?? null, rgeo: d[0]?.[1] ?? null };
}

async function run(mode) {
  const url = `${base}?speed=2${mode === 'on' ? '&hips=1' : ''}`;
  const r = { url, clicks: [] };
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const reqs = [];
  page.on('request', (q) => { if (VIZIER.test(new URL(q.url()).host)) reqs.push(q.url()); });
  const S = () => page.evaluate(() => { const s = window.__dalmeong.stats(); const o = window.__dalmeong.skyObjects(); return { fov: s.fov, hips: s.hips, mark: document.getElementById('scope-mark').classList.contains('on') ? o.mark : null, lock: o.lock, card: o.card, photoStar: o.photoStar, face: s.milkyWay.face }; });
  const until = async (what, cond, ms) => { const end = Date.now() + ms; for (;;) { const s = await S(); if (cond(s)) return s; if (Date.now() > end) throw new Error(`[${mode}] 시간 초과: ${what} ${JSON.stringify({ fov: s.fov, mark: s.mark, ps: s.photoStar })}`); await sleep(250); } };
  try {
    await page.goto(url, { waitUntil: 'load', timeout: 120000 });
    await page.click('#enter');
    await until('은하수', (s) => s.face >= 1024, 40000);
    const baseFov = (await S()).fov;
    await page.evaluate(() => window.__dalmeong.aim('earth', 8000)); // 망원으로 한 번 → 별 목록 받기
    // 별 목록이 오면 aim('hip:N')이 true(지평선 위일 때) — 주어진 별이 지평선 아래면 밝은 별 몇 개 중 위에 있는 것
    const cands = [hip, '91262', '69673', '24608', '37279', '97649', '102098', '11767', '65474', '21421', '80763', '113368', '49669', '27989', '30438'];
    let aimed = null;
    for (let i = 0; i < 40 && !aimed; i++) {
      await sleep(500);
      for (const h of cands) if (await page.evaluate((k) => window.__dalmeong.aim(k, -40000), `hip:${h}`)) { aimed = h; break; }
    }
    if (!aimed) throw new Error('겨눌 그린 별이 없음(목록이 안 왔거나 모두 지평선 아래)');
    r.hip = aimed;
    const H = `hip:${aimed}`;
    await sleep(2500);
    // 약 ×100으로: 풀고 → 당기며 맞춤
    for (let i = 0; i < 25; i++) {
      await sleep(500);
      const f = (await S()).fov;
      const want = baseFov / 100;
      if (Math.abs(f / want - 1) < 0.08) break;
      await page.evaluate(([k, p]) => window.__dalmeong.aim(k, p), [H, f > want ? Math.min(400, 60 * Math.log2(f / want) + 10) : -40]);
    }
    await sleep(1500);
    // 끌어서 그린 별을 가운데에서 비킴 — 동그라미(가운데 근처 대상)가 없어질 때까지
    for (let i = 0; i < 12 && (await S()).mark; i++) {
      await page.mouse.move(640, 360); await page.mouse.down(); await page.mouse.move(700, 380, { steps: 6 }); await page.mouse.up();
      await sleep(900);
    }
    await sleep(1500);
    const s0 = await S();
    r.zoom = +(baseFov / s0.fov).toFixed(1);
    check(!s0.mark && !s0.lock, `[${mode}] 가운데에 잠글 대상이 남음(${s0.mark})`);
    if (mode === 'on') await until('사진 타일', (s) => s.hips && s.hips.want > 0 && s.hips.wantFull >= s.hips.want && s.hips.photo >= 1, 40000);
    await sleep(1000);
    const shot = await page.screenshot({ path: `${shotDir}/${mode}-before.png` });
    const spots = mode === 'on' ? blobs(shot, 1280, 720).slice(0, 5) : [{ x: 500, y: 300 }, { x: 800, y: 420 }, { x: 640, y: 250 }];
    r.spots = spots;
    for (const [i, p] of spots.entries()) {
      const before = reqs.length;
      await page.mouse.click(p.x, p.y);
      if (mode === 'on') {
        const s = await until('답', (x) => x.photoStar && x.photoStar.state && x.photoStar.state !== 'loading', 10000).catch((e) => { out.fails.push(String(e.message)); return null; });
        // 같은 자리 바로 다시 — 요청 없어야 함(기억한 답)
        const b2 = reqs.length;
        await page.mouse.click(p.x, p.y);
        await sleep(400);
        const again = reqs.length - b2;
        if (i === 0 && !(await page.evaluate(() => window.__dalmeong.skyObjects().card.open))) await page.click('#sky-card .tab'); // 캡처용으로 펼침(이 브라우저에 저장됨)
        await sleep(400);
        await page.screenshot({ path: `${shotDir}/on-click${i + 1}.png` });
        r.clicks.push({ at: p, state: s?.photoStar?.state, lines: s?.photoStar?.lines, requests: reqs.length - before - again, again, card: s?.card?.key, mirror: s?.photoStar?.lastMirror, ms: s?.photoStar?.lastMs });
      } else {
        await sleep(1500);
        r.clicks.push({ at: p, requests: reqs.length - before, photoStar: (await S()).photoStar });
      }
    }
    r.vizierRequests = reqs.length;
    r.lookupStats = (await S()).photoStar;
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
  check(out.off.vizierRequests === 0, `?hips 없이 VizieR 요청 ${out.off.vizierRequests}회(0회여야 함)`);
  check(out.off.clicks.every((c) => c.photoStar === null), '?hips 없이 사진 속 별 묻기가 켜짐');
  check((out.on.clicks ?? []).length > 0 && out.on.clicks.every((c) => c.again === 0), `같은 자리 다시 눌러 요청 ${JSON.stringify(out.on.clicks?.map((c) => c.again))}회(0회여야 함)`);
  out.table = [];
  for (const c of out.on.clicks ?? []) {
    check(c.requests <= 1, `한 번 누르는데 요청 ${c.requests}회`);
    if (c.state !== 'ok') { out.table.push({ at: c.at, state: c.state }); continue; }
    const source = c.lines[0].replace('Gaia DR3 ', '');
    const cat = await catalog(source);
    const g = c.lines[1].match(/G ([\d.]+)등급/)?.[1] ?? null;
    const pc = c.lines[2].match(/목록 ([\d,]+) pc/)?.[1]?.replace(/,/g, '') ?? null;
    const okG = cat.gmag === null ? g === null : g === Number(cat.gmag).toFixed(2);
    const okD = cat.rgeo === null ? pc === null : pc === String(Math.round(Number(cat.rgeo)));
    check(cat.found, `목록 원본에서 번호 ${source}를 못 찾음(대조 못 함)`);
    check(okG && okD, `대조 다름 ${source}: 카드 G ${g}·${pc} pc / 목록 G ${cat.gmag}·${cat.rgeo} pc`);
    out.table.push({ at: c.at, source, card: { g, pc, ly: c.lines[2] }, catalog: cat, same: cat.found && okG && okD, ms: c.ms });
  }
  // 대조를 건너뛴 채 통과하지 않게: 성공 조회·원본과 같은 대조가 각각 MIN_OK개 이상
  out.okLookups = (out.on.clicks ?? []).filter((c) => c.state === 'ok').length;
  out.matched = out.table.filter((t) => t.same).length;
  check(out.okLookups >= MIN_OK, `성공 조회 ${out.okLookups}개(${MIN_OK}개 이상이어야 함) — 상태 ${JSON.stringify(out.on.clicks?.map((c) => c.state))}`);
  check(out.matched >= MIN_OK, `목록 원본과 같은 대조 ${out.matched}개(${MIN_OK}개 이상이어야 함)`);
} finally {
  await browser.close();
}
writeFileSync(`${shotDir}/photo-star-check.json`, JSON.stringify(out, null, 2));
console.log(JSON.stringify(out, null, 2));
if (out.fails.length) { console.error(`실패 ${out.fails.length}건:\n- ${out.fails.join('\n- ')}`); process.exit(1); }
console.log(`통과: ?hips 없이 요청 0회 · 누른 만큼만 요청 · 성공 조회 ${out.okLookups}개 · 카드 값 = 목록 원본 ${out.matched}개`);
