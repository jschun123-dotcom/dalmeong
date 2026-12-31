// 달 라디오(#11): '공용 음악'을 켜면 모두가 듣는 곡이 8초에 걸쳐 서서히(결정 008·011).
// #180(Q111): 입장하면 공용 음악이 저절로, 18초에 걸쳐 아주 천천히(autoStart). 끄면 기억해서 다음 접속도 고요(결정 004의 고요는 끈 사람에게).
// 끄면 3초에 걸쳐 잦아듦. 켜고 끌 때만 아주 작은 딸깍 한 번(설정에서 끔). 계속되는 잡음은 없음(결정 011).
// 공용 채널(계약 12절): room이 고른 곡 {track_id, started_at_ms}의 지금 위치를 듣는다. 켤 때 그 지점으로 옮기고,
// 2초마다 비교해 100 ms 넘으면 맞춘다(4절 규칙). 곡이 끝나면 3초 쉼 뒤 room이 알린 다음 곡이 8초 페이드 인.
// 혼자 듣기는 YouTube 채널(#286)로 — 이 라디오는 공용 채널만(사람 11/23).
// 채널 이름: '공용 음악'(이 파일), '외부 마이크'(파도 소리, PR #55 sea-sound.js). 같은 페이드 길이(8초/3초)를 쓴다.
import { CHECK_INTERVAL_MS, CORRECT_THRESHOLD_MS, isValidMusic, nextSeekLeadMs, publicPosition } from './music-sync.js';
import { getHelmetAudio } from './helmet-audio.js';

export const RADIO = {
  fadeInSec: 8, // 켤 때 서서히
  autoFadeInSec: 18, // 입장하면 저절로 켜질 때(#180, 사람 15~20초): 더 천천히
  fadeOutSec: 3, // 끌 때
  musicGain: 0.75, // 목표 음량(0~1). #202 ⑤(사람 11/21 밤 '약 1.5배'): 0.5 → 0.75. 음량 슬라이더는 그 위에 곱함
  clickGain: 0.03, // 딸깍: 아주 작게
  clickSec: 0.018,
};

export const CHANNELS = { music: '공용 음악', mic: '외부 마이크' };

/** 입장 직후 상태: 음악 꺼짐(고요), 딸깍 소리는 켜짐(설정에서 끔) */
export function initialRadioState() {
  return { music: false, click: true };
}

/** 켜기·끄기 때 음량 변화 계획. 중간에 바꾸면 지금 음량에서 출발. fadeInSec: 켤 때 길이(입장 자동 켜기는 autoFadeInSec) */
export function fadePlan(on, currentGain, cfg = RADIO, fadeInSec = cfg.fadeInSec) {
  return on
    ? { from: currentGain, to: cfg.musicGain, durationSec: fadeInSec }
    : { from: currentGain, to: 0, durationSec: cfg.fadeOutSec };
}

// #180: 공용 음악 켜짐/꺼짐을 기억(라디오 버튼·설정에서 바꾼 값). 저장이 없으면 켜짐 = 입장하면 저절로
const MUSIC_KEY = 'dalmeong.radioMusic';
export function loadMusicEnabled(storage) {
  try {
    return storage?.getItem(MUSIC_KEY) !== '0';
  } catch {
    return true;
  }
}
export function saveMusicEnabled(storage, on) {
  try {
    storage?.setItem(MUSIC_KEY, on ? '1' : '0');
  } catch {
    /* 저장 못 하면 이번만 */
  }
}

/**
 * 공용 음악 켜짐/꺼짐의 규칙(#180, 화면 radio-ui.js가 씀). radio = createMusicRadio의 결과(가짜로 바꿔 시험).
 * - 입장 전: 설정에서 바꾸면 저장만(소리 없음). 입장 클릭 안에서 autoStart → 기억이 켜짐이면 저절로 아주 천천히
 * - 입장 뒤: 라디오 버튼·설정에서 켜고 끄면 바로 바뀌고 기억(다음 접속도 같게)
 */
export function createMusicPreference({ storage, radio }) {
  let entered = false;
  return {
    /** 설정 체크·버튼에 보일 값: 입장 전은 기억한 값, 뒤는 지금 상태 */
    shown: () => (entered ? radio.music : loadMusicEnabled(storage)),
    autoStart() {
      entered = true;
      radio.autoStart(loadMusicEnabled(storage));
    },
    set(on) {
      saveMusicEnabled(storage, on);
      if (entered) radio.setMusic(on);
    },
  };
}

