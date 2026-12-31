// '내 음악' YouTube(#182, 사람 11/22 확정): 링크를 붙여 넣으면 나만 듣는 YouTube 플레이어.
// 정책(docs/research/dalmeong_music_choice.md 3절): 플레이어 200×200 이상 보이게, 앞에 덮개 없음, 자동 재생 없음(본인이 플레이어에서 재생),
// 광고를 막거나 고치지 않음, 오디오를 따로 빼지 않음, 패널을 닫으면 플레이어를 없애 재생도 멈춤(배경 재생 금지).
// 이 파일은 화면 없이 시험할 수 있는 부분(링크 → 영상 id·시작 초, 임베드 주소)만.

/** YouTube 영상 id: 영문·숫자·_·- 11자 */
const ID = /^[A-Za-z0-9_-]{11}$/;
/** 받아 주는 YouTube 주소(그 밖 사이트는 거부) */
const HOSTS = new Set(['youtube.com', 'www.youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtu.be', 'www.youtube-nocookie.com', 'youtube-nocookie.com']);
/** 주소 길에서 id가 바로 뒤에 오는 앞부분 */
const PATH_KINDS = ['embed', 'shorts', 'live', 'v'];

/** 플레이어 크기(px). YouTube 최소 200×200(Required Minimum Functionality) — 둘 다 그 이상 */
export const PLAYER = { width: 300, height: 200 };

/** '1h2m3s'·'90s'·'90' → 초(정수, 0 이상). 알아볼 수 없으면 0 */
export function parseStart(t) {
  if (!t) return 0;
  if (/^\d+$/.test(t)) return Number(t);
  const m = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(t);
  if (!m || (!m[1] && !m[2] && !m[3])) return 0;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0);
}

/**
 * 붙여 넣은 글 → { id, start } 또는 null(YouTube 영상이 아님).
 * 받는 꼴: watch?v=ID · youtu.be/ID · /embed/ID · /shorts/ID · /live/ID · music.youtube.com/watch?v=ID · id 11자만.
 * 시작 위치 t=(초 또는 1m30s)는 살리고, 목록(list=)은 무시(영상 한 개만).
 */
