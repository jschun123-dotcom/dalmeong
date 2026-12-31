// 처음 들어갈 때 '준비가 끝난 뒤 보여 주기'(#170 ③, 사람 승인 11/22 — Q135 밝아지기와 합침). 순수 계산.
// 들어가기를 누르면 화면은 어두운 채로(제목 뒤와 같은 밝기) 셰이더 미리 컴파일·텍스처 미리 올리기·은하수 굽기를 하고,
// 그게 끝난 뒤 프레임 간격이 고르게 된 것을 보고 나서 2.5초에 걸쳐 밝아진다(wake.js). 아무리 늦어도 maxSec 뒤에는 밝아지기 시작.
// 발표 부록 F의 yield(준비가 끝날 때까지 기다렸다가 넘겨줌)와 같은 생각.

export const READY = {
  maxSec: 6, // 최대 대기(초) — 느린 PC·받기 실패여도 이 뒤에는 보여 줌
  stableFrames: 10, // 준비가 끝난 뒤 이만큼 연속으로
  stableMs: 60, // 프레임 간격이 이 아래(약 16 fps 넘게)면 '고르다'
};

/** startSec = 들어가기를 누른 시각(초) */
export function createReadyGate(startSec) {
  return { start: startSec, tasksDone: false, recent: [], readyAt: null, why: null };
}

/**
 * 한 프레임. intervalMs = 지난 프레임과의 간격. 준비(tasksDone)가 끝나기 전의 프레임은 세지 않음(컴파일 중 우연히 고른 것 제외).
 * 돌려주는 값 = 이제 밝아지기 시작해도 되나(한 번 true면 계속 true). why: 'stable' | 'timeout'
 */
export function stepReadyGate(g, nowSec, intervalMs, cfg = READY) {
  if (g.readyAt !== null) return true;
  if (!g.tasksDone) g.recent.length = 0;
  else if (Number.isFinite(intervalMs) && intervalMs > 0) {
    g.recent.push(intervalMs);
    if (g.recent.length > cfg.stableFrames) g.recent.shift();
  }
  if (g.recent.length >= cfg.stableFrames && Math.max(...g.recent) <= cfg.stableMs) {
    g.readyAt = nowSec;
    g.why = 'stable';
  } else if (nowSec - g.start >= cfg.maxSec) {
    g.readyAt = nowSec;
    g.why = 'timeout';
  }
  return g.readyAt !== null;
}

/**
 * 준비 작업(promise 목록)이 성공·실패와 상관없이 모두 끝나면 tasksDone = true.
 * 하나가 먼저 실패해도 나머지(은하수 굽기 등)를 기다림 — 늦어지면 최대 대기는 stepReadyGate가 처리(Codex 검토 #248 ①)
 */
export function markTasksDone(g, tasks) {
  return Promise.allSettled(tasks).then(() => {
    g.tasksDone = true;
  });
}
