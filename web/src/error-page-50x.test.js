// 계약: 기다리기 페이지(deploy/errors/50x.html, #196)의 자동 복귀. 페이지 안 스크립트를 그대로 가짜 시계·가짜 fetch로 돌린다.
// Codex 9aab7f2 지적 2: 답 없는 요청이 있어도 시간 제한 뒤 다시 확인해, 서버가 돌아오면 저절로 돌아가야 한다.
// web 이미지 빌드(Docker, web/ 폴더만 있음)에는 deploy/가 없어 건너뛴다 — check.sh·CI check에서 돈다.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';

const PAGE = resolve(import.meta.dirname, '../../deploy/errors/50x.html');

function makePage(fetchImpl) {
  let now = 0;
  let seq = 0;
  const timers = new Map();
  const reloads = [];
  const calls = [];
  const sandbox = {
    window: { matchMedia: () => ({ matches: false }) },
    document: { body: { classList: { add() {} }, appendChild() {} }, createElement: () => ({ style: {}, remove() {} }) },
    location: { href: 'http://site/', reload: () => reloads.push(now) },
    addEventListener() {},
    AbortController,
    Promise,
    setTimeout: (fn, ms) => { const id = ++seq; timers.set(id, { at: now + ms, fn }); return id; },
    clearTimeout: (id) => timers.delete(id),
    fetch: (url, opt) => { calls.push({ url, at: now }); return fetchImpl(url, opt); },
  };
  const flush = () => new Promise((r) => setImmediate(r));
  const script = readFileSync(PAGE, 'utf8').match(/<script>([\s\S]*?)<\/script>/)[1];
  vm.runInNewContext(script, sandbox);
  return {
    calls,
    reloads,
    /** 가짜 시계를 ms만큼: 때가 된 타이머를 차례로 돌리고 그 사이 약속들을 처리 */
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        await flush();
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (!due) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].fn();
      }
      now = end;
      await flush();
    },
  };
}

/** 답하지 않는 요청(abort되면 실패) */
const hang = (url, opt) => new Promise((_, reject) => opt?.signal?.addEventListener('abort', () => reject(new Error('aborted'))));
const res = (status) => Promise.resolve({ ok: status >= 200 && status < 300, status });
const okRes = () => res(200);

describe.skipIf(!existsSync(PAGE))('기다리기 페이지 자동 복귀 (#196)', () => {
  it('요청이 답 없이 멈춰도 8초 뒤 끊고 다시 확인한다', async () => {
    const page = makePage(hang);
    await page.advance(5000); // 첫 확인
    expect(page.calls).toHaveLength(1);
    await page.advance(8000); // 시간 제한 → 다음 확인 예약(7.5초)
    await page.advance(7500);
    expect(page.calls).toHaveLength(2);
    expect(page.reloads).toHaveLength(0);
  });

  it('멈췄던 서버가 돌아오면 저절로 다시 불러온다', async () => {
    let up = false;
    const page = makePage((url, opt) => (up ? okRes() : hang(url, opt)));
    await page.advance(5000 + 8000);
    up = true;
    await page.advance(7500 + 1400 + 100); // 다음 확인 → 화면·api 성공 → 1.4초 사라진 뒤
    expect(page.reloads).toHaveLength(1);
    expect(page.calls.map((c) => c.url)).toContain('/api/health');
  });

  it('서버가 계속 503이면 다시 불러오지 않고 간격만 늘린다(최대 30초)', async () => {
    const page = makePage(() => res(503));
    await page.advance(5 * 60_000);
    expect(page.reloads).toHaveLength(0);
    const gaps = page.calls.slice(1).map((c, i) => c.at - page.calls[i].at);
    expect(Math.max(...gaps)).toBe(30_000);
  });

  it('없는 주소를 연 채 기다렸으면, 복구 뒤 그 주소가 404여도 다시 불러온다(503 → 404, Codex 6d3bed1 지적 2)', async () => {
    let up = false;
    const page = makePage((url) => (url === '/api/health' ? res(up ? 200 : 503) : res(up ? 404 : 503)));
    await page.advance(5000); // 아직 503
    expect(page.reloads).toHaveLength(0);
    up = true; // web이 돌아옴: 이 주소는 원래 없는 주소라 404
    await page.advance(7500 + 1400 + 100);
    expect(page.reloads).toHaveLength(1);
  });
});

