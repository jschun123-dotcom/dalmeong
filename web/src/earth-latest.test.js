// 지구 '지금' 사진 계약(contracts-1A.md 6절, #79): latest.json을 쓰거나 샘플로, 구석 표시·출처 문구.
import { describe, expect, it } from 'vitest';
import { earthCaption, earthCreditText, earthMiddayFromRecent, earthNowFromLatest, earthSample } from './earth-latest.js';
import { subsolarPoint } from './aurora-geo.js';
import { EARTH_SAMPLE } from './sources.js';

const MIN = 60_000;
const OBS = Date.parse('2026-11-24T05:50:00Z'); // = 14:50 KST
const latest = (o = {}) => ({
  schema: 1,
  satellite: 'Himawari-9',
  product: 'True Color Reproduction',
  observed_at: '2026-11-24T05:50:00Z',
  fetched_at: '2026-11-24T06:06:41Z',
  image: '/images/earth/20261124T055000Z.png',
  width: 1100,
  height: 1100,
  source: { name: 'Meteorological Satellite Center of JMA', url: 'https://www.data.jma.go.jp/mscweb/data/himawari/', via: 'NICT himawari8.nict.go.jp' },
  credit: 'JMA, NOAA/NESDIS, CSU/CIRA',
  edited: true,
  edits: ['tiles joined', 'resized', 'mapped onto a 3D sphere'],
  ...o,
});

describe('earthNowFromLatest: 쓸 수 있는 최신 사진', () => {
  it('그 사진 한 장(1100px), 촬영 시각·출처, 확대 타일 없음, 위성 위치는 그대로', () => {
    const p = earthNowFromLatest(latest(), OBS + 16 * MIN);
    expect(p.live).toBe(true);
    expect(p.observedAtUtc).toBe('2026-11-24T05:50:00Z');
    expect(p.preview).toEqual({ url: '/images/earth/20261124T055000Z.png', px: 1100 });
    expect(p.full).toBeNull();
    expect(p.tiles).toBeNull();
    expect(p.source).toBe('JMA, NOAA/NESDIS, CSU/CIRA');
    expect(p.longitudeDeg).toBe(EARTH_SAMPLE.longitudeDeg);
    expect(p.diskFraction).toBe(EARTH_SAMPLE.diskFraction);
  });
});

describe('earthNowFromLatest: 못 쓰면 null(샘플로)', () => {
  const bad = {
    'JSON 아님': null,
    'schema 2': latest({ schema: 2 }),
    'satellite 다름': latest({ satellite: 'GOES-18' }),
    'observed_at Z 없음': latest({ observed_at: '2026-11-24T05:50:00' }),
    'observed_at 깨짐': latest({ observed_at: 'now Z' }),
    'image 없음': latest({ image: undefined }),
    'image 다른 경로': latest({ image: '/elsewhere/20261124T055000Z.png' }),
    'image 이름 규칙 밖': latest({ image: '/images/earth/latest.png' }),
    'image 다른 형식(webp)': latest({ image: '/images/earth/20261124T055000Z.webp' }),
    'width 없음': latest({ width: undefined }),
  };
  for (const [why, json] of Object.entries(bad)) it(why, () => expect(earthNowFromLatest(json, OBS + MIN)).toBeNull());
  it('24시간 넘게 지난 사진은 샘플로, 정확히 24시간은 씀', () => {
    expect(earthNowFromLatest(latest(), OBS + 24 * 60 * MIN + 1000)).toBeNull();
    expect(earthNowFromLatest(latest(), OBS + 24 * 60 * MIN)).not.toBeNull();
  });
});

describe('earthCaption: 구석 짧은 표시(계약 6절)', () => {
  const p = earthNowFromLatest(latest(), OBS);
  it('"히마와리-9 · 14:50 촬영"(KST)', () => expect(earthCaption(p, OBS + 16 * MIN)).toBe('히마와리-9 · 14:50 촬영'));
  it('촬영 후 59:59는 보통, 60:00이면 "사진 갱신 지연"', () => {
    expect(earthCaption(p, OBS + 60 * MIN - 1000)).toBe('히마와리-9 · 14:50 촬영');
    expect(earthCaption(p, OBS + 60 * MIN)).toBe('히마와리-9 · 14:50 촬영 · 사진 갱신 지연');
  });
  it('샘플은 날짜와 "샘플"을 붙여 지금 사진으로 오인하지 않게(갱신 지연은 붙이지 않음)', () => {
    expect(earthCaption(earthSample(), OBS)).toBe('히마와리-9 · 11/18 12:00 촬영 (샘플)');
  });
});

describe('earthCreditText: 출처 패널', () => {
  it('실제: 촬영 시각(KST)·JMA 출처·가공 문구, 샘플이면 샘플', () => {
    const live = earthCreditText(earthNowFromLatest(latest(), OBS));
    expect(live).toContain('실제 관측 사진, 2026-11-24 14:50 KST 촬영');
    expect(live).toContain('JMA 기상위성센터 웹사이트 (JMA, NOAA/NESDIS, CSU/CIRA)');
    expect(live).toContain('가공');
    expect(live).not.toContain('샘플');
    expect(earthCreditText(earthSample())).toContain('샘플');
  });
});

