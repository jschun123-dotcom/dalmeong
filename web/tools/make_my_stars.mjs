// '내 별'(#241, #295)로 고를 수 있는 별 목록: 하늘에 그리는 별 전부(Hipparcos 8.0등급까지 41,057개, hip_v80.json과 같은 질의 + 번호·시차)
// + IAU 공식 별 이름. 한 번만 돌리고 결과를 web/public/stars/에 둔다.
// 원본 받기(VizieR I/239/hip_main, Harvard 거울):
//   curl -o .sky-src/hip_v80_plx.tsv "https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?-source=I/239/hip_main&-out=HIP,RAICRS,DEICRS,Vmag,B-V,Plx,e_Plx,SpType&Vmag=%3C8.0&-out.max=200000"
//   curl -o .sky-src/IAU-CSN.txt https://www.pas.rochester.edu/~emamajek/WGSN/IAU-CSN.txt  (IAU WGSN 별 이름 목록, CC BY — 출처 표시)
// 라이선스: Hipparcos CC BY-NC 3.0 IGO "Credit: ESA", IAU-CSN CC BY "IAU WGSN"
// 실행: node tools/make_my_stars.mjs .sky-src/hip_v80_plx.tsv .sky-src/IAU-CSN.txt public/stars/my_stars.json
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const num = (s) => {
  const t = (s ?? '').trim();
  if (t === '') return null;
  const v = Number(t);
  return Number.isFinite(v) ? v : null;
};

/**
 * IAU-CSN(고정 폭 글자 표) → Map(HIP 번호 → { name, bayer }). HIP가 없는('_') 이름은 뺀다.
 * 줄 끝부터 읽음: … HIP HD RA Dec 날짜 [*] — 이름은 맨 앞 18자, 그리스 문자·별자리는 머리글 칸 위치로
 */
export function parseIauCsn(text) {
  const lines = text.split('\n');
  const head = lines.find((l) => l.startsWith('#Name/ASCII'));
  const out = new Map();
  if (!head) return out;
  const greekAt = head.indexOf('ID', head.indexOf('ID') + 2); // 두 번째 ID 칸 = 그리스 문자
  const conAt = head.indexOf('Con');
  for (const line of lines) {
    if (line.startsWith('#') || line.startsWith('$') || line.trim() === '') continue;
    const t = line.trim().split(/\s+/);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(t.at(-1))) t.pop(); // 끝의 '*' 같은 표시
    if (t.length < 6) continue;
    const hip = num(t.at(-5));
    if (hip === null) continue;
    const name = line.slice(0, 18).trim();
    const greek = line.slice(greekAt, greekAt + 6).trim();
    const con = line.slice(conAt, conAt + 4).trim();
    out.set(hip, { name, bayer: greek && greek !== '_' && con && con !== '_' ? `${greek} ${con}` : null });
  }
  return out;
}

/**
 * Hipparcos TSV(HIP, RA, Dec, Vmag, B-V, Plx, e_Plx, SpType) + 이름 → [hip, raDeg, decDeg, vMag, bv, plxMas, ePlxMas, 이름|null, 바이어|null]
 * 위치·등급이 비면 뺀다. 색지수가 비면 null(카드에서 '모름'), 시차가 비면 null(거리 '모름'). 밝은 별부터
 */
export function parseMyStars(tsv, names = new Map()) {
  const rows = [];
  for (const line of tsv.split('\n')) {
    const f = line.split('\t');
    if (f.length < 7 || !/^\s*\d+\s*$/.test(f[0])) continue;
    const hip = Number(f[0]);
    const [ra, dec, v] = [num(f[1]), num(f[2]), num(f[3])];
    if (ra === null || dec === null || v === null || ra < 0 || ra >= 360 || dec < -90 || dec > 90) continue;
    const bv = num(f[4]);
    const plx = num(f[5]);
    const ePlx = num(f[6]);
    const n = names.get(hip);
    rows.push([hip, +ra.toFixed(4), +dec.toFixed(4), +v.toFixed(2), bv === null ? null : +bv.toFixed(3),
      plx, ePlx, n?.name ?? null, n?.bayer ?? null]);
  }
  return rows.sort((a, b) => a[3] - b[3]);
}

/** 파일을 작게(#295): 줄 끝의 null 칸을 뗀다(이름·바이어가 없는 별이 대부분). 읽을 때 빈 칸은 null(my-star.js starRow) */
export function trimRow(row) {
  let n = row.length;
  while (n > 0 && row[n - 1] === null) n -= 1;
  return row.slice(0, n);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [src, csn, out, limit = '8.0'] = process.argv.slice(2);
  const names = parseIauCsn(readFileSync(csn, 'utf8'));
  const rows = parseMyStars(readFileSync(src, 'utf8'), names);
  const json = {
    source: `ESA Hipparcos Main Catalogue (ESA 1997), VizieR I/239/hip_main, V < ${limit} · 이름: IAU WGSN Catalog of Star Names (IAU-CSN)`,
    credit: 'ESA · IAU WGSN',
    license: 'Hipparcos CC BY-NC 3.0 IGO · IAU-CSN CC BY',
    fields: ['hip', 'raDeg', 'decDeg', 'vMag', 'bv', 'plxMas', 'ePlxMas', 'name', 'bayer'],
    frame: 'ICRS (J2000 근사), 고유운동 미적용',
    stars: rows.map(trimRow),
  };
  writeFileSync(out, JSON.stringify(json));
  console.log(`${rows.length} stars (${rows.filter((r) => r[7]).length} named) → ${out}`);
}
