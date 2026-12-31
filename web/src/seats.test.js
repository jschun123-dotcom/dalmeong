// 머물 자리 계약 (#71, 계약 11절: 자리 0~14). 기대값은 규칙에서 계산한다.
import { describe, expect, it } from 'vitest';
import {
  SEAT, SEAT_COUNT, SEAT_KINDS, SEAT_OBJECTS, TOGETHER_RANGE, SEAT_SINK, glowTarget, nearestFreeSeat, objectBaseY, parseSway, seatLayout, seatLift, seatSway, sitFor, swayFrame,
  sitsTogether, stepGlow, swayAngle, swayPeriod, takenSeats,
} from './seats.js';
import { MOTION } from './motion.js';
import { SPAWN } from './walk-area.js';
import { WALK_AREA, insidePolygon } from './walk-area.js';
import { shoreDistance } from './sea-waves.js';
import { AVATAR_SCALES, SUIT_BASE } from './avatar-scale.js';
import { VIEW } from './view.js';
import { footHeight } from './land-height.js';

const seats = seatLayout();

describe('아바타 배율별 앉는 높이(#10 ?avatar=)', () => {
  it.each(AVATAR_SCALES)('배율 %f: 앉는 면 = 0.42 m × 배율, 앉을 때 눈 내려감 = 0.45 m 그대로', (s) => {
    expect(sitFor(s).seatHeight).toBeCloseTo(0.42 * s, 12);
    expect(sitFor(s).eyeDrop).toBe(0.45);
  });
  it.each(AVATAR_SCALES)('배율 %f: 앉은 1인칭 눈높이는 배율과 무관하게 1.55 − 0.45 m, 앉는 면보다 위', (s) => {
    const seatedEye = VIEW.eyeHeight - sitFor(s).eyeDrop;
    expect(seatedEye).toBeCloseTo(1.55 - 0.45, 12);
    expect(seatedEye).toBeGreaterThan(sitFor(s).seatHeight);
  });
  it.each(AVATAR_SCALES)('배율 %f: 앉는 면은 우주복 키의 같은 비율(배율이 바뀌어도 몸에 맞음)', (s) => {
    expect(sitFor(s).seatHeight / (SUIT_BASE.height * s)).toBeCloseTo(0.42 / SUIT_BASE.height, 12);
  });
  it('지금 쓰는 SEAT.height는 기본 배율 0.8 → 0.336 m', () => {
    expect(SEAT.height).toBeCloseTo(0.336, 12);
  });
});

describe('자리 배치', () => {
  it('15자리, 번호 0~14가 한 번씩(계약 11절)', () => {
    expect(SEAT_COUNT).toBe(15);
    expect(seats.map((s) => s.seat)).toEqual([...Array(15).keys()]);
  });

  it('언덕 0~7, 모래사장 8~14', () => {
    expect(seats.filter((s) => s.group === 'deck').map((s) => s.seat)).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    expect(seats.filter((s) => s.group === 'beach').map((s) => s.seat)).toEqual([8, 9, 10, 11, 12, 13, 14]);
  });

  it('모든 자리가 걸을 수 있는 범위 안, 마른 뭍(물가에서 3 m 넘게 뭍 쪽)', () => {
    for (const s of seats) {
      expect(insidePolygon(WALK_AREA.polygon, s.x, s.z)).toBe(true);
      expect(shoreDistance(s.x, s.z)).toBeLessThan(-3); // 음수 = 뭍
    }
  });

  it('언덕 자리는 처음 서는 줄(z = 0)에서 12 m 안 — 들어오자마자 빈자리가 보임', () => {
    for (const s of seats.filter((q) => q.group === 'deck')) expect(Math.hypot(s.x, s.z - SPAWN.z)).toBeLessThan(12);
  });

  it('같은 사물 안 자리는 어깨가 닿지 않을 만큼(0.7 m 이상), 다른 사물끼리는 1.5 m 이상 떨어짐', () => {
    for (const a of seats) {
      for (const b of seats) {
        if (a === b) continue;
        expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(a.obj === b.obj ? 0.7 : 1.5);
      }
    }
  });

  it('모두 지구 쪽(−z)을 대체로 바라봄: |yaw| < 20°', () => {
    for (const s of seats) expect(Math.abs(s.yaw)).toBeLessThan((20 * Math.PI) / 180);
  });

  it('여러 가지(#168): 2인 그네·벤치·흔들의자·해먹·바위가 모두 있고, 종류별 자리 수는 그 사물의 자리 수', () => {
    expect(new Set(seats.map((s) => s.kind))).toEqual(new Set(['swing', 'bench', 'rocking', 'hammock', 'rock']));
    for (const o of SEAT_OBJECTS) expect(seats.filter((s) => s.obj === o.id)).toHaveLength(SEAT_KINDS[o.kind].seats.length);
    expect(SEAT_KINDS.swing.seats).toHaveLength(2);
    expect(new Set(SEAT_OBJECTS.map((o) => o.id)).size).toBe(SEAT_OBJECTS.length);
  });

  it('언덕 가운데(지구·수면 반사 쪽, |x| < 4 m)에는 키 큰 사물(그네·해먹)을 두지 않음', () => {
    for (const o of SEAT_OBJECTS) if (o.group === 'deck' && (o.kind === 'swing' || o.kind === 'hammock')) expect(Math.abs(o.x)).toBeGreaterThanOrEqual(4);
  });

  it('처음 서는 자리에서 앉기 거리 안에 들지 않음', () => {
    for (let k = 0; k < SPAWN.count; k++) {
      const x = (k - (SPAWN.count - 1) / 2) * SPAWN.spacing;
      for (const s of seats) expect(Math.hypot(s.x - x, s.z - SPAWN.z)).toBeGreaterThan(SEAT.sitRange);
    }
  });
});

