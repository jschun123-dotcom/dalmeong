// #232 ③ 별자리 선·이름: IAU 88개 이름(한국어), 선 끝은 실제 별 자리, 지평선 아래·화면 밖 이름은 숨김, 망원으로 당길수록 이름이 흐려짐
import { readFileSync } from 'node:fs';
import { createSettingsStore } from './settings-store.js';
import { describe, expect, it } from 'vitest';
import { CONSTELLATION_LICENSE_URL, CONSTELLATION_LOOK, CONSTELLATIONS_KEY, constellationVectors, labelShown, loadConstellationsOn, revealTarget, saveConstellationsOn, segmentsShown, stepReveal, twinkleAt } from './constellations.js';
import { raDecToVector } from './sky.js';

const read = (p) => JSON.parse(readFileSync(new URL(p, import.meta.url), 'utf8'));
const DATA = read('../public/stars/constellations.json');
const STARS = read('../public/stars/hip_v65.json').stars; // Hipparcos 6.5등급까지
const sep = (a, b) => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) * 180 / Math.PI;

describe('자료', () => {
  it('IAU 별자리 88개(뱀자리는 머리·꼬리 두 조각), 이름은 한국어', () => {
    const ids = new Set(DATA.constellations.map((c) => c.id));
    expect(ids.size).toBe(88);
    expect(DATA.constellations.filter((c) => c.id === 'Ser')).toHaveLength(2);
    const ko = Object.fromEntries(DATA.constellations.map((c) => [c.id, c.ko]));
    expect(ko.Ori).toBe('오리온자리');
    expect(ko.UMa).toBe('큰곰자리');
    expect(ko.Cru).toBe('남십자자리');
    expect(DATA.license).toMatch(/BSD-3-Clause/);
  });
  // 알려진 예외: 큰곰자리 ξ(쌍성, 3.8등급)는 우리 별 목록(hip_v65·hip_v80)에 빠져 있음 — 선 자료가 아니라 별 목록 쪽 문제(원인 미확인, #232에 적음)
  const MISSING_IN_OUR_LIST = ['UMa 169.547,31.531'];
  it('선 끝은 모두 실제 별(Hipparcos 6.5등급까지)에서 0.1° 안', () => {
    const stars = STARS.map(([ra, dec]) => raDecToVector(ra, dec));
    const far = [];
    for (const c of DATA.constellations) {
      for (const line of c.lines) {
        for (const p of line) {
          const v = raDecToVector(...p);
          if (!stars.some((s) => sep(s, v) < 0.1)) far.push(`${c.id} ${p}`);
        }
      }
    }
    expect(far).toEqual(MISSING_IN_OUR_LIST);
  });
  it('오리온자리 선에 베텔게우스(적경 88.79°, 적위 7.41°)와 리겔(78.63°, −8.20°)이 있음', () => {
    const ori = DATA.constellations.find((c) => c.id === 'Ori').lines.flat().map((p) => raDecToVector(...p));
    expect(ori.some((v) => sep(v, raDecToVector(88.79, 7.41)) < 0.05)).toBe(true);
    expect(ori.some((v) => sep(v, raDecToVector(78.63, -8.2)) < 0.05)).toBe(true);
  });
});

describe('그리기 자료', () => {
  const { segs, labels } = constellationVectors(DATA);
  it('한 줄에 별 n개면 선분 n − 1개, 이름은 조각마다 하나', () => {
    const want = DATA.constellations.reduce((s, c) => s + c.lines.reduce((t, l) => t + l.length - 1, 0), 0);
    expect(segs).toHaveLength(want);
    expect(labels).toHaveLength(DATA.constellations.length);
  });
  it('선분은 모두 짧음(45° 안 — 적경 0°/360°를 지나는 선도 반대로 돌지 않음)', () => {
    expect(Math.max(...segs.map(([a, b]) => sep(a, b)))).toBeLessThan(45);
  });
});

describe('이름 보이기', () => {
  it('지평선 위·화면 안·카메라 앞이면 보임', () => {
    expect(labelShown([0, 0.5, -0.8], [0.2, -0.3, 0.99])).toBe(true);
  });
  it('지평선 아래, 화면 밖, 카메라 뒤는 숨김', () => {
    expect(labelShown([0, -0.1, -0.9], [0, 0, 0.99])).toBe(false);
    expect(labelShown([0, 0.5, -0.8], [0.97, 0, 0.99])).toBe(false);
    expect(labelShown([0, 0.5, -0.8], [0, -0.96, 0.99])).toBe(false);
    expect(labelShown([0, 0.5, 0.8], [0, 0, 1.01])).toBe(false);
  });
});

