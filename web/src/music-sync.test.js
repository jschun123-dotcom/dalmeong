// 계약: docs/contracts-1A.md 4절 "테스트 경계값" 표. 기대값은 규칙(위치 = (서버 시각 − EPOCH) mod D)에서 계산한다.
import { describe, expect, it } from 'vitest';
import {
  CORRECT_THRESHOLD_MS,
  isValidMusic,
  publicPosition,
  EPOCH_MS,
  TOLERANCE_MS,
  circularDistanceMs,
  maxSyncDiffMs,
  nextSeekLeadMs,
  shouldCorrect,
  signedDiffMs,
  trackPositionMs,
  withinTolerance,
} from './music-sync.js';

const D = 304_089; // 곡 길이 예(「달빛」 약 304.09초). 경계 규칙은 길이와 무관

describe('기준 값', () => {
  it('EPOCH = 2026-11-24 00:00 UTC, 보정 기준 100 ms, 허용 250 ms', () => {
    expect(new Date(EPOCH_MS).toISOString()).toBe('2026-11-24T00:00:00.000Z');
    expect(CORRECT_THRESHOLD_MS).toBe(100);
    expect(TOLERANCE_MS).toBe(250);
  });
});

describe('trackPositionMs', () => {
  it('EPOCH → 0, EPOCH + D → 0 (한 바퀴 돌아 반복), EPOCH + D − 1 → D − 1', () => {
    expect(trackPositionMs(EPOCH_MS, D)).toBe(0);
    expect(trackPositionMs(EPOCH_MS + D, D)).toBe(0);
    expect(trackPositionMs(EPOCH_MS + D - 1, D)).toBe(D - 1);
  });
  it('EPOCH 이전도 음수가 아닌 위치', () => {
    expect(trackPositionMs(EPOCH_MS - 1, D)).toBe(D - 1);
    expect(trackPositionMs(EPOCH_MS - 3 * D - 10, D)).toBe(D - 10);
    const now = Date.UTC(2026, 10, 19, 23, 0, 0); // 발표 전(오늘 밤)
    const p = trackPositionMs(now, D);
    expect(p).toBeGreaterThanOrEqual(0);
    expect(p).toBeLessThan(D);
  });
  it('여러 바퀴 뒤에도 같은 규칙', () => {
    expect(trackPositionMs(EPOCH_MS + 7 * D + 1234, D)).toBe(1234);
  });
  it('곡 길이가 0 이하이면 오류', () => {
    expect(() => trackPositionMs(EPOCH_MS, 0)).toThrow(RangeError);
  });
});

describe('circularDistanceMs', () => {
  it('a = 100, b = D − 100 → 200 (D − 200 아님)', () => {
    expect(circularDistanceMs(100, D - 100, D)).toBe(200);
  });
  it('a = 0, b = D/2 → D/2', () => {
    expect(circularDistanceMs(0, D / 2, D)).toBe(D / 2);
  });
  it('순서와 무관, 같으면 0', () => {
    expect(circularDistanceMs(5000, 5300, D)).toBe(300);
    expect(circularDistanceMs(5300, 5000, D)).toBe(300);
    expect(circularDistanceMs(42, 42, D)).toBe(0);
  });
});

describe('signedDiffMs', () => {
  it('양수면 내가 뒤처짐, 경계를 넘어도 짧은 쪽', () => {
    expect(signedDiffMs(1000, 900, D)).toBe(100);
    expect(signedDiffMs(900, 1000, D)).toBe(-100);
    expect(signedDiffMs(40, D - 50, D)).toBe(90);
    expect(signedDiffMs(D - 50, 40, D)).toBe(-90);
  });
});

describe('shouldCorrect', () => {
  it('어긋남 100 ms → 보정 안 함, 101 ms → 보정', () => {
    expect(shouldCorrect(10_000, 10_100, D)).toBe(false);
    expect(shouldCorrect(10_000, 10_101, D)).toBe(true);
    expect(shouldCorrect(10_101, 10_000, D)).toBe(true);
  });
  it('내 위치 D − 50, 계산값 40 → 어긋남 90 → 보정 안 함 (순환 거리)', () => {
    expect(shouldCorrect(D - 50, 40, D)).toBe(false);
  });
  it('경계 너머 111 ms면 보정', () => {
    expect(shouldCorrect(D - 60, 51, D)).toBe(true);
  });
});

