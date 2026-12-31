// 달 라디오 화면 연결(#11): 켜기 버튼 · 공용 채널 고르기 · "지금 재생 중"(출처 표기 필수, 결정 010 덧붙임) · 딸깍 설정.
// 혼자 듣기는 YouTube 채널(#286)로 — 공용 곡 골라 듣기는 뺌(사람 11/23).
// #182(결정 018): 공용 = 채널 여러 개가 실제 시계로 계속 돎(channels.js, 계약 21절). 처음은 늘 '달빛', room은 곡을 고르지 않고
// 내가 듣는 채널 번호만 받아 LED 색을 맞춘다(onChannel). 고른 채널은 '내 설정 기억하기'를 켰을 때만 저장.
import { settingsStorage } from './settings-store.js'; // #169 내 설정 기억하기
import catalog from '../music/catalog.json';
import { buildChannels, channelMusicAt, sameMusic } from './channels.js';
import { CHANNELS, createMusicPreference, createMusicRadio, loadClickEnabled, saveClickEnabled } from './radio.js';
const { tracks, channels: channelList } = catalog;

function link(href, text) {
  const a = document.createElement('a');
  a.href = href;
  a.textContent = text;
  a.target = '_blank';
  a.rel = 'noopener noreferrer';
  return a;
}

/** "지금 재생 중" 한 줄. credit이 있으면 그 문구(작곡가·곡·연주·라이선스)를 그대로, 없으면 제목·작곡가·연주 */
export function nowPlayingText(track) {
  if (!track) return '';
  return track.credit
    ? `지금 재생 중 · ${track.title} — ${track.credit}`
    : `지금 재생 중 · ${track.title} — ${track.composer} · 연주 ${track.artist}`;
}

/** @param serverNow 서버 시각 추정(ms). room.serverNow(계약 4절 ping 보정). 없으면 브라우저 시각 */
/** onTurnOn: 사람이 달 라디오를 켬(버튼) — YouTube를 닫는 데 씀(#281 listen-switch.js) */
export function mountRadio({ serverNow = () => Date.now(), onChannel = () => {}, onTurnOn = () => {}, radioFactory = createMusicRadio } = {}) {
  const clock = { now: serverNow };
  const debugSync = new URLSearchParams(window.location.search).get('debug') === 'sync';
  const radio = radioFactory({ tracks, clock, debugSync });
  const storage = settingsStorage();
  const pref = createMusicPreference({ storage, radio }); // #180: 켜짐/꺼짐 기억, 입장 전에는 저장만

  const box = document.getElementById('radio');
  // #180의 설정 '공용 음악' 한 줄은 #169에서 뺌(라디오 버튼과 같은 조작이 두 군데) — 없으면 건너뜀
  const musicInput = document.getElementById('radio-music-on');
  const btn = document.getElementById('radio-music');
  const np = document.getElementById('now-playing');
  const chSel = document.getElementById('radio-channel');
  const channels = buildChannels(channelList, tracks);
  const CH_KEY = 'dalmeong.radioChannel';
  let ch = channels.find((c) => c.id === storage?.getItem(CH_KEY)) ?? channels.find((c) => c.id === 'moonlight') ?? channels[0]; // 기본: 달빛
  let lastMusic = null;
  for (const c of channels) {
    const o = document.createElement('option');
    o.value = c.id;
    o.textContent = c.name;
    chSel.append(o);
  }
  /** 지금 채널의 곡을 실제 시계로 계산해, 바뀌었을 때만 라디오에 알림(1초마다 + 채널 바꿀 때) */
  const tick = () => {
    const m = channelMusicAt(ch, clock.now());
    if (!m || sameMusic(m, lastMusic)) return;
    lastMusic = m;
    radio.setPublic(m);
    render();
  };
  /** LED 색: 듣는 채널 번호 */
  const reportChannel = () => onChannel(ch.index);

  const render = () => {
    btn.setAttribute('aria-pressed', String(radio.music));
    btn.textContent = `${CHANNELS.music} · ${radio.music ? '켜짐' : '꺼짐'}`;
    box.classList.toggle('on', radio.music);
    chSel.value = ch.id;
    const t = radio.nowTrack;
    np.replaceChildren();
    if (t) np.append(nowPlayingText(t), ' · ', link(t.license_url, t.license), ' · ', link(t.source_url, '출처'));
    if (musicInput) musicInput.checked = pref.shown();
  };
  /** 사람이 켜고 끔(라디오 버튼·설정): 기억해서 다음 접속도 같게(#180) */
  const setOn = (on) => {
    pref.set(on);
    render();
    if (on) onTurnOn();
  };
  btn.addEventListener('click', () => setOn(!radio.music));
  musicInput?.addEventListener('change', () => setOn(musicInput.checked));
  chSel.addEventListener('change', () => {
    const next = channels.find((c) => c.id === chSel.value);
    if (!next) return;
    ch = next;
    storage?.setItem(CH_KEY, ch.id);
    tick(); // 새 채널의 곡으로 바꿈(듣던 곡은 3초 잦아든 뒤)
    reportChannel();
    render();
  });
  render();
  tick();
  reportChannel();
  setInterval(tick, 1000);

  const clickInput = document.getElementById('radio-click');
  clickInput.checked = loadClickEnabled(storage);
  radio.setClick(clickInput.checked);
  clickInput.addEventListener('change', () => {
    radio.setClick(clickInput.checked);
    saveClickEnabled(storage, clickInput.checked);
  });

  return {
    /** 지금 채널의 곡(catalog.json 곡 한 줄) 또는 null — 표정 소리 조성(#274) */
    currentTrack: () => radio.currentTrack(),
    /** 입장 클릭 안에서 한 번(#180): 켜짐으로 기억돼 있으면(처음은 켜짐) 공용 음악이 저절로 아주 천천히 */
    autoStart() {
      pref.autoStart();
      render();
    },
    resync() { tick(); radio.resync(); },
    // #281 듣기 채널 전환: YouTube가 열린 동안 잠깐 멈췄다 다시(켜짐/꺼짐 기억은 그대로)
    isOn: () => radio.music,
    pause() { radio.setMusic(false); render(); },
    resume() { radio.setMusic(true); render(); },
    stats: () => radio.stats(),
  };
}
