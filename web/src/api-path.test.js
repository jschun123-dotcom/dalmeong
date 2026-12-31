// #153: 화면이 api를 부르는 주소는 모두 `/api/`로 시작한다.
// 배포 앞단 caddy는 `/api/*`만 api로 넘기고 접두를 뗀다 → 계약 경로(`/forecast` 3절, `/observatory` 15절)는 `/api` 뒤에 붙는다.
// 그 밖의 같은 출처 경로는 `/room/`(room), `/images/`(정적 사진)뿐이고, 나머지는 web(정적 파일)으로 간다.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import viteConfig from '../vite.config.js';
import { API_BASE, FORECAST_URL, OBSERVATORY_URL, SOLAR_WIND_URL, apiUrl } from './api-path.js';

const SRC = fileURLToPath(new URL('.', import.meta.url));
const API_PATHS = ['/forecast', '/observatory', '/solar-wind']; // 계약에 있는 밖에 공개된 api 경로

function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return sources(p);
    return e.name.endsWith('.js') && !e.name.endsWith('.test.js') ? [p] : [];
  });
}
// 주석 줄(//, /* */ 안의 * 줄)은 설명이라 뺀다 — 코드만 본다
const codeOnly = (text) => text.split('\n').filter((l) => !/^\s*(\/\/|\/\*|\*)/.test(l)).join('\n');

describe('api 주소', () => {
  it('접두는 /api, 계약 경로를 그 뒤에 붙임', () => {
    expect(API_BASE).toBe('/api');
    expect(FORECAST_URL).toBe('/api/forecast');
    expect(OBSERVATORY_URL).toBe('/api/observatory');
    expect(SOLAR_WIND_URL).toBe('/api/solar-wind');
    expect(apiUrl('/solar-wind')).toBe('/api/solar-wind');
  });
  it("'/'로 시작하지 않는 경로는 거절(‘/apiforecast’ 같은 주소를 막음)", () => {
    expect(() => apiUrl('forecast')).toThrow();
    expect(() => apiUrl(undefined)).toThrow();
  });
});

describe('화면 소스 전체', () => {
  const files = sources(SRC).map((p) => ({ p, text: codeOnly(readFileSync(p, 'utf8')) }));

  it('fetch에 바로 쓴 같은 출처 주소는 /api/·/room/·/images/로 시작하거나 정적 파일', () => {
    const bad = [];
    for (const { p, text } of files) {
      for (const m of text.matchAll(/fetch\(\s*['"`](\/[^'"`]*)['"`]/g)) {
        const url = m[1];
        const ok = /^\/(api|room|images)\//.test(url) || /\.[a-z0-9]+$/i.test(url.split('?')[0]);
        if (!ok) bad.push(`${p}: ${url}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('계약 api 경로를 접두 없이 문자열로 쓴 곳이 없음(api-path.js만 만든다)', () => {
    const bad = [];
    for (const { p, text } of files) {
      if (p.endsWith('api-path.js')) continue;
      for (const path of API_PATHS) {
        if (new RegExp(`['"\`]${path}(\\?[^'"\`]*)?['"\`]`).test(text)) bad.push(`${p}: ${path}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('예보·관측소를 부르는 곳은 api-path의 상수를 씀', () => {
    const text = (rel) => files.find((f) => f.p.endsWith(rel)).text;
    expect(text('main.js')).toMatch(/fetch\(FORECAST_URL[,)]/);
    expect(text(join('observatory', 'page.js'))).toMatch(/fetch\(OBSERVATORY_URL[,)]/);
    expect(text('main.js')).toMatch(/fetch\(SOLAR_WIND_URL[,)]/);
  });
});

describe('개발 서버 프록시(caddy와 같은 규칙)', () => {
  const proxy = viteConfig.server.proxy;
  const key = Object.keys(proxy).find((k) => new RegExp(k).test('/api/forecast'));
  it('/api/ 로 시작하는 주소만 api로, 접두를 뗌', () => {
    expect(key).toBeTruthy();
    expect(new RegExp(key).test('/api-path.js')).toBe(false); // 모듈 파일은 넘기지 않음
    expect(proxy[key].rewrite('/api/forecast')).toBe('/forecast');
    expect(proxy[key].rewrite('/api/observatory?x=1')).toBe('/observatory?x=1');
  });
});
