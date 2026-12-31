// 지난 폭풍 다시 보기(#86): 실제 지난 폭풍 날(2024-05-10~12, G5)에 첫 모델이 냈을 3시간 뒤 Kp 예보로 바다 분위기를 시연.
// 값은 training/storm_replay.py가 만든 storm-replay.json(모델을 그날 실제 입력에 돌린 결과, 출처·모델 해시 포함).
// 3시간 블록 하나를 REPLAY_BLOCK_SEC초로 줄여 차례로 틀고, 끝나면 처음부터 다시. 순수 함수(계약 테스트 대상).
import data from './storm-replay.json';
import { gScale } from './forecast.js';

export const REPLAY = data;
export const REPLAY_BLOCK_SEC = 20; // 3시간 → 20초 (17블록 ≈ 5분 40초)
export const REPLAY_STEP_SEC = 10; // 다시 보기 중 바다가 한 단계 옮겨 가는 시간(평소 3분보다 짧게, 그래도 천천히). #202 ⑤: 20 → 10
// #202 ⑤(사람 11/21 밤 "눌러도 반응 없음"): 처음 두 블록(40초)이 잔잔 예보(Kp 1.9·1.5)라 켜도 바다가 그대로였음 [추론]
// → 예보가 처음 활동(Kp 4) 이상이 되는 블록부터 틀고, 끝나면 처음(잔잔 블록 포함)부터 한 바퀴 돎
export const REPLAY_START = Math.max(0, data.blocks.findIndex((b) => b.kp >= 4));
const BLOCK_MS = 3 * 3600 * 1000;
const iso = (ms) => new Date(ms).toISOString().replace('.000Z', 'Z');

/** 주소 옵션 `?replay`(값 없음) 또는 `?replay=2024-05-10`이면 켬 */
export function replayFromSearch(search) {
  try {
    const q = new URLSearchParams(search ?? '');
    if (!q.has('replay')) return false;
    const v = q.get('replay');
    return v === '' || v === REPLAY.storm;
  } catch {
    return false;
  }
}

/** 켠 뒤 지난 초 → 블록 번호(0 ~ 블록 수 − 1). REPLAY_START 블록부터, 끝나면 처음부터 다시 돌아 한 바퀴. 음수는 0초 */
export function replayIndexAt(sec) {
  const n = REPLAY.blocks.length;
  const i = Math.floor(Math.max(0, sec) / REPLAY_BLOCK_SEC);
  return (REPLAY_START + i) % n;
}

/** 블록 → 계약 3절 모양의 /forecast 응답(status ok). 발행은 블록 시작 10분 뒤로 둠(실제 발행 규칙과 같은 자리) */
export function replayResponse(i) {
  const b = REPLAY.blocks[i];
  const start = Date.parse(b.target_start);
  return {
    status: 'ok',
    now: iso(start + 10 * 60 * 1000),
    model_version: `replay-${REPLAY.storm}`,
    forecast: {
      kp: b.kp, storm: b.kp >= 5, g_scale: gScale(b.kp),
      target_start: iso(start), target_end: iso(start + BLOCK_MS),
      issued_at: iso(start + 10 * 60 * 1000), valid_until: iso(start + BLOCK_MS),
      model_version: `replay-${REPLAY.storm}`,
    },
  };
}

/**
 * 화면 아래 가운데 흐린 줄(#312 ⑦, 사람 11/24 03시): '바다 돔 (연출)'·'우주 날씨 연출: …'은 출처 패널에만 두고,
 * 이 줄은 지난 폭풍 다시 보기 중(index ≥ 0)에만 그 진행 문구. 아니면 빈 글자
 */
export function bottomLabel(replayIndex) {
  return Number.isInteger(replayIndex) && replayIndex >= 0 && replayIndex < REPLAY.blocks.length ? replayLabel(replayIndex) : '';
}

/** 흐린 표시 문구: "다시 보기: 2024-05-10 폭풍 · 5/11 00시 UTC 예보 Kp 7.86" (글자는 적게) */
export function replayLabel(i) {
  const b = REPLAY.blocks[i];
  const d = new Date(Date.parse(b.target_start));
  const hh = String(d.getUTCHours()).padStart(2, '0');
  return `다시 보기: ${REPLAY.storm} 폭풍 · ${d.getUTCMonth() + 1}/${d.getUTCDate()} ${hh}시 UTC 예보 Kp ${b.kp.toFixed(2)}`;
}
