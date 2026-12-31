// Codex dec50e7 ①: 실제 그리기 경로 — r0는 거의 같고 alpha만 다른 태양풍으로 바뀌면 막 모양이 다시 만들어짐(#202부터 태양풍은 선 대신 빛기둥 — 막의 코 위치만 따라감)
import { describe, expect, it } from 'vitest';
import { magnetosphereFor, visRadius } from './space-weather-geo.js';
import { createSpaceWeatherViz } from './space-weather-viz.js';

const MP = 1.6726e-6; // 동압 P(nPa) = MP · n · v²
const f = (bz) => 10.22 + 1.29 * Math.tanh(0.184 * (bz + 8.14)); // Shue 외 1998: r0 = f(Bz) · P^(−1/6.6)

describe('막 다시 만들기·태양풍 빛(실제 경로)', () => {
  // A: 400 km/s, 5 cm⁻³, Bz 0. B: Bz −6이면서 r0가 A와 같도록 밀도를 줄임 → alpha만 다름
  const A = { speedKms: 400, densityCc: 5, bzNt: 0, real: true };
  const pB = MP * 5 * 400 ** 2 * (f(-6) / f(0)) ** 6.6;
  const B = { speedKms: 400, densityCc: pB / (MP * 400 ** 2), bzNt: -6, real: true };
  const mA = magnetosphereFor(A);
  const mB = magnetosphereFor(B);

  it('준비: 두 태양풍의 r0는 0.005 Re 안으로 같고 alpha는 0.01 넘게 다름', () => {
    expect(Math.abs(mA.r0 - mB.r0)).toBeLessThan(0.005);
    expect(Math.abs(mA.alpha - mB.alpha)).toBeGreaterThan(0.01);
  });

  it('alpha만 바뀌어도 막의 꼭짓점이 새 모양으로, 태양풍 빛은 막의 코(visRadius(r0)) 앞에서 끝남', () => {
    const viz = createSpaceWeatherViz({ radius: 1 });
    const frame = (wind) => viz.update(1e6, { sunDisc: [0, 0, 1], wind, level: 1, reduced: true }); // 큰 dt → 바로 목표 값
    frame(A);
    const [shell, beam] = viz.group.children;
    const shellA = Float32Array.from(shell.geometry.getAttribute('position').array);
    expect(viz.stats().drawn.alpha).toBeCloseTo(mA.alpha, 3);
    expect(beam.material.uniforms.uEnd.value).toBeCloseTo(visRadius(mA.r0), 6);
    frame(B);
    expect(viz.stats().drawn.alpha).toBeCloseTo(mB.alpha, 3);
    const changed = (a, b) => a.some((v, i) => Math.abs(v - b[i]) > 1e-4);
    expect(changed(shellA, shell.geometry.getAttribute('position').array)).toBe(true);
  });

  it('#202 잔잔(단계 0)이면 막·태양풍 빛 밝기 0, 활동·폭풍은 0보다 큼(아주 옅게)', () => {
    const viz = createSpaceWeatherViz({ radius: 1 });
    const glow = (level) => {
      viz.update(1e6, { sunDisc: [0, 0, 1], wind: A, level, reduced: true });
      const [shell, beam] = viz.group.children;
      return { shell: shell.material.uniforms.uGlow.value, beam: beam.material.uniforms.uGlow.value };
    };
    expect(glow(0)).toEqual({ shell: 0, beam: 0 });
    for (const level of [1, 2]) {
      const g = glow(level);
      expect(g.shell).toBeGreaterThan(0);
      expect(g.beam).toBeGreaterThan(0);
    }
  });

  it('#202 서서히: 잔잔 → 폭풍으로 바뀌어도 한 프레임(1/60초)에 막 밝기가 거의 안 변함', () => {
    const viz = createSpaceWeatherViz({ radius: 1 });
    viz.update(1e6, { sunDisc: [0, 0, 1], wind: A, level: 0, reduced: true });
    viz.update(1 / 60, { sunDisc: [0, 0, 1], wind: A, level: 2, reduced: true });
    expect(viz.group.children[0].material.uniforms.uGlow.value).toBeLessThan(0.001);
  });

  // Codex c7983a2 ①: 갱신마다 새 속성으로 갈아 끼우면 렌더러가 속성마다 GPU 버퍼를 새로 만들고 이전 것은 남음.
  // 같은 속성 객체(같은 배열)에 값만 바꾸고 needsUpdate(version 증가)면 버퍼는 늘지 않는다
  it('막을 여러 번 다시 만들어도 같은 속성·배열·index를 그대로 쓰고, 새 값은 needsUpdate로 올림', () => {
    const viz = createSpaceWeatherViz({ radius: 1 });
    const frame = (wind) => viz.update(1e6, { sunDisc: [0, 0, 1], wind, level: 1, reduced: true });
    frame(A);
    const shellGeo = viz.group.children[0].geometry;
    const before = {
      position: shellGeo.getAttribute('position'),
      normal: shellGeo.getAttribute('normal'),
      index: shellGeo.getIndex(),
    };
    const arrays = { position: before.position.array, normal: before.normal.array };
    const version = { position: before.position.version, normal: before.normal.version };
    let reshaped = 0;
    for (let k = 0; k < 20; k++) {
      const drawn = viz.stats().drawn;
      frame(k % 2 ? A : B);
      if (viz.stats().drawn.alpha !== drawn.alpha) reshaped++;
    }
    expect(reshaped).toBe(20); // 실제로 매번 다시 만들어짐
    expect(shellGeo.getAttribute('position')).toBe(before.position);
    expect(shellGeo.getAttribute('normal')).toBe(before.normal);
    expect(shellGeo.getIndex()).toBe(before.index);
    expect(shellGeo.getAttribute('position').array).toBe(arrays.position);
    expect(shellGeo.getAttribute('normal').array).toBe(arrays.normal);
    expect(shellGeo.getAttribute('position').version).toBeGreaterThanOrEqual(version.position + 20);
    expect(shellGeo.getAttribute('normal').version).toBeGreaterThanOrEqual(version.normal + 20);
  });
});

