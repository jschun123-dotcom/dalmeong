// 계약(#391): 사진 속 별 묻기 — 주소(VizieR ASU 규칙), 응답 읽기(실제 CfA 응답 11/27 그대로 일부), 여러 개면 가장 밝은 별,
// 숫자는 목록 값 그대로(광년만 계산 = pc × 3.26156), 같은 자리 기억·앞 요청 취소·거울 차례·6초 제한.
import { describe, expect, it, vi } from 'vitest';
import { PHOTO_STAR, createStarLookup, lookupRadiusArcsec, parseVizierTsv, photoStarCard, pickPhotoStar, sepArcsec, vizierUrl } from './photo-star.js';

// vizier.cfa.harvard.edu, -c=270 -25, -c.rs=8 (11/27 00:26 KST) — 머리글 일부 줄임, 값 줄은 그대로
const TSV = [
  '#', '#   VizieR Astronomical Server vizier.cfa.harvard.edu', '#',
  '#RESOURCE=yCat_1355', '#Table\tI_355_gaiadr3:',
  '_r\tSource\tRA_ICRS\tDE_ICRS\tGmag\tPlx',
  'arcsec\t \tdeg\tdeg\tmag\tmas',
  '-----\t-------------------\t---------------\t---------------\t---------\t---------',
  '2.208\t4064471833070213248\t269.99935215241\t-24.99982241898\t         \t   0.7770',
  '3.744\t4064471833070209920\t270.00095172694\t-24.99941912447\t20.536276\t  -1.0828',
  '6.633\t4064471833071999616\t270.00184968144\t-24.99923517529\t21.094465\t',
  '7.025\t4064471828749441280\t270.00160943267\t-25.00129642471\t14.818081\t   0.6176',
  '7.081\t4064471833066164992\t269.99822732368\t-24.99886532775\t18.515451\t  -0.2123',
  '', '',
  '#RESOURCE=yCat_1352', '#Table\tI_352_gedr3dis:',
  '_r\tSource\tRA_ICRS\tDE_ICRS\trgeo',
  'arcsec\t \tdeg\tdeg\tpc',
  '-----\t-------------------\t---------------\t---------------\t---------------',
  '2.208\t4064471833070213248\t269.99935215241\t-24.99982241898\t  4271.83936000',
  '3.744\t4064471833070209920\t270.00095172694\t-24.99941912447\t  5584.60840000',
  '7.025\t4064471828749441280\t270.00160943267\t-25.00129642471\t  1509.21436000',
  '7.081\t4064471833066164992\t269.99822732368\t-24.99886532775\t  7114.02295000',
  '',
].join('\n');
const EMPTY = '#\n#   VizieR Astronomical Server vizier.cfa.harvard.edu\n#\n#INFO\tQUERY_STATUS=OK\n';

describe('주소와 반지름', () => {
  it('두 목록을 한 번에, 가까운 순, 반지름 ″', () => {
    const u = new URL(vizierUrl('https://vizier.cfa.harvard.edu', 270, -25, 8));
    expect(u.origin + u.pathname).toBe('https://vizier.cfa.harvard.edu/viz-bin/asu-tsv');
    expect(u.searchParams.get('-source')).toBe('I/355/gaiadr3 I/352/gedr3dis');
    expect(u.searchParams.get('-c')).toBe('270.000000 -25.000000');
    expect(u.searchParams.get('-c.rs')).toBe('8.00');
    expect(u.searchParams.get('-sort')).toBe('_r');
    expect(u.searchParams.get('-out').split(',')).toEqual(expect.arrayContaining(['Source', 'Gmag', 'rgeo', 'RA_ICRS', 'DE_ICRS']));
    expect(new URL(vizierUrl('https://x', 10, 5, 3)).searchParams.get('-c')).toBe('10.000000 +5.000000'); // 북쪽은 + 붙임(ASU 좌표 규칙)
  });
  it('화면 12픽셀을 각도로, 2″~60″', () => {
    expect(lookupRadiusArcsec(0.6, 900)).toBeCloseTo((0.6 * 3600 / 900) * 12, 6); // ×100쯤: 28.8″
    expect(lookupRadiusArcsec(0.15, 900)).toBeCloseTo(7.2, 6);
    expect(lookupRadiusArcsec(0.01, 900)).toBe(PHOTO_STAR.minArcsec);
    expect(lookupRadiusArcsec(15, 900)).toBe(PHOTO_STAR.maxArcsec);
  });
});

