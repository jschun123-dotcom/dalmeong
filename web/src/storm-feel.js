// 우주 폭풍을 바다 말고도 느끼게(#49, 결정 017 Q82): three.js·Web Audio와 무관한 순수 계산 (계약 테스트 대상).
// 신호는 바다 분위기(#113, sea-mood.js)와 같은 것 — 예보 단계 level(잔잔 0 · 활동 1 · 폭풍 2, 단계 사이는 몇 분에 걸쳐 이어짐).
// 그래서 소리·반짝임·CME가 바다와 같은 박자로 천천히 바뀐다(결정 008·011: 갑작스러운 변화 없이).
//   ① 우주 날씨 소리: 실제 자기권 코러스 녹음. 단계가 높을수록 조금 더 들리게(잔잔에도 아주 작게 있음)
//   ② 바이저 입자 반짝임: 양성자 폭풍 때 위성 카메라에 찍히는 흰 점처럼. 폭풍 때만, 드물고 작고 부드럽게(깜빡임 없이)
//   ③ CME: SOHO LASCO C2 실제 코로나그래프 사진. 망원으로 해를 볼 때 해 둘레에 은은하게
import { LASCO_CME } from './sources.js';

/**
 * 단계별 값. chorus: 코러스 음량 배율(0~1, 라디오 채널 음량에 곱함) / whistlePerMin: 휘슬러 평균 횟수 / sparklePerMin: 바이저 반짝임 평균 횟수 /
 * cme: CME 사진 세기(0~1) / auroraHeight: 오로라 층을 위로만 몇 배(Q84, 1 = 실제) / auroraGlow: 오로라 밝기 배율(잔잔은 아주 희미하게)
 */
export const FEEL_PARAMS = {
  calm: { chorus: 0.25, whistlePerMin: 0, sparklePerMin: 0, cme: 0, auroraHeight: 2, auroraGlow: 0.3 },
  active: { chorus: 0.55, whistlePerMin: 0.5, sparklePerMin: 0, cme: 0.35, auroraHeight: 3.5, auroraGlow: 0.7 },
  storm: { chorus: 1.0, whistlePerMin: 1.2, sparklePerMin: 2.5, cme: 1.0, auroraHeight: 5, auroraGlow: 1.0 },
};
const ORDER = ['calm', 'active', 'storm'];
/** #312 ⑪(사람 11/24 '오로라도 좀 연하게'): 활동·폭풍 단계의 오로라 밝기에만 곱함(임시 0.6, ?tune=1 '오로라 진하기'). 잔잔은 그대로 */
export const AURORA_DIM = { k: 0.6 };
const glowOf = (stage) => FEEL_PARAMS[stage].auroraGlow * (stage === 'calm' ? 1 : AURORA_DIM.k);

/** level(0~2) → 값. 단계 사이는 바다(moodParams)와 같은 smoothstep. 범위 밖·숫자 아님은 잘라서/잔잔으로 */
export function feelParams(level) {
  const x = Number.isFinite(level) ? Math.min(2, Math.max(0, level)) : 0;
  const i = Math.min(1, Math.floor(x));
  const u = x - i;
  const k = u * u * (3 - 2 * u);
  const a = FEEL_PARAMS[ORDER[i]];
  const b = FEEL_PARAMS[ORDER[i + 1]];
  const out = {};
  for (const key of Object.keys(a)) out[key] = a[key] + (b[key] - a[key]) * k;
  out.auroraGlow = glowOf(ORDER[i]) + (glowOf(ORDER[i + 1]) - glowOf(ORDER[i])) * k;
  return out;
}

// ── ① 소리 ──
export const SOUND = {
  baseGain: 0.18, // 채널 음량 1·폭풍일 때의 최대. 바다·음악 뒤에 깔리는 정도
  crossfadeSec: 4, // 짧은 녹음을 이어 틀 때 겹쳐 넘기는 길이(이음매가 안 들리게)
  rampSec: 6, // 음량이 바뀔 때 따라가는 시간 상수(급변 없이)
  minWhistleGapSec: 25, // 휘슬러 사이 최소 간격(드물게)
  whistleGain: 0.6, // 코러스 대비 휘슬러 음량
};

/** 코러스 실제 음량: 채널 음량(0~1, 이미 제곱 곡선을 지난 값) × 단계 배율 × 기본. 끄면 0 */
export function chorusGain(level, channel = 1, on = true) {
  if (!on) return 0;
  const ch = Number.isFinite(channel) ? Math.min(1, Math.max(0, channel)) : 0;
  return SOUND.baseGain * ch * feelParams(level).chorus;
}

/**
 * 짧은 녹음(lenSec)을 겹쳐 이어 틀 때 n번째 조각의 시작 시각(소리 시계). 조각마다 crossfadeSec만큼 겹친다.
 * 녹음이 겹침의 두 배보다 짧으면 겹침을 녹음의 1/3로 줄인다
 */
export function loopSchedule(originSec, lenSec, n, crossfadeSec = SOUND.crossfadeSec) {
  const xf = Math.min(crossfadeSec, lenSec / 3);
  return { start: originSec + n * (lenSec - xf), fade: xf };
}

