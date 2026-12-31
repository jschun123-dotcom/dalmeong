// #378 fps.mjs 결과 json 여러 개(같은 대본의 회차) → 조건별 표(markdown). 사용: node table.mjs run1.json run2.json [...]
import { readFileSync } from 'node:fs';

const runs = process.argv.slice(2).map((p) => JSON.parse(readFileSync(p, 'utf8')));
const key = (r) => `${r.quality}|${r.label}`;
const order = [];
const byKey = new Map();
for (const run of runs) {
  for (const r of run.rows) {
    if (!byKey.has(key(r))) { byKey.set(key(r), []); order.push(key(r)); }
    byKey.get(key(r)).push(r);
  }
}
const cell = (rs, f) => rs.map(f).join(' / ');
// 몇 번째 입장에서 잰 줄인가(fps.mjs가 메모리 부족으로 멈췄다 이어 재면 화면을 새로 열어 입장함) — 세션 시작 시각으로 셈
for (const run of runs) {
  const starts = (run.meta.sessions ?? []).map((x) => Date.parse(x.start));
  for (const r of run.rows) r.entry = r.at ? starts.filter((t) => t <= Date.parse(r.at)).length : 1;
}
console.log(`회차: ${runs.map((r) => r.meta.start).join(', ')} · ${runs[0].meta.head} · ${runs[0].meta.gpu}`);
console.log('');
console.log('| 화질 | 조건 | fps 평균 | fps 최저 | 프레임 간격 p95 최대 (ms) | 그리기 작업 p95 (ms) | 보인 사람 | 입장 번호 | 여유 메모리 (MB) |');
console.log('|---|---|---|---|---|---|---|---|---|');
for (const k of order) {
  const rs = byKey.get(k);
  const low = rs.some((r) => r.fpsMin < 29) ? ' ⚠' : '';
  // fps.mjs가 기대 상태(켜짐·재생 중)를 못 맞춘 줄은 valid=false — 회차 번호와 이유를 붙임
  const bad = rs.map((r, i) => (r.valid === false ? `무효(${i + 1}회: ${r.invalidWhy})` : null)).filter(Boolean).join(' ');
  console.log(`| ${rs[0].quality} | ${rs[0].label}${low}${bad ? ' ' + bad : ''} | ${cell(rs, (r) => r.fpsAvg)} | ${cell(rs, (r) => r.fpsMin)} | ${cell(rs, (r) => r.frameP95Max)} | ${cell(rs, (r) => r.workP95Med)} | ${cell(rs, (r) => r.othersSeen)} | ${cell(rs, (r) => r.entry)} | ${cell(rs, (r) => r.freeMemMB)} |`);
}
