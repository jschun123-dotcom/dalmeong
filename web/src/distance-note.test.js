// 거리 문구(결정 018, 사람 11/22): "실제 지구는/목성은 … 멀리 있습니다", 여러 행성이면 "실제 행성들은 …"
import { describe, expect, it } from 'vitest';
import { distanceNote, topicParticle } from './distance-note.js';

describe('거리 문구', () => {
  it('하나면 그 이름(받침에 따라 은·는)', () => {
    expect(distanceNote(['지구'])).toBe('실제 지구는 보이는 것보다 멀리 있습니다');
    expect(distanceNote(['목성'])).toBe('실제 목성은 보이는 것보다 멀리 있습니다');
    expect(distanceNote(['해왕성'])).toBe('실제 해왕성은 보이는 것보다 멀리 있습니다');
  });
  it('행성 여럿이면 "행성들", 지구와 함께면 "지구와 행성들", 같은 이름이 겹쳐도 하나', () => {
    expect(distanceNote(['목성', '토성'])).toBe('실제 행성들은 보이는 것보다 멀리 있습니다');
    expect(distanceNote(['지구', '금성'])).toBe('실제 지구와 행성들은 보이는 것보다 멀리 있습니다');
    expect(distanceNote(['토성', '토성'])).toBe('실제 토성은 보이는 것보다 멀리 있습니다');
  });
  it('화면에 크게 보이게 한 것이 없으면 문구 없음', () => {
    expect(distanceNote([])).toBeNull();
  });
  it('조사: 받침 있으면 은, 없으면 는', () => {
    expect(topicParticle('화성')).toBe('은');
    expect(topicParticle('지구')).toBe('는');
    expect(topicParticle('행성들')).toBe('은');
  });
});