/** 계획의 t초 뒤 음량(직선). Web Audio linearRampToValueAtTime과 같은 모양 */
export function gainAt(plan, tSec) {
  if (plan.durationSec <= 0 || tSec >= plan.durationSec) return plan.to;
  if (tSec <= 0) return plan.from;
  return plan.from + (plan.to - plan.from) * (tSec / plan.durationSec);
}

const CLICK_KEY = 'dalmeong.radioClick';
export function loadClickEnabled(storage) {
  try {
    return storage?.getItem(CLICK_KEY) !== '0';
  } catch {
    return true;
  }
}
export function saveClickEnabled(storage, on) {
  try {
    storage?.setItem(CLICK_KEY, on ? '1' : '0');
  } catch {
    /* 저장 못 하면 이번만 */
  }
}

/**
 * 달 라디오 음악. 브라우저 전용(Audio, AudioContext). 켜기는 사용자 클릭 안에서 불러야 소리가 허락된다.
 * 페이드 인(8초)은 **소리가 실제로 나기 시작할 때**('playing') 시작한다. 받는 동안은 음량 0 — 첫 로딩이 8초보다
 * 길어도 갑자기 큰 소리로 시작하지 않는다. 받는 중에 끄면 소리 없이 멈춘다.
 * 공용 채널을 바꾸면 듣던 곡이 3초에 걸쳐 잦아든 뒤 새 곡이 8초에 걸쳐 커진다(갑작스러운 변화 없음).
 * @param {{ tracks: {track_id: string, file: string}[], clock: {now: () => number}, debugSync?: boolean }} opt
 *   tracks: web/music/catalog.json. clock.now(): 서버 시각 추정(ms, room.serverNow — 4절 ping 보정).
 *   나머지 인자는 테스트용 바꿔 끼우기
 */