describe('흔들림(#168): 미리 정한 느린 움직임, 같은 사물은 같이', () => {
  const objOf = (kind) => SEAT_OBJECTS.find((o) => o.kind === kind);
  it('진자 주기 = 2π√(L/g), 흔들의자 = 지구 주기 × √(9.80665/g), 바위·벤치는 흔들리지 않음', () => {
    const g = 0.65;
    expect(swayPeriod('swing', g)).toBeCloseTo(2 * Math.PI * Math.sqrt(SEAT_KINDS.swing.sway.len / g), 12);
    expect(swayPeriod('hammock', g)).toBeCloseTo(2 * Math.PI * Math.sqrt(SEAT_KINDS.hammock.sway.len / g), 12);
    expect(swayPeriod('rocking', g)).toBeCloseTo(SEAT_KINDS.rocking.sway.earthSec * Math.sqrt(9.80665 / g), 12);
    expect(swayPeriod('rock', g)).toBe(0);
    expect(swayAngle(objOf('rock'), 3.3, { scale: 1 })).toBe(0);
    expect(swayAngle(objOf('bench'), 3.3, { scale: 1 })).toBe(0);
  });
  it('기본 중력(돔)에서 모두 느긋하게: 주기 6초 이상, 흔들림 각 6° 이하', () => {
    for (const kind of ['swing', 'hammock', 'rocking']) {
      expect(swayPeriod(kind, MOTION.gravity)).toBeGreaterThan(6);
      expect(SEAT_KINDS[kind].sway.amp).toBeLessThanOrEqual((6 * Math.PI) / 180);
    }
  });
  it('한 주기 뒤 같은 각, 반 주기 뒤 반대 각(사인), 크기는 amp × 배율', () => {
    const o = objOf('swing');
    const T = swayPeriod('swing');
    const t = 1.234;
    expect(swayAngle(o, t + T, { scale: 1 })).toBeCloseTo(swayAngle(o, t, { scale: 1 }), 9);
    expect(swayAngle(o, t + T / 2, { scale: 1 })).toBeCloseTo(-swayAngle(o, t, { scale: 1 }), 9);
    const tPeak = ((Math.PI / 2 - o.phase) / (2 * Math.PI)) * T;
    expect(swayAngle(o, tPeak, { scale: 1 })).toBeCloseTo(SEAT_KINDS.swing.sway.amp, 12);
    expect(swayAngle(o, tPeak, { scale: 0.5 })).toBeCloseTo(SEAT_KINDS.swing.sway.amp / 2, 12);
    expect(swayAngle(o, tPeak, { scale: 0 })).toBe(0);
  });
  it('그네 두 자리는 같은 시각에 같은 만큼 움직임(둘이 같이 흔들림), 진자 끝: 앞뒤 L·sinθ, 위로 L(1 − cosθ)', () => {
    const [a, b] = seats.filter((s) => s.obj === objOf('swing').id);
    for (const t of [0, 2.5, 7.1]) {
      const sa = seatSway(a, t, { scale: 1 });
      const sb = seatSway(b, t, { scale: 1 });
      expect(sa).toEqual(sb);
      const th = swayAngle(objOf('swing'), t, { scale: 1 });
      const L = SEAT_KINDS.swing.sway.len;
      expect(Math.hypot(sa.dx, sa.dz)).toBeCloseTo(Math.abs(L * Math.sin(th)), 12);
      expect(sa.dy).toBeCloseTo(L * (1 - Math.cos(th)), 12);
      // 앞(−sin yaw, −cos yaw) 방향으로: 앞으로 흔들면(θ > 0) 앞쪽
      if (th !== 0) expect(Math.sign(-Math.sin(a.yaw) * sa.dx - Math.cos(a.yaw) * sa.dz)).toBe(Math.sign(th));
    }
  });
  it('바위·벤치는 그대로', () => {
    expect(seatSway(seats.find((s) => s.kind === 'rock'), 1.7, { scale: 1 })).toEqual({ dx: 0, dy: 0, dz: 0 });
    expect(seatSway(seats.find((s) => s.kind === 'bench'), 1.7, { scale: 1 })).toEqual({ dx: 0, dy: 0, dz: 0 });
  });
  // Codex cb316f2 지적 2: 앉은 사람의 움직임 = 그림에서 앉는 면이 실제로 움직인 만큼(배율마다).
  // 기대값은 three.js 그림과 같은 순서로 직접 계산: 사물 안 앉는 면 점 (lx, pivotY + seatY, 0)을 축(pivotY) 둘레 rotation.x = sign·θ로 돌리고
  // 사물 rotation.y = yaw로 돌린 뒤 차이(Object3D: x' = x cos + z sin, z' = −x sin + z cos / y' = y cos − z sin, z' = y sin + z cos)
  const drawnSeatMove = (st, kind, th, h) => {
    const { seatY, sign } = swayFrame(kind, h);
    const phi = sign * th;
    const ly = seatY * Math.cos(phi) - seatY; // 축 기준 (0, seatY, 0)을 x축 둘레로
    const lz = seatY * Math.sin(phi);
    return { dx: lz * Math.sin(st.yaw), dy: ly, dz: lz * Math.cos(st.yaw) };
  };
  it.each(AVATAR_SCALES)('배율 %f: 흔들의자·그네·해먹에 앉은 사람 이동 = 그림 속 앉는 면 이동', (scale) => {
    const h = sitFor(scale).seatHeight;
    for (const kind of ['rocking', 'swing', 'hammock']) {
      const st = seats.find((s) => s.kind === kind);
      const o = SEAT_OBJECTS.find((q) => q.id === st.obj);
      for (const t of [0.9, 2.5, 7.1]) {
        const th = swayAngle(o, t, { scale: 1 });
        const got = seatSway(st, t, { scale: 1, h });
        const want = drawnSeatMove(st, kind, th, h);
        expect(got.dx).toBeCloseTo(want.dx, 12);
        expect(got.dy).toBeCloseTo(want.dy, 12);
        expect(got.dz).toBeCloseTo(want.dz, 12);
      }
    }
  });
  it('흔들의자: 앉는 면 높이(배율)에 비례해 앞뒤로 움직임 — 고정 반지름이 아님', () => {
    const st = seats.find((s) => s.kind === 'rocking');
    const small = seatSway(st, 1.7, { scale: 1, h: sitFor(0.5).seatHeight });
    const big = seatSway(st, 1.7, { scale: 1, h: sitFor(1).seatHeight });
    expect(Math.hypot(big.dx, big.dz) / Math.hypot(small.dx, small.dz)).toBeCloseTo(2, 9);
    expect(swayFrame('rocking', 0.42)).toEqual({ pivotY: 0, seatY: 0.42, sign: -1 }); // 바닥 접점을 축으로
    expect(swayFrame('swing', 0.42)).toEqual({ pivotY: 0.42 + SEAT_KINDS.swing.sway.len, seatY: -SEAT_KINDS.swing.sway.len, sign: 1 });
  });
  it('주소 ?sway=: 0~2 배율, 없거나 이상하면 1', () => {
    expect(parseSway('')).toBe(1);
    expect(parseSway('?sway=0')).toBe(0);
    expect(parseSway('?sway=0.5')).toBe(0.5);
    expect(parseSway('?sway=9')).toBe(2);
    expect(parseSway('?sway=-1')).toBe(0);
    expect(parseSway('?sway=abc')).toBe(1);
  });
});

