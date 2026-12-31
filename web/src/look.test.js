// 계약: 결정 008의 숫자(감도 1/3, 놓으면 1~2초에 멈춤, 수 cm·4~6초 숨 흔들림, 움직임 줄이기)를 확인한다.
import { describe, expect, it } from 'vitest';
import { LOOK, applyDrag, applyZoom, breathOffset, viewBreathOffset, createLookState, followFactor, isTelescope, limitZoomForView, lookTaus, minFovDeg, stepLook, telescopeAllowed, telescopeLabel } from './look.js';

const DEG = Math.PI / 180;
const run = (s, seconds, opt) => {
  for (let t = 0; t < seconds; t += 1 / 60) stepLook(s, 1 / 60, opt);
};

describe('followFactor', () => {
  it('dt=0이면 0, dt=τ이면 1−1/e, τ≤0이면 즉시 1', () => {
    expect(followFactor(0, 0.3)).toBe(0);
    expect(followFactor(0.3, 0.3)).toBeCloseTo(1 - Math.exp(-1), 12);
    expect(followFactor(0.016, 0)).toBe(1);
  });
});

describe('감도', () => {
  it('기본 감도는 #5(0.12°/px)의 1/3 = 0.04°/px', () => {
    expect(LOOK.dragDegPerPx).toBeCloseTo(0.12 / 3, 12);
  });
  it('100px 끌면 목표가 4° 돈다(기본 시야, 감도 1)', () => {
    const s = createLookState({ fovDeg: 36 });
    applyDrag(s, 100, 0, 0, { baseFov: 36 });
    expect(Math.abs(s.targetYaw) / DEG).toBeCloseTo(4, 9);
  });
  it('감도 설정 2배면 2배, 확대해서 시야가 절반이면 절반', () => {
    const a = createLookState({ fovDeg: 36 });
    applyDrag(a, 100, 0, 0, { sensitivity: 2, baseFov: 36 });
    expect(Math.abs(a.targetYaw) / DEG).toBeCloseTo(8, 9);
    const b = createLookState({ fovDeg: 18 });
    applyDrag(b, 100, 0, 0, { baseFov: 36 });
    expect(Math.abs(b.targetYaw) / DEG).toBeCloseTo(2, 9);
  });
  it('망원 ×40(시야 0.9°)이면 같은 손 움직임에 1/40만 돈다 — 화면 위에서는 확대 전과 비슷한 만큼', () => {
    const s = createLookState({ fovDeg: 36 / 40 });
    applyDrag(s, 100, 0, 0, { baseFov: 36 });
    expect(Math.abs(s.targetYaw) / DEG).toBeCloseTo(4 / 40, 9);
    // 화면 높이 대비 움직임(돈 각 / 시야)은 확대 전과 같다
    const wide = createLookState({ fovDeg: 36 });
    applyDrag(wide, 100, 0, 0, { baseFov: 36 });
    expect(Math.abs(s.targetYaw) / DEG / s.fov).toBeCloseTo(Math.abs(wide.targetYaw) / DEG / wide.fov, 9);
  });
  it('손으로는 위 70°(dragPitchMaxDeg)와 −30° 사이로 제한(11/22 #202 ③ 천장 보기)', () => {
    expect(LOOK.dragPitchMaxDeg).toBe(70);
    const s = createLookState({ pitchDeg: 0 });
    for (let i = 0; i < 200; i++) { applyDrag(s, 0, 1e3, 0); s.yaw = s.targetYaw; } // 아래로 계속 끌면 시선은 위로 → 70°에서 멈춤
    expect(s.targetPitch / DEG).toBeCloseTo(LOOK.dragPitchMaxDeg, 9);
    applyDrag(s, 0, -1e6, 0);
    expect(s.targetPitch / DEG).toBeCloseTo(LOOK.pitchMinDeg, 9);
  });
});

