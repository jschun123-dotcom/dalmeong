// 계약: 위치(적경·적위)나 등급이 빈 별은 빼고, 색지수만 빈 별은 0.6으로 채운다. 결과에 (0°, 0°) 가짜 별이 없어야 한다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { parseHipTsv } from './make_stars.mjs';

const tsv = (...lines) =>
  ['#comment', 'HIP\tRAICRS\tDEICRS\tVmag\tB-V', '\tdeg\tdeg\tmag\tmag', '------\t----\t----\t----\t----', ...lines].join('\n');

describe('parseHipTsv', () => {
  it('정상 줄은 [적경, 적위, 등급, 색지수]로, 밝은 별부터', () => {
    const rows = parseHipTsv(tsv('32349\t101.28715533\t-16.71611586\t-1.44\t0.009', '91262\t279.23410832\t38.78299311\t0.03\t-0.012'));
    expect(rows).toEqual([
      [101.2872, -16.7161, -1.44, 0.01],
      [279.2341, 38.783, 0.03, -0.01],
    ]);
  });
  it('적경·적위·등급 중 하나라도 빈칸이면 뺀다 (0으로 바꾸지 않음)', () => {
    const rows = parseHipTsv(tsv(
      '1\t\t\t3.79\t0.61', // 위치 둘 다 없음
      '2\t\t10.0\t4.0\t0.5', // 적경만 없음
      '3\t10.0\t \t4.0\t0.5', // 적위 공백
      '4\t10.0\t10.0\t\t0.5', // 등급 없음
      '5\tabc\t10.0\t4.0\t0.5', // 숫자 아님
    ));
    expect(rows).toEqual([]);
  });
  it('범위 밖 좌표(적경 360° 이상, 적위 ±90° 밖)는 뺀다, 경계값 0°·±90°는 남긴다', () => {
    const rows = parseHipTsv(tsv('1\t360\t0\t4\t0.5', '2\t10\t90.5\t4\t0.5', '3\t0\t90\t4\t0.5', '4\t359.9999\t-90\t5\t0.5'));
    expect(rows).toEqual([
      [0, 90, 4, 0.5],
      [359.9999, -90, 5, 0.5],
    ]);
  });
  it('색지수만 비면 0.6으로 채운다', () => {
    expect(parseHipTsv(tsv('7\t10\t20\t4.5\t'))).toEqual([[10, 20, 4.5, 0.6]]);
  });
});

describe('저장된 별 목록 public/stars/hip_v65.json', () => {
  const { stars } = JSON.parse(readFileSync(new URL('../public/stars/hip_v65.json', import.meta.url), 'utf8'));
  it('(0°, 0°)에 쌓인 가짜 별이 없다', () => {
    expect(stars.filter(([ra, dec]) => ra === 0 && dec === 0)).toEqual([]);
  });
  it('모든 별이 좌표 범위 안, 등급 < 6.5', () => {
    for (const [ra, dec, v] of stars) {
      expect(ra >= 0 && ra < 360 && dec >= -90 && dec <= 90 && v < 6.5).toBe(true);
    }
  });
});
