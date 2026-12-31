import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { PICKS } from './my-youtube-picks.js';
import { PLAYER, PLAYER_ALLOW, YT_READY_EVENTS, createYtBridge, embedUrl, miniPlayer, needsReopen, parseStart, parseYouTube, shouldReturnFocus, ytCommand, ytVolume } from './my-youtube.js';
import { VOLUME_DEFAULTS, channelGain } from './volume.js';
import { PANEL_HTML } from './my-youtube-ui.js';

const ID = 'n2MtEsrcTTs';

describe('#182 YouTube 링크 → 영상 id', () => {
  it.each([
    [`https://www.youtube.com/watch?v=${ID}`],
    [`https://youtube.com/watch?v=${ID}&list=PL123&index=2`], // 목록은 무시, 영상 하나
    [`https://m.youtube.com/watch?v=${ID}`],
    [`https://music.youtube.com/watch?v=${ID}&si=abc`],
    [`https://youtu.be/${ID}`],
    [`https://youtu.be/${ID}?si=xyz`],
    [`https://www.youtube.com/embed/${ID}`],
    [`https://www.youtube-nocookie.com/embed/${ID}`],
    [`https://www.youtube.com/shorts/${ID}`],
    [`https://www.youtube.com/live/${ID}`],
    [`www.youtube.com/watch?v=${ID}`], // https:// 없이
    [`  ${ID}  `], // id만(앞뒤 빈칸)
  ])('%s', (s) => {
    expect(parseYouTube(s)).toEqual({ id: ID, start: 0 });
  });

  it.each([
    [''],
    ['   '],
    [null],
    ['달빛 노래'],
    [`https://evil.example/watch?v=${ID}`], // 다른 사이트
    [`https://youtube.com.evil.example/watch?v=${ID}`], // 이름만 비슷한 사이트
    [`javascript:alert(1)//youtube.com/watch?v=${ID}`],
    ['https://www.youtube.com/watch?v=short'], // id 길이 틀림
    [`https://www.youtube.com/watch?v=${ID}x`], // 12자
    ['https://www.youtube.com/watch?v=abc<script>d'], // 허용 밖 글자
    ['https://www.youtube.com/playlist?list=PL123'], // 영상 없는 목록
    ['https://www.youtube.com/@channel'],
    ['https://youtu.be/'],
    [`ftp://youtube.com/watch?v=${ID}`],
  ])('거부: %s', (s) => {
    expect(parseYouTube(s)).toBeNull();
  });

  it('시작 위치 t=(초·1m30s)·start= 는 살림', () => {
    expect(parseYouTube(`https://youtu.be/${ID}?t=90`)).toEqual({ id: ID, start: 90 });
    expect(parseYouTube(`https://www.youtube.com/watch?v=${ID}&t=1m30s`)).toEqual({ id: ID, start: 90 });
    expect(parseYouTube(`https://www.youtube.com/embed/${ID}?start=42`)).toEqual({ id: ID, start: 42 });
  });
});

describe('#182 시작 초', () => {
  it.each([
    [undefined, 0], ['', 0], ['0', 0], ['75', 75], ['45s', 45], ['2m', 120], ['1h2m3s', 3723], ['1h', 3600],
    ['abc', 0], ['-5', 0], ['1.5', 0], ['m', 0],
  ])('%s → %d', (t, want) => {
    expect(parseStart(t)).toBe(want);
  });
});

describe('#182 임베드 주소: 자동 재생 없음', () => {
  it('영상 id 주소, 자동 재생 꺼짐(본인이 플레이어에서 재생)', () => {
    const u = new URL(embedUrl({ id: ID, start: 0 }));
    expect(u.origin).toBe('https://www.youtube.com');
    expect(u.pathname).toBe(`/embed/${ID}`);
    expect(u.searchParams.get('autoplay')).toBeNull();
    expect(u.searchParams.get('start')).toBeNull();
  });
  it('시작 초가 있으면 start', () => {
    expect(new URL(embedUrl({ id: ID, start: 90 })).searchParams.get('start')).toBe('90');
  });
});

describe('#300 ⑧ 갑자기 전체 화면 막기', () => {
  it('영상 키보드 단축키 끔(disablekb=1 — f 전체 화면·방향키), 전체 화면 단추 없음(fs=0), 다른 설정은 그대로', () => {
    const q = new URL(embedUrl({ id: ID, start: 90 })).searchParams;
    expect(q.get('disablekb')).toBe('1');
    expect(q.get('fs')).toBe('0');
    expect(q.get('rel')).toBe('0');
    expect(q.get('start')).toBe('90');
  });
  it('iframe에 전체 화면 권한 없음, 재생에 필요한 권한은 있음', () => {
    expect(PLAYER_ALLOW).not.toMatch(/fullscreen/);
    expect(PLAYER_ALLOW).toMatch(/encrypted-media/);
  });
  it('플레이어에 포커스가 있을 때만 게임으로 되돌림', () => {
    const frame = {};
    expect(shouldReturnFocus(frame, frame)).toBe(true);
    expect(shouldReturnFocus({}, frame)).toBe(false); // 다른 곳(링크 칸 등)에 포커스 — 그대로
    expect(shouldReturnFocus(null, null)).toBe(false); // 플레이어 없음
  });
  it('#312 ④ 음량 쪽으로 마우스를 내려도(라디오 창·단추 줄·dock 위 = 3D 화면 아님) 포커스를 빼앗지 않음', () => {
    const frame = {};
    expect(shouldReturnFocus(frame, frame, false)).toBe(false);
    expect(shouldReturnFocus(frame, frame, false, 0)).toBe(false);
  });
  it('#312 ④ 음량 막대를 누른 채 끌다가 화면 위로 나가도 그대로, 단추를 놓고 화면 위로 오면 되돌림', () => {
    const frame = {};
    expect(shouldReturnFocus(frame, frame, true, 1)).toBe(false);
    expect(shouldReturnFocus(frame, frame, true, 0)).toBe(true);
  });
});

