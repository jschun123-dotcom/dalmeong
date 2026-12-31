// npm run dev 전에 태양 최근 약 4일·10분 칸 사진(#187 결정 018로 7일 → 4일)을 한 번 받는다 (#12, 계약 13절). 실패해도 개발 서버는 뜬다(늘 0으로 끝남) → 화면은 샘플.
// 받는 코드는 collector와 같다(scripts/fetch_sun_week.py → collector/sun_image.py). 이미 받은 사진은 건너뜀.
// 처음엔 약 24MB·수 분이라 BUDGET_S초만 기다린다: 그때까지 받은 것(지금에 가까운 시간부터)으로 목록을 쓰고 개발 서버를 띄운 뒤,
// 나머지는 뒤에서 이어 받는다(끝나면 새로고침 때 4일치). 뒤에서 받는 중이면(LOCK_MS 안) 또 띄우지 않는다.
// 건너뛰기: DALMEONG_SKIP_SUN_FETCH=1
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import {
  classifyProbe, fetchResultLine, noPythonLine, pythonCandidates, sunPaths, versionCheckArgs,
} from './predev-sun-lib.mjs';

const BUDGET_S = 30;
const LOCK_MS = 15 * 60_000;
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const { script, dir, lock } = sunPaths(root);
const dirShown = path.relative(root, dir); // Windows면 web\public\images\sun

function backgroundBusy() {
  try { return Date.now() - fs.statSync(lock).mtimeMs < LOCK_MS; } catch { return false; }
}
const countJpg = () => { try { return fs.readdirSync(dir).filter((f) => f.endsWith('.jpg')).length; } catch { return 0; } };

/** 나머지를 뒤에서 이어 받기(예산 없음). 개발 서버와 따로 돌고, 창을 닫아도 끝까지 받는다 */
function continueInBackground(cmd, args) {
  try {
    fs.mkdirSync(dir, { recursive: true }); // 폴더가 없으면 잠금 파일을 못 써 조용히 실패하던 것
    fs.writeFileSync(lock, String(Date.now()));
    const child = spawn(cmd, args, { cwd: root, detached: true, stdio: 'ignore', windowsHide: true });
    child.unref();
  } catch (e) {
    console.log(`[태양] 뒤에서 이어 받기를 못 띄움(${e.code ?? e.message}) — 다음에 켤 때 이어 받음`);
  }
}

if (process.env.DALMEONG_SKIP_SUN_FETCH === '1') {
  console.log('[태양] 받기 건너뜀(DALMEONG_SKIP_SUN_FETCH=1)');
  process.exit(0);
}
if (backgroundBusy()) {
  console.log(`[태양] 뒤에서 받는 중 — 지금 있는 사진 ${countJpg()}장으로 시작 (폴더 ${dirShown})`);
  process.exit(0);
}

// 쓸 수 있는 파이썬(3.11+)을 먼저 찾는다: 없음·Store 껍데기·낮은 버전은 건너뜀
const tried = [];
let found = null;
for (const [cmd, prefix] of pythonCandidates(process.platform)) {
  const probe = spawnSync(cmd, versionCheckArgs(prefix), { cwd: root, stdio: 'ignore', timeout: 60_000, windowsHide: true });
  const kind = classifyProbe(probe);
  tried.push(kind === 'old' ? `${cmd}(3.11 미만)` : kind === 'missing' ? `${cmd}(없음)` : cmd);
  if (kind === 'ok') { found = [cmd, prefix]; break; }
}
if (!found) {
  console.log(noPythonLine(tried, process.platform));
  process.exit(0);
}
const [cmd, prefix] = found;
const args = [...prefix, script];
console.log(`[태양] 최근 4일 사진 받는 중(${cmd}, 최대 ${BUDGET_S}초, 실패하면 샘플로)…`);
const r = spawnSync(cmd, [...args, '--budget-s', String(BUDGET_S)], {
  cwd: root, stdio: 'inherit', timeout: (BUDGET_S + 60) * 1000, shell: false, windowsHide: true,
});
const { kind, line } = fetchResultLine(r, { cmd, dirShown, budgetS: BUDGET_S, count: countJpg() });
if (kind === 'partial') continueInBackground(cmd, args);
console.log(line); // 성공·실패 모두 마지막에 한 줄로 분명히. 개발 서버는 그대로 뜬다
process.exit(0);