describe('관성: 손을 놓으면 1~2초에 멈춤', () => {
  function flickThenRelease(reduced) {
    const s = createLookState();
    s.dragging = true;
    for (let i = 0; i < 10; i++) applyDrag(s, 10, 0, 1 / 60); // 빠르게 끌다가
    s.dragging = false; // 놓음
    return s;
  }
  it('놓은 뒤 0.2초에는 아직 움직이고, 2초 뒤에는 거의 멈춤(속도 1% 미만)', () => {
    const s = flickThenRelease(false);
    const v0 = Math.abs(s.velYaw);
    expect(v0).toBeGreaterThan(0);
    const before = s.yaw;
    run(s, 0.2);
    expect(Math.abs(s.yaw - before)).toBeGreaterThan(0);
    run(s, 1.8);
    expect(Math.abs(s.velYaw)).toBeLessThan(v0 * 0.01);
    const settled = s.yaw;
    run(s, 1);
    expect(Math.abs(s.yaw - settled) / DEG).toBeLessThan(0.05);
  });
  it('이동 → 누른 채 2초 정지 → 놓기: 놓은 뒤 다시 돌지 않음(0.05° 미만)', () => {
    const s = flickThenRelease(false);
    s.dragging = true; // 아직 누르고 있음 (flick 직후 상태로 되돌림)
    run(s, 2); // 손을 멈춘 채 2초
    const heldTarget = s.targetYaw;
    s.dragging = false; // 놓기
    run(s, 3);
    expect(Math.abs(s.targetYaw - heldTarget) / DEG).toBeLessThan(0.05);
  });
  it('끄는 중 한 프레임(1/60초) 쉬는 것은 멈춤으로 보지 않음: 기억한 속도 그대로', () => {
    const s = createLookState();
    s.dragging = true;
    for (let i = 0; i < 10; i++) applyDrag(s, 10, 0, 1 / 60);
    const v = s.velYaw;
    stepLook(s, 1 / 60);
    expect(s.velYaw).toBe(v);
  });
  describe('망원 중에는 손을 떼면 바로 멈춤(사람 확인 11/20)', () => {
    // 같은 손 움직임(1/60초마다 10px, 10번)을 확대 배율만 바꿔 놓아 본다
    function releaseAt(zoom) {
      const s = createLookState({ fovDeg: 36 / zoom });
      s.dragging = true;
      for (let i = 0; i < 10; i++) {
        applyDrag(s, 10, 0, 1 / 60, { baseFov: 36 });
        stepLook(s, 1 / 60, { baseFov: 36 });
      }
      s.dragging = false;
      const dragged = Math.abs(s.targetYaw); // 손이 끈 만큼(놓은 순간의 목표)
      return { s, dragged, opt: { baseFov: 36 } };
    }
    const finalYaw = (s, opt) => { run(s, 5, opt); return s.yaw; };

    it('×40: 놓은 자리를 지나 미끄러지는 양이 끈 거리의 5% 미만(확대 안 했을 때는 끈 거리만큼 이상 미끄러짐)', () => {
      const tele = releaseAt(40);
      const slideTele = Math.abs(finalYaw(tele.s, tele.opt)) - tele.dragged;
      expect(slideTele).toBeLessThan(tele.dragged * 0.05);
      const wide = releaseAt(1);
      const slideWide = Math.abs(finalYaw(wide.s, wide.opt)) - wide.dragged;
      expect(slideWide).toBeGreaterThan(wide.dragged); // 느긋한 관성은 그대로
    });
    it('×40: 놓고 0.2초 안에 멈춘 자리의 끈 거리 1% 이내까지 다가감', () => {
      const { s, dragged, opt } = releaseAt(40);
      const copy = structuredClone(s);
      const rest = finalYaw(copy, opt);
      run(s, 0.2, opt);
      expect(Math.abs(s.yaw - rest)).toBeLessThan(dragged * 0.01);
    });
    it('확대 안 함(z = 1)이면 따라가기·관성 시간은 원래 값', () => {
      expect(lookTaus(36, 36)).toEqual({ follow: LOOK.followTau, inertia: LOOK.inertiaTau });
      const t = lookTaus(36 / 40, 36);
      expect(t.inertia).toBeCloseTo(LOOK.inertiaTau / 40, 12);
      expect(t.follow).toBeLessThan(LOOK.followTau / 4);
    });
  });
  it('움직임 줄이기: 관성 없음, 시선이 목표에 바로 붙음', () => {
    const s = flickThenRelease(true);
    const target = s.targetYaw;
    stepLook(s, 1 / 60, { reduced: true });
    expect(s.yaw).toBeCloseTo(target, 12);
    expect(s.velYaw).toBe(0);
    run(s, 1, { reduced: true });
    expect(s.yaw).toBeCloseTo(target, 12);
  });
});

