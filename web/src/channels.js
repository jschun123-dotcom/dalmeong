// 공용 라디오 채널(#182, 결정 018 11/22 새벽): 채널마다 곡 순서가 정해져 있고, 실제 시계(서버 시각)로 계속 돈다.
// 같은 채널을 고른 사람은 서버 시각이 같으므로 같은 곡의 같은 위치를 듣는다 — room이 곡을 고르지 않는다(계약 21절).
// 한 바퀴 = 곡마다 (길이 + 곡 사이 쉼 3초)의 합. 위치 = 서버 시각 mod 한 바퀴(기준 0 = 1970-01-01 UTC).
// 채널·곡 목록은 web/music/catalog.json 한 곳(빼기 쉽게). 기본 채널은 목록 맨 앞 '달빛'(「달빛」 한 곡 반복).

export const GAP_MS = 3000; // 곡 사이 쉼(계약 12절과 같음)
export const PERSONAL_CH = -1; // 내 음악(YouTube): 계약 21절
// 내 음악 LED 고정 색(보라) — 공용 채널 색 목록에 하나 더 있는 셈, 사용자가 고르지 않음(사람 11/23)
export const PERSONAL_LED = '230,130,255';

/** 채널 목록 + 곡 표 → 재생 가능한 채널만(곡이 하나도 없으면 뺌 — 빈 채널은 두지 않음, 사람 11/22) */
export function buildChannels(channels, tracks) {
  const byId = new Map(tracks.map((t) => [t.track_id, t]));
  return channels
    .map((c, index) => {
      const list = c.tracks.map((id) => byId.get(id)).filter((t) => t && t.duration_ms > 0);
      const cycleMs = list.reduce((s, t) => s + t.duration_ms + GAP_MS, 0);
      return { ...c, index: c.number ?? index, list, cycleMs };
    })
    .filter((c) => c.list.length > 0);
}

/**
 * 서버 시각 nowMs에 채널에서 들리는 곡 → 계약 12절의 music 모양 {track_id, started_at_ms, duration_ms}.
 * 곡 사이 쉼이면 다음 곡(started_at_ms가 아직 미래 → publicPosition이 '쉼'으로 봄).
 */
export function channelMusicAt(ch, nowMs) {
  if (!ch || !(ch.cycleMs > 0) || !Number.isFinite(nowMs)) return null;
  const cycleStart = Math.floor(nowMs / ch.cycleMs) * ch.cycleMs;
  let start = cycleStart;
  for (const t of ch.list) {
    if (nowMs < start + t.duration_ms) return { track_id: t.track_id, started_at_ms: start, duration_ms: t.duration_ms };
    start += t.duration_ms + GAP_MS;
    if (nowMs < start) {
      // 쉼 안: 다음 곡(바퀴 끝이면 다음 바퀴 첫 곡)
      const next = ch.list[ch.list.indexOf(t) + 1] ?? ch.list[0];
      return { track_id: next.track_id, started_at_ms: start, duration_ms: next.duration_ms };
    }
  }
  return null; // 닿지 않음(cycleMs가 곡 합과 같으므로)
}

/** 두 music이 같은 곡·같은 시작인지(바뀔 때만 라디오에 알림) */
export const sameMusic = (a, b) => !!a && !!b && a.track_id === b.track_id && a.started_at_ms === b.started_at_ms;

/** LED 색(rgb 문자열): 채널 번호 → 그 채널 색, 내 음악(−1) → 개인 고정 색, 모르는 번호는 기본(달빛) 색 */
export function ledColorFor(channels, ch) {
  if (ch === PERSONAL_CH) return PERSONAL_LED;
  const c = channels.find((x) => x.index === ch);
  return (c ?? channels.find((x) => x.id === 'moonlight'))?.led ?? '255,181,71';
}