describe('같이 앉음(#168, Q102): 같은 사물 또는 2.5 m 안 이웃', () => {
  it('같은 사물(그네·벤치)이면 같이', () => {
    const swing = seats.filter((s) => s.kind === 'swing' && s.group === 'deck');
    expect(sitsTogether(swing[0], swing[1])).toBe(true);
  });
  it('다른 사물: 2.5 m 경계 안이면 같이, 밖이면 따로. 같은 자리·빈 값은 아님', () => {
    const a = { seat: 0, obj: 'p', x: 0, z: 0 };
    expect(sitsTogether(a, { seat: 1, obj: 'q', x: TOGETHER_RANGE, z: 0 })).toBe(true);
    expect(sitsTogether(a, { seat: 1, obj: 'q', x: TOGETHER_RANGE + 0.01, z: 0 })).toBe(false);
    expect(sitsTogether(a, a)).toBe(false);
    expect(sitsTogether(a, null)).toBe(false);
  });
  it('언덕과 모래사장 자리는 같이가 아님', () => {
    for (const a of seats.filter((s) => s.group === 'deck')) for (const b of seats.filter((s) => s.group === 'beach')) expect(sitsTogether(a, b)).toBe(false);
  });
});

describe('가장 가까운 빈자리', () => {
  const s3 = seats[3];
  it('앉기 범위(1.6 m) 경계: 1.6 m는 됨, 1.61 m는 안 됨', () => {
    const one = { ...s3, x: 0, z: 0 }; // 부동소수 오차 없이 경계를 보려고 원점에
    expect(nearestFreeSeat([one], 1.6, 0, new Set())).toBe(3);
    expect(nearestFreeSeat([one], 1.61, 0, new Set())).toBe(null);
  });
  it('여럿이면 가장 가까운 것, 다른 사람이 앉은 자리는 건너뜀', () => {
    const s4 = seats[4];
    const midX = (s3.x * 0.4 + s4.x * 0.6);
    const midZ = (s3.z * 0.4 + s4.z * 0.6);
    expect(nearestFreeSeat(seats, midX, midZ, new Set())).toBe(4);
    expect(nearestFreeSeat(seats, midX, midZ, new Set([4]))).toBe(3);
    expect(nearestFreeSeat(seats, midX, midZ, new Set([3, 4]))).toBe(null);
  });
});

