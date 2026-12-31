// 접는 정보 카드 (#232, 결정 018 11/22): 망원으로 행성·명소를 고르면(잠금 또는 가운데 표시) 작은 탭 — 이름 한 줄,
// 펴면 사진·거리. 앞으로 '내 별'(#241) 카드도 같은 틀(title·photo·lines). 여기는 순수 계산(계약 테스트 대상), DOM은 sky-card-ui.js.
import { AU_KM, PLANET_KEYS, eqToRaDec } from './planets.js';
import { LANDMARKS } from './sky-objects.js';

const LIGHT_SEC_PER_AU = 499.004784; // 빛이 1 AU를 가는 시간(초, IAU)
const LY_PER_KPC = 3261.56;

/**
 * 명소까지 거리(광년)와 출처 — 1차 자료에서 확인(11/22). NASA 값은 둥근 수, 마젤란은하는 논문의 kpc를 광년으로 바꿈
 */
export const LANDMARK_DISTANCE = {
  m31: { ly: 2_500_000, src: 'https://science.nasa.gov/mission/hubble/science/explore-the-night-sky/hubble-messier-catalog/messier-31/' },
  m42: { ly: 1_500, src: 'https://science.nasa.gov/mission/hubble/science/explore-the-night-sky/hubble-messier-catalog/messier-42/' },
  m45: { ly: 445, src: 'https://science.nasa.gov/mission/hubble/science/explore-the-night-sky/hubble-messier-catalog/messier-45/' },
  m13: { ly: 25_000, src: 'https://science.nasa.gov/mission/hubble/science/explore-the-night-sky/hubble-messier-catalog/messier-13/' },
  lmc: { ly: 49.97 * LY_PER_KPC, src: 'https://arxiv.org/abs/1303.2063' }, // Pietrzyński 외 2013, 49.97 kpc
  smc: { ly: 62.44 * LY_PER_KPC, src: 'https://arxiv.org/abs/2010.08754' }, // Graczyk 외 2020, 62.44 kpc
};

/** 유효 숫자 n자리로 둥글게 */
const round = (x, n) => { if (x <= 0) return 0; const p = 10 ** (Math.floor(Math.log10(x)) - n + 1); return Math.round(x / p) * p; };

/** 큰 수를 억·만으로(유효 숫자 3자리): 776,400,000 → '7억 7,600만', 25,000 → '2만 5,000', 445 → '445' */
export function koreanNumber(x) {
  const v = round(x, 3);
  const eok = Math.floor(v / 1e8), man = Math.floor((v % 1e8) / 1e4), rest = Math.round(v % 1e4);
  const parts = [];
  if (eok) parts.push(`${eok.toLocaleString('ko-KR')}억`);
  if (man) parts.push(`${man.toLocaleString('ko-KR')}만`);
  if (rest && !eok) parts.push(rest.toLocaleString('ko-KR'));
  return parts.join(' ') || '0';
}

/** 빛으로 걸리는 시간: 초 → '빛으로 약 43분'·'빛으로 약 4시간 10분' */
export function lightTime(sec) {
  const min = Math.round(sec / 60);
  if (min < 60) return `빛으로 약 ${min}분`;
  const h = Math.floor(min / 60), m = min % 60;
  return `빛으로 약 ${h}시간${m ? ` ${m}분` : ''}`;
}

/** 방위각(북 0·동 90) → 쉬운 말 8방위(사람 11/23 #274 '방위·높이(쉬운 말)') */
const DIR_WORDS = ['북', '북동', '동', '남동', '남', '남서', '서', '북서'];
export function directionWord(azDeg) {
  const a = ((azDeg % 360) + 360) % 360;
  return DIR_WORDS[Math.round(a / 45) % 8];
}

/**
 * 탭 이름 옆에 붙일 방위·높이(#300, 사람 11/23 23시): 접혀 있으면 이름만(빈 줄), 펼쳤을 때만 where
 */
export const tabWhere = (open, where) => (open ? where ?? '' : '');

/** 방위·높이 한 줄: '남동쪽 · 높이 35°'(지평선 아래면 '지평선 아래') — 카드를 펼쳤을 때만 보임(tabWhere) */
export function whereLine(azDeg, altDeg) {
  if (!Number.isFinite(azDeg) || !Number.isFinite(altDeg)) return '';
  if (altDeg < 0) return `${directionWord(azDeg)}쪽 · 지평선 아래`;
  return `${directionWord(azDeg)}쪽 · 높이 ${Math.round(altDeg)}°`;
}

/** 펼치면 보이는 적경·적위: '적경 5시 35분 · 적위 −5° 23′'(적경 시·분은 반올림 분, 적위는 반올림 분) */
export function raDecLine({ raDeg, decDeg }) {
  const raMin = Math.round((((raDeg % 360) + 360) % 360) / 15 * 60) % (24 * 60);
  const decArcmin = Math.round(Math.abs(decDeg) * 60);
  const sign = decDeg < 0 && decArcmin > 0 ? '−' : '+';
  return `적경 ${Math.floor(raMin / 60)}시 ${raMin % 60}분 · 적위 ${sign}${Math.floor(decArcmin / 60)}° ${decArcmin % 60}′`;
}

