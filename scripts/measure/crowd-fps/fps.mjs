// #378 30명이 저마다 다른 기능을 쓸 때 이 PC 화면 fps. 로컬 room + vite 개발 서버에만 — 운영 서버에 돌리지 않는다.
// 사용(실행 순서·조건 설명: docs/research/measure-fps-30users.md):
//   playwright-core·socket.io-client를 설치한 저장소 밖 폴더에 이 파일을 복사한 뒤
//   node fps.mjs <화면 주소(http://localhost:5378/ — 127.0.0.1이면 YouTube가 '볼 수 없음')> <crowd_fps.mjs 절대 경로> <결과 json> [headed|headless] [화질 목록=b,full] [조건 id 목록=all]
// - 조건이 끝날 때마다 결과 json에 저장. 같은 결과 json으로 다시 돌리면 유효하게 잰 조건(화질·id)은 건너뛰고, 무효였던 조건은 다시 재서 바꿔 넣음(이어 재기).
// - 조건을 시작하기 전 여유 메모리가 MIN_FREE_MB 아래면 기다리고, 그래도 모자라면 저장하고 끝냄(종료 코드 3) → 나중에 같은 명령으로 이어 잼.
// - 조건마다 켜기 전에 기준 상태(3인칭·별자리 끔·YouTube 닫힘·오로라 보임·공용 라디오 켜짐)를 맞추고 확인.
// - 기능마다 기대 상태(켜졌나·재생 중인가)를 측정 앞뒤로 확인해 맞지 않으면 그 줄은 valid=false(무효)와 이유를 남김.
// - 예외·Ctrl+C로 끝나도 가짜 연결과 브라우저를 닫음.
// 브라우저는 설치된 Chrome 하나(창 하나), 기본은 실제 창(헤드리스 아님, GPU 사용). 소리는 --mute-audio로 끔(처리는 그대로 돎).
import { chromium } from 'playwright-core';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import os from 'node:os';

const [url = 'http://localhost:5378/', crowdPath, outPath = 'fps.json', head = 'headed', qualArg = 'b,full', onlyArg = 'all'] = process.argv.slice(2);
const { createCrowd } = await import(pathToFileURL(crowdPath).href);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 다른 출처 iframe(YouTube) 안의 evaluate는 문맥이 없으면 끝없이 기다릴 수 있음 → 시간 제한
const within = (p, ms, fallback = null) => Promise.race([p, sleep(ms).then(() => fallback)]);
const SETTLE_SEC = 6; // 바꾼 직후 페이드·셰이더 컴파일·접속이 섞이지 않게 버림
const MEASURE_SEC = 12; // 1초마다 stats().frame 읽기
const WARM_SEC = 40; // 처음 사진·별·은하수 큰 판이 올라올 때까지
const MIN_FREE_MB = 800; // 이보다 적으면 조건을 시작하지 않음(이 PC 7.7 GB, 다른 세션과 함께)
const MEM_WAIT_SEC = 120;
const VIEW = { width: 1280, height: 720 };
const TELE_FOV_MAX = 10; // look.js LOOK.fovMinDeg — 이보다 좁으면 망원 구간(isTelescope)
const YT_MIN_ADVANCE_SEC = MEASURE_SEC * 0.7; // 측정 12초 동안 재생 시간이 이만큼은 흘러야 '재생 중'

// ---------- 결과 파일(조건마다 저장, 이어 재기) ----------
const result = existsSync(outPath) ? JSON.parse(readFileSync(outPath, 'utf8')) : { meta: { url, head, view: VIEW, start: new Date().toISOString(), cpus: os.cpus()[0]?.model, totalMemMB: Math.round(os.totalmem() / 1048576), sessions: [] }, rows: [] };
result.meta.sessions ??= [];
result.meta.sessions.push({ start: new Date().toISOString(), only: onlyArg, qualities: qualArg });
const save = () => writeFileSync(outPath, JSON.stringify(result, null, 2));
// 유효한 줄만 끝난 것으로 봄(Codex 2/2 ④) — 무효 줄은 다시 재고, 새 줄로 바꿔 넣음(이전 무효 줄은 replaced에 남김)
const done = (quality, id) => result.rows.some((r) => r.quality === quality && r.id === id && r.valid !== false);
result.replaced ??= [];
function putRow(row) {
  const i = result.rows.findIndex((r) => r.quality === row.quality && r.id === row.id);
  if (i < 0) { result.rows.push(row); return; }
  result.replaced.push(result.rows[i]);
  result.rows[i] = row;
}
const only = onlyArg === 'all' ? null : new Set(onlyArg.split(','));

