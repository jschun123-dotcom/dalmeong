// 오로라 위치 계산 (순수 함수). "위치·모양은 계산대로, 밝기만 연출" (docs/research/dalmeong_aurora_view.md 추천값 표).
//
// 좌표계
// - 지구 고정(ECEF): x = 경도 0°·적도, y = 동경 90°, z = 북극. 지구 반지름 = 1
// - 원판 좌표(셰이더가 쓰는 것): x = 동쪽(사진 오른쪽), y = 북쪽(사진 위), z = 위성 쪽.
//   위성(동경 lonDeg 정지궤도) 바로 아래 점의 동·북·위 방향이다. 위성 사진은 북쪽이 위, 동쪽이 오른쪽.
// 단순화: 자기장은 쌍극자 하나(극 80.8°N 72.7°W), 태양 위치는 USNO 저정밀식(약 0.01°).

import { EARTH_RADIUS_KM, GEO_ORBIT_RADIUS_KM } from './geometry.js';

const DEG = Math.PI / 180;

// Q107(#162): 실제처럼 옅게 — 옅은 연두빛 초록이 주, 빨강은 희미하게. 색 값만(셰이더·샘플 수 그대로 → 비용 같음).
// green: 557.7 nm 산소 발광은 노란빛 도는 초록(색상 약 100~120°) — 채도를 낮춰 형광 느낌을 뺌(예전 #5CFF8A, 색상 137°·채도 0.64).
// red: 630 nm 산소 발광, 진한 분홍(#FF4D6A) 대신 탁한 붉은색. glowGain: 연출 밝기 배율(예전 0.3) — 단계별 배율(storm-feel)은 그대로라 밝아지는 폭은 같고 최대만 낮아짐.
export const AURORA_COLOR = { green: '#A6F5A0', red: '#C8706A', glowGain: 0.22 };

export const AURORA = {
  magPole: { latDeg: 80.8, lonDeg: -72.7 }, // 쌍극자 북극 근사 (조사 문서: 구현 전 확인 권장 → PR에 남김)
  widthDeg: 6, // 경계에서 극 쪽으로 띠 폭
  stormWidthDeg: 8, // 단계 3·4
  softDeg: 1.5, // 띠 양 끝을 부드럽게
  nightShiftDeg: 3, // 자정 쪽 3° 더 내려오고 정오 쪽 3° 올라감
  greenKm: [100, 150],
  redKm: [150, 300],
  redRatio: 0.08, // Q107: 위쪽 빨강은 아주 희미하게(예전 0.2)
  meshScale: 1.06, // 원판 반지름 × 1.06 (300 km 층이 원판 밖으로 약 53 px 나옴)
  nightFullDeg: 100, // 태양 천정각이 이보다 크면 완전히 밤
  nightStartDeg: 92, // 여기서부터 서서히
  maxLimbGain: 8, // 가장자리 두꺼움 상한
  breathPeriodSec: 10, // 결정 011 숨 쉬는 리듬
  breathMin: 0.85,
  driftDegPerSec: 0.05, // 커튼 무늬 흐름: 분당 3°
  transitionSec: 30, // 단계 바뀜 (계약 5절)
  waveRadPerSec: (2 * Math.PI) / 40, // Q84 커튼 너울: 40초에 한 번(느긋하게)
};

/** 위경도(도) → 지구 고정 단위 벡터 */
export function latLonToEcef(latDeg, lonDeg) {
  const la = latDeg * DEG;
  const lo = lonDeg * DEG;
  return [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)];
}

const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

/** 지구 고정 벡터 → 원판 좌표 (위성 경도 lonDeg 기준 동·북·위) */
export function ecefToDisc(v, satLonDeg) {
  const l = satLonDeg * DEG;
  const east = [-Math.sin(l), Math.cos(l), 0];
  const north = [0, 0, 1];
  const up = [Math.cos(l), Math.sin(l), 0];
  return [dot(v, east), dot(v, north), dot(v, up)];
}

/**
 * 태양 바로 아래 점(도). USNO 저정밀 태양 위치식(1950~2050년, 적위 오차 약 0.01°)으로 적위와 균시차를 구한다.
 * 경도 = −15° × (UTC 시 − 12 + 균시차/60)
 */
export function subsolarPoint(date) {
  const n = date.getTime() / 86400000 + 2440587.5 - 2451545.0; // J2000.0부터 지난 날
  const L = 280.46 + 0.9856474 * n; // 평균 황경
  const g = (357.528 + 0.9856003 * n) * DEG; // 평균 근점 이각
  const lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * DEG; // 황경
  const eps = (23.439 - 0.0000004 * n) * DEG; // 황도 경사
  const decl = Math.asin(Math.sin(eps) * Math.sin(lam));
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)) / DEG;
  const eqDeg = ((((L - ra) % 360) + 540) % 360) - 180; // 균시차(도), −180~180
  const hours = (date.getTime() % 86400000) / 3600000;
  const lon = -15 * (hours - 12) - eqDeg;
  return { latDeg: decl / DEG, lonDeg: ((((lon + 180) % 360) + 360) % 360) - 180 };
}

/** 태양 천정각(도): 지구 위 점에서 태양이 머리 위에서 몇 도 떨어졌나 */
export function solarZenithDeg(latDeg, lonDeg, date) {
  const s = subsolarPoint(date);
  const c = dot(latLonToEcef(latDeg, lonDeg), latLonToEcef(s.latDeg, s.lonDeg));
  return Math.acos(Math.max(-1, Math.min(1, c))) / DEG;
}

