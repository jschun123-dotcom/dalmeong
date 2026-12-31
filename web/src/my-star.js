// 내 별 (#241, 결정 018 사람 11/22 오후): 별·은하·성운 중 한 사람 하나(언제든 바꾸기), 선점 없음, "이 별을 고른 사람 N명".
// 내가 붙인 이름은 이 브라우저에만(서버로 보내지 않음), 공식 이름과 구분해서 보여 줌.
// 별 카드 숫자(DOM·three.js와 무관한 순수 계산, 계약 테스트 대상):
//  - 거리 = 1000 / 시차(mas) 파섹 — 시차의 상대 오차가 20 %를 넘으면 '모름'(Hipparcos 1997)
//  - 표면 온도 = 색지수 B−V에서 Ballesteros(2012, EPL 97, 34008) 식 — 어림
//  - 크기(해 = 1) = 광도와 온도에서(슈테판-볼츠만). 광도는 겉보기 등급·거리·복사 보정 BC(Flower 1996, Torres 2010 AJ 140, 1158 표 1 계수)
//    → 어림. 붉은 큰 별은 2배쯤 틀릴 수 있음. 크기 비교 그림은 연출(실제 모양·빛깔이 아니라 지름 비율만)
import { koreanNumber } from './sky-card.js';
import { LANDMARKS } from './sky-objects.js';

const LY_PER_PC = 3.26156;
const T_SUN = 5772; // K (IAU 2015 B3)
const MBOL_SUN = 4.74; // IAU 2015 B2
const DEG = Math.PI / 180;

/** 열쇠: 별 = 'hip:번호', 은하·성운·성단 = 명소 키(m31 등). 행성·해·지구는 고를 수 없음 */
export const starKey = (hip) => `hip:${hip}`;
export const hipOf = (key) => (/^hip:[1-9]\d{0,5}$/.test(key ?? '') ? Number(key.slice(4)) : null);

/**
 * 망원 대상에서 별(HIP)을 뺀 것 — 행성·명소·해·지구 우선 판정용(#295 Codex 54f69be 지적 1).
 * 미리 넣어 둔 '내 별'까지 우선 판정에 들어가면 다른 별을 가운데 둬도 내 별이 잡혀 후보 별을 찾지 않았음
 */
export const nonStarTargets = (targets) => Object.fromEntries(Object.entries(targets).filter(([k]) => hipOf(k) === null));

/**
 * 망원 후보 별 넣기(main.js updateScopeTargets): 해·지구·행성·명소가 가운데 근처면(별 빼고 판정) 그대로, 아니면 findStar()가 찾은
 * 가운데 가장 가까운 별을 targets에 더함 → 그 뒤 nearestTarget이 미리 넣은 내 별과 후보 별 중 가운데에 더 가까운 것을 고름.
 * pickNear = nearestTarget(look, targets), findStar() → { key, dir } | null. targets를 고쳐 돌려줌
 */
export function addScopeStar(targets, pickNear, findStar) {
  if (pickNear(nonStarTargets(targets))) return targets; // 행성·명소가 먼저
  const s = findStar();
  if (s) targets[s.key] = s.dir;
  return targets;
}
const LANDMARK_KEYS = new Set(LANDMARKS.map((l) => l.key));
export const isPickable = (key) => hipOf(key) !== null || LANDMARK_KEYS.has(key);

