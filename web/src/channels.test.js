import { describe, expect, it } from 'vitest';
import catalog from '../music/catalog.json';
import { GAP_MS, PERSONAL_CH, PERSONAL_LED, buildChannels, channelMusicAt, ledColorFor, sameMusic } from './channels.js';
const { channels: channelsData, tracks: tracksData } = catalog;

// 규칙: 한 바퀴 = Σ(곡 길이 + 3초), 위치 = 서버 시각 mod 한 바퀴, 쉼이면 다음 곡(시작이 미래)
const A = { track_id: 'a', duration_ms: 10_000 };
const B = { track_id: 'b', duration_ms: 20_000 };
const [two] = buildChannels([{ id: 'x', name: 'X', led: '1,2,3', tracks: ['a', 'b'] }], [A, B]);
const CYCLE = 10_000 + GAP_MS + 20_000 + GAP_MS; // 36 000

describe('buildChannels', () => {
  it('한 바퀴 길이 = 곡 길이와 쉼의 합', () => {
    expect(two.cycleMs).toBe(CYCLE);
  });
  it('곡 표에 없는 곡은 빼고, 곡이 하나도 없는 채널은 목록에서 뺌(빈 채널 금지), 번호는 원래 자리', () => {
    const list = buildChannels(
      [{ id: 'e', name: 'E', led: '0,0,0', tracks: ['zz'] }, { id: 'x', name: 'X', led: '1,2,3', tracks: ['a', 'zz'] }],
      [A],
    );
    expect(list.map((c) => c.id)).toEqual(['x']);
    expect(list[0].index).toBe(1);
    expect(list[0].list.map((t) => t.track_id)).toEqual(['a']);
  });
});

describe('channelMusicAt: 같은 서버 시각 → 같은 곡·같은 시작', () => {
  const k = 1_795_500_000_000 - (1_795_500_000_000 % CYCLE); // 어느 바퀴의 시작
  it.each([
    [0, 'a', 0],
    [9_999, 'a', 0],
    [10_000, 'b', 13_000], // 쉼 시작: 다음 곡(시작이 미래)
    [12_999, 'b', 13_000],
    [13_000, 'b', 13_000],
    [32_999, 'b', 13_000],
    [33_000, 'a', CYCLE], // 바퀴 끝 쉼: 다음 바퀴 첫 곡
    [CYCLE, 'a', CYCLE],
  ])('바퀴 시작 + %i ms → %s, 시작 = 바퀴 시작 + %i', (off, id, startOff) => {
    const m = channelMusicAt(two, k + off);
    expect(m).toEqual({ track_id: id, started_at_ms: k + startOff, duration_ms: id === 'a' ? 10_000 : 20_000 });
  });
  it('한 곡 채널(달빛)은 같은 곡이 3초 쉼을 두고 반복', () => {
    const [one] = buildChannels([{ id: 'm', name: 'M', led: '1,1,1', tracks: ['a'] }], [A]);
    expect(channelMusicAt(one, 13_000)).toEqual({ track_id: 'a', started_at_ms: 13_000, duration_ms: 10_000 });
    expect(channelMusicAt(one, 12_000)).toEqual({ track_id: 'a', started_at_ms: 13_000, duration_ms: 10_000 });
  });
  it('잘못된 입력 → null', () => {
    expect(channelMusicAt(null, 0)).toBeNull();
    expect(channelMusicAt(two, NaN)).toBeNull();
  });
  it('sameMusic: 곡과 시작이 같을 때만', () => {
    expect(sameMusic(channelMusicAt(two, 0), channelMusicAt(two, 5_000))).toBe(true);
    expect(sameMusic(channelMusicAt(two, 0), channelMusicAt(two, 11_000))).toBe(false);
    expect(sameMusic(null, channelMusicAt(two, 0))).toBe(false);
  });
});