// ---------- 정리(예외·Ctrl+C에도) ----------
let browser = null;
let crowd = null;
let cleaned = false;
async function cleanup() {
  if (cleaned) return;
  cleaned = true;
  try { crowd?.close(); } catch { /* 이미 닫힘 */ }
  crowd = null;
  try { await browser?.close(); } catch { /* 이미 닫힘 */ }
}
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { console.log(`${sig} — 정리 후 끝냄`); cleanup().finally(() => process.exit(130)); });

browser = await chromium.launch({
  channel: 'chrome',
  headless: head === 'headless',
  args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--mute-audio', '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling', '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding'],
});
const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: 1 });
const page = await ctx.newPage();

// ---------- 내 쪽 기능(화면 코드가 쓰는 길 그대로: 키·단추·입력 change·__dalmeong) ----------
const key = (code, down, k = '') => page.evaluate(([code, down, k]) => window.dispatchEvent(new KeyboardEvent(down ? 'keydown' : 'keyup', { code, key: k })), [code, down, k]);
const pressV = async () => { await key('KeyV', true); await key('KeyV', false); };
const view = () => page.evaluate(() => window.__dalmeongRoom?.().view);
const fov = () => page.evaluate(() => window.__dalmeong.stats().fov);
const radioStats = () => page.evaluate(() => { const r = window.__dalmeong.stats().radio; return { music: r.music, trackId: r.trackId, posMs: r.posMs }; });
async function waitFor(fn, ok, sec) {
  let v;
  for (let i = 0; i < sec * 2; i++) { v = await fn().catch(() => undefined); if (ok(v)) return v; await sleep(500); }
  return v;
}

async function firstPerson(on) {
  if ((await view()) !== (on ? 'first' : 'third')) await pressV();
  return waitFor(view, (v) => v === (on ? 'first' : 'third'), 5);
}

// YouTube: 패널 열기 → 추천 곡 고르기(플레이어 열림, 자동 재생 없음) → 플레이어의 재생 단추를 누름(사람처럼)
const ytFrame = () => page.frames().find((f) => /youtube(-nocookie)?\.com\/embed/.test(f.url()));
async function ytTime() {
  const f = ytFrame();
  if (!f) return null;
  return within(f.evaluate(() => { const v = document.querySelector('video'); return v ? { t: v.currentTime, paused: v.paused, ended: v.ended, ad: !!document.querySelector('.ad-showing') } : null; }).catch(() => null), 3000);
}
async function ytOn() {
  await page.evaluate(() => { const p = document.getElementById('my-yt-panel'); if (p?.hidden) document.getElementById('my-yt-toggle')?.click(); });
  await page.evaluate(() => { const s = document.getElementById('my-yt-picks'); const o = [...(s?.options ?? [])].find((x) => x.value); if (!o) return; s.value = o.value; s.dispatchEvent(new Event('change')); });
  const f = await waitFor(async () => ytFrame(), (x) => !!x, 20);
  console.log(`  YouTube 플레이어 ${f ? f.url().slice(0, 60) : '없음'}`);
  if (!f) return;
  console.log(`  YouTube 영상 ${JSON.stringify(await waitFor(ytTime, (x) => x !== null, 20))}`);
  // 사람처럼 플레이어 가운데를 실제 마우스로 누름(video.play()만으로는 재생 시간이 흐르지 않았음)
  const box = await page.evaluate(() => { const r = document.querySelector('#my-yt-player iframe')?.getBoundingClientRect(); return r && r.width > 0 ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null; });
  if (box) await page.mouse.click(box.x, box.y);
  const clicked = box ? 'click' : null;
  // 재생 시간이 실제로 흐를 때까지(광고 포함) 기다림
  const a = await waitFor(ytTime, (x) => x && !x.paused, 20);
  if (a) await waitFor(async () => { const b = await ytTime(); return b && b.t - a.t; }, (d) => d > 1, 10);
  console.log(`  YouTube 재생 ${clicked ?? '누를 곳 없음'} → ${JSON.stringify(await ytTime())}`);
}
async function ytOff() {
  await page.evaluate(() => { const p = document.getElementById('my-yt-panel'); if (p && !p.hidden) document.getElementById('my-yt-toggle')?.click(); });
  await waitFor(async () => ytFrame(), (x) => !x, 5);
}

