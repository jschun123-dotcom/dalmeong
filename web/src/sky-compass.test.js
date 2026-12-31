// 천체 나침반(#232 ①): 방위각은 북 0·동 90(지도와 같음), 띠 가운데 = 보는 쪽, 지평선 아래는 흐리게, 기본은 망원일 때만
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { MOON, MOON_SPIN_AXIS_EQ, orbitFor, siteFor, skyAt } from './sky-clock.js';
import { COMPASS, cameraDir, vertOf, cameraYaw, altitudeDeg, azimuthDeg, bandX, compassFrame, compassLayout, compassModeFrom, compassShown, viewAzimuthDeg } from './sky-compass.js';

const DEG = Math.PI / 180;
// 시험 장면: 나침반 북의 기준 축(이 쉼터 달의 자전축)이 -z 쪽으로 30° 높이(북쪽 = -z, 그러면 동쪽 = +x)
const POLE = [0, Math.sin(30 * DEG), -Math.cos(30 * DEG)];
const F = compassFrame(POLE);
const dirAt = (azDeg, altDeg) => {
  const a = azDeg * DEG, h = altDeg * DEG;
  // 북 = -z, 동 = +x
  return [Math.sin(a) * Math.cos(h), Math.sin(h), -Math.cos(a) * Math.cos(h)];
};

describe('방향', () => {
  it('북극을 지평면에 내린 쪽이 북, 북을 보고 오른쪽이 동', () => {
    expect(F.north[2]).toBeCloseTo(-1, 12);
    expect(F.east[0]).toBeCloseTo(1, 12);
    expect(azimuthDeg(dirAt(0, 10), F)).toBeCloseTo(0, 9);
    expect(azimuthDeg(dirAt(90, 10), F)).toBeCloseTo(90, 9);
    expect(azimuthDeg(dirAt(200, -5), F)).toBeCloseTo(200, 9);
    expect(azimuthDeg(dirAt(315, 60), F)).toBeCloseTo(315, 9);
  });
  it('북극이 머리 바로 위면 북쪽을 정할 수 없음(null)', () => {
    expect(compassFrame([0, 1, 0])).toBeNull();
  });
  it('높이: 지평선 위 +, 아래 −', () => {
    expect(altitudeDeg(dirAt(30, 25))).toBeCloseTo(25, 9);
    expect(altitudeDeg(dirAt(30, -12))).toBeCloseTo(-12, 9);
  });
  it('카메라 yaw → 보는 방위: yaw 0(−z 쪽) = 북, yaw −90°(+x 쪽) = 동', () => {
    expect(viewAzimuthDeg(0, F)).toBeCloseTo(0, 9);
    expect(viewAzimuthDeg(-90 * DEG, F)).toBeCloseTo(90, 9);
    expect(viewAzimuthDeg(180 * DEG, F)).toBeCloseTo(180, 9);
  });
});

