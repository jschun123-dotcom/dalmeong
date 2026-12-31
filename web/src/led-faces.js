// 헬멧 LED 표정 6개 (결정 005, 시안 docs/drafts/led_faces.html "느긋함 버전"의 모양·음을 그대로 옮김).
// 12×6 점 격자. 한 표정 = 프레임 몇 개(격자, 머무는 시간, 밝기, 밝기 전환 시간). 점 밝기는 천천히 넘어가고 깜빡이지 않는다.
// 바뀔 때: 0.3초 어두워짐 + 0.5초 밝아짐 = 0.8초 전환(계약 1절). 끝나면 마지막 모양이 쉬는 밝기(50%)로 남음.
import { FACE_FADE_MS } from './face-queue.js';

export const LED_W = 12;
export const LED_H = 6;
const DIP_MS = 300;
const INTRO_MS = FACE_FADE_MS - DIP_MS;
const OUTRO_MS = 1000;
const REST = 0.5;

const blank = () => Array.from({ length: LED_H }, () => new Array(LED_W).fill(0));
// rows: '#' 밝게, '+' 흐리게(35%)
function stamp(g, rows, x, y, v = 1) {
  rows.forEach((r, dy) => {
    [...r].forEach((c, dx) => {
      if (c !== '#' && c !== '+') return;
      const X = x + dx;
      const Y = y + dy;
      if (X < 0 || X >= LED_W || Y < 0 || Y >= LED_H) return;
      g[Y][X] = Math.max(g[Y][X], (c === '#' ? 1 : 0.35) * v);
    });
  });
  return g;
}
const pair = (g, shape, xl, xr, y, v) => stamp(stamp(g, shape, xl, y, v), shape, xr, y, v);
const full = (rows) => stamp(blank(), rows, 0, 0);

const EYE_CLOSED = ['#..#', '.##.'];
const EYE_ARCH = ['.##.', '#..#'];
const EYE_DOT = ['##', '##'];
const EYE_O = ['###', '#.#', '###'];
const EYE_HALF = ['###'];
const EYE_HALF2 = ['+++', '###'];
const STAR_PLUS = ['.#.', '###', '.#.'];
const STAR_X = ['#.#', '.#.', '#.#'];
const MOUTH_O = ['##', '##'];
const Z = ['###', '.#.', '###'];
const HEART_S = ['............', '...##..##...', '...######...', '....####....', '.....##.....', '............'];
const HEART_L = ['...##..##...', '..########..', '..########..', '...######...', '....####....', '.....##.....'];

