// 하늘 타임랩스 계약 (#12·#43, 결정 016): 시계는 층마다 따로 — 지구 구름 최근 24시간(?tl=N), 태양 최근 7일·하루 10초(?stl=N).
// 지금에서 머문 뒤 천천히 처음으로, 사진 사이는 실제 촬영 시각 간격으로 두 장만 섞음, 끄면 지금.
import { describe, expect, it } from 'vitest';
import {
  addSpan, agoLabel, blendAt, clockAt, clockPlan, createClock, framesToKeep, LAPSE, realAgoMs, recentFrames, secPerHourFromQuery,
  setClockOn, sortFrames, spanHours, stepClock, TIMELAPSE,
} from './timelapse.js';
import sunMeta from '../public/sun/frames.json';

const at = (h, m = 0) => ({
  url: `/x/${h}_${m}.jpg`,
  observedAtUtc: new Date(Date.UTC(2026, 10, 19, h, m)).toISOString().replace('.000Z', 'Z'),
});

describe('속도: 층마다 한 가지, URL로만 바꿈', () => {
  it('지구 기본은 하루 3분 = 실제 1시간 7.5초(결정 016, ?tl=180과 같음)', () => {
    expect(LAPSE.earth.secPerHour * 24).toBe(180);
    expect(secPerHourFromQuery('')).toBe(7.5);
    expect(secPerHourFromQuery('', LAPSE.earth)).toBe(7.5);
    expect(secPerHourFromQuery('?tl=180')).toBe(LAPSE.earth.secPerHour);
  });
  it('태양은 최근 7일, 하루 10초(결정 016). ?stl=N으로만 바뀌고 ?tl=은 태양에 영향 없음', () => {
    expect(LAPSE.sun.windowHours).toBe(168);
    expect(LAPSE.sun.secPerHour * 24).toBeCloseTo(10, 12);
    expect(secPerHourFromQuery('', LAPSE.sun)).toBeCloseTo(10 / 24, 12);
    expect(secPerHourFromQuery('?stl=30', LAPSE.sun)).toBeCloseTo(30 / 24, 12);
    expect(secPerHourFromQuery('?tl=60', LAPSE.sun)).toBeCloseTo(10 / 24, 12);
    expect(secPerHourFromQuery('?stl=30', LAPSE.earth)).toBe(7.5); // 반대로 ?stl=은 지구에 영향 없음
    for (const bad of ['?stl=0', '?stl=1', '?stl=abc', '?stl=601']) expect(secPerHourFromQuery(bad, LAPSE.sun)).toBeCloseTo(10 / 24, 12);
  });
  it('?tl=60 이면 하루 60초 → 1시간 2.5초, 범위 밖·숫자 아님·빈 값은 기본', () => {
    expect(secPerHourFromQuery('?tl=60')).toBe(2.5);
    expect(secPerHourFromQuery('?a=1&tl=240')).toBe(10);
    for (const bad of ['?tl=0', '?tl=-5', '?tl=abc', '?tl=', '?tl=23', '?tl=3601']) expect(secPerHourFromQuery(bad)).toBe(7.5);
    expect(secPerHourFromQuery('?tl=24')).toBe(1);
    expect(secPerHourFromQuery('?tl=3600')).toBe(150);
  });
});

describe('사진 고르기', () => {
  it('촬영 시각 순 정렬, 깨진 시각·Z 없는 시각·같은 시각은 뺀다', () => {
    const out = sortFrames([at(3), at(1), { url: 'x', observedAtUtc: 'nope' }, at(2), at(1), { url: 'y', observedAtUtc: '2026-11-19T04:00:00' }, { url: 'z' }]);
    expect(out.map((f) => f.url)).toEqual([at(1).url, at(2).url, at(3).url]);
  });
  it('가장 최근 사진에서 24시간 안쪽만 남긴다(24시간 정각은 포함)', () => {
    const frames = sortFrames([
      { url: 'old', observedAtUtc: '2026-11-17T23:59:00Z' },
      { url: 'edge', observedAtUtc: '2026-11-18T00:00:00Z' },
      { url: 'now', observedAtUtc: '2026-11-19T00:00:00Z' },
    ]);
    expect(recentFrames(frames).map((f) => f.url)).toEqual(['edge', 'now']);
    expect(spanHours(recentFrames(frames))).toBe(24);
    expect(recentFrames([])).toEqual([]);
  });
});