describe('확대', () => {
  it('휠로 시야가 줄고, 최대 확대는 10°, 기본 시야보다 넓어지지 않음', () => {
    const s = createLookState({ fovDeg: 36 });
    applyZoom(s, -1e5, { baseFov: 36 });
    expect(s.targetFov).toBe(LOOK.fovMinDeg);
    applyZoom(s, 1e5, { baseFov: 36 });
    expect(s.targetFov).toBe(36);
  });

  it('1인칭 망원: 계속 확대하면 기본 시야의 1/400까지(36° → 0.09°, Q130), 일반(3인칭)은 10°에서 멈춤', () => {
    expect(LOOK.teleMaxZoom).toBe(400);
    const s = createLookState({ fovDeg: 36 });
    applyZoom(s, -1e5, { baseFov: 36, telescope: true });
    expect(s.targetFov).toBeCloseTo(36 / 400, 12);
    applyZoom(s, -1e5, { baseFov: 36 }); // 망원이 아니면 일반 한계로 돌아옴
    expect(s.targetFov).toBe(LOOK.fovMinDeg);
    expect(minFovDeg(36, false)).toBe(10);
    expect(minFovDeg(200, true)).toBeCloseTo(0.5, 12); // 기본 시야가 아주 넓어도 1/400
    expect(minFovDeg(100, true)).toBeCloseTo(0.25, 12);
  });

  it('시점 신호: 3인칭만 망원 막힘, 1인칭·신호 없음(아바타 없는 화면)은 망원', () => {
    expect(telescopeAllowed('third')).toBe(false);
    expect(telescopeAllowed('first')).toBe(true);
    expect(telescopeAllowed(undefined)).toBe(true);
  });

  it('망원 중 3인칭으로 바뀌면 목표 시야가 10°로 돌아가고, 지금 시야는 천천히(바로 튀지 않게) 넓어짐', () => {
    const s = createLookState({ fovDeg: 36 });
    applyZoom(s, -1e5, { baseFov: 36, telescope: true });
    stepLook(s, 5);
    expect(s.fov).toBeCloseTo(0.09, 3); // 최대 ×400(Q130)
    limitZoomForView(s, 36, telescopeAllowed('third'));
    expect(s.targetFov).toBe(LOOK.fovMinDeg);
    stepLook(s, 1 / 30);
    expect(s.fov).toBeGreaterThan(0.09);
    expect(s.fov).toBeLessThan(2); // 한 프레임에 조금만
    for (let i = 0; i < 90; i++) stepLook(s, 1 / 30);
    expect(s.fov).toBeCloseTo(LOOK.fovMinDeg, 2);
    // 1인칭이면 그대로 둔다
    const f = createLookState({ fovDeg: 36 });
    applyZoom(f, -1e5, { baseFov: 36, telescope: true });
    limitZoomForView(f, 36, telescopeAllowed('first'));
    expect(f.targetFov).toBeCloseTo(0.09, 12);
  });

  it('배율 표시(사람 11/23 22시): 확대 시작(×zoomLabelMin)부터 확대 ×z 소수 한 자리, 일반 한계(10°)를 넘으면 망원 ×N 정수', () => {
    const base = 36;
    expect(telescopeLabel(base, base)).toBeNull(); // ×1
    expect(telescopeLabel(base / (LOOK.zoomLabelMin - 0.01), base)).toBeNull(); // 1.0 근처는 표시 없음
    expect(telescopeLabel(base / LOOK.zoomLabelMin, base)).toBe(`확대 ×${LOOK.zoomLabelMin.toFixed(1)}`);
    expect(telescopeLabel(base / 1.5, base)).toBe('확대 ×1.5');
    expect(telescopeLabel(LOOK.fovMinDeg, base)).toBe(`확대 ×${(base / LOOK.fovMinDeg).toFixed(1)}`); // 10°는 아직 일반 확대(×3.6)
    expect(isTelescope(LOOK.fovMinDeg)).toBe(false);
    expect(isTelescope(9)).toBe(true);
    expect(telescopeLabel(9, 36)).toBe('망원 ×4');
    expect(telescopeLabel(36 / 40, 36)).toBe('망원 ×40');
    expect(telescopeLabel(36 / 12.4, 36)).toBe('망원 ×12');
  });
});

