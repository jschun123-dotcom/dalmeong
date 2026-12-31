// '내 음악' YouTube 패널(#182). 달 라디오 상자 안 맨 아래에 붙는다(index.html·radio.js는 그대로 — 라디오 PR #223과 따로).
// 글자는 적게(결정 008): 버튼 하나 → 펼치면 링크 칸·추천 목록·플레이어·광고 안내 한 줄. 닫으면 플레이어를 없애 재생도 멈춤.
import './my-youtube.css';
import { PICKS } from './my-youtube-picks.js';
import { PLAYER, PLAYER_ALLOW, YT_HELLO, createYtBridge, embedUrl, needsReopen, parseYouTube, shouldReturnFocus, ytVolume } from './my-youtube.js';

const YT_ORIGIN = 'https://www.youtube.com'; // 명령을 보낼 곳(플레이어 주소의 출처)

/** 패널 모양. 링크 칸은 type="text": type="url"이면 브라우저가 https:// 없는 주소·영상 id 11자를 제출 전에 막는다(Codex 8001734) —
 * 무엇을 받을지는 parseYouTube가 정한다 */
export const PANEL_HTML = `
    <button id="my-yt-toggle" type="button" aria-expanded="false">내 음악 · YouTube</button>
    <div id="my-yt-panel" hidden>
      <form id="my-yt-form">
        <input id="my-yt-link" type="text" inputmode="url" autocomplete="off" placeholder="YouTube 링크 붙여 넣기" aria-label="YouTube 링크" />
        <button type="submit">열기</button>
      </form>
      <select id="my-yt-picks" aria-label="추천 곡"><option value="">추천 곡…</option></select>
      <p id="my-yt-msg" role="status"></p>
      <div id="my-yt-player"></div>
      <button id="my-yt-change" type="button">다른 곡</button>
      <p id="my-yt-note">나만 들려요 · 광고가 나올 수 있어요</p>
    </div>`;

/**
 * 라디오 상자(#radio) 안에 '내 음악' 패널을 붙인다. 없으면 아무것도 안 함.
 * onOpen·onClose: 플레이어가 새로 열림·닫힘(#281 듣기 채널 전환 — listen-switch.js)
 */
