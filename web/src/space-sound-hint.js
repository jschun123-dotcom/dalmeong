// 우주 날씨 소리 안내 한 줄 (#163, Q105): 활동·폭풍에서 우주 날씨 소리가 처음 들릴 때 한 번만,
// 화면 아래 흐린 글자로 잠깐 보였다 사라진다. 소리 크기·빈도는 그대로(storm-feel.js). 설정에서 소리를 끄면 안 보임.
// 한 번 접속에 한 번(새로 고치면 다시 한 번). 글자는 CSS로 천천히 나타났다 사라짐(결정 008·011).
export const SOUND_HINT = {
  text: '우주 날씨 소리 · 지구 자기권 실제 녹음 · 설정에서 끌 수 있어요',
  minLevel: 0.9, // 예보 단계(0 잔잔 ~ 2 폭풍)가 거의 '활동'이 되면 — 잔잔의 아주 작은 소리에는 띄우지 않음
  showSec: 6.5, // 보이는 시간(나타나는 1.2초 포함, 사라지는 1.2초는 따로) → 눈에 보이는 시간 약 7초
};

export function createSoundHint() {
  return { shown: false, t: null, done: false };
}

/**
 * 매 프레임. sound = { loaded: 녹음을 받았나, target: 지금 목표 음량(설정 끔·채널 0이면 0) }, level = 예보 단계.
 * 돌려주는 값 = 지금 보여야 하나. 한 번 끝나면 다시 켜지지 않음. 보이는 중에 소리를 끄면 바로 사라지기 시작
 */
export function stepSoundHint(s, dt, { loaded, target, level }) {
  const audible = !!loaded && target > 0;
  if (!s.shown && audible && level >= SOUND_HINT.minLevel) {
    s.shown = true;
    s.t = 0;
  }
  if (s.t === null) return false;
  s.t += Math.max(0, dt);
  if (!audible) s.t = Math.max(s.t, SOUND_HINT.showSec); // 끄면 끝냄(다시 켜도 다시 안 뜸)
  const on = s.t < SOUND_HINT.showSec;
  if (!on) s.done = true; // 끝: 그리기 고리에서 더 부르지 않음
  return on;
}