describe('시계: 최근 → 지금, 머묾, 천천히 처음으로', () => {
  const plan = clockPlan(24); // 24시간, 지구 기본 속도
  const S = LAPSE.earth.secPerHour; // 실제 1시간이 화면 몇 초인지(값은 '속도' 계약에서 따로 확인)
  const P = 24 * S; // 재생 시간
  it('24시간이면 재생 24·S초 + 지금에서 8초 + 돌아감 4초', () => {
    expect(plan.playSec).toBe(P);
    expect(plan.loopSec).toBe(P + TIMELAPSE.holdSec + TIMELAPSE.returnSec);
    expect(TIMELAPSE.holdSec).toBe(8);
  });
  it('처음엔 24시간 전, 재생 절반에 12시간 전, 재생 끝에 지금(0)', () => {
    expect(clockAt(plan, 0)).toEqual({ phase: 'play', hoursAgo: 24, ret: 0 });
    expect(clockAt(plan, P / 2).hoursAgo).toBeCloseTo(12, 9);
    expect(clockAt(plan, P)).toEqual({ phase: 'hold', hoursAgo: 0, ret: 0 });
    expect(clockAt(plan, P + 7.9).phase).toBe('hold');
  });
  it('돌아감은 0에서 1로 부드럽게(시작·끝 기울기 0), 한 바퀴 뒤 다시 24시간 전', () => {
    expect(clockAt(plan, P + 8).ret).toBe(0);
    expect(clockAt(plan, P + 10).ret).toBeCloseTo(0.5, 9);
    expect(clockAt(plan, P + 8.04).ret).toBeLessThan(0.002);
    expect(clockAt(plan, plan.loopSec)).toEqual(clockAt(plan, 0));
  });
  it('덮는 시간이 없으면 늘 지금', () => {
    expect(clockAt(clockPlan(0), 50)).toEqual({ phase: 'hold', hoursAgo: 0, ret: 0 });
  });
});

describe('blendAt: 두 장만, 실제 시각 간격으로 섞기', () => {
  const frames = sortFrames([at(0), at(1), at(3)]); // 간격이 고르지 않음: 1시간, 2시간
  it('1시간 반 전(= 01:30)은 1시와 3시 사이 1/4 지점', () => {
    const b = blendAt(frames, { phase: 'play', hoursAgo: 1.5, ret: 0 });
    expect([b.a, b.b, b.shown]).toEqual([1, 2, 1]);
    expect(b.mix).toBeCloseTo(0.25, 9);
  });
  it('지금은 가장 최근 사진만, 덮는 시간보다 더 전이면 가장 오래된 사진만', () => {
    expect(blendAt(frames, { phase: 'hold', hoursAgo: 0, ret: 0 })).toEqual({ a: 2, b: 2, mix: 0, shown: 2 });
    expect(blendAt(frames, { phase: 'play', hoursAgo: 20, ret: 0 })).toEqual({ a: 0, b: 0, mix: 0, shown: 0 });
  });
  it('돌아감: 지금 사진에서 가장 오래된 사진으로 겹침', () => {
    expect(blendAt(frames, { phase: 'return', hoursAgo: 0, ret: 0.3 })).toEqual({ a: 2, b: 0, mix: 0.3, shown: 2 });
  });
  it('한 바퀴 동안 화면의 사진 비중이 끊기지 않는다(0.1초 간격 변화 < 0.05)', () => {
    const plan = clockPlan(spanHours(frames));
    const w = (x) => { const v = [0, 0, 0]; v[x.a] += 1 - x.mix; v[x.b] += x.mix; return v; };
    let prev = w(blendAt(frames, clockAt(plan, 0)));
    for (let t = 0.1; t <= plan.loopSec + 1e-9; t += 0.1) {
      const cur = w(blendAt(frames, clockAt(plan, t)));
      expect(Math.max(...cur.map((c, i) => Math.abs(c - prev[i])))).toBeLessThan(0.05);
      prev = cur;
    }
  });
  it('사진이 없으면 null, 한 장이면 그것만', () => {
    expect(blendAt([], { phase: 'play', hoursAgo: 3, ret: 0 })).toBeNull();
    expect(blendAt(sortFrames([at(5)]), { phase: 'play', hoursAgo: 3, ret: 0 })).toEqual({ a: 0, b: 0, mix: 0, shown: 0 });
  });
});

