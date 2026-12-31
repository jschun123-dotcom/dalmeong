import { describe, expect, it } from 'vitest';
import { EARTH_FIRST, createEarthFirst, earthFirstLook, hideDiscParts, stepEarthFirst, stepEarthFirstParts } from './earth-first.js';

// #292: 첫 화면에 히마와리 원판 사진이 보였다가 지구 공으로 바뀌지 않게 — 공이 나타나기 시작할 때 처음 보임
describe('첫 화면 지구 (#292)', () => {
  it('공이 나타나기 전에는 지구를 숨김(원판 사진을 먼저 보이지 않음)', () => {
    expect(earthFirstLook({ globeFade: 0, globeFailed: false, waitedSec: 0 })).toBe('wait');
    expect(earthFirstLook({ globeFade: 0, globeFailed: false, waitedSec: EARTH_FIRST.fallbackSec - 0.01 })).toBe('wait');
  });

  it('공이 나타나기 시작하면 공으로(원판은 계속 숨김)', () => {
    expect(earthFirstLook({ globeFade: 0.01, globeFailed: false, waitedSec: 1 })).toBe('globe');
    expect(earthFirstLook({ globeFade: 1, globeFailed: false, waitedSec: 30 })).toBe('globe');
  });

  it('공 바탕을 못 받으면 바로 원판으로(지구가 없는 채로 두지 않음)', () => {
    expect(earthFirstLook({ globeFade: 0, globeFailed: true, waitedSec: 0 })).toBe('disc');
  });

  it('공이 너무 늦으면(fallbackSec) 원판으로', () => {
    expect(earthFirstLook({ globeFade: 0, globeFailed: false, waitedSec: EARTH_FIRST.fallbackSec })).toBe('disc');
  });

  it('공이 나타나기 시작했으면 늦음·실패 표시보다 공이 먼저', () => {
    expect(earthFirstLook({ globeFade: 0.5, globeFailed: true, waitedSec: 99 })).toBe('globe');
  });

  // 검토 1/2: 12초 초과 → 원판 표시 → 공 도착 순서. 프레임 1/60초씩 진행
  it('12초 넘어 원판을 보인 뒤 늦게 도착한 공으로는 바꾸지 않음', () => {
    const st = createEarthFirst();
    st.firstShown = true;
    const dt = 1 / 60;
    let out;
    for (let t = 0; t <= EARTH_FIRST.fallbackSec + 0.5; t += dt) out = stepEarthFirst(st, { dt, globeFade: 0, globeFadedIn: false });
    expect(st.look).toBe('disc');
    expect(out).toMatchObject({ groupVisible: true, hideDisc: false, hideGlobe: true, takeOver: false });
    for (const fade of [0.01, 0.5, 1]) {
      out = stepEarthFirst(st, { dt, globeFade: fade, globeFadedIn: fade >= 1 });
      expect(st.look).toBe('disc');
      expect(out).toMatchObject({ hideDisc: false, hideGlobe: true, takeOver: false });
    }
  });

  it('12초 안에 공이 나타나면 원판은 숨기고 다 나타난 뒤 넘겨받음', () => {
    const st = createEarthFirst();
    st.firstShown = true;
    expect(stepEarthFirst(st, { dt: 1, globeFade: 0, globeFadedIn: false })).toMatchObject({ groupVisible: false });
    expect(stepEarthFirst(st, { dt: 1, globeFade: 0.3, globeFadedIn: false })).toMatchObject({ groupVisible: true, hideDisc: true, hideGlobe: false, takeOver: false });
    expect(stepEarthFirst(st, { dt: 1, globeFade: 1, globeFadedIn: true })).toMatchObject({ hideDisc: true, hideGlobe: false, takeOver: true });
  });

  it('첫 화면 전에는 기다린 시간을 세지 않음', () => {
    const st = createEarthFirst();
    stepEarthFirst(st, { dt: 100, globeFade: 0, globeFadedIn: false });
    expect(st).toMatchObject({ look: 'wait', waited: 0 });
  });

  // 검토 2/2: 공 표시 완료(넘겨받음) → 4d 겹침 판이 늦게 도착하는 순서. main.js stepGlobe가 부르는 stepEarthFirstParts로 프레임마다
  it('공을 넘겨받은 뒤 늦게 붙는 원판 부품(4d 겹침 판)도 다음 프레임에 숨김', () => {
    const globe = { name: 'globe', visible: true };
    const disc = { name: 'disc', visible: true };
    const children = [globe, disc];
    const isDisc = (c) => c !== globe;
    const st = createEarthFirst();
    st.firstShown = true;
    const frame = (fade) => stepEarthFirstParts(st, { dt: 1 / 60, globeFade: fade, globeFadedIn: fade >= 1 }, children, isDisc);
    frame(0.4);
    frame(1); // 공이 다 나타나 넘겨받음
    expect(st.tookOver).toBe(true);
    expect(disc.visible).toBe(false);
    const overlay4d = { name: '4d', visible: true }; // 비동기로 늦게 붙음
    children.push(overlay4d);
    frame(1);
    expect(overlay4d.visible).toBe(false);
    expect(globe.visible).toBe(true); // 공은 그대로
  });

  it('원판 대체(disc) 동안에는 원판 부품을 숨기지 않음', () => {
    const part = { visible: true };
    expect(hideDiscParts([part], () => true, false)).toBe(0);
    expect(part.visible).toBe(true);
  });
});