/** volumeGain(): 지금 게임 음량(전체 × '노래·우주 소리', 0~1) — 바뀌면 setVolume(gain)을 부름(#312 ⓑ) */
export function mountMyYouTube(box = document.getElementById('radio'), { onOpen = () => {}, onClose = () => {}, volumeGain = () => 1 } = {}) {
  if (!box) return null;
  const wrap = document.createElement('div');
  wrap.id = 'my-yt';
  wrap.innerHTML = PANEL_HTML;
  box.append(wrap);

  const toggle = wrap.querySelector('#my-yt-toggle');
  const panel = wrap.querySelector('#my-yt-panel');
  const form = wrap.querySelector('#my-yt-form');
  const input = wrap.querySelector('#my-yt-link');
  const picks = wrap.querySelector('#my-yt-picks');
  const msg = wrap.querySelector('#my-yt-msg');
  const holder = wrap.querySelector('#my-yt-player');
  const change = wrap.querySelector('#my-yt-change');
  // #281(사람 11/23): 영상이 열리면 영상만 — 링크 칸·추천 목록·안내 줄은 숨기고 '다른 곡'을 누를 때만 다시 보임
  const videoOnly = (on) => panel.classList.toggle('video-only', on);
  change.addEventListener('click', () => videoOnly(false));
  for (const p of PICKS) {
    const o = document.createElement('option');
    o.value = p.id;
    o.textContent = `${p.title} — ${p.artist}`;
    picks.append(o);
  }

  let shown = null; // 지금 플레이어의 { id, start }
  /** 플레이어 열기(자동 재생 없음 — 본인이 플레이어에서 재생) */
  let bridge = null; // #312 ⓑ 지금 플레이어와 주고받는 길(my-youtube.js createYtBridge)
  let helloTimer = 0;
  const open = (v) => {
    msg.textContent = '';
    if (!needsReopen(shown, v)) return;
    const f = document.createElement('iframe');
    f.width = String(PLAYER.width);
    f.height = String(PLAYER.height);
    f.src = embedUrl(v, globalThis.location?.origin ?? '');
    // 준비 신호(onReady)를 받은 뒤에 지금 게임 음량을 적용(Codex 1/2 ①) — 그 전 명령은 대기열
    clearInterval(helloTimer);
    bridge = createYtBridge((m) => f.contentWindow?.postMessage(m, YT_ORIGIN));
    bridge.send('setVolume', [ytVolume(volumeGain())]);
    f.addEventListener('load', () => {
      const b = bridge;
      let n = 0;
      clearInterval(helloTimer);
      b.hello();
      helloTimer = setInterval(() => { if (b.ready || ++n >= YT_HELLO.tries || b !== bridge) clearInterval(helloTimer); else b.hello(); }, YT_HELLO.everyMs);
    });
    f.title = 'YouTube 플레이어';
    f.allow = PLAYER_ALLOW; // #300 ⑧ 전체 화면 권한 없음
    f.referrerPolicy = 'strict-origin-when-cross-origin';
    holder.replaceChildren(f);
    const was = shown;
    shown = { id: v.id, start: v.start ?? 0 };
    videoOnly(true);
    if (!was) onOpen();
  };
  /** 플레이어 없애기 = 재생 멈춤(배경 재생 금지) */
  const close = () => {
    holder.replaceChildren();
    clearInterval(helloTimer);
    bridge = null;
    const was = shown;
    shown = null;
    videoOnly(false);
    if (was) onClose();
  };

  // #312 ⓑ 게임 음량 슬라이더 → YouTube 음량(공식 IFrame Player API setVolume, 받는 곳은 YouTube 출처로만)
  function sendVolume() {
    bridge?.send('setVolume', [ytVolume(volumeGain())]);
  }
  // 플레이어의 답: YouTube 출처이고 지금 플레이어 창에서 온 것만
  globalThis.addEventListener?.('message', (e) => {
    const frame = holder.querySelector('iframe');
    if (!bridge || e.origin !== YT_ORIGIN || !frame || e.source !== frame.contentWindow) return;
    bridge.receive(e.data);
  });

  // #300 ⑧ 영상을 누른 뒤 마우스가 게임 쪽으로 돌아오면 포커스를 게임으로(게임 F가 영상 전체 화면 단축키로 가지 않게)
  document.addEventListener?.('pointermove', (e) => { // 시험용 작은 document에는 없을 수 있음
    const frame = holder.querySelector('iframe');
    if (!shouldReturnFocus(document.activeElement, frame, e.target?.tagName === 'CANVAS', e.buttons)) return; // #312 ④ 3D 화면 위·단추 안 누름일 때만
    frame.blur();
    globalThis.window?.focus?.();
  }, { passive: true });

  toggle.addEventListener('click', () => {
    const on = panel.hidden;
    panel.hidden = !on;
    toggle.setAttribute('aria-expanded', String(on));
    if (!on) close();
  });
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const v = parseYouTube(input.value);
    if (!v) {
      msg.textContent = 'YouTube 영상 링크만 열 수 있어요';
      return;
    }
    picks.value = '';
    open(v);
  });
  picks.addEventListener('change', () => {
    if (!picks.value) return;
    input.value = '';
    open({ id: picks.value, start: 0 });
  });

  return {
    /** 플레이어 닫기(달 라디오를 켤 때, #281) — 패널은 펼친 그대로 */
    close,
    /** 게임 음량이 바뀜(#312 ⓑ) */
    setVolume: () => sendVolume(),
    /** 영상이 열려 있나(작은 창 판단, #312 ②③) */
    isOpen: () => shown !== null,
    stats: () => ({ open: !panel.hidden, video: shown?.id ?? null, start: shown?.start ?? null, videoOnly: panel.classList.contains('video-only') }),
  };
}
