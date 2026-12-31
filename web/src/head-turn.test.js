// 고개·몸 돌기 계약(#10, 사람 요청 11/20 · 11/22 #202 고개 튐 수정):
// 고개는 몸 기준 ±70°, 시선이 몸 뒤 ±180°를 넘어도 고개가 반대쪽으로 튀지 않고 몸도 같은 쪽으로 계속 돎,
// 가만히 있으면 몸이 시선 정면까지 따라옴. 움직임 줄이기면 바로.
import { describe, expect, it } from 'vitest';
import { HEAD_LIMIT, HEAD_TURN, bodyTurnStep, headYaw, relYaw, stepHead, walkRel, wrap } from './head-turn.js';
import { followFactor } from './look.js';

const DEG = Math.PI / 180;

/** room.js 서 있을 때와 같은 한 프레임: 상대각 이어 세기 → 몸 돌기 → 다시 세기 → 고개 */
function frame(st, lookYaw, dt, opts) {
  st.rel = relYaw(st.rel, lookYaw, st.body);
  const turn = bodyTurnStep(st.rel, dt, opts);
  st.body = wrap(st.body + turn);
  st.rel -= turn;
  st.rel = relYaw(st.rel, lookYaw, st.body);
  st.head = stepHead(st.head, headYaw(st.rel), dt, opts);
  return st;
}

/** room.js 걷는 중과 같은 한 프레임: 몸은 걷는 방향(target)으로 짧은 쪽으로 돎(TURN_TAU 0.35초) */
function walkFrame(st, lookYaw, target, dt) {
  st.rel = relYaw(st.rel, lookYaw, st.body);
  const turn = wrap(target - st.body) * followFactor(dt, 0.35);
  st.body += turn;
  st.rel = walkRel(st.rel, turn);
  st.rel = relYaw(st.rel, lookYaw, st.body);
  st.head = stepHead(st.head, headYaw(st.rel), dt);
  return st;
}

describe('headYaw: 몸 기준 고개 각도(±70°에서 멈춤)', () => {
  it.each([
    [0, 0],
    [30, 30],
    [-45, -45],
    [70, 70],
    [100, 70],
    [-170, -70],
    [190, 70], // 이어 센 값이 180°를 넘어도 같은 쪽 한계
    [-250, -70],
  ])('상대각 %f° → 고개 %f°', (rel, want) => {
    expect(headYaw(rel * DEG)).toBeCloseTo(want * DEG, 12);
  });
  it('계약 19절 한계 1.22는 70°를 2자리로 내린 값(보내는 값은 한계 안)', () => {
    expect(HEAD_LIMIT).toBe(Math.floor(HEAD_TURN.maxYaw * 100) / 100);
  });
});

describe('relYaw: 상대각을 이어 셈(① 고개 튐 없음)', () => {
  it('처음(지난 값 0)에는 짧은 쪽: 몸 350°, 시선 10° → 20°', () => {
    expect(relYaw(0, 10 * DEG, 350 * DEG)).toBeCloseTo(20 * DEG, 12);
  });
  it('시선이 몸 뒤 179° → 181°로 넘어가면 상대각은 181°(−179°로 뒤집히지 않음), 고개는 +70° 그대로', () => {
    const r1 = relYaw(0, 179 * DEG, 0);
    const r2 = relYaw(r1, 181 * DEG, 0);
    expect(r2).toBeCloseTo(181 * DEG, 12);
    expect(headYaw(r2)).toBeCloseTo(headYaw(r1), 12); // 예전: +70° → −70°(140° 튐)
  });
  it('반대쪽도: −179° → −181°', () => {
    expect(relYaw(relYaw(0, -179 * DEG, 0), -181 * DEG, 0)).toBeCloseTo(-181 * DEG, 12);
  });
  it('시선을 한 방향으로 계속 돌리는 동안 고개가 프레임마다 1° 넘게 바뀌지 않음(몸 뒤를 지나도)', () => {
    const st = { body: 0, rel: 0, head: 0 };
    let prev = 0;
    // 1초에 360°(빠르게) 2바퀴, 60fps
    for (let i = 1; i <= 120; i++) {
      frame(st, (720 * DEG * i) / 120, 1 / 60);
      expect(Math.abs(st.head - prev)).toBeLessThan(1 * DEG + 6 * DEG); // 한 프레임 시선 변화 6° + 여유 1°
      prev = st.head;
    }
  });
});