describe('계약 18절: 지구 사진 JPEG(PNG에서 넘어가는 동안 둘 다)', () => {
  it.each(['jpg', 'png'])('%s 사진을 받음', (ext) => {
    const p = earthNowFromLatest(latest({ image: `/images/earth/20261124T055000Z.${ext}` }), OBS + 16 * MIN);
    expect(p.preview.url).toBe(`/images/earth/20261124T055000Z.${ext}`);
  });
});

describe('earthMiddayFromRecent: 바탕은 가장 최근 한낮 사진(#79, 하나의 시계)', () => {
  // 계약 10절 예: 기준 05:50, 24시간 매시 정각 + 기준 = 25장
  const now = Date.parse('2026-11-24T06:06:00Z');
  const frames = [];
  for (let h = 24; h >= 1; h--) {
    const t = new Date(Date.parse('2026-11-24T06:00:00Z') - h * 3_600_000).toISOString().replace('.000Z', 'Z');
    frames.push({ observed_at: t, image: `/images/earth/${t.replace(/[-:]/g, '').replace('Z', 'Z')}.jpg` });
  }
  frames.push({ observed_at: '2026-11-24T05:50:00Z', image: '/images/earth/20261124T055000Z.jpg' });
  const recent = (over = {}) => ({ schema: 1, satellite: 'Himawari-9', width: 1100, frames, credit: 'JMA, NOAA/NESDIS, CSU/CIRA', source: { via: 'NICT' }, ...over });
  // 기대값은 규칙에서: 해 바로 아래 경도가 위성 경도(140.7°E)에 가장 가까운 장
  const wrap = (x) => ((((x + 180) % 360) + 360) % 360) - 180;
  const expected = frames.reduce((best, f) => {
    const d = Math.abs(wrap(subsolarPoint(new Date(f.observed_at)).lonDeg - EARTH_SAMPLE.longitudeDeg));
    return !best || d < best.d ? { f, d } : best;
  }, null).f;

  it('25장 중 위성 아래가 한낮에 가장 가까운 장을 바탕으로, 30분 안', () => {
    const p = earthMiddayFromRecent(recent(), now);
    expect(p.observedAtUtc).toBe(expected.observed_at);
    expect(p.preview).toEqual({ url: expected.image, px: 1100 });
    expect(p.live).toBe(true);
    expect(p.midday).toBe(true);
    const d = Math.abs(wrap(subsolarPoint(new Date(p.observedAtUtc)).lonDeg - EARTH_SAMPLE.longitudeDeg));
    expect(d).toBeLessThanOrEqual(7.5 + 0.5); // 정각 사진이라 한낮에서 30분(7.5°) 안
    expect(p.newestAtUtc).toBe('2026-11-24T05:50:00Z');
  });
  it('가장 최근 장(밤 쪽일 수 있음)이 아니라 한낮 장', () => {
    expect(earthMiddayFromRecent(recent(), now).observedAtUtc).not.toBe('2026-11-24T05:50:00Z');
  });
  it('계약 10절 받는 법: 목록이 틀리면·24시간 넘게 지났으면·남은 장이 없으면 null(샘플로)', () => {
    expect(earthMiddayFromRecent(null, now)).toBeNull();
    expect(earthMiddayFromRecent(recent({ schema: 2 }), now)).toBeNull();
    expect(earthMiddayFromRecent(recent({ satellite: 'GOES-18' }), now)).toBeNull();
    expect(earthMiddayFromRecent(recent({ frames: {} }), now)).toBeNull();
    expect(earthMiddayFromRecent(recent({ frames: [] }), now)).toBeNull();
    expect(earthMiddayFromRecent(recent(), Date.parse('2026-11-25T05:50:01Z'))).toBeNull();
    expect(earthMiddayFromRecent(recent(), Date.parse('2026-11-25T05:49:00Z'))).not.toBeNull();
  });
  it('형식 틀린 장(Z 없음·다른 폴더)은 그 장만 뺌', () => {
    const bad = [{ ...expected, observed_at: expected.observed_at.replace('Z', '') }, { ...expected, image: '/elsewhere/x.jpg' }];
    const rest = frames.filter((f) => f !== expected);
    const p = earthMiddayFromRecent(recent({ frames: [...bad, ...rest] }), now);
    expect(p.observedAtUtc).not.toBe(expected.observed_at);
  });
  it('구석 표시: 한낮 사진 날짜·시각, 갱신 지연은 목록의 가장 최근 장으로', () => {
    const p = earthMiddayFromRecent(recent(), now);
    expect(earthCaption(p, now)).toMatch(/^히마와리-9 · \d\d\/\d\d \d\d:\d\d 한낮 사진$/);
    expect(earthCaption(p, Date.parse('2026-11-24T06:50:00Z'))).toMatch(/사진 갱신 지연$/);
  });
  it("출처 패널: '지구 바탕은 가장 최근 한낮 사진'", () => {
    expect(earthCreditText(earthMiddayFromRecent(recent(), now))).toContain('지구 바탕은 가장 최근 한낮 사진');
    expect(earthCreditText(earthSample())).toContain('지구 바탕은 가장 최근 한낮 사진');
  });
});
