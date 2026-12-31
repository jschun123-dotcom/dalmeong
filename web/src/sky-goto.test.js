// 하늘 목록에서 고르기(#232 ②): 누를 때만, 천천히(갑자기 튀지 않게) 돌아 대상 쪽, 손이 움직이면 그만둠
import { describe, expect, it } from 'vitest';
import { createLookState, stepLook } from './look.js';
import { angleBetween, dirToYawPitch } from './scope-follow.js';
import { GOTO, gotoSec, gotoZoom, gotoZoomCapped, startGoto, stepGoto } from './sky-goto.js';

const DEG = Math.PI / 180;
const dirOf = (yawDeg, pitchDeg) => {
  const y = yawDeg * DEG, p = pitchDeg * DEG;
  return [-Math.sin(y) * Math.cos(p), Math.sin(p), -Math.cos(y) * Math.cos(p)];
};
const view = (l) => ({ yaw: l.yaw, pitch: l.pitch });

describe('도는 시간', () => {
  it('가까우면 최소, 멀수록 길게, 최대에서 멈춤', () => {
    expect(gotoSec(0)).toBe(GOTO.minSec);
    expect(gotoSec(90 * DEG)).toBeCloseTo(GOTO.minSec + GOTO.secPer90, 12);
    expect(gotoSec(Math.PI)).toBe(GOTO.maxSec);
  });
});

describe('천천히 돌아 대상 쪽으로', () => {
  it('120° 떨어진 대상: 첫 프레임은 아주 조금, 끝나면 대상 방향 — 도는 동안 하늘이 움직여도 끝에는 그때 방향', () => {
    const l = createLookState({ yawDeg: 0, pitchDeg: 10 });
    const at = (t) => dirOf(120 + 0.16 * t, 30);
    const g = startGoto(l, 'jupiter', at(0));
    let t = 0;
    let first = null;
    let phase = 'turn';
    while (phase === 'turn' && t < 10) {
      t += 1 / 60;
      phase = stepGoto(g, l, 1 / 60, at(t));
      stepLook(l, 1 / 60);
      if (first === null) first = angleBetween({ yaw: 0, pitch: 10 * DEG }, { yaw: l.targetYaw, pitch: l.targetPitch });
    }
    expect(phase).toBe('zoom');
    expect(first).toBeLessThan(0.5 * DEG); // 첫 프레임에 0.5° 미만(서서히 시작)
    expect(t).toBeCloseTo(g.sec, 1);
    expect(angleBetween({ yaw: l.targetYaw, pitch: l.targetPitch }, dirToYawPitch(at(t)))).toBeLessThan(1e-6);
    for (let i = 0; i < 120; i++) stepLook(l, 1 / 60);
    expect(angleBetween(view(l), dirToYawPitch(at(t)))).toBeLessThan(0.01 * DEG);
  });
  it('도는 중 대상이 시작 방향의 반대편(±180°)을 지나도 갑자기 반대로 돌지 않음', () => {
    const l = createLookState({ yawDeg: 0, pitchDeg: 10 });
    const at = (t) => dirOf(178 + 2 * t, 30); // 시작 178° → 끝날 때 180° 넘어감
    const g = startGoto(l, 'saturn', at(0));
    let t = 0;
    let prev = l.targetYaw;
    let maxJump = 0;
    let phase = 'turn';
    while (phase === 'turn' && t < 10) {
      t += 1 / 60;
      phase = stepGoto(g, l, 1 / 60, at(t));
      maxJump = Math.max(maxJump, Math.abs(l.targetYaw - prev));
      prev = l.targetYaw;
      stepLook(l, 1 / 60);
    }
    expect(phase).toBe('zoom');
    expect(maxJump).toBeLessThan(2 * DEG); // 한 프레임에 2° 미만(반대로 튀면 약 360°)
    expect(angleBetween({ yaw: l.targetYaw, pitch: l.targetPitch }, dirToYawPitch(at(t)))).toBeLessThan(1e-6);
  });
  it('움직임 줄이기면 한 번에 그쪽', () => {
    const l = createLookState({ yawDeg: 0, pitchDeg: 10 });
    const g = startGoto(l, 'm31', dirOf(90, 40));
    expect(stepGoto(g, l, 1 / 60, dirOf(90, 40), { reduced: true })).toBe('zoom');
    expect(angleBetween({ yaw: l.targetYaw, pitch: l.targetPitch }, { yaw: 90 * DEG, pitch: 40 * DEG })).toBeLessThan(1e-6);
  });
});

