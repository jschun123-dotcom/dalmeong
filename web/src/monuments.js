// 달 탐사 조형물 (#233): 돔 안 빈 땅에(깃발은 #300에서 뺌, 사람 요청) 실제 달 탐사의 흔적을 본뜬 조형물 몇 개. 순수 값·계산만 — 그리기는 monuments-view.js.
// 놓은 자리는 연출(실제 그 장소가 아님). 크기는 1차 자료에서 확인한 값만 실제로 쓰고([확인]), 못 찾은 것은 대략값([미확인]).
//   - 아폴로 11호 착륙선 하강단 [확인] NSSDC 1969-059C: "an octagonal prism 4.2 meters across and 1.7 m thick",
//     "held the bottom of the stage 1.5 m above the surface", "ends of the footpads on opposite landing legs was 9.4 m",
//     착륙 1969-07-20 20:17:40 UT, 고요의 바다 0.67416°N 23.47314°E
//     https://nssdc.gsfc.nasa.gov/nmc/spacecraft/display.action?id=1969-059C
//   - 아폴로 11호 레이저 반사경 [확인: 실험 꾸러미에서 북북서 약 5 m, 꾸러미는 착륙선 남쪽 약 17 m — 같은 쪽] / 판 크기 [미확인]
//   - 루노호트 1호(루나 17호) [확인] NSSDC lunarussr: 1970-11-17 03:47 UT, 비의 바다(Mare Imbrium) 38.28°N 325.00°E
//     https://nssdc.gsfc.nasa.gov/planetary/lunar/lunarussr.html / 크기·바퀴 [미확인] — 모양은 대략

/** 언덕에서 뗀 조형물(#300, 사람 11/23): 언덕 가운데(원점)에서 둘레 끝까지 언덕 폭 σ의 2배(36 m) 넘게 — 언덕 높이가 2 m보다 낮은 곳 */
export const OFF_HILL = { ids: ['a11-lm', 'lunokhod-1'], sigmas: 2 };

export const LM_DESCENT = { across: 4.2, thick: 1.7, clearance: 1.5, footSpan: 9.4 }; // m, [확인] NSSDC 1969-059C

/**
 * 조형물: id, x·z(돔 안 자리, 연출), yaw(돌린 각), radius(차지하는 둘레 반지름 m — 자리·시작 줄·크레이터와 겹치지 않게),
 * label(출처 패널 이름), real(실제 장소·연도 한 줄), size('확인' | '대략')
 */
export const MONUMENTS = [
  {
    id: 'a11-lm', x: 32, z: 26, yaw: 0.5, radius: LM_DESCENT.footSpan / 2, // #300: 언덕 비탈(높이 약 7.4 m)에서 떼어 언덕 바깥 빈 땅으로
    label: '아폴로 11호 착륙선 하강단', real: '1969년 7월 20일, 고요의 바다(북위 0.67°·동경 23.47°)', size: '확인',
  },
  {
    id: 'a11-lrrr', x: 15.5, z: 5.5, yaw: 0, // 판이 지구(−z) 쪽을 보게 돌리지 않음
    radius: 0.6,
    label: '아폴로 11호 레이저 반사경', real: '1969년 7월, 고요의 바다', size: '대략',
  },
  {
    id: 'lunokhod-1', x: -36, z: -20, yaw: -0.6, radius: 2, // #300: 언덕에서 떼어 왼쪽 빈 땅으로
    label: '루노호트 1호(무인 탐사차)', real: '1970년 11월 17일, 비의 바다(북위 38.28°·서경 35.00°)', size: '대략',
  },
];

/** 출처 패널 '연출' 한 줄: 놓은 자리는 연출, 실제 장소·연도 */
export function monumentsCredit(list = MONUMENTS) {
  const items = list.map((m) => `${m.label}(${m.real}${m.size === '대략' ? ' — 모양·크기는 대략' : ' — 크기는 실제'})`);
  return `달 탐사 조형물: 실제 그 장소가 아님(놓은 자리는 연출) — ${items.join(' · ')}`;
}
