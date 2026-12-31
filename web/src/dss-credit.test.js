// 계약(#385): DSS 사진 출처가 docs/research/dss-noncommercial.md의 요구 항목을 모두 갖춤.
// 요구 = CC BY-NC-SA 4.0 3(a)(1) 표시 의무(만든 이·저작권 고지·라이선스·보증 없음·원본 링크·바꾼 것) + STScI 공식 출처 문단.
// 기대 문구는 1차 자료 원문(STScI mission-acknowledgements DSS 절, dss/copyright.html) 그대로.
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { DSS_CREDIT, MY_STAR_SOURCES } from './sources.js';
import { HIPS } from './hips.js';

const main = readFileSync(new URL('./main.js', import.meta.url), 'utf8');
const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

describe('STScI 공식 출처 문단(mission-acknowledgements DSS 절)', () => {
  it('문단 4개: 표준 문단 + POSS-I·POSS-II·UK Schmidt 건판 문단', () => {
    expect(DSS_CREDIT.ack).toHaveLength(4);
    expect(DSS_CREDIT.ack[0]).toMatch(/^The Digitized Sky Survey was produced at the Space Telescope Science Institute under U\.S\. Government grant NAG W–2166\. /);
    expect(DSS_CREDIT.ack[0]).toMatch(/processed into the present compressed digital form with the permission of these institutions\.$/);
    expect(DSS_CREDIT.ack[1]).toMatch(/^The National Geographic Society – Palomar Observatory Sky Atlas \(POSS-I\)/);
    expect(DSS_CREDIT.ack[2]).toMatch(/^The Second Palomar Observatory Sky Survey \(POSS-II\)/);
    expect(DSS_CREDIT.ack[3]).toMatch(/^The UK Schmidt Telescope was operated by the Royal Observatory Edinburgh/);
    expect(DSS_CREDIT.ackUrl).toBe('https://archive.stsci.edu/publishing/mission-acknowledgements');
  });
});

describe('표시 의무(CC BY-NC-SA 4.0 3(a)(1))', () => {
  it('저작권 고지: 건판별 권리자 4곳, 모두 copyright (c)', () => {
    const who = ['UK SERC/PPARC', 'Anglo-Australian Observatory Board', 'California Institute of Technology', 'Association of Universities for Research in Astronomy'];
    expect(DSS_CREDIT.holders).toHaveLength(4);
    who.forEach((w, i) => {
      expect(DSS_CREDIT.holders[i].text).toContain(w);
      expect(DSS_CREDIT.holders[i].text).toMatch(/^copyright \(c\) \d{4}-\d{4}/);
    });
  });
  it('라이선스 이름·링크·법률 문구, 망원 시험판과 같은 라이선스', () => {
    expect(DSS_CREDIT.license).toEqual({ name: 'CC BY-NC-SA 4.0', url: 'https://creativecommons.org/licenses/by-nc-sa/4.0/' });
    expect(HIPS.license).toEqual(DSS_CREDIT.license);
    expect(DSS_CREDIT.legalUrl).toBe('https://creativecommons.org/licenses/by-nc-sa/4.0/legalcode.en');
  });
  it('보증 없음(5절)·원본 안내 링크·비영리 이용', () => {
    expect(DSS_CREDIT.asIs).toContain('있는 그대로');
    expect(DSS_CREDIT.asIs).toContain('5절');
    expect(DSS_CREDIT.copyrightUrl).toBe('https://archive.stsci.edu/dss/copyright.html');
    expect(DSS_CREDIT.use).toContain('비영리');
    expect(DSS_CREDIT.use).toContain('광고·결제·후원 없음');
  });
  it('바꾼 것: 앞선 가공(CDS)과 우리 가공(다시 펴서 붙임)', () => {
    expect(DSS_CREDIT.previous).toBe('Colored & Healpixed by CDS');
    expect(HIPS.staged).toContain('하늘 구에 다시 펴서 붙임');
    expect(HIPS.staged).toContain('바탕 조금 뺌'); // #377 검은 기준점도 가공
    expect(HIPS.staged).toContain('확대할수록(×50~×190) 옅어짐'); // #390 Q182·#396 배율 옅어짐
    expect(HIPS.staged).toContain('흐린 채 서서히 떠오름'); // #396 흐림 떠오르기도 가공
    expect(HIPS.credit).toContain('STScI/NASA');
    expect(HIPS.credit).toContain('CDS');
  });
});

describe('출처 패널에 실제로 그림', () => {
  it('DSS 묶음은 자세한 출처·계산(접힘) 안, 한 번 더 접힘', () => {
    const more = html.slice(html.indexOf('<details id="credits-more">'), html.indexOf('id="credits-observatory"'));
    expect(more).toContain('<details id="credit-dss"></details>');
    expect(main).toContain("fillDssCredit(el('credit-dss'))");
  });
  it('fillDssCredit가 요구 항목을 모두 넣음', () => {
    const fn = main.slice(main.indexOf('function fillDssCredit'), main.indexOf('function fillCredits'));
    for (const k of ['license.url', 'license.name', 'legalUrl', 'use', 'asIs', 'copyrightUrl', 'previous', 'holders', 'ack', 'ackUrl']) {
      expect(fn).toContain(`DSS_CREDIT.${k}`);
    }
  });
  it('망원 출처 한 줄: 라이선스 링크·가공·있는 그대로·자세한 곳 안내', () => {
    const fn = main.slice(main.indexOf('function setHipsCredit'), main.indexOf('function stepHips'));
    expect(fn).toContain('credit.license.url');
    expect(fn).toContain('credit.staged');
    expect(fn).toContain('있는 그대로 제공');
    expect(fn).toContain("'DSS 사진'");
  });
  it('내 별 카드 사진도 같은 DSS 원본 안내', () => {
    expect(MY_STAR_SOURCES.photo.link).toBe(DSS_CREDIT.copyrightUrl);
  });
});
