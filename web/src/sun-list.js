// 태양 최근 7일 목록 읽기 (#12, 계약 13절): collector가 쓰는 /images/sun/recent.json → 화면 안 형식.
// 개발 서버도 같은 주소(web/public/images/sun/, npm run dev 전에 받음). 못 쓰면 null → 저장소 샘플.
export const SUN_RECENT_URL = '/images/sun/recent.json';
export const WINDOW_MS = 168 * 3_600_000;

/** 계약 13절 recent.json → { meta, frames:[{url, observedAtUtc}] }. 목록 전체를 못 쓰면 null(샘플로 대신) */
export function parseSunRecent(data, nowMs = Date.now()) {
  if (!data || typeof data !== 'object' || data.schema !== 1 || data.instrument !== 'SDO/AIA' || !Array.isArray(data.frames)) return null;
  const frames = data.frames
    .filter((f) => f && typeof f.observed_at === 'string' && f.observed_at.endsWith('Z') && Number.isFinite(Date.parse(f.observed_at))
      && typeof f.image === 'string' && f.image.startsWith('/images/sun/'))
    .map((f) => ({ url: f.image, observedAtUtc: f.observed_at }));
  if (frames.length < 2) return null;
  const last = Math.max(...frames.map((f) => Date.parse(f.observedAtUtc)));
  if (nowMs - last > WINDOW_MS) return null; // 7일 넘게 멈춘 목록은 '최근'이 아님
  return {
    meta: {
      instrument: 'SDO/AIA',
      wavelengthA: Number.isFinite(data.wavelength_a) ? data.wavelength_a : 193,
      credit: typeof data.credit === 'string' ? data.credit : 'Courtesy of NASA/SDO and the AIA science team',
      processed: '최근 7일 매시 정각에 가까운 사진 + 지금 사진, 원본 그대로. 아래쪽 글자(관측 시각)는 화면에서 가림',
      diskFraction: Number.isFinite(data.disk_fraction) ? data.disk_fraction : 0.79,
    },
    frames,
  };
}

/**
 * 지금 화면에 보이는 해 사진의 촬영 시각(ISO). frames = [{ t(ms) }], shownIdx = 표시 중인 칸(-1이면 아직 없음 → 마지막 칸).
 * 샘플을 돌려 보는 중에도 사진과 촬영 시각이 어긋나지 않게(#250 Codex 15f14af ①)
 */
export function shownTakenIso(frames, shownIdx) {
  if (!frames.length) return null;
  const f = frames[shownIdx] ?? frames[frames.length - 1];
  return new Date(f.t).toISOString();
}