// 망원: 1인칭 → 지금 하늘에 있는 대상 쪽을 봄(__dalmeong.aim, 휠 0) → 화면 가운데에서 실제 마우스 휠로 당김(사람과 같은 길).
// aim이 휠까지 넣으면 지금 하늘에 없는 대상(예: 목성)일 때 false로 아무 일도 안 일어남 — 그래서 대상을 차례로 찾고 휠은 따로
const TELE_TARGETS = ['earth', 'jupiter', 'saturn', 'mars', 'venus', 'sun'];
let teleTarget = null;
async function teleOn() {
  await firstPerson(true);
  await sleep(1500); // 시점 바뀜(blend)이 끝난 뒤 — 3인칭이면 망원이 막힘(telescopeAllowed)
  teleTarget = null;
  for (const k of TELE_TARGETS) if (await page.evaluate((k) => window.__dalmeong.aim(k, 0), k)) { teleTarget = k; break; }
  await page.mouse.move(VIEW.width / 2, VIEW.height / 2);
  await page.mouse.wheel(0, -3000);
  await waitFor(fov, (v) => v < TELE_FOV_MAX, 20);
}
async function teleOff() {
  await page.mouse.move(VIEW.width / 2, VIEW.height / 2);
  await page.mouse.wheel(0, 3000); // 망원 풀기(더 빼면 3인칭으로 나갈 수 있음 → 아래에서 시점 맞춤)
  await waitFor(fov, (v) => v > 30, 20);
  await firstPerson(false);
}

const setRadio = async (on) => {
  const s = await radioStats();
  if (s.music !== on) await page.evaluate(() => document.getElementById('radio-music')?.click());
  await waitFor(radioStats, (x) => x.music === on, 5);
};
const radioPlaying = async () => { const a = await radioStats(); await sleep(1500); const b = await radioStats(); return { ...b, advMs: b.posMs - a.posMs }; };
const setConst = async (on) => {
  const s = await page.evaluate(() => window.__dalmeong.skyObjects().constellations?.on);
  if (s !== on) await page.evaluate(() => document.querySelector('#sb-constellations')?.click());
};
const setAurora = (show) => page.evaluate((show) => { const e = document.getElementById('aurora-show'); e.checked = show; e.dispatchEvent(new Event('change')); }, show);

// 기준 상태(Codex 2/2 ①): 조건마다 켜기 전에 맞추고 확인 — 3인칭·망원 아님·별자리 끔·YouTube 닫힘·오로라 보임·공용 라디오 켜짐(재생 위치 흐름).
// 앞 조건의 끄기가 덜 됐거나 이어 재기로 새로 입장해도 같은 출발점에서 잼. 어긋나면 그 줄은 무효
async function setBase() {
  if (ytFrame()) await ytOff();
  if ((await fov()) < TELE_FOV_MAX) await teleOff();
  await firstPerson(false);
  await setConst(false);
  await setAurora(true);
  await setRadio(true);
}

