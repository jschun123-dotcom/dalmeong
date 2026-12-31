// 유성·번개 (#207): 수집기가 받아 둔 실제 기록(계약 26절 — GMN 유성 궤적 /images/sky/meteors.json, GOES-19 GLM 번개 표본
// /images/sky/lightning.json)을 화면 시각이 그 기록의 시각을 지날 때 지구 원판 위에 짧게 그린다.
// 사실: 위치(위경도·높이 → 그 시각 지구 자전으로 원판 좌표, 지구 공과 같은 축), 시각, 지구 뒤면 안 보임, 낮 쪽은 안 보임(해가 비추는 면에선
//       달에서 볼 수 없을 만큼 어두움[추론]). 번개는 서반구만(GLM이 덮는 곳), 10분마다 20초 표본이라 실제보다 적다.
// 연출: 화면에 남는 시간(실제 타임랩스처럼 1~2프레임만 깜빡 — 사람 11/23 #281, 빨리 감기 95배면 1초 유성은 0.01초라 한 프레임보다 짧음)·밝기·점 크기,
//       번개 표본 20초를 그 10분 칸에 고르게 폄.
import * as THREE from 'three';
import { EARTH_RADIUS_KM, ecefToEq, eqToDisc } from './sky-clock.js';

const DEG = Math.PI / 180;
const TEN_MIN = 600_000;
export const SKY_EVENTS = {
  meteorsUrl: '/images/sky/meteors.json',
  lightningUrl: '/images/sky/lightning.json',
  refreshMs: 10 * 60_000,
  // 연출: 화면에 남는 프레임 수(사람 11/23 #281 — 예전 0.9초·0.3초 대신 타임랩스처럼 아주 짧게 깜빡). 초가 아니라 프레임이라 fps가 낮아도 한 번은 보임
  meteorFrames: 2,
  flashFrames: 1,
  meteorPoints: 4, // 유성 한 줄 = 시작 → 끝 점 4개(끝으로 갈수록 밝게 — 타며 밝아짐)
  pool: 160, // 동시에 그리는 점 수 상한
  // 사람 11/23(#281): '인위적으로 보임 → 아주 약하게' — 밝기·점 크기를 크게 낮춰 은은하게(위치·시각 등 사실은 그대로). ?tune=1로 세기
  brightness: 0.3, // 밝기 배율 기본값(예전 1)
  sizePx: 1.25, // 예전 2.5
  maxJumpMs: 30 * 60_000, // 화면 시각이 이보다 크게 뛰면(이음매·되감기) 그 사이 기록은 건너뜀(한꺼번에 쏟아지지 않게)
  meteorColor: [1.0, 0.93, 0.78],
  flashColor: [0.78, 0.85, 1.0],
  z: 1.4, // 원판(0.6)·오로라(1) 앞
};

/** 주소 옵션 ?flashk=(0.05~3): 유성·번개 밝기 배율(연출 비교). 범위 밖은 기본값 SKY_EVENTS.brightness */
export function skyEventOptionsFromQuery(search = '') {
  const v = Number(new URLSearchParams(search).get('flashk'));
  return { brightness: Number.isFinite(v) && v >= 0.05 && v <= 3 ? v : SKY_EVENTS.brightness };
}

/** 위도·경도(도)·높이(km) → 지구 고정 벡터(지구 반지름 단위, x 경도 0°, z 북극) */
export function latLonToEcef(latDeg, lonDeg, hKm = 0) {
  const k = 1 + hKm / EARTH_RADIUS_KM, la = latDeg * DEG, lo = lonDeg * DEG;
  return [k * Math.cos(la) * Math.cos(lo), k * Math.cos(la) * Math.sin(lo), k * Math.sin(la)];
}

const okNum = (...xs) => xs.every((x) => typeof x === 'number' && Number.isFinite(x));

/** meteors.json → 시각 순 [{ms, a:[lat,lon,h], b:[lat,lon,h], mag}]. 모양이 이상하면 [] */
export function parseMeteors(body) {
  const f = body?.fields;
  if (!Array.isArray(f) || !Array.isArray(body.meteors)) return [];
  const at = (k) => f.indexOf(k);
  const [it, a0, o0, h0, a1, o1, h1, im] = ['t', 'lat0', 'lon0', 'h0', 'lat1', 'lon1', 'h1', 'mag'].map(at);
  if ([it, a0, o0, h0, a1, o1, h1, im].some((i) => i < 0)) return [];
  return body.meteors
    .map((r) => ({ ms: Date.parse(r?.[it]), a: [r?.[a0], r?.[o0], r?.[h0]], b: [r?.[a1], r?.[o1], r?.[h1]], mag: r?.[im] }))
    .filter((m) => Number.isFinite(m.ms) && okNum(...m.a, ...m.b, m.mag))
    .sort((x, y) => x.ms - y.ms);
}

