// 헬멧 화면과 해·지구 방향 화살표(#204, 결정 018 Q124). 글자 적게·느긋하게(결정 008·011).
// ① 헬멧 화면(1인칭만): 바이저 위쪽 가운데에 아주 옅게 — 우주 날씨 아이콘+단계, 화면 시각·배속(구석 글자를 옮김).
//    3초에 걸쳐 나타나고, 10초 동안 가만히 있으면 더 옅어짐. 가짜 수치(산소·심박)·깜빡임 없음.
// ② 방향 화살표(1·3인칭): 해·지구가 화면 밖일 때만 가장자리에 작은 아이콘+화살표(글자 없음).
//    방향은 장면의 실제 자리 그대로: 해 = 하늘 시계의 해 방향(sun.js도 카메라에서 이 방향에 해를 놓음), 지구 = 지구 위치 − 카메라 위치.
// 계산(edgeArrow·hudOpacity)은 순수 함수, 화면은 DOM 몇 개(그림 패스 없음).
import { settingsStorage } from './settings-store.js'; // #169 내 설정 기억하기
import * as THREE from 'three';
import { clockLabel } from './sky-clock.js';
import { MOOD_LABEL } from './sea-mood.js';
import { hudForecastLine, kpGauge } from './hud-info.js';

export const HUD = {
  full: 0.35, // 헬멧 화면 진하기(아주 옅게)
  idle: 0.15, // 가만히 있을 때
  idleSec: 10, // 이만큼 입력이 없으면 '가만히'
  fadeSec: 3, // 나타나고 옅어지는 시간
  arrow: 0.5, // 화살표 진하기
  arrowBelow: 0.25, // 해가 지평선 아래일 때(땅 너머에 있음)
  arrowFadeSec: 1.2,
  margin: 32, // 화면 가장자리에서 안쪽(px)
};

/**
 * 해·지구가 화면 밖이면 가장자리 어디에 화살표를 둘지. 안이면 null.
 * v = 카메라 좌표의 방향 [x 오른쪽, y 위, z 뒤(카메라는 −z를 봄)], tanV = tan(세로 시야/2), aspect = 가로/세로,
 * w·h = 화면 px, margin = 가장자리 안쪽 px.
 * @returns {null | { x: number, y: number, angle: number }} x·y = 화면 가운데 기준 px(y는 아래가 +), angle = 화살표 방향(rad, 0 = 오른쪽, 시계 방향 +)
 */
export function edgeArrow(v, { tanV, aspect, w, h, margin = HUD.margin }) {
  const [x, y, z] = v;
  const tanH = tanV * aspect;
  let px;
  let py;
  if (z < 0) {
    px = x / -z / tanH;
    py = y / -z / tanV;
    if (Math.abs(px) <= 1 && Math.abs(py) <= 1) return null; // 화면 안
  } else if (Math.hypot(x, y) < 1e-9) {
    px = 0; // 바로 뒤: 아래를 가리킴(돌아보라는 뜻)
    py = -1;
  } else {
    px = x / tanH; // 옆·뒤: 그쪽으로 돌면 보이는 화면 방향(z → 0⁻ 극한과 같은 방향)
    py = y / tanV;
  }
  const sx = (px * w) / 2;
  const sy = 0 - (py * h) / 2; // 위가 −(−0이 생기지 않게)
  const halfW = w / 2 - margin;
  const halfH = h / 2 - margin;
  const s = Math.min(sx === 0 ? Infinity : halfW / Math.abs(sx), sy === 0 ? Infinity : halfH / Math.abs(sy));
  return { x: sx * s, y: sy * s, angle: Math.atan2(sy, sx) };
}

/** 헬멧 화면 진하기: 켜져 있고 1인칭(blend > 0.5)일 때만, 오래 가만히 있으면 더 옅게 */
export function hudOpacity({ on, blend, idleSec }) {
  if (!on || blend <= 0.5) return 0;
  return idleSec >= HUD.idleSec ? HUD.idle : HUD.full;
}

const KEY = 'dalmeong.helmetHud';
export function loadHudOn(storage) {
  try { return storage?.getItem(KEY) !== '0'; } catch { return true; }
}
export function saveHudOn(storage, on) {
  try { storage?.setItem(KEY, on ? '1' : '0'); } catch { /* 이번만 */ }
}