/** 대상의 적경·적위(이 쉼터에서 본 방향): 행성은 planetsAt의 dirEq, 명소는 목록 좌표. 모르면 null */
export function targetRaDec(key, planets) {
  if (PLANET_KEYS.includes(key)) return planets?.[key] ? eqToRaDec(planets[key].dirEq) : null;
  const l = LANDMARKS.find((x) => x.key === key);
  return l ? { raDeg: l.raDeg, decDeg: l.decDeg } : null;
}

/**
 * 카드 내용. key = 행성·명소 키, planets = planetsAt(화면 시각) 결과. 카드가 없는 대상(해·지구 등)은 null.
 * sky = { azDeg, altDeg }(이 자리에서 본 방위·높이, 모르면 생략) → where(탭에 늘 보이는 한 줄).
 * 반환 { key, title, where, lines: [거리, 적경·적위] } — 사진은 화면 쪽이 sources에서 붙임
 */
export function cardInfo(key, planets, sky = null) {
  let first;
  if (PLANET_KEYS.includes(key)) {
    const p = planets?.[key];
    if (!p) return null;
    const km = p.deltaAu * AU_KM;
    first = `지금 거리 약 ${koreanNumber(km)} km · ${lightTime(p.deltaAu * LIGHT_SEC_PER_AU)}`;
  } else {
    const d = LANDMARK_DISTANCE[key];
    if (!d) return null;
    first = `거리 약 ${koreanNumber(d.ly)} 광년 · 지금 보는 빛은 그만큼 전에 출발`;
  }
  const rd = targetRaDec(key, planets);
  return {
    key, title: LANDMARK_OR_PLANET_NAME[key], where: sky ? whereLine(sky.azDeg, sky.altDeg) : '',
    lines: rd ? [first, raDecLine(rd)] : [first],
  };
}

/**
 * 카드 사진: 행성 표면 지도(planetMaps) → 카드 전용 행성 사진(cardPhotos, 천왕성·해왕성) → 명소 사진(landmarkPhotos).
 * 반환 { 키: { photo, photoCredit } } — 사진이 있는 행성·명소만
 */
export function cardPhotos({ planetMaps = {}, cardPhotos: extra = {}, landmarkPhotos = {} }) {
  return {
    ...Object.fromEntries(Object.entries(planetMaps).map(([k, v]) => [k, { photo: v.url, photoCredit: `표면 지도(실제) · ${v.credit}` }])),
    ...Object.fromEntries(Object.entries(extra).map(([k, v]) => [k, { photo: v.url, photoCredit: `실제 사진 · ${v.credit}` }])),
    ...Object.fromEntries(Object.entries(landmarkPhotos).map(([k, v]) => [k, { photo: v.url, photoCredit: v.credit }])),
  };
}

const LANDMARK_OR_PLANET_NAME = {
  mercury: '수성', venus: '금성', mars: '화성', jupiter: '목성', saturn: '토성', uranus: '천왕성', neptune: '해왕성',
  ...Object.fromEntries(LANDMARKS.map((l) => [l.key, l.name])),
};

/** 이름표 자리(#281, 사람 11/23): 망원으로 잡은 대상(화면 x, y px) 오른쪽 옆. 오른쪽이 모자라면 왼쪽, 위아래는 화면 안으로(여백 8px) */
/**
 * 카드 사진 고르기(#295): 후보 [{ url, credit }]를 차례로 — 못 받았거나 시간이 지난 주소(failed)는 건너뜀.
 * 돌려줌: 쓸 후보 | null(후보가 없거나 모두 실패)
 */
export function pickPhoto(list, failed) {
  return (list ?? []).find((p) => p?.url && !failed.has(p.url)) ?? null;
}
/** 카드 내용 → 사진 후보 목록. photos가 있으면 그것, 아니면 예전 모양(photo·photoCredit) 하나 */
export const photoList = (info) => info?.photos ?? (info?.photo ? [{ url: info.photo, credit: info.photoCredit ?? '' }] : []);
/** 바깥 서버 사진을 이만큼 기다려도 안 오면 다음 후보로(CDS가 응답 없이 오래 걸릴 때) */
export const PHOTO_TIMEOUT_MS = 8000;

export const CARD_GAP = { x: 30, y: 12, edge: 8 };
export function cardPlace(x, y, w, h, screenW, screenH, gap = CARD_GAP) {
  let left = x + gap.x;
  if (left + w > screenW - gap.edge) left = x - gap.x - w;
  left = Math.min(Math.max(gap.edge, left), Math.max(gap.edge, screenW - gap.edge - w));
  const top = Math.min(Math.max(gap.edge, y - gap.y), Math.max(gap.edge, screenH - gap.edge - h));
  return { left, top };
}