describe('bodyTurnStep: 서 있을 때 몸 따라 돌기', () => {
  it('② 가만히 있으면 몸이 시선 정면까지 따라옴(고개 0)', () => {
    for (const look of [40, 120, -150, 179]) {
      const st = { body: 0, rel: 0, head: 0 };
      for (let i = 0; i < 60 * 15; i++) frame(st, look * DEG, 1 / 60);
      expect(st.head).toBeCloseTo(0, 3);
      expect(wrap(st.body - look * DEG)).toBeCloseTo(0, 3);
    }
  });
  it('① 몸 도는 방향은 시선을 돌린 쪽: 시선을 왼쪽으로 200° 돌렸으면 몸도 왼쪽(+)으로 돌아 200°에서 멈춤', () => {
    const st = { body: 0, rel: 0, head: 0 };
    // 0.5초 동안 200°까지 왼쪽으로(몸이 따라오기 전에 뒤를 넘김)
    for (let i = 1; i <= 30; i++) frame(st, (200 * DEG * i) / 30, 1 / 60);
    let prevBody = 0;
    let unwrapped = 0;
    for (let i = 0; i < 60 * 15; i++) {
      frame(st, 200 * DEG, 1 / 60);
      const d = wrap(st.body - prevBody);
      expect(d).toBeGreaterThanOrEqual(-1e-12); // 오른쪽으로 거꾸로 도는 프레임 없음
      unwrapped += d;
      prevBody = st.body;
    }
    expect(wrap(st.body - 200 * DEG)).toBeCloseTo(0, 3);
  });
  it('한계(70°)를 넘으면 넘은 만큼은 bodyTau로 더 빨리: 100°일 때가 60°일 때보다 많이 돎', () => {
    const dt = 1 / 60;
    expect(bodyTurnStep(100 * DEG, dt)).toBeGreaterThan(bodyTurnStep(60 * DEG, dt) * (100 / 60));
  });
  it('느긋함: 한 프레임(1/60초)에 상대각의 4% 미만만 돎(160°에서도)', () => {
    for (const r of [30, 100, 160]) expect(bodyTurnStep(r * DEG, 1 / 60)).toBeLessThan(r * DEG * 0.04);
  });
  it('경계(70°)를 지나도 도는 빠르기가 이어짐', () => {
    const dt = 1 / 60;
    expect(bodyTurnStep(70.001 * DEG, dt) - bodyTurnStep(69.999 * DEG, dt)).toBeLessThan(0.0001 * DEG);
  });
  it('빠르게 여러 바퀴 돌려도 몸이 시선보다 180° 넘게 뒤처진 채로 남지 않음(되감기 없음)', () => {
    const st = { body: 0, rel: 0, head: 0 };
    let prevBody = 0;
    let turned = 0;
    const step = (look) => {
      frame(st, look, 1 / 60);
      const d = wrap(st.body - prevBody);
      expect(d).toBeGreaterThanOrEqual(-1e-12); // 되감는(거꾸로 도는) 프레임 없음
      turned += d;
      prevBody = st.body;
    };
    for (let i = 1; i <= 60; i++) step((1080 * DEG * i) / 60); // 1초에 3바퀴(매우 빠르게)
    expect(Math.abs(st.rel)).toBeLessThan(HEAD_TURN.maxLag + 60 * DEG); // 뒤처짐이 계속 쌓이지 않음
    for (let i = 0; i < 60 * 15; i++) step(1080 * DEG);
    expect(turned).toBeCloseTo(1080 * DEG, 2); // 몸도 같은 쪽으로 3바퀴 돌아 정면
  });
  it('상대각 180° 넘은 채(200°)로 움직임 줄이기를 켜면 바로 정면, 고개 0°(360°로 남지 않음)', () => {
    const st = { body: 0, rel: 0, head: 0 };
    for (let i = 1; i <= 10; i++) frame(st, (200 * DEG * i) / 10, 1 / 600); // 몸이 거의 안 따라온 채 200°
    expect(st.rel).toBeGreaterThan(180 * DEG);
    frame(st, 200 * DEG, 1 / 60, { reduced: true });
    expect(st.rel).toBeCloseTo(0, 12);
    expect(st.head).toBeCloseTo(0, 12);
    expect(wrap(st.body - 200 * DEG)).toBeCloseTo(0, 12);
  });
  it('큰 dt(탭 복귀 등 10초)여도 정렬 뒤 고개 0°', () => {
    const st = { body: 0, rel: 0, head: 0 };
    for (let i = 1; i <= 10; i++) frame(st, (200 * DEG * i) / 10, 1 / 600);
    frame(st, 200 * DEG, 10);
    expect(Math.abs(st.head)).toBeLessThan(0.01 * DEG);
    expect(Math.abs(st.rel)).toBeLessThan(0.01 * DEG);
  });
  it('움직임 줄이기: 바로 정면', () => {
    expect(bodyTurnStep(100 * DEG, 1 / 60, { reduced: true })).toBeCloseTo(100 * DEG, 12);
  });
  it('잘못된 값(NaN)이면 돌지 않음', () => {
    expect(bodyTurnStep(NaN, 1 / 60)).toBe(0);
    expect(relYaw(NaN, 0.5, 0)).toBeCloseTo(0.5, 12);
  });
});

