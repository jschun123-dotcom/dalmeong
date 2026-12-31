// #90·#187 일식: 기대값은 규칙(원 두 개 겹침 넓이, 해·달 실제 반지름·거리의 원뿔, 하나의 시계 식)과 알려진 천문 사실(적도면 궤도라 춘·추분 무렵만)에서.
import { describe, expect, it } from 'vitest';
import {
  ECLIPSE, KU, KP, RING_DEFAULTS, coveredFraction, ringOptionsFromQuery, moonShadow, nextEclipseMs, ringAt, serverMsForScreen, shadowAt, sunBehindEarth,
} from './eclipse.js';
import { EARTH_RADIUS_KM, MOON, eqToDisc, orbitFor, realEarthDeg, screenTimeMs, siteFor, skyAt } from './sky-clock.js';

const DEG = Math.PI / 180;
const H = 3_600_000;
const fifth = orbitFor(MOON.realKm / 5);
const site = siteFor(fifth.distanceKm);
const discAt = (ms) => skyAt(ms, fifth, site).disc;
const decDeg = (ms) => Math.asin(skyAt(ms, fifth, site).sunEq[2]) / DEG;
const FROM = Date.UTC(2026, 10, 23); // 11/23 — 해 적위 약 −20°
const realDeg = realEarthDeg(skyAt(FROM, fifth, site).distanceToEarthKm);

describe('원 두 개 겹침(해 원판이 가린 비율)', () => {
  it('떨어져 있으면 0, 완전히 안이면 1', () => {
    expect(coveredFraction(10.3, 10, 0.267)).toBe(0);
    expect(coveredFraction(9.7, 10, 0.267)).toBe(1);
  });
  it('같은 크기 두 원이 반지름만큼 떨어지면 (2π/3 − √3/2)/π ≈ 0.391', () => {
    expect(coveredFraction(1, 1, 1)).toBeCloseTo((2 * Math.PI / 3 - Math.sqrt(3) / 2) / Math.PI, 9);
  });
  it('해 중심이 지구 가장자리에 있으면 거의 절반(지구 테두리가 살짝 굽어 절반보다 조금 작음)', () => {
    const f = coveredFraction(10, 10, 0.267);
    expect(f).toBeLessThan(0.5);
    expect(f).toBeGreaterThan(0.49);
  });
  it('멀어질수록 줄어듦(단조)', () => {
    let prev = 1;
    for (let d = 9.7; d <= 10.3; d += 0.01) {
      const f = coveredFraction(d, 10, 0.267);
      expect(f).toBeLessThanOrEqual(prev + 1e-12);
      prev = f;
    }
  });
});

