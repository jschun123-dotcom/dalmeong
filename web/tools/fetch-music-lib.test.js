// 계약: 곡 받기 규칙(#205). 해시가 다르면 실패(빌드 실패), 잠깐 막힘·서버 오류는 다시, 그 밖의 4xx는 바로 실패.
import { describe, expect, it } from 'vitest';
import { RETRY_WAITS_MS, downloadVerified, retryWaitMs, sha256, shouldRetry } from './fetch-music-lib.mjs';

const BODY = Buffer.from('달빛 곡 조각');
const TRACK = { download_url: 'https://example.invalid/a.ogg', sha256: sha256(BODY) };

const ok = (buf = BODY) => ({ ok: true, status: 200, statusText: 'OK', arrayBuffer: async () => buf, headers: new Map() });
const fail = (status, retryAfter) => ({
  ok: false,
  status,
  statusText: '',
  headers: new Map(retryAfter == null ? [] : [['retry-after', retryAfter]]),
});

function fakeFetch(responses) {
  const calls = [];
  const fn = async (url, opt) => {
    calls.push({ url, opt });
    const r = responses.shift();
    if (r instanceof Error) throw r;
    return r;
  };
  return { fn, calls };
}
const noSleep = () => {
  const waits = [];
  return { sleep: async (ms) => waits.push(ms), waits };
};

describe('shouldRetry', () => {
  it('연결 실패·429·5xx는 다시, 그 밖은 다시 받지 않음', () => {
    expect(shouldRetry(null)).toBe(true);
    expect(shouldRetry(429)).toBe(true);
    expect(shouldRetry(500)).toBe(true);
    expect(shouldRetry(503)).toBe(true);
    expect(shouldRetry(404)).toBe(false);
    expect(shouldRetry(403)).toBe(false);
  });
});

describe('retryWaitMs', () => {
  it('Retry-After가 없으면 15초, 45초', () => {
    expect(retryWaitMs(0, null)).toBe(15_000);
    expect(retryWaitMs(1, null)).toBe(45_000);
  });
  it('Retry-After(초)를 따르되 최대 120초', () => {
    expect(retryWaitMs(0, '7')).toBe(7_000);
    expect(retryWaitMs(0, '3600')).toBe(120_000);
  });
  it('Retry-After가 숫자가 아니면(날짜 등) 기본값', () => {
    expect(retryWaitMs(0, 'Wed, 21 Oct 2026 07:28:00 GMT')).toBe(15_000);
  });
});

describe('downloadVerified', () => {
  it('해시가 맞으면 받은 내용을 돌려줌, User-Agent를 보냄', async () => {
    const f = fakeFetch([ok()]);
    const buf = await downloadVerified(TRACK, { fetchImpl: f.fn, sleep: noSleep().sleep, userAgent: 'ua' });
    expect(buf.equals(BODY)).toBe(true);
    expect(f.calls[0].opt.headers['User-Agent']).toBe('ua');
  });

  it('해시가 다르면 다시 받지 않고 실패', async () => {
    const f = fakeFetch([ok(Buffer.from('다른 파일')), ok()]);
    await expect(downloadVerified(TRACK, { fetchImpl: f.fn, sleep: noSleep().sleep, log: () => {} })).rejects.toThrow(/SHA-256 불일치/);
    expect(f.calls).toHaveLength(1);
  });

  it('429 → 쉬었다가 다시 받아 성공', async () => {
    const f = fakeFetch([fail(429, '5'), ok()]);
    const s = noSleep();
    const buf = await downloadVerified(TRACK, { fetchImpl: f.fn, sleep: s.sleep, log: () => {} });
    expect(buf.equals(BODY)).toBe(true);
    expect(s.waits).toEqual([5_000]);
  });

  it('본문을 받다가 끊기면(arrayBuffer 실패) 쉬었다 다시 받아 성공', async () => {
    const cut = { ...ok(), arrayBuffer: async () => { throw new Error('terminated'); } };
    const f = fakeFetch([cut, ok()]);
    const s = noSleep();
    const buf = await downloadVerified(TRACK, { fetchImpl: f.fn, sleep: s.sleep, log: () => {} });
    expect(buf.equals(BODY)).toBe(true);
    expect(f.calls).toHaveLength(2);
    expect(s.waits).toEqual([RETRY_WAITS_MS[0]]);
  });

  it('연결 실패·5xx가 계속되면 정해진 횟수 뒤 실패', async () => {
    const f = fakeFetch([new Error('ECONNRESET'), fail(502), fail(503)]);
    const s = noSleep();
    await expect(downloadVerified(TRACK, { fetchImpl: f.fn, sleep: s.sleep, log: () => {} })).rejects.toThrow(/HTTP 503/);
    expect(f.calls).toHaveLength(RETRY_WAITS_MS.length + 1);
    expect(s.waits).toEqual(RETRY_WAITS_MS);
  });

  it('404는 다시 받지 않고 바로 실패', async () => {
    const f = fakeFetch([fail(404), ok()]);
    await expect(downloadVerified(TRACK, { fetchImpl: f.fn, sleep: noSleep().sleep, log: () => {} })).rejects.toThrow(/HTTP 404/);
    expect(f.calls).toHaveLength(1);
  });
});
