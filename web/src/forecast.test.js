// 계약: docs/contracts-1A.md 3절(/forecast 상태와 화면 문구, 표시 Kp 반올림)과 5절(Kp → 오로라 단계)의 테스트 경계값.
// 기대값은 계약 표에서 옮겼다(현재 코드 출력을 옮겨 적지 않음).
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { AURORA_STAGES, fakeForecast, forecastLines, forecastView, gScale, isDemoMode, kpToStage, kstTime, readForecast, roundKp } from './forecast.js';

const F = (over = {}) => ({
  kp: 2.1, storm: false, g_scale: 0,
  target_start: '2026-11-24T03:00:00Z', target_end: '2026-11-24T06:00:00Z',
  issued_at: '2026-11-24T03:10:08Z', valid_until: '2026-11-24T06:00:00Z',
  model_version: '2026-11-23-01', ...over,
});
const R = (status, forecast = F()) => ({ status, now: '2026-11-24T06:04:00Z', model_version: '2026-11-23-01', forecast });

describe('5절 Kp → 단계 (경계는 이상)', () => {
  it.each([
    [0.0, 0], [1.99, 0], [2.0, 1],
    [3.99, 1], [4.0, 2], [4.99, 2],
    [5.0, 3], [6.99, 3], [7.0, 4], [9.0, 4],
  ])('Kp %s → 단계 %s', (kp, stage) => expect(kpToStage(kp)).toBe(stage));

  it('kp가 null·문자열·NaN·범위 밖이면 끔(null)', () => {
    for (const v of [null, undefined, '5', NaN, Infinity, -0.01, 9.01]) expect(kpToStage(v)).toBeNull();
  });

  it('단계별 밝기·고리 아래 끝 자기위도가 5절 표와 같다', () => {
    expect(AURORA_STAGES.map((s) => s.brightness)).toEqual([0.15, 0.35, 0.6, 0.85, 1.0]);
    expect(AURORA_STAGES.map((s) => s.edgeLatDeg)).toEqual([64, 60, 57, 54, 50]);
  });

  it('화면은 받은 kp를 다시 반올림하지 않는다: 4.995가 오면 5 미만이므로 단계 2', () => {
    expect(kpToStage(4.995)).toBe(2);
  });
});

describe('3절 표시 Kp 반올림 (api 규칙, 가짜 응답이 따라 함)', () => {
  it.each([
    [-0.3, 0], [9.4, 9],
    [4.994999, 4.99], [4.995, 5.0], [6.995, 7.0],
    [-0.004, 0], [9.004, 9],
    [2.345, 2.35], [3.6666667, 3.67], [1e-7, 0],
  ])('모델 출력 %s → kp %s', (x, kp) => expect(roundKp(x)).toBe(kp));

  it('4.994999 → storm false / 4.995 → storm true·G1 / 6.995 → G3 (가짜 응답)', () => {
    const a = fakeForecast({ status: 'ok', kp: 4.994999 }).forecast;
    const b = fakeForecast({ status: 'ok', kp: 4.995 }).forecast;
    const c = fakeForecast({ status: 'ok', kp: 6.995 }).forecast;
    expect([a.kp, a.storm, a.g_scale]).toEqual([4.99, false, 0]);
    expect([b.kp, b.storm, b.g_scale]).toEqual([5.0, true, 1]);
    expect([c.kp, c.g_scale]).toEqual([7.0, 3]);
  });

  it.each([[4.99, 0], [5.0, 1], [6.0, 2], [7.0, 3], [8.0, 4], [9.0, 5]])('표시 Kp %s → G%s', (kp, g) =>
    expect(gScale(kp)).toBe(g));

  it('숫자가 아니면 오류', () => {
    expect(() => roundKp('5')).toThrow(TypeError);
    expect(() => roundKp(NaN)).toThrow(TypeError);
  });
});

