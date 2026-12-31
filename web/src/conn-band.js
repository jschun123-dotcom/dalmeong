// 연결 띠 하나(#10, #196): 위 가운데 띠가 room 연결 상태와 api(예보) 끊김을 함께 알린다.
// 사람 11/21: 힐링 공간 안 끊김 한 줄을 따로 두지 않고 이 띠와 합침. 둘 다 끊겼으면 room 문구(더 넓은 끊김)를 보인다.
// 언제 띄울지(짧은 끊김은 기다림, 혼자 모드는 잠깐만)는 room.js·net-line.js가 정하고, 여기는 무엇을 보일지만.

export const BAND_TEXT = {
  connecting: '함께하는 공간에 잇는 중',
  reconnecting: '연결이 잠시 끊겼어요 · 다시 잇는 중',
  full: '지금은 자리가 가득 찼어요 · 자리가 나면 조용히 들어갑니다',
  solo: '혼자 모드 · 함께하는 공간이 열리면 조용히 이어집니다',
  api: '예보를 잠시 못 받고 있어요 · 다시 잇는 중',
};

/** room: 띄울 room 상태(BAND_TEXT의 열쇠) 또는 null, api: api 끊김을 띄울지 → 보일 문구 또는 null(숨김) */
export function bandText({ room, api }) {
  if (room && BAND_TEXT[room]) return BAND_TEXT[room];
  return api ? BAND_TEXT.api : null;
}

/** el: 띠 요소(.show를 붙였다 뗌). 숨길 때는 글자를 그대로 둬서 사라지는 동안 바뀌지 않게 */
export function createConnBand(el) {
  let room = null;
  let api = false;
  function render() {
    const text = bandText({ room, api });
    if (text) el.textContent = text;
    el.classList.toggle('show', text !== null);
  }
  return {
    setRoom(key) {
      room = key;
      render();
    },
    setApi(down) {
      api = down;
      render();
    },
    get text() {
      return bandText({ room, api });
    },
  };
}