describe('응답 읽기와 고르기', () => {
  it('Gaia 표와 거리 표를 나눠 읽음 — 번호는 19자리 글자 그대로', () => {
    const { stars, distPc } = parseVizierTsv(TSV);
    expect(stars).toHaveLength(5);
    expect(stars[3]).toEqual({ source: '4064471828749441280', raDeg: 270.00160943267, decDeg: -25.00129642471, gmag: 14.818081, plxMas: 0.6176, rArcsec: 7.025 });
    expect(stars[0].gmag).toBeNull(); // 빈 칸 = 목록에 없음
    expect(stars[2].plxMas).toBeNull();
    expect(distPc.get('4064471828749441280')).toBe(1509.21436);
    expect(distPc.has('4064471833071999616')).toBe(false); // 시차 없는 별은 거리 표에 없음
  });
  it('여러 개면 가장 밝은 별(가장 가까운 별이 아니어도), 나머지 수', () => {
    const p = pickPhotoStar(parseVizierTsv(TSV));
    expect(p.star.source).toBe('4064471828749441280');
    expect(p.distPc).toBe(1509.21436);
    expect(p.others).toBe(4);
  });
  it('등급이 모두 없으면 가장 가까운 별, 없으면 null', () => {
    const p = pickPhotoStar({ stars: [{ source: '1', raDeg: 0, decDeg: 0, gmag: null, rArcsec: 5 }, { source: '2', raDeg: 0, decDeg: 0, gmag: null, rArcsec: 1 }], distPc: new Map() });
    expect(p.star.source).toBe('2');
    expect(p.distPc).toBeNull();
    expect(pickPhotoStar(parseVizierTsv(EMPTY))).toBeNull();
    expect(pickPhotoStar(parseVizierTsv('<html>error</html>'))).toBeNull();
  });
});

describe('카드 글', () => {
  it('목록 값 그대로 + 광년은 계산 표시', () => {
    const c = photoStarCard('ok', pickPhotoStar(parseVizierTsv(TSV)));
    expect(c.title).toBe('사진 속 별');
    expect(c.lines[0]).toBe('Gaia DR3 4064471828749441280');
    expect(c.lines[1]).toBe('밝기 G 14.82등급');
    // 1509.21436 pc × 3.26156 = 4922.4 광년 → 유효 숫자 3자리 4,920
    expect(c.lines[2]).toBe('거리 약 4,920광년(목록 1,509 pc, 광년은 계산)');
    expect(c.lines).toContain('가까이 별 4개 더(가장 밝은 별을 보임)');
    expect(c.lines.at(-1)).toBe('목록: Gaia DR3 (ESA/Gaia/DPAC), CDS/VizieR');
  });
  it('거리·밝기가 없으면 "목록에 없음", 묻는 중·실패·없음', () => {
    const c = photoStarCard('ok', { star: { source: '9', gmag: null }, distPc: null, others: 0 });
    expect(c.lines).toEqual(['Gaia DR3 9', '밝기: 목록에 없음', '거리: 목록에 없음', '목록: Gaia DR3 (ESA/Gaia/DPAC), CDS/VizieR']);
    expect(photoStarCard('loading').lines[0]).toMatch('묻는 중');
    expect(photoStarCard('fail').lines[0]).toBe('별 목록이 답하지 않아요');
    expect(photoStarCard('none').lines[0]).toBe('이 자리에는 목록에 있는 별이 없어요');
  });
});

const res = (text, ok = true, status = 200) => ({ ok, status, text: async () => text });