// 내 점프·가스: 실제 키로(Space 눌러 점프 → 0.7초 뒤 다시 눌러 1.1초 분사), 측정 동안 되풀이.
// 실제로 뛰었나·뿜었나(Codex 2/2 ③): 땅에 선 높이에서 한 번 동안 가장 높이 오른 만큼으로 판단 —
// 점프만이면 jumpPeak(motion.js, 기본 약 0.73 m), 분사가 붙으면 그보다 더 오름(분사 1초 ≈ +0.4 m). 측정 중 한 번마다 jetLog에 남김
const JET_EXTRA_M = 0.2; // 점프 최고보다 이만큼 넘게 오르면 분사가 실제로 일어난 것
let jumpPeakM = null; // 입장 뒤 화면의 motion.js에서 읽음
let jetLog = null; // 내 점프·가스 조건을 재는 동안만 배열
const myPos = () => page.evaluate(() => { const r = window.__dalmeongRoom(); return { y: r.pos.y, grounded: r.grounded }; });
async function myJetOnce() {
  const g = await waitFor(myPos, (p) => p?.grounded, 6); // 땅에 선 뒤 시작(분사는 땅에 닿아야 다시 충전)
  await page.evaluate(() => { window.__fpsJetTop = -Infinity; window.__fpsJetRec = setInterval(() => { window.__fpsJetTop = Math.max(window.__fpsJetTop, window.__dalmeongRoom().pos.y); }, 30); });
  await key('Space', true, ' ');
  await sleep(150);
  await key('Space', false, ' ');
  await sleep(700);
  await key('Space', true, ' ');
  await sleep(1100);
  await key('Space', false, ' ');
  await sleep(2500);
  const top = await page.evaluate(() => { clearInterval(window.__fpsJetRec); return window.__fpsJetTop; });
  const rise = g?.grounded ? top - g.y : null;
  jetLog?.push({ riseM: rise === null ? null : +rise.toFixed(2), jumped: rise !== null && rise > jumpPeakM / 2, jetted: rise !== null && rise > jumpPeakM + JET_EXTRA_M });
}

// ---------- 기대 상태 확인(측정 앞 pre, 뒤 post) → { ok, why, ...값 } ----------
const CHECK = {
  first: async () => { const v = await view(); return { ok: v === 'first', why: `view ${v}`, view: v }; },
  tele: async () => { const [v, f] = [await view(), await fov()]; return { ok: v === 'first' && f < TELE_FOV_MAX, why: `view ${v} · fov ${f?.toFixed?.(2)} · 대상 ${teleTarget}`, view: v, fov: f, target: teleTarget }; },
  constOn: async () => { const on = await page.evaluate(() => window.__dalmeong.skyObjects().constellations?.on); return { ok: on === true, why: `별자리 ${on}` }; },
  radioOn: async () => { const r = await radioPlaying(); return { ok: r.music === true && r.advMs > 500, why: `라디오 music ${r.music} · 1.5초에 ${r.advMs} ms 진행`, radio: r }; },
  radioOff: async () => { const r = await radioStats(); return { ok: r.music === false, why: `라디오 music ${r.music}`, radio: r }; },
  auroraOff: async () => { const c = await page.evaluate(() => document.getElementById('aurora-show').checked); return { ok: c === false, why: `aurora-show ${c}` }; },
  yt: async () => { const y = await ytTime(); return { ok: !!y && !y.paused && !y.ended, why: y ? `t ${y.t.toFixed(1)} · paused ${y.paused} · ad ${y.ad}` : '플레이어·영상 없음', yt: y }; },
  third: async () => { const v = await view(); return { ok: v === 'third', why: `view ${v}`, view: v }; },
  noTele: async () => { const f = await fov(); return { ok: f >= TELE_FOV_MAX, why: `fov ${f?.toFixed?.(2)}`, fov: f }; },
  constOff: async () => { const on = await page.evaluate(() => window.__dalmeong.skyObjects().constellations?.on); return { ok: on === false, why: `별자리 ${on}` }; },
  noYt: async () => { const f = ytFrame(); return { ok: !f, why: `YouTube 플레이어 ${f ? '열림' : '닫힘'}` }; },
  auroraOn: async () => { const c = await page.evaluate(() => document.getElementById('aurora-show').checked); return { ok: c === true, why: `aurora-show ${c}` }; },
};
// 차례로 확인(라디오 확인이 1.5초 기다리므로 동시에 돌리지 않음)
const all = (...names) => async () => { const rs = []; for (const n of names) rs.push(await CHECK[n]()); return { ok: rs.every((r) => r.ok), why: rs.map((r) => r.why).join(' / '), parts: rs }; };
CHECK.base = all('third', 'noTele', 'constOff', 'noYt', 'auroraOn', 'radioOn');

