// 계약(#122): VizieR 표의 해시는 질의 시각이 들어가는 주석 줄('#')을 빼고 잰다 → 받을 때마다 같은 값.
// 기대값은 `grep -v '^#' 파일 | shasum -a 256`과 같은 규칙.
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SOURCES, contentHash, stripCommentLines } from './fetch_sky.mjs';

const sha = (s) => createHash('sha256').update(s).digest('hex');

describe('stripCommentLines / contentHash', () => {
  it('주석 줄만 빠지고 나머지 줄과 줄바꿈은 그대로', () => {
    expect(stripCommentLines('#a\nHIP\tV\n#b\n1\t2\n')).toBe('HIP\tV\n1\t2\n');
  });
  it('질의 시각(주석)만 다른 두 응답은 해시가 같고, 자료가 다르면 다름', () => {
    const a = Buffer.from('#  Date: 2026-11-20T03:34:39\nHIP\tV\n1\t6.61\n');
    const b = Buffer.from('#  Date: 2026-11-20T03:34:41\nHIP\tV\n1\t6.61\n');
    const c = Buffer.from('#  Date: 2026-11-20T03:34:41\nHIP\tV\n1\t6.62\n');
    expect(contentHash(a, true)).toBe(contentHash(b, true));
    expect(contentHash(a, true)).not.toBe(contentHash(c, true));
    expect(contentHash(a, true)).toBe(sha('HIP\tV\n1\t6.61\n'));
  });
  it('마지막 줄에 줄바꿈이 없어도 grep처럼 줄바꿈을 붙임', () => {
    expect(stripCommentLines('#x\n1\t2')).toBe('1\t2\n');
  });
  it('주석 빼기를 쓰지 않으면 파일 그대로의 해시', () => {
    const buf = Buffer.from('#a\n1\n');
    expect(contentHash(buf, false)).toBe(sha('#a\n1\n'));
  });
  it('받을 목록: 주소·SHA-256(64자리 16진수)·파일 이름이 모두 있음', () => {
    for (const s of SOURCES) {
      expect(s.url).toMatch(/^https:\/\//);
      expect(s.sha256).toMatch(/^[0-9a-f]{64}$/);
      expect(s.file).toMatch(/^[\w.]+$/);
    }
  });
});