describe('나침반 북 = 장면 하늘이 도는 축 — 이 쉼터 달의 자전축(연출: 지구 적도 궤도, 결정 018 Q114. 실제 달 자전축은 황도 극 근처라 다름)', () => {
  // 나침반이 쓰는 축(skyAt.spinAxisScene)이 별이 실제로 도는 축과 같아야 동서남북이 하늘과 맞는다.
  const orbit = orbitFor(MOON.realKm / 5);
  const site = siteFor(orbit.distanceKm);
  const t0 = Date.UTC(2026, 10, 24, 6);
  const times = [0, 0.13, 0.4, 0.77].map((u) => t0 + u * orbit.siderealMs);
  const frames = times.map((t) => skyAt(t, orbit, site));
  const rot = (m, v) => m.map((r) => r[0] * v[0] + r[1] * v[1] + r[2] * v[2]);
  const dotv = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  it('축은 장면에서 움직이지 않음(쉼터는 달에 붙어 있음)', () => {
    for (const f of frames) for (let i = 0; i < 3; i++) expect(f.spinAxisScene[i]).toBeCloseTo(frames[0].spinAxisScene[i], 9);
  });
  it('별(고정 적도 방향)은 그 축과의 각을 바꾸지 않고 돈다 — 축 = 하늘이 도는 축', () => {
    for (const star of [[1, 0, 0], [0.3, -0.8, 0.52], [-0.6, 0.1, -0.79]]) {
      const n = Math.hypot(...star);
      const v = star.map((c) => c / n);
      const c0 = dotv(rot(frames[0].eqToScene, v), frames[0].spinAxisScene);
      for (const f of frames) expect(dotv(rot(f.eqToScene, v), f.spinAxisScene)).toBeCloseTo(c0, 9);
      // 실제로 돌기는 함(축이 아닌 별은 장면에서 자리가 바뀜)
      expect(Math.abs(rot(frames[0].eqToScene, v)[0] - rot(frames[2].eqToScene, v)[0])).toBeGreaterThan(1e-3);
    }
  });
  it('축 = 한 곳의 값(MOON_SPIN_AXIS_EQ)을 장면으로 옮긴 것, 북은 지평선 위로 위도만큼', () => {
    const f = frames[0];
    expect(rot(f.eqToScene, MOON_SPIN_AXIS_EQ).every((c, i) => Math.abs(c - f.spinAxisScene[i]) < 1e-12)).toBe(true);
    expect(Math.asin(f.spinAxisScene[1]) / DEG).toBeCloseTo(site.latDeg, 6);
    expect(compassFrame(f.spinAxisScene)).not.toBeNull();
  });
});

describe('3인칭 궤도 보기 중에도 나침반 = 화면 방향 (#239 검토)', () => {
  // 실제 카메라(three.js, 'YXZ')를 같은 각으로 돌려 본 앞쪽의 방위각과 비교
  const camAz = (look, orbit) => {
    const cam = new THREE.PerspectiveCamera();
    cam.rotation.order = 'YXZ';
    cam.rotation.set(look.pitch + orbit.pitch, cameraYaw(look, orbit), 0);
    const f = cam.getWorldDirection(new THREE.Vector3());
    return azimuthDeg([f.x, f.y, f.z], F);
  };
  const angDiff = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
  it.each([
    [{ yaw: 0, pitch: 0.3 }, { yaw: 0, pitch: 0 }, 0],
    [{ yaw: 0, pitch: 0.3 }, { yaw: 90 * DEG, pitch: -0.2 }, 270],
    [{ yaw: -30 * DEG, pitch: 1.2 }, { yaw: -60 * DEG, pitch: 0.1 }, 90],
    [{ yaw: 170 * DEG, pitch: -0.4 }, { yaw: 40 * DEG, pitch: 0 }, 150],
  ])('시선 %o + 궤도 %o → 방위각 %d°(카메라 앞쪽과 같음)', (look, orbit, want) => {
    const az = viewAzimuthDeg(cameraYaw(look, orbit), F);
    expect(angDiff(az, want)).toBeLessThan(1e-6);
    expect(angDiff(az, camAz(look, orbit))).toBeLessThan(1e-6);
  });
});