// ---------- 조건 목록(화질마다 이 순서). crowd: null = 가짜 연결 없음, 아니면 crowd_fps 모드 ----------
const REMOTE = ['jump', 'jet', 'face', 'sit', 'head', 'channel', 'sleep'];
const CONDS = [
  { id: 'zero', label: '0명', group: 'base', crowd: null },
  { id: 'idle', label: '30명 가만히', group: 'base', crowd: 'idle' },
  { id: 'walk', label: '30명 이동', group: 'base', crowd: 'walk' },
  { id: 'mixed', label: '30명 저마다 다른 기능', group: 'base', crowd: 'mixed' },
  ...REMOTE.map((m) => ({ id: m, label: `29명 모두 ${m}`, group: 'remote', crowd: m })),
  // 내 쪽 기능 하나씩(29명은 가만히) — 내 컴퓨터에서만 드는 것
  { id: 'my-first', label: '1인칭(V)', group: 'local', crowd: 'idle', on: () => firstPerson(true), off: () => firstPerson(false), check: CHECK.first },
  { id: 'my-tele', label: '망원(1인칭)', group: 'local', crowd: 'idle', on: teleOn, off: teleOff, check: CHECK.tele },
  { id: 'my-const', label: '별자리', group: 'local', crowd: 'idle', on: () => setConst(true), off: () => setConst(false), check: CHECK.constOn },
  { id: 'my-radio-on', label: '공용 라디오 켬', group: 'local', crowd: 'idle', on: () => setRadio(true), off: null, check: CHECK.radioOn },
  { id: 'my-radio-off', label: '공용 라디오 끔', group: 'local', crowd: 'idle', on: () => setRadio(false), off: () => setRadio(true), check: CHECK.radioOff },
  { id: 'my-yt', label: 'YouTube 재생(내 음악)', group: 'local', crowd: 'idle', on: ytOn, off: ytOff, check: CHECK.yt, ytAdvance: true },
  { id: 'my-aurora-off', label: '오로라 끔', group: 'local', crowd: 'idle', on: () => setAurora(false), off: () => setAurora(true), check: CHECK.auroraOff },
  { id: 'my-jet', label: '내 점프·가스(되풀이)', group: 'local', crowd: 'idle', during: myJetOnce },
  // 겹친 조건(Codex 1/2 ①): 다른 사람 29명이 저마다 다른 기능 + 내 쪽 기능도 켬
  { id: 'mixed+jet', label: '저마다 + 내 점프·가스', group: 'overlap', crowd: 'mixed', during: myJetOnce },
  { id: 'mixed+yt', label: '저마다 + YouTube 재생', group: 'overlap', crowd: 'mixed', on: ytOn, off: ytOff, check: CHECK.yt, ytAdvance: true },
  { id: 'mixed+tele', label: '저마다 + 망원(1인칭)', group: 'overlap', crowd: 'mixed', on: teleOn, off: teleOff, check: CHECK.tele },
  { id: 'mixed+first', label: '저마다 + 1인칭', group: 'overlap', crowd: 'mixed', on: () => firstPerson(true), off: () => firstPerson(false), check: CHECK.first },
  {
    id: 'mixed+all', label: '저마다 + YouTube·별자리·망원·내 가스', group: 'overlap', crowd: 'mixed',
    on: async () => { await ytOn(); await setConst(true); await teleOn(); }, off: async () => { await teleOff(); await setConst(false); await ytOff(); },
    check: all('yt', 'constOn', 'tele'), ytAdvance: true, during: myJetOnce,
  },
  { id: 'idle-again', label: '30명 가만히(다시)', group: 'base', crowd: 'idle' },
];

