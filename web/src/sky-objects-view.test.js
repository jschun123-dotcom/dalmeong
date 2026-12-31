// #215 검토 1/2 반영: 납작한 공의 법선(역전치)과 사진 받기 실패 뒤 다시 받기
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createSkyObjects, globeNormalMatrix, targetDirsAt } from './sky-objects-view.js';
import { PHOTO_RETRY, photoFetch } from './sky-objects.js';
import { PLANETS, planetsAt } from './planets.js';

describe('납작한 행성의 법선은 실제 표면에 수직', () => {
  // 공 표면: 장면 위치 P(θ, φ) = R·S·s(θ, φ), s = 단위 구, S = diag(1, q, 1). 법선은 두 접선(∂P/∂θ, ∂P/∂φ)에 수직이어야 함
  const q = PLANETS.saturn.polarKm / PLANETS.saturn.eqKm; // 토성 약 0.90 — 가장 납작함
  const rot = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 1.1, -0.7));
  const S = new THREE.Matrix4().makeScale(1, q, 1);
  const RS = new THREE.Matrix4().makeRotationFromQuaternion(rot).multiply(S);
  const sph = (t, p) => new THREE.Vector3(Math.sin(t) * Math.cos(p), Math.cos(t), Math.sin(t) * Math.sin(p));
  const P = (t, p) => sph(t, p).applyMatrix4(RS);
  const worstDot = (nm) => {
    let worst = 0;
    for (const t of [0.3, 0.8, 1.2, 2.0, 2.7]) for (const p of [0, 1, 2.5, 4, 5.5]) {
      const h = 1e-5;
      const tt = P(t + h, p).sub(P(t - h, p)).normalize();
      const tp = P(t, p + h).sub(P(t, p - h)).normalize();
      const n = sph(t, p).applyMatrix3(nm).normalize(); // 셰이더: normalize(uNormalW * normal), normal = 단위 구의 s
      worst = Math.max(worst, Math.abs(n.dot(tt)), Math.abs(n.dot(tp)));
    }
    return worst;
  };

  it('globeNormalMatrix(역전치)로 옮긴 법선은 어디서나 접선에 수직', () => {
    expect(worstDot(globeNormalMatrix(rot, q))).toBeLessThan(1e-6);
  });
  it('예전 방식 mat3(modelMatrix)는 토성에서 수직이 아님(어긋남이 보이는 크기)', () => {
    expect(worstDot(new THREE.Matrix3().setFromMatrix4(RS))).toBeGreaterThan(0.05);
  });
  it('둥근 공(q = 1)이면 회전만', () => {
    const m = globeNormalMatrix(rot, 1);
    const r = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationFromQuaternion(rot));
    m.elements.forEach((v, i) => expect(v).toBeCloseTo(r.elements[i], 12));
  });
});