describe('빈자리 빛(글 없이 안내)', () => {
  const s = seats[0];
  it('앉은 자리는 0, 멀리서는 은은하게(idle), 앉기 범위 안은 가장 밝게', () => {
    expect(glowTarget(s, s.x, s.z, true)).toBe(0);
    expect(glowTarget(s, s.x + 100, s.z, false)).toBe(SEAT.idleGlow);
    expect(glowTarget(s, s.x + SEAT.sitRange, s.z, false)).toBe(SEAT.nearGlow);
    expect(glowTarget(s, s.x + SEAT.nearRange, s.z, false)).toBe(SEAT.idleGlow);
  });
  it('다가갈수록 밝아지기만 함', () => {
    let prev = -1;
    for (let d = 10; d >= 0; d -= 0.25) {
      const g = glowTarget(s, s.x + d, s.z, false);
      expect(g).toBeGreaterThanOrEqual(prev);
      prev = g;
    }
  });
  it('빛은 fadeSec(1.5초)에 걸쳐 바뀜, 넘치지 않음', () => {
    expect(stepGlow(0, 1, SEAT.fadeSec / 2)).toBeCloseTo(0.5, 12);
    expect(stepGlow(0.9, 1, 1)).toBe(1);
    expect(stepGlow(1, 0, 0.3)).toBeCloseTo(0.8, 12);
    expect(stepGlow(0.5, 0.5, 1)).toBe(0.5);
    expect(SEAT.fadeSec).toBeGreaterThanOrEqual(1); // 갑작스럽지 않게(결정 008)
  });
});

describe('스냅샷에서 앉은 자리', () => {
  it('sit + 정수 자리만, 나는 빼고. 바닥 앉기(seat null)·서 있음은 자리를 차지하지 않음', () => {
    const people = [
      { id: 1, pose: 'sit', seat: 4 },
      { id: 2, pose: 'sit', seat: null },
      { id: 3, pose: 'stand', seat: null },
      { id: 7, pose: 'sit', seat: 9 },
    ];
    expect([...takenSeats(people, 7)]).toEqual([4]);
    expect([...takenSeats(undefined, 7)]).toEqual([]);
  });
});

