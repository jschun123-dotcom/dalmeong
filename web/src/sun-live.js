// 망원 해 일렁임 (#177, 계약 29절): 1인칭 망원으로 해를 볼 때만 최근 1시간·2분 칸 실제 사진(SDO AIA 193Å, Helioviewer 거쳐)을
// 빠르게 돌려 4일 타임랩스 위에 겹친다. 순수 함수만 — 화면은 sun.js가 부른다(304Å 겹치기 #245와 같은 자리·같은 사진 들고 있기).
// - 사실: 사진·촬영 시각은 실제. 연출(빨리 감기): 1시간을 약 12초에 한 바퀴(약 300배), 이웃한 두 장 섞기
export const LIVE = {
  url: '/images/sun/live/live.json',
  prefix: '/images/sun/live/',
  loopSec: 12, // 최근 1시간을 이만큼에 한 바퀴(임시, 사람이 ?tune=1로 고름)
  minFrames: 10, // 이보다 적으면 일렁임이 안 보여 쓰지 않음
  maxAgeMs: 6 * 3_600_000, // 마지막 장이 이보다 오래되면 '최근'이 아님
  refreshMs: 10 * 60_000, // 수집기는 10분마다 — 망원으로 보는 동안 10분마다 목록 다시
  relistMs: 30_000, // 사진이 실패(404 등)하면 이만큼 뒤 목록 다시(Codex 92468ba ②, 계속 실패해도 요청이 몰리지 않게)
  lookahead: 2, // 지금 두 장 다음으로 미리 받아 둘 장 수(그래픽 메모리는 몇 장만)
  // 겹친 사진의 대비(#177 점검, ?tune=1 슬라이더 — 1시간 193Å 변화가 작아 멈춘 듯 보이는지 사람이 키워 봄). 1 = 사진 그대로(기본)
  contrast: 1,
};

/**
 * __dalmeong.stats().sun.live 한 묶음(#177 '서버에서 안 움직임' — 사람이 아침에 서버에서 바로 확인):
 * 조건(1인칭·망원 배율·해와 화면 가운데 거리)·목록·사진·재생을 각각 참/거짓으로, why = 맨 처음 막힌 단계(모두 되면 '재생 중')
 */
export function liveStatus({ firstPerson, telescope, sunOffDeg, nearLimitDeg, list, frames, loaded, pos, on, amt }) {
  const near = Number.isFinite(sunOffDeg) && Number.isFinite(nearLimitDeg) && sunOffDeg < nearLimitDeg;
  const conditions = { firstPerson: !!firstPerson, telescope: !!telescope, sunNearCenter: near };
  const listed = list === 'ok';
  const steps = [
    [conditions.firstPerson, '1인칭이 아님'],
    [conditions.telescope, '망원 배율이 아님(휠로 더 당기기)'],
    [conditions.sunNearCenter, '해가 화면 가운데에서 멂'],
    [list !== 'never', '목록을 아직 안 받음'],
    [listed, list === 'pending' ? '목록 받는 중' : '목록을 못 받음·쓸 수 없음(404·형식·10장 미만·6시간 넘음)'],
    [loaded >= 2, '사진을 받는 중'],
    [!!on, '겹치기 준비 중'],
  ];
  const blocked = steps.find(([ok]) => !ok);
  return {
    conditions,
    sunOffDeg: Number.isFinite(sunOffDeg) ? Math.round(sunOffDeg * 10) / 10 : null,
    nearLimitDeg: Number.isFinite(nearLimitDeg) ? Math.round(nearLimitDeg * 10) / 10 : null,
    list, listed, frames, loaded,
    pos: Math.round(pos * 100) / 100,
    playing: !!on && (amt ?? 0) > 0.5,
    amt: Math.round((amt ?? 0) * 100) / 100,
    loopSec: LIVE.loopSec, contrast: LIVE.contrast,
    why: blocked ? blocked[1] : '재생 중',
  };
}

/** 계약 29절 live.json → [{ url, t }](오래된 순) 또는 null(쓰지 않음 → 4일 타임랩스 그대로) */
export function parseSunLive(data, nowMs = Date.now()) {
  if (!data || typeof data !== 'object' || data.schema !== 1 || data.instrument !== 'SDO/AIA' || data.wavelength_a !== 193
    || !Array.isArray(data.frames)) return null;
  const frames = data.frames
    .filter((f) => f && typeof f.observed_at === 'string' && f.observed_at.endsWith('Z') && Number.isFinite(Date.parse(f.observed_at))
      && typeof f.image === 'string' && f.image.startsWith(LIVE.prefix))
    .map((f) => ({ url: f.image, t: Date.parse(f.observed_at) }))
    .sort((a, b) => a.t - b.t);
  if (frames.length < LIVE.minFrames) return null;
  if (nowMs - frames[frames.length - 1].t > LIVE.maxAgeMs) return null;
  return frames;
}

/** 재생 자리 pos(0 ~ n, 소수) → 섞을 두 장 { a, b, mix }. 마지막 → 처음도 섞어 이음(한 바퀴가 툭 끊기지 않게) */
export function livePair(pos, n) {
  const p = ((pos % n) + n) % n;
  const a = Math.floor(p);
  return { a, b: (a + 1) % n, mix: p - a };
}

/**
 * 재생 자리 한 걸음: 1초에 n / loopSec 장. 다음 장(b)이 아직 안 받아졌으면 지금 장 끝에서 멈춰 기다림(빈 사진·건너뛰기 없이)
 */
