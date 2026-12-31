// ?camlog=1 진단 기록 계약(#202 ⑥): 주소에 camlog=1일 때만, 입력은 올 때마다·각도는 간격마다(튀면 바로), 최근 max줄만, 복사 글은 JSON 줄
import { describe, expect, it } from 'vitest';
import { CAMLOG, camlogEnabled, createCamLog } from './camlog.js';

const DEG = Math.PI / 180;
const frameAt = (yawDeg) => ({ yaw: yawDeg * DEG, pitch: 0, targetYaw: yawDeg * DEG, targetPitch: 0, camYaw: yawDeg * DEG, camPitch: 0, body: 0, head: 0, headRel: 0, orbitYaw: 0, view: 'third', blend: 0 });

describe('camlog', () => {
  it('camlog=1일 때만 켜짐', () => {
    expect(camlogEnabled('?camlog=1')).toBe(true);
    expect(camlogEnabled('?camlog=0')).toBe(false);
    expect(camlogEnabled('')).toBe(false);
  });
  it('각도는 frameEveryMs 간격으로만, 한 프레임에 jumpDeg 넘게 튀면 바로 jump 줄', () => {
    let t = 0;
    const log = createCamLog({ now: () => t });
    log.frame(frameAt(0));
    t += 16;
    log.frame(frameAt(1)); // 간격 전·작은 변화 → 안 남김
    expect(log.size).toBe(1);
    t += 16;
    log.frame(frameAt(1 + CAMLOG.jumpDeg + 1)); // 튐
    expect(log.size).toBe(2);
    const last = JSON.parse(log.text().split('\n').at(-1));
    expect(last.ev).toBe('jump');
    expect(last.yaw).toBeCloseTo(1 + CAMLOG.jumpDeg + 1, 1); // 도 단위
  });
  it('입력은 올 때마다, 최근 max줄만 남김, 첫 줄은 설명', () => {
    const log = createCamLog({ now: () => 0, max: 3 });
    for (let i = 0; i < 5; i++) log.input({ ev: 'move', kind: 'look', dx: i, dy: 0 });
    expect(log.size).toBe(3);
    const lines = log.text({ ua: 'x' }).split('\n');
    expect(JSON.parse(lines[0])).toEqual({ camlog: 1, ua: 'x' });
    expect(lines.slice(1).map((l) => JSON.parse(l).dx)).toEqual([2, 3, 4]);
  });
});
