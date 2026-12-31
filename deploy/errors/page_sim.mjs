// 기다리기 페이지(50x.html)의 두 번째 스크립트(오류별 문구·우주인 놀이)를 가짜 DOM으로 그대로 돌린다(#240, Codex b056ae2 지적 2·3).
// 함수만 꺼내 돌리면 DOM 연결(어느 요소에 쓰는지·어느 속성을 읽는지) 잘못을 못 잡아서, 페이지 스크립트 전체를 돌리고 화면 글자를 읽는다.
// 쓰임: node deploy/errors/page_sim.mjs <html 파일>  → {"h1":"…","code":"…"} 한 줄(진짜 caddy가 돌려준 본문으로, error_pages_check.sh)
// 시험: web/src/error-page-50x.test.js가 runPage를 불러 씀. Node 표준 라이브러리만.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

function fakeEl(text = '') {
  const on = {};
  const classes = new Set();
  return {
    textContent: text,
    style: {},
    classList: { add: (c) => classes.add(c), remove: (c) => classes.delete(c), contains: (c) => classes.has(c) },
    addEventListener: (type, f) => { (on[type] ??= []).push(f); },
    setPointerCapture() {},
    /** 이 요소에 사건 하나 보내기(시험용) */
    fire(type, e = {}) { (on[type] ?? []).forEach((f) => f(e)); },
  };
}

/**
 * html = 페이지 본문. calm = '움직임 줄이기'(true면 우주인이 떠다니지 않음 — 문구만 볼 때).
 * 돌려줌: { h1, code } 화면 글자, who·body 요소, step(n) = 떠다니기 n프레임, pos() = 우주인 자리 [x, y]
 */
export function runPage(html, { calm = true, width = 1000, height = 800 } = {}) {
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map((m) => m[1]);
  if (scripts.length < 2) throw new Error('기다리기 페이지에 두 번째 스크립트가 없음');
  const htmlTag = html.match(/<html\b[^>]*>/)?.[0] ?? '';
  const attr = (name) => htmlTag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1] ?? null;
  const els = {
    h1: fakeEl(html.match(/<h1>([^<]*)<\/h1>/)?.[1] ?? ''),
    code: fakeEl(html.match(/<div class="code" id="code">([^<]*)<\/div>/)?.[1] ?? ''),
    who: fakeEl(),
    body: fakeEl(),
  };
  els.body.classList.add('bob');
  const frames = [];
  const sandbox = {
    window: { matchMedia: () => ({ matches: calm }) },
    document: {
      documentElement: { getAttribute: attr },
      querySelector: (sel) => (sel === 'h1' ? els.h1 : null),
      getElementById: (id) => els[id] ?? null,
    },
    innerWidth: width,
    innerHeight: height,
    addEventListener() {},
    requestAnimationFrame: (f) => { frames.push(f); },
  };
  vm.runInNewContext(scripts[1], sandbox);
  return {
    get h1() { return els.h1.textContent; },
    get code() { return els.code.textContent; },
    who: els.who,
    body: els.body,
    step(n = 1) { for (let i = 0; i < n; i++) frames.shift()?.(); },
    pos() {
      const m = /translate\(([-\d.]+)px,([-\d.]+)px\)/.exec(els.who.style.transform ?? '');
      return m ? [Number(m[1]), Number(m[2])] : null;
    },
  };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const page = runPage(readFileSync(process.argv[2], 'utf8'));
  console.log(JSON.stringify({ h1: page.h1, code: page.code }));
}