describe('묻기', () => {
  it('같은 자리는 다시 묻지 않음, 먼 자리는 묻음', async () => {
    const fetchFn = vi.fn(async () => res(TSV));
    const L = createStarLookup({ fetchFn });
    const a = await L.lookup({ raDeg: 270, decDeg: -25, rArcsec: 8 });
    expect(a.state).toBe('ok');
    const b = await L.lookup({ raDeg: 270 + 1 / 3600 / Math.cos(25 * Math.PI / 180), decDeg: -25, rArcsec: 8 }); // 1″ 옆
    expect(b.cached).toBe(true);
    expect((await L.lookup({ raDeg: 270, decDeg: -25, rArcsec: 8.3 })).cached).toBe(true); // 시야가 조금 넓어져도 같은 자리
    expect(fetchFn).toHaveBeenCalledTimes(1);
    await L.lookup({ raDeg: 270, decDeg: -25 + 5 / 3600, rArcsec: 8 }); // 5″ 옆(반지름 8″의 1/4 = 2″ 밖)
    expect(fetchFn).toHaveBeenCalledTimes(2);
    expect((await L.lookup({ raDeg: 270, decDeg: -25 + 5 / 3600 + 9 / 3600, rArcsec: 40 })).cached).toBeUndefined(); // 반지름이 더 크면 다시(앞 답보다 넓게 봄)
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect((await L.lookup({ raDeg: 270, decDeg: -25 + 5 / 3600 + 18 / 3600, rArcsec: 40 })).cached).toBe(true); // 반지름 40″의 1/4 = 10″ 안
    expect(fetchFn).toHaveBeenCalledTimes(3);
    expect(sepArcsec({ raDeg: 0, decDeg: 0 }, { raDeg: 0, decDeg: 1 / 3600 })).toBeCloseTo(1, 4);
  });
  it('넓게 받은 답을 좁혀 누르면 지금 반지름 안 별만 다시 골라 고름(요청 없이)', async () => {
    const fetchFn = vi.fn(async () => res(TSV));
    const L = createStarLookup({ fetchFn });
    const wide = await L.lookup({ raDeg: 270, decDeg: -25, rArcsec: 40 });
    expect(wide.pick.star.source).toBe('4064471828749441280'); // 7.0″, G 14.82 — 넓게 보면 가장 밝은 별
    const narrow = await L.lookup({ raDeg: 270, decDeg: -25, rArcsec: 5 }); // 5″ 안: 2.2″(등급 없음)·3.7″(G 20.54)만
    expect(narrow.cached).toBe(true);
    expect(narrow.pick.star.source).toBe('4064471833070209920');
    expect(narrow.pick.others).toBe(1);
    expect(narrow.pick.distPc).toBe(5584.6084);
    expect(fetchFn).toHaveBeenCalledTimes(1);
    expect((await L.lookup({ raDeg: 270, decDeg: -25, rArcsec: 2 })).state).toBe('none'); // 2″ 안에는 없음
  });
  it('넓게 묻는 중에 좁혀 누르면 함께 기다리지 않고 다시 묻음', async () => {
    let first = true;
    const fetchFn = vi.fn((url, { signal }) => {
      if (first) { first = false; return new Promise((_, rej) => signal.addEventListener('abort', () => rej(new DOMException('abort', 'AbortError')))); }
      return Promise.resolve(res(TSV));
    });
    const L = createStarLookup({ fetchFn });
    const a = L.lookup({ raDeg: 270, decDeg: -25, rArcsec: 40 });
    const b = L.lookup({ raDeg: 270, decDeg: -25, rArcsec: 8 });
    expect((await a).state).toBe('aborted');
    expect((await b).state).toBe('ok');
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
  it('50개에서 잘리면 카드에 "일부만" 표시, 좁혀 누르면 다시 묻음', async () => {
    // 가까운 순으로 받은 별 k개(0.5″ 간격, 멀수록 밝음 — 잘린 밖에 더 밝은 별이 있을 수 있는 모양). 응답이 maxRows개면 VizieR가 자른 것
    const row = (k) => { const r = 0.5 + k * 0.5; return [r.toFixed(3), `40644718330${String(k).padStart(8, '0')}`, '270.00000000000', (-25 + r / 3600).toFixed(11), (20 - k * 0.1).toFixed(6), ''].join('\t'); };
    const many = (n) => ['#', '#   VizieR Astronomical Server vizier.cfa.harvard.edu', '#', '_r\tSource\tRA_ICRS\tDE_ICRS\tGmag\tPlx', 'arcsec\t \tdeg\tdeg\tmag\tmas', '------\t-\t-\t-\t-\t-', ...Array.from({ length: n }, (_, k) => row(k)), ''].join('\n');
    const fetchFn = vi.fn(async () => res(many(PHOTO_STAR.maxRows)));
    const L = createStarLookup({ fetchFn });
    const a = await L.lookup({ raDeg: 270, decDeg: -25, rArcsec: 60 });
    expect(a.pick.truncated).toBe(true);
    const c = photoStarCard('ok', a.pick);
    expect(c.lines).toContain(`이 근처 별이 많아 가까운 ${PHOTO_STAR.maxRows}개 중 가장 밝은 별`);
    expect(c.lines.some((l) => l.startsWith('가까이 별'))).toBe(false); // 받은 수만 센 '가까이 N개 더'는 보이지 않음
    expect((await L.lookup({ raDeg: 270, decDeg: -25, rArcsec: 60 })).cached).toBe(true); // 같은 반지름은 기억
    expect((await L.lookup({ raDeg: 270, decDeg: -25, rArcsec: 50 })).cached).toBeUndefined(); // 좁히면 다시 묻음
    expect(fetchFn).toHaveBeenCalledTimes(2);
    // 잘리지 않으면(49개) 표시 없음
    const fewer = await createStarLookup({ fetchFn: async () => res(many(PHOTO_STAR.maxRows - 1)) }).lookup({ raDeg: 270, decDeg: -25, rArcsec: 60 });
    expect(fewer.pick.truncated).toBeUndefined();
    expect(photoStarCard('ok', fewer.pick).lines).toContain(`가까이 별 ${PHOTO_STAR.maxRows - 2}개 더(가장 밝은 별을 보임)`);
  });
  it('첫 거울이 안 되면 다음 거울, 답한 거울을 다음부터 먼저', async () => {
    const fetchFn = vi.fn(async (url) => (url.startsWith('https://vizier.cfa') ? res('', false, 503) : res(TSV)));
    const L = createStarLookup({ fetchFn });
    const a = await L.lookup({ raDeg: 270, decDeg: -25, rArcsec: 8 });
    expect(a).toMatchObject({ state: 'ok', mirror: 'https://vizier.cds.unistra.fr' });
    expect(L.stats().mirrors[0]).toBe('https://vizier.cds.unistra.fr');
  });
  it('200이어도 VizieR 응답이 아니면 실패로 보고 다음 거울', async () => {
    const fetchFn = vi.fn(async (url) => (url.startsWith('https://vizier.cfa') ? res('<!doctype html><title>Page unavailable</title>') : res(EMPTY)));
    const r = await createStarLookup({ fetchFn }).lookup({ raDeg: 1, decDeg: 2, rArcsec: 5 });
    expect(r.state).toBe('none');
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
  it('모두 실패면 fail, 실패는 기억하지 않음(다시 누르면 다시 묻음)', async () => {
    const fetchFn = vi.fn(async () => { throw new TypeError('network'); });
    const L = createStarLookup({ fetchFn });
    expect((await L.lookup({ raDeg: 1, decDeg: 2, rArcsec: 5 })).state).toBe('fail');
    expect(fetchFn).toHaveBeenCalledTimes(PHOTO_STAR.mirrors.length);
    await L.lookup({ raDeg: 1, decDeg: 2, rArcsec: 5 });
    expect(fetchFn).toHaveBeenCalledTimes(PHOTO_STAR.mirrors.length * 2);
  });
  it('6초 넘으면 fail(남은 거울도 묻지 않음)', async () => {
    vi.useFakeTimers();
    try {
      const fetchFn = vi.fn((url, { signal }) => new Promise((_, rej) => signal.addEventListener('abort', () => rej(new DOMException('abort', 'AbortError')))));
      const p = createStarLookup({ fetchFn }).lookup({ raDeg: 1, decDeg: 2, rArcsec: 5 });
      await vi.advanceTimersByTimeAsync(PHOTO_STAR.timeoutMs - 1);
      expect(fetchFn).toHaveBeenCalledTimes(1);
      await vi.advanceTimersByTimeAsync(2);
      expect((await p).state).toBe('fail');
      expect(fetchFn).toHaveBeenCalledTimes(1);
    } finally { vi.useRealTimers(); }
  });
  it('새로 누르면 앞 요청은 취소(aborted), 뒤 것만 답', async () => {
    let first = true;
    const fetchFn = vi.fn((url, { signal }) => {
      if (first) { first = false; return new Promise((_, rej) => signal.addEventListener('abort', () => rej(new DOMException('abort', 'AbortError')))); }
      return Promise.resolve(res(TSV));
    });
    const L = createStarLookup({ fetchFn });
    const a = L.lookup({ raDeg: 10, decDeg: 10, rArcsec: 5 });
    const b = L.lookup({ raDeg: 270, decDeg: -25, rArcsec: 8 });
    expect((await a).state).toBe('aborted');
    expect((await b).state).toBe('ok');
    expect(fetchFn).toHaveBeenCalledTimes(2);
  });
  it('묻는 중에 같은 자리를 다시 누르면 앞 요청을 함께 기다림(요청 1회, 둘 다 답)', async () => {
    let answer;
    const fetchFn = vi.fn((url, { signal }) => new Promise((ok, rej) => {
      answer = () => ok(res(TSV));
      signal.addEventListener('abort', () => rej(new DOMException('abort', 'AbortError')));
    }));
    const L = createStarLookup({ fetchFn });
    const a = L.lookup({ raDeg: 270, decDeg: -25, rArcsec: 8 });
    const b = L.lookup({ raDeg: 270 + 1 / 3600 / Math.cos(25 * Math.PI / 180), decDeg: -25, rArcsec: 8 }); // 1″ 옆, 아직 답 전
    answer();
    expect((await a).state).toBe('ok');
    expect((await b).state).toBe('ok');
    expect(fetchFn).toHaveBeenCalledTimes(1);
  });
});