describe('① 해가 지구 뒤로', () => {
  it('해가 지구 바로 뒤면 다 가림, 그려진 반지름(10°)의 절반 북쪽이면 해 자리 (0, 0.5)', () => {
    expect(sunBehindEarth([0, 0, -1], 20, realDeg).cover).toBe(1);
    const a = 5 * DEG;
    const eb = sunBehindEarth([0, Math.sin(a), -Math.cos(a)], 20, realDeg);
    expect(eb.sepDeg).toBeCloseTo(5, 9);
    expect(eb.sunXY[0]).toBeCloseTo(0, 9);
    expect(eb.sunXY[1]).toBeCloseTo(0.5, 9);
  });
  it('11월(해 적위 약 −20°)에는 없음 — 다음 일식은 춘분(2027-03-21) 앞, 그때 해 적위는 작음, 처음 것은 스치는 일식', () => {
    const t = nextEclipseMs('sun', FROM, fifth, { discAt, drawnDeg: 20 });
    expect(t).not.toBeNull();
    expect(t).toBeGreaterThan(Date.UTC(2027, 0, 15));
    expect(t).toBeLessThan(Date.UTC(2027, 2, 21));
    expect(Math.abs(decDeg(t))).toBeLessThan(10 + 0.27 + 2); // 그려진 반지름 + 해 반지름 + 관측자 자리 시차 여유
    const c = sunBehindEarth(discAt(t), 20, realDeg).cover;
    expect(c).toBeGreaterThan(0);
    expect(c).toBeLessThan(1);
  });
  it('깊은 일식(minDepth = 해 지름 넘게)은 해를 다 가리고, 스치는 일식보다 뒤', () => {
    const graze = nextEclipseMs('sun', FROM, fifth, { discAt, drawnDeg: 20 });
    const deep = nextEclipseMs('sun', FROM, fifth, { discAt, drawnDeg: 20, minDepth: 3 });
    expect(deep).toBeGreaterThan(graze);
    expect(sunBehindEarth(discAt(deep), 20, realDeg).cover).toBe(1);
    expect(sunBehindEarth(discAt(deep), 20, realDeg).sepDeg).toBeLessThan(10 + 0.27 - 3 + 0.01);
  });
  it('일식 철 안에서는 해 한 바퀴(약 59시간)마다 다시', () => {
    const t1 = nextEclipseMs('sun', FROM, fifth, { discAt, drawnDeg: 20 });
    const t2 = nextEclipseMs('sun', t1 + 10 * H, fifth, { discAt, drawnDeg: 20 });
    expect(Math.abs((t2 - t1) - fifth.synodicMs)).toBeLessThan(0.5 * H);
  });
  it('실제 크기로 가리면 일식 철이 더 좁음(그려진 20°는 연출) — 첫 일식이 더 늦게', () => {
    const big = nextEclipseMs('sun', FROM, fifth, { discAt, drawnDeg: 20 });
    const real = nextEclipseMs('sun', FROM, fifth, { discAt, drawnDeg: realDeg });
    expect(real).toBeGreaterThan(big);
    expect(Math.abs(decDeg(real))).toBeLessThan(realDeg / 2 + 0.27 + 2);
  });
});

describe('② 붉은 고리', () => {
  it('보이는 범위 = 굴절 최대 1.13°를 그려진 반지름 단위로(실제 반지름 약 4.7° 기준)', () => {
    const eb = sunBehindEarth([0, 0, -1], 20, realDeg);
    expect(ECLIPSE.bendMaxDeg).toBeCloseTo(68 / 60, 9);
    expect(eb.bend).toBeCloseTo(ECLIPSE.bendMaxDeg / (realDeg / 2), 9);
  });
  it('해가 막 숨은 쪽 가장자리만 붉고 반대쪽은 없음, 해가 안 가렸으면 없음', () => {
    const a = 9.8 * DEG; // 동쪽 가장자리 바로 안
    const eb = sunBehindEarth([Math.sin(a), 0, -Math.cos(a)], 20, realDeg);
    expect(ringAt([1, 0], eb)).toBeGreaterThan(0.5);
    expect(ringAt([-1, 0], eb)).toBe(0);
    const out = sunBehindEarth([Math.sin(12 * DEG), 0, -Math.cos(12 * DEG)], 20, realDeg);
    expect(ringAt([1, 0], out)).toBe(0);
  });
  it('해가 깊이(가운데) 숨으면 실제 굴절로는 빛이 못 옴 → 고리 없음', () => {
    const eb = sunBehindEarth([0, 0, -1], 20, realDeg);
    for (const deg of [0, 90, 180, 270]) expect(ringAt([Math.cos(deg * DEG), Math.sin(deg * DEG)], eb)).toBe(0);
  });
});

