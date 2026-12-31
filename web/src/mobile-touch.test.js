// 휴대폰 터치 기본(#346, 조사 #344 docs/research/mobile-check.md): 페이지 전체 확대 막기 · 세로 폭 단추 겹침 · 터치면 키 안내 숨김
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const css = html.match(/<style>([\s\S]*?)<\/style>/)[1];
/** 선택자 하나의 규칙 본문들(같은 선택자가 여러 번이면 모두) */
const rules = (sel) => [...css.matchAll(new RegExp(`(?:^|[\\s}])${sel.replace(/[.*+?^${}()|[\]\\#]/g, '\\$&')}\\s*\\{([^}]*)\\}`, 'g'))].map((m) => m[1]);

describe('③ 좁은 화면에서 \'하늘 보기\'·\'설정\' 단추가 겹치지 않음', () => {
  // 기본 자리: '하늘 보기' 왼쪽 끝 = 50% + min(260px, 30vw) + 10px, '설정'은 오른쪽 12px. 단추 폭은 넉넉히(글자 11·13px 기준 #344 측정 68·56px)
  const SKY_W = 70, SETTINGS_W = 60, RIGHT = 12;
  const overlaps = (w) => w / 2 + Math.min(260, 0.3 * w) + 10 + SKY_W > w - RIGHT - SETTINGS_W;
  const bp = Number(css.match(/@media \(max-width: (\d+)px\) \{ #sky-list-open \{([^}]*)\}/)?.[1]);
  const moved = css.match(/@media \(max-width: \d+px\) \{ #sky-list-open \{([^}]*)\}/)?.[1] ?? '';
  it('겹치는 폭(휴대폰 세로 320~430 포함)은 모두 좁은 화면 규칙 안', () => {
    expect(Number.isFinite(bp)).toBe(true);
    for (let w = 320; w <= 1400; w += 10) if (overlaps(w)) expect(w).toBeLessThanOrEqual(bp);
    expect(overlaps(390)).toBe(true); // #344에서 본 겹침
  });
  it('좁은 화면 규칙은 \'하늘 보기\'를 오른쪽 \'설정\' 아래(손가락 단추 44px + 여백 밑)로 옮김', () => {
    expect(moved).toMatch(/left:\s*auto/);
    expect(moved).toMatch(/right:\s*12px/);
    expect(Number(moved.match(/top:\s*(\d+)px/)?.[1])).toBeGreaterThanOrEqual(12 + 44);
  });
  it('손가락 기기에서 자주 누르는 단추는 44px 이상', () => {
    const coarse = css.match(/@media \(pointer: coarse\) \{ ([^{}]+)\{([^}]*)\} \}/);
    for (const id of ['#settings-toggle', '#sky-list-open', '#credits-tab']) expect(coarse[1]).toContain(id);
    expect(coarse[2]).toMatch(/min-height:\s*44px/);
  });
  it('손가락 기기의 설정 창 자리 규칙은 기본 #settings 규칙보다 뒤(덮어쓰기)', () => {
    const base = css.search(/\n\s*#settings \{ position: fixed; top: 50px/);
    const over = css.search(/@media \(pointer: coarse\) \{ #settings \{ top: (\d+)px/);
    expect(base).toBeGreaterThan(0);
    expect(over).toBeGreaterThan(base);
  });
});

describe('① 두 손가락·두 번 탭이 페이지를 확대하지 않음', () => {
  it('html·body는 이동(스크롤)만 허용 — 확대 제스처는 브라우저가 처리하지 않음', () => {
    expect(rules('html, body').some((r) => /touch-action:\s*pan-x pan-y/.test(r))).toBe(true);
  });
  it('화면(캔버스)은 터치를 모두 앱이 받음', () => {
    expect(rules('canvas').some((r) => /touch-action:\s*none/.test(r))).toBe(true);
  });
});

describe('④ 터치 기기에는 키보드 안내 없음', () => {
  it('마우스 올리기 없음 + 손가락이면 #hint를 숨김, 마우스 PC는 그대로(규칙이 그 조건 안에만)', () => {
    const m = css.match(/@media \(hover: none\) and \(pointer: coarse\) \{ #hint \{([^}]*)\} \}/);
    expect(m?.[1]).toMatch(/display:\s*none/);
    // 조건(@media) 밖의 #hint 규칙은 숨기지 않음
    const plain = css.replace(/@media[^{]*\{(?:[^{}]*\{[^}]*\})+\s*\}/g, '');
    const outside = [...plain.matchAll(/(?:^|[\s}])#hint\s*\{([^}]*)\}/g)].map((x) => x[1]);
    expect(outside.length).toBeGreaterThan(0);
    expect(outside.every((r) => !/display:\s*none/.test(r))).toBe(true);
  });
});