describe('숨 흔들림', () => {
  it('진폭 몇 cm(≤5 cm), 주기 4~6초, 움직임 줄이기면 0', () => {
    expect(LOOK.breathAmp).toBeLessThanOrEqual(0.05);
    expect(LOOK.breathPeriod).toBeGreaterThanOrEqual(4);
    expect(LOOK.breathPeriod).toBeLessThanOrEqual(6);
    expect(breathOffset(LOOK.breathPeriod / 4, false)).toBeCloseTo(LOOK.breathAmp, 12); // 1/4 주기에 최고
    expect(breathOffset(LOOK.breathPeriod / 4, true)).toBe(0);
  });
});

describe('카메라 숨 흔들림은 1인칭에서만(다듬기 11/21 #202)', () => {
  const peak = LOOK.breathPeriod / 4; // 숨이 가장 높은 순간
  it('3인칭(섞임 0): 어느 순간에도 카메라가 흔들리지 않음', () => {
    for (const t of [0, peak, 1.3, 2.5, 3 * peak, 7.1]) expect(viewBreathOffset(t, false, 0)).toBe(0);
  });
  it('1인칭(섞임 1): 예전 숨 흔들림 그대로(3 cm, 5초)', () => {
    for (const t of [0, peak, 1.3, 3 * peak]) expect(viewBreathOffset(t, false, 1)).toBeCloseTo(breathOffset(t, false), 12);
    expect(viewBreathOffset(peak, false, 1)).toBeCloseTo(LOOK.breathAmp, 12);
  });
  it('전환 중에는 섞임만큼(툭 켜지지 않음), 범위 밖·값 없음은 잘라냄', () => {
    expect(viewBreathOffset(peak, false, 0.5)).toBeCloseTo(LOOK.breathAmp / 2, 12);
    expect(viewBreathOffset(peak, false, 1.7)).toBeCloseTo(LOOK.breathAmp, 12);
    expect(viewBreathOffset(peak, false, -0.2)).toBe(0);
    expect(viewBreathOffset(peak, false, undefined)).toBe(0);
  });
  it('움직임 줄이기면 1인칭에서도 0', () => {
    expect(viewBreathOffset(peak, true, 1)).toBe(0);
  });
});
describe('11/22 #202 ③ 큰 이동·관성 줄이기', () => {
  it('이미 70°보다 위(망원 따라가기)면 손으로 더 올라가지는 않고, 한계로 툭 끌어내리지도 않음', () => {
    const s = createLookState({ pitchDeg: 80 });
    applyDrag(s, 0, 50, 0); // 위로
    expect(s.targetPitch / DEG).toBeCloseTo(80, 9);
    applyDrag(s, 0, -25, 0); // 아래로 1°
    expect(s.targetPitch / DEG).toBeCloseTo(79, 9);
  });
  it('목표는 지금 시선보다 maxLeadDeg(45°) 넘게 앞서지 않음 — 한꺼번에 큰 값이 와도 몇 프레임에 휙 돌지 않음', () => {
    const s = createLookState({ yawDeg: 0 });
    applyDrag(s, 1e5, 0, 1 / 60);
    expect(Math.abs(s.targetYaw - s.yaw) / DEG).toBeCloseTo(LOOK.maxLeadDeg, 9);
  });
  it('놓을 때 기억한 속도는 180°/s를 넘지 않음 → 관성으로 더 밀리는 양 최대 36°', () => {
    const s = createLookState();
    s.dragging = true;
    for (let i = 0; i < 30; i++) { applyDrag(s, 140, 140, 1 / 240); s.yaw = s.targetYaw; s.pitch = s.targetPitch; }
    expect(Math.abs(s.velYaw) / DEG).toBeLessThanOrEqual(LOOK.maxVelDegPerSec + 1e-9);
    expect(Math.abs(s.velPitch) / DEG).toBeLessThanOrEqual(LOOK.maxVelDegPerSec + 1e-9);
    expect(LOOK.maxVelDegPerSec * LOOK.inertiaTau).toBeLessThanOrEqual(36);
  });
  it('숫자가 아닌 이동값(NaN·Infinity)은 무시', () => {
    const s = createLookState({ yawDeg: 10, pitchDeg: 5 });
    applyDrag(s, NaN, 0, 1 / 60);
    applyDrag(s, 0, Infinity, 1 / 60);
    expect(s.targetYaw / DEG).toBeCloseTo(10, 9);
    expect(s.targetPitch / DEG).toBeCloseTo(5, 9);
  });
});