describe('③ 달 그림자', () => {
  it('원뿔 기울기 = (해 반지름 ∓ 달 반지름) / 1 AU', () => {
    expect(KU).toBeCloseTo((696_000 - 1737.4) / 149_597_870.7, 12);
    expect(KP).toBeCloseTo((696_000 + 1737.4) / 149_597_870.7, 12);
  });
  it('가장 깊은 때: 그림자가 지구에, 지구 중심 거리의 본그림자 ≈ 1,380 km·반그림자 ≈ 2,100 km', () => {
    const t = nextEclipseMs('shadow', FROM, fifth, { discAt, drawnDeg: 20 });
    expect(t).not.toBeNull();
    const sh = moonShadow(t, fifth);
    expect(sh.on).toBe(true);
    const d = fifth.distanceKm;
    expect(sh.umbraKm).toBeCloseTo(MOON.radiusKm - d * KU, -1);
    expect(sh.umbraKm).toBeGreaterThan(1300);
    expect(sh.umbraKm).toBeLessThan(1450);
    expect(sh.penumbraKm).toBeGreaterThan(2050);
    expect(sh.penumbraKm).toBeLessThan(2150);
    // 이때 관측자에게 지구는 거의 꽉 참(해가 우리 뒤)
    expect(skyAt(t, fifth, site).lit).toBeGreaterThan(0.9);
  });
  it('방향(#281 사람 확인 요청): 화면 원판에서 그림자 중심 = 관측자에게서 해 반대 방향(해→달 직선이 지구에 닿는 곳), 낮 쪽 — 깊은 일식은 가운데 가까이, 스치는 일식은 가장자리', () => {
    const at = (minDepth) => {
      const t = nextEclipseMs('shadow', FROM, fifth, { discAt, drawnDeg: 20, minDepth });
      const sh = moonShadow(t, fifth), f = skyAt(t, fifth, site), b = f.discBasisEq;
      const moon = eqToDisc(sh.moon, b), axis = eqToDisc(sh.axis, b);
      // 그림자 축 = 해 반대 방향, 지구 공의 낮·밤(셰이더 uSun = f.disc)과 같은 해
      for (let i = 0; i < 3; i++) expect(axis[i]).toBeCloseTo(-f.disc[i], 9);
      // 축이 지구 공(반지름 1)에 처음 닿는 점 = 그림자 중심
      const bq = moon[0] * axis[0] + moon[1] * axis[1] + moon[2] * axis[2];
      const cq = moon[0] ** 2 + moon[1] ** 2 + moon[2] ** 2 - 1;
      const tt = -bq - Math.sqrt(bq * bq - cq);
      const c = moon.map((m, i) => m + tt * axis[i]);
      expect(shadowAt(c, { ...sh, moon, axis })).toBe(1); // 본그림자
      expect(c[2]).toBeGreaterThan(0); // 관측자 쪽 반구(보이는 면)
      expect(c[0] * f.disc[0] + c[1] * f.disc[1] + c[2] * f.disc[2]).toBeGreaterThan(0); // 낮 쪽
      // 관측자(달, 원판 좌표 moon)에서 본 그림자 방향 = 해 반대 방향(같은 직선 위)
      const v = c.map((x, i) => x - moon[i]), n = Math.hypot(...v);
      for (let i = 0; i < 3; i++) expect(v[i] / n).toBeCloseTo(-f.disc[i], 9);
      return Math.hypot(c[0], c[1]); // 원판 가운데에서 떨어진 정도(지구 반지름 단위)
    };
    const deep = at(1.2), graze = at(0.45); // 깊이 = 1 + 반그림자 − 축과 지구 중심 거리 → 0.45면 축이 지구에 막 닿는 정도
    expect(deep).toBeLessThan(0.5);
    expect(graze).toBeGreaterThan(deep);
  });
  it('움직이는 방향(Codex 4ae3548 지적 2): 일식 전후 그림자 중심이 달의 공전 방향(서→동)으로 지구 위를 지나감, 땅 기준으로도 서→동', () => {
    // 기대값은 기하 규칙에서: 달은 지구 적도면에서 북극 쪽에서 볼 때 시계 반대 방향(순행) → 공전 속도 방향 = ẑ × (달 방향).
    // 해 방향은 몇십 분 동안 거의 그대로라 그림자 중심은 달이 축에 수직으로 옮긴 만큼 같은 쪽으로 옮김.
    // 그 점의 동쪽 = ẑ × (점). 땅도 동쪽으로 돌지만(항성일 86,164초) 1/5 거리 달은 초속 약 2.3 km로 지표(적도 초속 0.47 km)보다 빨라 땅 기준으로도 동쪽.
    const sub = (a, b) => a.map((x, i) => x - b[i]);
    const dotv = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const zx = (a) => [-a[1], a[0], 0]; // ẑ × a
    const unit = (a) => { const n = Math.hypot(...a); return a.map((x) => x / n); };
    const hitAt = (ms) => {
      const sh = moonShadow(ms, fifth);
      const b = dotv(sh.moon, sh.axis), c = dotv(sh.moon, sh.moon) - 1;
      if (b * b - c < 0) return null; // 축이 지구에 안 닿음
      const tt = -b - Math.sqrt(b * b - c);
      return { sh, p: sh.moon.map((m, i) => m + tt * sh.axis[i]) };
    };
    const t0 = nextEclipseMs('shadow', FROM, fifth, { discAt, drawnDeg: 20, minDepth: 1.2 });
    const STEP = 10 * 60_000;
    const pts = [-2, -1, 0, 1, 2].map((k) => hitAt(t0 + k * STEP));
    for (const q of pts) expect(q).not.toBeNull(); // 앞뒤 20분 모두 축이 지구에 닿는 깊은 일식
    const omega = (2 * Math.PI) / 86_164_090.5; // 지구 자전(라디안/ms)
    for (let k = 0; k < pts.length - 1; k++) {
      const a = pts[k], b = pts[k + 1];
      const d = sub(b.p, a.p);
      // ① 달 공전 방향(순행)과 같은 쪽
      const vMoon = unit(zx(a.sh.moon));
      expect(dotv(d, vMoon)).toBeGreaterThan(0);
      // ② 달이 축에 수직으로 옮긴 방향과 거의 같음(해 방향이 거의 그대로)
      const dm = sub(b.sh.moon, a.sh.moon);
      const perp = sub(dm, a.sh.axis.map((x) => x * dotv(dm, a.sh.axis)));
      expect(dotv(unit(d), unit(perp))).toBeGreaterThan(0.9);
      // ③ 그 점의 동쪽으로(서→동), 땅이 도는 것보다 빨리
      const east = unit(zx(a.p));
      const eastPerMs = dotv(d, east) / STEP; // 지구 반지름/ms
      const groundPerMs = omega * Math.hypot(a.p[0], a.p[1]); // 그 위도의 지표 속도
      expect(eastPerMs).toBeGreaterThan(groundPerMs);
    }
  });
  it('11월엔 그림자가 지구를 비껴감', () => {
    for (let k = 0; k < 60; k++) expect(moonShadow(FROM + k * H, fifth).on).toBe(false);
  });
  it('축 위의 지구 표면은 본그림자(1), 반그림자 밖은 0, 해 쪽(달 앞)은 0', () => {
    const t = nextEclipseMs('shadow', FROM, fifth, { discAt, drawnDeg: 20, minDepth: 1 });
    const sh = moonShadow(t, fifth);
    expect(sh.missR).toBeLessThan(1); // 축이 지구에 닿음
    // 축이 지구 표면과 만나는 점(가까운 쪽)
    const b = sh.moon[0] * sh.axis[0] + sh.moon[1] * sh.axis[1] + sh.moon[2] * sh.axis[2];
    const c = sh.moon[0] ** 2 + sh.moon[1] ** 2 + sh.moon[2] ** 2 - 1;
    const tt = -b - Math.sqrt(b * b - c);
    const hit = [0, 1, 2].map((i) => sh.moon[i] + tt * sh.axis[i]);
    expect(Math.hypot(...hit)).toBeCloseTo(1, 9);
    expect(shadowAt(hit, sh)).toBe(1);
    // 반그림자 띠 가운데(본그림자 끝과 반그림자 끝의 중간): 0과 1 사이 — 축에 수직인 방향으로 옮긴 점
    const tHit = (hit[0] - sh.moon[0]) * sh.axis[0] + (hit[1] - sh.moon[1]) * sh.axis[1] + (hit[2] - sh.moon[2]) * sh.axis[2];
    const ru = sh.rm - tHit * KU;
    const rp = sh.rm + tHit * KP;
    expect(ru).toBeLessThan(rp);
    const side = [sh.axis[1], -sh.axis[0], 0].map((c, _, a) => c / Math.hypot(...a));
    const mid = [0, 1, 2].map((i) => hit[i] + side[i] * (ru + rp) / 2);
    const k = shadowAt(mid, sh);
    expect(k).toBeGreaterThan(0.2);
    expect(k).toBeLessThan(0.8);
    const far = [-hit[0], -hit[1], -hit[2]];
    expect(shadowAt(far, sh)).toBe(0);
    const front = [0, 1, 2].map((i) => sh.moon[i] - 2 * sh.axis[i]);
    expect(shadowAt(front, sh)).toBe(0);
    expect(EARTH_RADIUS_KM).toBe(6371);
  });
});