/** 내가 붙이는 이름: 앞뒤 공백·줄바꿈을 지우고 16자까지. 비면 null */
export const NICK_MAX = 16;
export function cleanNick(s) {
  const t = String(s ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim();
  return t ? Array.from(t).slice(0, NICK_MAX).join('') : null;
}

/** 이 브라우저에 저장한 내 별 { key, nick } — 모양이 틀리면 없는 것으로 */
export const MY_STAR_KEY = 'dalmeong.myStar';
export function readMyStar(raw) {
  try {
    const v = JSON.parse(raw ?? 'null');
    if (!v || !isPickable(v.key)) return null;
    return { key: v.key, nick: cleanNick(v.nick) };
  } catch { return null; }
}
export const writeMyStar = (my) => JSON.stringify({ key: my.key, nick: cleanNick(my.nick) });

/** 별 목록 한 줄(make_my_stars.mjs fields) → 객체. 끝에서 뗀 칸(trimRow)은 null */
export const starRow = ([hip, raDeg, decDeg, vMag, bv = null, plxMas = null, ePlxMas = null, name = null, bayer = null]) => ({ hip, raDeg, decDeg, vMag, bv, plxMas, ePlxMas, name, bayer });

/** 거리(광년). 시차가 없거나 0 이하이거나 상대 오차 20 % 넘으면 null */
export function distanceLy({ plxMas, ePlxMas }) {
  if (!(plxMas > 0) || ePlxMas == null || ePlxMas / plxMas > 0.2) return null;
  return (1000 / plxMas) * LY_PER_PC;
}

/** B−V → 표면 온도(K), Ballesteros 2012. 색지수가 없으면 null */
export const tempFromBv = (bv) => (bv == null ? null : 4600 * (1 / (0.92 * bv + 1.7) + 1 / (0.92 * bv + 0.62)));

/** 복사 보정 BC_V(T), Torres 2010 표 1(Flower 1996 고침) */
export function bolometricCorrection(T) {
  const x = Math.log10(T);
  const poly = (c) => c.reduce((s, a, i) => s + a * x ** i, 0);
  if (x < 3.7) return poly([-0.190537291496456e5, 0.155144866764412e5, -0.421278819301717e4, 0.381476328422343e3]);
  if (x < 3.9) return poly([-0.370510203809015e5, 0.385672629965804e5, -0.150651486316025e5, 0.261724637119416e4, -0.170623810323864e3]);
  return poly([-0.118115450538963e6, 0.137145973583929e6, -0.636233812100225e5, 0.147412923562646e5, -0.170587278406872e4, 0.78873172180499e2]);
}

/** 지름(해 = 1). 거리·온도 중 하나라도 모르면 null */
export function radiusSun(star) {
  const ly = distanceLy(star);
  const T = tempFromBv(star.bv);
  if (ly == null || T == null) return null;
  const absV = star.vMag - 5 * Math.log10(ly / LY_PER_PC / 10);
  const lum = 10 ** ((MBOL_SUN - (absV + bolometricCorrection(T))) / 2.5);
  return (T_SUN / T) ** 2 * Math.sqrt(lum);
}

/** 온도로 본 빛깔 이름(대략, 사람 눈 기준) */
export function colorName(T) {
  if (T == null) return null;
  if (T < 3700) return '붉은빛';
  if (T < 5200) return '주황빛';
  if (T < 6000) return '노란빛';
  if (T < 7500) return '노란 흰빛';
  if (T < 10000) return '흰빛';
  return '푸른 흰빛';
}

/** 온도 → 화면 색(흑체 어림, Tanner Helland 근사) '#rrggbb' */
export function tempColor(T) {
  const t = Math.min(40000, Math.max(1000, T)) / 100;
  const c = (v) => Math.round(Math.min(255, Math.max(0, v)));
  const r = t <= 66 ? 255 : c(329.698727446 * (t - 60) ** -0.1332047592);
  const g = t <= 66 ? c(99.4708025861 * Math.log(t) - 161.1195681661) : c(288.1221695283 * (t - 60) ** -0.0755148492);
  const b = t >= 66 ? 255 : t <= 19 ? 0 : c(138.5177312231 * Math.log(t - 10) - 305.0447927307);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

/** 지금 보는 빛이 출발한 해: 3,000광년 안이면 '약 1,880년'(서기), 기원전이면 '기원전 약 …년', 더 멀면 null(카드는 '…년 전') */
export function departureYear(ly, nowYear) {
  if (ly == null || ly > 3000) return null;
  const y = Math.round(nowYear - ly);
  return y > 0 ? `약 ${y}년` : `기원전 약 ${1 - y}년`;
}

/** 한국에서 흔히 부르는 이름(밝은 별만). 없으면 IAU 이름 그대로 */
export const KOREAN_NAMES = {
  Sirius: '시리우스', Canopus: '카노푸스', Arcturus: '아크투루스', Vega: '베가', Capella: '카펠라', Rigel: '리겔',
  Procyon: '프로키온', Betelgeuse: '베텔게우스', Achernar: '아케르나르', Hadar: '하다르', Altair: '알타이르', Acrux: '아크룩스',
  Aldebaran: '알데바란', Antares: '안타레스', Spica: '스피카', Pollux: '폴룩스', Fomalhaut: '포말하우트', Deneb: '데네브',
  Mimosa: '미모사', Regulus: '레굴루스', Adhara: '아다라', Castor: '카스토르', Gacrux: '가크룩스', Shaula: '샤울라',
  Bellatrix: '벨라트릭스', Elnath: '엘나트', Miaplacidus: '미아플라키두스', Alnilam: '알닐람', Alnitak: '알니타크', Polaris: '북극성(폴라리스)',
  Mintaka: '민타카', Saiph: '사이프', Mizar: '미자르', Dubhe: '두베', Alkaid: '알카이드', Alioth: '알리오스', Denebola: '데네볼라',
};

/**
 * 하늘 보기 목록의 '내 별' 줄(#295, 사람 11/23 23시): 내가 붙인 이름 → 공식 이름(별: 저장해 둔 이름, 명소: 목록 이름) → 'HIP 번호'.
 * my = 내 별 { key, nick } | null, officialOf(key) = 아는 공식 이름 | null. 내 별이 없으면 null(줄 없음)
 */
export function myStarListItem(my, officialOf = () => null) {
  if (!my || !isPickable(my.key)) return null;
  const hip = hipOf(my.key);
  const name = my.nick || officialOf(my.key) || (hip !== null ? `HIP ${hip}` : my.key);
  return { key: my.key, name: `내 별 · ${name}` };
}

/** 별 공식 이름: 한국 이름(IAU 이름) → IAU 이름 → 바이어 기호 → 'HIP 번호' */
export function officialName(star) {
  if (star.name) return KOREAN_NAMES[star.name] ? `${KOREAN_NAMES[star.name]}` : star.name;
  if (star.bayer) return star.bayer;
  return `HIP ${star.hip}`;
}

/**
 * 별 카드 내용(sky-card-ui show와 같은 모양) + 크기 비교 그림용 값.
 * 반환 { key, title, lines, sizeSun, color } — title은 공식 이름, 내 이름은 화면이 덧붙임
 */
export function starCard(star, nowYear) {
  const ly = distanceLy(star);
  const T = tempFromBv(star.bv);
  const R = radiusSun(star);
  const lines = [];
  const sub = [star.name && KOREAN_NAMES[star.name] ? star.name : null, star.bayer, `HIP ${star.hip}`].filter(Boolean);
  lines.push(sub.join(' · '));
  if (ly == null) lines.push('거리: 정확히 모름(시차가 너무 작음)');
  else {
    const dep = departureYear(ly, nowYear);
    lines.push(`거리 약 ${koreanNumber(ly)} 광년 · 지금 보는 빛은 ${dep ? `${dep}에 출발` : `${koreanNumber(ly)}년 전에 출발`}`);
  }
  if (T != null) lines.push(`표면 온도 약 ${koreanNumber(T)} K · ${colorName(T)}`);
  if (R != null) lines.push(`지름 해의 약 ${R < 10 ? R.toFixed(1) : koreanNumber(R)}배(어림)`);
  return { key: starKey(star.hip), title: officialName(star), lines, sizeSun: R, color: T == null ? null : tempColor(T) };
}

/**
 * 관측 사진: CDS hips2fits로 그 자리의 DSS2 컬러를 잘라 받음(받을 때만, 서버 부담 작게 256×256).
 * fovDeg = 사진 한 변의 시야(별은 0.25°, 명소는 각자 사진이 따로 있음)
 */
export function hipsPhotoUrl(raDeg, decDeg, fovDeg = 0.25, px = 256) {
  const q = new URLSearchParams({
    hips: 'CDS/P/DSS2/color', width: String(px), height: String(px), fov: String(fovDeg),
    projection: 'TAN', coordsys: 'icrs', ra: raDeg.toFixed(5), dec: decDeg.toFixed(5), format: 'jpg',
  });
  return `https://alasky.cds.unistra.fr/hips-image-services/hips2fits?${q}`;
}
export const HIPS_PHOTO_CREDIT = '실제 관측 사진 DSS2 컬러(STScI/NASA, 색 입히기 CDS)';

/**
 * #295 두 번째 사진(사람 11/23 22시 'CDS 안 되면 SkyView'): NASA SkyView가 같은 DSS2(빨강 건판, 흑백)를 그 자리에서 잘라 줌.
 * 하늘 전체(일부 건판 미처리), 같은 시야·크기. 응답 약 2초(11/23 확인)
 */
export function skyViewPhotoUrl(raDeg, decDeg, fovDeg = 0.25, px = 256) {
  const q = new URLSearchParams({
    Survey: 'DSS2 Red', Position: `${raDeg.toFixed(5)},${decDeg.toFixed(5)}`, Size: String(fovDeg), Pixels: String(px), Return: 'JPEG',
  });
  return `https://skyview.gsfc.nasa.gov/current/cgi/runquery.pl?${q}`;
}
export const SKYVIEW_PHOTO_CREDIT = '실제 관측 사진 DSS2 빨강(STScI/NASA, NASA SkyView)';
/** 별 카드 사진 후보: CDS(컬러) → SkyView(흑백). 둘 다 안 되면 카드가 PHOTO_FAIL_TEXT */
export const starPhotos = (star) => [
  { url: hipsPhotoUrl(star.raDeg, star.decDeg), credit: HIPS_PHOTO_CREDIT },
  { url: skyViewPhotoUrl(star.raDeg, star.decDeg), credit: SKYVIEW_PHOTO_CREDIT },
];
export const PHOTO_FAIL_TEXT = '사진을 불러오지 못했어요';

/** 적경·적위(도) → 적도 단위 벡터 */
export const eqUnit = (raDeg, decDeg) => [Math.cos(decDeg * DEG) * Math.cos(raDeg * DEG), Math.cos(decDeg * DEG) * Math.sin(raDeg * DEG), Math.sin(decDeg * DEG)];

/** 장면 방향 → 적도 방향. eqToScene은 회전(행 = 장면 축의 적도 방향)이라 거꾸로는 전치 */
export const sceneToEq = (m, v) => [0, 1, 2].map((i) => m[0][i] * v[0] + m[1][i] * v[1] + m[2][i] * v[2]);

/**
 * 망원 가운데에 가장 가까운 별(내 별 후보). 행성·명소가 가운데 근처에 없을 때만 부름(main.js).
 * stars[i].eq = 적도 단위 벡터, toScene(eq) = 장면 방향, view = 시선 단위 벡터. 지평선 아래 별은 뺌.
 * 고르는 범위는 행성·명소(시야의 1/4)보다 좁게(STAR_PICK.frac) — 망원 ×4에서는 별이 많아 가운데 것만
 * viewEq(시선의 적도 방향, sceneToEq)를 주면 #295: 별 41,057개를 매 프레임 장면으로 옮기지 않고 적도에서 먼저 거름
 * (범위 안 몇 개만 장면으로 옮겨 지평선 확인) — 저사양에서 프레임마다 배열 4만 개를 만들지 않게
 */
export const STAR_PICK = { frac: 0.06 };
export function nearestStar(stars, toScene, view, fovDeg, frac = STAR_PICK.frac, viewEq = null) {
  const cosMax = Math.cos(frac * fovDeg * DEG);
  let best = null;
  let bestCos = cosMax;
  for (const s of stars) {
    let c;
    if (viewEq) {
      const e = s.eq;
      c = e[0] * viewEq[0] + e[1] * viewEq[1] + e[2] * viewEq[2];
      if (c <= bestCos) continue;
      if (toScene(e)[1] <= 0) continue;
    } else {
      const d = toScene(s.eq);
      if (d[1] <= 0) continue;
      c = d[0] * view[0] + d[1] * view[1] + d[2] * view[2];
    }
    if (c > bestCos) { bestCos = c; best = s; }
  }
  return best;
}
