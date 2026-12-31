// 해 눈부심 계약(#70, 결정 017 Q83, 사람 정정: 카메라 효과로 단순하게): 해가 시선 뒤쪽 비스듬할 때 화면 가장자리에 은은한 번짐,
// 1·3인칭 공통, 해 쪽 가장자리가 더 밝고, 부드럽게 변하고, 지구(밝은 곳)에서 덜, 필요 없을 때 패스를 끔.
import { describe, expect, it } from 'vitest';
import { GLARE, SUN_GLINT, edgeGlow, glareFrom, stepGlare, sunGlow, towardSun } from './sun-glare.js';
import * as THREE from 'three';
import { createHelmetPass, helmetPassNeeded } from './helmet-view.js';

const A = 16 / 9;
const BEHIND = [0, 0, 1]; // 카메라 좌표: +z = 등 뒤
const BEHIND_RIGHT = [0.7, 0, 0.7]; // 뒤쪽 비스듬히(오른쪽)
const RIGHT = [1, 0, 0];
const FRONT = [0, 0, -1];

describe('해 방향 → 번짐 세기', () => {
  it('뒤쪽 비스듬할 때가 바로 뒤보다 셈, 바로 뒤도 은은히(0.6)', () => {
    expect(glareFrom(BEHIND).amount).toBeCloseTo(0.6, 12);
    expect(glareFrom(BEHIND_RIGHT).amount).toBeGreaterThan(glareFrom(BEHIND).amount);
  });
  it('해가 옆이면 바로 뒤의 1/3 미만, 앞이면 0(해 블룸이 이미 있음)', () => {
    expect(glareFrom(RIGHT).amount).toBeLessThan(glareFrom(BEHIND).amount / 3);
    expect(glareFrom(FRONT).amount).toBe(0);
  });
  it('해 빛이 없으면(sunOn 0) 0', () => {
    expect(glareFrom(BEHIND_RIGHT, 0).amount).toBe(0);
  });
  it('뒤쪽 비스듬히 오른쪽이면 오른쪽 가장자리만, 바로 뒤면 사방 고르게', () => {
    const g = glareFrom(BEHIND_RIGHT);
    expect(g.side[0]).toBeCloseTo(1, 12);
    expect(edgeGlow(1, 0.5, A, g.amount, g.side)).toBeGreaterThan(0);
    expect(edgeGlow(0, 0.5, A, g.amount, g.side)).toBeCloseTo(0, 12);
    const b = glareFrom(BEHIND);
    expect(b.side).toEqual([0, 0]);
    expect(edgeGlow(1, 0.5, A, b.amount, b.side)).toBeCloseTo(edgeGlow(0, 0.5, A, b.amount, b.side), 12);
  });
  it('시선이 조금 돌면 조금만 바뀜(한 바퀴 내내, 바로 뒤를 지날 때도 튀지 않음)', () => {
    const steps = 720;
    let prev = null;
    for (let i = 0; i <= steps; i++) {
      const a = (i / steps) * 2 * Math.PI;
      const g = glareFrom([Math.sin(a), 0.1, Math.cos(a)]);
      const glow = edgeGlow(0.95, 0.5, A, g.amount, g.side);
      if (prev) {
        expect(Math.abs(g.amount - prev.amount)).toBeLessThan(0.02);
        expect(Math.abs(glow - prev.glow)).toBeLessThan(0.002);
      }
      prev = { amount: g.amount, glow };
    }
    for (let i = 0; i <= 100; i++) expect(Math.hypot(...glareFrom([(i - 50) / 5000, 0, 1]).side)).toBeLessThan(0.01);
  });
});

describe('화면 어디가 밝아지나', () => {
  it('가운데는 그대로, 가장자리만', () => {
    const g = glareFrom(BEHIND_RIGHT);
    expect(edgeGlow(0.5, 0.5, A, g.amount, g.side)).toBe(0);
    expect(edgeGlow(0.6, 0.5, A, g.amount, g.side)).toBe(0);
  });
  it('은은함: 어디서도 0.05 넘게 더하지 않음', () => {
    let max = 0;
    for (const s of [BEHIND, BEHIND_RIGHT, RIGHT, FRONT, [0, 0.6, 0.8], [-0.5, -0.4, 0.77]]) {
      const g = glareFrom(s);
      for (let u = 0; u <= 1; u += 0.05) for (let v = 0; v <= 1; v += 0.05) max = Math.max(max, edgeGlow(u, v, A, g.amount, g.side));
    }
    expect(max).toBeGreaterThan(0);
    expect(max).toBeLessThanOrEqual(GLARE.max + 1e-12);
  });
  it('지구처럼 밝은 곳(밝기 1)에는 어두운 곳의 40%만', () => {
    const g = glareFrom(BEHIND_RIGHT);
    const dark = edgeGlow(1, 0.5, A, g.amount, g.side, 0);
    expect(edgeGlow(1, 0.5, A, g.amount, g.side, 1)).toBeCloseTo(dark * (1 - GLARE.earthDim), 12);
  });
  it('towardSun: 해 쪽 1, 반대 0, 고른 빛이면 0.5', () => {
    expect(towardSun(1, 0, [1, 0])).toBe(1);
    expect(towardSun(-1, 0, [1, 0])).toBe(0);
    expect(towardSun(0.3, 0.7, [0, 0])).toBe(0.5);
  });
});