describe('진행 중인 일식에서 찾기(Codex a2ca919 ①): 과거 시각을 돌려주지 않음', () => {
  const M = 60_000;
  const opts = { discAt, drawnDeg: 20, minDepth: 1 };
  const t0 = nextEclipseMs('shadow', FROM, fifth, opts);
  it('가장 깊은 때 전이면 그 때(fromMs 이상)', () => {
    const t = nextEclipseMs('shadow', t0 - 20 * M, fifth, opts);
    expect(t).toBeGreaterThanOrEqual(t0 - 20 * M);
    expect(Math.abs(t - t0)).toBeLessThanOrEqual(M);
  });
  it('가장 깊은 때가 지났으면 다음 일식(fromMs보다 뒤, 몇 시간 이상 떨어짐)', () => {
    for (const after of [2, 20]) {
      const from = t0 + after * M;
      const t = nextEclipseMs('shadow', from, fifth, opts);
      expect(t).toBeGreaterThanOrEqual(from);
      expect(t - t0).toBeGreaterThan(6 * H);
    }
  });
  it('해가 지구 뒤로(sun)도 같음', () => {
    const s0 = nextEclipseMs('sun', FROM, fifth, { discAt, drawnDeg: 20, minDepth: 3 });
    const t = nextEclipseMs('sun', s0 + 5 * M, fifth, { discAt, drawnDeg: 20, minDepth: 3 });
    expect(t).toBeGreaterThanOrEqual(s0 + 5 * M);
  });
});

