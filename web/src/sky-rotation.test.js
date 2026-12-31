// #88 별 하늘을 실제 지금 시각으로 돌리기 — 계약 테스트.
// 기대값은 천문 정의값(항성일)과 조사 문서의 독립 계산(docs/research/dalmeong_space_phenomena.md 3절,
// geo_sky.py)에서 가져온다. 코드 출력을 옮겨 적지 않는다.
import { describe, expect, it } from 'vitest';
import { apparentDiameterDeg } from './geometry.js';
import {
  SIDEREAL_DEG_PER_HOUR,
  angularSeparationDeg,
  earthCenterDirection,
  isBehindEarth,
  mulMatVec,
  skyDeltaMatrix,
  skyRotationDeg,
  vectorToLonLat,
} from './sky.js';

const DEG = Math.PI / 180;
const LON = 140.7; // 히마와리-9
const EARTH_R = apparentDiameterDeg() / 2; // ≈ 8.69°
const HOUR = 3600000;
const elev = 17 * DEG;
const earthScene = [0, Math.sin(elev), -Math.cos(elev)];
const upScene = [0, Math.cos(elev), Math.sin(elev)];
const close = (a, b, digits = 6) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits));

// J2000 적경·적위(°), Hipparcos
const STAR = {
  알닐람: [84.0534, -1.2019],
  리겔: [78.6345, -8.2016],
  베텔게우스: [88.7929, 7.4071],
  프로키온: [114.8255, 5.225],
  레굴루스: [152.093, 11.9672],
};
const behind = (name, iso) => isBehindEarth(...STAR[name], new Date(iso), LON, EARTH_R);

describe('하늘이 도는 빠르기', () => {
  const t0 = new Date('2026-11-24T06:00:00Z');
  it('1시간에 15.04°', () => {
    expect(SIDEREAL_DEG_PER_HOUR).toBeCloseTo(15.04, 2);
    expect(skyRotationDeg(t0, new Date(t0.getTime() + HOUR))).toBeCloseTo(15.0411, 4);
  });
  it('항성일(23시간 56분 4.09초)에 꼭 한 바퀴', () => {
    const sidereal = (23 * 3600 + 56 * 60 + 4.09) * 1000;
    expect(skyRotationDeg(t0, new Date(t0.getTime() + sidereal))).toBeCloseTo(360, 2);
  });
  it('1분에 약 0.25° (가로 60° 화면 1920px에서 약 8px)', () => {
    const perMin = skyRotationDeg(t0, new Date(t0.getTime() + 60000));
    expect(perMin).toBeCloseTo(0.25, 2);
    expect((perMin * 1920) / 60).toBeGreaterThan(7.5);
    expect((perMin * 1920) / 60).toBeLessThan(8.5);
  });
  it('지구 중심 방향의 적경도 1시간에 15.04° 늘어남', () => {
    const [a] = vectorToLonLat(earthCenterDirection(t0, LON));
    const [b] = vectorToLonLat(earthCenterDirection(new Date(t0.getTime() + HOUR), LON));
    expect((b - a + 360) % 360).toBeCloseTo(15.0411, 3);
  });
});

describe('skyDeltaMatrix: 그려 둔 하늘을 지금 자리로 옮기는 회전', () => {
  const t0 = new Date('2026-11-24T06:00:00Z');
  const t1 = new Date(t0.getTime() + HOUR);
  const M = skyDeltaMatrix(t0, t1, LON, earthScene, upScene);
  it('같은 시각이면 회전 없음', () => {
    close(skyDeltaMatrix(t0, t0, LON, earthScene, upScene).flat(), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  });
  it('축은 지구 사진의 위쪽(천구 북극): 그 방향은 그대로', () => close(mulMatVec(M, upScene), upScene));
  it('1시간이면 지구 원판 쪽 하늘이 15.04° 움직임', () => {
    expect(angularSeparationDeg(mulMatVec(M, earthScene), earthScene)).toBeCloseTo(15.0411, 3);
  });
  it('별은 왼쪽(동쪽)에서 들어와 오른쪽(서쪽, +x)으로 흘러감', () => {
    expect(mulMatVec(M, earthScene)[0]).toBeGreaterThan(0);
  });
});

describe('알려진 시각에 알려진 별이 지구 뒤', () => {
  // 독립 어림: 위성 진태양시 정오(11/24 약 02:24 UTC)에 지구 중심은 해 반대(적경 약 59.6°)를 향한다.
  // 알닐람(적경 84°)은 그보다 24°(약 1.6시간) 뒤 → 약 04:00 UTC에 지구 한가운데.
  it('2026-11-24 04:00 UTC(13:00 KST): 오리온 삼태성 알닐람이 지구 뒤', () => {
    expect(behind('알닐람', '2026-11-24T04:00:00Z')).toBe(true);
  });
  it('같은 날 03:00 UTC에는 아직 지구 왼쪽 밖, 05:00 UTC에는 이미 오른쪽 밖', () => {
    expect(behind('알닐람', '2026-11-24T03:00:00Z')).toBe(false);
    expect(behind('알닐람', '2026-11-24T05:00:00Z')).toBe(false);
  });
  it('발표 시각 2026-11-24 06:00 UTC(15:00 KST): 프로키온이 지구 뒤', () => {
    expect(behind('프로키온', '2026-11-24T06:00:00Z')).toBe(true);
  });
  it('하루 뒤 같은 시각에는 약 4분 일찍 지나가므로 한 시간 단위로는 그대로 숨어 있음', () => {
    expect(behind('프로키온', '2026-11-25T06:00:00Z')).toBe(true);
  });
});

describe('하루에 지구 뒤에 숨는 시간 (조사 문서 3절: 리겔 23분·베텔게우스 36분·프로키온 55분·삼태성 약 69분)', () => {
  const hiddenMinutes = (name) => {
    const start = Date.parse('2026-11-24T00:00:00Z');
    let n = 0;
    for (let m = 0; m < 1436; m++) if (isBehindEarth(...STAR[name], new Date(start + m * 60000), LON, EARTH_R)) n++;
    return n;
  };
  it.each([
    ['리겔', 23],
    ['베텔게우스', 36],
    ['프로키온', 55],
    ['알닐람', 69],
  ])('%s 약 %i분 (±2분)', (name, minutes) => {
    expect(Math.abs(hiddenMinutes(name) - minutes)).toBeLessThanOrEqual(2);
  });
  it('적위가 지구 반지름(8.7°)보다 큰 레굴루스(+12°)는 숨지 않음', () => {
    expect(hiddenMinutes('레굴루스')).toBe(0);
  });
});
