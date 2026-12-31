// 접는 정보 카드(#232): 이름·거리(행성은 화면 시각의 실제 거리와 빛 시간, 명소는 1차 자료의 광년)
import { describe, expect, it } from 'vitest';
import { CARD_GAP, LANDMARK_DISTANCE, cardInfo, cardPlace, cardPhotos, directionWord, koreanNumber, lightTime, photoList, pickPhoto, raDecLine, tabWhere, whereLine } from './sky-card.js';
import { PLANET_CARD_PHOTOS, PLANET_MAPS, SKY_LANDMARK_PHOTOS } from './sources.js';
import { PLANET_KEYS, planetsAt } from './planets.js';
import { LANDMARKS } from './sky-objects.js';

describe('숫자 읽기', () => {
  it('억·만, 유효 숫자 3자리', () => {
    expect(koreanNumber(776_412_345)).toBe('7억 7,600만');
    expect(koreanNumber(4_389_000_000)).toBe('43억 9,000만');
    expect(koreanNumber(25_000)).toBe('2만 5,000');
    expect(koreanNumber(2_500_000)).toBe('250만');
    expect(koreanNumber(445)).toBe('445');
  });
  it('빛 시간: 분, 한 시간이 넘으면 시간·분', () => {
    expect(lightTime(43.2 * 60)).toBe('빛으로 약 43분');
    expect(lightTime(4 * 3600 + 10 * 60)).toBe('빛으로 약 4시간 10분');
    expect(lightTime(2 * 3600)).toBe('빛으로 약 2시간');
  });
});

describe('카드 내용', () => {
  const p = planetsAt(Date.UTC(2026, 10, 21));
  it('목성(2026-11-21, Horizons 5.1888 AU): 거리 약 7억 7,600만 km, 빛으로 약 43분', () => {
    const c = cardInfo('jupiter', p);
    expect(c.title).toBe('목성');
    expect(c.lines[0]).toBe('지금 거리 약 7억 7,600만 km · 빛으로 약 43분');
  });
  it('해왕성(29.33 AU): 빛으로 약 4시간 4분', () => {
    expect(cardInfo('neptune', p).lines[0]).toMatch(/43억 \d,\d00만 km · 빛으로 약 4시간 4분$/);
  });
  it('명소: 1차 자료의 광년 — 대마젤란은하 49.97 kpc ≈ 16만 3,000광년', () => {
    expect(cardInfo('lmc', p).lines[0]).toMatch(/^거리 약 16만 3,000 광년/);
    expect(cardInfo('m31', p).lines[0]).toMatch(/^거리 약 250만 광년/);
  });
  it('모든 행성·명소에 카드가 있고, 해·지구·모르는 키는 없음', () => {
    for (const k of [...PLANET_KEYS, ...LANDMARKS.map((l) => l.key)]) expect(cardInfo(k, p)?.title).toBeTruthy();
    expect(Object.keys(LANDMARK_DISTANCE).sort()).toEqual(LANDMARKS.map((l) => l.key).sort());
    expect(cardInfo('sun', p)).toBeNull();
    expect(cardInfo('earth', p)).toBeNull();
    expect(cardInfo('pluto', p)).toBeNull();
  });
});

describe('카드 사진(Codex 7b15c13 ①)', () => {
  const photos = cardPhotos({ planetMaps: PLANET_MAPS, cardPhotos: PLANET_CARD_PHOTOS, landmarkPhotos: SKY_LANDMARK_PHOTOS });
  it('천왕성·해왕성 카드에 실제 사진과 출처', () => {
    for (const k of ['uranus', 'neptune']) {
      expect(photos[k].photo).toMatch(/^\/planets\/.+\.jpg$/);
      expect(photos[k].photoCredit).toContain('보이저 2호');
    }
  });
  it('표면 지도가 있는 행성은 지도, 명소는 명소 사진, 카드 전용 사진은 출처·이용 조건이 다 있음', () => {
    expect(photos.jupiter.photo).toBe(PLANET_MAPS.jupiter.url);
    expect(photos.m42.photo).toBe(SKY_LANDMARK_PHOTOS.m42.url);
    for (const v of Object.values(PLANET_CARD_PHOTOS)) for (const f of ['url', 'credit', 'license', 'licenseUrl', 'link']) expect(v[f]).toBeTruthy();
  });
});