describe('시연용 화면 옮기기', () => {
  it('그 서버 시각의 화면 시각 = 일식 − 20초×배율, 바퀴 처음 1/배율 안', () => {
    const target = Date.UTC(2027, 2, 10, 5, 17);
    for (const speed of [95, 190]) {
      const x = serverMsForScreen(target, fifth, speed, 20);
      expect(screenTimeMs(x, fifth, speed)).toBeCloseTo(target - 20_000 * speed, -1);
      const lap = fifth.synodicMs / (speed - 1);
      expect(((x % lap) + lap) % lap / lap).toBeLessThan(1 / speed + 1e-9);
    }
  });
});

describe('고리 두께·밝기 주소 옵션(Codex e76e684 ②, 사람이 고를 값)', () => {
  it('없으면 추천값(폭 0.025·밝기 1.6)', () => {
    expect(RING_DEFAULTS).toEqual({ width: 0.025, gain: 1.6 });
    expect(ringOptionsFromQuery('')).toEqual(RING_DEFAULTS);
  });
  it('범위 안이면 그 값, 밖이거나 숫자가 아니면 기본값', () => {
    expect(ringOptionsFromQuery('?ringWidth=0.01&ringGain=3')).toEqual({ width: 0.01, gain: 3 });
    expect(ringOptionsFromQuery('?ringWidth=0.5&ringGain=x')).toEqual(RING_DEFAULTS);
    expect(ringOptionsFromQuery('?ringWidth=0.003&ringGain=5')).toEqual({ width: 0.003, gain: 5 });
    expect(ringOptionsFromQuery('?ringWidth=&ringGain=0.1')).toEqual(RING_DEFAULTS);
  });
});
