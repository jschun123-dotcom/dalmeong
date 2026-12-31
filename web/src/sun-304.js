// 망원 해 304Å·플레어 때 둘레 밝아짐 (#245, 결정 018 Q139). 순수 함수만 — 화면은 sun.js가 부른다.
// - 사실: 망원으로 해를 볼 때 SDO AIA 304Å 실제 사진(He II, 약 5만 K 채층·홍염 — 가장자리 밖 홍염이 보임).
//   수집기가 1시간 칸으로 받는다(계약 27절). 넓게 볼 때는 지금처럼 눈부신 흰 원판(193Å 무늬는 눈부심에 묻힘).
// - 연출: GOES 실제 플레어 기록(시작·정점·끝 시각, 세기)에 맞춰 해 둘레(눈부심 후광)가 살짝 밝아짐.
//   실제 플레어는 X선·극자외선에서 밝아지고 눈에 보이는 빛으로는 거의 안 보임 → 연출(docs/real-vs-staged.md).
import { WINDOW_MS, parseSunRecent } from './sun-list.js';

export const SUN304 = {
  // 사람 11/23(#281): 망원도 193Å 하나로 — 304Å는 꺼 둠(코드는 남김). ?sun304=1이면 다시 켜서 비교. 플레어 둘레 밝아짐(glow)은 193Å에서 그대로
  enabled: false,
  url: '/images/sun/304/recent.json',
  prefix: '/images/sun/304/',
  easeSec: 2.5, // 망원으로 당기면 193Å → 304Å로 천천히 바뀜(갑작스러운 변화 없이)
  refreshMs: 10 * 60_000, // 수집기는 1시간 칸 — 10분마다 새 목록 확인
  glow: 0.3, // 연출: 플레어 정점(X급)일 때 둘레 눈부심에 더하는 세기(넓게 보기 기본 눈부심 2.1, 망원 0.12). ?flareglow=0~1로 비교
};

/** 계약 27절 304/recent.json → { meta, frames } 또는 null(그러면 망원도 193Å 그대로). 193Å 목록 규칙 + 파장 304·304/ 폴더만 */
export function parseSun304(data, nowMs = Date.now()) {
  if (!data || data.wavelength_a !== 304) return null;
  const got = parseSunRecent(data, nowMs);
  if (!got) return null;
  const frames = got.frames.filter((f) => f.url.startsWith(SUN304.prefix));
  if (frames.length < 2) return null;
  // 폴더로 거른 뒤 남은 304Å의 최신 시각을 다시 검사(193Å 최신 사진이 섞여 7일 검사를 통과하는 일 막기 — Codex 96d1c5d 지적 1)
  const last = Math.max(...frames.map((f) => Date.parse(f.observedAtUtc)));
  return nowMs - last > WINDOW_MS ? null : { meta: got.meta, frames };
}

/** 304Å 섞는 양 한 걸음: want(망원이고 두 장 준비됨)면 1로, 아니면 0으로 easeSec초에 곧게 */
export function step304(amt, want, dt, easeSec = SUN304.easeSec) {
  const d = Math.max(0, dt) / easeSec;
  return Math.min(1, Math.max(0, amt + (want ? d : -d)));
}

/** 망원 304Å를 쓰나: 기본은 SUN304.enabled(꺼 둠), 주소 옵션 ?sun304=1이면 켬 */
export function use304(search = '', enabled = SUN304.enabled) {
  return enabled || new URLSearchParams(search).get('sun304') === '1';
}

/** 주소 옵션 ?flareglow=0~1(플레어 둘레 밝아짐 세기). 범위 밖·숫자 아님은 기본값 */
export function flareGlowFromQuery(search = '') {
  const raw = new URLSearchParams(search).get('flareglow');
  const v = raw === null || raw.trim() === '' ? NaN : Number(raw);
  return Number.isFinite(v) && v >= 0 && v <= 1 ? v : SUN304.glow;
}

const M1 = 1e-5; // GOES 1~8Å M1.0 (W/m²)

/**
 * 플레어 하나의 세기 배율(0.5~1): M1 = 0.5, X1(10배) = 1, 그 사이는 세기의 로그로. M급 미만은 0(목록에도 없음)
 */
