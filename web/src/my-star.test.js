// 계약(#241): 내 별 열쇠·저장 모양, 내 이름 다듬기, 별 카드 숫자(거리·온도·크기·빛이 출발한 해), 가운데 별 고르기.
// 기대값은 규칙에서 계산한다(거리 = 1000/시차 pc, 오차 20 % 넘으면 모름, 광도 1·거리 10 pc면 지름 = (5772/T)²).
import { describe, expect, it } from 'vitest';
import {
  addScopeStar, bolometricCorrection, cleanNick, nonStarTargets, departureYear, distanceLy, eqUnit, hipOf, hipsPhotoUrl, isPickable, NICK_MAX,
  myStarListItem, nearestStar, radiusSun, sceneToEq, skyViewPhotoUrl, starPhotos, readMyStar, starCard, starKey, starRow, tempFromBv, writeMyStar,
} from './my-star.js';
import { nearestTarget } from './scope-follow.js';

const sirius = starRow([32349, 101.2885, -16.7131, -1.44, 0.009, 379.21, 1.58, 'Sirius', 'α CMa']);

describe('열쇠', () => {
  it('별은 hip:번호, 명소 키도 고를 수 있음, 행성·해는 못 고름', () => {
    expect(starKey(32349)).toBe('hip:32349');
    expect(hipOf('hip:32349')).toBe(32349);
    expect(isPickable('hip:1')).toBe(true);
    expect(isPickable('m31')).toBe(true);
    for (const k of ['jupiter', 'sun', 'earth', 'hip:0', 'hip:-3', 'hip:1234567', 'hip:12a', '', null]) expect(isPickable(k)).toBe(false);
  });
});

describe('저장(이 브라우저만)', () => {
  it('쓰고 읽으면 그대로, 모양이 틀리면 없음', () => {
    expect(readMyStar(writeMyStar({ key: 'hip:32349', nick: '  우리 별 ' }))).toEqual({ key: 'hip:32349', nick: '우리 별' });
    expect(readMyStar(writeMyStar({ key: 'm42', nick: '' }))).toEqual({ key: 'm42', nick: null });
    for (const raw of [null, '', '{', '"x"', '{"key":"jupiter"}', '{"nick":"a"}']) expect(readMyStar(raw)).toBeNull();
  });
  it('내 이름은 제어 문자를 빼고 16자까지', () => {
    expect(cleanNick('가\n나\t다')).toBe('가나다');
    expect(cleanNick('   ')).toBeNull();
    expect(Array.from(cleanNick('별'.repeat(30)))).toHaveLength(NICK_MAX);
    expect(cleanNick('😀'.repeat(20))).toBe('😀'.repeat(NICK_MAX)); // 글자 단위(반쪽 글자 없음)
  });
});

describe('별 숫자', () => {
  it('거리 = 1000/시차 pc × 3.26156 광년, 상대 오차 20 % 넘거나 시차가 없으면 모름', () => {
    expect(distanceLy(sirius)).toBeCloseTo((1000 / 379.21) * 3.26156, 6);
    expect(distanceLy({ plxMas: 10, ePlxMas: 2 })).toBeCloseTo(326.156, 3); // 정확히 20 %는 씀
    expect(distanceLy({ plxMas: 10, ePlxMas: 2.01 })).toBeNull();
    expect(distanceLy({ plxMas: -1, ePlxMas: 0.5 })).toBeNull();
    expect(distanceLy({ plxMas: null, ePlxMas: null })).toBeNull();
  });
  it('온도: Ballesteros 식, 색지수가 없으면 모름. 붉을수록(B−V 클수록) 차가움', () => {
    expect(tempFromBv(0)).toBeCloseTo(4600 * (1 / 1.7 + 1 / 0.62), 6);
    expect(tempFromBv(1.5)).toBeLessThan(tempFromBv(0.65));
    expect(tempFromBv(null)).toBeNull();
  });
  it('복사 보정: 해 온도에서 약 −0.08(Torres 2010)', () => {
    expect(bolometricCorrection(5772)).toBeCloseTo(-0.08, 1);
  });
  it('지름: 거리 10 pc에서 절대 광도 1이 되는 등급이면 (5772/T)²', () => {
    const bv = 0.65;
    const T = tempFromBv(bv);
    const star = { vMag: 4.74 - bolometricCorrection(T), bv, plxMas: 100, ePlxMas: 1 };
    expect(radiusSun(star)).toBeCloseTo((5772 / T) ** 2, 6);
    expect(radiusSun({ ...star, ePlxMas: 50 })).toBeNull();
    expect(radiusSun({ ...star, bv: null })).toBeNull();
  });
  it('빛이 출발한 해: 서기·기원전, 3,000광년 넘으면 해 대신 "…년 전"', () => {
    expect(departureYear(8.6, 2026)).toBe('약 2017년');
    expect(departureYear(2500, 2026)).toBe('기원전 약 475년');
    expect(departureYear(3001, 2026)).toBeNull();
    expect(departureYear(null, 2026)).toBeNull();
  });
});