describe('3절 상태별 화면 (spec 4-2)', () => {
  it('ok: 오로라 켬 + 발행·만료 (KST), 연출 문구는 화면에 없음(#312 ⑥)', () => {
    const v = forecastView(R('ok', F({
      kp: 3.67, target_start: '2026-11-24T06:00:00Z', target_end: '2026-11-24T09:00:00Z',
      issued_at: '2026-11-24T06:10:12Z', valid_until: '2026-11-24T09:00:00Z',
    })));
    expect(v.stage).toBe(1);
    expect(v.headline).toBe('');
    expect(v.staged).toBeUndefined(); // #312 ⑥ 화면에 늘 띄우지 않음(출처 패널에만)
    expect(v.detail).toBe('예보 Kp 3.67 · 대상 15:00~18:00 KST · 발행 15:10 · 18:00 만료');
  });

  it('ok + 폭풍이면 G 등급을 같이', () => {
    const v = forecastView(R('ok', F({ kp: 5.33, storm: true, g_scale: 1 })));
    expect(v.stage).toBe(3);
    expect(v.detail).toContain('폭풍 G1');
  });

  it('issuing: "다음 예보 준비 중" + 이전 예보 대상·만료, 이전 단계 유지 (계약 예시 문구)', () => {
    const v = forecastView(R('issuing'));
    expect(v.headline).toBe('다음 예보 준비 중');
    expect(v.detail).toBe('이전 예보 Kp 2.10 · 대상 12:00~15:00 KST · 15:00 만료');
    expect(v.stage).toBe(1);
    expect(v.staged).toBeUndefined(); // #312 ⑥ 화면에 늘 띄우지 않음(출처 패널에만)
  });

  it('input_missing: "입력 부족으로 새 예보를 내지 못함" + 이전 예보', () => {
    const v = forecastView(R('input_missing'));
    expect(v.headline).toBe('입력 부족으로 새 예보를 내지 못함');
    expect(v.detail).toContain('이전 예보 Kp 2.10');
    expect(v.stage).toBe(1);
  });

  it('expired + 이전 예보 5.33 → 단계 3 + "예보가 만료됨" + 이전 예보 대상·만료', () => {
    const v = forecastView(R('expired', F({ kp: 5.33, storm: true, g_scale: 1 })));
    expect(v.stage).toBe(3);
    expect(v.headline).toBe('예보가 만료됨');
    expect(v.detail).toBe('이전 예보 Kp 5.33 · 대상 12:00~15:00 KST · 15:00 만료');
  });

  it.each(['issuing', 'input_missing', 'expired'])('%s + forecast: null → 끔 + "예보 없음"', (s) => {
    const v = forecastView(R(s, null));
    expect(v.stage).toBeNull();
    expect(v.detail).toBe('예보 없음');
    expect(v.staged).toBeUndefined();
  });

  it('머리 문구에 "지난 예보"를 쓰지 않는다 (결정 010)', () => {
    for (const s of ['issuing', 'input_missing', 'expired']) expect(forecastView(R(s)).headline).not.toContain('지난 예보');
  });

  it('no_model: "모델 준비 중" + 끔 (예보 행이 있어도)', () => {
    const v = forecastView({ status: 'no_model', now: '2026-11-20T09:00:00Z', model_version: 'none', forecast: F() });
    expect(v).toMatchObject({ status: 'no_model', stage: null, headline: '모델 준비 중' });
  });

  it('응답 없음(null)·모르는 status·JSON 아님 → "예보를 받지 못함" + 끔', () => {
    for (const res of [null, undefined, 'oops', {}, { status: 'weird', forecast: F() }]) {
      expect(forecastView(res)).toMatchObject({ status: 'unreachable', stage: null, headline: '예보를 받지 못함' });
    }
  });

  it('kp가 null이거나 숫자가 아니면 끔', () => {
    expect(forecastView(R('ok', F({ kp: null }))).stage).toBeNull();
    expect(forecastView(R('expired', F({ kp: '5.33' }))).stage).toBeNull();
  });
});