describe('사진 받기: 실패하면 잠시 뒤 다시(최대 3번)', () => {
  const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]; // 적도 = 장면(시험용)
  const ms = Date.UTC(2026, 10, 21, 12);
  const observerKm = [6378, 0, 0];
  // #300 ⑪: 안드로메다는 넓게 볼 때도 받아 두므로(맨눈 얼룩) '볼 때만 받음' 시험은 오리온 성운으로
  const m42 = [Math.cos((-5.39111 * Math.PI) / 180) * Math.cos((83.82208 * Math.PI) / 180), Math.cos((-5.39111 * Math.PI) / 180) * Math.sin((83.82208 * Math.PI) / 180), Math.sin((-5.39111 * Math.PI) / 180)];
  const away = [-m42[0], -m42[1], -m42[2]];
  const look = (viewDir, tele = true) => ({ ms, eqToScene: I, observerKm, camPos: new THREE.Vector3(), viewDir, fovDeg: 0.9, heightPx: 1080, tele });
  // 받기 결과를 시험이 정함: script[n]이 'fail'이면 n번째 요청 실패, 'ok'면 성공, 'hang'이면 응답 없음
  const make = (script, extra = {}) => {
    const calls = [];
    const so = createSkyObjects({
      radius: 100, pixelRatio: 1, photos: { m42: { url: 'm42.jpg', fovDeg: [0.59, 0.57] } }, ...extra,
      loadTexture: (url, ok, bad) => {
        const what = script[calls.length] ?? script.at(-1);
        calls.push(url);
        if (what === 'fail') bad();
        else if (what === 'ok') ok({});
      },
    });
    return { so, calls };
  };

  it('첫 요청이 실패해도, 기다린 뒤 다시 보면 사진이 뜸', () => {
    const { so, calls } = make(['fail', 'ok']);
    so.update(0.016, look(m42));
    expect(calls).toEqual(['m42.jpg']);
    expect(so.stats().photos.m42).toBe(false);
    so.update(0.016, look(m42)); // 곧바로는 다시 묻지 않음(서버를 두드리지 않게)
    expect(calls.length).toBe(1);
    so.update(PHOTO_RETRY.waitSec, look(away, false)); // 다른 데를 보다가
    expect(calls.length).toBe(1); // 안 볼 때는 받지 않음
    so.update(0.016, look(m42)); // 다시 망원으로 보면
    expect(calls.length).toBe(2);
    expect(so.stats().photos.m42).toBe(true);
  });

  it('계속 실패하면 최대 3번까지만', () => {
    const { so, calls } = make(['fail']);
    for (let i = 0; i < 10; i++) so.update(PHOTO_RETRY.waitSec + 1, look(m42));
    expect(calls.length).toBe(PHOTO_RETRY.maxTries);
    expect(so.stats().photos.m42).toBe(false);
  });

  it('받는 중(응답 전)에는 다시 묻지 않고, 한 번 받으면 다시 받지 않음', () => {
    const hang = make(['hang']);
    for (let i = 0; i < 5; i++) hang.so.update(60, look(m42));
    expect(hang.calls.length).toBe(1);
    const ok = make(['ok']);
    for (let i = 0; i < 5; i++) ok.so.update(60, look(m42));
    expect(ok.calls.length).toBe(1);
  });

  it('행성 지도도 같음: 실패 뒤 다시 보면 받음', () => {
    const jup = planetsAt(ms, observerKm).jupiter.dirEq;
    const { so, calls } = make(['fail', 'ok'], { photos: {}, planetMaps: { jupiter: 'jupiter.jpg' } });
    so.update(0.016, look(jup));
    expect(calls).toEqual(['jupiter.jpg']);
    expect(so.stats().planetMaps.jupiter).toBe(false);
    so.update(PHOTO_RETRY.waitSec, look(jup));
    expect(calls).toEqual(['jupiter.jpg', 'jupiter.jpg']);
    expect(so.stats().planetMaps.jupiter).toBe(true);
  });

  it('photoFetch: 상태 전이', () => {
    const f = photoFetch({ maxTries: 2, waitSec: 5 });
    expect(f.canAsk()).toBe(true);
    f.start();
    expect(f.canAsk()).toBe(false); // 받는 중
    f.fail();
    expect(f.canAsk()).toBe(false); // 기다리는 중
    f.tick(5);
    expect(f.canAsk()).toBe(true);
    f.start(); f.fail(); f.tick(5);
    expect(f.canAsk()).toBe(false);
    expect(f.state().gaveUp).toBe(true);
  });
  it('#300 ⑪ 안드로메다는 넓게 볼 때도(망원 아님·다른 데를 봐도) 사진을 받아 둠 — 맨눈 얼룩', () => {
    const calls = [];
    const so = createSkyObjects({
      radius: 100, pixelRatio: 1, photos: { m31: { url: 'm31.jpg', fovDeg: [6.03, 3.9] } },
      loadTexture: (url, ok) => { calls.push(url); ok({}); },
    });
    so.update(0.016, look(away, false));
    expect(calls).toEqual(['m31.jpg']);
    expect(so.stats().photos.m31).toBe(true);
  });
});

describe('targetDirsAt — 그 시각의 행성·명소 방향(#232 ⑤ 잠금용)', () => {
  it('그리기(update)가 그 시각에 내는 고를 수 있는 대상 방향과 같음(지평선 아래는 null)', () => {
    const I = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
    const ms = Date.UTC(2026, 10, 22, 3);
    const observerKm = [0, 6378, 0];
    const so = createSkyObjects({ radius: 100, pixelRatio: 1, loadTexture: () => {} });
    so.update(0.016, { ms, eqToScene: I, observerKm, camPos: new THREE.Vector3(), viewDir: [0, 0, -1], fovDeg: 36, heightPx: 1080, tele: false });
    expect(targetDirsAt(ms, I, observerKm)).toEqual(so.targets());
  });
});