describe('fix/perf-b 잔잔하면 빛·막을 그리기 목록에서 뺌(#170)', () => {
  const W = { speedKms: 400, densityCc: 5, bzNt: 0, real: true };
  it('잔잔(단계 0)이면 막·빛기둥 visible=false, 활동이면 true, 다시 잔잔으로 오래 가면 false', () => {
    const viz = createSpaceWeatherViz({ radius: 1 });
    const step = (level, dt) => viz.update(dt, { sunDisc: [0, 0, 1], wind: W, level, reduced: true });
    step(0, 1e6);
    const [shell, beam] = viz.group.children;
    expect(shell.visible).toBe(false);
    expect(beam.visible).toBe(false);
    step(1, 1e6);
    expect(shell.visible).toBe(true);
    expect(beam.visible).toBe(true);
    step(0, 1e6);
    expect(shell.visible).toBe(false);
    expect(beam.visible).toBe(false);
  });
  it('잔잔 → 활동은 서서히: 한 프레임 뒤에는 아직 안 보이고, 몇십 초 뒤 보임', () => {
    const viz = createSpaceWeatherViz({ radius: 1 });
    viz.update(1e6, { sunDisc: [0, 0, 1], wind: W, level: 0, reduced: true });
    viz.update(1 / 60, { sunDisc: [0, 0, 1], wind: W, level: 1, reduced: true });
    expect(viz.group.children[0].visible).toBe(false);
    for (let i = 0; i < 30; i++) viz.update(1, { sunDisc: [0, 0, 1], wind: W, level: 1, reduced: true });
    expect(viz.group.children[0].visible).toBe(true);
  });
});