// notes: [주파수 Hz, 시작 후 몇 초, 길이 초] — C장조 5음계(겹쳐도 거칠지 않음)
export const FACES = {
  1: {
    name: '평온',
    notes: [[261.63, 0.1, 2.4]],
    frames: () => {
      const g = pair(blank(), EYE_CLOSED, 1, 7, 2);
      return [{ g, ms: 1100, lvl: 0.4 }, { g, ms: 1500, lvl: 1, fade: 1300 }];
    },
  },
  2: {
    name: '반가움',
    notes: [[329.63, 0.1, 1.2], [392.0, 0.85, 1.6]],
    frames: () => {
      const out = [];
      for (let i = 0; i < 3; i++) {
        const g = pair(blank(), EYE_ARCH, 1, 7, i % 2 === 0 ? 1 : 0);
        stamp(g, ['###'], i * 4 + 1, 5, 0.8);
        out.push({ g, ms: 650, lvl: 1, fade: 600 });
      }
      out.push({ g: pair(blank(), EYE_ARCH, 1, 7, 1), ms: 700, lvl: 1, fade: 650 });
      return out;
    },
  },
  3: {
    name: '좋아요',
    notes: [[392.0, 0.55, 1.2], [392.0, 1.75, 1.8]],
    frames: () => [
      { g: full(HEART_S), ms: 500, lvl: 0.7 },
      { g: full(HEART_L), ms: 700, lvl: 1, fade: 500 },
      { g: full(HEART_S), ms: 500, lvl: 0.75 },
      { g: full(HEART_L), ms: 900, lvl: 1, fade: 500 },
    ],
  },
  4: {
    name: '놀람',
    notes: [[440.0, 0.75, 2.0]],
    frames: () => {
      const big = stamp(pair(blank(), EYE_O, 1, 8, 0), MOUTH_O, 5, 4);
      return [
        { g: pair(blank(), EYE_DOT, 2, 8, 1), ms: 700, lvl: 0.8 },
        { g: big, ms: 1300, lvl: 1, fade: 700 },
        { g: big, ms: 600, lvl: 0.75 },
      ];
    },
  },
  5: {
    name: '감탄',
    notes: [[440.0, 0.1, 1.4], [523.25, 0.65, 2.2]],
    frames: () => {
      const sp = [[[3, 5], [8, 4]], [[5, 4], [10, 5]], [[1, 4], [7, 5]], [[4, 5], [9, 4]]];
      return sp.map((pts, i) => {
        const g = pair(blank(), i % 2 === 0 ? STAR_PLUS : STAR_X, 1, 8, 0);
        pts.forEach(([x, y]) => stamp(g, ['+'], x, y));
        return { g, ms: 650, lvl: 1, fade: 550 };
      });
    },
  },
  6: {
    name: '잠',
    hold: 3, // 사람 11/22(결정 018 끝): '잠'(6번 키, 맨 끝)만 다른 표정을 누르거나 움직일 때까지 Z 프레임(뒤 2개)을 천천히 되풀이
    notes: [[293.66, 0.1, 1.4], [261.63, 1.3, 2.2]],
    frames: () => {
      const e1 = () => pair(blank(), EYE_HALF2, 1, 8, 3);
      const e2 = () => pair(blank(), EYE_HALF, 1, 8, 4);
      return [
        { g: stamp(e1(), ['#'], 10, 2, 0.6), ms: 600, lvl: 0.9 },
        { g: stamp(e2(), ['#'], 10, 1, 0.8), ms: 650, lvl: 0.8 },
        { g: stamp(e2(), Z, 9, 0, 1), ms: 800, lvl: 0.75 },
        { g: stamp(e2(), Z, 9, 0, 0.35), ms: 600, lvl: 0.6 },
      ];
    },
  },
};
export const FACE_IDS = [1, 2, 3, 4, 5, 6];
export const DEFAULT_FACE = 1; // 기본 표정(평온): 표정이 끝나면 이 쉬는 모양으로 돌아감(사람 11/22)

/**
 * 계약 22절: 스냅샷 hold(유지 중인 표정)를 화면에 틀지. 처음 보이는 사람(isNew)이고 hold가 유지 표정(잠)일 때만 그 번호,
 * 아니면 null. 이미 보던 사람은 faces[]·움직임으로 따라가므로 null(깸과 엇갈려 다시 잠들지 않게)
 */
export function heldFaceToShow(isNew, hold) {
  return isNew && Number.isInteger(hold) && FACES[hold]?.hold ? hold : null;
}

/** 표정이 끝난 뒤 남는 쉬는 모양(마지막 프레임 × 50%) */
export function restFrame(faceId) {
  const body = FACES[faceId].frames();
  const last = body[body.length - 1];
  return { g: last.g, lvl: last.lvl * REST, ms: OUTRO_MS, fade: OUTRO_MS };
}

/** 재생할 프레임 목록. reduced(움직임 줄이기)면 모양은 바꾸지 않고 마지막 모양만 밝아졌다 쉼(밝기 전환은 유지) */
export function faceTimeline(faceId, reduced = false) {
  const body = FACES[faceId].frames();
  const last = body[body.length - 1];
  if (FACES[faceId].hold) {
    // 유지 표정: 쉬는 모양으로 끝나지 않음. 움직임 줄이기면 마지막 모양 그대로, 아니면 body의 hold번째부터 끝까지 되풀이(loopFrom)
    if (reduced) return [{ ...last, ms: 1800, fade: FACE_FADE_MS }];
    return [{ g: blank(), lvl: 0, ms: DIP_MS, fade: DIP_MS }, { ...body[0], fade: INTRO_MS }, ...body.slice(1)];
  }
  if (reduced) return [{ ...last, ms: 1800, fade: FACE_FADE_MS }, restFrame(DEFAULT_FACE)];
  return [
    { g: blank(), lvl: 0, ms: DIP_MS, fade: DIP_MS },
    { ...body[0], fade: INTRO_MS },
    ...body.slice(1),
    restFrame(DEFAULT_FACE), // 잠깐 보였다가 기본 표정으로(사람 11/22)
  ];
}