// #240: 오류별 한 줄. 두 번째 스크립트의 sayFor를 그대로 꺼내 돌림(기대값은 이슈 규칙: 502·503·504 = 숨 고르기, 그 밖 5xx = 살펴보는 중 + 번호)
describe.skipIf(!existsSync(PAGE))('기다리기 페이지 오류별 한 줄 (#240)', () => {
  const scripts = existsSync(PAGE) ? [...readFileSync(PAGE, 'utf8').matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]) : [];
  const sayFor = (code, deploying = null) => {
    const src = scripts[1].match(/function sayFor\(code, deploying\) \{[\s\S]*?\n {2}\}/)[0];
    return vm.runInNewContext(`${src}; sayFor(${JSON.stringify(code)}, ${JSON.stringify(deploying)})`, {});
  };
  it('502·503·504 → 잠시 숨을 고르는 중, 번호는 그 코드', () => {
    for (const c of ['502', '503', '504']) expect(sayFor(c)).toEqual({ text: '잠시 숨을 고르는 중이에요', code: c });
  });
  it('그 밖의 5xx → 문제를 살펴보고 있어요 + 작은 번호', () => {
    expect(sayFor('500')).toEqual({ text: '문제를 살펴보고 있어요', code: '500' });
    expect(sayFor('507')).toEqual({ text: '문제를 살펴보고 있어요', code: '507' });
  });
  it('파일을 바로 열 때(자리 표시자 그대로)는 숨 고르기, 번호 50x', () => {
    expect(sayFor('{err.status_code}', '{vars.deploying}')).toEqual({ text: '잠시 숨을 고르는 중이에요', code: '50x' });
  });
  it('배포 중(deploying = "1")이면 번호와 상관없이 새 버전 준비, 번호는 그대로(Codex b056ae2 지적 1)', () => {
    for (const c of ['502', '503', '500']) expect(sayFor(c, '1')).toEqual({ text: '새 버전을 준비하고 있어요', code: c });
    expect(sayFor('502', '')).toEqual({ text: '잠시 숨을 고르는 중이에요', code: '502' }); // 표시 없음 = caddy가 빈 값
  });
});

// Codex b056ae2 지적 2·3: 함수만이 아니라 페이지 스크립트 전체를 가짜 DOM으로 돌려 화면 글자·우주인 움직임을 봄(deploy/errors/page_sim.mjs)
const SIM = resolve(import.meta.dirname, '../../deploy/errors/page_sim.mjs');
describe.skipIf(!existsSync(PAGE) || !existsSync(SIM))('기다리기 페이지 화면 (#240)', async () => {
  const { runPage } = existsSync(SIM) ? await import(pathToFileURL(SIM).href) : {};
  const html = existsSync(PAGE) ? readFileSync(PAGE, 'utf8') : '';
  const served = (status, deploying = '') => html.replace('{err.status_code}', status).replace('{vars.deploying}', deploying);

  it('caddy가 채운 상태 코드·배포 중 표시 → 제목·번호 칸에 씀', () => {
    expect(runPage(served('500'))).toMatchObject({ h1: '문제를 살펴보고 있어요', code: '500' });
    expect(runPage(served('504'))).toMatchObject({ h1: '잠시 숨을 고르는 중이에요', code: '504' });
    expect(runPage(served('502', '1'))).toMatchObject({ h1: '새 버전을 준비하고 있어요', code: '502' });
    expect(runPage(html)).toMatchObject({ h1: '잠시 숨을 고르는 중이에요', code: '50x' }); // 파일 그대로
  });

  const dragThenEnd = (end) => {
    const page = runPage(html, { calm: false });
    page.step(1);
    const start = page.pos();
    page.who.fire('pointerdown', { clientX: start[0] + 10, clientY: start[1] + 10, pointerId: 1 });
    page.who.fire('pointermove', { clientX: start[0] - 290, clientY: start[1] + 310 }); // 왼쪽 아래로 300 끌기
    page.step(5); // 끄는 중 잠깐(약 0.1초)
    end(page);
    const atEnd = page.pos();
    page.step(600); // 약 10초
    return { start, atEnd, after: page.pos(), page };
  };
  it('끄는 중 잡기가 취소되면(pointercancel) 놓은 것처럼 천천히 멈춤 — 끝까지 끌려가지 않음', () => {
    const { start, atEnd, after, page } = dragThenEnd((p) => p.who.fire('pointercancel', {}));
    expect(after[0]).toBeGreaterThan(start[0] - 150); // 목표(start−300)의 반도 못 감 — 놓은 자리 근처에서 멈춤
    expect(Math.hypot(after[0] - atEnd[0], after[1] - atEnd[1])).toBeLessThan(150);
    expect(page.who.classList.contains('held')).toBe(false);
    expect(page.body.classList.contains('up')).toBe(false); // 취소는 톡이 아님
  });
  it('포인터를 놓쳐도(lostpointercapture) 같음', () => {
    const { start, after } = dragThenEnd((p) => p.who.fire('lostpointercapture', {}));
    expect(after[0]).toBeGreaterThan(start[0] - 150);
  });
  it('비교: 계속 잡고 있으면 목표까지 따라감', () => {
    const { start, after } = dragThenEnd(() => {});
    expect(Math.abs(after[0] - (start[0] - 300))).toBeLessThan(10);
  });
  it('톡(조금만 움직이고 pointerup) → 둥실, 뒤이은 lostpointercapture는 아무것도 안 함', () => {
    const page = runPage(html, { calm: false });
    page.step(1);
    const [x, y] = page.pos();
    page.who.fire('pointerdown', { clientX: x + 5, clientY: y + 5, pointerId: 1 });
    page.who.fire('pointerup', {});
    page.who.fire('lostpointercapture', {});
    expect(page.body.classList.contains('up')).toBe(true);
  });
});
