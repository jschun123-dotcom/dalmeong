// #192 탭 아이콘: 두 페이지가 같은 아이콘(A 달 위로 뜬 지구, 사람이 고름)을 쓰고, 그 파일이 있으며, 직접 그린 SVG(외부 그림·글꼴 없음),
// 16px 탭에서 보이게(사람 11/23 22시): 지구가 캔버스 폭의 70 % 넘게, 작은 조각(반지름 4 미만 원) 없음, 윤곽선 굵게
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const read = (rel) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const iconOf = (html) => /<link rel="icon" href="([^"]+)" type="image\/svg\+xml" \/>/.exec(html)?.[1] ?? null;
const ICON = '/icons/icon-a-earthrise.svg';

describe('#192 탭 아이콘', () => {
  it('게임·관측소 페이지가 같은 아이콘, /icons/ 아래 실제 파일', () => {
    const a = iconOf(read('../index.html'));
    const b = iconOf(read('../observatory.html'));
    expect(a).toBe(ICON);
    expect(b).toBe(a);
    expect(existsSync(new URL(`../public${a}`, import.meta.url))).toBe(true);
  });
  it('정사각 viewBox, 외부 주소·글자·그림 없음', () => {
    const svg = read(`../public${ICON}`);
    expect(svg).toMatch(/viewBox="0 0 64 64"/);
    expect(svg).not.toMatch(/https?:\/\/(?!www\.w3\.org\/2000\/svg)/);
    expect(svg).not.toMatch(/<(text|image|use|style)\b/);
  });
  it('16px에서 보이게: 큰 지구, 작은 원 없음, 굵은 윤곽', () => {
    const svg = read(`../public${ICON}`);
    const radii = [...svg.matchAll(/<circle\s[^>]*?\sr="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(Math.max(...radii) * 2).toBeGreaterThan(64 * 0.7); // 지구 지름 > 캔버스 70 %(16px에서 11px 넘게)
    expect(radii.every((r) => r >= 4)).toBe(true); // 16px에서 1px 아래로 뭉개질 조각 없음
    const widths = [...svg.matchAll(/stroke-width="([\d.]+)"/g)].map((m) => Number(m[1]));
    expect(widths.length).toBeGreaterThan(0);
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(3); // 16px에서 약 0.75px 이상
  });
});
