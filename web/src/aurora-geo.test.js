// 계약: 계약 5절(단계 바뀜 30초, 움직임 줄이기는 밝기만)과 조사 추천값 표(폭 6°/8°, 10초 일렁임 0.85~1,
// 밤 쪽에만, 원판 좌표). 태양 위치는 알려진 천문 사실(분점·지점·균시차)로 확인한다.
import { describe, expect, it } from 'vitest';
import { AURORA_STAGES, fakeForecast, forecastView } from './forecast.js';
import {
  AURORA, auroraBreath, bandFor, createTransition, ecefToDisc, latLonToEcef, magneticLatDeg, solarZenithDeg, subsolarPoint,
} from './aurora-geo.js';
import { auroraTarget } from './aurora-setting.js';

describe('태양 바로 아래 점', () => {
  it('2026 춘분(3/20 14:46 UTC) 적위 ≈ 0°, 하지(6/21 08:24 UTC) ≈ +23.44°', () => {
    expect(subsolarPoint(new Date('2026-03-20T14:46:00Z')).latDeg).toBeCloseTo(0, 1);
    expect(subsolarPoint(new Date('2026-06-21T08:24:00Z')).latDeg).toBeCloseTo(23.44, 1);
  });
  it('1/1 12:00 UTC: 균시차 약 −3.3분 → 경도 약 +0.8°', () => {
    expect(Math.abs(subsolarPoint(new Date('2026-01-01T12:00:00Z')).lonDeg - 0.8)).toBeLessThan(0.2);
  });
  it('발표 시각 11/24 06:00 UTC: 적위 약 −20.6°, 경도 약 86.7°E (조사 3절)', () => {
    const s = subsolarPoint(new Date('2026-11-24T06:00:00Z'));
    expect(Math.abs(s.latDeg + 20.6)).toBeLessThan(0.15);
    expect(Math.abs(s.lonDeg - 86.7)).toBeLessThan(0.3);
  });
});

describe('원판 좌표 (위성 동경 140.7°: x 동, y 북, z 위성 쪽)', () => {
  const close = (a, b) => a.forEach((v, i) => expect(v).toBeCloseTo(b[i], 12));
  it('위성 바로 아래 → (0,0,1), 북극 → (0,1,0), 동쪽 90° 적도 → (1,0,0)', () => {
    close(ecefToDisc(latLonToEcef(0, 140.7), 140.7), [0, 0, 1]);
    close(ecefToDisc(latLonToEcef(90, 0), 140.7), [0, 1, 0]);
    close(ecefToDisc(latLonToEcef(0, 140.7 + 90), 140.7), [1, 0, 0]);
  });
});

describe('자기위도 (쌍극자)', () => {
  it('자기 북극은 90°, 지리 북극은 극의 위도(80.8°), 자기 남극은 −90°', () => {
    expect(magneticLatDeg(AURORA.magPole.latDeg, AURORA.magPole.lonDeg)).toBeCloseTo(90, 6);
    expect(magneticLatDeg(90, 0)).toBeCloseTo(80.8, 6);
    expect(magneticLatDeg(-AURORA.magPole.latDeg, AURORA.magPole.lonDeg + 180)).toBeCloseTo(-90, 6);
  });
});

describe('발표 시각의 밤 (조사 3절: 북쪽은 알래스카 쪽만 밤, 남쪽 고리는 백야)', () => {
  const t = new Date('2026-11-24T06:00:00Z'); // 15:00 KST
  it('페어뱅크스(64.8°N 147.7°W, 현지 21시)는 완전히 밤(천정각 > 100°)', () => {
    expect(solarZenithDeg(64.8, -147.7, t)).toBeGreaterThan(AURORA.nightFullDeg);
  });
  it('히마와리에서 보이는 남쪽 고리(자기위도 −50°~−72°)에는 완전한 밤(천정각 > 100°)이 없다(조사: 모두 102° 미만)', () => {
    const sat = latLonToEcef(0, 140.7);
    let checked = 0;
    for (let lat = -90; lat <= -30; lat += 1) {
      for (let lon = -180; lon < 180; lon += 2) {
        const p = latLonToEcef(lat, lon);
        if (p[0] * sat[0] + p[1] * sat[1] + p[2] * sat[2] < Math.cos((81.3 * Math.PI) / 180)) continue; // 안 보이는 쪽
        const m = magneticLatDeg(lat, lon);
        if (m > -50 || m < -72) continue;
        checked++;
        expect(solarZenithDeg(lat, lon, t)).toBeLessThan(AURORA.nightFullDeg);
      }
    }
    expect(checked).toBeGreaterThan(100);
  });
});

describe('단계 → 띠', () => {
  it('폭은 단계 0~2 6°, 단계 3·4 8°, 경계·밝기는 5절 표 그대로', () => {
    expect(AURORA_STAGES.map((s) => bandFor(s).widthDeg)).toEqual([6, 6, 6, 8, 8]);
    expect(bandFor(AURORA_STAGES[3])).toMatchObject({ brightness: 0.85, edgeLatDeg: 54 });
  });
  it('끔(null) → 밝기 0', () => expect(bandFor(null).brightness).toBe(0));
});