// ── 시드 고정 난수(같은 시드·같은 dt 순서 = 같은 반짝임·휘슬러, 재현 가능) ──
export function rng(seed) {
  let x = seed >>> 0 || 1;
  return () => {
    x = (x * 1664525 + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

/**
 * 드문 사건의 다음 간격(초): 평균 perMin회/분의 지수 분포, 단 minGapSec보다 짧지 않게. perMin이 0 이하면 Infinity(없음)
 */
export function nextGapSec(perMin, u, minGapSec = 0) {
  if (!(perMin > 0)) return Infinity;
  const uu = Math.min(1 - 1e-9, Math.max(1e-9, u));
  return Math.max(minGapSec, (-Math.log(uu) * 60) / perMin);
}

// ── ② 바이저 반짝임 ──
export const SPARKLE = {
  lifeSec: 1.8, // 한 점이 나타났다 사라지는 시간(부드럽게, 깜빡임 없이)
  minGapSec: 6, // 점 사이 최소 간격(드물게)
  peak: [0.25, 0.55], // 가장 밝을 때의 불투명도 범위
  radiusPx: [0.8, 1.8], // 반지름(CSS 픽셀) 범위 — 작게
  margin: 0.08, // 화면 가장자리에서 떨어진 정도(비율)
};

/** 한 점의 밝기(0~1): 0 → 1 → 0, 시작·끝에서 기울기 0(sin²). 수명 밖은 0 */
export function sparkleEnvelope(ageSec, lifeSec = SPARKLE.lifeSec) {
  if (!(ageSec > 0) || ageSec >= lifeSec) return 0;
  return Math.sin((Math.PI * ageSec) / lifeSec) ** 2;
}

/**
 * 반짝임 일정: step(dt, perMin)마다 새 점을 만들고 수명이 끝난 점을 지운다. 점은 화면 비율 좌표(0~1)
 * @returns {{ step(dt:number, perMin:number): Array<{x:number,y:number,r:number,peak:number,age:number,alpha:number}>, readonly count:number }}
 */
export function createSparkles(seed = 49) {
  const r = rng(seed);
  const dots = [];
  let wait = null; // 다음 점까지 남은 시간(초)
  const lerp = (a, b, t) => a + (b - a) * t;
  return {
    step(dt, perMin) {
      const d = Number.isFinite(dt) && dt > 0 ? dt : 0;
      for (const p of dots) p.age += d;
      for (let i = dots.length - 1; i >= 0; i--) if (dots[i].age >= SPARKLE.lifeSec) dots.splice(i, 1);
      if (!(perMin > 0)) {
        wait = null; // 폭풍이 지나가면 다음 폭풍은 새로 셈
      } else {
        if (wait === null) wait = nextGapSec(perMin, r(), SPARKLE.minGapSec);
        wait -= d;
        if (wait <= 0) {
          const m = SPARKLE.margin;
          dots.push({
            x: lerp(m, 1 - m, r()),
            y: lerp(m, 1 - m, r()),
            r: lerp(SPARKLE.radiusPx[0], SPARKLE.radiusPx[1], r()),
            peak: lerp(SPARKLE.peak[0], SPARKLE.peak[1], r()),
            age: 0,
          });
          wait = nextGapSec(perMin, r(), SPARKLE.minGapSec);
        }
      }
      for (const p of dots) p.alpha = p.peak * sparkleEnvelope(p.age);
      return dots;
    },
    get count() { return dots.length; },
  };
}

const SPARKLE_KEY = 'dalmeong.visorSparkle';
/** 설정 '바이저 반짝임' — 기본 켜짐. 저장 못 하면 켜짐 */
export function loadSparkleEnabled(storage) {
  try {
    return storage?.getItem(SPARKLE_KEY) !== '0';
  } catch {
    return true;
  }
}
export function saveSparkleEnabled(storage, on) {
  try {
    storage?.setItem(SPARKLE_KEY, on ? '1' : '0');
  } catch {
    /* 저장 못 하면 이번만 */
  }
}

// ── ③ CME ──
export const CME = {
  maxOpacity: 0.15, // 은은하게(망원 ×37에서 화면을 채우므로 낮게, 블룸이 더함)
  teleStart: 0.7, // 시야가 기본의 70%보다 좁아지면(망원) 나타나기 시작
  teleFull: 0.35, // 35%에서 다 보임
  // 사진 기하(LASCO C2 1024px 원본 기준): 해 원(흰 동그라미) 반지름 82px, 사진 반폭 512px
  sunRadiusFrac: 82 / 512,
  occulterFrac: 190 / 512, // 가림판 가장자리(이 안은 사진에 정보 없음 → 투명)
};

/** 망원 정도(0~1): fov/기본 fov 비율이 teleStart → teleFull로 갈 때 0 → 1(smoothstep) */
export function teleAmount(fovRatio) {
  if (!Number.isFinite(fovRatio)) return 0;
  const t = (CME.teleStart - fovRatio) / (CME.teleStart - CME.teleFull);
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
}

/** CME 사진 불투명도 = 단계 세기 × 망원 정도 × 최대 */
export function cmeOpacity(level, fovRatio) {
  return CME.maxOpacity * feelParams(level).cme * teleAmount(fovRatio);
}

/** 사진 판의 한 변 길이 = 장면 속 해 지름 × (사진 반폭 / 해 반지름) — 사진 속 해 원이 장면의 해와 겹치게 */
export function cmePlaneSize(sunDiameter) {
  return sunDiameter / CME.sunRadiusFrac;
}

/** 출처 패널 문구(SOHO 이용 조건: 출처 표시, 'SOHO (ESA & NASA)' 허용) */
export function cmeCreditText(c = LASCO_CME) {
  return `CME: Courtesy of ${c.credit}, LASCO C2 ${c.observedAtUtc.slice(0, 16).replace('T', ' ')} UT 촬영(2024년 5월 G5 폭풍 무렵, 실제 사진) · ${c.processed}`;
}