describe('walkRel: 걷기 들어갈 때 상대각 이력을 실제 정렬과 맞춤(Codex 검토 2/2)', () => {
  it('상대각 181°에서 시선 쪽으로 걷다 멈추면 고개 0°, 몸은 짧은 쪽으로 179°만 돌고 한 바퀴 더 돌지 않음', () => {
    const look = 181 * DEG;
    const st = { body: 0, rel: 181 * DEG, head: 70 * DEG }; // 서 있을 때 이어 센 상대각 181°
    let turned = 0;
    let prev = st.body;
    const track = () => {
      turned += wrap(st.body - prev);
      prev = st.body;
    };
    for (let i = 0; i < 60 * 3; i++) {
      walkFrame(st, look, look, 1 / 60); // 시선 쪽으로 3초 걷기
      track();
    }
    expect(Math.abs(st.rel)).toBeLessThan(1 * DEG); // 몸이 시선과 맞으면 상대각도 0 근처(360°로 남지 않음)
    for (let i = 0; i < 60 * 15; i++) {
      frame(st, look, 1 / 60); // 멈추고 15초
      track();
    }
    expect(Math.abs(st.head)).toBeLessThan(0.01 * DEG);
    expect(Math.abs(st.rel)).toBeLessThan(0.01 * DEG);
    expect(turned).toBeCloseTo(-179 * DEG, 3); // 추가 회전 없음
  });
  it('±180° 안이면 이력 그대로(몸이 돈 만큼만 뺌)', () => {
    expect(walkRel(170 * DEG, -5 * DEG)).toBeCloseTo(175 * DEG, 12);
    expect(walkRel(-100 * DEG, 10 * DEG)).toBeCloseTo(-110 * DEG, 12);
  });
});

describe('stepHead: 걷기 시작 때 고개가 반대쪽으로 한 번에 넘어가지 않음(Codex 검토 3, SHA 60305c0)', () => {
  const perFrame = HEAD_TURN.headSpeed / 60;
  it.each([181, -181])('상대각 %i°로 서 있다가 시선 쪽으로 걷기 시작: 직전·직후 고개 변화량이 프레임당 3° 이하, 결국 정면', (deg) => {
    const look = deg * DEG;
    const st = { body: 0, rel: look, head: Math.sign(deg) * 70 * DEG }; // 서 있을 때 이어 센 상대각 ±181°, 고개 한쪽 끝
    let maxStep = 0;
    let prev = st.head;
    frame(st, look, 1 / 60); // 걷기 직전 서 있는 한 프레임
    maxStep = Math.abs(st.head - prev);
    prev = st.head;
    const before = st.head;
    for (let i = 0; i < 60 * 3; i++) {
      walkFrame(st, look, look, 1 / 60); // 몸은 짧은 쪽으로 돌아 상대각이 반대 부호로 감김
      maxStep = Math.max(maxStep, Math.abs(st.head - prev));
      prev = st.head;
    }
    expect(maxStep).toBeLessThanOrEqual(perFrame + 1e-9); // 140° 튐 없음
    expect(Math.abs(st.head)).toBeLessThan(1 * DEG); // 3초 뒤 시선과 몸이 맞아 고개 정면
    expect(Math.sign(before)).toBe(Math.sign(deg));
  });
  it('평소(초당 180° 안) 시선 따라가기는 늦지 않음', () => {
    expect(stepHead(10 * DEG, 12 * DEG, 1 / 60)).toBeCloseTo(12 * DEG, 12);
  });
  it('움직임 줄이기·처음 값 없음이면 바로 목표', () => {
    expect(stepHead(70 * DEG, -70 * DEG, 1 / 60, { reduced: true })).toBeCloseTo(-70 * DEG, 12);
    expect(stepHead(NaN, 0.3, 1 / 60)).toBeCloseTo(0.3, 12);
  });
});
