// 헬멧 화면(HUD)에 모으는 정보의 글자(#169, 사람 11/22): 이미 있는 정보만 — 우주 날씨 Kp 작은 게이지, 지금 노래, 망원 대상 이름·거리.
// 새 계기판 연출(산소·심박 같은 가짜 수치)은 하지 않음. 순수 함수만(화면은 helmet-hud.js).
import { LANDMARK_DISTANCE, koreanNumber } from './sky-card.js';

/**
 * Kp 게이지: 0~9 눈금 9칸 중 다다른 칸(정수 부분 — 4.99는 4칸, 5.00부터 5칸, 폭풍 경계와 같게) + 글자.
 * 글자는 받은 소수 2자리 그대로(계약 3절 재반올림 금지 — 예보 상자 kpText와 같음). 모르면 null(그리지 않음 — 지어내지 않음)
 */
export function kpGauge(kp) {
  if (typeof kp !== 'number' || !Number.isFinite(kp)) return null;
  const k = Math.min(9, Math.max(0, kp));
  return { filled: Math.floor(k), text: `Kp ${k.toFixed(2)}` };
}

/** 가짜(시연) 예보일 때 HUD 줄 끝에 붙는 구분 — 예보 상자의 '가짜 응답 · 개발·시연용'과 같은 뜻 */
export const FAKE_HUD_TAG = '가짜 응답(시연)';

/** main.js showForecast(view, fake)가 HUD에 넘기는 상태: 가짜 응답이면 표시를 붙임(Codex d80b129 지적 2) */
export function hudForecastState(view, fake) {
  return view && fake ? { ...view, fake: true } : view;
}

/**
 * 1인칭 HUD의 예보 한 줄(계약 3·5절 필수 표시를 HUD로 옮김 — 1인칭에서는 예보 상자를 숨기므로):
 * 상태 문구(준비 중·만료·받지 못함 등) · 예보 Kp·대상 구간·만료. '연출' 표시는 출처 패널에만(#312 ⑥). view = forecast.js forecastView 결과
 */
export function hudForecastLine(view) {
  if (!view) return '';
  return [view.headline, view.detail, view.fake ? FAKE_HUD_TAG : ''].filter(Boolean).join(' · ');
}

/** 거리(km) → '약 1.5억 km' · '약 7.7만 km' · '약 3,474 km' */
export function kmLabel(km) {
  if (!(km > 0)) return null;
  if (km >= 1e8) return `약 ${(km / 1e8).toFixed(1)}억 km`;
  if (km >= 1e4) return `약 ${(km / 1e4).toFixed(1)}만 km`;
  return `약 ${Math.round(km).toLocaleString('ko-KR')} km`;
}

/** 광년 → 정보 카드(sky-card.js)와 같은 글자: '약 250만 광년' · '약 2만 5,000 광년' · '약 445 광년' (유효 숫자 3자리) */
export function lyLabel(ly) {
  if (!(ly > 0)) return null;
  return `약 ${koreanNumber(ly)} 광년`;
}

export const SUN_KM = 1.496e8; // 지구 근처에서 본 해(1 AU, 1년 동안 ±1.7% — 소수 첫째 자리 '1.5억'은 같음)

/**
 * 망원 대상까지 거리 글자. planetsAu = { 행성 키: 관측자에서 거리(AU) }, earthKm = 이 달에서 지구까지(화면 설정 거리 — 진짜 달의 1/5, 연출)
 * @returns {string|null}
 */
export function targetDistance(key, { planetsAu = {}, earthKm = null, auKm = 149_597_870.7 } = {}) {
  if (key === 'sun') return kmLabel(SUN_KM);
  if (key === 'earth') return earthKm ? `${kmLabel(earthKm)} (연출)` : null;
  if (Object.hasOwn(planetsAu, key)) return kmLabel(planetsAu[key] * auKm);
  // 명소 거리는 정보 카드와 같은 표(1차 자료 확인 11/22·11/23, 출처 URL 포함) — HUD와 카드가 다른 숫자를 보이지 않게(Codex 008f770 지적 2)
  if (Object.hasOwn(LANDMARK_DISTANCE, key)) return lyLabel(LANDMARK_DISTANCE[key].ly);
  return null;
}

/** 망원 한 줄: '망원 ×40 · 목성 · 약 6.3억 km'. 망원이 아니면 null. 잠근 대상이 없으면 배율만 */
export function scopeLine(teleText, name, distance) {
  if (!teleText) return null;
  return [teleText, name, distance].filter(Boolean).join(' · ');
}
