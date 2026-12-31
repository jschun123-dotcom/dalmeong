// 아바타 배율 계약(#10, 사람 확인 11/20): ?avatar=1|0.9|0.8|0.67|0.5, 기본 0.8 — 몸만 작아지고 화면 구도는 그대로.
// ?cam=1.0|1.3|1.6: 3인칭 카메라 거리만 바뀌고 바라보는 점·방향은 그대로.
import { describe, expect, it } from 'vitest';
import { AVATAR_SCALES, DEFAULT_AVATAR_SCALE, SUIT_BASE, parseAvatarScale } from './avatar-scale.js';
import { VIEW, VIEW_BASE, cameraPosition, createViewState, parseCamScale, parseFocus, viewFor } from './view.js';

describe('주소 배율 ?avatar=', () => {
  it('없으면 기본 0.8', () => {
    expect(DEFAULT_AVATAR_SCALE).toBe(0.8);
    expect(parseAvatarScale('')).toBe(0.8);
    expect(parseAvatarScale(undefined)).toBe(0.8);
    expect(parseAvatarScale('?demo')).toBe(0.8);
  });
  it.each([
    ['?avatar=1', 1],
    ['?avatar=0.9', 0.9],
    ['?avatar=0.8', 0.8],
    ['?avatar=0.67', 0.67],
    ['?avatar=0.5', 0.5],
    ['?sea=storm&avatar=0.50', 0.5],
  ])('%s → %f', (search, want) => {
    expect(parseAvatarScale(search)).toBe(want);
  });
  it.each(['?avatar=', '?avatar=0.7', '?avatar=2', '?avatar=abc', '?avatar=-0.8'])('목록 밖 %s → 기본 0.8', (search) => {
    expect(parseAvatarScale(search)).toBe(0.8);
  });
});

// 사람 요청 11/20: ?cam=은 1.0~3.0 아무 숫자(기본 2.0), 바라보는 점은 머리(기본 배율 키 1.392 m) 위 0.6~1 m(기본 0.8, ?focus=)
const CAM_SCALES = [1, 1.25, 2, 2.7, 3];
describe('주소 배율 ?cam=', () => {
  it('없으면 기본 2.0', () => {
    expect(parseCamScale('')).toBe(2);
    expect(parseCamScale(undefined)).toBe(2);
    expect(parseCamScale('?cam=')).toBe(2);
  });
  it.each([
    ['?cam=1.0', 1],
    ['?cam=1.3', 1.3],
    ['?cam=2.45', 2.45],
    ['?cam=3', 3],
    ['?avatar=0.5&cam=1.60', 1.6],
  ])('%s → %f (범위 안 아무 숫자)', (search, want) => {
    expect(parseCamScale(search)).toBe(want);
  });
  it.each([['?cam=0.5', 1], ['?cam=-2', 1], ['?cam=3.01', 3], ['?cam=10', 3]])('범위 밖 %s → 가장자리 %f', (search, want) => {
    expect(parseCamScale(search)).toBe(want);
  });
  it.each(['?cam=x', '?cam=Infinity', '?cam=1.2.3'])('숫자가 아니면 %s → 기본 2.0', (search) => {
    expect(parseCamScale(search)).toBe(2);
  });
  it.each(CAM_SCALES)('cam %f: 거리만 4.2 m × cam, 눈높이·바라보는 점·땅 위 여유는 그대로', (c) => {
    const v = viewFor(c);
    expect(v.distance).toBeCloseTo(4.2 * c, 12);
    expect(v.eyeHeight).toBe(1.55);
    expect(v.targetHeight).toBeCloseTo(1.392 + 0.8, 12);
    expect(v.minAboveGround).toBe(VIEW_BASE.minAboveGround);
  });
});

describe('바라보는 점 ?focus= (머리 위 m)', () => {
  it.each([['', 0.8], ['?focus=0.6', 0.6], ['?focus=1', 1], ['?focus=0.75', 0.75], ['?focus=0.2', 0.6], ['?focus=2', 1], ['?focus=abc', 0.8]])(
    '%s → 머리 위 %f m',
    (search, want) => {
      expect(parseFocus(search)).toBe(want);
      expect(viewFor(2, parseFocus(search)).targetHeight - 1.392).toBeCloseTo(want, 12);
    },
  );
});

/** 주소 → 실제 시점 값(VIEW와 같은 길): 아바타 배율은 시점에 들어가지 않는다 */
const viewFromUrl = (search) => viewFor(parseCamScale(search));

describe('화면 구도는 아바타 배율과 무관', () => {
  const pose = { x: 2, z: -3, ground: 0.4 };
  const looks = [
    { yaw: 0, pitch: 0 },
    { yaw: 0.7, pitch: -0.3 },
    { yaw: -2.1, pitch: 0.1 },
  ];
  const third = createViewState('third');
  const first = createViewState('first');
  const unit = (a, b) => {
    const d = [b.x - a.x, b.y - a.y, b.z - a.z];
    const n = Math.hypot(...d);
    return d.map((c) => c / n);
  };

  it.each(AVATAR_SCALES.flatMap((a) => CAM_SCALES.map((c) => [a, c])))(
    'avatar %f, cam %f: 3인칭 카메라 → 바라보는 점 방향이 기본과 같고, 바라보는 점 높이 = 머리(1.392) + 0.8 m',
    (a, c) => {
      const v = viewFromUrl(`?avatar=${a}&cam=${c}`);
      const base = viewFromUrl('');
      for (const look of looks) {
        const p = { ...pose, ...look };
        const target = { x: p.x, y: p.ground + 1.392 + 0.8, z: p.z };
        // 상태에 3인칭 거리가 있으면(휠 확대, #70) 그 시점 값의 기본 거리로 맞춘다
        const cam = cameraPosition({ ...third, distance: v.distance }, p, undefined, v);
        const cam0 = cameraPosition({ ...third, distance: base.distance }, p, undefined, base);
        const dir = unit(cam, target);
        const dir0 = unit(cam0, target);
        dir.forEach((d, i) => expect(d).toBeCloseTo(dir0[i], 12));
        expect(Math.hypot(cam.x - target.x, cam.y - target.y, cam.z - target.z)).toBeCloseTo(4.2 * c, 12);
      }
    },
  );

  it.each(AVATAR_SCALES)('avatar %f: 1인칭 눈높이는 원래 1.55 m', (a) => {
    const c = cameraPosition(first, { ...pose, yaw: 0, pitch: 0 }, undefined, viewFromUrl(`?avatar=${a}`));
    expect(c.y).toBeCloseTo(pose.ground + 1.55, 12);
  });

  it('기본 VIEW(테스트 환경엔 주소 없음) = cam 2.0(8.4 m)·머리 위 0.8 m', () => {
    expect(VIEW).toEqual({ ...VIEW_BASE, distance: 8.4 });
    expect(VIEW.targetHeight).toBeCloseTo(2.192, 12);
  });
  it('바라보는 점 계산에 쓰는 머리 높이 = 기본 배율 우주복 키', () => {
    expect(SUIT_BASE.height * DEFAULT_AVATAR_SCALE).toBeCloseTo(VIEW_BASE.targetHeight - 0.8, 12);
  });

  it('기본 배율 0.8의 실제 키: 1.392 m', () => {
    expect(SUIT_BASE.height * DEFAULT_AVATAR_SCALE).toBeCloseTo(1.392, 12);
  });
});
