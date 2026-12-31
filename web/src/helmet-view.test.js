import { describe, expect, it } from 'vitest';
import {
  HELMET_FEEL_DEFAULT, HELMET_VIEW, fogBreath, helmetSample, innerReflectDir, loadHelmetFeel, saveHelmetFeel, sunGlint, visorDistance,
} from './helmet-view.js';
import { HELMET, breathClock, breathLevel, nextBreathStart } from './helmet-audio.js';

const A = 16 / 9;

describe('1인칭 헬멧 화면', () => {
  it('3인칭(blend 0)에서는 아무것도 바꾸지 않음: 읽는 자리 그대로, 테두리 0', () => {
    for (const [u, v] of [[0, 0], [0.5, 0.5], [1, 1], [0.1, 0.9]]) {
      const s = helmetSample(u, v, A, 0);
      expect(s.u).toBeCloseTo(u, 12);
      expect(s.v).toBeCloseTo(v, 12);
      expect(s.rim).toBe(0);
    }
  });

  it('가운데는 1인칭에서도 그대로(실제 자료 위치·크기 변형 없음)', () => {
    const s = helmetSample(0.5, 0.5, A, 1);
    expect(s).toEqual({ u: 0.5, v: 0.5, rim: 0 });
    // 가운데 근처(화면 높이의 ±15%)는 테두리 없음, 왜곡도 0.1% 미만
    for (const [u, v] of [[0.42, 0.5], [0.5, 0.65], [0.58, 0.38]]) {
      const t = helmetSample(u, v, A, 1);
      expect(t.rim).toBe(0);
      expect(Math.abs(t.u - u)).toBeLessThan(0.001);
    }
  });

  it('네 모서리는 테두리(완전히 가림), 좌우 가운데 가장자리는 살짝만', () => {
    for (const [u, v] of [[0, 0], [1, 0], [0, 1], [1, 1]]) expect(helmetSample(u, v, A, 1).rim).toBe(1);
    const side = helmetSample(0, 0.5, A, 1).rim;
    expect(side).toBeGreaterThan(0);
    expect(side).toBeLessThan(0.5);
  });

  it('곡면 왜곡은 가운데 쪽으로만 당김 → 읽는 자리가 화면 밖으로 나가지 않음', () => {
    for (let i = 0; i <= 10; i++) {
      for (let j = 0; j <= 10; j++) {
        const s = helmetSample(i / 10, j / 10, A, 1);
        expect(s.u).toBeGreaterThanOrEqual(0);
        expect(s.u).toBeLessThanOrEqual(1);
        expect(Math.abs(s.u - 0.5)).toBeLessThanOrEqual(Math.abs(i / 10 - 0.5) + 1e-12);
      }
    }
  });

  it('전환 중(blend 0.5)에는 테두리도 절반 → 서서히 나타남', () => {
    expect(helmetSample(0, 0, A, 0.5).rim).toBeCloseTo(0.5, 12);
  });

  it('구멍 거리: 가운데 0, 위 가운데 끝은 0.5/ryTop, 아래 가운데 끝은 0.5/ryBottom', () => {
    expect(visorDistance(0.5, 0.5, A)).toBe(0);
    expect(visorDistance(0.5, 1, A)).toBeCloseTo(0.5 / HELMET_VIEW.ryTop, 12);
    expect(visorDistance(0.5, 0, A)).toBeCloseTo(0.5 / HELMET_VIEW.ryBottom, 12);
  });

  it('#202 화면비와 상관없이 같은 모양: 화면 높이 단위로 같은 자리면 16:9·4:3·21:9에서 거리가 같음', () => {
    for (const [xh, yh] of [[0.3, 0.2], [0.6, -0.3], [-0.5, 0.4]]) {
      const at = (asp) => visorDistance(0.5 + xh / asp, 0.5 + yh, asp);
      expect(at(4 / 3)).toBeCloseTo(at(16 / 9), 12);
      expect(at(21 / 9)).toBeCloseTo(at(16 / 9), 12);
    }
  });

  it('#202 둥근 네모: 대각선 쪽이 타원보다 넓게 열림(가로·세로 반지름의 0.8배 자리 — 타원이면 테두리 밖, 둥근 네모는 안)', () => {
    const k = 0.8;
    const u = 0.5 + (k * HELMET_VIEW.hx) / A;
    const v = 0.5 + k * HELMET_VIEW.ryTop;
    expect(Math.hypot(k, k)).toBeGreaterThan(1); // 타원 거리
    expect(visorDistance(u, v, A)).toBeLessThan(HELMET_VIEW.rimFrom); // 둥근 네모: 아직 구멍 안
    expect(HELMET_VIEW.squircle).toBeGreaterThan(2);
  });

  it('은은함: 왜곡·반사·김 서림은 작은 값', () => {
    expect(HELMET_VIEW.warp).toBeLessThanOrEqual(0.05);
    expect(HELMET_VIEW.reflect).toBeLessThanOrEqual(0.06);
    expect(HELMET_VIEW.fog).toBeLessThanOrEqual(0.06);
  });
});

