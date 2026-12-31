// 밝은 혜성 (#207): 수집기가 하루 한 번 받는 JPL Horizons 위치표(/images/sky/comets.json, 계약 25절)에서 화면 시각의
// 방향을 보간하고, 머리(점)와 해 반대쪽으로 뻗은 꼬리(점 줄)를 별 하늘에 그린다.
// 사실: 위치(적경·적위, 6시간 표를 선형 보간 — 혜성은 하루 몇 도 안쪽이라 6시간 사이 오차는 각분 이하[추론]),
//       꼬리 방향(해 → 혜성 방향 = 이온 꼬리, 원근으로 짧아 보임 포함), 지평선 아래면 안 보임.
// 연출: 보이게 한 밝기(실제 등급은 13~16 — 맨눈에 안 보임)와 꼬리 길이(?cometmag=·?comettail=로 비교, docs/real-vs-staged.md).
//       망원으로 당겼을 때만 보임(넓게 볼 때는 숨김 — 사람 11/23 #281, 실제로도 맨눈엔 안 보이고 망원경으로만).
import * as THREE from 'three';
import { aboveHorizon, toScene } from './sky-objects.js';
import { starBrightness, starPointMaterial, starSizePx } from './stars.js';

const DEG = Math.PI / 180;
export const COMETS = {
  url: '/images/sky/comets.json',
  showMag: 4.5, // 연출: 화면에 보이게 한 머리 밝기(등급) — 실제는 이 값보다 훨씬 어두움
  tailAu: 0.05, // 연출: 꼬리 길이(AU). 실제 이온 꼬리는 0.01~1 AU로 혜성마다 다름[추론]
  tailPoints: 24, // 꼬리를 이루는 점 수(머리 쪽이 밝고 끝으로 갈수록 흐림)
  refreshMs: 60 * 60_000, // 수집기는 하루 한 번 — 1시간마다 새 파일 확인
  fadeSec: 2.0, // 나타나고 사라질 때 천천히(갑작스러운 변화 없이)
  zoomOn: 0.02, // 망원으로 이만큼(scopeMix 0~1) 당기면 나타남, 넓게 볼 때는 숨김(#281, 별자리와 같은 문턱)
  color: [0.78, 0.93, 1.0], // 푸른 흰빛(가스 꼬리)
};

/** 주소 옵션: ?cometmag=(−2~8, 보이게 한 밝기 등급) ?comettail=(0.005~0.5 AU). 범위 밖·숫자 아님은 기본값 */
export function cometOptionsFromQuery(search = '') {
  const q = new URLSearchParams(search);
  const pick = (k, lo, hi, def) => {
    const v = q.has(k) ? Number(q.get(k)) : NaN;
    return Number.isFinite(v) && v >= lo && v <= hi ? v : def;
  };
  return { showMag: pick('cometmag', -2, 8, COMETS.showMag), tailAu: pick('comettail', 0.005, 0.5, COMETS.tailAu) };
}

const parseT = (s) => (typeof s === 'string' ? Date.parse(s) : NaN);
const finite = (...xs) => xs.every(Number.isFinite);
// 하늘에 있을 수 있는 위치만: 적경 0 ≤ ra < 360°, 적위 −90 ≤ dec ≤ 90°. 밖이면 그 행은 버림(PR #255 검토 ②)
const inSky = (ra, dec) => ra >= 0 && ra < 360 && dec >= -90 && dec <= 90;

/** comets.json → [{name, id, mag, rows:[{ms, ra, dec, mag, r, delta}]}]. 이상한 행(숫자 아님·하늘 밖 위치)은 버리고
 * 정상 행이 2개 미만인 혜성은 뺌, 파일이 이상하면 [] */