describe('별 카드', () => {
  it('공식 이름은 한국 이름, 영어 이름·바이어·HIP는 아래 줄, 거리·온도·크기 줄', () => {
    const c = starCard(sirius, 2026);
    expect(c.key).toBe('hip:32349');
    expect(c.title).toBe('시리우스');
    expect(c.lines[0]).toBe('Sirius · α CMa · HIP 32349');
    expect(c.lines[1]).toContain('광년');
    expect(c.lines[1]).toContain('약 2017년에 출발');
    expect(c.lines.some((l) => l.startsWith('표면 온도'))).toBe(true);
    expect(c.lines.at(-1)).toMatch(/^지름 해의 약 \d+\.\d배\(어림\)$/);
    expect(c.color).toMatch(/^#[0-9a-f]{6}$/);
  });
  it('이름 없는 별은 HIP 번호, 거리를 모르면 크기 줄 없음', () => {
    const c = starCard(starRow([88, 0.2692, -48.8099, 5.71, 0.911, 0.5, 0.7, null, null]), 2026);
    expect(c.title).toBe('HIP 88');
    expect(c.lines).toContain('거리: 정확히 모름(시차가 너무 작음)');
    expect(c.sizeSun).toBeNull();
    expect(c.lines.some((l) => l.startsWith('지름'))).toBe(false);
  });
});

describe('#295 줄 끝을 뗀 목록', () => {
  it('이름·바이어·시차가 없는 줄도 null로 읽음(0이나 undefined가 아님)', () => {
    expect(starRow([88, 0.2692, -48.8099, 5.71, 0.911])).toEqual({ hip: 88, raDeg: 0.2692, decDeg: -48.8099, vMag: 5.71, bv: 0.911, plxMas: null, ePlxMas: null, name: null, bayer: null });
    const c = starCard(starRow([12345, 10, 10, 7.6, 0.5, 2.0, 0.3]), 2026);
    expect(c.title).toBe('HIP 12345');
    expect(c.lines[0]).toBe('HIP 12345');
  });
});

describe('관측 사진 주소', () => {
  it('CDS hips2fits, DSS2 컬러, 자리·시야를 그대로', () => {
    const u = new URL(hipsPhotoUrl(101.2885, -16.7131, 0.25));
    expect(u.origin + u.pathname).toBe('https://alasky.cds.unistra.fr/hips-image-services/hips2fits');
    expect(u.searchParams.get('hips')).toBe('CDS/P/DSS2/color');
    expect(u.searchParams.get('ra')).toBe('101.28850');
    expect(u.searchParams.get('dec')).toBe('-16.71310');
    expect(u.searchParams.get('fov')).toBe('0.25');
  });
});

describe('#295 별 사진 두 곳', () => {
  it('SkyView: DSS2 Red, 같은 자리·시야·크기, JPEG', () => {
    const u = new URL(skyViewPhotoUrl(8.4538, 43.6667, 0.25, 256));
    expect(u.origin + u.pathname).toBe('https://skyview.gsfc.nasa.gov/current/cgi/runquery.pl');
    expect(u.searchParams.get('Survey')).toBe('DSS2 Red');
    expect(u.searchParams.get('Position')).toBe('8.45380,43.66670');
    expect(u.searchParams.get('Size')).toBe('0.25');
    expect(u.searchParams.get('Pixels')).toBe('256');
    expect(u.searchParams.get('Return')).toBe('JPEG');
  });
  it('후보 차례: CDS 먼저, 그다음 SkyView, 출처 글이 각각', () => {
    const [a, b] = starPhotos(sirius);
    expect(new URL(a.url).hostname).toBe('alasky.cds.unistra.fr');
    expect(new URL(b.url).hostname).toBe('skyview.gsfc.nasa.gov');
    expect(a.credit).toMatch(/CDS/);
    expect(b.credit).toMatch(/SkyView/);
  });
});

describe('#295 하늘 보기 내 별 줄 이름', () => {
  it('붙인 이름 → 공식 이름 → HIP 번호, 내 별이 없으면 null', () => {
    expect(myStarListItem(null)).toBeNull();
    expect(myStarListItem({ key: 'hip:2668', nick: '노을' }, () => 'X')).toEqual({ key: 'hip:2668', name: '내 별 · 노을' });
    expect(myStarListItem({ key: 'hip:32349', nick: null }, () => '시리우스')).toEqual({ key: 'hip:32349', name: '내 별 · 시리우스' });
    expect(myStarListItem({ key: 'hip:2668', nick: null })).toEqual({ key: 'hip:2668', name: '내 별 · HIP 2668' });
    expect(myStarListItem({ key: 'm31', nick: null }, (k) => (k === 'm31' ? '안드로메다 은하' : null)).name).toBe('내 별 · 안드로메다 은하');
    expect(myStarListItem({ key: 'jupiter', nick: null })).toBeNull(); // 고를 수 없는 대상
  });
});

describe('가운데 별 고르기', () => {
  const id = (v) => v; // 적도 = 장면(시험용)
  const mk = (hip, ra, dec) => ({ hip, eq: eqUnit(ra, dec) });
  it('시선에서 시야 × frac 안의 가장 가까운 별, 지평선 아래(장면 y ≤ 0)는 뺌', () => {
    const view = eqUnit(90, 30); // y > 0
    const stars = [mk(1, 90.5, 30), mk(2, 90.2, 30), mk(3, 90, -30)];
    expect(nearestStar(stars, id, view, 10, 0.06)?.hip).toBe(2); // 0.6° 안
    expect(nearestStar([mk(4, 91, 30)], id, view, 10, 0.06)).toBeNull(); // 약 0.87° — 범위 밖
    expect(nearestStar([mk(5, 270, -30)], id, eqUnit(270, -30), 10, 0.06)).toBeNull(); // 지평선 아래
  });
  it('#295 시선의 적도 방향(viewEq)으로 먼저 걸러도 같은 별, 지평선 아래는 여전히 뺌', () => {
    // 적도 (x,y,z) → 장면 (x, z, −y): 회전
    const m = [[1, 0, 0], [0, 0, 1], [0, -1, 0]];
    const toSc = (v) => [v[0], v[2], -v[1]];
    const view = toSc(eqUnit(90, 30));
    expect(sceneToEq(m, view).map((x) => +x.toFixed(9))).toEqual(eqUnit(90, 30).map((x) => +x.toFixed(9)));
    const stars = [mk(1, 90.5, 30), mk(2, 90.2, 30), mk(3, 90, -30), mk(6, 120, 30)];
    expect(nearestStar(stars, toSc, view, 10, 0.06, sceneToEq(m, view))?.hip).toBe(2);
    expect(nearestStar(stars, toSc, view, 10, 0.06)?.hip).toBe(2);
    const down = toSc(eqUnit(90, -30)); // 적위 −30° → 장면 y < 0
    expect(nearestStar(stars, toSc, down, 10, 0.06, sceneToEq(m, down))).toBeNull();
  });
});

describe('#295 Codex 54f69be 지적 1: 망원 대상 고르기 — 내 별이 미리 있어도 별끼리는 가운데 거리로(통합)', () => {
  // 시선 yaw 0·pitch 0 = 장면 −z 쪽, 세로 시야 2°(망원). 각도 a(도)만큼 옆(+x 쪽, 오른쪽)의 방향
  const look = { yaw: 0, pitch: 0, fov: 2 };
  const side = (aDeg) => [Math.sin(aDeg * Math.PI / 180), 0, -Math.cos(aDeg * Math.PI / 180)];
  const pick = (t) => nearestTarget(look, t);
  it('내 별이 시야 1/4 안(0.3°)에 있어도, 가운데(0.01°)의 다른 별을 후보로 찾고 그 별이 잡힘', () => {
    const targets = { 'hip:1': side(0.3) }; // 미리 넣은 내 별
    addScopeStar(targets, pick, () => ({ key: 'hip:2', dir: side(0.01) }));
    expect(Object.keys(targets).sort()).toEqual(['hip:1', 'hip:2']);
    expect(pick(targets)).toBe('hip:2');
  });
  it('내 별이 더 가운데면 내 별', () => {
    const targets = { 'hip:1': side(0.01) };
    addScopeStar(targets, pick, () => ({ key: 'hip:2', dir: side(0.05) }));
    expect(pick(targets)).toBe('hip:1');
  });
  it('행성·명소가 가운데 근처면 별 후보를 찾지 않음(행성 우선 그대로)', () => {
    const targets = { jupiter: side(0.1), 'hip:1': side(0.3) };
    let asked = false;
    addScopeStar(targets, pick, () => { asked = true; return { key: 'hip:2', dir: side(0) }; });
    expect(asked).toBe(false);
    expect(pick(targets)).toBe('jupiter');
  });
  it('nonStarTargets는 HIP 별만 뺌', () => {
    expect(Object.keys(nonStarTargets({ sun: [0, 1, 0], 'hip:7': [1, 0, 0], m31: [0, 0, 1] })).sort()).toEqual(['m31', 'sun']);
  });
});