/** lightning.json → 시각 순 플래시 [{ms, lat, lon}] — 칸의 플래시를 그 10분에 고르게 폄(표본 20초를 펴는 연출) */
export function parseLightning(body) {
  const b = body?.buckets;
  if (!b || typeof b !== 'object' || Array.isArray(b)) return [];
  const out = [];
  for (const [k, list] of Object.entries(b)) {
    const t0 = Date.parse(k);
    if (!Number.isFinite(t0) || !Array.isArray(list)) continue;
    const ok = list.filter((p) => Array.isArray(p) && okNum(p[0], p[1]));
    ok.forEach((p, i) => out.push({ ms: t0 + ((i + 0.5) / ok.length) * TEN_MIN, lat: p[0], lon: p[1] }));
  }
  return out.sort((x, y) => x.ms - y.ms);
}

/** 시각 순 목록에서 from < ms ≤ to 인 것. 시각이 뒤로 가거나 maxJumpMs보다 크게 뛰면 [] */
export function crossed(list, fromMs, toMs, maxJumpMs = SKY_EVENTS.maxJumpMs) {
  if (!(toMs > fromMs) || toMs - fromMs > maxJumpMs) return [];
  let lo = 0, hi = list.length;
  while (lo < hi) { const m = (lo + hi) >> 1; if (list[m].ms <= fromMs) lo = m + 1; else hi = m; }
  const out = [];
  for (let i = lo; i < list.length && list[i].ms <= toMs; i++) out.push(list[i]);
  return out;
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** 그 시각 그 자리가 보이나: 지구 앞쪽(원판 뒤로 가려지지 않음)이고 밤(해가 지평선 아래) */
export function eventView(ecef, ms, basis, sunEq) {
  const eq = ecefToEq(ecef, ms);
  const disc = eqToDisc(eq, basis);
  const hidden = disc[2] < 0 && Math.hypot(disc[0], disc[1]) < 1;
  const night = dot(eq, sunEq) < 0;
  return { visible: !hidden && night, disc };
}

/** 장면 쪽: radius = 지구 원판 반지름(장면 단위). earth.group에 points를 붙인다 */
/**
 * 유성 궤적 점 k개(지구 고정 좌표, 지구 반지름 단위 — latLonToEcef와 같음): 시작·끝 [위도, 경도, 높이 km]를 지구 고정 벡터로 바꾼 뒤 그 사이를 보간.
 * 위경도를 그대로 보간하면 날짜변경선(179.9° → −179.9°)에서 지구 반대편을 가로지름(PR #256 검토).
 * 방향은 구면 보간(slerp)으로 짧은 쪽, 높이는 선형.
 */
export function meteorTrack(a, b, k) {
  const pa = latLonToEcef(a[0], a[1], 0), pb = latLonToEcef(b[0], b[1], 0);
  const la = Math.hypot(...pa), lb = Math.hypot(...pb);
  const ua = pa.map((x) => x / la), ub = pb.map((x) => x / lb);
  const om = Math.acos(Math.min(1, Math.max(-1, ua[0] * ub[0] + ua[1] * ub[1] + ua[2] * ub[2])));
  const out = [];
  for (let i = 0; i < k; i++) {
    const f = k > 1 ? i / (k - 1) : 0;
    const wa = om < 1e-9 ? 1 - f : Math.sin((1 - f) * om) / Math.sin(om);
    const wb = om < 1e-9 ? f : Math.sin(f * om) / Math.sin(om);
    const r = 1 + (a[2] + (b[2] - a[2]) * f) / EARTH_RADIUS_KM; // latLonToEcef와 같은 단위(지구 반지름)
    out.push([0, 1, 2].map((j) => (wa * ua[j] + wb * ub[j]) * r));
  }
  return out;
}

export function createSkyEvents({ radius, options = { brightness: SKY_EVENTS.brightness } }) {
  const n = SKY_EVENTS.pool;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({
    size: SKY_EVENTS.sizePx, sizeAttenuation: false, vertexColors: true, transparent: true,
    blending: THREE.AdditiveBlending, depthWrite: false, depthTest: false,
  });
  const points = new THREE.Points(geo, mat);
  points.renderOrder = 2;
  points.frustumCulled = false;
  points.visible = false;
  const mColor = new THREE.Color().setRGB(...SKY_EVENTS.meteorColor, THREE.SRGBColorSpace);
  const fColor = new THREE.Color().setRGB(...SKY_EVENTS.flashColor, THREE.SRGBColorSpace);
  let meteors = [], flashes = [];
  let live = []; // {age, life, pts:[[지구 고정 벡터, w]], color} — 위치·가림은 매 프레임 지금 시각으로 다시(PR #256 검토 1)
  let lastMs = null;
  const count = { meteors: 0, flashes: 0 };

  async function get(url, parse) {
    try {
      const res = await fetch(url, { cache: 'no-cache' });
      return res.ok ? parse(await res.json()) : [];
    } catch {
      return []; // 계약 26절: 없거나 못 읽으면 그 종류는 그리지 않음
    }
  }
  async function refresh() {
    [meteors, flashes] = await Promise.all([get(SKY_EVENTS.meteorsUrl, parseMeteors), get(SKY_EVENTS.lightningUrl, parseLightning)]);
  }

  function spawnMeteor(m, ms, basis, sunEq) {
    const k = SKY_EVENTS.meteorPoints, pts = [];
    const track = meteorTrack(m.a, m.b, k);
    let any = false;
    for (let i = 0; i < k; i++) {
      const f = i / (k - 1);
      any ||= eventView(track[i], ms, basis, sunEq).visible;
      pts.push([track[i], 0.35 + 0.65 * f]);
    }
    // 점 하나라도 보이면 띄움 — 낮·지구 뒤에 걸친 점은 그리는 프레임마다 점별로 끔(PR #256 세 번째 검토 ①: 가장자리·밤낮 경계의 보이는 부분 유지)
    if (!any) return false;
    live.push({ age: 0, life: SKY_EVENTS.meteorFrames, pts, color: mColor });
    count.meteors++;
    return true;
  }
  function spawnFlash(fl, ms, basis, sunEq) {
    const v = eventView(latLonToEcef(fl.lat, fl.lon, 10), ms, basis, sunEq);
    if (!v.visible) return false;
    live.push({ age: 0, life: SKY_EVENTS.flashFrames, pts: [[latLonToEcef(fl.lat, fl.lon, 10), 1]], color: fColor });
    count.flashes++;
    return true;
  }

  return {
    points,
    async load() {
      await refresh();
      setInterval(refresh, SKY_EVENTS.refreshMs);
    },
    refresh, // 시험용
    /** 매 프레임: ms = 화면 시각, basis = skyAt().discBasisEq, sunEq = 해 방향, dim = 이음매 흐림(0~1) */
    update(dt, { ms, basis, sunEq, dim = 0 }) {
      // 되감기·큰 점프(maxJumpMs 넘음): 바뀌기 전 시각의 유성·번개는 지움(PR #256 검토 2)
      if (lastMs !== null && (ms < lastMs || ms - lastMs > SKY_EVENTS.maxJumpMs)) live = [];
      if (lastMs !== null) {
        for (const m of crossed(meteors, lastMs, ms)) spawnMeteor(m, m.ms, basis, sunEq);
        for (const f of crossed(flashes, lastMs, ms)) spawnFlash(f, f.ms, basis, sunEq);
      }
      lastMs = ms;
      live = live.filter((e) => ++e.age <= e.life); // 나타난 프레임부터 life 프레임 동안
      let used = 0;
      const k = options.brightness * (1 - dim);
      for (const e of live) {
        const env = 1 - (e.age - 1) / e.life; // 첫 프레임이 가장 밝고(1) 다음 프레임은 옅게(유성 2프레임: 1 → 0.5)
        for (const [ecef, w] of e.pts) {
          if (used >= n) break;
          // 지구 자전(화면 시각 배속)을 따라 원판 위 자리를 옮기고, 지구 뒤·낮 쪽으로 넘어가면 그 점은 끔
          const v = eventView(ecef, ms, basis, sunEq);
          if (!v.visible) continue;
          const [x, y] = v.disc;
          pos.set([x * radius, y * radius, SKY_EVENTS.z], used * 3);
          col.set([e.color.r * env * w * k, e.color.g * env * w * k, e.color.b * env * w * k], used * 3);
          used++;
        }
      }
      geo.setDrawRange(0, used);
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
      points.visible = used > 0 && k > 0.001;
    },
    stats: () => ({ meteors: meteors.length, flashes: flashes.length, live: live.length, shown: { ...count } }),
  };
}
