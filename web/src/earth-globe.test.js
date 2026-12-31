// Q133(결정 018): 지구 대기 빛 — 실제 하늘색 비율, 히마와리 바다색에 맞춘 세기, 히마와리 위에는 더하지 않음
import { describe, expect, it } from 'vitest';
import { GLOBE, OCEAN_SAMPLE, fragmentShader, globePhotoReady, layerWeight, oceanMatchHaze, rayleighRatio } from './earth-globe.js';

const lin = (c) => { const x = c / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
const srgb = (l) => 255 * (l <= 0.0031308 ? l * 12.92 : 1.055 * l ** (1 / 2.4) - 0.055);

describe('대기 빛 색 = 레일리 λ⁻⁴ 비율', () => {
  it('빨강 650·초록 550·파랑 450 nm → (450/650)⁴ : (450/550)⁴ : 1', () => {
    const want = [(450 / 650) ** 4, (450 / 550) ** 4, 1];
    rayleighRatio([650, 550, 450]).forEach((v, i) => expect(v).toBeCloseTo(want[i], 10));
    GLOBE.rim.forEach((v, i) => expect(v).toBeCloseTo(want[i], 10));
  });
});

describe('히마와리 없는 시간의 바다색 = 히마와리 바다색(실측)', () => {
  const bmPlusHaze = OCEAN_SAMPLE.blueMarble.map((c, i) => srgb(lin(c) + GLOBE.haze * GLOBE.rim[i]));
  it('Blue Marble 바다 + 대기 빛이 히마와리 바다와 초록·파랑 3 이내, 빨강 16 이내(sRGB)', () => {
    const [r, g, b] = bmPlusHaze;
    const [hr, hg, hb] = OCEAN_SAMPLE.himawari;
    expect(Math.abs(g - hg)).toBeLessThanOrEqual(3);
    expect(Math.abs(b - hb)).toBeLessThanOrEqual(3);
    expect(Math.abs(r - hr)).toBeLessThanOrEqual(16);
  });
  it('세기는 선형 최소제곱 해: 조금 바꾸면 차이가 커짐', () => {
    const err = (k) => OCEAN_SAMPLE.blueMarble.reduce((s, c, i) => s + (lin(c) + k * GLOBE.rim[i] - lin(OCEAN_SAMPLE.himawari[i])) ** 2, 0);
    expect(err(GLOBE.haze)).toBeLessThan(err(GLOBE.haze * 1.1));
    expect(err(GLOBE.haze)).toBeLessThan(err(GLOBE.haze * 0.9));
    expect(oceanMatchHaze([0, 0, 0], [0, 0, 0], GLOBE.rim)).toBe(0);
  });
  it('예전(0.12, 회청색)보다 덜 회색: 빨강이 파랑보다 훨씬 작음', () => {
    const [r, , b] = bmPlusHaze;
    expect(r / b).toBeLessThan(0.5);
  });
});

describe('히마와리 위에는 대기 빛을 더하지 않음(사진에 대기가 이미 있음)', () => {
  const src = fragmentShader(5.4);
  it('himK = 히마와리를 얹은 정도, 대기 빛 줄에 (1 − himK)', () => {
    // #43 두 사진을 각자 찍힌 시각의 해로 가린 뒤 섞음
    expect(src).toMatch(/float wA = \(1\.0 - uHimMix\) \* smoothstep\([\d.]+, [\d.]+, dot\(e, uHimSunA\)\);/);
    expect(src).toMatch(/float wB = uHimMix \* smoothstep\([\d.]+, [\d.]+, dot\(e, uHimSunB\)\);/);
    expect(src).toMatch(/himK = uHimW \* edge \* dayK \* wS \* \(1\.0 - detK\);/); // #243: 망원 지구 조각이 덮은 자리는 조각
    expect(src).toMatch(/surf = mix\(surf, hc, himK\);/);
    const line = src.split('\n').find((l) => l.includes('col += vec3(') && l.includes('rimGain') === false && l.includes('pow(1.0 - p.z'));
    expect(line).toBeDefined();
    expect(line).toMatch(/\* dayK \* \(1\.0 - himK\);/);
  });
  it('#243 망원 지구 조각: 바탕 위에 두 장(A·B), 구름이 있는 사진이면 그 자리 화면 시각 구름을 걷음, 빈 곳(검정)은 바탕', () => {
    expect(src).toMatch(/detLayer\(uDetA, uDetBoxA, uDetWA, ll, surf, detK\);/);
    expect(src).toMatch(/detLayer\(uDetB, uDetBoxB, uDetWB, ll, surf, detK\);/);
    expect(src).toMatch(/uCloudW \* \(1\.0 - detK \* uDetClouds\);/);
    expect(src).toMatch(/smoothstep\(0\.01, 0\.04, max\(s\.r, max\(s\.g, s\.b\)\)\)/);
  });
  it('#243 날짜변경선을 넘는 조각(경도 최대 > π): 조각 왼쪽보다 작은 경도는 한 바퀴 돌려 비교', () => {
    expect(src).toMatch(/if \(q\.x < box\.x\) q\.x \+= 2\.0 \* PI;/);
    expect(src).toMatch(/vec2 d = \(q - box\.xy\) \/ \(box\.zw - box\.xy\);/);
  });
});

// #43 밝은 띠·밤 붉은 호주: 히마와리는 사진 시각에 해가 충분히 높았던 곳에만(그 밖은 화면 시각의 해로 밝힌 바탕)
import { HIM_LIT, himawariBlend, himawariLit, photoSunEcef } from './earth-globe.js';
import { latLonToEcef, subsolarPoint } from './aurora-geo.js';
describe('#43 히마와리는 사진 시각의 해로 얹을 곳을 정함', () => {
  const T = Date.parse('2026-11-23T03:00:00Z');
  const sun = photoSunEcef(T);
  const s = subsolarPoint(new Date(T));
  const at = (dDeg) => latLonToEcef(s.latDeg, s.lonDeg + dDeg); // 해 바로 아래에서 경도로 dDeg 떨어진 점(같은 위도)
  const elevSin = (p) => p[0] * sun[0] + p[1] * sun[1] + p[2] * sun[2];
  it('사진 시각 해 바로 아래 = 해 방향(단위), 지구 고정 틀', () => {
    expect(Math.hypot(...sun)).toBeCloseTo(1, 12);
    expect(elevSin(at(0))).toBeCloseTo(1, 12);
  });
  it('해가 높은 곳 1, 사진의 밤·해 지는 곳(해 고도 3° 아래) 0, 그 사이는 부드럽게', () => {
    expect(himawariLit(at(0), sun)).toBe(1);
    expect(himawariLit(at(60), sun)).toBe(1); // 해 고도 약 28°
    expect(himawariLit(at(120), sun)).toBe(0); // 사진의 밤
    const up = [0, 0, 1];
    const atElev = (deg) => [Math.cos((deg * Math.PI) / 180), 0, Math.sin((deg * Math.PI) / 180)];
    expect(himawariLit(atElev(3), up)).toBeCloseTo(0, 12);
    expect(himawariLit(atElev(15), up)).toBeCloseTo(1, 12);
    const m = himawariLit(atElev(9), up);
    expect(m).toBeGreaterThan(0);
    expect(m).toBeLessThan(1);
    expect(HIM_LIT.lo).toBeCloseTo(Math.sin((3 * Math.PI) / 180), 12);
    expect(HIM_LIT.hi).toBeCloseTo(Math.sin((15 * Math.PI) / 180), 12);
  });
  it('3시간 지난 사진(가장 최근 유지)은 그 사진의 낮만 — 화면 시각에 새로 낮이 된 곳(사진엔 밤)엔 안 얹음', () => {
    const later = photoSunEcef(T + 3 * 3_600_000); // 화면 시각 해: 서쪽으로 45° 옮겨 감
    const p = at(-95); // 사진 시각엔 해 고도 약 2.5°(거의 밤) — 화면 시각(3시간 뒤)엔 해 고도 약 43°
    expect(elevSin(p)).toBeLessThan(HIM_LIT.lo);
    expect(p[0] * later[0] + p[1] * later[1] + p[2] * later[2]).toBeGreaterThan(0.6);
    expect(himawariLit(p, sun)).toBe(0);
  });
});

// #43 검토 1: 수집 누락으로 두 사진 간격이 길어도 한 장의 밤이 비치지 않음(장마다 찍힌 시각의 해로 가림)
describe('#43 두 사진은 각자 찍힌 시각의 해로 가린 뒤 섞음', () => {
  const TA = Date.parse('2026-11-23T03:00:00Z');
  const TB = TA + 4 * 3_600_000; // 누락으로 4시간 벌어진 두 장
  const sunA = photoSunEcef(TA), sunB = photoSunEcef(TB);
  const s = subsolarPoint(new Date(TA));
  const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
  const p = latLonToEcef(s.latDeg, s.lonDeg - 110); // A 시각엔 밤, B 시각(4시간 뒤, 해가 서쪽으로 60°)엔 해 고도 약 40°
  it('A의 밤 쪽은 섞는 동안 내내 A 몫 0 — 평균 시각 하나로 가리면 A의 밤이 비침', () => {
    expect(dot(p, sunA)).toBeLessThan(HIM_LIT.lo);
    expect(dot(p, sunB)).toBeGreaterThan(HIM_LIT.hi);
    for (const m of [0, 0.25, 0.5, 0.75, 1]) {
      const { wA, wB } = himawariBlend(p, sunA, sunB, m);
      expect(wA).toBe(0);
      expect(wB).toBeCloseTo(m, 12); // B의 낮은 섞는 몫만큼
    }
    // 대조: 평균 시각(A+2시간)의 해로 가렸다면 이 점이 얹혀 A의 밤 사진이 반쯤 비쳤을 것
    const mid = photoSunEcef((TA + TB) / 2);
    expect(himawariLit(p, mid)).toBeGreaterThan(0.5);
  });
  it('B의 밤 쪽은 B 몫 0, 두 장 모두 낮이면 몫 합 1', () => {
    const q = latLonToEcef(s.latDeg, s.lonDeg + 70); // A 시각엔 해 고도 약 20°, B 시각엔 밤
    expect(dot(q, sunB)).toBeLessThan(HIM_LIT.lo);
    for (const m of [0, 0.5, 1]) expect(himawariBlend(q, sunA, sunB, m).wB).toBe(0);
    const both = latLonToEcef(s.latDeg, s.lonDeg - 30); // 두 시각 모두 해가 높음
    const { wA, wB } = himawariBlend(both, sunA, sunB, 0.3);
    expect(wA + wB).toBeCloseTo(1, 12);
  });
});

describe('처음부터 최종 사진으로(사람 11/23 #274): 사진이 준비된 뒤에만 나타나기 시작', () => {
  const base = { listsTried: true, cloudSettled: true, himSettled: true, waitedSec: 0 };
  it('목록을 받아 봤고 구름·히마와리가 화면 시각 사진을 다 받았으면(또는 그 시각 사진이 없으면) 나타남', () => {
    expect(globePhotoReady(base)).toBe(true);
  });
  it('목록 전이거나 히마와리·구름 사진을 받는 중이면 기다림(바탕만으로 먼저 나타나지 않음)', () => {
    expect(globePhotoReady({ ...base, listsTried: false })).toBe(false);
    expect(globePhotoReady({ ...base, himSettled: false })).toBe(false);
    expect(globePhotoReady({ ...base, cloudSettled: false })).toBe(false);
  });
  it('photoWaitSec이 지나면 못 받았어도 바탕으로 나타남(영영 안 보이지 않게)', () => {
    expect(globePhotoReady({ listsTried: false, cloudSettled: false, himSettled: false, waitedSec: GLOBE.photoWaitSec })).toBe(true);
  });
});

describe('최대 대기 뒤 늦게 온 사진은 서서히(Codex fd05d8a ①)', () => {
  it('지구가 아직 안 보이면 바로 목표 무게', () => {
    expect(layerWeight(0, 1, 1 / 60, true)).toBe(1);
  });
  it('5초 뒤 바탕만으로 나타난 지구에 히마와리가 늦게 오면: 한 프레임에 1/(60·photoFadeSec)씩, photoFadeSec 뒤에 다 얹힘', () => {
    const dt = 1 / 60;
    expect(globePhotoReady({ listsTried: true, cloudSettled: true, himSettled: false, waitedSec: GLOBE.photoWaitSec })).toBe(true);
    let w = 0;
    const ws = [];
    for (let i = 0; i < Math.round(GLOBE.photoFadeSec * 60); i++) { w = layerWeight(w, 1, dt, false); ws.push(w); }
    expect(ws[0]).toBeCloseTo(dt / GLOBE.photoFadeSec, 12);
    for (let i = 1; i < ws.length; i++) expect(ws[i] - ws[i - 1]).toBeLessThanOrEqual(dt / GLOBE.photoFadeSec + 1e-12);
    expect(w).toBeCloseTo(1, 9);
    expect(GLOBE.photoFadeSec).toBeGreaterThanOrEqual(1);
  });
  it('#305: 지구가 보이는 동안 늦게 온 사진 층은 8초 이상에 걸쳐 섞임 — 1초에 무게 1/8 넘게 바뀌지 않음(순간이동처럼 보이지 않게)', () => {
    expect(GLOBE.photoFadeSec).toBeGreaterThanOrEqual(8);
    let w = 0;
    for (let i = 0; i < 60; i++) w = layerWeight(w, 1, 1 / 60, false);
    expect(w).toBeLessThanOrEqual(1 / 8 + 1e-9);
    expect(layerWeight(0, 1, 1, true)).toBe(1); // 아직 안 보이면 바로(첫 모습부터 맞는 구름)
  });
  it('사라질 때도 서서히, 목표를 넘지 않음', () => {
    expect(layerWeight(1, 0, 1 / 60, false)).toBeCloseTo(1 - 1 / 60 / GLOBE.photoFadeSec, 12);
    expect(layerWeight(0.999, 1, 1, false)).toBe(1);
  });
});
