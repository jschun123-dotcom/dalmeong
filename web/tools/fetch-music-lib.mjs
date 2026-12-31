// 곡 받기 규칙(#11, #205): 받고 → SHA-256 확인. 잠깐 막힘(429)·서버 오류(5xx)·연결 실패는 조금 쉬었다 다시,
// 해시가 다르거나 4xx(429 제외)면 바로 실패(다시 받아도 같음). web 이미지 빌드(Dockerfile music 단계)와 개발 서버가 같이 쓴다.
import { createHash } from 'node:crypto';

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

// 기다리는 시간: 1번째 다시 받기 전 15초, 2번째 전 45초. Retry-After가 있으면 그 값(최대 120초)
export const RETRY_WAITS_MS = [15_000, 45_000];
const MAX_RETRY_AFTER_MS = 120_000;

/** 이 응답·오류 뒤에 다시 받아 볼 만한가. status: HTTP 코드, 연결 실패면 null */
export function shouldRetry(status) {
  return status === null || status === 429 || status >= 500;
}

/** n번째(0부터) 다시 받기 전 기다릴 ms. Retry-After(초)가 숫자면 그 값을 쓰되 최대 120초 */
export function retryWaitMs(attempt, retryAfter) {
  const sec = Number(retryAfter);
  if (retryAfter != null && retryAfter !== '' && Number.isFinite(sec) && sec >= 0) {
    return Math.min(sec * 1000, MAX_RETRY_AFTER_MS);
  }
  return RETRY_WAITS_MS[Math.min(attempt, RETRY_WAITS_MS.length - 1)];
}

/**
 * track.download_url에서 받아 track.sha256과 같으면 Buffer를 돌려준다. 실패하면 Error(이유).
 * fetchImpl·sleep·log는 테스트에서 바꿔 끼운다.
 */
export async function downloadVerified(track, { fetchImpl = fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), log = console.log, userAgent } = {}) {
  const tries = RETRY_WAITS_MS.length + 1;
  for (let attempt = 0; attempt < tries; attempt++) {
    let res = null;
    let why;
    try {
      res = await fetchImpl(track.download_url, { headers: userAgent ? { 'User-Agent': userAgent } : {} });
      why = `HTTP ${res.status} ${res.statusText ?? ''}`.trim();
    } catch (e) {
      why = `연결 실패: ${e.message}`;
    }
    if (res?.ok) {
      let buf = null;
      try {
        buf = Buffer.from(await res.arrayBuffer());
      } catch (e) {
        // 헤더는 받았지만 본문을 받는 중 끊김: 연결 실패와 같이 다시 받음(Codex 3aaabe0 P2)
        why = `본문 받기 실패: ${e.message}`;
        res = null;
      }
      if (buf) {
        const got = sha256(buf);
        if (track.sha256 !== null && got !== track.sha256) throw new Error(`SHA-256 불일치\n  기대 ${track.sha256}\n  받음 ${got}`);
        return buf;
      }
    }
    const status = res ? res.status : null;
    if (!shouldRetry(status) || attempt === tries - 1) throw new Error(`${why} (${attempt + 1}/${tries}번 시도)`);
    const wait = retryWaitMs(attempt, res?.headers?.get?.('retry-after'));
    log(`  ${why} — ${Math.round(wait / 1000)}초 뒤 다시 (${attempt + 1}/${tries})`);
    await sleep(wait);
  }
  throw new Error('도달하지 않음');
}