describe('단계 바뀜 30초 (계약 5절)', () => {
  const s1 = bandFor(AURORA_STAGES[1]);
  const s4 = bandFor(AURORA_STAGES[4]);
  it('바뀐 직후는 그대로, 15초에 정확히 중간, 30초에 목표', () => {
    const tr = createTransition(s1);
    tr.setTarget(s4);
    expect(tr.step(0)).toEqual(s1);
    const mid = tr.step(15);
    expect(mid.brightness).toBeCloseTo((0.35 + 1.0) / 2, 12);
    expect(mid.edgeLatDeg).toBeCloseTo((60 + 50) / 2, 12);
    expect(tr.step(15)).toEqual(s4);
    expect(tr.step(100)).toEqual(s4);
  });
  it('29초에는 아직 목표 전 (급하게 바뀌지 않음)', () => {
    const tr = createTransition(s1);
    tr.setTarget(s4);
    expect(tr.step(29).brightness).toBeLessThan(1.0);
  });
  it('끔이 목표면 보간 없이 바로 0 (계약 9절: 즉시 끔), 위치는 그대로', () => {
    const tr = createTransition(s4);
    tr.setTarget(bandFor(null));
    expect(tr.step(0)).toEqual({ brightness: 0, edgeLatDeg: 50, widthDeg: 8 });
  });
  it('단계 사이 바뀌는 도중에 끄면 그 순간 0', () => {
    const tr = createTransition(s1);
    tr.setTarget(s4);
    tr.step(10);
    tr.setTarget(bandFor(null));
    expect(tr.step(0).brightness).toBe(0);
  });
  it('꺼진 상태에서 켜면 보간 없이 바로 목표 (30초 보간은 유효 단계 사이만)', () => {
    const tr = createTransition({ brightness: 0, edgeLatDeg: 64, widthDeg: 6 });
    tr.setTarget(s4);
    expect(tr.step(0)).toEqual(s4);
  });
  it('같은 목표를 다시 줘도 처음부터 다시 시작하지 않음 (매 응답마다 깜빡이지 않게)', () => {
    const tr = createTransition(s1);
    tr.setTarget(s4);
    tr.step(20);
    tr.setTarget(s4);
    expect(tr.step(10)).toEqual(s4);
  });
});

describe('일렁임 (결정 011: 10초 리듬)', () => {
  it('0.85~1.00 사이, 10초 주기, 움직임 줄이기면 1', () => {
    const vals = Array.from({ length: 1000 }, (_, i) => auroraBreath(i * 0.01, false));
    expect(Math.min(...vals)).toBeCloseTo(0.85, 3);
    expect(Math.max(...vals)).toBeCloseTo(1.0, 3);
    expect(auroraBreath(3.7, false)).toBeCloseTo(auroraBreath(13.7, false), 12);
    expect(auroraBreath(2.5, true)).toBe(1);
  });
});

describe('정상 → 끔 전환: 문구와 렌더를 함께 (계약 5·9절)', () => {
  const now = new Date('2026-11-24T06:12:03Z');
  const okView = forecastView(fakeForecast({ status: 'ok', kp: 5.33, now }));
  const band = (v) => bandFor(v.stage === null ? null : AURORA_STAGES[v.stage]);
  const cases = [
    ['응답 없음', null, '예보를 받지 못함', ''],
    ['모델 없음', fakeForecast({ status: 'no_model', kp: 5, now }), '모델 준비 중', ''],
    ['예보 없음(만료 + forecast null)', fakeForecast({ status: 'expired', kp: 5, now, withForecast: false }), '예보가 만료됨', '예보 없음'],
    ['깨진 ok(issued_at 없음)', { ...fakeForecast({ status: 'ok', kp: 5, now }), forecast: { kp: 5, storm: true, g_scale: 1, target_start: '2026-11-24T06:00:00Z', valid_until: '2026-11-24T09:00:00Z' } }, '예보를 받지 못함', ''],
  ];
  it.each(cases)('%s: 바로 다음 프레임에 오로라 0, 연출 표시 없음, 상태 문구', (_, res, headline, detail) => {
    const tr = createTransition();
    tr.setTarget(band(okView));
    expect(tr.step(1 / 60).brightness).toBeCloseTo(0.85, 12);
    const v = forecastView(res);
    tr.setTarget(band(v));
    expect(tr.step(1 / 60).brightness).toBe(0);
    expect(v.staged).toBeUndefined(); // #312 ⑥ 연출 문구는 출처 패널에만
    expect(v.headline).toBe(headline);
    expect(v.detail).toBe(detail);
  });
  it('유효 단계 사이(ok Kp 2 → ok Kp 8)는 30초 보간: 1초 뒤 아직 중간', () => {
    const tr = createTransition();
    tr.setTarget(band(forecastView(fakeForecast({ status: 'ok', kp: 2, now }))));
    tr.step(0);
    tr.setTarget(band(forecastView(fakeForecast({ status: 'ok', kp: 8, now }))));
    const b = tr.step(1).brightness;
    expect(b).toBeGreaterThan(0.35);
    expect(b).toBeLessThan(0.4);
    expect(tr.step(29).brightness).toBe(1);
  });
});