export function parseComets(body) {
  if (!body || !Array.isArray(body.comets)) return [];
  const out = [];
  for (const c of body.comets) {
    if (!c || typeof c.name !== 'string' || !Array.isArray(c.ephem)) continue;
    const rows = c.ephem
      .map((e) => ({ ms: parseT(e?.t), ra: e?.ra, dec: e?.dec, mag: e?.mag, r: e?.r, delta: e?.delta }))
      .filter((e) => finite(e.ms, e.ra, e.dec, e.mag, e.r, e.delta) && e.r > 0 && e.delta > 0 && inSky(e.ra, e.dec))
      .sort((a, b) => a.ms - b.ms);
    if (rows.length >= 2) out.push({ name: c.name, id: String(c.id ?? c.name), mag: c.mag, rows });
  }
  return out;
}

const raDecToEq = (ra, dec) => [Math.cos(dec * DEG) * Math.cos(ra * DEG), Math.cos(dec * DEG) * Math.sin(ra * DEG), Math.sin(dec * DEG)];

/** 화면 시각 ms의 위치(표 사이 선형 보간, 적경은 0/360 넘어감 처리). 표 밖이면 null(그리지 않음 — 지어내지 않음) */
export function cometAt(comet, ms) {
  const rows = comet.rows;
  if (!(ms >= rows[0].ms && ms <= rows[rows.length - 1].ms)) return null;
  let i = 0;
  while (i < rows.length - 2 && rows[i + 1].ms < ms) i++;
  const a = rows[i], b = rows[i + 1];
  const f = b.ms > a.ms ? (ms - a.ms) / (b.ms - a.ms) : 0;
  let dRa = b.ra - a.ra;
  if (dRa > 180) dRa -= 360;
  if (dRa < -180) dRa += 360;
  const lerp = (x, y) => x + (y - x) * f;
  const ra = (((a.ra + dRa * f) % 360) + 360) % 360;
  const dec = lerp(a.dec, b.dec);
  return { ra, dec, mag: lerp(a.mag, b.mag), r: lerp(a.r, b.r), delta: lerp(a.delta, b.delta), dirEq: raDecToEq(ra, dec) };
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };

/**
 * 화면 시각 ms의 지구–해 거리(AU). 저정밀 공식(USNO 'Approximate Solar Coordinates'):
 * g = 357.529° + 0.98560028°·D(D = J2000부터 날 수), R = 1.00014 − 0.01671 cos g − 0.00014 cos 2g. 1년 동안 0.983~1.017
 */
export function earthSunAu(ms) {
  const D = (ms - Date.UTC(2000, 0, 1, 12)) / 86_400_000;
  const g = ((357.529 + 0.98560028 * D) * Math.PI) / 180;
  return 1.00014 - 0.01671 * Math.cos(g) - 0.00014 * Math.cos(2 * g);
}

/**
 * 꼬리 끝 방향(적도 단위 벡터): 관측자에서 혜성까지 c = Δ·dir, 해까지 s = d·sunEq.
 * 해-혜성 거리 r을 만족하는 d를 풀어(|c − s| = r) 해 → 혜성 방향 h = unit(c − s), 꼬리 끝 = c + L·h.
 * 근이 둘이면 화면 시각의 실제 지구–해 거리 sunAu에 가까운 근(관측자는 지구 근처 — 큰 근만 고르면 틀림, PR #255 검토),
 * 표가 어긋나 풀리지 않으면 sunAu 그대로.
 */
export function tailTipEq(pos, sunEq, tailAu, sunAu = 1) {
  const c = pos.dirEq.map((x) => x * pos.delta);
  const cu = dot(c, sunEq);
  const disc = cu * cu - dot(c, c) + pos.r * pos.r;
  let d = sunAu;
  if (disc >= 0) {
    const roots = [cu + Math.sqrt(disc), cu - Math.sqrt(disc)].filter((x) => x > 0);
    if (roots.length) d = roots.reduce((a, b) => (Math.abs(b - sunAu) < Math.abs(a - sunAu) ? b : a));
  }
  const h = unit([c[0] - d * sunEq[0], c[1] - d * sunEq[1], c[2] - d * sunEq[2]]);
  return unit([c[0] + tailAu * h[0], c[1] + tailAu * h[1], c[2] + tailAu * h[2]]);
}

