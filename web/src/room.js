// 화면 ↔ room 연결 (#10). main.js는 createRoom → 입장 때 start() → 매 프레임 update()만 부른다.
//   - 내 우주복을 WASD·방향키로 걷고 Space로 낮은 중력 점프(motion.js, #69), 시점은 3인칭 기본·V로 1인칭 0.5초 전환(view.js)
//   - 10Hz로 move, 표정(버튼·숫자키 1~6)을 face로 보냄. 스냅샷으로 다른 사람 아바타(avatars.js)
//   - 연결 띠: 끊기면 "다시 잇는 중", 가득 차면 안내, room이 없으면 "혼자 모드"(잠깐 보이고 사라짐). 짧은 끊김에는 띠를 띄우지 않음(느긋함)
//     띠는 api 끊김(net-line.js)과 하나를 같이 쓴다(conn-band.js, #196 사람 11/21) — main이 mountConnBand로 만들어 넘김
import { settingsStorage } from './settings-store.js'; // #169 내 설정 기억하기
import './room.css';
import { createConnBand } from './conn-band.js';
import { createRoomClient } from './room-client.js';
import { createSeatPose } from './seat-pose.js';
import { createAvatars, createSelfSuit, setVisorSceneCaptured, stepSit } from './avatars.js';
import { myPose, nearestFreeSeat, seatLayout, seatLift, seatSway, sitFor, swaySeatNext, takenSeats } from './seats.js';
import { AVATAR_SCALE, SUIT_BASE } from './avatar-scale.js';
import { createSeatView } from './seat-view.js';
import { VIEW, cameraPosition, clampTele, createViewState, fovScale, stepView, toggleView, viewBlend, wheelView } from './view.js';
import { breathSecAt, createBreathClock, stepBreathClock } from './shared-breath.js';
import { followFactor } from './look.js';
import { INTERP_DELAY_MS } from './room-sync.js';
import { createFaceQueue, createSoundLimiter, movedSince, pushFace, tickFace, trySound } from './face-queue.js';
import { FACE_IDS, FACES, createLedPlayer, drawLed, restFrame } from './led-faces.js';
import catalog from '../music/catalog.json';
import { buildChannels, ledColorFor } from './channels.js';
import { faceSoundMs, playFaceSound } from './face-sound.js';
import { createMotionState, stepMotion } from './motion.js';
import * as THREE from 'three';
import { createJetGas, createJetHiss, createJetState, jetThrust, stepJetState } from './jet.js';
import { getHelmetAudio } from './helmet-audio.js';
import { bodyTurnStep, headYaw, relYaw, stepHead, walkRel, wrap } from './head-turn.js';
// 바닥 = 바다 돔 땅(언덕 + 해변, PR #55). 화면 메시와 같은 식(잔 굴곡 포함)에서 발 둘레 가장 높은 곳(#69: 경사에서 묻히지 않게)
import { footHeight, landHeight } from './land-height.js';
import { spawnPoint } from './walk-area.js';
import { resetTourMotion } from './bench-tour-state.js';
const { channels: channelList, tracks: trackList } = catalog;

// yaw = 몸 방향(부츠 밑면 모서리가 몸과 함께 돎). 모르면 0
const groundHeight = (x, z, yaw = 0) => footHeight(x, z, landHeight, yaw);

const MOVE_EVERY_MS = 100; // 계약: 클라이언트 10Hz, 바뀔 때만
const BAND_DELAY_MS = { connecting: 3000, reconnecting: 1500, full: 0, solo: 2000 };
const SOLO_BAND_MS = 6000; // 혼자 모드 안내는 잠깐만
const OTHERS_FADE_AFTER_MS = 4000; // 오래 끊기면 다른 사람 아바타를 천천히 지움
const TURN_TAU = 0.35; // 몸이 걷는 방향으로 천천히 돎(초)
const SIT_EYE_DROP = sitFor(AVATAR_SCALE).eyeDrop; // 앉으면 눈이 내려가는 높이(m), 배율과 무관(seats.js)
const HIDE_SELF_AT = 0.85; // 1인칭으로 이만큼 넘어가면 내 몸을 숨김(카메라가 헬멧 안)
const KEYS = {
  KeyW: ['forward', 1], ArrowUp: ['forward', 1], KeyS: ['forward', -1], ArrowDown: ['forward', -1],
  KeyD: ['right', 1], ArrowRight: ['right', 1], KeyA: ['right', -1], ArrowLeft: ['right', -1],
};

