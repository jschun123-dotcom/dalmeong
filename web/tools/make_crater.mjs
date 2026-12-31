// 리틀 웨스트 크레이터(#201) 높이 조각 만들기: 돔 바깥 실제 지형 자료(LROC NAC DTM APOLLO11, 4 m 격자)에서
// 크레이터 둘레 13×13칸(48 m 네모)을 잘라, 그 둘레 고리(반지름 20~24 m)에 맞춘 평면을 빼서(넓은 기울기 제거)
// 바깥이 0이 되게 하고, cm 정수로 web/src/crater-data.js에 쓴다. 한 번만 돌리고 결과를 커밋한다.
// 실행(web/에서): node tools/make_crater.mjs
// 크레이터 중심: 착륙 지점(자료 원점 = ALSJ의 착륙선 좌표 0.674°N·23.473°E) 기준 동쪽 78 m·북쪽 6 m 칸(4 m 자료에서 가장 깊은 칸).
// 리틀 웨스트 대조(PR #209 댓글): ALSJ "about 60 meters east of the spot where he will land" ↔ 이 크레이터의 서쪽 가장자리가
// 착륙선 동쪽 약 55~57 m(2 m 원본 DTM에서 잼), 정사영상에서도 착륙선 동쪽 100 m 안의 큰 크레이터는 이것 하나
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const CENTER = { u: 78, v: 6 }; // 착륙 지점 기준 m(u 동쪽, v 북쪽) — 4 m 칸 중심
export const HALF = 6; // 중심에서 양쪽 6칸 → 13×13
export const RING = { inner: 20, outer: 24 }; // 평면을 맞추는 둘레 고리(m)

/** 평면 a + b·du + c·dv 를 점들(du, dv, h)에 최소제곱으로 맞춤(3×3 정규방정식, 크래머) */
export function fitPlane(pts) {
  let n = 0, su = 0, sv = 0, suu = 0, svv = 0, suv = 0, sh = 0, suh = 0, svh = 0;
  for (const [u, v, h] of pts) {
    n++; su += u; sv += v; suu += u * u; svv += v * v; suv += u * v; sh += h; suh += u * h; svh += v * h;
  }
  const det3 = (m) => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
  const A = [[n, su, sv], [su, suu, suv], [sv, suv, svv]];
  const B = [sh, suh, svh];
  const d = det3(A);
  const col = (k) => det3(A.map((row, i) => row.map((x, j) => (j === k ? B[i] : x))));
  return { a: col(0) / d, b: col(1) / d, c: col(2) / d };
}

/** grid(Float32 m, cols·rows, stepM, 서쪽·북쪽 끝 m) → 조각 { step, half, cm: 행(북→남)·열(서→동) 순 정수 } */
export function cutPatch({ data, cols, stepM, west, north }) {
  const ci = Math.round((CENTER.u + west) / stepM - 0.5);
  const cj = Math.round((north - CENTER.v) / stepM - 0.5);
  const cells = [];
  for (let dj = -HALF; dj <= HALF; dj++) {
    for (let di = -HALF; di <= HALF; di++) {
      cells.push([di * stepM, -dj * stepM, data[(cj + dj) * cols + (ci + di)]]); // (동쪽 m, 북쪽 m, 높이)
    }
  }
  const ring = cells.filter(([u, v]) => {
    const r = Math.hypot(u, v);
    return r >= RING.inner && r <= RING.outer;
  });
  const p = fitPlane(ring);
  const cm = cells.map(([u, v, h]) => Math.round((h - (p.a + p.b * u + p.c * v)) * 100));
  return { step: stepM, half: HALF, cm };
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const meta = JSON.parse(readFileSync('public/terrain/a11_terrain.json', 'utf8'));
  const buf = readFileSync(`public/terrain/${meta.height.file}`);
  const u16 = new Uint16Array(buf.buffer, buf.byteOffset, buf.length / 2);
  const k = (meta.height.maxM - meta.height.minM) / 65535;
  const data = Float32Array.from(u16, (x) => meta.height.minM + x * k);
  const patch = cutPatch({ data, cols: meta.height.cols, stepM: meta.height.stepM, west: meta.extentM.west, north: meta.extentM.north });
  const rows = [];
  const n = 2 * patch.half + 1;
  for (let j = 0; j < n; j++) rows.push(`    ${patch.cm.slice(j * n, (j + 1) * n).map((x) => String(x).padStart(4)).join(',')},`);
  const out = `// 만든 파일: node tools/make_crater.mjs (손으로 고치지 않음). 리틀 웨스트 크레이터 둘레 높이(cm), #201.
// 자료: ${meta.source}, ${meta.credit}, ${meta.license}.
// 착륙 지점 기준 동쪽 ${CENTER.u} m·북쪽 ${CENTER.v} m 칸이 가운데. 행 = 북→남, 열 = 서→동, 칸 ${patch.step} m.
// 둘레 고리(반지름 ${RING.inner}~${RING.outer} m)에 맞춘 평면을 뺀 값(넓은 기울기 제거).
export const CRATER_PATCH = {
  step: ${patch.step},
  half: ${patch.half},
  cm: [
${rows.join('\n')}
  ],
};
`;
  writeFileSync('src/crater-data.js', out);
  const min = Math.min(...patch.cm);
  console.log(`src/crater-data.js: ${n}×${n}, 가장 깊은 곳 ${min} cm, 가운데 ${patch.cm[(n * n - 1) / 2]} cm`);
}