// ── 아이콘(작은 SVG, 글자 없음) ──
/** 우주 날씨: 지구 점과 자기장 호. 단계가 오를수록 호가 하나씩 늘어남(잔잔 1 · 활동 2 · 폭풍 3) */
export function weatherIcon(mood) {
  const n = { calm: 1, active: 2, storm: 3 }[mood] ?? 1;
  let arcs = '';
  for (let i = 0; i < n; i++) {
    const r = 4.5 + i * 2.6;
    arcs += `<path d="M5 ${8 - r} A${r} ${r} 0 0 1 5 ${8 + r}" fill="none" stroke="currentColor" stroke-width="1.1"/>`;
  }
  return `<svg width="20" height="16" viewBox="0 0 20 16" aria-hidden="true"><circle cx="5" cy="8" r="2.4" fill="currentColor"/>${arcs}</svg>`;
}
const SUN_ICON = '<svg width="16" height="16" viewBox="-8 -8 16 16"><circle r="3.2" fill="currentColor"/>'
  + [0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<line x1="0" y1="-5" x2="0" y2="-7" stroke="currentColor" stroke-width="1.2" transform="rotate(${a})"/>`).join('')
  + '</svg>';
const EARTH_ICON = '<svg width="16" height="16" viewBox="-8 -8 16 16"><circle r="5.5" fill="none" stroke="currentColor" stroke-width="1.2"/>'
  + '<path d="M-5.5 0 H5.5 M0 -5.5 A3 5.5 0 0 1 0 5.5 A3 5.5 0 0 1 0 -5.5" fill="none" stroke="currentColor" stroke-width="0.9"/></svg>';
/** Kp 작은 게이지: 9칸 막대, 찬 칸만 진하게(폭풍 기준 Kp 5부터는 칸 사이 간격 그대로 — 색으로 겁주지 않음) */
export function kpBars(filled) {
  let bars = '';
  for (let i = 0; i < 9; i++) {
    bars += `<rect x="${i * 4}" y="${8 - (2 + i * 0.7)}" width="2.6" height="${(2 + i * 0.7).toFixed(1)}" fill="currentColor" opacity="${i < filled ? 0.95 : 0.25}"/>`;
  }
  return `<svg width="36" height="8" viewBox="0 0 36 8" aria-hidden="true">${bars}</svg>`;
}
const CHEVRON = '<svg width="8" height="10" viewBox="0 0 8 10"><path d="M1 1 L6.5 5 L1 9" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';

const CSS = `
#helmet-hud { position: fixed; top: 9vh; left: 50%; transform: translateX(-50%); display: flex; flex-direction: column; align-items: center; gap: 6px;
  font: 12px/1 system-ui, sans-serif; letter-spacing: .06em; color: #cfe3ff; text-shadow: 0 0 4px #000;
  opacity: 0; transition: opacity ${HUD.fadeSec}s ease; pointer-events: none; white-space: nowrap; }
#helmet-hud .sep { opacity: .5; }
#helmet-hud .line { display: flex; align-items: center; gap: 8px; }
#helmet-hud .sub { font-size: 11px; opacity: .85; }
#helmet-hud .sub:empty { display: none; }
#helmet-hud .kp { display: inline-flex; align-items: center; gap: 5px; font-variant-numeric: tabular-nums; }
#helmet-hud .kp:empty { display: none; }
.dir-arrow { position: fixed; left: 50%; top: 50%; width: 0; height: 0; opacity: 0; transition: opacity ${HUD.arrowFadeSec}s ease; pointer-events: none; }
.dir-arrow > * { position: absolute; transform: translate(-50%, -50%); }
/* fix/perf-b(#170): 그림자는 SVG 안에 같은 모양을 검고 굵게 한 번 먼저 그린 테두리(.ol) — CSS filter 없이(합성기 부담 줄임).
   비교용 주소 옵션 ?hudShadow=filter(예전 drop-shadow) | none(그림자 없음) */
