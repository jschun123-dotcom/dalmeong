// 계약: 개발 서버 전 태양 받기(predev) — Windows에서 파이썬 찾기·경로·실패 알림. 기대값은 규칙에서.
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  OLD_PY, WIN_NOT_FOUND, classifyProbe, fetchResultLine, noPythonLine, pythonCandidates, sunPaths, versionCheckArgs,
} from './predev-sun-lib.mjs';

describe('pythonCandidates', () => {
  it('Windows: uv → py -3 → python → python3 (Store 껍데기가 흔한 python3는 마지막)', () => {
    expect(pythonCandidates('win32').map(([c]) => c)).toEqual(['uv', 'py', 'python', 'python3']);
    expect(pythonCandidates('win32')[1][1]).toEqual(['-3']);
  });
  it('맥·리눅스: uv → python3 → python', () => {
    expect(pythonCandidates('darwin').map(([c]) => c)).toEqual(['uv', 'python3', 'python']);
  });
  it('uv는 3.11 이상 파이썬을 쓰도록 요청', () => {
    expect(pythonCandidates('linux')[0][1]).toEqual(['run', '--no-project', '--python', '>=3.11', 'python']);
  });
});

describe('sunPaths (Windows 경로)', () => {
  it('한글·띄어쓰기가 있는 Windows 경로도 \\ 로 이어 붙임', () => {
    const p = sunPaths('C:\\Users\\홍 길동\\jsc-mp5', path.win32);
    expect(p.script).toBe('C:\\Users\\홍 길동\\jsc-mp5\\scripts\\fetch_sun_week.py');
    expect(p.dir).toBe('C:\\Users\\홍 길동\\jsc-mp5\\web\\public\\images\\sun');
    expect(p.lock).toBe('C:\\Users\\홍 길동\\jsc-mp5\\web\\public\\images\\sun\\.fetching');
  });
  it('사진 폴더는 web/public/images/sun (예전 web/public/sun/week 아님 — 화면이 /images/sun/recent.json을 읽음)', () => {
    expect(sunPaths('/r', path.posix).dir).toBe('/r/web/public/images/sun');
  });
});

describe('classifyProbe', () => {
  it('명령 없음(ENOENT)·Windows Store 껍데기(9009) → missing', () => {
    expect(classifyProbe({ error: { code: 'ENOENT' }, status: null })).toBe('missing');
    expect(classifyProbe({ status: WIN_NOT_FOUND })).toBe('missing');
  });
  it('버전 낮음 → old, 0 → ok, 그 밖 → missing', () => {
    expect(classifyProbe({ status: OLD_PY })).toBe('old');
    expect(classifyProbe({ status: 0 })).toBe('ok');
    expect(classifyProbe({ status: 2 })).toBe('missing');
  });
  it('버전 확인 인자: 앞 인자 뒤에 -c 한 줄', () => {
    const a = versionCheckArgs(['-3']);
    expect(a.slice(0, 2)).toEqual(['-3', '-c']);
    expect(a[2]).toContain('(3, 11)');
    expect(a[2]).toContain(`else ${OLD_PY}`);
  });
});

describe('fetchResultLine: 개발 서버 창에 한 줄', () => {
  const ctx = { cmd: 'py', dirShown: 'web\\public\\images\\sun', budgetS: 30, count: 12 };
  it('성공·일부·네트워크 실패·시간 초과·기타 오류를 구분하고, 모두 폴더 경로를 적음', () => {
    const lines = [
      fetchResultLine({ status: 0 }, ctx),
      fetchResultLine({ status: 3 }, ctx),
      fetchResultLine({ status: 1 }, ctx),
      fetchResultLine({ status: null, error: { code: 'ETIMEDOUT' } }, ctx),
      fetchResultLine({ status: 2 }, ctx),
    ];
    expect(lines.map((l) => l.kind)).toEqual(['ok', 'partial', 'fail', 'fail', 'fail']);
    for (const { line } of lines) {
      expect(line.startsWith('[태양] ')).toBe(true);
      expect(line).toContain('web\\public\\images\\sun');
      expect(line.includes('\n')).toBe(false);
    }
    expect(lines[0].line).toContain('12장');
    expect(lines[2].line).toContain('인터넷');
    expect(lines[3].line).toContain('90초');
    expect(lines[4].line).toContain('코드 2');
  });
  it('파이썬이 없으면 시도한 것과 설치 안내(Windows는 py 런처)', () => {
    const l = noPythonLine(['uv(없음)', 'py(없음)', 'python(3.11 미만)', 'python3(없음)'], 'win32');
    expect(l).toContain('python(3.11 미만)');
    expect(l).toContain('py');
    expect(l.includes('\n')).toBe(false);
  });
});
