// 헬멧 화면 글자(#169): Kp 게이지·거리 단위·망원 한 줄. 기대값은 단위 규칙에서 직접 계산.
import { describe, expect, it } from 'vitest';
import { FAKE_HUD_TAG, hudForecastLine, hudForecastState, kmLabel, kpGauge, lyLabel, scopeLine, targetDistance } from './hud-info.js';
import { HEADLINES, fakeForecast, forecastView } from './forecast.js';

describe('Kp 게이지', () => {
  it.each([
    [0, 0, 'Kp 0.00'], [3.67, 3, 'Kp 3.67'], [4.4, 4, 'Kp 4.40'], [9, 9, 'Kp 9.00'], [12, 9, 'Kp 9.00'], [-1, 0, 'Kp 0.00'],
    [4.99, 4, 'Kp 4.99'], [5, 5, 'Kp 5.00'], // Codex 5df10ed 지적 3: 받은 값 그대로(4.99를 5.0으로 올리지 않음), 칸도 폭풍 경계 5에서
  ])('Kp %s → %s칸, %s', (kp, filled, text) => {
    expect(kpGauge(kp)).toEqual({ filled, text });
  });
  it('모르면(null·NaN·글자) 그리지 않음', () => {
    for (const kp of [null, undefined, NaN, '3']) expect(kpGauge(kp)).toBeNull();
  });
});

describe('거리 글자', () => {
  it('km: 억·만·그대로', () => {
    expect(kmLabel(1.496e8)).toBe('약 1.5억 km');
    expect(kmLabel(76_880)).toBe('약 7.7만 km');
    expect(kmLabel(3474)).toBe('약 3,474 km');
    expect(kmLabel(0)).toBeNull();
  });
  it('광년: 정보 카드와 같은 억·만 글자(유효 숫자 3자리)', () => {
    expect(lyLabel(2_500_000)).toBe('약 250만 광년');
    expect(lyLabel(25_000)).toBe('약 2만 5,000 광년');
    expect(lyLabel(1_500)).toBe('약 1,500 광년');
    expect(lyLabel(445)).toBe('약 445 광년');
    expect(lyLabel(0)).toBeNull();
  });
  // Codex 008f770 지적 2: 기대값은 코드 상수가 아니라 1차 자료 숫자에서 직접(11/23 다시 열어 확인)
  //   NASA Hubble Messier 목록: M31 2.5 million ly · M42 1,500 ly · M45 445 ly · M13 25,000 ly
  //   대마젤란 49.97 kpc(Pietrzyński 2013, arXiv:1303.2063) · 소마젤란 62.44 kpc(Graczyk 2020, arXiv:2010.08754), 1 kpc = 3,261.56 광년
  it.each([
    ['m31', '약 250만 광년'], ['m42', '약 1,500 광년'], ['m45', '약 445 광년'], ['m13', '약 2만 5,000 광년'],
    ['lmc', '약 16만 3,000 광년'], // 49.97 × 3,261.56 = 162,980 → 3자리
    ['smc', '약 20만 4,000 광년'], // 62.44 × 3,261.56 = 203,652 → 3자리
  ])('명소 %s → %s (1차 자료)', (key, want) => {
    expect(targetDistance(key)).toBe(want);
  });
  it('대상별: 해 1 AU, 지구는 화면 설정 거리(연출 표시), 행성은 그 시각 거리, 명소는 표', () => {
    expect(targetDistance('sun')).toBe('약 1.5억 km');
    expect(targetDistance('earth', { earthKm: 76_880 })).toBe('약 7.7만 km (연출)');
    expect(targetDistance('jupiter', { planetsAu: { jupiter: 4.2 } })).toBe(kmLabel(4.2 * 149_597_870.7));
    expect(targetDistance('nothing')).toBeNull();
    expect(targetDistance('earth')).toBeNull(); // 거리를 모르면 지어내지 않음
  });
});

describe('망원 한 줄', () => {
  it('배율 · 이름 · 거리, 잠근 대상이 없으면 배율만, 망원이 아니면 없음', () => {
    expect(scopeLine('망원 ×40', '목성', '약 6.3억 km')).toBe('망원 ×40 · 목성 · 약 6.3억 km');
    expect(scopeLine('망원 ×40', null, null)).toBe('망원 ×40');
    expect(scopeLine(null, '목성', '약 6.3억 km')).toBeNull();
  });
});

// Codex 5df10ed 지적 2: 1인칭에서 예보 상자를 숨기므로 HUD에 상태·대상 구간·만료(계약 3·5절)를 작게 — '연출' 표시는 출처 패널에만(#312 ⑥)
describe('HUD 예보 한 줄', () => {
  const now = new Date(Date.UTC(2026, 10, 23, 3, 0));
  const view = (status, withForecast = true) => forecastView(fakeForecast({ status, kp: 4.99, now, withForecast }));
  it('ok: 예보 Kp 그대로·대상 구간·만료, 연출 표시 없음', () => {
    const line = hudForecastLine(view('ok'));
    expect(line).toMatch(/예보 Kp 4\.99/);
    expect(line).toMatch(/대상 \d\d:\d\d~\d\d:\d\d KST/);
    expect(line).toMatch(/\d\d:\d\d 만료/);
    expect(line).toMatch(/만료$/);
    expect(line).not.toContain('연출');
  });
  it.each(['issuing', 'input_missing', 'expired'])('%s: 상태 문구 + 이전 예보 구간·만료, 연출 표시 없음', (st) => {
    const line = hudForecastLine(view(st));
    expect(line.startsWith(HEADLINES[st])).toBe(true);
    expect(line).toMatch(/이전 예보 Kp 4\.99 · 대상 .* KST · .* 만료$/);
  });
  it('이전 예보 없음·모델 준비 중·받지 못함은 상태 문구로 구분(연출 표시 없음)', () => {
    expect(hudForecastLine(view('expired', false))).toBe(`${HEADLINES.expired} · 예보 없음`);
    expect(hudForecastLine(view('no_model'))).toBe(HEADLINES.no_model);
    expect(hudForecastLine(forecastView(null))).toBe(HEADLINES.unreachable);
    expect(hudForecastLine(null)).toBe('');
  });
  it('가짜 응답(showForecast의 fake=true)이면 줄 끝에 구분 표시, 실제 응답이면 없음', () => {
    const v = view('ok');
    expect(hudForecastLine(hudForecastState(v, true))).toBe(`${hudForecastLine(v)} · ${FAKE_HUD_TAG}`);
    expect(hudForecastLine(hudForecastState(v, false))).not.toContain(FAKE_HUD_TAG);
    expect(hudForecastLine(hudForecastState(view('no_model'), true))).toBe(`${HEADLINES.no_model} · ${FAKE_HUD_TAG}`);
    expect(hudForecastState(null, true)).toBeNull();
  });
});
