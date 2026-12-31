// 태양 타임랩스의 실제 플레어 표시(#89, 우주 현상 조사 7절 2위). 순수 함수만 — 화면은 sun.js가 부른다.
// - 자료: NOAA SWPC GOES X선 플레어 최근 7일 JSON(태양 7일 타임랩스와 같은 길이, CORS 허용 [확인 11/20]).
// - M급 이상만. 플레어는 8~16분이라 1시간 간격 사진에는 대부분 안 잡힌다 → 목록이 사건을 알려 준다.
// - 타임랩스는 하루를 10초에 돌리므로 플레어 순간(0.1초 남짓)만 띄우면 못 읽는다 → 정점 뒤 화면 6초 동안 보이게
//   창을 잡고, 창 안에 여러 개면 가장 강한 것 하나만(가까이 붙은 플레어로 글자가 툭툭 바뀌지 않게). 깜빡임·소리 없음.

export const FLARE_URL = 'https://services.swpc.noaa.gov/json/goes/primary/xray-flares-7-day.json';
export const FLARE = {
  showSec: 6, // 정점 뒤 화면에서 머무는 시간(타임랩스 속도로 실제 시간 창을 정함)
  fadeSec: 2, // 글자가 나타나고 사라지는 시간
};
const HOUR_MS = 3_600_000;
const KST_MS = 9 * HOUR_MS;
const BASE = { A: 1e-8, B: 1e-7, C: 1e-6, M: 1e-5, X: 1e-4 }; // GOES 1~8Å 등급 기준 세기(W/m²)

/** 'M2.4' → 2.4e-5 W/m². 형식이 틀리면 NaN */
export function classFlux(cls) {
  const m = /^([ABCMX])(\d+(?:\.\d+)?)$/.exec(typeof cls === 'string' ? cls.trim() : '');
  return m ? BASE[m[1]] * Number(m[2]) : NaN;
}

/** M1.0 이상(M·X)인가 */
export function isMajor(cls) {
  return classFlux(cls) >= BASE.M;
}

const isoMs = (s) => (typeof s === 'string' && s.endsWith('Z') ? Date.parse(s) : NaN);

/**
 * SWPC JSON → M급 이상 플레어 [{ cls, flux, beginT, maxT, endT }] (정점 시각 순). 정점 시각이 없거나 깨진 것('Unk' 등)·
 * 같은 시작 시각 중복은 뺀다. 세기는 max_xrlong이 있으면 그것, 없으면 등급 글자에서.
 */
export function parseFlares(json) {
  if (!Array.isArray(json)) return [];
  const seen = new Set();
  const out = [];
  for (const f of json) {
    if (!f || typeof f !== 'object' || !isMajor(f.max_class)) continue;
    const maxT = isoMs(f.max_time);
    if (!Number.isFinite(maxT)) continue;
    const beginT = Number.isFinite(isoMs(f.begin_time)) ? isoMs(f.begin_time) : maxT;
    if (seen.has(beginT)) continue;
    seen.add(beginT);
    const flux = Number.isFinite(f.max_xrlong) && f.max_xrlong > 0 ? f.max_xrlong : classFlux(f.max_class);
    const endT = isoMs(f.end_time); // #245 둘레 밝아짐이 끝나는 시각(없거나 'Unk'면 NaN → sun-304.js가 어림)
    out.push({ cls: f.max_class.trim(), flux, beginT, maxT, endT });
  }
  return out.sort((a, b) => a.maxT - b.maxT);
}

/** 정점 뒤 머무는 실제 시간(ms): 화면 showSec초 = 실제 몇 시간인지(secPerHour = 실제 1시간이 화면 몇 초) */
export function holdMsFor(secPerHour, showSec = FLARE.showSec) {
  return secPerHour > 0 ? Math.round((showSec / secPerHour) * HOUR_MS) : 0; // 정수 ms(경계 비교가 소수 오차로 흔들리지 않게)
}

/**
 * 타임랩스가 보여 주는 시각 shownT(ms)에 띄울 플레어. 정점이 [shownT − holdMs, shownT] 안인 것 중 가장 강한 것
 * (같으면 늦은 것). 없으면 null. shownT가 숫자가 아니면(돌아가는 중 등) null.
 */
export function flareAt(flares, shownT, holdMs) {
  if (!Number.isFinite(shownT)) return null;
  let best = null;
  for (const f of flares) {
    if (f.maxT > shownT || shownT - f.maxT > holdMs) continue;
    if (!best || f.flux > best.flux || (f.flux === best.flux && f.maxT > best.maxT)) best = f;
  }
  return best;
}

/**
 * 타임랩스 시계 값 → 지금 보여 주는 실제 시각(ms). 재생 중 = 가장 최근 사진 − hoursAgo, 지금에 머묾 = 가장 최근 사진.
 * 처음으로 돌아가는 중(두 끝을 섞음)은 시각이 하나가 아니므로 NaN(표시 안 함).
 */
export function shownTime(latestT, clock) {
  if (!Number.isFinite(latestT) || !clock || clock.phase === 'return') return NaN;
  return latestT - Math.max(0, clock.hoursAgo ?? 0) * HOUR_MS;
}

/** 'M2.4 플레어 · 11/19 22:24 KST' (정점 시각, 한국 시각) */
export function flareText(f) {
  const d = new Date(f.maxT + KST_MS);
  const p = (n) => String(n).padStart(2, '0');
  return `${f.cls} 플레어 · ${d.getUTCMonth() + 1}/${d.getUTCDate()} ${p(d.getUTCHours())}:${p(d.getUTCMinutes())} KST`;
}

/**
 * 글자 한 줄의 느긋한 전환(상태를 바꾸고 돌려줌). want = 보여야 할 글자('' = 없음).
 * 보이는 중에 다른 글자가 오면 먼저 fadeSec 동안 사라진 뒤 바꿔서 다시 나타난다(툭 바뀌지 않게).
 * 반환 { text, visible }: 화면은 text를 넣고 opacity를 visible로(CSS transition = fadeSec).
 */
export function createLabelState() {
  return { text: '', visible: false, fading: 0 };
}
export function stepLabel(s, want, dt, fadeSec = FLARE.fadeSec) {
  if (s.fading > 0) {
    s.fading = Math.max(0, s.fading - dt);
    if (s.fading > 0) return s;
    s.text = want; // 다 사라졌으니 바꿈
    s.visible = want !== '';
    return s;
  }
  if (want === s.text) {
    s.visible = want !== '';
    return s;
  }
  if (s.visible) {
    s.visible = false; // 먼저 사라짐
    s.fading = fadeSec;
    return s;
  }
  s.text = want;
  s.visible = want !== '';
  return s;
}
