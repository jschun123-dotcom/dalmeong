// 우주복 아바타 크기 배율 (#10, 사람 확인 11/20: "캐릭터가 너무 크다"). 주소 ?avatar=1|0.9|0.8|0.67|0.5 로 비교, 기본 0.8.
// 우주복 모양(avatars.js)은 배율 1 기준 숫자로 만들고 몸 전체에 배율을 곱한다(LED 표정·다른 사람 아바타도 같이 작아짐).
// 몸에 붙은 값만 배율을 따른다: 앉는 면 높이(seats.js), 발밑 부츠 모서리(land-height.js).
// 화면 구도(카메라 높이·바라보는 점·거리)와 1인칭 눈높이는 배율과 무관 — view.js(사람 확인 11/20 두 번째). 순수 계산.

export const AVATAR_SCALES = [0.5, 0.67, 0.8, 0.9, 1];
export const DEFAULT_AVATAR_SCALE = 0.8;

/** 배율 1일 때 우주복 치수(m, avatars.js에서 잼): 헬멧 중심 = 가슴 0.82 + 머리 0.72, 맨 위 = 중심 + 반지름 0.2 */
export const SUIT_BASE = {
  helmetCenter: 1.54,
  helmetRadius: 0.2,
  height: 1.74,
};

/** 주소 검색 문자열에서 배율. 목록 밖이거나 없으면 기본 0.8 */
export function parseAvatarScale(search) {
  const raw = new URLSearchParams(search ?? '').get('avatar');
  if (raw === null || raw.trim() === '') return DEFAULT_AVATAR_SCALE;
  const v = Number(raw);
  return AVATAR_SCALES.includes(v) ? v : DEFAULT_AVATAR_SCALE;
}

export const AVATAR_SCALE = parseAvatarScale(globalThis.location?.search);
