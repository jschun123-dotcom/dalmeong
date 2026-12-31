// 힐링 공간 안 api 끊김 알림(#196): 위 가운데 연결 띠(conn-band.js)에 "예보를 잠시 못 받고 있어요"를 보일지 정한다.
// 예보 받기가 실패하면 그때부터 /api/health를 CHECK_MS마다 확인하고, 연달아 FAIL_AFTER번 실패하면 띠에 보인다.
// 한 번이라도 성공하면 띠에서 내리고 확인을 멈춘다(평소에는 따로 요청하지 않음). 결정 008·011: 글자 적게, 천천히.
// 늦게 도착한 확인 결과(그사이 예보가 먼저 성공·실패를 알림)는 버린다(세대 번호, Codex 9aab7f2 지적 3).

export const FAIL_AFTER = 2; // 한 번 실패는 흔한 일(배포 중 몇 초) — 두 번 연달아일 때만
export const CHECK_MS = 15_000;
const TIMEOUT_MS = 5_000;

/** 순수 상태: report(ok) → 보일지. 테스트용으로 따로 둔다 */
export function createNetState(failAfter = FAIL_AFTER) {
  let fails = 0;
  return {
    report(ok) {
      fails = ok ? 0 : fails + 1;
      return fails >= failAfter;
    },
    get failing() {
      return fails > 0;
    },
  };
}

/**
 * 겹친 요청 중 마지막 것만(Codex 57ef562): begin()으로 번호를 받고, 답이 오면 isLatest(번호)일 때만 결과를 쓴다.
 * 예보 받기가 늦게 끝나 순서가 바뀌어도(예전 요청의 성공이 최신 실패 뒤에 도착) 끊김 알림·재확인을 지우지 않게.
 */
export function createLatest() {
  let n = 0;
  return { begin: () => ++n, isLatest: (seq) => seq === n };
}

/**
 * 예보 요청 순서 제어(main.js refreshForecast가 씀, Codex f1eab10): fetch(request)는 요청을 보내고 기다린 뒤
 * 그사이 더 새 요청(fetch·skip)이 없을 때만 report(답이 있는지)를 부른다. 돌려주는 isLatest로 화면 반영도 같이 정한다.
 * skip(): 실시간이 아닌 갱신(가짜 응답 등) — 앞서 보낸 요청의 답을 버리게 한다.
 */
export function createLatestReport(report) {
  const latest = createLatest();
  return {
    skip() {
      latest.begin();
    },
    async fetch(request) {
      const seq = latest.begin();
      const res = await request();
      const isLatest = latest.isLatest(seq);
      if (isLatest) report(res !== null);
      return { res, isLatest };
    },
  };
}

async function defaultCheck(fetchFn) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetchFn('/api/health', { cache: 'no-store', signal: ctrl.signal });
    return r.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * onShow(show): 결과가 들어올 때마다 띠에 보일지 알린다 — 보통 connBand.setApi.
 * 돌려주는 report(ok)를 예보 받기 결과마다 부른다. check·setTimer는 테스트에서 바꿔 끼운다.
 */
export function createNetLine(onShow, {
  check = () => defaultCheck(globalThis.fetch.bind(globalThis)),
  setTimer = (fn, ms) => setTimeout(fn, ms),
  clearTimer = (t) => clearTimeout(t),
} = {}) {
  const state = createNetState();
  let timer = null;
  let shown = false;
  let gen = 0; // 결과가 들어올 때마다 1씩: 확인을 보낸 뒤 다른 결과가 먼저 오면 그 확인의 답은 버림
  function report(ok) {
    gen++;
    shown = state.report(ok);
    onShow(shown);
    if (!state.failing) {
      if (timer !== null) clearTimer(timer);
      timer = null;
    } else if (timer === null) {
      timer = setTimer(tick, CHECK_MS);
    }
  }
  async function tick() {
    timer = null;
    const mine = ++gen;
    const ok = await check();
    if (mine !== gen) return; // 그사이 예보가 먼저 알림(그 결과가 더 새것)
    report(ok);
  }
  return { report, get shown() { return shown; } };
}
