// Hipparcos 별 목록(TSV) → 화면용 작은 JSON. 한 번만 돌리고 결과를 web/public/stars/에 둔다.
// 원본 받기: node tools/fetch_sky.mjs (VizieR, ESA Hipparcos Main Catalogue I/239, V < 8.0 → web/.sky-src/hip_v80.tsv,
// 주석 줄을 뺀 내용의 SHA-256 확인). 예전 6.5등급판(hip_v65.json)은 같은 질의에서 "Vmag=<6.5"였다.
// 라이선스: CC BY-NC 3.0 IGO, "Credit: ESA" (https://www.cosmos.esa.int/web/hipparcos/catalogues)
// 실행: node tools/make_stars.mjs .sky-src/hip_v80.tsv public/stars/hip_v80.json 8.0
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

/** 숫자 칸 하나. 빈칸이면 null (Number('')가 0이 되어 가짜 값이 생기지 않게) */
function num(s) {
  const t = (s ?? '').trim();
  if (t === '') return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
}

/**
 * TSV 본문 → [raDeg, decDeg, vMag, bv] 목록 (밝은 별부터).
 * 적경·적위·등급 중 하나라도 비었거나 숫자가 아니면 그 별은 뺀다(위치를 모르는 별).
 * 색지수만 비었으면 태양 비슷한 0.6을 쓴다(색만 조금 달라질 뿐 위치는 맞음).
 */
export function parseHipTsv(text) {
  const rows = [];
  for (const line of text.split('\n')) {
    const f = line.split('\t');
    if (f.length < 5 || !/^\s*\d+\s*$/.test(f[0])) continue; // 머리글·주석·단위 줄 건너뜀
    const [ra, dec, v] = [num(f[1]), num(f[2]), num(f[3])];
    if (ra === null || dec === null || v === null) continue;
    if (ra < 0 || ra >= 360 || dec < -90 || dec > 90) continue;
    const bv = num(f[4]) ?? 0.6;
    rows.push([+ra.toFixed(4), +dec.toFixed(4), +v.toFixed(2), +bv.toFixed(2)]);
  }
  return rows.sort((a, b) => a[2] - b[2]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [src, out, limit = '6.5'] = process.argv.slice(2);
  const rows = parseHipTsv(readFileSync(src, 'utf8'));
  const json = {
    source: `ESA Hipparcos Main Catalogue (ESA 1997), VizieR I/239/hip_main, V < ${limit}`,
    credit: 'ESA',
    license: 'CC BY-NC 3.0 IGO',
    fields: ['raDeg', 'decDeg', 'vMag', 'bv'],
    frame: 'ICRS (J2000 근사), 고유운동 미적용',
    stars: rows,
  };
  writeFileSync(out, JSON.stringify(json));
  console.log(`${rows.length} stars → ${out}`);
}