export function stepLivePos(pos, dt, n, isReady, loopSec = LIVE.loopSec) {
  const { a, b } = livePair(pos, n);
  if (!isReady(a) || !isReady(b)) return Math.floor(((pos % n) + n) % n); // 두 장이 다 있을 때만 움직임
  // 한 걸음에 다음 칸까지만(프레임이 길게 멈췄다 와도 사진을 건너뛰지 않고 차례로)
  const next = Math.min(pos + (Math.max(0, dt) * n) / loopSec, a + 1.999);
  const nb = livePair(next, n);
  if (nb.a !== a && !isReady(nb.b)) return a + 0.999; // 다음 칸으로 넘어갈 차례인데 그다음 장이 없으면 그 앞에서 기다림
  return ((next % n) + n) % n;
}

/** 들고 있을 장 번호: 지금 두 장 + 앞으로 lookahead장(한 바퀴 돌면 처음으로) */
export function liveHold(pos, n, lookahead = LIVE.lookahead) {
  const { a } = livePair(pos, n);
  const out = [];
  for (let k = 0; k < Math.min(n, 2 + lookahead); k++) out.push((a + k) % n);
  return out;
}

/**
 * 목록 받기 + 재생 한 묶음(#177 '서버에서 안 움직임' 점검 — 조건 → 목록 → 재생을 한 시험으로 보려고 sun.js에서 꺼냄).
 * step(dt, want): want(1인칭 망원·해가 화면 가까이)일 때만 목록을 받고(처음 한 번, 그 뒤 refreshMs마다, 사진이 빠지면 relistMs 뒤),
 * 받은 목록을 player에 넣고 한 걸음. 돌려주는 값 = player.step 결과
 */
export function createLiveFeed({ player, fetchJson, now = () => Date.now(), clock = () => performance.now() }) {
  let askedAt = -Infinity;
  let loading = null;
  let list = 'never'; // 'never' 안 받음 · 'pending' 받는 중 · 'ok' 씀 · 'none' 못 받음·쓸 수 없음(stats)
  const load = () => {
    if (list === 'never') list = 'pending';
    loading = Promise.resolve()
      .then(() => fetchJson(LIVE.url))
      .then((data) => parseSunLive(data, now()), () => null)
      .then((got) => { player.setFrames(got); list = got ? 'ok' : 'none'; loading = null; });
    return loading;
  };
  return {
    get loading() { return loading; },
    /** 목록 상태(stats용) */
    get list() { return list; },
    step(dt, want) {
      const t = clock();
      if (want && t - askedAt > LIVE.refreshMs) { askedAt = t; load(); }
      const r = player.step(dt, want);
      // 사진이 빠졌으면(404 등) 목록을 곧 다시 — 같은 장이 계속 실패해도 relistMs에 한 번까지만
      if (r.needList) askedAt = Math.min(askedAt, t - LIVE.refreshMs + LIVE.relistMs);
      return r;
    },
  };
}

/**
 * 망원 일렁임 재생기(Codex 92468ba ②): sun.js가 매 프레임 step(dt, want)를 부른다. store = sun-304.js createSun304Cache(주소로 사진 들고 있기).
 * - 사진이 실패하면(404 등 — 수집기 정리와 엇갈림) 그 장을 목록에서 빼고 목록을 다시 받게 함(needList) → 재생이 멈추지 않음
 * - 빼고 남은 장이 minFrames 미만이면 목록을 버림 → on = false → sun.js가 2.5초에 걸쳐 4일 타임랩스로 돌아감
 * 돌려주는 값 { show: { a, b, mix } | null(이번에 바꿀 두 장 주소), on: 겹칠 두 장이 있음, needList }
 */
export function createLivePlayer(store, { minFrames = LIVE.minFrames } = {}) {
  const p = { frames: null, pos: 0, pair: [], shownT: null };
  return {
    get frames() { return p.frames; },
    get pos() { return p.pos; },
    get pair() { return p.pair; },
    get shownT() { return p.shownT; },
    /** 새 목록(parseSunLive 결과, null이면 쓰지 않음). 보던 촬영 시각 자리에서 이어 돎 */
    setFrames(got) {
      if (got && p.shownT !== null) {
        const i = got.findIndex((f) => f.t >= p.shownT);
        p.pos = i < 0 ? 0 : i;
      }
      p.frames = got;
    },
    step(dt, want) {
      let needList = false;
      if (want && p.frames?.some((f) => store.failed(f.url))) {
        const ok = p.frames.filter((f) => !store.failed(f.url));
        p.frames = ok.length >= minFrames ? ok : null; // 너무 많이 빠지면 쓰지 않음(타임랩스로)
        if (p.frames && p.pos >= p.frames.length) p.pos = 0;
        needList = true;
      }
      const fr = want ? p.frames : null;
      const n = fr?.length ?? 0;
      let show = null;
      if (n) {
        const urlOf = (i) => fr[i].url;
        const ready = (i) => store.ready(urlOf(i));
        p.pos = stepLivePos(p.pos, dt, n, ready);
        const { a, b, mix } = livePair(p.pos, n);
        store.hold([...liveHold(p.pos, n).map(urlOf), ...p.pair]); // 새 두 장이 받아질 때까지 지금 두 장은 버리지 않음
        if (ready(a) && ready(b)) {
          show = { a: urlOf(a), b: urlOf(b), mix };
          p.pair = [show.a, show.b];
          p.shownT = fr[a].t;
        }
      }
      return { show, on: n > 0 && p.pair.length === 2, needList };
    },
    /** 겹치기가 다 사라진 뒤: 지금 두 장을 놓음(망원이면 앞으로 볼 장만 들고) */
    release(want) {
      const n = want ? p.frames?.length ?? 0 : 0;
      store.hold(n ? liveHold(p.pos, n).map((i) => p.frames[i].url) : []);
      p.pair = [];
    },
  };
}