describe('실제 채널 목록(web/music/channels.json)', () => {
  const list = buildChannels(channelsData, tracksData);
  it('맨 앞은 기본 채널 달빛 = 「달빛」 한 곡, LED는 지금 호박색', () => {
    expect(list[0]).toMatchObject({ id: 'moonlight', index: 0, led: '255,181,71' });
    expect(list[0].list.map((t) => t.track_id)).toEqual(['clair-de-lune-goedhart-2011']);
  });
  it('채널 곡은 모두 곡 표(tracks.json)에 있음 — 빠진 곡 없음', () => {
    const ids = new Set(tracksData.map((t) => t.track_id));
    for (const c of channelsData) for (const id of c.tracks) expect(ids.has(id), `${c.id}: ${id}`).toBe(true);
  });
  it('채널 id·LED 색이 서로 다름(같은 색 = 같은 채널)', () => {
    expect(new Set(channelsData.map((c) => c.id)).size).toBe(channelsData.length);
    expect(new Set(channelsData.map((c) => c.led)).size).toBe(channelsData.length);
  });
  it('채널 번호는 계약 21절 범위(0~15)', () => {
    expect(channelsData.length).toBeLessThanOrEqual(16);
  });
});

describe('ledColorFor', () => {
  const list = buildChannels(channelsData, tracksData);
  it('채널 번호 → 그 색, 내 음악(−1) → 개인 색, 모르는 번호 → 기본 달빛 색', () => {
    expect(ledColorFor(list, 3)).toBe(channelsData.find((c) => c.number === 3).led);
    expect(ledColorFor(list, 2)).toBe('255,181,71'); // 빈 번호 2(달 채널 삭제 #303) → 모르는 번호처럼 기본 달빛 색
    expect(PERSONAL_CH).toBe(-1);
    expect(ledColorFor(list, PERSONAL_CH)).toBe(PERSONAL_LED);
    expect(ledColorFor(list, -2)).toBe('255,181,71');
    expect(ledColorFor(list, 99)).toBe('255,181,71');
  });
  it('개인 색은 어느 공용 채널 색과도 겹치지 않음(채널 하나 더 있는 셈)', () => {
    // 규칙: RGB 거리 80 이상이면 다른 색으로 보임(달빛 호박색·청록·산호·크림과 구분)
    const rgb = (s) => s.split(',').map(Number);
    const dist = (a, b) => Math.hypot(...rgb(a).map((v, i) => v - rgb(b)[i]));
    for (const c of channelsData) expect(dist(c.led, PERSONAL_LED)).toBeGreaterThanOrEqual(80);
  });
});


it('공용 채널 4개(달 채널 삭제 #303, 번호는 그대로 — 빈 2는 계약 21절 고정 번호)와 자유 이용 녹음 메타데이터·고유 경로 보존', () => {
  expect(channelsData.map((c) => c.id)).toEqual(['moonlight', 'classical', 'ambient', 'ragtime']);
  expect(channelsData.map((c) => c.number)).toEqual([0, 1, 3, 4]);
  for (const t of tracksData) expect(t.sha256, t.track_id).toMatch(/^[0-9a-f]{64}$/); // 받을 수 없는 곡(sha256 null) 없음
  const used = new Set(channelsData.flatMap((c) => c.tracks));
  for (const t of tracksData) expect(used.has(t.track_id), t.track_id).toBe(true); // 어느 채널에도 없는 곡 없음
  expect(new Set(tracksData.map((t) => t.track_id)).size).toBe(tracksData.length);
  expect(new Set(tracksData.map((t) => t.file)).size).toBe(tracksData.length);
  for (const t of tracksData) {
    expect(t.file).toMatch(/^\/music\/[A-Za-z0-9_-]+\.(ogg|mp3)$/);
    expect(t.duration_ms).toBeGreaterThan(0);
    expect(t.license_url).toMatch(/^https:\/\/creativecommons.org\/(licenses\/by(?:-sa)?\/|publicdomain\/)/);
    expect(t.artist).toBeTruthy(); expect(t.source_url).toMatch(/^https:\/\//);
  }
});


it('채널을 빼거나 순서를 바꿔도 명시된 번호·LED 대응은 그대로', () => {
  const byNum = (n) => channelsData.find((c) => c.number === n);
  const list = buildChannels([byNum(4), byNum(3)], tracksData);
  expect(list.map((c) => c.index)).toEqual([4, 3]);
  expect(ledColorFor(list, 3)).toBe(byNum(3).led);
  expect(new Set(channelsData.map((c) => c.number)).size).toBe(channelsData.length);
});