describe('천천히 변함', () => {
  it('목표가 0→1로 갑자기 바뀌어도 한 프레임(1/60초)에 2.5% 미만', () => {
    expect(stepGlare(0, 1, 1 / 60)).toBeCloseTo(1 - Math.exp(-1 / 60 / GLARE.tau), 12);
    expect(stepGlare(0, 1, 1 / 60)).toBeLessThan(0.025);
  });
  it('시간 상수 0.8초 뒤 약 63%, 이상한 dt는 그대로', () => {
    expect(stepGlare(0, 1, 0.8)).toBeCloseTo(1 - Math.exp(-1), 12);
    expect(stepGlare(0.3, 1, -1)).toBe(0.3);
    expect(stepGlare(0.3, 1, Number.NaN)).toBe(0.3);
  });
});

describe('헬멧 패스: 장면의 해 방향 → 카메라 기준 빛 쪽', () => {
  const run = (yaw, sun) => {
    const cam = new THREE.PerspectiveCamera(60, A, 0.1, 100);
    cam.rotation.y = yaw;
    const h = createHelmetPass();
    h.update(0, cam, 0, { sunDir: new THREE.Vector3(...sun) });
    return { side: h.pass.uniforms.glareSide.value, amount: h.glare, on: h.pass.enabled, first: h.firstPerson };
  };
  it('앞(−z)을 볼 때 해가 오른쪽 뒤(+x, +z)면 오른쪽 가장자리, 3인칭에서도 패스가 켜짐(1인칭 처리는 아님)', () => {
    const r = run(0, [1, 0, 1]);
    expect(r.side.x).toBeGreaterThan(0.9);
    expect(r.amount).toBeCloseTo(glareFrom([Math.SQRT1_2, 0, Math.SQRT1_2]).amount, 9);
    expect(r.on).toBe(true);
    expect(r.first).toBe(false);
  });
  it('왼쪽(−x)으로 돌아서면(yaw +90°) 같은 해(+z)가 왼쪽 가장자리', () => {
    expect(run(Math.PI / 2, [0, 0, 1]).side.x).toBeLessThan(-0.9);
  });
  it('해를 마주 보면(앞) 번짐 없음, 패스 꺼짐', () => {
    const r = run(0, [0, 0, -1]);
    expect(r.amount).toBe(0);
    expect(r.on).toBe(false);
  });
  it('세기는 프레임마다 천천히: 해가 갑자기 뒤로 가도 1/60초 뒤 목표의 2.5% 미만', () => {
    const cam = new THREE.PerspectiveCamera(60, A, 0.1, 100);
    const h = createHelmetPass();
    h.update(0, cam, 0, { sunDir: new THREE.Vector3(0, 0, -1) });
    h.update(0, cam, 1 / 60, { sunDir: new THREE.Vector3(0, 0, 1) });
    expect(h.glare).toBeGreaterThan(0);
    expect(h.glare).toBeLessThan(0.025 * glareFrom(BEHIND).amount);
  });
});

describe('비용(#124 시연 화질): 헬멧 패스는 필요할 때만', () => {
  it('1인칭(전환 중 포함)이면 켬', () => {
    expect(helmetPassNeeded(0.5, 0)).toBe(true);
  });
  it('3인칭: 번짐이 보일 만큼이면 켜고, 해가 앞·옆이거나 빛이 없으면 끔(비용 0)', () => {
    expect(helmetPassNeeded(0, glareFrom(BEHIND).amount)).toBe(true);
    expect(helmetPassNeeded(0, glareFrom(FRONT).amount)).toBe(false);
    expect(helmetPassNeeded(0, 0)).toBe(false);
  });
});

describe('#202 바다 해 반짝임과 블룸', () => {
  it('넓은 띠는 프레넬 1(수평선 쪽)에서도 블룸 문턱 아래 → 화면 전체가 뿌옇게 번지지 않음', () => {
    expect(SUN_GLINT.broad * SUN_GLINT.gain).toBeLessThanOrEqual(0.6 * SUN_GLINT.bloomThreshold);
  });
  it('날카로운 점(해가 비친 자리)은 여전히 문턱을 넘어 작게 번짐', () => {
    expect(SUN_GLINT.sharp * SUN_GLINT.gain).toBeGreaterThan(SUN_GLINT.bloomThreshold);
  });
});

describe('해 둘레 글로우(#300 — 렌즈 플레어 동그라미 빼고 남긴 번짐)', () => {
  it('일식 없으면 base × fade 그대로', () => {
    expect(sunGlow(0.4, 1, 0)).toBeCloseTo(0.4, 12);
    expect(sunGlow(0.4, 0.5)).toBeCloseTo(0.2, 12);
  });
  it('일식 때 가려진 만큼 줄어듦(남은 햇빛에 비례), 다 가리면 0', () => {
    expect(sunGlow(0.4, 1, 0.25)).toBeCloseTo(0.3, 12);
    expect(sunGlow(0.4, 1, 0.5)).toBeCloseTo(0.2, 12);
    expect(sunGlow(0.4, 1, 1)).toBe(0);
  });
  it('이상한 값은 범위 안으로: 가림 1 넘음·음수·NaN, 사진 나타남 1 넘음', () => {
    expect(sunGlow(0.4, 1, 2)).toBe(0);
    expect(sunGlow(0.4, 1, -1)).toBeCloseTo(0.4, 12);
    expect(sunGlow(0.4, 1, NaN)).toBeCloseTo(0.4, 12);
    expect(sunGlow(0.4, 3, 0)).toBeCloseTo(0.4, 12);
  });
});
