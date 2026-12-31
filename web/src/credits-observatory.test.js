// #281(사람 11/23, Codex b3b96bd 지적 2): 출처 패널 맨 아래에 관측소(우리 모델의 예보와 실제 비교) 링크 — 새 탭, 작게.
// 기대값은 요구에서: 패널 본문(#credits-body) 안, 자세한 출처(#credits-more) 뒤 맨 아래, /observatory.html, 새 탭(target _blank + rel noopener), 빌드에 그 페이지가 있음.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const vite = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');

describe('출처 패널의 관측소 링크 (#281)', () => {
  const body = html.slice(html.indexOf('<div id="credits-body">'), html.indexOf('<button id="credits-tab"'));
  it('패널 본문 맨 아래(자세한 출처 뒤)에 있음', () => {
    const link = body.indexOf('id="credits-observatory"');
    expect(link).toBeGreaterThan(body.indexOf('</details>'));
    expect(body.slice(link)).not.toMatch(/<(dl|details|dt|dd)\b/); // 그 뒤에 다른 항목 없음
  });
  it('/observatory.html을 새 탭으로(rel noopener)', () => {
    const a = body.match(/<p id="credits-observatory">\s*<a ([^>]*)>([^<]+)<\/a>/);
    expect(a).not.toBeNull();
    expect(a[1]).toMatch(/href="\/observatory\.html"/);
    expect(a[1]).toMatch(/target="_blank"/);
    expect(a[1]).toMatch(/rel="noopener"/);
    expect(a[2]).toContain('관측소');
  });
  it('작게: 글자 11px·옅게', () => {
    expect(html).toMatch(/#credits-observatory \{[^}]*font-size: 11px[^}]*\}/);
  });
  it('빌드에 관측소 페이지가 함께 나감', () => {
    expect(vite).toMatch(/observatory: resolve\([^)]*'observatory\.html'\)/);
  });
});