describe('방위·높이(쉬운 말), 펼치면 적경·적위(사람 11/23 #274)', () => {
  it('8방위: 북 0·동 90·남 180·서 270, 경계는 가까운 쪽', () => {
    expect([0, 45, 90, 135, 180, 225, 270, 315, 359, 22, 23].map(directionWord))
      .toEqual(['북', '북동', '동', '남동', '남', '남서', '서', '북서', '북', '북', '북동']);
  });
  it('탭 한 줄: 남동쪽 · 높이 35°, 지평선 아래면 그렇게, 모르면 빈 줄', () => {
    expect(whereLine(140, 34.6)).toBe('남동쪽 · 높이 35°');
    expect(whereLine(270, -3)).toBe('서쪽 · 지평선 아래');
    expect(whereLine(NaN, 10)).toBe('');
  });
  it('적경·적위: 오리온 성운(83.82208°, −5.39111°) = 5시 35분 · −5° 23′', () => {
    expect(raDecLine({ raDeg: 83.82208, decDeg: -5.39111 })).toBe('적경 5시 35분 · 적위 −5° 23′');
    expect(raDecLine({ raDeg: 359.999, decDeg: 0 })).toBe('적경 0시 0분 · 적위 +0° 0′');
  });
  it('카드: where는 sky를 줄 때만, 둘째 줄은 적경·적위(행성은 이 자리에서 본 방향)', () => {
    const p = planetsAt(Date.UTC(2026, 10, 21));
    const m42 = cardInfo('m42', p, { azDeg: 140, altDeg: 34.6 });
    expect(m42.where).toBe('남동쪽 · 높이 35°');
    expect(m42.lines[1]).toBe('적경 5시 35분 · 적위 −5° 23′');
    expect(cardInfo('m42', p).where).toBe('');
    expect(cardInfo('jupiter', p).lines[1]).toMatch(/^적경 \d+시 \d+분 · 적위 [+−]\d+° \d+′$/);
  });
});

describe('이름표 자리 — 대상 옆(#281)', () => {
  const W = 1600, H = 900, w = 200, h = 40;
  it('화면 가운데 대상이면 오른쪽 옆, 이름 줄이 대상 높이쯤', () => {
    expect(cardPlace(800, 450, w, h, W, H)).toEqual({ left: 800 + CARD_GAP.x, top: 450 - CARD_GAP.y });
  });
  it('오른쪽이 모자라면 왼쪽 옆으로', () => {
    expect(cardPlace(1500, 450, w, h, W, H).left).toBe(1500 - CARD_GAP.x - w);
  });
  it('위·아래·왼쪽 끝이면 화면 안(여백)으로 — 펼쳐 키가 커져도 아래로 넘치지 않음', () => {
    expect(cardPlace(800, 0, w, h, W, H).top).toBe(CARD_GAP.edge);
    expect(cardPlace(800, 890, w, 300, W, H).top).toBe(H - CARD_GAP.edge - 300);
    expect(cardPlace(-50, 450, w, h, W, H).left).toBeGreaterThanOrEqual(CARD_GAP.edge);
  });
});


describe('탭은 이름만, 방위·높이는 펼쳤을 때만 (#300)', () => {
  it('접혀 있으면 빈 줄, 펼치면 방위·높이', () => {
    const w = whereLine(140, 34.6);
    expect(tabWhere(false, w)).toBe('');
    expect(tabWhere(true, w)).toBe('남동쪽 · 높이 35°');
  });
  it('방위를 모르면 펼쳐도 빈 줄', () => {
    expect(tabWhere(true, undefined)).toBe('');
    expect(tabWhere(true, '')).toBe('');
  });
});

describe('#295 카드 사진 후보', () => {
  const list = [{ url: 'https://a/cds.jpg', credit: 'CDS' }, { url: 'https://b/sv.jpg', credit: 'SkyView' }];
  it('실패하지 않은 첫 후보를 차례로, 모두 실패하면 null', () => {
    expect(pickPhoto(list, new Set())?.credit).toBe('CDS');
    expect(pickPhoto(list, new Set(['https://a/cds.jpg']))?.credit).toBe('SkyView');
    expect(pickPhoto(list, new Set(['https://a/cds.jpg', 'https://b/sv.jpg']))).toBeNull();
    expect(pickPhoto([], new Set())).toBeNull();
  });
  it('예전 모양(photo·photoCredit)도 후보 하나로, 사진 없으면 빈 목록', () => {
    expect(photoList({ photo: 'https://x/p.jpg', photoCredit: 'NASA' })).toEqual([{ url: 'https://x/p.jpg', credit: 'NASA' }]);
    expect(photoList({ photos: list })).toBe(list);
    expect(photoList({ lines: [] })).toEqual([]);
    expect(photoList(null)).toEqual([]);
  });
});