.dir-arrow .ol * { stroke: rgba(0,0,0,.6); stroke-width: 2.6px; fill: none; stroke-linejoin: round; stroke-linecap: round; }
.dir-arrow:not(.shadow-outline) .ol { display: none; }
.dir-arrow.shadow-filter > * { filter: drop-shadow(0 0 2px #000); }
.dir-arrow .ico { left: 0; top: 0; display: block; }
.dir-arrow.sun { color: #ffd89a; } .dir-arrow.earth { color: #9fd3ff; }
/* 1인칭에서 헬멧 화면이 보이면 구석 시각과 아래 단계 글자는 헬멧 안으로 옮김 */
body.hud-on #tl-ago, body.hud-on #sea-mood, body.hud-on #tele, body.hud-on #forecast { opacity: 0 !important; }
/* #169: 망원 배율·대상과 우주 날씨 예보는 1인칭에서 헬멧 화면으로 모음(구석 글자를 줄임) */
`;

/**
 * 브라우저 전용. speed = 빨리 감기 배율(시각 표시용).
 * update({ blend, mood, screenMs, camera, earthPos, sunDir, sunBelow, entered })를 매 프레임 부른다(camera 행렬이 정해진 뒤).
 */
/** 화살표 그림자 방식(fix/perf-b): 기본 'outline'(SVG 안 테두리), 비교용 ?hudShadow=filter | none */
export function hudShadowFromQuery(search) {
  try {
    const v = new URLSearchParams(search ?? '').get('hudShadow');
    return v === 'filter' || v === 'none' ? v : 'outline';
  } catch {
    return 'outline';
  }
}

/** SVG 안쪽 모양을 한 번 더(.ol, 검고 굵은 선) 먼저 그려 테두리 그림자를 만듦 — filter 없이 */
export function withOutline(svg) {
  const open = svg.indexOf('>') + 1;
  const close = svg.lastIndexOf('</svg>');
  if (open <= 0 || close < open) return svg;
  const inner = svg.slice(open, close);
  return `${svg.slice(0, open)}<g class="ol">${inner}</g>${inner}${svg.slice(close)}`;
}

export function mountHelmetHud({ speed, shadow = hudShadowFromQuery(typeof location !== 'undefined' ? location.search : '') }) {
  const storage = settingsStorage();
  let on = loadHudOn(storage);

  const style = document.createElement('style');
  style.textContent = CSS;
  document.head.append(style);

  const hud = document.createElement('div');
  hud.id = 'helmet-hud';
  hud.setAttribute('aria-hidden', 'true');
  hud.innerHTML = '<div class="line"><span class="wx"></span><span class="mood"></span><span class="kp"></span><span class="sep">·</span><span class="clock"></span></div>'
    + '<div class="line sub fc"></div><div class="line sub music"></div><div class="line sub scope"></div>';
  document.body.append(hud);
  const wxEl = hud.querySelector('.wx');
  const moodEl = hud.querySelector('.mood');
  const clockEl = hud.querySelector('.clock');
  const kpEl = hud.querySelector('.kp');
  const musicEl = hud.querySelector('.music');
  const fcEl = hud.querySelector('.fc');
  const scopeEl = hud.querySelector('.scope');

  const makeArrow = (kind, icon) => {
    const el = document.createElement('div');
    el.className = `dir-arrow ${kind} shadow-${shadow}`;
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `<span class="ico">${withOutline(icon)}</span><span class="chev">${withOutline(CHEVRON)}</span>`;
    document.body.append(el);
    return { el, chev: el.querySelector('.chev'), shown: null, pos: '', op: -1 };
  };
  const arrows = { sun: makeArrow('sun', SUN_ICON), earth: makeArrow('earth', EARTH_ICON) };

  // 설정 한 줄: 헬멧 느낌 아래
  const label = document.createElement('label');
  label.innerHTML = '<input id="helmet-hud-on" type="checkbox" /> 헬멧 화면 (계기·해·지구 화살표)';
  const box = label.querySelector('input');
  box.checked = on;
  box.addEventListener('change', () => { on = box.checked; saveHudOn(storage, on); });
  const anchor = document.getElementById('helmet-feel')?.closest('label');
  if (anchor) anchor.after(label);
  else document.getElementById('settings')?.append(label);

  // 가만히 있는지: 마지막 입력 시각
  let lastInput = performance.now();
  const touch = () => { lastInput = performance.now(); };
  for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel']) window.addEventListener(ev, touch, { passive: true });

  const q = new THREE.Quaternion();
  const v = new THREE.Vector3();
  let shownMood = '';
  let shownClock = '';
  let shownKp = '';
  let shownMusic = '';
  let shownFc = '';
  let shownScope = '';
  let shownOp = -1;
  let hudOn = null;

  function placeArrow(a, camera, show, op) { // v = 그 대상의 장면 방향(이미 채워 둠)
    let target = 0;
    if (show) {
      v.applyQuaternion(q);
      const w = window.innerWidth;
      const h = window.innerHeight;
      const p = edgeArrow([v.x, v.y, v.z], { tanV: Math.tan((camera.fov * Math.PI) / 360), aspect: camera.aspect, w, h });
      if (p) {
        target = op;
        const pos = `${Math.round(p.x)},${Math.round(p.y)},${Math.round((p.angle * 180) / Math.PI)}`;
        if (pos !== a.pos) { // 바뀔 때만 고침(사라질 때는 마지막 자리에서 흐려짐)
          a.pos = pos;
          a.el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px)`;
          const cx = Math.cos(p.angle) * 13;
          const cy = Math.sin(p.angle) * 13;
          a.chev.style.transform = `translate(calc(-50% + ${cx.toFixed(1)}px), calc(-50% + ${cy.toFixed(1)}px)) rotate(${p.angle.toFixed(3)}rad)`;
        }
      }
    }
    if (target !== a.op) { a.op = target; a.el.style.opacity = String(target); }
    a.shown = target > 0;
  }

  return {
    /**
     * kp = 화면 시각의 Kp(모르면 null), music = 지금 노래 이름(꺼져 있으면 null), scope = 망원 한 줄(hud-info.scopeLine),
     * forecast = 지금 예보 상태(forecastView 결과 — 1인칭에서 숨긴 예보 상자 대신 작게)
     */
    update({ blend, mood, screenMs, camera, earthPos, sunDir, sunBelow, entered, kp = null, music = null, scope = null, forecast = null }) {
      const idleSec = (performance.now() - lastInput) / 1000;
      const op = hudOpacity({ on: on && entered, blend, idleSec });
      if (op !== shownOp) { shownOp = op; hud.style.opacity = String(op); }
      const nowOn = op > 0;
      if (nowOn !== hudOn) { hudOn = nowOn; document.body.classList.toggle('hud-on', nowOn); }
      if (mood !== shownMood) {
        shownMood = mood;
        wxEl.innerHTML = weatherIcon(mood);
        moodEl.textContent = MOOD_LABEL[mood] ?? '';
      }
      const g = kpGauge(kp);
      const kpKey = g ? g.text : '';
      if (kpKey !== shownKp) { shownKp = kpKey; kpEl.innerHTML = g ? `${kpBars(g.filled)}<span>${g.text}</span>` : ''; }
      const fc = hudForecastLine(forecast);
      if (fc !== shownFc) { shownFc = fc; fcEl.textContent = fc; }
      const m = music ? `♪ ${music}` : '';
      if (m !== shownMusic) { shownMusic = m; musicEl.textContent = m; }
      const sc = scope ?? '';
      if (sc !== shownScope) { shownScope = sc; scopeEl.textContent = sc; }
      const c = clockLabel(screenMs, speed);
      if (c !== shownClock) { shownClock = c; clockEl.textContent = c; }

      q.copy(camera.quaternion).invert(); // 장면 → 카메라 좌표
      const arrowsOn = on && entered;
      v.set(sunDir[0], sunDir[1], sunDir[2]); // 해: 하늘 시계의 해 방향(아주 멀리)
      placeArrow(arrows.sun, camera, arrowsOn, sunBelow ? HUD.arrowBelow : HUD.arrow);
      v.copy(earthPos).sub(camera.position); // 지구: 실제 장면 자리 − 카메라
      placeArrow(arrows.earth, camera, arrowsOn, HUD.arrow);
    },
    stats: () => ({ on, opacity: shownOp, mood: shownMood, clock: shownClock, kp: shownKp, forecast: shownFc, music: shownMusic, scope: shownScope, sunArrow: arrows.sun.shown, earthArrow: arrows.earth.shown }),
  };
}
