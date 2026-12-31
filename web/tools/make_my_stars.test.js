// 계약(#241): IAU-CSN 줄에서 HIP 번호·이름·바이어를 읽고, Hipparcos 줄은 위치·등급이 비면 빼며 시차·색지수가 비면 null(0으로 바꾸지 않음).
import { describe, expect, it } from 'vitest';
import { parseIauCsn, parseMyStars, trimRow } from './make_my_stars.mjs';

const CSN = [
  '# comment',
  '#Name/ASCII       Name/Diacritics   Designation  ID    ID    Con #    WDS_J       mag  bnd  HIP     HD  RA(J2000)  Dec(J2000) Date       Notes',
  'Acamar            Acamar            HR 897       tet01 θ1    Eri A    02583-4018  2.88  V  13847  18622  44.565311 -40.304672 2016-07-20 *',
  'Polaris Australis Polaris Australis HR 7228      sig   σ     Oct _    _           5.45  V 104382 177482 317.195164 -88.956499 2017-09-05 ',
  'Absolutno         Absolutno         XO-5         _     _     Lyn _    _          11.95  G      _      _ 116.716506  39.094572 2019-12-17 ',
].join('\n');

const tsv = (...lines) => ['#c', 'HIP\tRAICRS\tDEICRS\tVmag\tB-V\tPlx\te_Plx\tSpType', '\tdeg', '---', ...lines].join('\n');

describe('parseIauCsn', () => {
  it('HIP 번호 → 이름·바이어(끝의 * 표시·여러 낱말 이름도), HIP 없는 줄은 뺌', () => {
    const m = parseIauCsn(CSN);
    expect(m.get(13847)).toEqual({ name: 'Acamar', bayer: 'θ1 Eri' });
    expect(m.get(104382)).toEqual({ name: 'Polaris Australis', bayer: 'σ Oct' });
    expect(m.size).toBe(2);
  });
});

describe('parseMyStars', () => {
  it('[hip, 적경, 적위, 등급, 색지수, 시차, 시차 오차, 이름, 바이어], 밝은 별부터', () => {
    const rows = parseMyStars(tsv('13847\t44.56531\t-40.30467\t2.88\t0.128\t20.22\t0.53\tA4III', '88\t0.26916\t-48.80986\t5.71\t\t\t\tG8III'),
      new Map([[13847, { name: 'Acamar', bayer: 'θ1 Eri' }]]));
    expect(rows).toEqual([
      [13847, 44.5653, -40.3047, 2.88, 0.128, 20.22, 0.53, 'Acamar', 'θ1 Eri'],
      [88, 0.2692, -48.8099, 5.71, null, null, null, null, null],
    ]);
  });
  it('위치나 등급이 비면 뺀다', () => {
    expect(parseMyStars(tsv('1\t\t10\t3\t0.5\t1\t1\tX', '2\t10\t10\t\t0.5\t1\t1\tX'))).toEqual([]);
  });
});

describe('trimRow (#295)', () => {
  it('줄 끝의 null만 떼고, 가운데 null은 둠', () => {
    expect(trimRow([88, 0.2, -48.8, 5.71, null, null, null, null, null])).toEqual([88, 0.2, -48.8, 5.71]);
    expect(trimRow([1, 2, 3, 4, 0.5, null, null, 'Acamar', null])).toEqual([1, 2, 3, 4, 0.5, null, null, 'Acamar']);
    expect(trimRow([1, 2, 3, 0, 0])).toEqual([1, 2, 3, 0, 0]); // 0은 빈칸이 아님
  });
});