describe('#312 ⓑ 게임 음량 → YouTube 음량', () => {
  const ID2 = 'ZEcqHA7dbwM';
  it('우리 주소를 주면 IFrame API 켬(enablejsapi=1)·origin 지정, 다른 설정은 그대로', () => {
    const q = new URL(embedUrl({ id: ID2, start: 0 }, 'https://dalmeong.example')).searchParams;
    expect(q.get('enablejsapi')).toBe('1');
    expect(q.get('origin')).toBe('https://dalmeong.example');
    expect(q.get('disablekb')).toBe('1');
    expect(q.get('autoplay')).toBeNull();
  });
  it('주소가 없으면 API 끔(예전과 같음)', () => {
    expect(new URL(embedUrl({ id: ID2 })).searchParams.get('enablejsapi')).toBeNull();
  });
  it('음량 = 전체 × 노래·우주 소리(제곱 곡선)를 0~100 정수로, 범위 밖은 자름', () => {
    expect(ytVolume(channelGain(VOLUME_DEFAULTS, 'music'))).toBe(Math.round(0.8 * 0.8 * 0.7 * 0.7 * 100));
    expect(ytVolume(channelGain({ ...VOLUME_DEFAULTS, master: 1, music: 1 }, 'music'))).toBe(100);
    expect(ytVolume(channelGain({ ...VOLUME_DEFAULTS, master: 0 }, 'music'))).toBe(0);
    expect(ytVolume(2)).toBe(100);
    expect(ytVolume(NaN)).toBe(0);
  });
  it('명령은 IFrame Player API postMessage 모양', () => {
    expect(JSON.parse(ytCommand('setVolume', [31]))).toEqual({ event: 'command', func: 'setVolume', args: [31] });
  });
});

describe('#312 ⓑ 플레이어 준비 뒤에 음량 적용(Codex 1/2 ①)', () => {
  const setup = () => { const sent = []; return { sent, b: createYtBridge((m) => sent.push(JSON.parse(m))) }; };
  it('준비 신호 전 명령은 보내지 않고 대기, 같은 명령은 마지막 값만', () => {
    const { sent, b } = setup();
    b.send('setVolume', [31]);
    b.send('setVolume', [50]);
    expect(sent).toEqual([]);
    expect(b.queued).toBe(1);
  });
  it('onReady(또는 initialDelivery)를 받으면 대기열을 보내고, 그 뒤 명령은 바로', () => {
    for (const ev of YT_READY_EVENTS) {
      const { sent, b } = setup();
      b.send('setVolume', [50]);
      expect(b.receive(JSON.stringify({ event: ev }))).toBe(true);
      expect(sent).toEqual([{ event: 'command', func: 'setVolume', args: [50] }]);
      b.send('setVolume', [10]);
      expect(sent.at(-1)).toEqual({ event: 'command', func: 'setVolume', args: [10] });
      expect(b.queued).toBe(0);
    }
  });
  it('준비 신호가 아닌 메시지·깨진 글은 무시(대기열 그대로)', () => {
    const { sent, b } = setup();
    b.send('setVolume', [50]);
    expect(b.receive('{"event":"infoDelivery"}')).toBe(false);
    expect(b.receive('not json')).toBe(false);
    expect(b.receive(null)).toBe(false);
    expect(sent).toEqual([]);
    expect(b.ready).toBe(false);
  });
  it('인사(listening)는 공식 라이브러리와 같은 모양', () => {
    const { sent, b } = setup();
    b.hello();
    expect(sent).toEqual([{ event: 'listening', id: 1, channel: 'widget' }]);
  });
});

describe('#312 ②③ 재생 중 플레이어가 늘 보이게(작은 창)', () => {
  it('라디오 창으로 보이면 작은 창 없음', () => {
    expect(miniPlayer({ open: true, radioOpen: true })).toBe(false);
  });
  it('창을 닫음·화면만 보기(H)·설정이 덮음이면 작은 창', () => {
    expect(miniPlayer({ open: true, radioOpen: false })).toBe(true);
    expect(miniPlayer({ open: true, radioOpen: true, screenOnly: true })).toBe(true);
    expect(miniPlayer({ open: true, radioOpen: true, dockUnder: true })).toBe(true);
  });
  it('영상이 없으면 작은 창 없음', () => {
    expect(miniPlayer({ open: false, radioOpen: false, screenOnly: true })).toBe(false);
  });
});