function el(tag, props = {}, parent = document.body) {
  const e = Object.assign(document.createElement(tag), props);
  parent.append(e);
  return e;
}
const storage = settingsStorage();
const typing = (e) => e.target instanceof Element && e.target.matches('input, select, textarea');

/** 위 가운데 연결 띠(room 상태 + api 끊김, #196). main이 room보다 먼저 만들어 예보 쪽과 createRoom에 같이 넘긴다 */
export function mountConnBand() {
  const e = el('div', { id: 'room-band', role: 'status' });
  e.setAttribute('aria-live', 'polite');
  return createConnBand(e);
}

export function createRoom({ scene, camera, look, settings, eyeHeight = 1.7, visorEnv = () => null, onClock = () => {}, onMusic = () => {}, camOffset = () => ({ yaw: 0, pitch: 0 }), camApproach = (cam) => cam, band = mountConnBand() }) {
  const ledChannels = buildChannels(channelList, trackList);
  const ledColor = (ch) => ledColorFor(ledChannels, ch);
  let myColor = ledColor(0); // #182: 내가 듣는 채널 색(처음은 달빛)
  let myColorDirty = false;
  const seatOf = seatLayout(); // #168 흔들림 계산용(아래 seats와 같은 배치)
  // 다른 사람: 흔들림(움직임 줄이기면 없음) + 경사에서 사물 높이에 맞추는 올림(늘, Codex cb316f2 지적 1)
  const seatMove = (seat, ms, { reduced = false, yaw = 0 } = {}) => {
    const st = seatOf[seat];
    if (!st) return null;
    const sw = reduced ? { dx: 0, dy: 0, dz: 0 } : seatSway(st, ms / 1000);
    return { ...sw, dy: sw.dy + seatLift(st, (x, z) => groundHeight(x, z, yaw), landHeight) };
  };
  const avatars = createAvatars(scene, { groundHeight, seatSway: seatMove, ledColor });
  const self = createSelfSuit(scene);
  const view = createViewState('third');
  document.body.dataset.view = view.mode;
  // 시작 자리는 사람마다 언덕 위 한 줄에서 하나(#193: 모두 (0,0)이면 남의 우주복이 내 카메라 바로 앞에 크게 보임)
  const spawn = spawnPoint();
  const walk = createMotionState(spawn.x, spawn.z, groundHeight(spawn.x, spawn.z));
  let jumpPressed = false; // Space를 누른 순간 한 번(다음 프레임에 씀)
  let spaceSince = null; // Space를 누르기 시작한 시각(ms) — 공중에서 새로 누르면 분사 둥실(#157·#281)
  let jetting = false;
  const jetState = createJetState(); // 2단 점프식(공중 한 번·최대 1초·땅에서 충전, #274)
  const jetGas = createJetGas(THREE, scene);
  const jetHiss = createJetHiss(getHelmetAudio);
  const jetSources = [];
  let bodyYaw = look.yaw;
  let headAngle = 0; // 몸 기준 고개 각도(head-turn.js), 다른 사람에게 move.head로
  let headRel = 0; // 몸 기준 시선 각도를 이어 센 값(±180°를 넘어도 튀지 않게, head-turn.js relYaw)
  const pressed = new Set();
  const limiter = createSoundLimiter();
  let soundOn = storage?.getItem('dalmeong.faceSound') !== 'off';
  let started = false;
  // ── 머물 자리 (#71): 빈자리가 은은히 빛나고 F로 앉기·일어서기. 걸으면(WASD) 일어남 ──
  const seats = seatLayout();
  const seatView = createSeatView(scene, seats, landHeight);
  const breathClock = createBreathClock();
  let breathSec = 0;
  let taken = new Set(); // 다른 사람이 앉은 자리(스냅샷)
  let mySeat = null; // 화면에 보이는 내 자리 = seatPose.seat(앉기는 서버 승인 뒤, 서기는 바로)
  let sitAmt = 0;
  let swaySeat = null; // 흔들림을 따를 자리: 일어서는 0.8초 동안에도 앉았던 자리(튀지 않게 sitAmt만큼 줄여 감)

  // ── 화면 요소 (index.html은 건드리지 않고 여기서 만든다) ──
  const bar = el('div', { id: 'room-faces' });
  bar.setAttribute('role', 'group');
  bar.setAttribute('aria-label', '헬멧 표정');
  const myCanvas = el('canvas', { id: 'room-myvisor', width: 208, height: 112, title: '내 헬멧' }, bar);
  const myCtx = myCanvas.getContext('2d');
  const buttons = el('div', { className: 'faces' }, bar);
  for (const id of FACE_IDS) {
    const b = el('button', { type: 'button', title: `${FACES[id].name} (${id})` }, buttons);
    b.setAttribute('aria-label', FACES[id].name);
    const c = el('canvas', { width: 104, height: 56 }, b);
    const preview = restFrame(id);
    drawLed(c.getContext('2d'), Float32Array.from(preview.g.flat(), (v) => Math.min(1, v * 0.9)), { pitch: 8, radius: 2.8 });
    el('span', { className: 'key', textContent: String(id) }, b).setAttribute('aria-hidden', 'true'); // 숫자 키 표시(Q134 나)
    b.addEventListener('click', () => sendFace(id));
  }
  const soundBtn = el('button', { type: 'button', className: 'sound' }, bar);
  const showSound = () => {
    soundBtn.textContent = soundOn ? '소리 켬' : '소리 끔';
    soundBtn.setAttribute('aria-pressed', String(soundOn));
  };
  showSound();
  soundBtn.addEventListener('click', () => {
    soundOn = !soundOn;
    storage?.setItem('dalmeong.faceSound', soundOn ? 'on' : 'off');
    showSound();
  });

  // ── 내 표정: 다른 사람과 같은 규칙(3.5초 유지, 마지막 하나만 대기) ──
  const myFaces = createFaceQueue();
  const myLed = createLedPlayer(1);
  drawLed(myCtx, myLed.values);
  let myStart = null;
  let mySleepAt = null; // '잠' 유지가 시작된 자리
  function sendFace(id) {
    if (!started) return;
    // 0.3초 안에 다시 누르면 서버가 버리므로 내 화면도 그대로 둔다 → 상대 화면과 같은 표정. 끊겨 있으면 내 화면에만
    if (client.status === 'online' && !client.sendFace(id)) return;
    if (pushFace(myFaces, id, performance.now()) !== null) myStart = id;
  }
  function faceStarted(personId, faceId) {
    if (soundOn && trySound(limiter, personId, performance.now(), faceSoundMs(faceId))) playFaceSound(faceId);
  }

  // ── 연결 ──
  let bandTimer = 0;
  let othersTimer = 0;
  function onStatus(s) {
    seatPose?.onStatus(s); // 재접속·혼자 → 온라인: 앉아 있던 자리를 서버에 다시 요청(Codex 4969fd2 높음 ②)
    clearTimeout(bandTimer);
    document.body.dataset.room = s;
    if (s === 'online') {
      band.setRoom(null);
      clearTimeout(othersTimer);
      return;
    }
    bandTimer = setTimeout(() => {
      band.setRoom(s);
      if (s === 'solo') bandTimer = setTimeout(() => band.setRoom(null), SOLO_BAND_MS);
    }, BAND_DELAY_MS[s]);
    clearTimeout(othersTimer);
    othersTimer = setTimeout(() => avatars.applySnapshot({ people: [], faces: [] }, null, 0), OTHERS_FADE_AFTER_MS);
  }
  let seatPose = null;
  const client = createRoomClient({
    onStatus,
    onClock,
    onMusic,
    onSnapshot: (snap) => {
      avatars.applySnapshot(snap, client.id, performance.now());
      taken = takenSeats(snap.people, client.id);
    },
  });
  // 그 사이 누가 앉았으면 빛이 천천히 꺼짐
  seatPose = createSeatPose({ client, onRejected: (seat) => { taken = new Set([...taken, seat]); } });

  // ── 입력 ──
  window.addEventListener('keydown', (e) => {
    if (!started || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;
    if (e.code === 'KeyF' && !e.repeat) {
      toggleSit();
      return;
    }
    if (KEYS[e.code]) {
      standUp(); // 걷기 시작하면 일어남(앉기 요청 중이었어도 취소)
      pressed.add(e.code);
      e.preventDefault();
      return;
    }
    if (e.code === 'Space') {
      e.preventDefault(); // 버튼에 초점이 있어도 눌리지 않고, 화면이 내려가지 않게
      if (!e.repeat) {
        jumpPressed = true;
        spaceSince = performance.now();
      }
      return;
    }
    if (e.code === 'KeyV' && !e.repeat) {
      document.body.dataset.view = toggleView(view);
      return;
    }
    const n = Number(e.key);
    if (FACE_IDS.includes(n) && !e.repeat) sendFace(n);
  });
  window.addEventListener('keyup', (e) => {
    pressed.delete(e.code);
    if (e.code === 'Space') spaceSince = null;
  });
  window.addEventListener('blur', () => {
    pressed.clear();
    spaceSince = null;
  });

  function toggleSit() {
    if (seatPose.stats().want !== null) return standUp(); // 앉았거나 앉기를 요청 중이면 일어섬
    const seat = nearestFreeSeat(seats, walk.x, walk.z, taken);
    if (seat === null) return; // 근처에 빈자리 없음: 아무 일도 없음(안내 글 없이)
    seatPose.sit(seat); // 서버가 승인하면 update()에서 그 자리로 옮겨 앉음
  }
  function standUp() {
    // 화면은 바로 서고, 서버에는 0.5초 간격이 지나면 반드시 보냄(Codex 4969fd2 높음 ①)
    if (seatPose.stats().want !== null) seatPose.stand();
  }
  /** 승인된 자리가 바뀌면 화면에 반영: 새로 앉으면 그 자리로 옮김 */
  function syncSeat() {
    const s = seatPose.seat;
    if (s === mySeat) return;
    mySeat = s;
    if (s !== null) Object.assign(walk, { x: seats[s].x, z: seats[s].z, vx: 0, vz: 0 });
  }

  function walkInput() {
    const input = { forward: 0, right: 0, jump: jumpPressed, thrust: jetting ? jetThrust : null };
    jumpPressed = false;
    for (const code of pressed) input[KEYS[code][0]] += KEYS[code][1];
    return input;
  }

  // 확인용(측정·스크린샷 스크립트가 읽음)
  window.__dalmeongRoom = () => ({
    status: client.status, id: client.id, others: avatars.count, offsetMs: client.serverNow() - Date.now(),
    pos: { x: walk.x, y: walk.y, z: walk.z }, grounded: walk.grounded, seat: mySeat, seatPose: seatPose.stats(), sit: sitAmt, taken: [...taken], seatGlow: seatView.stats(), breathSec: Number(breathSec.toFixed(3)), yaw: bodyYaw, head: headAngle, headRel, view: view.mode, myFace: myFaces.current,
  });

  return {
    /** 측정 투어에서만: 매 구간 같은 위치·정지 상태·시점으로 시작. 일반 입장의 무작위 자리는 유지한다. */
    resetForTour({ yaw, mode = 'third' }) {
      standUp(); // 진행 중인 앉기 요청도 취소(늦은 승인으로 위치가 다시 바뀌지 않게)
      mySeat = null;
      sitAmt = 0;
      jumpPressed = false;
      spaceSince = null;
      bodyYaw = yaw;
      headAngle = 0;
      headRel = wrap(look.yaw - yaw);
      resetTourMotion({ walk, view, pressed }, { yaw, mode }, groundHeight);
      document.body.dataset.view = view.mode;
    },
    /** 서버 시각 추정(ms). 접속 전·서버 없음이면 내 시각 그대로(4절) */
    serverNow: () => client.serverNow(),
    /** #182: 듣는 채널(0~15, 내 음악 −1) → 내 LED 색을 바꾸고 room에 알림(계약 21절) */
    setChannel(ch) {
      myColor = ledColor(ch);
      myColorDirty = true;
      client.sendChannel(ch);
    },
    start() {
      if (started) return;
      started = true;
      bar.classList.add('show');
      client.connect();
      setInterval(() => client.sendMove({ x: walk.x, y: walk.y - groundHeight(walk.x, walk.z, bodyYaw), z: walk.z, yaw: bodyYaw, head: headAngle, jet: jetting && !walk.grounded }), MOVE_EVERY_MS);
    },
    /** 공통 숨 시계(초, 0~10): 헬멧 숨소리·김 서림도 이것에 맞춤(Q76) */
    get breathSec() {
      return breathSec;
    },
    /** 시점 모드('third' | 'first'). 1인칭 망원(휠) 같은 기능이 읽어 감 */
    get view() {
      return view.mode;
    },
    /**
     * 휠 한 줄(Q57): 3인칭은 머리 쪽으로 다가가다 1인칭으로, 1인칭은 망원. teleSpanPx = 망원 구간 길이(px).
     * 입장 전에는 아무것도 하지 않음
     */
    wheel(deltaY, teleSpanPx) {
      if (!started) return view.mode;
      document.body.dataset.view = wheelView(view, deltaY, teleSpanPx);
      return view.mode;
    },
    /** #244 대상별 최대 배율: 시야 배율이 minScale보다 좁아지지 않게(휠이 쌓이지 않음) */
    clampTele(minScale) { clampTele(view, minScale); },
    /** 지금 목표 시야 배율(시야 / 기본 시야): 3인칭 1, 1인칭은 망원으로 당긴 만큼 */
    get fovScale() {
      return fovScale(view);
    },
    /** 시점 전환 정도 0(3인칭)~1(1인칭), 부드러운 곡선. 1인칭 헬멧 화면(#70)이 읽어 감 */
    get blend() {
      return viewBlend(view);
    },
    /** 내 헬멧 중심(바이저 반사 큐브 카메라 자리, #70)과 그때 숨길 내 몸 */
    get selfHead() {
      return { x: walk.x, y: groundHeight(walk.x, walk.z, bodyYaw) + VIEW.eyeHeight, z: walk.z };
    },
    get selfBody() {
      return self.group;
    },
    /** 매 프레임: 걷기·내 몸·시점·아바타·내 바이저. 돌려주는 값 = 카메라 높이 − eyeHeight(main.js가 eyeHeight·숨 흔들림을 더함) */
    update(dt, tSec) {
      const now = performance.now();
      syncSeat();
      jetting = started && stepJetState(jetState, {
        pressAt: spaceSince, heldSec: spaceSince === null ? 0 : (now - spaceSince) / 1000, grounded: walk.grounded, seated: mySeat !== null, dt,
      });
      if (started && mySeat === null) stepMotion(walk, walkInput(), look.yaw, dt, { reduced: settings.reduced, groundAt: (x, z) => groundHeight(x, z, bodyYaw) });
      sitAmt = stepSit(sitAmt, mySeat === null ? 0 : 1, dt);
      if (mySeat !== null) {
        const st = seats[mySeat];
        walk.y = groundHeight(st.x, st.z, bodyYaw);
        // 앉을 때 보고 있던 방향 그대로(#202 사람 11/21) — 자리 방향(st.yaw)으로 돌리지 않음. 앉아서도 서 있을 때처럼 고개가 먼저
      }
      // 모두 같은 숨(Q76): 서버 시각의 위상을 천천히 따라가는 공통 숨 시계
      breathSec = stepBreathClock(breathClock, breathSecAt(client.serverNow()), dt);
      const swayT = client.serverNow() / 1000; // 모두 같은 시계 → 같은 그네의 둘이 같이 흔들림(#168)
      seatView.update(dt, breathSec, walk, taken, mySeat, settings.reduced, swayT);
      // 내가 앉은 사물이 흔들리면 몸·카메라도 같이(보내는 위치는 자리 그대로 — 받는 쪽이 같은 계산으로 흔듦)
      const me = myPose(seatPose.stats().want, mySeat); // 자리와 자세를 따로: 바닥·승인 전 앉기는 'sit' + null(Codex 386dd09)
      swaySeat = swaySeatNext(swaySeat, me.pose, me.seat, sitAmt); // 다 일어서거나 바닥에 앉으면 지움(Codex b0bf593 ①)
      const mySway = swaySeat !== null && sitAmt > 0 ? (seatMove(swaySeat, swayT * 1000, { reduced: settings.reduced, yaw: bodyYaw }) ?? { dx: 0, dy: 0, dz: 0 }) : { dx: 0, dy: 0, dz: 0 };
      const sx = mySway.dx * sitAmt;
      const sy = mySway.dy * sitAmt; // 흔들림 + 경사 올림(다른 사람과 같은 계산)
      const sz = mySway.dz * sitAmt;
      // 몸: 걸으면 걷는 방향으로 천천히, 서 있으면 시선을 따라 고개가 먼저(±70°) 돌고 더 돌면 몸이 천천히 따라옴
      // (#10 사람 요청 11/20, head-turn.js — 3인칭·1인칭 같음). 카메라를 자동으로 돌리지는 않음
      if (Math.hypot(walk.vx, walk.vz) > 0.15) {
        const target = Math.atan2(-walk.vx, -walk.vz);
        headRel = relYaw(headRel, look.yaw, bodyYaw);
        const turn = Math.atan2(Math.sin(target - bodyYaw), Math.cos(target - bodyYaw)) * followFactor(dt, settings.reduced ? 0 : TURN_TAU);
        bodyYaw += turn;
        headRel = walkRel(headRel, turn); // 걷기 진입·몸 방향 변경 때 상대각 이력을 실제 정렬과 맞춤(Codex 검토 2/2)
      } else {
        // 11/22 #202: 상대각을 이어 세어 ±180°에서 고개·도는 방향이 뒤집히지 않음, 가만히 있으면 정면까지
        headRel = relYaw(headRel, look.yaw, bodyYaw);
        const turn = bodyTurnStep(headRel, dt, { reduced: settings.reduced });
        bodyYaw = wrap(bodyYaw + turn);
        headRel -= turn; // 몸이 돈 만큼 직접 뺌(다시 세면 200°였던 상대각이 0°가 아니라 360°로 남음 — Codex 검토 1/2 ①)
      }
      headRel = relYaw(headRel, look.yaw, bodyYaw);
      headAngle = stepHead(headAngle, headYaw(headRel), dt, { reduced: settings.reduced }); // 걷기 시작 때 반대쪽 전환도 천천히(Codex 검토 3)
      stepView(view, dt, { reduced: settings.reduced });
      const ground = walk.y; // 발 높이(땅에 붙어 있거나 점프 중)
      const eyeGround = ground - SIT_EYE_DROP * sitAmt + sy; // 앉으면 눈높이도 낮게(#71), 그네면 같이 오르내림(#168)
      // #161: 오른쪽 버튼으로 도는 각도는 카메라 자리에만(걷는 방향·몸·보내는 값은 look 그대로)
      const off = camOffset();
      // Q126: 도는 동안 휠로 당기면 헬멧 중심 쪽으로(직선 위, 최소 거리까지). 안 당겼으면 그대로
      const cam = camApproach(
        cameraPosition(view, { x: walk.x + sx, z: walk.z + sz, ground: eyeGround, yaw: look.yaw + off.yaw, pitch: look.pitch + off.pitch }, groundHeight),
        { x: walk.x + sx, y: eyeGround + SUIT_BASE.helmetCenter * AVATAR_SCALE, z: walk.z + sz },
      );
      camera.position.x = cam.x;
      camera.position.z = cam.z;
      // #70 ④: 바이저 반사 = 내 헬멧 자리 큐브 카메라(앞 풍경). 끔이거나 아직 못 찍었으면 하늘(은하수)만
      const captured = visorEnv();
      setVisorSceneCaptured(!!captured); // 실제 장면이 비치면 해는 그 안의 해로만(빛 하이라이트 끔)
      const envMap = captured ?? (scene.background?.isCubeTexture ? scene.background : null);
      avatars.update(dt, breathSec, client.serverNow() - INTERP_DELAY_MS, now, {
        reduced: settings.reduced,
        envMap,
        onFace: ({ id, faceId }) => faceStarted(id, faceId),
        camera, // #381 작게 보이는 사람의 LED는 덜 자주 다시 그림
      });
      const mine = myStart ?? tickFace(myFaces, now);
      myStart = null;
      if (mine !== null) {
        myLed.play(mine, now, settings.reduced);
        faceStarted('me', mine);
      }
      // '잠' 유지: 걷거나 뛰면 깸(face-queue.js movedSince)
      if (myLed.holding === null) mySleepAt = null;
      else if (!mySleepAt) mySleepAt = { x: walk.x, z: walk.z };
      else if (movedSince(mySleepAt, walk.x, walk.z, !walk.grounded)) {
        myLed.wake(now);
        mySleepAt = null;
      }
      const ledChanged = myLed.update(now) || myColorDirty;
      myColorDirty = false;
      if (ledChanged) drawLed(myCtx, myLed.values, { color: myColor });
      self.update({ x: walk.x + sx, y: ground + sy, z: walk.z + sz, yaw: bodyYaw, head: headAngle }, breathSec, {
        reduced: settings.reduced, envMap, ledValues: ledChanged ? myLed.values : null, ledColor: myColor, visible: viewBlend(view) < HIDE_SELF_AT,
        dt, speed: Math.hypot(walk.vx, walk.vz), grounded: walk.grounded, // 걷는 모션(#69)
        sit: sitAmt, // #71
      });
      // 분사 둥실(#157): 내 배낭과 분사 중으로 보이는 다른 사람 배낭에서 가스, 내 분사는 헬멧 안 쉬익
      jetSources.length = 0;
      if (jetting && !walk.grounded) jetSources.push({ id: 'me', x: walk.x, y: walk.y, z: walk.z, yaw: bodyYaw });
      avatars.jetSources(jetSources);
      jetGas.step(dt, jetSources);
      jetHiss.set(jetting && !walk.grounded);
      return cam.y - eyeHeight;
    },
  };
}
