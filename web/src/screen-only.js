// 화면만 보기·오른쪽 클릭 메뉴 (사람 11/23 #274).
// H 키: 글씨·헬멧 화면(HUD)·버튼을 모두 숨기고 하늘·바다만(1·3인칭 같음). 다시 H면 돌아옴. 글 입력 칸에서는 H가 글자.
// 오른쪽 클릭 메뉴: 힐링 공간 화면(입장 뒤) 어디서든 막음 — 오른쪽 끌기(둘레 돌기)와 겹치지 않게. 글 입력 칸은 예외(붙여넣기 등).

/** 글을 쓰는 곳인지(입력 칸·글 상자·편집 가능한 곳) */
export function isTextEntry(el) {
  if (!el || typeof el.closest !== 'function') return false;
  const box = el.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]');
  if (!box) return false;
  if (box.tagName !== 'INPUT') return true;
  return !['checkbox', 'radio', 'range', 'button', 'submit', 'color', 'file'].includes((box.type || 'text').toLowerCase());
}

/** 오른쪽 클릭 메뉴를 막을지: 입장 뒤 + 글 입력 칸이 아닌 곳 */
export function blockContextMenu(entered, target) {
  return !!entered && !isTextEntry(target);
}

/** 키 하나가 '화면만 보기' 전환인지: H(조합키 없이, 누르고 있는 반복 아님), 입장 뒤, 글 입력 칸 밖 */
export function isScreenOnlyKey(e, entered) {
  return !!entered && e.code === 'KeyH' && !e.repeat && !e.ctrlKey && !e.metaKey && !e.altKey && !isTextEntry(e.target);
}

/** 브라우저 전용: body에 'screen-only' 클래스를 붙였다 뗌(CSS는 index.html) */
export function installScreenOnly({ isEntered, doc = document }) {
  doc.addEventListener('contextmenu', (e) => { if (blockContextMenu(isEntered(), e.target)) e.preventDefault(); });
  doc.addEventListener('keydown', (e) => {
    if (!isScreenOnlyKey(e, isEntered())) return;
    doc.body.classList.toggle('screen-only');
  });
}
