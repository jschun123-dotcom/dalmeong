// 별자리 선·이름 (#232 ③): IAU 88개 별자리의 이름(한국어)과 흔히 쓰는 막대 그림 선. 옅게, 설정에서 켜고 끔.
// 자료: d3-celestial(Olaf Frohn, BSD-3-Clause) — scripts/make_constellations.py로 줄인 web/public/stars/constellations.json.
// IAU가 정한 것은 이름·약자·경계뿐이고 선 모양은 관습(그래서 출처 패널에 '선 모양은 관습'). 선 끝은 실제 별 자리(J2000).
// 카메라가 구 가운데에 있어 두 별을 잇는 곧은 선분이 화면에서는 대원(하늘의 가장 짧은 길)으로 보임 — 나눠 그리지 않아도 됨.
import { raDecToVector } from './sky.js';

/** 별자리 자료(d3-celestial, BSD-3-Clause) 원본 라이선스 전문 — 정적 배포물에 함께 넣고 출처 패널에서 연결(재배포 조건) */
export const CONSTELLATION_LICENSE_URL = '/stars/LICENSE-d3-celestial.txt';

/** 사람이 ?tune=1로 고르는 값(기본값) */
export const CONSTELLATION_LOOK = {
  lineAlpha: 0.22, // 선 밝기(더하기 섞기, 1 = 별 1등급쯤)
  labelAlpha: 0.4, // 이름 글자 불투명도
  revealSec: 2.5, // 나타나고 사라지는 데 걸리는 시간(선이 하나씩 이어지며, 갑작스럽지 않게)
  twinkle: 0.35, // 반짝임 깊이(0 = 없음, 선마다 다른 박자로 밝기가 이만큼 내려갔다 올라옴, 연출)
  twinkleSec: 4, // 반짝임 한 번의 길이(느긋하게)
};

/**
 * 받은 JSON → 그리기 자료. 반환 { segs: [[a(적도 단위), b], …](선분 하나씩), labels: [{ id, name, eq }] }.
 * 한 줄(lines의 한 원소)에 별이 n개면 선분은 n − 1개
 */
export function constellationVectors(data) {
  const segs = [];
  const labels = [];
  for (const c of data.constellations) {
    for (const line of c.lines) {
      for (let i = 1; i < line.length; i++) segs.push([raDecToVector(...line[i - 1]), raDecToVector(...line[i])]);
    }
    labels.push({ id: c.id, name: c.ko, eq: raDecToVector(...c.at) });
  }
  return { segs, labels };
}

/**
 * 이름을 보일까: 지평선 위(장면 y > 0)이고, 화면 안(ndc −0.95~0.95)이고, 카메라 앞(ndc z < 1).
 * dirScene = 이름 자리의 장면 방향, ndc = 그 점을 화면에 투영한 값 [x, y, z]
 */
export function labelShown(dirScene, ndc) {
  return dirScene[1] > 0 && ndc[2] < 1 && Math.abs(ndc[0]) < 0.95 && Math.abs(ndc[1]) < 0.95;
}

/** 별자리가 보여야 하나(#300, 사람 11/23 23시): 켜져 있으면 넓게 볼 때도 1, 꺼지면 0 — '망원 때만' 규칙은 뺌 */
export const revealTarget = (on) => (on ? 1 : 0);

/** 켜짐 기억(#300): storage = settingsStorage() — '내 설정 기억하기'를 켰을 때만 브라우저에 남음(계약 21절). 기본 꺼짐. 예전 설정 칸(기본 켬, 'dalmeong.constellations')과 섞이지 않게 새 이름 */
export const CONSTELLATIONS_KEY = 'dalmeong.constellationsOn';
export const loadConstellationsOn = (storage) => {
  try { return storage?.getItem(CONSTELLATIONS_KEY) === '1'; } catch { return false; }
};
export const saveConstellationsOn = (storage, on) => {
  try { storage?.setItem(CONSTELLATIONS_KEY, on ? '1' : '0'); } catch { /* 저장 못 해도 이번 접속은 그대로 */ }
};

/** 보이는 정도 r(0~1)을 목표 쪽으로 dt초만큼 — revealSec에 걸쳐 고르게(한 번에 툭 바뀌지 않음) */
export function stepReveal(r, target, dtSec, revealSec = CONSTELLATION_LOOK.revealSec) {
  const step = revealSec > 0 ? Math.max(0, dtSec) / revealSec : 1;
  return target > r ? Math.min(target, r + step) : Math.max(target, r - step);
}

/** r만큼 보일 때 그릴 선분 수 — 자료 순서대로 하나씩 이어짐 */
export const segmentsShown = (r, total) => Math.round(Math.min(1, Math.max(0, r)) * total);

/** 반짝임 배율(1 − depth ~ 1): 선마다 phase(0~1)가 달라 함께 깜빡이지 않음, periodSec마다 한 번 */
export function twinkleAt(tSec, phase, depth = CONSTELLATION_LOOK.twinkle, periodSec = CONSTELLATION_LOOK.twinkleSec) {
  const c = Math.cos(2 * Math.PI * (tSec / periodSec + phase));
  return 1 - depth * 0.5 * (1 - c);
}