/**
 * 점 밝기 상태. play(face, now) 후 update(now)를 매 프레임 부르면 values(72개, 0~1)가 천천히 바뀐다.
 * update는 값이 바뀌었으면 true(그때만 다시 그리면 됨).
 */
export function createLedPlayer(initialFace = 1) {
  const n = LED_W * LED_H;
  const values = new Float32Array(n);
  const from = new Float32Array(n);
  const to = new Float32Array(n);
  let fadeStart = 0;
  let fadeMs = 0;
  let frames = [];
  let idx = 0;
  let frameEnd = 0;
  let dirty = true;
  let loopFrom = null; // 유지 표정(잠): 마지막 뒤에 돌아갈 프레임 번호
  let holdFace = null; // 유지 중인 표정 번호(아니면 null)

  function setTarget(frame, now) {
    from.set(values);
    for (let y = 0; y < LED_H; y++) for (let x = 0; x < LED_W; x++) to[y * LED_W + x] = frame.g[y][x] * frame.lvl;
    fadeStart = now;
    fadeMs = frame.fade ?? Math.min(frame.ms, 900);
    dirty = true;
  }
  function apply(t) {
    const k = fadeMs > 0 ? Math.min(1, Math.max(0, (t - fadeStart) / fadeMs)) : 1;
    const e = k * k * (3 - 2 * k); // 부드럽게 시작·끝
    for (let i = 0; i < n; i++) values[i] = from[i] + (to[i] - from[i]) * e;
    if (k >= 1) dirty = false;
  }
  const rest = restFrame(initialFace);
  for (let y = 0; y < LED_H; y++) for (let x = 0; x < LED_W; x++) values[y * LED_W + x] = rest.g[y][x] * rest.lvl;
  to.set(values);

  return {
    values,
    play(faceId, now, reduced = false) {
      frames = faceTimeline(faceId, reduced);
      holdFace = FACES[faceId].hold ? faceId : null;
      loopFrom = holdFace && !reduced ? frames.length - FACES[faceId].frames().length + FACES[faceId].hold - 1 : null;
      idx = 0;
      setTarget(frames[0], now);
      frameEnd = now + frames[0].ms;
    },
    /** 유지 중인 표정이 있으면 그 번호(잠 6), 없으면 null */
    get holding() {
      return holdFace;
    },
    /** 유지를 끝냄(움직였을 때): 기본 표정의 쉬는 모양으로 천천히. 유지 중이 아니면 아무것도 안 함 */
    wake(now) {
      if (holdFace === null) return;
      if (dirty) apply(now);
      frames = [restFrame(DEFAULT_FACE)];
      holdFace = null;
      loopFrom = null;
      idx = 0;
      setTarget(frames[0], now);
      frameEnd = now + frames[0].ms;
    },
    update(now) {
      let changed = false;
      while (now >= frameEnd && (idx < frames.length - 1 || loopFrom !== null)) {
        if (dirty) apply(frameEnd); // 다음 프레임은 경계 시각의 밝기에서 이어 감(마지막으로 그린 값이 아니라)
        idx = idx < frames.length - 1 ? idx + 1 : loopFrom;
        setTarget(frames[idx], frameEnd);
        frameEnd += frames[idx].ms;
        changed = true;
      }
      if (dirty) {
        apply(now);
        changed = true;
      }
      return changed;
    },
  };
}

/** canvas에 점 격자를 그림(꺼진 점은 아주 옅게, 켜진 점은 호박색 번짐) */
export function drawLed(ctx, values, { pitch = 16, radius = 5.5, color = '255,181,71' } = {}) {
  const { width, height } = ctx.canvas;
  ctx.clearRect(0, 0, width, height);
  const ox = (width - pitch * (LED_W - 1)) / 2;
  const oy = (height - pitch * (LED_H - 1)) / 2;
  ctx.shadowColor = `rgba(${color},0.8)`;
  for (let y = 0; y < LED_H; y++) {
    for (let x = 0; x < LED_W; x++) {
      const v = values[y * LED_W + x];
      ctx.beginPath();
      ctx.arc(ox + x * pitch, oy + y * pitch, radius, 0, Math.PI * 2);
      if (v > 0.01) {
        ctx.shadowBlur = radius * 1.6;
        ctx.fillStyle = `rgba(${color},${Math.min(1, v).toFixed(3)})`;
      } else {
        ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(255,255,255,0.05)';
      }
      ctx.fill();
    }
  }
}