describe('그만둠', () => {
  it('도는 중에 손으로 시점을 움직이면 그만두고 더 돌리지 않음', () => {
    const l = createLookState({ yawDeg: 0, pitchDeg: 10 });
    const g = startGoto(l, 'mars', dirOf(100, 20));
    stepGoto(g, l, 1 / 60, dirOf(100, 20));
    l.targetYaw += 0.01; // 손
    expect(stepGoto(g, l, 1 / 60, dirOf(100, 20))).toBe('stop');
    const yaw = l.targetYaw;
    expect(stepGoto(g, l, 1 / 60, dirOf(100, 20))).toBe('stop');
    expect(l.targetYaw).toBe(yaw);
  });
  it('고른 직후 첫 프레임 전에 손으로 움직여도 그만두고 덮어쓰지 않음', () => {
    const l = createLookState({ yawDeg: 0, pitchDeg: 10 });
    const g = startGoto(l, 'mars', dirOf(100, 20));
    l.targetPitch += 0.01; // 손(첫 stepGoto 전)
    const yaw = l.targetYaw, pitch = l.targetPitch;
    expect(stepGoto(g, l, 1 / 60, dirOf(100, 20))).toBe('stop');
    expect(l.targetYaw).toBe(yaw);
    expect(l.targetPitch).toBe(pitch);
  });
  it('대상이 지평선 아래로 가면(null) 그만둠', () => {
    const l = createLookState();
    const g = startGoto(l, 'venus', dirOf(30, 2));
    expect(stepGoto(g, l, 1 / 60, null)).toBe('stop');
  });
});

describe('망원 배율', () => {
  // 기대값은 GOTO.fill을 쓰지 않고 '화면 점유율'(대상의 보이는 지름 ÷ 화면 세로 시야)에서 따로 계산(Codex 4ae3548 지적 3).
  // 배율 z면 화면 세로 시야 = baseFov / z → 점유율 = sizeDeg × z / baseFov. 아래 숫자는 이 PR의 값(사람 확인 대기 — PR 댓글 '정해 주실 것')
  const SHARE = { sun: 0.6, earth: 0.6, planet: 0.2 }; // 해·지구 원판이 화면 세로의 60%, 행성은 20%(둘레 위성·고리와 함께)
  const LANDMARK_SHARE = 1 / 1.6; // 명소 사진 시야각이 화면 세로의 62.5%
  const share = (z, baseFov, sizeDeg) => (sizeDeg * z) / baseFov;
  it('해·지구·행성은 보이는 지름이 정해진 점유율만큼 — 대상마다 배율이 다름(#281, 고정 배율 아님)', () => {
    // 해 0.53°, 화면 세로 36° → 0.6이면 시야 0.883° → ×40.75
    expect(gotoZoom('sun', 36, 0.53)).toBeCloseTo(40.754716981, 6);
    expect(share(gotoZoom('sun', 36, 0.53), 36, 0.53)).toBeCloseTo(SHARE.sun, 9);
    expect(share(gotoZoom('earth', 36, 2), 36, 2)).toBeCloseTo(SHARE.earth, 9);
    // 목성 45″ × '크게' 3.5배 = 0.04375° → 0.2면 시야 0.21875° → ×164.57 / 토성 18″ × 3.5 → 더 큰 배율
    const jupDeg = (45 / 3600) * 3.5, satDeg = (18 / 3600) * 3.5;
    const jup = gotoZoom('planet', 36, jupDeg), sat = gotoZoom('planet', 36, satDeg);
    expect(jup).toBeCloseTo(164.571428571, 6);
    expect(share(jup, 36, jupDeg)).toBeCloseTo(SHARE.planet, 9);
    expect(share(sat, 36, satDeg)).toBeCloseTo(SHARE.planet, 9);
    expect(sat).toBeGreaterThan(jup);
    expect(gotoZoom('earth', 36, 30)).toBe(4); // 아주 큰 대상도 망원 구간(×4) 아래로는 안 감
    expect(gotoZoom('planet', 36, 0)).toBe(gotoZoom('landmark', 36, undefined)); // 크기를 모르면 명소 기본(3°)처럼
  });
  it('명소는 사진 시야각이 화면 세로의 1/1.6(최소 ×4)', () => {
    expect(gotoZoom('landmark', 36, 3)).toBeCloseTo(7.5, 12); // 3° × 1.6 = 4.8° 시야
    expect(share(gotoZoom('landmark', 36, 3), 36, 3)).toBeCloseTo(LANDMARK_SHARE, 12);
    expect(gotoZoom('landmark', 36, 20)).toBe(4);
  });
  it('위 한계(Codex 4ae3548 지적 3): 대상별 최대 배율(#244)과 망원 최대(×400) 중 먼저 닿는 것에서 멈춤', () => {
    const base = 36, teleMin = base / 400; // 망원 최대 ×400 → 가장 좁은 시야 0.09°
    // 토성은 점유율 0.2면 ×1142 → 망원 최대 ×400에서 멈춤(대상 제한 없음 = 0)
    const sat = gotoZoom('planet', base, (18 / 3600) * 3.5);
    expect(sat).toBeGreaterThan(400);
    expect(gotoZoomCapped(sat, base, teleMin, 0)).toBeCloseTo(400, 9);
    // 사진이 또렷한 시야가 0.36°(= ×100)인 대상이면 ×100에서 멈춤
    expect(gotoZoomCapped(sat, base, teleMin, 0.36)).toBeCloseTo(100, 9);
    // 해 ×40.75는 제한(×100) 안이라 그대로
    const sun = gotoZoom('sun', base, 0.53);
    expect(gotoZoomCapped(sun, base, teleMin, 0.36)).toBeCloseTo(sun, 12);
    // 제한이 기본 시야보다 넓어도(아주 흐린 사진) 1배 아래로는 안 감 — 휠과 같은 하한(zoomFloorDeg)
    expect(gotoZoomCapped(sun, base, teleMin, 100)).toBe(1);
  });
});