/** 꼬리 점 n개의 방향(머리 → 끝, 큰 원 위를 고르게)과 밝기 비(머리 1 → 끝 0에 가깝게) */
export function tailSamples(headEq, tipEq, n) {
  const out = [];
  for (let k = 1; k <= n; k++) {
    const f = k / n;
    const v = unit(headEq.map((h, i) => h * (1 - f) + tipEq[i] * f));
    out.push({ eq: v, k: Math.pow(1 - f, 1.5) * 0.55 });
  }
  return out;
}

/** 장면 쪽: radius = 하늘 점을 두는 반지름(행성과 같은 STAR_RADIUS·0.8) */
export function createComets({ radius, pixelRatio, options = COMETS, max = 5 }) {
  const per = 1 + COMETS.tailPoints;
  const n = max * per;
  const pos = new Float32Array(n * 3), col = new Float32Array(n * 3), size = new Float32Array(n);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  const points = new THREE.Points(geo, starPointMaterial(pixelRatio));
  points.frustumCulled = false;
  points.renderOrder = -1;
  const tint = new THREE.Color().setRGB(...COMETS.color, THREE.SRGBColorSpace);
  let comets = [];
  let fade = 0;
  let shown = [];

  // 계약 25절: 파일이 없거나 못 읽으면 혜성을 그리지 않음 → 다음 확인에서 정상이면 다시 그림
  async function refresh() {
    try {
      const res = await fetch(COMETS.url, { cache: 'no-cache' });
      comets = res.ok ? parseComets(await res.json()).slice(0, max) : [];
    } catch {
      comets = [];
    }
  }

  const put = (i, d, b, s) => {
    pos.set([d[0] * radius, d[1] * radius, d[2] * radius], i * 3);
    col.set([tint.r * b, tint.g * b, tint.b * b], i * 3);
    size[i] = s;
  };

  return {
    points,
    async load() {
      await refresh();
      setInterval(refresh, COMETS.refreshMs);
    },
    refresh, // 시험용
    /** 매 프레임: ms = 화면 시각, eqToScene·sunEq = skyAt() 값, dim = 이음매 흐림(0~1), scope = 망원 정도(scopeMix 0 넓게 ~ 1) */
    update(dt, { ms, eqToScene, sunEq, dim = 0, scope = 1 }) {
      col.fill(0);
      size.fill(0);
      shown = [];
      const any = comets.length > 0;
      const want = any && scope >= COMETS.zoomOn ? 1 : 0; // #281: 망원 때만
      fade = !any ? 0 : Math.min(1, Math.max(0, fade + (want ? 1 : -1) * dt / COMETS.fadeSec)); // 나타나고 사라지기 모두 fadeSec초
      const bright = starBrightness(options.showMag) * fade * (1 - dim);
      comets.forEach((c, j) => {
        const p = cometAt(c, ms);
        if (!p) return;
        const head = toScene(eqToScene, p.dirEq);
        if (!aboveHorizon(head)) return;
        shown.push({ id: c.id, mag: +p.mag.toFixed(1) });
        const base = j * per;
        put(base, head, bright, starSizePx(options.showMag));
        tailSamples(p.dirEq, tailTipEq(p, sunEq, options.tailAu, earthSunAu(ms)), COMETS.tailPoints).forEach((t, k) => {
          put(base + 1 + k, toScene(eqToScene, t.eq), bright * t.k, 2.4);
        });
      });
      geo.attributes.position.needsUpdate = true;
      geo.attributes.color.needsUpdate = true;
      geo.attributes.size.needsUpdate = true;
      points.visible = shown.length > 0 && bright > 0.001;
    },
    stats: () => ({ loaded: comets.length, fade: +fade.toFixed(2), shown, showMag: options.showMag, tailAu: options.tailAu }),
  };
}
