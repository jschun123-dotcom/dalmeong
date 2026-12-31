// 접는 정보 카드 화면 (#232): 망원으로 잡은 대상 옆 이름표(#281, 자리를 모르면 왼쪽 아래) 작은 탭(이름 한 줄) → 누르면 펴져 사진·거리. 내용은 sky-card.js(순수).
// 같은 틀을 '내 별'(#241)도 쓰도록 show({ title, photo, photoCredit, lines })만 받음. 펴짐 여부는 이 브라우저에 저장(기본 접힘).
// #295 별 사진: photos = [{ url, credit }] 후보를 차례로(CDS → SkyView), 못 받거나 PHOTO_TIMEOUT_MS 넘으면 다음, 모두 안 되면 photoFailText.
import { PHOTO_TIMEOUT_MS, cardPlace, photoList, pickPhoto, tabWhere } from './sky-card.js';

const OPEN_KEY = 'dalmeong.skyCardOpen';

export function mountInfoCard(parent = document.body) {
  let open = false;
  try { open = localStorage.getItem(OPEN_KEY) === '1'; } catch { /* 기본 접힘 */ }
  const card = document.createElement('div');
  card.id = 'sky-card';
  card.innerHTML = '<button type="button" class="tab"><span class="name"></span><span class="where"></span><span class="arrow" aria-hidden="true"></span></button>'
    + '<div class="body"><img alt="" /><p class="photo-fail" hidden></p><p class="lines"></p><div class="extra"></div><p class="credit"></p></div>';
  parent.append(card);
  const tab = card.querySelector('.tab');
  const name = card.querySelector('.name');
  const where = card.querySelector('.where'); // #274: 방위·높이(쉬운 말) — #300부터 펼쳤을 때만(접히면 이름만)
  const arrow = card.querySelector('.arrow');
  const img = card.querySelector('img');
  const lines = card.querySelector('.lines');
  const credit = card.querySelector('.credit');
  const photoFail = card.querySelector('.photo-fail');
  const extra = card.querySelector('.extra');
  let shownKey = null;
  let shownTitle = null;
  let content = null;
  const paint = () => {
    card.classList.toggle('open', open);
    const w = tabWhere(open, content?.where);
    if (where.textContent !== w) where.textContent = w;
    arrow.textContent = open ? '▾' : '▸';
    tab.setAttribute('aria-expanded', String(open));
    // 사진은 펼 때만 받음. 후보 중 아직 실패하지 않은 첫 것(#295)
    const list = photoList(content);
    const cur = open ? pickPhoto(list, failed) : null;
    const want = cur?.url ?? '';
    if (img.getAttribute('src') !== want) {
      clearTimeout(timer);
      loaded = false;
      if (want) {
        img.src = want;
        // 응답 없이 오래 걸리면 다음 후보로
        timer = setTimeout(() => { if (!loaded && img.getAttribute('src') === want) { failed.add(want); paint(); } }, PHOTO_TIMEOUT_MS);
      } else img.removeAttribute('src');
    }
    img.hidden = !want || failed.has(want);
    credit.hidden = img.hidden; // 사진이 없으면 사진 출처도 숨김
    if (cur && credit.textContent !== (cur.credit ?? '')) credit.textContent = cur.credit ?? '';
    const allFailed = open && list.length > 0 && !cur && !!content?.photoFailText;
    photoFail.hidden = !allFailed;
    if (allFailed) photoFail.textContent = content.photoFailText;
  };
  // 바깥 서버 사진(내 별 DSS2, #241)을 못 받으면 깨진 그림 대신 숨기고 다음 후보(#295) — 글자 정보는 그대로
  const failed = new Set();
  let timer = 0;
  let loaded = false;
  img.addEventListener('load', () => { loaded = true; clearTimeout(timer); });
  img.addEventListener('error', () => { const s = img.getAttribute('src'); clearTimeout(timer); if (s) failed.add(s); paint(); });
  tab.addEventListener('click', () => {
    open = !open;
    try { localStorage.setItem(OPEN_KEY, open ? '1' : '0'); } catch { /* 무시 */ }
    paint();
  });
  return {
    /**
     * info = { key, title, where?, lines, photo?, photoCredit?, extra? } | null(숨김). 같은 key면 거리·이름·방위만 바꿈.
     * extra = 카드 아래에 붙일 요소(내 별 #241: 고른 사람 수·고르기 단추·크기 비교) — 없으면 비움
     */
    show(info) {
      if (!info) { card.classList.remove('on'); shownKey = null; return; }
      content = info;
      lines.textContent = info.lines.join('\n');
      const w = tabWhere(open, info.where);
      if (where.textContent !== w) where.textContent = w;
      if (info.title !== shownTitle) { shownTitle = info.title; name.textContent = info.title; }
      const want = info.extra ?? null;
      if (extra.firstChild !== want) extra.replaceChildren(...(want ? [want] : []));
      if (info.key !== shownKey) {
        shownKey = info.key;
        credit.textContent = photoList(info)[0]?.credit ?? '';
        paint();
      }
      card.classList.add('on');
    },
    /** 대상 옆에 두기(#281): x, y = 대상의 화면 자리(px). null이면 예전처럼 왼쪽 아래 */
    place(x, y) {
      if (x === null || !Number.isFinite(x) || !Number.isFinite(y)) { card.classList.remove('beside'); card.style.transform = ''; return; }
      const r = card.getBoundingClientRect();
      const { left, top } = cardPlace(x, y, r.width, r.height, window.innerWidth, window.innerHeight);
      card.classList.add('beside');
      card.style.transform = `translate(${left.toFixed(0)}px, ${top.toFixed(0)}px)`;
    },
    stats: () => ({ key: shownKey, open, photo: img.hidden ? null : img.getAttribute('src'), photoFailed: !photoFail.hidden }),
  };
}