describe('가짜 응답이 계약 3절 모양을 따른다', () => {
  const now = new Date('2026-11-24T06:04:00Z');
  it('ok: now가 속한 블록, valid_until = target_end, 시각은 ISO UTC Z', () => {
    const r = fakeForecast({ status: 'ok', kp: 3.67, now: new Date('2026-11-24T06:12:03Z') });
    expect(Object.keys(r)).toEqual(['status', 'now', 'model_version', 'forecast']);
    expect(r.now).toBe('2026-11-24T06:12:03Z');
    expect(r.forecast).toMatchObject({
      kp: 3.67, storm: false, g_scale: 0, target_start: '2026-11-24T06:00:00Z', target_end: '2026-11-24T09:00:00Z',
      valid_until: '2026-11-24T09:00:00Z', issued_at: '2026-11-24T06:10:12Z',
    });
  });
  it('issuing(발표 시각 06:04): 03:00 블록 예보, valid_until 06:00', () => {
    const r = fakeForecast({ status: 'issuing', kp: 2.1, now });
    expect(r.forecast.target_start).toBe('2026-11-24T03:00:00Z');
    expect(r.forecast.valid_until).toBe('2026-11-24T06:00:00Z');
  });
  it('no_model: model_version none, forecast null / 이전 예보 없음 선택 시 forecast null', () => {
    expect(fakeForecast({ status: 'no_model', kp: 3, now })).toMatchObject({ model_version: 'none', forecast: null });
    expect(fakeForecast({ status: 'expired', kp: 3, now, withForecast: false }).forecast).toBeNull();
  });
  it('모르는 status는 오류', () => expect(() => fakeForecast({ status: 'stale', kp: 1 })).toThrow(RangeError));
});

describe('KST 시각', () => {
  it('UTC + 9시간, 날짜를 넘겨도 시:분만', () => {
    expect(kstTime('2026-11-24T06:00:00Z')).toBe('15:00');
    expect(kstTime('2026-11-24T21:30:00Z')).toBe('06:30');
    expect(kstTime('nope')).toBeNull();
  });
});

describe('계약 9절: 손상된 예보 응답', () => {
  const omit = (k) => { const f = F({ kp: 5.33, storm: true, g_scale: 1 }); delete f[k]; return f; };
  const broken = [
    ['issued_at 없음', omit('issued_at')],
    ['target_start 없음', omit('target_start')],
    ['valid_until 없음', omit('valid_until')],
    ['kp 없음', omit('kp')],
    ['issued_at 형식 오류', F({ issued_at: 'yesterday' })],
    ['시각이 UTC Z가 아님', F({ target_start: '2026-11-24T12:00:00+09:00' })],
    ['날짜만', F({ valid_until: '2026-11-24' })],
    ['target_end 형식 오류', F({ target_end: 42 })],
    ['kp 문자열', F({ kp: '2.10' })],
    ['kp 범위 밖', F({ kp: 9.5, storm: true, g_scale: 5 })],
    ['storm이 kp와 안 맞음(2.10인데 true)', F({ storm: true })],
    ['storm이 kp와 안 맞음(5.33인데 false)', F({ kp: 5.33, storm: false, g_scale: 1 })],
    ['g_scale이 kp와 안 맞음(7.00인데 2)', F({ kp: 7, storm: true, g_scale: 2 })],
    ['storm 없음', omit('storm')],
    ['g_scale 없음', omit('g_scale')],
    ['g_scale 문자열', F({ kp: 5.33, storm: true, g_scale: '1' })],
    ['forecast가 배열', []],
    ['forecast가 문자열', 'ok'],
  ];
  it.each(broken)('ok + %s → "예보를 받지 못함" + 끔', (_, f) => {
    const v = forecastView(R('ok', f));
    expect(v).toMatchObject({ status: 'unreachable', stage: null, headline: '예보를 받지 못함' });
  });
  it('ok + forecast 없음(null) → "예보를 받지 못함" + 끔', () => {
    expect(forecastView(R('ok', null))).toMatchObject({ status: 'unreachable', stage: null, headline: '예보를 받지 못함' });
    const { forecast, ...noKey } = R('ok'); void forecast;
    expect(forecastView(noKey)).toMatchObject({ status: 'unreachable', stage: null });
  });
  it.each(['issuing', 'input_missing', 'expired'])('%s + 깨진 이전 예보 → 끔(지어내지 않음), 상태 문구는 유지', (st) => {
    const v = forecastView(R(st, omit('issued_at')));
    expect(v.stage).toBeNull();
    expect(v.headline).toBe(forecastView(R(st)).headline);
    expect(v.staged).toBeUndefined();
  });
  it('target_end가 없으면 valid_until로 대상 끝을 표시 (3절: valid_until = target_end)', () => {
    expect(readForecast(omit('target_end'))?.end).toBe('15:00');
  });
  it('정상 예보와 가짜 응답(모든 Kp 경계)은 검증을 통과', () => {
    expect(readForecast(F())).not.toBeNull();
    for (const kp of [0, 1.99, 2, 4.995, 5, 6.995, 7, 9]) expect(readForecast(fakeForecast({ status: 'ok', kp }).forecast)).not.toBeNull();
  });
});