// ---------- 측정 ----------
async function frameSample() {
  return page.evaluate(() => { const f = window.__dalmeong.stats().frame; return { fps: f.fps, p95: f.frameMsP95, work: f.workMsP95, paused: f.paused, others: window.__dalmeongRoom?.().others ?? null }; });
}

async function measure(c, base, start) {
  await sleep(SETTLE_SEC * 1000);
  const pre = c.check ? await c.check() : null;
  const yt0 = c.ytAdvance ? await ytTime() : null;
  const radio0 = await radioStats();
  const samples = [];
  jetLog = c.during === myJetOnce ? [] : null;
  let stop = false;
  const bg = c.during ? (async () => { while (!stop) await c.during(); })() : null;
  for (let s = 0; s < MEASURE_SEC; s++) {
    await sleep(1000);
    samples.push(await frameSample());
  }
  stop = true;
  if (bg) await bg;
  const post = c.check ? await c.check() : null;
  const yt1 = c.ytAdvance ? await ytTime() : null;
  const radio1 = await radioStats();
  const why = [];
  if (!start.ok) why.push(`기준 상태: ${start.why}`);
  if (pre && !pre.ok) why.push(`측정 전: ${pre.why}`);
  if (post && !post.ok) why.push(`측정 뒤: ${post.why}`);
  if (c.ytAdvance) {
    const adv = yt0 && yt1 ? yt1.t - yt0.t : null;
    if (!(adv >= YT_MIN_ADVANCE_SEC)) why.push(`YouTube 재생 시간 ${adv?.toFixed?.(1) ?? '없음'}초 진행(${YT_MIN_ADVANCE_SEC}초 미만)`);
  }
  const myJet = jetLog && { n: jetLog.length, jumped: jetLog.filter((j) => j.jumped).length, jetted: jetLog.filter((j) => j.jetted).length, peakM: jumpPeakM, riseM: jetLog.map((j) => j.riseM) };
  jetLog = null;
  if (myJet && !(myJet.n > 0 && myJet.jumped === myJet.n && myJet.jetted === myJet.n)) why.push(`내 점프 ${myJet.jumped}/${myJet.n} · 분사 ${myJet.jetted}/${myJet.n}(오른 높이 ${myJet.riseM.join(', ')} m)`);
  const othersLast = samples.at(-1).others;
  if (c.crowd && othersLast < 29) why.push(`보인 사람 ${othersLast}`);
  const fps = samples.map((x) => x.fps).filter((x) => x != null);
  const row = {
    id: c.id, label: c.label, group: c.group, mode: c.crowd, ...base,
    valid: why.length === 0, invalidWhy: why.join(' · ') || null,
    fpsAvg: +(fps.reduce((a, b) => a + b, 0) / fps.length).toFixed(1),
    fpsMin: +Math.min(...fps).toFixed(1),
    frameP95Max: +Math.max(...samples.map((x) => x.p95)).toFixed(1),
    workP95Med: +samples.map((x) => x.work).sort((a, b) => a - b)[Math.floor(samples.length / 2)].toFixed(1),
    othersSeen: othersLast,
    crowdOnline: crowd?.online ?? 0,
    radioMusic: radio1.music, radioAdvMs: radio1.posMs - radio0.posMs,
    ytAdvanceSec: c.ytAdvance && yt0 && yt1 ? +(yt1.t - yt0.t).toFixed(1) : null,
    myJet,
    start, pre, post,
    freeMemMB: Math.round(os.freemem() / 1048576),
    at: new Date().toISOString(),
    samples,
  };
  console.log(`${row.quality} | ${c.label}${row.valid ? '' : ' [무효: ' + row.invalidWhy + ']'} | 평균 ${row.fpsAvg} · 최저 ${row.fpsMin} · p95 ${row.frameP95Max} ms · 작업 ${row.workP95Med} ms · 보임 ${row.othersSeen} · 라디오 ${row.radioMusic}${myJet ? ` · 점프 ${myJet.jumped}/${myJet.n} 분사 ${myJet.jetted}/${myJet.n} 오름 ${myJet.riseM.join(',')}` : ''} · 여유 ${row.freeMemMB} MB`);
  return row;
}

