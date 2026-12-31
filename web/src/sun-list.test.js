// 계약 13절 화면 쪽 규칙: 목록 전체를 버리는 경우(샘플로) / 그 장만 빼는 경우
import { describe, expect, it } from 'vitest';
import { parseSunRecent } from './sun-list.js';

const NOW = Date.parse('2026-11-24T06:05:00Z');
const frame = (iso) => ({ observed_at: iso, image: `/images/sun/${iso.replace(/[-:]/g, '')}.jpg` });
const good = (frames = [frame('2026-11-24T05:00:00Z'), frame('2026-11-24T05:50:00Z')]) => ({
  schema: 1, instrument: 'SDO/AIA', wavelength_a: 193, frames, credit: 'Courtesy of NASA/SDO and the AIA science team', disk_fraction: 0.79,
});

describe('parseSunRecent (계약 13절)', () => {
  it('정상 목록 → 화면 형식, 순서와 출처 유지', () => {
    const got = parseSunRecent(good(), NOW);
    expect(got.frames).toEqual([
      { url: '/images/sun/20261124T050000Z.jpg', observedAtUtc: '2026-11-24T05:00:00Z' },
      { url: '/images/sun/20261124T055000Z.jpg', observedAtUtc: '2026-11-24T05:50:00Z' },
    ]);
    expect(got.meta).toMatchObject({ instrument: 'SDO/AIA', wavelengthA: 193, diskFraction: 0.79 });
    expect(got.meta.credit).toBe('Courtesy of NASA/SDO and the AIA science team');
  });

  it.each([
    ['null(JSON 아님)', null],
    ['schema 2', { ...good(), schema: 2 }],
    ['기기 다름', { ...good(), instrument: 'SOHO/EIT' }],
    ['frames가 배열 아님', { ...good(), frames: {} }],
  ])('목록 전체를 버림: %s', (_, data) => {
    expect(parseSunRecent(data, NOW)).toBeNull();
  });

  it('형식 틀린 장(Z 없음·다른 폴더)은 그 장만 뺌', () => {
    const data = good([frame('2026-11-24T04:00:00Z'), { observed_at: '2026-11-24T04:30:00', image: '/images/sun/a.jpg' },
      { observed_at: '2026-11-24T04:40:00Z', image: '/images/earth/a.png' }, frame('2026-11-24T05:50:00Z')]);
    expect(parseSunRecent(data, NOW).frames.map((f) => f.observedAtUtc)).toEqual(['2026-11-24T04:00:00Z', '2026-11-24T05:50:00Z']);
  });

  it('남은 장이 2장 미만이면 샘플', () => {
    expect(parseSunRecent(good([frame('2026-11-24T05:50:00Z')]), NOW)).toBeNull();
    expect(parseSunRecent(good([]), NOW)).toBeNull();
  });

  it('마지막 장이 지금보다 7일 넘게 지남 → 샘플, 7일 이내 → 그대로', () => {
    const data = good();
    const last = Date.parse('2026-11-24T05:50:00Z');
    expect(parseSunRecent(data, last + 168 * 3_600_000 + 1000)).toBeNull();
    expect(parseSunRecent(data, last + 167 * 3_600_000)).not.toBeNull();
  });
});
