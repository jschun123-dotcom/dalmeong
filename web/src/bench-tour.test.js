// 측정 투어(#170 ③): 켜는 주소, 구간 구성(사람 요청: 해 보기·우주 날씨 세 단계·다른 사람 14/0·놀기), 5분 안, 표 묶음.
import { describe, expect, it } from 'vitest';
import { TOUR, TOUR_CROWD, TOUR_QUALITIES, envLine, startTour, tourFromQuery, tourMarkdown, tourPlan, tourRows, tourSegments } from './bench-tour.js';
import { resetTourLook, resetTourMotion } from './bench-tour-state.js';
import { createMotionState, stepMotion } from './motion.js';
import { createViewState, wheelView } from './view.js';
import { createLookState } from './look.js';
import { createOrbit } from './orbit-look.js';
import { createSpaceWeatherViz } from './space-weather-viz.js';
import { windFor } from './space-weather-geo.js';
import { createMoodState, moodLevel } from './sea-mood.js';

const total = (mode) => tourPlan(mode).at(-1).end;

describe('측정 투어', () => {
  it('주소: ?bench=tour 전체, ?bench=tour-quick 빠른, 그 밖은 끔(?bench=1은 기존 측정 모드)', () => {
    expect(tourFromQuery('?bench=tour')).toBe('full');
    expect(tourFromQuery('?bench=tour-quick')).toBe('quick');
    expect(tourFromQuery('?bench=1')).toBe(null);
    expect(tourFromQuery('')).toBe(null);
  });
  it('전체 투어는 5분 안, 빠른 투어는 2분 안팎', () => {
    expect(total('full')).toBeLessThanOrEqual(300);
    expect(total('quick')).toBeLessThanOrEqual(150);
  });
  it('전체: 높음(ultra)도 잼 — 중간과 같은 투어 안, 망원·걷기·해 망원·놀기·다른 사람 0명 포함(#281)', () => {
    const s = tourSegments('full');
    expect(TOUR_QUALITIES).toEqual(['b', 'full', 'ultra']);
    for (const action of ['walk', 'earthTele', 'sunTele', 'play']) expect(s.some((x) => x.quality === 'ultra' && x.action === action)).toBe(true);
    expect(s.findIndex((x) => x.quality === 'ultra')).toBeGreaterThan(s.findLastIndex((x) => x.quality === 'full'));
  });
  it('전체: 화질 낮음(b)·중간(full)·높음(ultra) × 우주 날씨 잔잔·활동·폭풍 모두, 3인칭·1인칭 모두', () => {
    const s = tourSegments('full');
    for (const q of TOUR_QUALITIES) for (const sea of ['calm', 'active', 'storm']) {
      expect(s.some((x) => x.quality === q && x.sea === sea && x.view === 'third')).toBe(true);
      expect(s.some((x) => x.quality === q && x.sea === sea && x.view === 'first')).toBe(true);
    }
  });
  it('사람이 고른 구간이 빠른·전체 모두에 있음: 가만히·걷기·360°·바다·하늘·땅·해 넓게·해 망원·지구 망원·놀기, 1인칭 걷기·돌기·망원', () => {
    for (const mode of ['quick', 'full']) {
      const s = tourSegments(mode);
      for (const a of ['still', 'walk', 'look360', 'sea', 'sky', 'ground', 'sunWide', 'sunTele', 'earthTele', 'play']) {
        expect(s.some((x) => x.action === a && x.view === 'third'), `${mode} ${a}`).toBe(true);
      }
      for (const a of ['walk', 'look360', 'earthTele']) expect(s.some((x) => x.action === a && x.view === 'first'), `${mode} 1인칭 ${a}`).toBe(true);
    }
  });
  it('다른 사람: 기본 14명(방 정원 15), 0명 비교 구간이 화질마다 하나', () => {
    expect(TOUR_CROWD).toBe(14);
    const s = tourSegments('full');
    for (const q of TOUR_QUALITIES) expect(s.filter((x) => x.quality === q && x.crowd === 0)).toHaveLength(1);
    expect(s.filter((x) => x.crowd !== 0).every((x) => x.crowd === 14)).toBe(true);
  });
  it('화질이 바뀌는 곳에만 재지 않는 바꿈 구간(switchSec), 구간마다 settle 뒤 측정', () => {
    const p = tourPlan('full');
    expect(p.filter((x) => x.kind === 'switch')).toHaveLength(TOUR_QUALITIES.length - 1);
    const segs = p.filter((x) => x.kind === 'seg');
    expect(segs.every((x) => Math.abs(x.measureFrom - x.start - TOUR.settleSec) < 1e-9)).toBe(true);
  });
  it('표: 화질별로 묶고 그 안에서 잔잔 → 활동 → 폭풍, 3인칭 먼저. 환경 한 줄이 맨 앞', () => {
    const mk = (quality, sea, view, label) => ({ step: { kind: 'seg', seg: { quality, sea, view, crowd: 14, label } }, work: [10, 12], intervals: [20, 20, 25] });
    const rows = tourRows([
      mk('b', 'storm', 'third', 'S'), mk('b', 'calm', 'first', 'C1'), mk('b', 'calm', 'third', 'C3'), mk('full', 'active', 'third', 'A'),
      { step: { kind: 'warm' }, work: [1], intervals: [1] },
    ]);
    expect(rows).toHaveLength(4);
    expect(rows[2].fps).toBe(50); // 간격 중앙 20 ms
    const md = tourMarkdown(rows, { size: '1536×730', dpr: 1, cap: 30, charging: true, gpu: 'Intel', memMB: 300, hudShadow: 'outline' });
    expect(md.indexOf('화면 1536×730')).toBeGreaterThan(-1);
    expect(md.indexOf('#### 화질 낮음 (b)')).toBeGreaterThan(-1);
    expect(md.indexOf('#### 화질 낮음 (b)')).toBeLessThan(md.indexOf('#### 화질 중간 (full)'));
    const b = md.slice(md.indexOf('#### 화질 낮음 (b)'), md.indexOf('#### 화질 중간 (full)'));
    expect(b.indexOf('| C3 |')).toBeLessThan(b.indexOf('| C1 |'));
    expect(b.indexOf('| C1 |')).toBeLessThan(b.indexOf('| S |'));
  });
  it('환경 한 줄: 충전 여부·메모리 모름도 적음', () => {
    expect(envLine({ charging: false, memMB: NaN })).toContain('배터리');
    expect(envLine({})).toContain('충전 모름');
    expect(envLine({})).toContain('JS 메모리 모름');
  });
  it('startTour: 구간마다 setup, 매 프레임 act, 끝나면 상한 되돌리고 결과', () => {
    let t = 0;
    let cap = 30;
    const loop = { stats: () => ({ cap }), setCap: (c) => { cap = c; } };
    const setups = [];
    let acts = 0;
    let out = null;
    const cfg = { warmSec: 0.1, switchSec: 0.1, settleSec: 0.05, measureSec: 0.1 };
    const run = startTour({ mode: 'quick', cfg, loop, gl: { readPixels() {}, RGBA: 0, UNSIGNED_BYTE: 0 }, now: () => t, setup: (s) => setups.push(s), act: () => { acts++; }, onDone: (r) => { out = r; } });
    expect(cap).toBe(60);
    const draw = run.wrap(() => {});
    while (!run.done && t < 60_000) { draw(1 / 60, 0); t += 16; }
    expect(run.done).toBe(true);
    expect(cap).toBe(30);
    expect(setups.length).toBe(tourSegments('quick').length);
    expect(acts).toBeGreaterThan(0);
    expect(out.rows).toHaveLength(tourSegments('quick').length);
  });

  it('전체 투어를 반복해도 a·b 각 구간은 같은 위치·정지·시점에서 시작하고 걷기·점프 뒤에도 복원', () => {
    const walk = createMotionState(7, -3, 2);
    const view = createViewState('first');
    const pressed = new Set(['KeyW']);
    const look = createLookState();
    const orbit = createOrbit();
    const initialLook = { yaw: 0.2, pitch: 0.1, fov: 36 };
    const groundAt = () => 2;
    const starts = [];
    let moved = false;
    let jumped = false;
    for (let repeat = 0; repeat < 2; repeat++) {
      let t = 0;
      let cap = 30;
      const run = startTour({
        mode: 'full', cfg: { warmSec: 0, switchSec: 0.1, settleSec: 0.05, measureSec: 0.2 },
        loop: { stats: () => ({ cap }), setCap: (c) => { cap = c; } },
        gl: { readPixels() {} }, now: () => t,
        setup: (seg) => {
          resetTourLook(look, orbit, initialLook);
          resetTourMotion({ walk, view, pressed }, { yaw: initialLook.yaw, mode: seg.view }, groundAt);
          expect(walk).toEqual({ x: 0, y: 2, z: 0, vx: 0, vy: 0, vz: 0, grounded: true, airTime: 0 });
          expect(pressed.size).toBe(0);
          expect(view).toEqual(createViewState(seg.view));
          expect(look).toMatchObject({ ...initialLook, targetYaw: 0.2, targetPitch: 0.1, targetFov: 36, velYaw: 0, velPitch: 0 });
          expect(orbit).toEqual(createOrbit());
          starts.push({ repeat, quality: seg.quality, pos: { ...walk } });
        },
        act: (seg, sec, dt) => {
          if (seg.action === 'walk' || seg.action === 'play') {
            pressed.add('KeyW');
            stepMotion(walk, { forward: 1, jump: seg.action === 'play' && sec < 0.02 }, look.yaw, dt, { groundAt });
            moved ||= Math.hypot(walk.x, walk.z) > 0;
            jumped ||= !walk.grounded;
          }
          if (seg.action === 'play') {
            wheelView(view, -8000, 8000);
            Object.assign(look, { yaw: 2, pitch: 1, fov: 1, velYaw: 3 });
            Object.assign(orbit, { yaw: 1, active: true });
          }
        },
      });
      const draw = run.wrap(() => {});
      while (!run.done && t < 60_000) { draw(0.016, t / 1000); t += 16; }
      expect(run.done).toBe(true);
      expect(cap).toBe(30);
    }
    expect(moved).toBe(true);
    expect(jumped).toBe(true);
    for (const repeat of [0, 1]) for (const quality of TOUR_QUALITIES) {
      expect(starts.filter((s) => s.repeat === repeat && s.quality === quality).length).toBeGreaterThan(0);
    }
  });

  it('투어의 첫 측정 전 잔잔·활동·폭풍·잔잔으로 바뀐 실제 단계·태양풍·빛·막 가시성 적용', () => {
    const viz = createSpaceWeatherViz({ radius: 1 });
    const mood = createMoodState();
    mood.setStepSec(0.3);
    // 이전 폭풍이 남은 상태에서 시작. dt=0에도 즉시 적용되어야 함.
    viz.update(1, { sunDisc: [0, 0, 1], wind: windFor(null, 'storm', false), level: 2, immediate: true });
    for (const sea of ['calm', 'active', 'storm', 'calm']) {
      mood.setTarget(sea);
      mood.step(1);
      const wind = windFor(null, sea, false);
      viz.update(0, { sunDisc: [0, 0, 1], wind, level: mood.level, immediate: true });
      expect(viz.stats()).toMatchObject({ level: moodLevel(sea), speedKms: wind.speedKms, densityCc: wind.densityCc, bzNt: wind.bzNt });
      expect(viz.group.visible).toBe(true);
      const [shell, beam] = viz.group.children;
      for (const mesh of [shell, beam]) {
        expect(mesh.visible).toBe(sea !== 'calm');
        if (sea === 'calm') expect(mesh.material.uniforms.uGlow.value).toBe(0);
        else expect(mesh.material.uniforms.uGlow.value).toBeGreaterThan(0);
      }
    }
    // 투어 종료 뒤 옵션을 빼면 일반 화면의 느린 전환으로 돌아감.
    viz.update(1 / 60, { sunDisc: [0, 0, 1], wind: windFor(null, 'storm', false), level: 2 });
    expect(viz.stats().level).toBeLessThan(0.01);
  });
});

describe('측정 투어 화질(사람 11/23 #274: a 대신 원본)', () => {
  it('낮음(b)·중간(full, 예전 원본)·높음(ultra, #281)을 재고 측정용 a는 재지 않음', () => {
    expect(TOUR_QUALITIES).toEqual(['b', 'full', 'ultra']);
    expect(tourSegments('full').some((x) => x.quality === 'a')).toBe(false);
  });
});
