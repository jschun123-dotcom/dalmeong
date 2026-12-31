// 오로라 그림 켜기/끄기 (Q32): 예보 처리(상태·검증·문구)는 그대로, 그림만 설정으로.
// Q84(결정 017): 기본 켜짐(은은하게, 높이는 연출). 예전 기본 꺼짐 때 저장된 값은 새 키로 바꿔 묻지 않는다 — 모두 한 번 켜진 채 시작.
// 꺼져 있으면 셰이더를 그리지 않는다(성능). 계산·셰이더 코드는 2단계 저궤도 오로라(#47)에서 다시 쓴다.

export const AURORA_SETTING_KEY = 'dalmeong.aurora.v2';

/** 저장된 값이 'off'일 때만 꺼짐. 저장소를 못 쓰면(사생활 보호 모드 등) 기본값 켜짐. */
export function loadAuroraEnabled(storage) {
  try {
    return storage?.getItem(AURORA_SETTING_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveAuroraEnabled(storage, on) {
  try {
    storage?.setItem(AURORA_SETTING_KEY, on ? 'on' : 'off');
  } catch { /* 저장 못 해도 이번 화면에서는 적용 */ }
}

/** 오로라에 줄 목표 단계: 켜져 있으면 예보 단계 그대로(기존 동작), 꺼져 있으면 끔(null). */
export function auroraTarget(enabled, band) {
  return enabled ? band : null;
}