describe('켜고 끄기(#300 — 망원 때만 규칙 뺌)·반짝임 (#281)', () => {
  it('켜면 보임 목표(넓게 볼 때도), 끄면 숨김 목표', () => {
    expect(revealTarget(true)).toBe(1);
    expect(revealTarget(false)).toBe(0);
    expect('zoomOn' in CONSTELLATION_LOOK).toBe(false);
  });
  it('기억: 기본 꺼짐, 켜서 저장하면 다음에도 켜짐, 저장소가 없거나 고장이어도 꺼짐', () => {
    const m = new Map();
    const st = { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) };
    expect(loadConstellationsOn(st)).toBe(false);
    saveConstellationsOn(st, true);
    expect(m.get(CONSTELLATIONS_KEY)).toBe('1');
    expect(loadConstellationsOn(st)).toBe(true);
    saveConstellationsOn(st, false);
    expect(loadConstellationsOn(st)).toBe(false);
    m.set('dalmeong.constellations', '1'); // 예전 설정 칸(기본 켬)의 값은 따르지 않음
    expect(loadConstellationsOn(st)).toBe(false);
    expect(loadConstellationsOn(null)).toBe(false);
    expect(loadConstellationsOn({ getItem: () => { throw new Error('막힘'); } })).toBe(false);
  });
  it('보이는 정도는 revealSec에 걸쳐 고르게 — 한 프레임에 툭 바뀌지 않고, 목표를 넘지 않음', () => {
    expect(stepReveal(0, 1, 0.5, 2)).toBeCloseTo(0.25, 12);
    expect(stepReveal(0.9, 1, 0.5, 2)).toBe(1);
    expect(stepReveal(1, 0, 1, 2)).toBeCloseTo(0.5, 12);
    expect(stepReveal(0.1, 0, 1, 2)).toBe(0);
    expect(stepReveal(0.4, 1, -1, 2)).toBe(0.4); // 시계가 거꾸로 가도 그대로
  });
  it('선분은 자료 순서대로 하나씩 이어짐(r × 전체, 범위 밖은 자름)', () => {
    expect(segmentsShown(0, 600)).toBe(0);
    expect(segmentsShown(0.5, 600)).toBe(300);
    expect(segmentsShown(1, 600)).toBe(600);
    expect(segmentsShown(1.3, 600)).toBe(600);
    expect(segmentsShown(-1, 600)).toBe(0);
  });
  it('반짝임은 1 − 깊이 ~ 1 사이, 박자 시작은 1, 반 박자에 가장 어두움, 깊이 0이면 늘 1', () => {
    expect(twinkleAt(0, 0, 0.4, 4)).toBeCloseTo(1, 12);
    expect(twinkleAt(2, 0, 0.4, 4)).toBeCloseTo(0.6, 12);
    expect(twinkleAt(4, 0, 0.4, 4)).toBeCloseTo(1, 12);
    expect(twinkleAt(1, 0.25, 0.4, 4)).toBeCloseTo(0.6, 12); // 박자가 다른 선은 다른 때 어두움
    for (let t = 0; t < 8; t += 0.37) expect(twinkleAt(t, 0.3, 0, 4)).toBe(1);
  });
});

describe('별자리 자료 라이선스 전문 함께 배포(Codex 1941866 ①)', () => {
  it('public 아래 그 주소에 BSD-3-Clause 전문(저작권·세 조건·면책문)', () => {
    const txt = readFileSync(new URL(`../public${CONSTELLATION_LICENSE_URL}`, import.meta.url), 'utf8');
    expect(txt).toContain('Copyright (c) 2015, Olaf Frohn');
    expect(txt).toContain('Redistributions of source code must retain the above copyright notice');
    expect(txt).toContain('Redistributions in binary form must reproduce the above copyright notice');
    expect(txt).toContain('Neither the name of the copyright holder');
    expect(txt).toContain('THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS"');
  });
});

describe('별자리 켜짐 저장은 내 설정 기억하기를 켰을 때만(계약 21절, #300 Codex 7c5379e 지적 3)', () => {
  const fakeLocal = () => {
    const m = new Map();
    return { m, getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k),
      get length() { return m.size; }, key: (i) => [...m.keys()][i] ?? null };
  };
  it('기억하기 꺼짐(기본): 이번 접속에서는 켜짐 유지, 브라우저에는 안 남아 다음 접속은 꺼짐', () => {
    const local = fakeLocal();
    const s = createSettingsStore(local);
    saveConstellationsOn(s.storage, true);
    expect(loadConstellationsOn(s.storage)).toBe(true);
    expect(local.m.has(CONSTELLATIONS_KEY)).toBe(false);
    expect(loadConstellationsOn(createSettingsStore(local).storage)).toBe(false);
  });
  it('기억하기 켜짐: 다음 접속도 켜짐 / 기억하기를 끄면 저장값 삭제, 이번 접속은 켜짐 그대로', () => {
    const local = fakeLocal();
    const s = createSettingsStore(local);
    s.setRemember(true);
    saveConstellationsOn(s.storage, true);
    expect(loadConstellationsOn(createSettingsStore(local).storage)).toBe(true);
    s.setRemember(false);
    expect(local.m.has(CONSTELLATIONS_KEY)).toBe(false);
    expect(loadConstellationsOn(s.storage)).toBe(true);
    expect(loadConstellationsOn(createSettingsStore(local).storage)).toBe(false);
  });
});