// #176: '태양 위치(밤 쪽 판정)' 선택은 하나의 시계(Q91) 뒤로 뜻이 없어 뺌. 예보 미리보기 묶음은 개발·시연(?demo)에서만 보임
describe('설정: 예보 미리보기 묶음 (#176)', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  it('태양 위치 선택(fc-sun)이 없다', () => {
    expect(html).not.toContain('fc-sun');
    expect(html).not.toContain('태양 위치(밤 쪽 판정)');
  });
  it('예보 미리보기 묶음 전체(제목 포함)가 처음에는 숨김 — 운영 화면에서 안 보임', () => {
    const fs = html.match(/<fieldset id="fc-demo"([^>]*)>([\s\S]*?)<\/fieldset>/);
    expect(fs).not.toBeNull();
    expect(fs[1]).toMatch(/\bhidden\b/);
    expect(fs[2]).toContain('예보 미리보기');
    expect(fs[2]).toContain('id="fc-source"');
  });
});

describe('가짜 응답을 쓰는 때 (Codex P1)', () => {
  it('운영 빌드 + 주소에 demo 없음 → 실제 서버만', () => {
    expect(isDemoMode({ dev: false, search: '' })).toBe(false);
    expect(isDemoMode({ dev: false, search: '?foo=1' })).toBe(false);
    expect(isDemoMode({ dev: false, search: '?demonstration' })).toBe(false);
  });
  it('개발 서버이거나 주소에 ?demo가 있으면 가짜 응답 가능', () => {
    expect(isDemoMode({ dev: true, search: '' })).toBe(true);
    expect(isDemoMode({ dev: false, search: '?demo' })).toBe(true);
    expect(isDemoMode({ dev: false, search: '?x=1&demo=1' })).toBe(true);
  });
});

// #312 ⑥ Codex 지적 ①: 연출 문구를 뺀 뒤 정상 예보 상자가 비지 않게 — 머리 줄에 Kp·대상 시각, 자세한 줄은 그대로
describe('예보 상자 줄 (forecastLines)', () => {
  const okView = () => forecastView(R('ok', F({
    kp: 3.67, target_start: '2026-11-24T06:00:00Z', target_end: '2026-11-24T09:00:00Z',
    issued_at: '2026-11-24T06:10:12Z', valid_until: '2026-11-24T09:00:00Z',
  })));
  it('ok: 머리 줄 = 예보 Kp·대상 시각(KST), 자세한 줄 = 발행·만료까지', () => {
    const [head, detail, fake] = forecastLines(okView());
    expect(head).toBe('예보 Kp 3.67 · 대상 15:00~18:00 KST');
    expect(detail).toBe('예보 Kp 3.67 · 대상 15:00~18:00 KST · 발행 15:10 · 18:00 만료');
    expect(fake).toBe('');
  });
  it('ok + 폭풍: 머리 줄에 G 등급', () => {
    expect(forecastLines(forecastView(R('ok', F({ kp: 5.33, storm: true, g_scale: 1 }))))[0]).toContain('폭풍 G1');
  });
  it('다른 상태는 머리 줄 = 상태 문구 그대로, 가짜면 셋째 줄', () => {
    expect(forecastLines(forecastView(R('issuing')))[0]).toBe('다음 예보 준비 중');
    expect(forecastLines(forecastView(null))[0]).toBe('예보를 받지 못함');
    expect(forecastLines(forecastView(R('issuing')), true)[2]).toContain('가짜 응답');
  });
  it('화면: 머리 줄은 비어 있을 때만 숨고, 자세한 줄은 마우스를 올릴 때만(index.html)', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).toMatch(/#forecast-headline:empty[^{]*\{ display: none; \}/);
    expect(html).not.toMatch(/#forecast-headline \{[^}]*display: none/);
    expect(html).toMatch(/#forecast-detail \{ display: none; \}/);
  });
});
