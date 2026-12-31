// 거리 문구(결정 018, 사람 11/22): 크게 보이게 한 것(지구, 망원 속 행성)이 화면에 있을 때 "실제 ○○은 보이는 것보다 멀리 있습니다".
// 망원일 때 배율 표시 바로 위에 작고 옅게. 순수 계산(계약 테스트 대상) — 자리·흐림은 main.js.

/** 받침 있으면 '은', 없으면 '는'(지구는, 목성은) */
export function topicParticle(word) {
  const c = word.charCodeAt(word.length - 1) - 0xac00;
  return c >= 0 && c < 11172 && c % 28 !== 0 ? '은' : '는';
}

/**
 * names = 지금 화면에 있는 크게 보이게 한 것의 이름(지구 → '지구', 행성 → '목성' 등). 없으면 null.
 * 하나면 그 이름, 행성 여럿이면 '행성들', 지구와 행성이 함께면 '지구와 행성들'
 */
export function distanceNote(names) {
  const list = [...new Set(names)];
  if (!list.length) return null;
  const planets = list.filter((n) => n !== '지구');
  let subject;
  if (list.length === 1) subject = list[0];
  else if (planets.length === list.length) subject = '행성들';
  else subject = '지구와 행성들';
  return `실제 ${subject}${topicParticle(subject)} 보이는 것보다 멀리 있습니다`;
}