export function createMusicRadio({
  tracks,
  clock,
  debugSync = false,
  createAudio = () => new Audio(),
  AudioContextCtor = typeof window !== 'undefined' ? window.AudioContext || window.webkitAudioContext : undefined,
  doc = typeof document !== 'undefined' ? document : undefined,
  timers = globalThis,
}) {
  const byId = new Map(tracks.map((t) => [t.track_id, t]));
  const state = initialRadioState();
  const audio = createAudio();
  audio.preload = 'none'; // 켜기 전에는 받지 않음
  let ctx = null;
  let helmet = null;
  let gain = null;
  let plan = { from: 0, to: 0, durationSec: 0 };
  let planStart = 0;
  let syncTimer = 0;
  let pauseTimer = 0;
  let startTimer = 0; // 곡 사이 쉼이 끝나는 때
  let switchTimer = 0; // 채널을 바꿀 때 잦아든 뒤
  let waitingToStart = false; // 켰지만 아직 소리가 나기 전(받는 중): 음량 0으로 두고 'playing'에서 페이드 시작
  let leadMs = 0;
  let pendingLead = false;
  let corrections = 0;
  let lastDiff = null;
  let pub = null; // 지금 채널의 곡(12절 모양, 계약 21절). 아직 모르면 null → 소리 없음
  let loadedId = null; // audio.src에 넣은 곡
  let playingKey = null; // 재생 중(또는 받는 중)인 것: 'pub:<id>:<started_at>'
  let fadeInSec = RADIO.fadeInSec; // 다음에 켜질 때 길이: 사람이 켜면 8초, 입장 자동 켜기는 18초(#180)

  function ensureAudioGraph() {
    if (ctx) return;
    // #70: 헬멧 버스의 '음악' 채널로(음량 슬라이더·헬멧 안 소리). 오디오를 못 쓰면 예전처럼 따로
    helmet = getHelmetAudio();
    if (helmet) ctx = helmet.context();
    else ctx = new AudioContextCtor();
    gain = ctx.createGain();
    gain.gain.value = 0;
    ctx.createMediaElementSource(audio).connect(gain).connect(out());
  }
  const out = () => (helmet ? helmet.input('music') : ctx.destination);

  function currentGain() {
    return ctx ? gainAt(plan, ctx.currentTime - planStart) : 0;
  }

  function hold(value) {
    if (!ctx) return;
    const now = ctx.currentTime;
    plan = { from: value, to: value, durationSec: 0 };
    planStart = now;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(value, now);
  }

  function ramp(on) {
    const now = ctx.currentTime;
    plan = fadePlan(on, currentGain(), RADIO, fadeInSec);
    planStart = now;
    gain.gain.cancelScheduledValues(now);
    gain.gain.setValueAtTime(plan.from, now);
    gain.gain.linearRampToValueAtTime(plan.to, now + plan.durationSec);
  }

  function click() {
    if (!state.click || !ctx) return;
    // 짧은 노이즈 한 조각 → 낮은 필터 → 빠르게 줄어듦: 날카롭지 않은 '딸깍'
    const len = Math.round(ctx.sampleRate * RADIO.clickSec);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (len / 5));
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    const g = ctx.createGain();
    g.gain.value = RADIO.clickGain;
    src.connect(lp).connect(g).connect(out());
    src.start();
  }

  /** 지금 채널에서 들어야 할 곡과 그 열쇠. 목록에 없는 track_id·공용 곡을 아직 모르면 null(소리 없음) */
  function wanted() {
    if (!pub) return null;
    const track = byId.get(pub.track_id);
    return track ? { track, key: `pub:${pub.track_id}:${pub.started_at_ms}` } : null;
  }

  function silence() {
    timers.clearTimeout(startTimer);
    const starting = waitingToStart; // 받는 중: 이미 보낸 play 요청을 멈춰야 늦게 소리가 나지 않음
    waitingToStart = false;
    playingKey = null;
    hold(0);
    if (starting || !audio.paused) audio.pause();
  }

  /** 공용 곡의 지금 위치로 옮김(소리가 다시 나기까지 늦는 만큼 앞당김) */
  function seekPublic(posMs) {
    audio.currentTime = Math.max(0, posMs + leadMs) / 1000;
    pendingLead = true;
    corrections++;
  }

  /** 소리가 안 나는 상태에서 시작: 음량 0으로 두고 'playing'에서 8초 페이드 */
  function begin(w, posMs) {
    if (loadedId !== w.track.track_id) {
      loadedId = w.track.track_id;
      audio.src = w.track.file;
    }
    audio.loop = false; // 공용: 끝나면 채널 일정의 다음 곡
    waitingToStart = true;
    playingKey = w.key;
    hold(0);
    seekPublic(posMs);
    audio.play().catch(() => { /* 받기 실패 등: 조용히 */ });
  }

  /** 켜져 있을 때 지금 들어야 할 것을 튼다. 쉼이면 시작 시각에 다시 부름, 끝났으면 다음 곡(music)을 기다림 */
  function start() {
    timers.clearTimeout(startTimer);
    if (!state.music) return;
    const w = wanted();
    if (!w) return silence();
    const { phase, posMs } = publicPosition(clock.now(), pub);
    if (phase === 'gap') {
      silence();
      startTimer = timers.setTimeout(start, -posMs);
      return;
    }
    if (phase === 'ended') return silence();
    begin(w, posMs);
  }

  /** 비교: 100 ms 넘게 어긋났으면 맞춤. 2초마다, 재생 시작·탭 복귀·서버 시계 갱신 때 바로 */
  function check() {
    if (!state.music || !pub) return;
    if (audio.paused || audio.seeking || audio.readyState < 2) return;
    const { phase, posMs } = publicPosition(clock.now(), pub);
    if (phase !== 'play') return; // 끝·쉼은 'ended'와 start가 맡음
    const mine = audio.currentTime * 1000;
    lastDiff = posMs - mine;
    if (pendingLead) {
      leadMs = nextSeekLeadMs(leadMs, lastDiff);
      pendingLead = false;
    }
    if (Math.abs(lastDiff) > CORRECT_THRESHOLD_MS) seekPublic(posMs);
  }

  /** 들어야 할 것이 바뀜(새 공용 곡·채널 변경): 소리가 나고 있으면 3초에 걸쳐 잦아든 뒤 새로 시작 */
  function switchToWanted() {
    timers.clearTimeout(switchTimer);
    if (!state.music) return;
    const w = wanted();
    if (w && w.key === playingKey) return check(); // 같은 것(재접속 welcome 등): 위치만 맞춤
    const sounding = !audio.paused && !waitingToStart && currentGain() > 0.001;
    if (!sounding) {
      silence();
      start();
      return;
    }
    ramp(false);
    switchTimer = timers.setTimeout(() => {
      silence();
      start();
    }, RADIO.fadeOutSec * 1000 + 100);
  }

  audio.addEventListener('playing', () => {
    if (waitingToStart && state.music) {
      waitingToStart = false;
      ramp(true); // 소리가 실제로 나기 시작한 지금부터 8초(입장 자동 켜기는 18초)
      fadeInSec = RADIO.fadeInSec; // 18초는 처음 한 번만: 다음 곡·채널 바꾸기는 예전처럼 8초
    }
    check();
  });
  audio.addEventListener('ended', () => {
    // 곡이 끝남: 3초 쉼 뒤 채널의 다음 곡. 이미 알렸으면 쉼만큼 기다렸다 시작
    playingKey = null;
    start();
  });
  doc?.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'visible') check();
  });

  if (debugSync) {
    // 계약 4절 측정 방법: 1초마다 {wall_ms, pos_ms}
    timers.setInterval(() => {
      if (!audio.paused) console.log(JSON.stringify({ wall_ms: Date.now(), pos_ms: Math.round(audio.currentTime * 1000) }));
    }, 1000);
  }

  /** auto: 입장할 때 저절로 켜기(#180) — 딸깍 없이, 소리가 나기 시작하면 autoFadeInSec에 걸쳐. 사람이 켜고 끄면 8초·3초 */
  function setMusic(on, { auto = false } = {}) {
    if (on === state.music) return;
    state.music = on;
    fadeInSec = auto ? RADIO.autoFadeInSec : RADIO.fadeInSec;
    ensureAudioGraph();
    ctx.resume();
    if (!auto) click();
    timers.clearTimeout(pauseTimer);
    timers.clearTimeout(switchTimer);
    if (on) {
      const w = wanted();
      if (audio.paused || !w || w.key !== playingKey) {
        start(); // 아직 소리가 안 남(처음·멈춘 뒤): 받는 동안 0으로 두고 'playing'에서 페이드 시작
      } else {
        ramp(true); // 잦아드는 중에 다시 켬: 지금 음량에서 바로 올라감
      }
      timers.clearInterval(syncTimer);
      syncTimer = timers.setInterval(check, CHECK_INTERVAL_MS);
    } else if (waitingToStart || audio.paused) {
      // 받는 중·쉼 중에 끔: 소리가 난 적 없으니 페이드 없이 멈춤
      timers.clearInterval(syncTimer);
      silence();
    } else {
      timers.clearTimeout(startTimer);
      ramp(false);
      // 다 잦아든 뒤 멈춤(받기·계산 아낌). 다시 켜면 그때의 계산값으로 옮겨 이어 들음
      pauseTimer = timers.setTimeout(() => {
        if (state.music) return;
        timers.clearInterval(syncTimer);
        silence();
      }, RADIO.fadeOutSec * 1000 + 100);
    }
  }

  return {
    setMusic,
    /** 입장 클릭 안에서 한 번(#180): 켜기로 기억돼 있으면 저절로 아주 천천히. 곡을 받는 동안·곡을 아직 모르면 조용히 */
    autoStart(enabled) {
      if (enabled) setMusic(true, { auto: true });
    },
    /** room이 알린 공용 곡(welcome.music·music 이벤트, 계약 12절). 모양이 틀리면 무시 */
    setPublic(m) {
      if (!isValidMusic(m)) return;
      pub = { track_id: m.track_id, started_at_ms: m.started_at_ms, duration_ms: m.duration_ms };
      switchToWanted();
    },
    /** 서버 시계 차이가 새로 정해졌을 때(room 접속·재접속·ping): 2초를 기다리지 않고 바로 비교해 맞춤(4절) */
    resync: check,
    setClick: (on) => { state.click = on; },
    get music() { return state.music; },
    /** 지금 채널에서 들리는(들릴) 곡. '지금 재생 중' 표기용 */
    get nowTrack() { return wanted()?.track ?? null; },
    /** 지금 채널에서 들어야 할 곡(catalog.json 곡 한 줄) 또는 null — 표정 소리 조성(#274) */
    currentTrack: () => wanted()?.track ?? null,
    stats: () => ({
      music: state.music,
      trackId: wanted()?.track.track_id ?? null,
      gain: Number(currentGain().toFixed(3)),
      posMs: Math.round(audio.currentTime * 1000),
      targetMs: pub ? Math.round(publicPosition(clock.now(), pub).posMs) : null,
      lastDiffMs: lastDiff === null ? null : Math.round(lastDiff),
      leadMs: Math.round(leadMs),
      corrections,
      waitingToStart,
    }),
  };
}