export function flareScale(flux) {
  if (!(flux >= M1)) return 0;
  return Math.min(1, 0.5 + 0.5 * Math.log10(flux / M1));
}

/**
 * 시각 t(ms)의 플레어 밝아짐 0~1: 시작 → 정점 곧게 오르고 정점 → 끝 곧게 내려감, × 세기 배율. 여러 개면 가장 큰 것.
 * 끝 시각이 없으면 정점 + (정점 − 시작) × 2(최소 10분)[추론: GOES 플레어는 오르기보다 내려가기가 김]
 */
export function flareGlowAt(flares, t) {
  if (!Number.isFinite(t) || !Array.isArray(flares)) return 0;
  let best = 0;
  for (const f of flares) {
    const rise = f.maxT - f.beginT;
    const endT = Number.isFinite(f.endT) && f.endT > f.maxT ? f.endT : f.maxT + Math.max(2 * rise, 10 * 60_000);
    if (t < f.beginT || t > endT) continue;
    const shape = t <= f.maxT ? (rise > 0 ? (t - f.beginT) / rise : 1) : (endT - t) / (endT - f.maxT);
    best = Math.max(best, shape * flareScale(f.flux));
  }
  return best;
}

// ── 304Å 사진 들고 있기(Codex baec6e2 지적 1·2): 목록이 없거나 무효면 비워 193Å로 돌아가고, 못 받은 사진은 지웠다가 다시 요청 ──
export const RETRY_MS = 60_000; // 못 받은 사진을 다시 요청하기까지(계속 실패해도 요청이 몰리지 않게)

/**
 * 사진 주소로 들고 있는 304Å 사진들. load(url, onOk, onFail) → 손잡이(텍스처), dispose(손잡이). 화면 밖 순수 상태라 시험할 수 있음.
 * - setList(frames | null): 새 목록. null(없음·무효·7일 넘음 — parseSun304가 null)이면 목록을 비움 → 섞는 양이 easeSec에 걸쳐 0(193Å)
 * - hold(urls): 이 주소들만 들고 있고 나머지는 버림. 없는 것은 받기 시작(실패하고 RETRY_MS 안 지난 것은 건너뜀)
 */
export function createSun304Cache({ load, dispose, now = () => Date.now(), retryMs = RETRY_MS }) {
  let frames = [];
  const cache = new Map(); // url → { h, ready }
  const failedAt = new Map(); // url → 실패 시각
  return {
    get frames() { return frames; },
    setList(list) { frames = Array.isArray(list) ? list : []; },
    hold(urls) {
      const keep = new Set(urls);
      for (const [url, e] of cache) if (!keep.has(url)) { dispose(e.h); cache.delete(url); }
      for (const url of keep) {
        if (cache.has(url)) continue;
        if (failedAt.has(url) && now() - failedAt.get(url) < retryMs) continue;
        const e = { h: null, ready: false };
        cache.set(url, e);
        e.h = load(url, () => {
          if (cache.get(url) !== e) return;
          e.ready = true;
          failedAt.delete(url);
        }, () => {
          if (cache.get(url) !== e) return;
          dispose(e.h); // 실패한 장은 지움 → 다음 hold에서(RETRY_MS 뒤) 다시 요청
          cache.delete(url);
          failedAt.set(url, now());
        });
      }
    },
    ready: (url) => cache.get(url)?.ready === true,
    failed: (url) => failedAt.has(url),
    handle: (url) => cache.get(url)?.h ?? null,
    held: () => [...cache.keys()],
  };
}

/**
 * 304Å를 보일지: 화면 시각의 두 장(target = {a, b} 주소, 없으면 null)이 있고, 지금 보이는 두 장(pair)이 있으며,
 * 화면 시각의 두 장 중 못 받은 것이 없을 때만. 못 받았으면 예전 두 장을 붙잡고 있지 않고 193Å로 돌아감
 */
export function want304(target, pair, isFailed) {
  return !!target && pair.length === 2 && !isFailed(target.a) && !isFailed(target.b);
}