async function memoryGate(label) {
  for (let i = 0; i < MEM_WAIT_SEC / 5; i++) {
    const free = Math.round(os.freemem() / 1048576);
    if (free >= MIN_FREE_MB) return true;
    if (i % 6 === 0) console.log(`여유 메모리 ${free} MB < ${MIN_FREE_MB} — ${label} 시작 전 기다림`);
    await sleep(5000);
  }
  return false;
}

let exitCode = 0;
try {
  for (const quality of qualArg.split(',')) {
    const todo = CONDS.filter((c) => (!only || only.has(c.id)) && !done(quality, c.id));
    if (!todo.length) { console.log(`${quality}: 모두 잼 — 건너뜀`); continue; }
    if (!(await memoryGate(`${quality} 입장`))) { exitCode = 3; break; }
    await page.goto(`${url}?preset=${quality}`, { waitUntil: 'load' });
    // 화면 코드는 load 뒤에도 준비 중(최상위 await) — __dalmeong이 생긴 뒤 입장해야 클릭이 먹고 room에 접속함
    await page.waitForFunction(() => !!window.__dalmeong, null, { timeout: 120000 });
    await page.evaluate(() => document.getElementById('enter')?.click());
    await page.waitForFunction(() => window.__dalmeongRoom?.().status === 'online', null, { timeout: 30000 });
    await sleep(WARM_SEC * 1000);
    result.meta.gpu ??= await page.evaluate(() => { const gl = document.createElement('canvas').getContext('webgl2'); const d = gl?.getExtension('WEBGL_debug_renderer_info'); return d ? gl.getParameter(d.UNMASKED_RENDERER_WEBGL) : 'unknown'; });
    jumpPeakM = await page.evaluate(() => import('/src/motion.js').then((m) => m.jumpPeak()));
    const q = await page.evaluate(() => window.__dalmeong.stats().quality);
    const base = { quality, qualityShown: q.name, dpr: q.dpr };

    for (const c of todo) {
      if (!(await memoryGate(c.label))) { exitCode = 3; break; }
      if (c.crowd && !crowd) {
        crowd = createCrowd({ url, count: 29, log: (m) => console.log(m) });
        // 내 화면에 29명이 다 보일 때까지(나타나는 페이드 포함) — 안 보이면 측정이 무의미하므로 멈춤
        await page.waitForFunction(() => window.__dalmeongRoom?.().others >= 29, null, { timeout: 60000 });
      }
      if (!c.crowd && crowd) { crowd.close(); crowd = null; await page.waitForFunction(() => window.__dalmeongRoom?.().others === 0, null, { timeout: 60000 }); }
      if (c.crowd) crowd.setMode(c.crowd);
      console.log(`${quality} | ${c.label} 시작`);
      await setBase();
      const start = await CHECK.base();
      if (!start.ok) console.log(`  기준 상태 어긋남: ${start.why}`);
      if (c.on) await c.on();
      const row = await measure(c, base, start);
      if (c.off) await c.off().catch((e) => console.log(`끄기 실패 ${c.id}: ${e.message}`));
      await sleep(1500);
      putRow(row);
      save();
    }
    crowd?.close();
    crowd = null;
    if (exitCode) break;
    await sleep(2000);
  }
} catch (e) {
  console.error(`예외: ${e.stack ?? e}`);
  exitCode = 1;
} finally {
  result.meta.end = new Date().toISOString();
  save();
  await cleanup();
}
console.log(exitCode === 3 ? `메모리 부족으로 멈춤 — 같은 명령으로 이어 잼: ${outPath}` : `끝: ${outPath} (${result.rows.length}줄, 종료 코드 ${exitCode})`);
process.exit(exitCode);