describe('헬멧 쓴 느낌(사람 확인 11/20)', () => {
  it('아래 가장자리 가운데는 턱 테두리(완전히 가림), 위 가장자리 가운데는 겨우 닿음(위쪽 지구를 가리지 않게)', () => {
    expect(helmetSample(0.5, 0, A, 1).rim).toBe(1);
    expect(helmetSample(0.5, 1, A, 1).rim).toBeCloseTo(0.5, 6);
    expect(helmetSample(0.5, 0.97, A, 1).rim).toBe(0);
  });
  it('세기를 줄이면 테두리가 물러남(같은 자리의 테두리 정도가 작아짐), 세기 0에서도 가운데는 그대로', () => {
    const at = [0.5, 0.03]; // 턱 쪽
    expect(helmetSample(...at, A, 1, HELMET_VIEW, 0).rim).toBeLessThan(helmetSample(...at, A, 1, HELMET_VIEW, 1).rim);
    expect(helmetSample(0.5, 0.5, A, 1, HELMET_VIEW, 0)).toEqual({ u: 0.5, v: 0.5, rim: 0 });
  });
  it('가장자리 굴절: 가운데(e < 0.7)는 곡면 왜곡만, 테두리 가까이는 세기만큼 더 당김', () => {
    const flat = { ...HELMET_VIEW, refract: 0 }; // 굴절만 뺀 것과 비교
    const near = helmetSample(0.6, 0.5, A, 1, HELMET_VIEW, 1);
    const near0 = helmetSample(0.6, 0.5, A, 1, flat, 1);
    expect(near.u).toBeCloseTo(near0.u, 12);
    const edge = helmetSample(0.99, 0.5, A, 1, HELMET_VIEW, 1);
    const edge0 = helmetSample(0.99, 0.5, A, 1, flat, 1);
    expect(edge.u).toBeLessThan(edge0.u);
  });
  it('세기 저장: 없거나 이상한 값이면 기본, 0~1은 그대로', () => {
    const mem = new Map();
    const st = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
    expect(loadHelmetFeel(st)).toBe(HELMET_FEEL_DEFAULT);
    saveHelmetFeel(st, 0);
    expect(loadHelmetFeel(st)).toBe(0);
    saveHelmetFeel(st, 0.35);
    expect(loadHelmetFeel(st)).toBe(0.35);
    mem.set('dalmeong.helmetFeel', '7');
    expect(loadHelmetFeel(st)).toBe(HELMET_FEEL_DEFAULT);
    expect(loadHelmetFeel(undefined)).toBe(HELMET_FEEL_DEFAULT);
  });
});