describe('#182 정책: 플레이어 200×200 이상', () => {
  it('너비·높이 둘 다 200 이상', () => {
    expect(PLAYER.width).toBeGreaterThanOrEqual(200);
    expect(PLAYER.height).toBeGreaterThanOrEqual(200);
  });
});

describe('#182 추천 목록', () => {
  it('모두 올바른 영상 id, 겹치지 않음, 제목·가수 있음', () => {
    expect(PICKS.length).toBeGreaterThan(0);
    for (const p of PICKS) {
      expect(parseYouTube(p.id)).toEqual({ id: p.id, start: 0 });
      expect(p.title.length).toBeGreaterThan(0);
      expect(p.artist.length).toBeGreaterThan(0);
    }
    expect(new Set(PICKS.map((p) => p.id)).size).toBe(PICKS.length);
  });
  it('#300(사람 11/23 23시): 세 곡만 — Fly Me to the Moon(Sinatra)·Dancing in the Moonlight(Toploader 원래 음원)·Moon River(Audrey Hepburn)', () => {
    expect(PICKS.map((p) => `${p.title} / ${p.artist}`)).toEqual([
      'Fly Me to the Moon / Frank Sinatra',
      'Dancing in the Moonlight / Toploader',
      'Moon River / Audrey Hepburn',
    ]);
  });
});

describe('#182 링크 칸: 브라우저가 미리 막지 않음(Codex 8001734 지적 1)', () => {
  const input = PANEL_HTML.match(/<input[^>]*id="my-yt-link"[^>]*>/)[0];
  it('type="text", 브라우저 검증 속성(pattern·required) 없음', () => {
    expect(input).toMatch(/ type="text"/);
    expect(input).not.toMatch(/ (pattern|required)[ =>]/);
  });
  it.each([[`www.youtube.com/watch?v=${ID}`], [`youtu.be/${ID}?t=30`], [ID]])(
    'type="url"이면 막혔을 입력도 parseYouTube가 받음: %s', (s) => {
      expect(() => new URL(s)).toThrow(); // 브라우저 url 검증 = 절대 주소만
      expect(parseYouTube(s)?.id).toBe(ID);
    });
  it('거부는 parseYouTube가: 다른 사이트 주소는 열지 않음', () => {
    expect(parseYouTube(`evil.example/watch?v=${ID}`)).toBeNull();
  });
});

describe('#182 다시 열기: 같은 영상이라도 시작 초가 바뀌면(Codex 8001734 지적 2)', () => {
  const a = parseYouTube(`https://youtu.be/${ID}?t=30`);
  const b = parseYouTube(`https://youtu.be/${ID}?t=90`);
  it('처음·다른 영상은 엶', () => {
    expect(needsReopen(null, a)).toBe(true);
    expect(needsReopen(a, { id: PICKS[0].id === ID ? PICKS[1].id : PICKS[0].id, start: 30 })).toBe(true);
  });
  it('같은 영상 t=30 다음 t=90 → 다시 엶, 같은 t는 그대로', () => {
    expect(needsReopen(a, b)).toBe(true);
    expect(needsReopen(b, parseYouTube(`https://www.youtube.com/watch?v=${ID}&t=1m30s`))).toBe(false);
  });
  it('시작 초 없음과 0은 같은 것', () => {
    expect(needsReopen({ id: ID }, { id: ID, start: 0 })).toBe(false);
  });
});

describe('#281 영상이 열리면 영상만(사람 11/23)', () => {
  const css = readFileSync(new URL('./my-youtube.css', import.meta.url), 'utf-8');
  const ui = readFileSync(new URL('./my-youtube-ui.js', import.meta.url), 'utf-8');
  it('패널에 작은 "다른 곡" 버튼', () => {
    expect(PANEL_HTML).toMatch(/<button id="my-yt-change" type="button">다른 곡<\/button>/);
  });
  it('video-only면 링크 칸·추천 목록·안내 줄 숨김, 플레이어는 그대로, "다른 곡"만 보임', () => {
    const hide = css.match(/([^}]*)\{\s*display:\s*none;\s*\}/g).find((r) => r.includes('video-only'));
    for (const id of ['#my-yt-form', '#my-yt-picks', '#my-yt-note']) expect(hide).toContain(`.video-only ${id}`);
    expect(hide).not.toContain('#my-yt-player');
    expect(css).toMatch(/\.video-only #my-yt-change \{ display: inline-block; \}/);
  });
  it('플레이어를 열면 영상만으로, 닫으면 풀림', () => {
    expect(ui).toMatch(/holder\.replaceChildren\(f\);[\s\S]*?videoOnly\(true\)/);
    expect(ui).toMatch(/holder\.replaceChildren\(\);[\s\S]*?videoOnly\(false\)/);
  });
});