describe('시각 표시', () => {
  it('5분 안 지금, 1시간 안은 10분 단위, 그 밖은 시간 단위', () => {
    expect(agoLabel(0)).toBe('지금');
    expect(agoLabel(4 * 60_000)).toBe('지금');
    expect(agoLabel(30 * 60_000)).toBe('30분 전');
    expect(agoLabel(6 * 3_600_000)).toBe('6시간 전');
    expect(agoLabel(23.6 * 3_600_000)).toBe('24시간 전');
    expect(agoLabel(47 * 3_600_000)).toBe('47시간 전');
  });
  it('실제 지금 기준(결정 015): 오래된 샘플은 재생 끝에서도 "지금"이 아니다(Codex 검토 1896211)', () => {
    const latest = Date.parse('2026-11-19T12:47:17Z'); // 저장소 태양 샘플의 마지막 장
    const now = Date.parse('2026-11-20T13:00:00Z');
    expect(agoLabel(realAgoMs(now, latest, 0))).toBe('24시간 전'); // 재생 끝(hoursAgo 0)
    expect(agoLabel(realAgoMs(now, latest, 6))).toBe('30시간 전');
    // 방금 받은 최근 사진이면 재생 끝은 '지금'
    expect(agoLabel(realAgoMs(latest + 3 * 60_000, latest, 0))).toBe('지금');
    // 최근 촬영 시각을 모르면 예전처럼 가장 최근 사진 기준, 시계가 앞서 있어도 음수 없음
    expect(realAgoMs(now, undefined, 2)).toBe(2 * 3_600_000);
    expect(realAgoMs(latest - 60_000, latest, 0)).toBe(0);
  });
  it('시계는 층의 가장 최근 촬영 시각을 기억한다(가장 늦은 값)', () => {
    const c = createClock(LAPSE.sun);
    addSpan(c, 10, 1000);
    addSpan(c, 12, 500);
    expect(c.latestT).toBe(1000);
  });
  it('이틀 넘으면 일 단위(태양 7일)', () => {
    expect(agoLabel(48 * 3_600_000)).toBe('2일 전');
    expect(agoLabel(7 * 24 * 3_600_000)).toBe('7일 전');
  });
});

describe('그래픽 메모리: 몇 장만', () => {
  it('재생 중에는 섞는 두 장 + 다음 한 장, 지금·돌아감에는 마지막과 처음 장들', () => {
    expect(framesToKeep({ a: 5, b: 6 }, 'play', 168)).toEqual([5, 6, 7]);
    expect(framesToKeep({ a: 167, b: 167 }, 'hold', 168)).toEqual([0, 167]);
    expect(framesToKeep({ a: 167, b: 0 }, 'return', 168)).toEqual([0, 1, 167]);
    expect(framesToKeep(null, 'play', 0)).toEqual([]);
  });
  it('7일 한 바퀴 내내 3장 이하', () => {
    const frames = sortFrames(Array.from({ length: 168 }, (_, i) => ({
      url: `/s/${i}.jpg`, observedAtUtc: new Date(Date.UTC(2026, 10, 12) + i * 3_600_000).toISOString().replace('.000Z', 'Z'),
    })));
    const plan = clockPlan(spanHours(frames), { secPerHour: LAPSE.sun.secPerHour });
    for (let t = 0; t < plan.loopSec; t += 0.05) {
      const c = clockAt(plan, t);
      expect(framesToKeep(blendAt(frames, c), c.phase, frames.length).length).toBeLessThanOrEqual(3);
    }
  });
});

