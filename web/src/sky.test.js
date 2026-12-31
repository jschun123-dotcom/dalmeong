// 계약: 기대값은 천문 정의값·공식에서 계산한다 (코드 출력을 옮겨 적지 않음).
import { describe, expect, it } from 'vitest';
import {
  GALACTIC_TO_EQUATORIAL,
  PANORAMA_CORRECTION,
  earthCenterDirection,
  equatorialToSceneMatrix,
  galacticToVector,
  gmstDeg,
  julianDate,
  mulMatVec,
  panoramaUV,
  raDecToVector,
  transpose,
  vectorToLonLat,
} from './sky.js';

const close = (a, b, digits = 6) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits));
const DEG = Math.PI / 180;

describe('raDecToVector', () => {
  it('적경 0°·적위 0° → x축, 적경 90° → y축, 적위 90° → z축(천구 북극)', () => {
    close(raDecToVector(0, 0), [1, 0, 0]);
    close(raDecToVector(90, 0), [0, 1, 0]);
    close(raDecToVector(123, 90), [0, 0, 1]);
  });
  it('vectorToLonLat로 되돌리면 원래 값', () => {
    close(vectorToLonLat(raDecToVector(101.2885, -16.7131)), [101.2885, -16.7131]); // 시리우스
  });
});

describe('julianDate · gmstDeg', () => {
  const J2000 = new Date(Date.UTC(2000, 0, 1, 12, 0, 0));
  it('J2000.0(2000-01-01 12:00 UTC)의 율리우스일은 2451545.0', () => {
    expect(julianDate(J2000)).toBeCloseTo(2451545.0, 9);
  });
  it('J2000.0의 GMST는 정의값 280.46061837°', () => {
    expect(gmstDeg(J2000)).toBeCloseTo(280.46061837, 6);
  });
  it('하루(태양일) 뒤에는 0.98564736629°만큼 앞선다', () => {
    const next = new Date(J2000.getTime() + 86400000);
    expect(gmstDeg(next)).toBeCloseTo(280.46061837 + 0.98564736629, 6);
  });
  it('항상 0 이상 360 미만', () => {
    for (const ms of [0, 1e12, 1.8e12, -1e11]) {
      const g = gmstDeg(new Date(ms));
      expect(g).toBeGreaterThanOrEqual(0);
      expect(g).toBeLessThan(360);
    }
  });
});

describe('earthCenterDirection', () => {
  it('지구 중심은 적위 0°, 적경 = GMST + 경도 + 180°', () => {
    const t = new Date('2026-11-18T03:00:00Z');
    const [ra, dec] = vectorToLonLat(earthCenterDirection(t, 140.7));
    expect(dec).toBeCloseTo(0, 9);
    expect(ra).toBeCloseTo((gmstDeg(t) + 140.7 + 180) % 360, 6);
  });
});

describe('GALACTIC_TO_EQUATORIAL (IAU 정의, J2000)', () => {
  it('은하 중심(l=0, b=0) → 적경 266.405°, 적위 −28.936°', () => {
    const [ra, dec] = vectorToLonLat(mulMatVec(GALACTIC_TO_EQUATORIAL, galacticToVector(0, 0)));
    expect(ra).toBeCloseTo(266.405, 2);
    expect(dec).toBeCloseTo(-28.936, 2);
  });
  it('은하 북극(b=90°) → 적경 192.85948°, 적위 27.12825°', () => {
    const [ra, dec] = vectorToLonLat(mulMatVec(GALACTIC_TO_EQUATORIAL, galacticToVector(0, 90)));
    expect(ra).toBeCloseTo(192.85948, 3);
    expect(dec).toBeCloseTo(27.12825, 3);
  });
});

describe('equatorialToSceneMatrix', () => {
  const t = new Date('2026-11-18T03:00:00Z');
  const elev = 17 * DEG;
  const earthScene = [0, Math.sin(elev), -Math.cos(elev)];
  const upScene = [0, Math.cos(elev), Math.sin(elev)];
  const earthEq = earthCenterDirection(t, 140.7);
  const R = equatorialToSceneMatrix(earthEq, earthScene, upScene);

  it('지구 중심 방향 → 장면의 지구 원판 방향', () => close(mulMatVec(R, earthEq), earthScene));
  it('천구 북극 → 지구 사진의 위쪽', () => close(mulMatVec(R, [0, 0, 1]), upScene));
  it('하늘을 북쪽이 위로 보면 동쪽(적경 증가)은 왼쪽(−x) — 성도 관례', () => {
    const [ra] = vectorToLonLat(earthEq);
    close(mulMatVec(R, raDecToVector(ra + 90, 0)), [-1, 0, 0]);
  });
  it('지구 표면의 동쪽(위성 바로 아래 지점에서 경도 증가 쪽)은 오른쪽(+x) — 북쪽이 위인 위성 사진과 같음', () => {
    // 위성 바로 아래 지점의 적경 = 지구 중심 방향 적경 − 180°. 그 동쪽 = −180° + 90° = −90°
    const [ra] = vectorToLonLat(earthEq);
    close(mulMatVec(R, raDecToVector(ra - 90, 0)), [1, 0, 0]);
  });
  it('회전 행렬: 각 행이 단위 길이이고 서로 수직, 행렬식 +1(거울상 아님)', () => {
    const [a, b, c] = R;
    const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    expect(dot(a, a)).toBeCloseTo(1, 9);
    expect(dot(b, b)).toBeCloseTo(1, 9);
    expect(dot(a, b)).toBeCloseTo(0, 9);
    const det =
      a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    expect(det).toBeCloseTo(1, 9);
  });
});