// 1인칭 안쪽 반사 계약: 바이저 안쪽은 등 뒤를 비추고, 해는 실제로 반사될 각도일 때만
describe('1인칭 안쪽 반사: 실제로 보이는 것만', () => {
  const T = Math.tan((75 / 2) * (Math.PI / 180)); // 세로 시야 75°(바다 돔)
  const screen = [];
  for (let i = 0; i <= 12; i++) for (let j = 0; j <= 8; j++) screen.push([(i / 12 - 0.5) * 2 * T * A, (j / 8 - 0.5) * 2 * T, -1]);
  const unit = (v) => { const l = Math.hypot(...v); return v.map((x) => x / l); };

  it('화면 가운데의 반사는 바로 뒤(0,0,1), 화면 어디든 반사 방향은 뒤쪽', () => {
    const r = innerReflectDir([0, 0, -1]);
    expect(r[0]).toBeCloseTo(0, 12);
    expect(r[1]).toBeCloseTo(0, 12);
    expect(r[2]).toBeCloseTo(1, 12);
    for (const d of screen) expect(innerReflectDir(d)[2]).toBeGreaterThan(0.5);
  });

  it('해가 앞에 있으면(바라보는 쪽) 화면 어디에도 반짝임이 없음', () => {
    for (const sun of [[0, 0, -1], unit([0.3, 0.4, -1]), unit([-1, 0.2, -0.2])]) {
      for (const d of screen) expect(sunGlint(innerReflectDir(d), sun)).toBe(0);
    }
  });

  it('해가 옆(90°)이나 비스듬히 뒤(45°)면 반사 각도가 닿지 않아 반짝임이 거의 없음', () => {
    for (const sun of [[1, 0, 0], [0, 1, 0], unit([1, 0, 1]), unit([0, 1, 1])]) {
      const most = Math.max(...screen.map((d) => sunGlint(innerReflectDir(d), sun)));
      expect(most).toBeLessThan(1e-6);
    }
  });

  it('해가 바로 뒤면 화면 가운데에서 반짝(최대), 가장자리로 갈수록 0', () => {
    const behind = [0, 0, 1];
    expect(sunGlint(innerReflectDir([0, 0, -1]), behind)).toBeCloseTo(1, 9);
    expect(sunGlint(innerReflectDir([0.5 * T * A, 0, -1]), behind)).toBeLessThan(1e-3);
  });

  it('반짝임은 해에서 1°면 절반쯤, 2°면 10% 아래(작고 또렷하게)', () => {
    const deg = Math.PI / 180;
    const off = (a) => [Math.sin(a * deg), 0, Math.cos(a * deg)];
    expect(sunGlint(off(1), [0, 0, 1])).toBeGreaterThan(0.4);
    expect(sunGlint(off(1), [0, 0, 1])).toBeLessThan(0.7);
    expect(sunGlint(off(2), [0, 0, 1])).toBeLessThan(0.1);
  });
});
describe('김 서림과 숨소리 같은 박자(Codex 검토 0f9c939)', () => {
  const P = HELMET.breath.periodSec;
  const S = P + 0.001;
  it('늦게 입장해도(소리 시계 원점이 장면 시간과 달라도) 김 서림은 소리 시계를 따른다', () => {
    const origin = 37.2; // 입장 클릭 뒤 숨소리 첫 주기 시작(소리 시계)
    for (const now of [37.2, 40, 44.5, 60.123]) {
      const sound = breathLevel(breathClock(now, origin, S)); // 그 순간 숨소리 곡선이 내는 세기
      const sceneT = now + 123.4; // 장면 시간은 전혀 다른 값
      expect(fogBreath(sceneT, breathClock(now, origin, S), false)).toBeCloseTo(sound, 9);
    }
  });
  it('탭을 숨겼다 돌아와 예약이 늦어도 다음 박자(원점 + k·주기)에서 다시 시작 — 위상 유지', () => {
    const origin = 5;
    const back = 5 + 7 * S + 3.3; // 7주기 하고 3.3초 지난 뒤 복귀
    const restart = nextBreathStart(back, origin, S);
    expect(restart).toBeCloseTo(5 + 8 * S, 9);
    expect(breathClock(restart, origin, S)).toBeCloseTo(0, 6); // 새 곡선의 시작 = 김 서림 시계 0
    expect(nextBreathStart(4, origin, S)).toBe(origin);
  });
  it('소리 전이면 장면 시간, 움직임 줄이기면 0.3 고정', () => {
    expect(fogBreath(3.1, null, false)).toBeCloseTo(breathLevel(3.1), 12);
    expect(fogBreath(3.1, 0.5, true)).toBe(0.3);
  });
});