/** 쌍극자 자기위도(도). 남반구는 음수 */
export function magneticLatDeg(latDeg, lonDeg, pole = AURORA.magPole) {
  const c = dot(latLonToEcef(latDeg, lonDeg), latLonToEcef(pole.latDeg, pole.lonDeg));
  return Math.asin(Math.max(-1, Math.min(1, c))) / DEG;
}

/** 단계 → 셰이더에 넘길 띠 값(경계 자기위도·폭·밝기). stage null이면 밝기 0(끔), 경계는 앞 값을 유지할 수 있게 null */
export function bandFor(stageInfo) {
  if (!stageInfo) return { brightness: 0, edgeLatDeg: null, widthDeg: null };
  return {
    brightness: stageInfo.brightness,
    edgeLatDeg: stageInfo.edgeLatDeg,
    widthDeg: stageInfo.stage >= 3 ? AURORA.stormWidthDeg : AURORA.widthDeg,
  };
}

const smooth = (x) => x * x * (3 - 2 * x);

/**
 * 단계 바뀜: 유효한 단계 사이에서만 지금 값에서 목표 값까지 transitionSec(30초)에 걸쳐 부드럽게(smoothstep).
 * 중간에 목표가 또 바뀌면 그 순간의 값에서 새로 30초.
 * 끔(밝기 0)이 목표이거나 꺼진 상태에서 켤 때는 보간 없이 바로 바뀐다(계약 9절: "즉시 끈다", 30초 보간은 유효 단계 사이만).
 * 끌 때 위치는 그대로 둔다. 목표가 null·undefined(오로라 표시 꺼짐 — auroraTarget)이면 끔과 같다(#64).
 */
export function createTransition(initial = { brightness: 0, edgeLatDeg: 64, widthDeg: AURORA.widthDeg }, sec = AURORA.transitionSec) {
  let from = { ...initial };
  let to = { ...initial };
  let t = sec;
  const value = () => {
    const k = smooth(Math.min(1, t / sec));
    return {
      brightness: from.brightness + (to.brightness - from.brightness) * k,
      edgeLatDeg: from.edgeLatDeg + (to.edgeLatDeg - from.edgeLatDeg) * k,
      widthDeg: from.widthDeg + (to.widthDeg - from.widthDeg) * k,
    };
  };
  return {
    setTarget(target) {
      const band = target ?? bandFor(null); // 표시 꺼짐 = 끔
      const now = value();
      const next = {
        brightness: band.brightness,
        edgeLatDeg: band.edgeLatDeg ?? now.edgeLatDeg,
        widthDeg: band.widthDeg ?? now.widthDeg,
      };
      if (next.brightness === to.brightness && next.edgeLatDeg === to.edgeLatDeg && next.widthDeg === to.widthDeg) return;
      if (next.brightness === 0 || to.brightness === 0) {
        from = next; // 끔으로, 또는 끔에서: 즉시
        to = next;
        t = sec;
        return;
      }
      from = now;
      to = next;
      t = 0;
    },
    step(dt) {
      t = Math.min(sec, t + Math.max(0, dt));
      return value();
    },
    value,
  };
}

/** 숨 쉬는 일렁임: breathMin ~ 1을 10초 사인. reduced면 1(밝기만) */
export function auroraBreath(tSec, reduced) {
  if (reduced) return 1;
  const mid = (1 + AURORA.breathMin) / 2;
  const amp = (1 - AURORA.breathMin) / 2;
  return mid + amp * Math.sin((2 * Math.PI * tSec) / AURORA.breathPeriodSec);
}

/** 셰이더 상수: 위성 거리(지구 반지름 단위)와 원판 가장자리의 tan(시선각) */
export const SAT_R = GEO_ORBIT_RADIUS_KM / EARTH_RADIUS_KM;
export const TAN_LIMB = Math.tan(Math.asin(1 / SAT_R));
export const kmToR = (km) => 1 + km / EARTH_RADIUS_KM;

// ── Q84(결정 017, #49 ④): 위로만 키우기(연출). 옆(띠 위치·폭)은 위 계산 그대로 ──
/** 높이 배율 상한(셰이더 원판 크기를 이 값으로 한 번 정함) */
export const AURORA_HEIGHT_MAX = 5;

/**
 * 높이 배율 h → 발광층(km). 아래 끝 100 km는 그대로 두고 위로만 h배: 녹색 100~(100+50h), 붉은 (100+50h)~(100+200h).
 * h = 1이면 실제 층(녹색 100~150, 붉은 150~300). 1 미만·숫자 아님은 1, 상한을 넘으면 상한
 */
export function auroraLayersKm(h) {
  const k = Number.isFinite(h) ? Math.min(AURORA_HEIGHT_MAX, Math.max(1, h)) : 1;
  const base = AURORA.greenKm[0];
  const g = AURORA.greenKm[1] - base;
  const r = AURORA.redKm[1] - base;
  return { green: [base, base + g * k], red: [base + g * k, base + r * k] };
}

/** 높이 배율 h의 꼭대기 층이 원판 밖으로 나오는 만큼(원판 반지름 = 1 단위) + 여유 2% — 셰이더를 그릴 원판 크기 */
export function auroraMeshScale(h) {
  const topR = kmToR(auroraLayersKm(h).red[1]);
  return (Math.tan(Math.asin(Math.min(0.999, topR / SAT_R))) / TAN_LIMB) * 1.02;
}