describe('공용 시계: 켜고 끄기', () => {
  it('켜져 있으면 가장 오래된 장면부터, 더 긴 층이 오면 같은 "몇 시간 전"을 이어 감', () => {
    const c = createClock();
    addSpan(c, 10);
    expect(stepClock(c, 0).hoursAgo).toBe(10);
    stepClock(c, LAPSE.earth.secPerHour); // 1시간 지남 → 9시간 전
    addSpan(c, 24);
    expect(stepClock(c, 0).hoursAgo).toBeCloseTo(9, 9);
    addSpan(c, 30); // 24시간까지만
    expect(c.span).toBe(24);
  });
  it('층마다 따로: 태양 시계는 7일까지, 지구 시계와 서로 영향 없음', () => {
    const earth = createClock(LAPSE.earth);
    const sun = createClock(LAPSE.sun);
    addSpan(earth, 24);
    addSpan(sun, 200); // 7일까지만
    expect(sun.span).toBe(168);
    expect(earth.span).toBe(24);
    expect(sun.plan.playSec).toBeCloseTo(70, 9); // 7일 × 10초
    stepClock(earth, 12 * LAPSE.earth.secPerHour); // 지구만 12시간 흐름
    expect(stepClock(sun, 0).hoursAgo).toBe(168);
    expect(stepClock(earth, 0).hoursAgo).toBeCloseTo(12, 9);
  });
  it('처음부터 꺼져 있으면 바로 지금에 머문다', () => {
    const c = createClock({ on: false });
    addSpan(c, 24);
    expect(stepClock(c, 100)).toEqual({ phase: 'hold', hoursAgo: 0, ret: 0 });
  });
  it('재생 중에 끄면 툭 바뀌지 않고 빨리 이어 가 지금에서 멈추고, 다시 켜면 지금 → 처음으로 겹치며 시작', () => {
    const c = createClock();
    addSpan(c, 24);
    stepClock(c, 12 * LAPSE.earth.secPerHour); // 12시간 전
    setClockOn(c, false);
    const a = stepClock(c, 1 / 30);
    expect(a.hoursAgo).toBeLessThan(12);
    expect(a.hoursAgo).toBeGreaterThan(11.9); // 한 프레임에 조금만
    for (let i = 0; i < 30 * 30; i++) stepClock(c, 1 / 30);
    expect(stepClock(c, 1000)).toEqual({ phase: 'hold', hoursAgo: 0, ret: 0 });
    setClockOn(c, true);
    const r = stepClock(c, 0);
    expect(r.phase).toBe('return');
    expect(r.ret).toBe(0);
  });
});

describe('태양 샘플', () => {
  it('frames.json은 시각 순 20~30장, 실제 촬영 시각(UTC)·SDO 출처가 있다', () => {
    const out = sortFrames(sunMeta.frames);
    expect(out.length).toBe(sunMeta.frames.length);
    expect(out.length).toBeGreaterThanOrEqual(20);
    expect(out.length).toBeLessThanOrEqual(30);
    expect(out.map((f) => f.url)).toEqual(sunMeta.frames.map((f) => f.url));
    expect(sunMeta.credit).toBe('Courtesy of NASA/SDO and the AIA science team');
    expect(sunMeta.wavelengthA).toBe(193);
  });
});
