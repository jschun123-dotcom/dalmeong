// predev-sun.mjs의 순수 부분(테스트용): 어떤 파이썬을 어떤 순서로 부를지, 경로, 실행 결과 → 한 줄 알림.
// Windows 주의(11/20 사람 PC에서 조용히 못 받음):
//  - `python3`·`python`이 Microsoft Store 안내 껍데기(App Execution Alias)면 실행은 되지만 코드 9009로 끝남 → '없음'으로 보고 다음 후보
//  - 수집 코드는 Python 3.11 이상(datetime.UTC) → 먼저 버전을 확인하고 낮으면 다음 후보
//  - Node는 셸 없이 .exe만 찾으므로 .cmd 껍데기(uv 일부 설치)는 ENOENT → 다음 후보
import path from 'node:path';

export const MIN_PY = [3, 11];
/** Windows에서 '명령을 찾을 수 없음'(cmd.exe·Store 껍데기) 코드 */
export const WIN_NOT_FOUND = 9009;
/** 버전 확인 실패(낮은 버전) 때 우리가 쓰는 종료 코드 */
export const OLD_PY = 7;

/** 파이썬 후보(명령, 앞에 붙는 인자). Windows는 py 런처를 python3보다 먼저(Store 껍데기를 피함) */
export function pythonCandidates(platform) {
  const uv = ['uv', ['run', '--no-project', '--python', `>=${MIN_PY.join('.')}`, 'python']];
  if (platform === 'win32') return [uv, ['py', ['-3']], ['python', []], ['python3', []]];
  return [uv, ['python3', []], ['python', []]];
}

/** 저장소 뿌리 → 받기 스크립트·사진 폴더·잠금 파일 (Windows 경로는 path.win32로) */
export function sunPaths(root, p = path) {
  const dir = p.join(root, 'web', 'public', 'images', 'sun');
  return { script: p.join(root, 'scripts', 'fetch_sun_week.py'), dir, lock: p.join(dir, '.fetching') };
}

/** 버전 확인용 인자: 3.11 미만이면 OLD_PY로 끝남 */
export function versionCheckArgs(prefix) {
  return [...prefix, '-c', `import sys; sys.exit(0 if sys.version_info >= (${MIN_PY.join(', ')}) else ${OLD_PY})`];
}

/**
 * spawnSync 결과 → 'missing'(이 명령 없음·껍데기) | 'old'(버전 낮음) | 'ok'. 버전 확인 단계에서 씀
 */
export function classifyProbe(r) {
  if (r.error?.code === 'ENOENT' || r.status === WIN_NOT_FOUND) return 'missing';
  if (r.status === OLD_PY) return 'old';
  if (r.status === 0) return 'ok';
  return 'missing'; // 그 밖의 이상한 끝(껍데기·권한 등)도 이 후보는 못 씀
}

/** 받기 실행 결과 → { kind, line }. 개발 서버 창에 그대로 한 줄 */
export function fetchResultLine(r, { cmd, dirShown, budgetS, count }) {
  const where = `폴더 ${dirShown}`;
  if (r.error?.code === 'ETIMEDOUT') return { kind: 'fail', line: `[태양] ✗ 받지 못함: ${budgetS + 60}초 안에 끝나지 않음 — 화면은 샘플 (${where})` };
  if (r.status === 0) return { kind: 'ok', line: `[태양] ✓ 받기 끝: ${count}장 (${where})` };
  if (r.status === 3) return { kind: 'partial', line: `[태양] … 일부만 받음: ${count}장, 나머지는 뒤에서 이어 받음 (${where})` };
  if (r.status === 1) return { kind: 'fail', line: `[태양] ✗ 받지 못함: SDO 목록을 못 받음(인터넷·방화벽 확인) — 화면은 샘플 (${where})` };
  return { kind: 'fail', line: `[태양] ✗ 받지 못함: ${cmd} 실행 오류(코드 ${r.status ?? r.signal}) — 위 메시지 참고, 화면은 샘플 (${where})` };
}

/** 쓸 수 있는 파이썬이 하나도 없을 때 한 줄 */
export function noPythonLine(tried, platform) {
  const hint = platform === 'win32' ? ' — python.org에서 3.11 이상 설치(“py” 런처 포함) 또는 uv 설치' : ' — Python 3.11 이상 또는 uv 설치';
  return `[태양] ✗ 받지 못함: 쓸 수 있는 Python ${MIN_PY.join('.')}+ 없음(시도: ${tried.join(', ')})${hint}. 화면은 샘플`;
}