describe('withinTolerance', () => {
  it('최대 차이 250 ms 통과, 251 ms 실패', () => {
    expect(withinTolerance(250)).toBe(true);
    expect(withinTolerance(251)).toBe(false);
  });
});

describe('maxSyncDiffMs (측정 방법 3)', () => {
  it('같은 지점을 들으면 0, 한쪽이 120 ms 앞서면 120', () => {
    const a = [{ wall_ms: 1_000_000, pos_ms: 5000 }, { wall_ms: 1_001_000, pos_ms: 6000 }];
    const same = [{ wall_ms: 1_000_300, pos_ms: 5300 }, { wall_ms: 1_001_300, pos_ms: 6300 }];
    const ahead = [{ wall_ms: 1_000_300, pos_ms: 5420 }];
    expect(maxSyncDiffMs(a, same, D)).toBe(0);
    expect(maxSyncDiffMs(a, ahead, D)).toBe(120);
  });
  it('곡이 한 바퀴 도는 경계도 순환 거리라 튀지 않음', () => {
    const a = [{ wall_ms: 2_000_000, pos_ms: D - 30 }];
    const b = [{ wall_ms: 2_000_100, pos_ms: 40 }]; // b의 base = a의 base − 30 (30 ms 앞섬)
    expect(maxSyncDiffMs(a, b, D)).toBe(30);
  });
  it('500 ms 안에 짝이 없는 줄은 빼고, 하나도 없으면 null', () => {
    const a = [{ wall_ms: 0, pos_ms: 0 }, { wall_ms: 10_000, pos_ms: 10_000 }];
    const b = [{ wall_ms: 10_400, pos_ms: 10_400 }];
    expect(maxSyncDiffMs(a, b, D)).toBe(0);
    expect(maxSyncDiffMs([{ wall_ms: 0, pos_ms: 0 }], [{ wall_ms: 501, pos_ms: 0 }], D)).toBe(null);
  });
});

describe('nextSeekLeadMs', () => {
  it('보정 뒤 남은 뒤처짐만큼 다음 보정을 앞당기고 0~400으로 묶음', () => {
    expect(nextSeekLeadMs(0, 80)).toBe(80);
    expect(nextSeekLeadMs(80, -30)).toBe(50);
    expect(nextSeekLeadMs(10, -50)).toBe(0);
    expect(nextSeekLeadMs(350, 90)).toBe(400);
    expect(nextSeekLeadMs(60, 5000)).toBe(60); // 탭이 멈췄다 온 값 등은 무시
  });
});

// ── 계약 12절: 공용 채널 위치 = 서버 시각 − started_at_ms ──
describe('publicPosition(12절)', () => {
  const m = { track_id: 'a', started_at_ms: 1_000_000, duration_ms: 300_000 };
  it('started_at − 1 / started_at / + duration − 1 / + duration → 쉼 / 0 / 끝 직전 / 끝남', () => {
    expect(publicPosition(999_999, m)).toEqual({ phase: 'gap', posMs: -1 });
    expect(publicPosition(1_000_000, m)).toEqual({ phase: 'play', posMs: 0 });
    expect(publicPosition(1_299_999, m)).toEqual({ phase: 'play', posMs: 299_999 });
    expect(publicPosition(1_300_000, m)).toEqual({ phase: 'ended', posMs: 300_000 });
  });
  it('쉼의 posMs는 시작까지 남은 시간(음수)', () => {
    expect(publicPosition(997_000, m).posMs).toBe(-3000);
  });
});

describe('isValidMusic(12절)', () => {
  it('정상 모양만 받음', () => {
    expect(isValidMusic({ track_id: 'a', started_at_ms: 1, duration_ms: 1 })).toBe(true);
    for (const bad of [null, 'x', {}, { track_id: '', started_at_ms: 1, duration_ms: 1 },
      { track_id: 'a', started_at_ms: '1', duration_ms: 1 }, { track_id: 'a', started_at_ms: NaN, duration_ms: 1 },
      { track_id: 'a', started_at_ms: 1, duration_ms: 0 }, { track_id: 1, started_at_ms: 1, duration_ms: 1 }]) {
      expect(isValidMusic(bad)).toBe(false);
    }
  });
});