describe('오로라 표시 꺼짐(설정 기본값, Q32): 목표 null = 끔 (#64)', () => {
  // main.js는 auroraTarget(enabled, band)을 그대로 setStage에 넘긴다. 꺼져 있으면 null(aurora-setting 계약)
  const now = new Date('2026-11-24T06:12:03Z');
  const band = (v) => bandFor(v.stage === null ? null : AURORA_STAGES[v.stage]);
  const okBand = band(forecastView(fakeForecast({ status: 'ok', kp: 5.33, now })));
  it('처음부터 꺼짐: null을 넣어도 오류 없이 밝기 0', () => {
    const tr = createTransition();
    expect(() => tr.setTarget(auroraTarget(false, okBand))).not.toThrow();
    expect(tr.step(1 / 60).brightness).toBe(0);
  });
  it('켜짐 → 끔(null): 바로 0, 위치는 그대로', () => {
    const tr = createTransition();
    tr.setTarget(auroraTarget(true, okBand));
    const before = tr.step(1 / 60);
    tr.setTarget(auroraTarget(false, okBand));
    const after = tr.step(1 / 60);
    expect(after.brightness).toBe(0);
    expect(after.edgeLatDeg).toBe(before.edgeLatDeg);
    expect(after.widthDeg).toBe(before.widthDeg);
  });
  it('끔(null) → 켬: 보간 없이 바로 예보 단계', () => {
    const tr = createTransition();
    tr.setTarget(null);
    tr.setTarget(auroraTarget(true, okBand));
    expect(tr.step(1 / 60).brightness).toBeCloseTo(okBand.brightness, 12);
  });
  it.each([
    ['응답 없음', null],
    ['예보 없음(만료 + forecast null)', fakeForecast({ status: 'expired', kp: 5, now, withForecast: false })],
    ['모델 없음', fakeForecast({ status: 'no_model', kp: 5, now })],
  ])('꺼짐 중 %s → 다시 꺼짐: 오류 없이 0 유지', (_, res) => {
    const tr = createTransition();
    tr.setTarget(null);
    expect(() => tr.setTarget(auroraTarget(false, band(forecastView(res))))).not.toThrow();
    expect(() => tr.setTarget(auroraTarget(true, band(forecastView(res))))).not.toThrow();
    expect(tr.step(1 / 60).brightness).toBe(0);
  });
  it('undefined도 끔으로', () => {
    const tr = createTransition();
    expect(() => tr.setTarget(undefined)).not.toThrow();
    expect(tr.step(1).brightness).toBe(0);
  });
});

describe('Q84: 위로만 키우기(연출) — 옆은 그대로', () => {
  it('h = 1이면 실제 층(녹색 100~150, 붉은 150~300 km)', async () => {
    const { auroraLayersKm } = await import('./aurora-geo.js');
    expect(auroraLayersKm(1)).toEqual({ green: [100, 150], red: [150, 300] });
  });
  it('아래 끝 100 km는 그대로, 위 끝만 100 + 200·h, 층이 이어짐', async () => {
    const { auroraLayersKm } = await import('./aurora-geo.js');
    for (const h of [1.5, 2, 3.5, 5]) {
      const L = auroraLayersKm(h);
      expect(L.green[0]).toBe(100);
      expect(L.green[1]).toBeCloseTo(100 + 50 * h, 10);
      expect(L.red[0]).toBe(L.green[1]);
      expect(L.red[1]).toBeCloseTo(100 + 200 * h, 10);
    }
  });
  it('1 미만·숫자 아님은 1, 상한을 넘으면 상한', async () => {
    const { auroraLayersKm, AURORA_HEIGHT_MAX } = await import('./aurora-geo.js');
    expect(auroraLayersKm(0.2)).toEqual(auroraLayersKm(1));
    expect(auroraLayersKm(NaN)).toEqual(auroraLayersKm(1));
    expect(auroraLayersKm(99)).toEqual(auroraLayersKm(AURORA_HEIGHT_MAX));
  });
  it('그릴 원판 크기: h = 1이면 예전(1.06) 근처, 높을수록 커지고 꼭대기 층을 덮음', async () => {
    const { auroraMeshScale, auroraLayersKm, kmToR, SAT_R, TAN_LIMB, AURORA_HEIGHT_MAX } = await import('./aurora-geo.js');
    expect(auroraMeshScale(1)).toBeGreaterThan(1.05);
    expect(auroraMeshScale(1)).toBeLessThan(1.08);
    expect(auroraMeshScale(AURORA_HEIGHT_MAX)).toBeGreaterThan(auroraMeshScale(2));
    const top = kmToR(auroraLayersKm(AURORA_HEIGHT_MAX).red[1]);
    const limbDisc = Math.tan(Math.asin(top / SAT_R)) / TAN_LIMB; // 꼭대기 층 가장자리가 원판 좌표에서 닿는 곳
    expect(auroraMeshScale(AURORA_HEIGHT_MAX)).toBeGreaterThan(limbDisc);
  });
});