describe('띠 위 자리', () => {
  it('보는 쪽이 가운데, 오른쪽(동쪽으로 돈 쪽)이 +, 범위 밖은 null, 360°를 넘어도 이어짐', () => {
    expect(bandX(90, 90)).toBe(0);
    expect(bandX(120, 90)).toBeCloseTo(30 / COMPASS.spanDeg, 12);
    expect(bandX(60, 90)).toBeCloseTo(-30 / COMPASS.spanDeg, 12);
    expect(bandX(10, 350)).toBeCloseTo(20 / COMPASS.spanDeg, 12);
    expect(bandX(90 + COMPASS.spanDeg / 2 + 1, 90)).toBeNull();
  });
  it('동서남북 글자·눈금과 천체: 지평선 아래는 below, 띠 밖·방향 없음은 뺌', () => {
    const { ticks, marks } = compassLayout(0, [
      { key: 'sun', label: '해', dir: dirAt(20, 30) },
      { key: 'earth', label: '지구', dir: dirAt(-40, -10) },
      { key: 'mars', label: '화성', dir: dirAt(180, 10) }, // 뒤쪽 — 띠 밖
      { key: 'venus', label: '금성', dir: null },
    ], F);
    expect(ticks.filter((t) => t.major).map((t) => t.label)).toEqual(['북']);
    expect(ticks.length).toBe(Math.floor(COMPASS.spanDeg / COMPASS.tickDeg) + 1);
    expect(marks).toEqual([
      { key: 'sun', label: '해', x: expect.closeTo(20 / COMPASS.spanDeg, 9), below: false, vert: null },
      { key: 'earth', label: '지구', x: expect.closeTo(-40 / COMPASS.spanDeg, 9), below: true, vert: null },
    ]);
  });
});

describe('보이는 때(사람 11/23 #274: 늘이 기본)', () => {
  it('tele: 망원일 때만, always: 늘, off: 안 보임. 모르는 설정 값은 always', () => {
    expect(compassShown('tele', false)).toBe(false);
    expect(compassShown('tele', true)).toBe(true);
    expect(compassShown('always', false)).toBe(true);
    expect(compassShown('off', true)).toBe(false);
    expect(compassModeFrom(undefined)).toBe('always');
    expect(compassModeFrom('tele')).toBe('tele');
    expect(compassModeFrom('x')).toBe('always');
    expect(COMPASS.modes[0]).toBe('always');
  });
});

describe('화면 위·아래 밖 대상 ▲·▼(사람 11/23 #274) — 실제 화면 투영 기준(Codex fd05d8a ③)', () => {
  const R = Math.PI / 180;
  const tanV = Math.tan(18 * R); // 세로 시야 36°
  it('cameraDir: 카메라가 보는 쪽은 (0, 0, −1), 위로 든 시선(pitch)과 돈 시선(yaw)도', () => {
    const f = (yaw, pitch) => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    for (const [yaw, pitch] of [[0, 0], [1, 0.3], [-2, -0.5]]) {
      const v = cameraDir(f(yaw, pitch), yaw, pitch);
      expect(v[0]).toBeCloseTo(0, 12);
      expect(v[1]).toBeCloseTo(0, 12);
      expect(v[2]).toBeCloseTo(-1, 12);
    }
  });
  it('가운데 방위: 높이 차가 반 시야를 넘으면 up·down, 안이면 null', () => {
    expect(vertOf(cameraDir(dirAt(0, 20), 0, 0), tanV)).toBe('up');
    expect(vertOf(cameraDir(dirAt(0, 17), 0, 0), tanV)).toBe(null);
    expect(vertOf(cameraDir(dirAt(0, -20), 0, 0), tanV)).toBe('down');
  });
  it('방위가 다르면 높이 차가 반 시야 안이어도 화면 위로 벗어남(높이 17°, 방위 50° → 투영 tan 0.48 > tan 18°)', () => {
    const v = cameraDir(dirAt(50, 17), 0, 0);
    expect(v[1] / -v[2]).toBeGreaterThan(tanV);
    expect(vertOf(v, tanV)).toBe('up');
  });
  it('compassLayout에 view를 주면 대상마다 vert, 안 주면 null', () => {
    const items = [
      { key: 'sun', label: '해', dir: dirAt(10, 70) },
      { key: 'earth', label: '지구', dir: dirAt(-10, 20) },
      { key: 'mars', label: '화성', dir: dirAt(5, -30) },
    ];
    const view = { yaw: 0, pitch: 20 * R, tanV };
    expect(compassLayout(0, items, F, COMPASS.spanDeg, view).marks.map((m) => m.vert)).toEqual(['up', null, 'down']);
    expect(compassLayout(0, items, F).marks.map((m) => m.vert)).toEqual([null, null, null]);
  });
});
