// 3인칭 바이저 바깥 반사 계약(사람 확인 11/20): 실제 장면 큐브가 비치면 빛 하이라이트를 끔(해는 큐브 안의 해로만)
import { describe, expect, it } from 'vitest';
import { visorDirectSpecular } from './avatars.js';

describe('바이저 빛 하이라이트', () => {
  it('앞 풍경 큐브(해 포함)가 비치면 0 → 해가 고정 자리에 겹쳐 비치지 않음', () => {
    expect(visorDirectSpecular(true)).toBe(0);
  });
  it('하늘만 비칠 때(반사 끔·아직 못 찍음)는 1 → 해 반사는 빛 방향(= 해 자리)의 하이라이트', () => {
    expect(visorDirectSpecular(false)).toBe(1);
  });
});