// Codex b0bf593 ①: 그네 → 서기 → 바닥 앉기에서 흔들림이 남지 않음(내 몸·다른 사람 모두 swaySeatNext를 씀)
import { swaySeatNext } from './seats.js';
describe('#168 흔들림을 따를 자리', () => {
  const run = (steps) => steps.reduce((prev, [pose, seat, sitAmt]) => swaySeatNext(prev, pose, seat, sitAmt), null);
  it('자리에 앉으면 그 자리', () => {
    expect(swaySeatNext(null, 'sit', 3, 0)).toBe(3);
    expect(swaySeatNext(5, 'sit', 3, 1)).toBe(3);
  });
  it('일어서는 중(앉은 정도 > 0)은 앉았던 자리, 다 일어서면 없음', () => {
    expect(swaySeatNext(3, 'stand', null, 0.4)).toBe(3);
    expect(swaySeatNext(3, 'stand', null, 0)).toBeNull();
  });
  it('그네 → 일어서는 중 → 바닥 앉기: 바닥에서는 흔들림 없음', () => {
    expect(run([['sit', 3, 1], ['stand', null, 0.6], ['sit', null, 0.6]])).toBeNull();
  });
  it('그네 → 다 일어섬 → 바닥 앉기(앉는 중): 없음', () => {
    expect(run([['sit', 3, 1], ['stand', null, 0.5], ['stand', null, 0], ['sit', null, 0.3]])).toBeNull();
  });
  it('바닥 앉기에서 일어서는 중에도 없음', () => {
    expect(run([['sit', null, 1], ['stand', null, 0.5]])).toBeNull();
  });
});

// Codex 386dd09: room.js 호출 경로 그대로(원하는 자세 want·승인된 자리 mySeat → myPose → swaySeatNext)
import { myPose } from './seats.js';
describe('#168 내 자세 → 흔들림 자리(호출 경로)', () => {
  const step = (prev, [want, mySeat, sitAmt]) => {
    const me = myPose(want, mySeat);
    return swaySeatNext(prev, me.pose, me.seat, sitAmt);
  };
  const run = (steps) => steps.reduce(step, null);
  it('myPose: 원하는 자리 없음 = 서기, 승인 전·바닥 = 앉기 + 자리 null, 승인된 자리 = 그 자리', () => {
    expect(myPose(null, null)).toEqual({ pose: 'stand', seat: null });
    expect(myPose(4, null)).toEqual({ pose: 'sit', seat: null });
    expect(myPose(4, 4)).toEqual({ pose: 'sit', seat: 4 });
  });
  it('그네에서 일어나는 도중 바닥(자리 null)에 앉으면 흔들림 자리를 지움', () => {
    const swing = seatLayout().find((s) => s.kind === 'swing').seat;
    const mid = run([[swing, swing, 1], [null, null, 0.6]]);
    expect(mid).toBe(swing); // 일어서는 중에는 줄여 가며 따름
    expect(step(mid, [7, null, 0.5])).toBeNull(); // 앉은 정도가 아직 양수여도 남지 않음
  });
  it('그네에서 일어나는 도중 다른 자리에 앉으면 그 자리', () => {
    const swing = seatLayout().find((s) => s.kind === 'swing').seat;
    expect(run([[swing, swing, 1], [null, null, 0.6], [2, 2, 0.6]])).toBe(2);
  });
});

// Codex cb316f2 지적 1: 경사진 언덕에서도 앉은 사람(내 몸·다른 사람)과 사물의 앉는 면 높이가 같아야 함
describe('#168 경사에서 앉는 높이: 사물 중심의 땅 높이 기준', () => {
  const slope = (x, z) => 0.12 * x - 0.05 * z; // 옆으로 기운 언덕(사물 폭 2 m면 앉는 자리끼리 약 0.1 m 차이)
  it('사물 밑면 = 사물 중심의 땅 높이 − 묻는 깊이', () => {
    for (const o of SEAT_OBJECTS) expect(objectBaseY(o, slope)).toBeCloseTo(slope(o.x, o.z) - SEAT_SINK, 12);
  });
  it.each([0, Math.PI / 3])('몸이 서는 땅(발 높이, 몸 방향 %s) + 올림 = 그 사물 밑면 — 같은 그네·벤치의 자리끼리 같은 높이', (yaw) => {
    const body = (x, z) => footHeight(x, z, slope, yaw);
    for (const st of seats) {
      const o = SEAT_OBJECTS.find((q) => q.id === st.obj);
      expect(body(st.x, st.z) + seatLift(st, body, slope)).toBeCloseTo(objectBaseY(o, slope), 12);
    }
    const [a, b] = seats.filter((s) => s.kind === 'bench' && s.obj === 'deck-bench').slice(0, 3).filter((_, i) => i !== 1);
    expect(body(a.x, a.z)).not.toBeCloseTo(body(b.x, b.z), 3); // 이 경사에선 자리 땅 높이가 실제로 다름(시험이 뜻이 있게)
  });
  it('평평한 땅: 올림 = −묻는 깊이(사물과 같이 조금 내려앉음)', () => {
    const flat = () => 1.5;
    for (const st of seats) expect(seatLift(st, flat, flat)).toBeCloseTo(-SEAT_SINK, 12);
  });
});