describe('panoramaUV (가운데 = 은하 중심, 왼쪽으로 은경 증가, 위 = 은하 북극)', () => {
  it('은하 중심은 한가운데', () => close(panoramaUV(0, 0), [0.5, 0.5]));
  it('은경 90°는 왼쪽 1/4, 270°(= −90°)는 오른쪽 1/4', () => {
    close(panoramaUV(90, 0), [0.25, 0.5]);
    close(panoramaUV(270, 0), [0.75, 0.5]);
  });
  it('은하 북극은 위 끝(v=1), 남극은 아래 끝(v=0)', () => {
    expect(panoramaUV(0, 90)[1]).toBeCloseTo(1, 9);
    expect(panoramaUV(0, -90)[1]).toBeCloseTo(0, 9);
  });
});

describe('PANORAMA_CORRECTION (밝은 별로 맞춘 파노라마 보정)', () => {
  it('회전 행렬이다: 행이 단위 길이·서로 수직, 행렬식 +1 (거울상·늘림 없음)', () => {
    const [a, b, c] = PANORAMA_CORRECTION;
    const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    for (const r of [a, b, c]) expect(dot(r, r)).toBeCloseTo(1, 6);
    expect(dot(a, b)).toBeCloseTo(0, 6);
    expect(dot(b, c)).toBeCloseTo(0, 6);
    const det =
      a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
    expect(det).toBeCloseTo(1, 6);
  });
  it('작은 보정이다: 회전 각도 = acos((대각합 − 1)/2) 가 5° 이하', () => {
    const tr = PANORAMA_CORRECTION[0][0] + PANORAMA_CORRECTION[1][1] + PANORAMA_CORRECTION[2][2];
    expect(Math.acos((tr - 1) / 2) / DEG).toBeLessThan(5);
  });
});

describe('PANORAMA_CORRECTION: 사진 속 알려진 별의 위치와 맞음', () => {
  // 밝은 별의 J2000 적경·적위(°)와, ESO 파노라마(web/public/sky/eso0932a_4096.jpg, 4096×2048) 안의 위치(u, v).
  // u·v는 보정 없이 예측한 자리 주변 ±6°에서 가장 밝은 점(점광원만 남긴 뒤)의 픽셀 중심 / 너비·높이. v는 아래 = 0.
  // 픽셀 하나 = 360/4096 ≈ 0.09°. (리겔은 근처 다른 밝은 점이 잡혀 뺐다)
  const KNOWN = [
    ['시리우스', 101.2872, -16.7161, 0.87683, 0.44849],
    ['카노푸스', 95.988, -52.6957, 0.78113, 0.36401],
    ['아크투루스', 213.9153, 19.1824, 0.45667, 0.89185],
    ['베가', 279.2347, 38.7837, 0.31995, 0.60571],
    ['카펠라', 79.1723, 45.998, 0.05725, 0.51489],
    ['베텔게우스', 88.7929, 7.4071, 0.95325, 0.4436],
    ['안타레스', 247.3519, -26.432, 0.53088, 0.59497],
    ['알타이르', 297.6958, 8.8683, 0.37708, 0.45337],
    ['데네브', 310.358, 45.2803, 0.27478, 0.50708],
    ['알데바란', 68.9802, 16.5093, 0.005, 0.37769],
    ['스피카', 201.2983, -11.1613, 0.63269, 0.79321],
    ['아케르나르', 24.4285, -57.2368, 0.69592, 0.18188],
    ['프로키온', 114.8255, 5.225, 0.91638, 0.56763],
  ];
  const EQ_TO_GAL = transpose(GALACTIC_TO_EQUATORIAL);
  const angleDeg = (a, b) => Math.acos(Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2])) / DEG;
  // panoramaUV의 역: u = 0.5 − l/360, v = 0.5 + b/180
  const photoDir = (u, v) => galacticToVector((0.5 - u) * 360, (v - 0.5) * 180);
  const errorsWith = (M) =>
    KNOWN.map(([, ra, dec, u, v]) => angleDeg(mulMatVec(M, mulMatVec(EQ_TO_GAL, raDecToVector(ra, dec))), photoDir(u, v)));
  const median = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];

  it('보정하면 모든 별이 사진 속 위치에서 0.3°(약 3픽셀) 안', () => {
    errorsWith(PANORAMA_CORRECTION).forEach((e, i) => expect(e, KNOWN[i][0]).toBeLessThan(0.3));
  });
  it('기준값이 보정을 가려낸다: 보정 없음(단위행렬)이나 반대 방향 회전이면 중앙값 1° 넘게 어긋남', () => {
    const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    expect(median(errorsWith(I))).toBeGreaterThan(1);
    expect(median(errorsWith(transpose(PANORAMA_CORRECTION)))).toBeGreaterThan(1);
  });
});