export function parseYouTube(text) {
  const s = String(text ?? '').trim();
  if (ID.test(s)) return { id: s, start: 0 };
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    return null;
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
  const host = url.hostname.toLowerCase();
  if (!HOSTS.has(host)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  let id = null;
  if (host === 'youtu.be') id = parts[0] ?? null;
  else if (parts[0] === 'watch') id = url.searchParams.get('v');
  else if (PATH_KINDS.includes(parts[0])) id = parts[1] ?? null;
  if (!id || !ID.test(id)) return null;
  return { id, start: parseStart(url.searchParams.get('t') ?? url.searchParams.get('start')) };
}

/**
 * 임베드 주소: 자동 재생 없음(본인이 플레이어에서 누름), 관련 영상은 같은 채널만, 휴대폰에서 화면 안 재생.
 * #300 ⑧ 갑자기 전체 화면 막기(YouTube 공식 player_parameters): disablekb=1 "the player to not respond to keyboard controls"
 * ([f] = 전체 화면, 방향키 = 음량·건너뛰기 — 게임 F·방향키가 영상으로 들어가지 않게), fs=0 "prevents the fullscreen button from displaying"
 */
export function embedUrl({ id, start = 0 }, origin = '') {
  const q = new URLSearchParams({ rel: '0', playsinline: '1', disablekb: '1', fs: '0' });
  if (start > 0) q.set('start', String(start));
  // #312 ⓑ 게임 음량 슬라이더로 음량(setVolume): IFrame Player API 켜기 + 우리 주소(origin, 공식 문서: enablejsapi=1이면 늘 지정)
  if (origin) { q.set('enablejsapi', '1'); q.set('origin', origin); }
  return `https://www.youtube.com/embed/${id}?${q}`;
}

/** 플레이어 iframe allow: 전체 화면 권한 없음(#300 ⑧ — 두 번 눌러 전체 화면도 막힘) */
export const PLAYER_ALLOW = 'encrypted-media; picture-in-picture';

/**
 * #300 ⑧ 영상 조작 뒤 게임으로 포커스 되돌리기: 플레이어(iframe)에 포커스가 있는 채로 마우스가 게임 쪽으로 돌아오면(부모 문서가
 * pointermove를 받음 — 플레이어 위에서는 받지 않음) 되돌림. 영상 위에서 조작하는 동안은 건드리지 않음.
 * #300 ⑦ 음량 막대를 조절하다 마우스가 플레이어 아래 가장자리를 살짝
 * 벗어나도 포커스를 빼앗지 않음(빼앗으면 YouTube 음량 막대가 접혀 사라짐). 창 밖(게임 화면)으로 나갔을 때만 되돌림
 */
export const shouldReturnFocus = (active, frame, overGame = true, buttons = 0) => !!frame && active === frame && !!overGame && !buttons;
// #312 ④(#301 수정이 효과 없던 이유): 라디오 창 바로 아래는 단추 줄(#side-buttons)·dock이라 '창 밖'이 곧 게임 화면이 아니었음 —
// 음량 막대에서 마우스를 아래로 내리면 단추 줄 위에서 포커스를 빼앗아 YouTube 음량 막대가 접힘. 이제 3D 화면(캔버스) 위에서만,
// 그리고 마우스 단추를 누른 채(음량 막대를 끌며 밖으로 나감)가 아닐 때만 되돌림. overGame = pointermove 대상이 캔버스인지

/**
 * Codex 검토 1/2 지적 1: 플레이어(IFrame API)는 준비되기 전 명령을 버림 — iframe 'load'는 준비 신호가 아님.
 * 공식 YT.Player 라이브러리가 쓰는 postMessage 약속: 부모가 {event:'listening'}을 보내면 플레이어가 'onReady'·'initialDelivery'로 답함.
 * 그 답을 받기 전 명령은 대기열(같은 명령은 마지막 것만), 받으면 차례로 보냄. post(msg)는 iframe.contentWindow.postMessage
 */
export const YT_READY_EVENTS = ['onReady', 'initialDelivery'];
export const YT_HELLO = { everyMs: 500, tries: 40 }; // 'listening'을 0.5초마다 최대 20초
export function createYtBridge(post) {
  let ready = false;
  const queue = [];
  return {
    get ready() { return ready; },
    get queued() { return queue.length; },
    hello: () => post(JSON.stringify({ event: 'listening', id: 1, channel: 'widget' })),
    send(func, args = []) {
      const msg = ytCommand(func, args);
      if (ready) { post(msg); return; }
      const i = queue.findIndex((q) => q.func === func);
      if (i >= 0) queue.splice(i, 1);
      queue.push({ func, msg });
    },
    /** 플레이어가 보낸 메시지(문자열 JSON). 준비 신호면 대기열을 보내고 true */
    receive(raw) {
      let d = raw;
      if (typeof raw === 'string') { try { d = JSON.parse(raw); } catch { return false; } }
      if (ready || !d || !YT_READY_EVENTS.includes(d.event)) return false;
      ready = true;
      for (const q of queue.splice(0)) post(q.msg);
      return true;
    },
  };
}

/** YouTube 플레이어가 받아들이는 명령 한 줄(IFrame Player API의 postMessage 형식). func 예: 'setVolume', 'pauseVideo' */
export const ytCommand = (func, args = []) => JSON.stringify({ event: 'command', func, args });

/** #312 ⓑ 게임 음량 → YouTube 음량(0~100 정수): 게임 소리와 같은 규칙 = 전체 × '노래·우주 소리'(둘 다 제곱 곡선, volume.js) */
export function ytVolume(gain) {
  const g = Number.isFinite(gain) ? Math.min(1, Math.max(0, gain)) : 0;
  return Math.round(g * 100);
}

/**
 * #312 ②③ 플레이어를 작은 창으로 따로 보일지: 영상이 열려 있는데 라디오 창으로는 보이지 않을 때 — 창을 닫음(단추),
 * 화면만 보기(H), 설정 패널이 라디오 줄을 덮음(dock-under). YouTube 정책: 보이지 않는 플레이어로 재생 금지·플레이어 앞 덮개 금지
 */
export function miniPlayer({ open, radioOpen, screenOnly = false, dockUnder = false }) {
  return !!open && (!radioOpen || !!screenOnly || !!dockUnder);
}

/** 플레이어를 새로 열어야 하나: 열린 것이 없거나, 영상이 다르거나, 같은 영상이라도 시작 초가 다르면(t= 링크를 다시 붙여 넣음) */
export function needsReopen(shown, v) {
  return !shown || shown.id !== v.id || (shown.start ?? 0) !== (v.start ?? 0);
}
