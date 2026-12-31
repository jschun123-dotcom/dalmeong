// 하늘 원본 받기(#122): 은하수 빛 층 EXR과 Hipparcos 별 목록 TSV를 web/.sky-src/에 받고 SHA-256을 확인한다.
// 원본은 크고(EXR 125 MB) 화면에 그대로 쓰지 않으므로 저장소에 넣지 않는다(.gitignore). 화면용 결과
// (public/sky/milkyway_2020_gal_*.jpg, public/stars/hip_v80.json)만 저장소에 있고, 다시 만들 때만 이 스크립트를 쓴다.
//   1) node web/tools/fetch_sky.mjs
//   2) uv run --no-project --with openexr --with numpy --with pillow python -I web/tools/make_milkyway.py \
//        web/.sky-src/milkyway_2020_8k_gal.exr web/public/sky/milkyway_2020_gal_8192.jpg 8192   (4096도 같은 식)
//   3) node web/tools/make_stars.mjs web/.sky-src/hip_v80.tsv web/public/stars/hip_v80.json 8.0
// 의존성 없음(Node 18+). 이미 있고 해시가 맞으면 건너뜀.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const WEB = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(WEB, '.sky-src');
const USER_AGENT = 'dalmeong-edu-project/0.1 (educational coursework; one-time download)';

const VIZIER =
  'https://vizier.cfa.harvard.edu/viz-bin/asu-tsv?' +
  new URLSearchParams({
    '-source': 'I/239/hip_main',
    '-out': 'HIP,RAICRS,DEICRS,Vmag,B-V',
    Vmag: '<8.0',
    '-out.max': '200000',
  });

export const SOURCES = [
  {
    // NASA SVS 4851 Deep Star Maps 2020 — 은하 좌표, 밝은(Hipparcos·Tycho) 별을 뺀 은하수 층. 공공 영역(SVS 도움말),
    // 크레딧: NASA/Goddard Space Flight Center Scientific Visualization Studio. Gaia DR2: ESA/Gaia/DPAC
    file: 'milkyway_2020_8k_gal.exr',
    url: 'https://svs.gsfc.nasa.gov/vis/a000000/a004800/a004851/milkyway_2020_8k_gal.exr',
    sha256: 'd319113f35e45f7f66f2844f088639cc07cda74a5049299a6098d41e2ade3d28',
  },
  {
    // ESA Hipparcos 주 목록, V < 8.0 (위치가 있는 별 41,057개). CC BY-NC 3.0 IGO, "Credit: ESA".
    // VizieR는 머리 주석에 질의 시각을 넣으므로 '#'로 시작하는 줄을 뺀 내용으로 해시를 잰다.
    file: 'hip_v80.tsv',
    url: VIZIER,
    sha256: '2a3e3affe84aaf208e2a6e867b7a9831e48d9f90fba9db33cae15cc9f814330d',
    hashWithoutComments: true,
  },
];

/** 해시 대상: 주석 줄('#'로 시작)을 뺀 내용. 줄 끝 '\n'은 그대로 (grep -v '^#' | shasum 과 같은 값) */
export function stripCommentLines(text) {
  return text
    .split('\n')
    .filter((line, i, all) => !line.startsWith('#') && !(i === all.length - 1 && line === ''))
    .map((line) => `${line}\n`)
    .join('');
}

export function contentHash(buf, hashWithoutComments) {
  const data = hashWithoutComments ? stripCommentLines(buf.toString('utf8')) : buf;
  return createHash('sha256').update(data).digest('hex');
}

async function fetchOne(src) {
  const out = join(OUT, src.file);
  if (existsSync(out) && contentHash(readFileSync(out), src.hashWithoutComments) === src.sha256) {
    console.log(`있음(해시 일치): ${out}`);
    return true;
  }
  console.log(`받는 중: ${src.url}`);
  const res = await fetch(src.url, { headers: { 'User-Agent': USER_AGENT } });
  if (!res.ok) {
    console.error(`실패: HTTP ${res.status} ${res.statusText}`);
    return false;
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const got = contentHash(buf, src.hashWithoutComments);
  if (got !== src.sha256) {
    console.error(`실패: SHA-256 불일치 (${src.file})\n  기대 ${src.sha256}\n  받음 ${got}`);
    return false;
  }
  mkdirSync(OUT, { recursive: true });
  writeFileSync(`${out}.part`, buf);
  renameSync(`${out}.part`, out); // 다 받은 뒤에만 이름을 바꿔, 반쯤 받은 파일이 쓰이지 않게
  console.log(`완료: ${out} (${(buf.length / 1e6).toFixed(1)} MB, 해시 일치)`);
  return true;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let ok = true;
  for (const s of SOURCES) ok = (await fetchOne(s)) && ok;
  process.exit(ok ? 0 : 1);
}
