// 망원 사진 속 별 묻기(#391 시험판, ?hips=1일 때만 hips-sky.js를 거쳐 main.js가 동적으로 받음 — 기본 화면은 요청 0회).
// 그린 별(Hipparcos 8등급까지)이 없는 자리를 누르면, 그 방향 가까운 별을 CDS VizieR의 Gaia DR3(I/355/gaiadr3)와
// Bailer-Jones 거리(I/352/gedr3dis)에 **한 번** 물음. 조사·이용 조건: docs/research/photo-star-lookup.md
// - 숫자는 목록 원본 그대로(번호·G등급·거리 pc), 광년으로 바꾼 값만 '계산'
// - 누를 때만, 같은 자리(묻는 반지름의 1/4 안)는 기억, 새로 누르면 앞 요청 취소, 거울은 답하는 곳 먼저, 모두 합쳐 timeoutMs 넘으면 실패
// DOM·three.js와 무관한 순수 계산 + fetch 주입(계약 테스트 대상)

const LY_PER_PC = 3.26156;
const DEG = Math.PI / 180;

export const PHOTO_STAR = {
  // 조사 11/27: CfA 200·약 2.3초·CORS *, CDS 본 서버 404(사고 뒤), IDIA 200이지만 약 15초
  mirrors: ['https://vizier.cfa.harvard.edu', 'https://vizier.cds.unistra.fr', 'https://vizier.idia.ac.za'],
  timeoutMs: 6000, // 사람 11/27(총괄 지시): 6초 넘으면 실패 안내
  pickPx: 12, // 누른 자리에서 화면 이만큼(CSS px) 안을 물음
  minArcsec: 2,
  maxArcsec: 60,
  sameArcsec: 2, // 같은 자리 최소(″)
  sameFrac: 0.25, // 같은 자리 = 묻는 반지름의 1/4 안(×80이면 화면 약 3픽셀) — 다시 묻지 않음
  maxRows: 50,
  cacheMax: 50,
  credit: 'Gaia DR3 (ESA/Gaia/DPAC), CDS/VizieR',
  license: { name: 'CC BY-NC 3.0 IGO', url: 'https://www.cosmos.esa.int/web/gaia-users/license' },
  doi: 'doi:10.26093/cds/vizier.1355', // VizieR 응답 머리글 citation(CDS 약관: DOI가 있으면 적음)
  distCredit: 'Bailer-Jones et al. 2021 거리(AJ 161, 147), CDS/VizieR I/352', // 응답 머리글 cites=bibcode:2021AJ....161..147B
  // 거리 목록 이용 조건: GAVO 표 정보 'licensed under the Creative Commons Attribution 4.0 License'(11/27 확인)
  distLicense: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/', source: 'https://dc.g-vo.org/tableinfo/gedr3dist.main' },
};

/** 누른 자리 둘레 반지름(″): 화면 pickPx 픽셀을 각도로. fovDeg = 세로 시야, screenPx = 화면 세로(CSS px) */
export function lookupRadiusArcsec(fovDeg, screenPx, opts = PHOTO_STAR) {
  const r = (fovDeg * 3600 / Math.max(1, screenPx)) * opts.pickPx;
  return Math.min(opts.maxArcsec, Math.max(opts.minArcsec, r));
}

/** VizieR ASU 원뿔 검색 주소(두 목록 한 번에, 가까운 순) */
export function vizierUrl(mirror, raDeg, decDeg, rArcsec, opts = PHOTO_STAR) {
  const q = [
    ['-source', 'I/355/gaiadr3 I/352/gedr3dis'],
    ['-c', `${raDeg.toFixed(6)} ${decDeg >= 0 ? '+' : ''}${decDeg.toFixed(6)}`],
    ['-c.rs', rArcsec.toFixed(2)],
    ['-out', 'Source,RA_ICRS,DE_ICRS,Gmag,Plx,rgeo'],
    ['-out.add', '_r'],
    ['-sort', '_r'],
    ['-out.max', String(opts.maxRows)],
  ].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
  return `${mirror}/viz-bin/asu-tsv?${q}`;
}

const num = (s) => { const t = (s ?? '').trim(); if (!t) return null; const v = Number(t); return Number.isFinite(v) ? v : null; };

/**
 * ASU TSV → { stars: [{ source, raDeg, decDeg, gmag, plxMas, rArcsec }], distPc: Map(source → rgeo pc) }.
 * 표는 '#' 머리글 뒤 [칸 이름 줄, 단위 줄, ---- 줄, 값 줄…, 빈 줄]. Gmag가 있는 표 = Gaia, rgeo가 있는 표 = 거리.
 * 번호(source)는 19자리라 숫자로 바꾸지 않고 글자 그대로(정밀도). 모양이 틀리면 빈 결과
 */
export function parseVizierTsv(text) {
  const stars = [];
  const distPc = new Map();
  const lines = String(text ?? '').split(/\r?\n/);
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim() || line.startsWith('#')) { i += 1; continue; }
    const cols = line.split('\t').map((c) => c.trim());
    if (!/^-+$/.test((lines[i + 2] ?? '').split('\t')[0]?.trim() ?? '')) { i += 1; continue; } // 표 머리가 아님
    const at = (name) => cols.indexOf(name);
    const iS = at('Source'), iG = at('Gmag'), iD = at('rgeo');
    i += 3;
    for (; i < lines.length && lines[i].trim() && !lines[i].startsWith('#'); i += 1) {
      const v = lines[i].split('\t');
      const source = v[iS]?.trim();
      if (!source || !/^\d+$/.test(source)) continue;
      if (iG >= 0) {
        stars.push({ source, raDeg: num(v[at('RA_ICRS')]), decDeg: num(v[at('DE_ICRS')]), gmag: num(v[iG]), plxMas: num(v[at('Plx')]), rArcsec: num(v[at('_r')]) });
      } else if (iD >= 0) {
        const d = num(v[iD]);
        if (d != null && d > 0) distPc.set(source, d);
      }
    }
  }
  return { stars, distPc };
}

/**
 * 여러 개면 사진에 보이는(가장 밝은) 별 하나. 등급이 없는 별만 있으면 가장 가까운 것.
 * 반환 { star, distPc | null, others } | null(별 없음). 자리가 없는 별은 뺌
 */
export function pickPhotoStar({ stars, distPc }) {
  const ok = stars.filter((s) => s.raDeg != null && s.decDeg != null);
  if (!ok.length) return null;
  const withMag = ok.filter((s) => s.gmag != null);
  const pool = withMag.length ? withMag : ok;
  const star = pool.reduce((b, s) => {
    if (b.gmag != null && s.gmag != null && s.gmag !== b.gmag) return s.gmag < b.gmag ? s : b;
    return (s.rArcsec ?? Infinity) < (b.rArcsec ?? Infinity) ? s : b;
  });
  return { star, distPc: distPc.get(star.source) ?? null, others: ok.length - 1 };
}

/** 쉼표 둔 정수(유효 숫자 3자리, 광년 어림): 4921.7 → '4,920' */
const round3 = (x) => { const p = 10 ** Math.max(0, Math.floor(Math.log10(x)) - 2); return (Math.round(x / p) * p).toLocaleString('en-US'); };

/**
 * 카드 내용(sky-card-ui show 모양). state = 'loading' | 'fail' | 'none' | 'ok', pick = pickPhotoStar 결과.
 * 숫자: 번호·G등급(소수 둘째 자리 반올림)·거리 pc(정수 반올림)는 목록 값, 광년은 계산
 */
export function photoStarCard(state, pick = null) {
  const key = 'photo-star';
  const title = '사진 속 별';
  if (state === 'loading') return { key, title, lines: ['별 목록에 묻는 중…'] };
  if (state === 'fail') return { key, title, lines: ['별 목록이 답하지 않아요', '잠시 뒤 다시 눌러 보세요'] };
  if (state === 'none' || !pick) return { key, title, lines: ['이 자리에는 목록에 있는 별이 없어요', `목록: ${PHOTO_STAR.credit}`] };
  const { star, distPc, others } = pick;
  const lines = [`Gaia DR3 ${star.source}`];
  lines.push(star.gmag == null ? '밝기: 목록에 없음' : `밝기 G ${star.gmag.toFixed(2)}등급`);
  lines.push(distPc == null ? '거리: 목록에 없음' : `거리 약 ${round3(distPc * LY_PER_PC)}광년(목록 ${Math.round(distPc).toLocaleString('en-US')} pc, 광년은 계산)`);
  if (pick.truncated) lines.push(`이 근처 별이 많아 가까운 ${PHOTO_STAR.maxRows}개 중 가장 밝은 별`); // 받은 것만 비교 — 범위 안 더 밝은 별을 놓쳤을 수 있음
  else if (others > 0) lines.push(`가까이 별 ${others}개 더(가장 밝은 별을 보임)`);
  lines.push(`목록: ${PHOTO_STAR.credit}`);
  return { key, title, lines };
}

/** 두 자리 사이 각도(″) */
export function sepArcsec(a, b) {
  const u = (p) => [Math.cos(p.decDeg * DEG) * Math.cos(p.raDeg * DEG), Math.cos(p.decDeg * DEG) * Math.sin(p.raDeg * DEG), Math.sin(p.decDeg * DEG)];
  const x = u(a), y = u(b);
  return Math.acos(Math.min(1, Math.max(-1, x[0] * y[0] + x[1] * y[1] + x[2] * y[2]))) / DEG * 3600;
}

/**
 * 묻기. fetchFn = fetch(같은 모양), now = 시계(ms). lookup({ raDeg, decDeg, rArcsec }) →
 * { state: 'ok' | 'none' | 'fail' | 'aborted', pick?, mirror?, cached? }
 * - 같은 자리(반지름 × sameFrac, 최소 sameArcsec 안, 반지름은 앞 답의 1.25배까지)는 기억한 답(요청 없음)을 지금 중심·반지름으로 다시 걸러 고름.
 *   잘린 답(maxRows개)은 더 좁게 누르면 다시 묻고, 카드에 '일부만' 표시. 실패는 기억하지 않음(다음에 누르면 다시)
 * - 묻는 중에 같은 자리(같은 기준, 반지름이 같거나 넓을 때)를 다시 부르면 그 요청의 답을 함께 기다림(요청 1회)
 * - 다른 자리를 새로 부르면 앞 요청은 취소('aborted')
 * - 거울을 차례로, 답한 거울을 다음부터 먼저. 모두 합쳐 timeoutMs
 */
export function createStarLookup({ fetchFn, opts = PHOTO_STAR, now = () => Date.now() } = {}) {
  let mirrors = [...opts.mirrors];
  const cache = []; // { raDeg, decDeg, rArcsec, answer } — answer = ask 결과(목록 원본 별 그대로)
  let current = null; // AbortController
  let pending = null; // { raDeg, decDeg, rArcsec, promise } — 묻는 중인 자리
  const st = { requests: 0, cached: 0, fails: 0, lastMirror: null, lastMs: null };

  // 같은 자리 기준: 중심이 반지름 × sameFrac(최소 sameArcsec) 안, 반지름은 앞 답의 1.25배까지
  // (배율이 천천히 멈추는 동안 시야가 아주 조금씩 바뀜 — 헤드리스 점검에서 같은 자리를 놓쳤음)
  const near = (c, q) => c.rArcsec * 1.25 >= q.rArcsec && sepArcsec(c, q) <= Math.max(opts.sameArcsec, q.rArcsec * opts.sameFrac);

  async function lookup({ raDeg, decDeg, rArcsec }) {
    const q = { raDeg, decDeg, rArcsec };
    // 앞서 받은 답은 지금 중심·반지름으로 다시 걸러 고름(넓게 받은 답을 좁혀 누를 때 범위 밖 별을 보이지 않게, #391 검토 2 지적 1)
    const hit = cache.find((c) => near(c, q) && reusable(c, q));
    if (hit) { st.cached += 1; return { ...resultFor(hit.answer, q), cached: true }; }
    // 묻는 중에 같은 자리를 다시 누르면 앞 요청을 그대로 기다리고, 답을 지금 자리로 다시 거름(좁게 누르면 앞 요청을 취소하고 다시 묻음)
    if (pending && near(pending, q) && pending.rArcsec <= rArcsec) return pending.promise.then((a) => resultFor(a, q));
    current?.abort();
    const promise = ask(raDeg, decDeg, rArcsec);
    pending = { raDeg, decDeg, rArcsec, promise };
    const done = () => { if (pending?.promise === promise) pending = null; };
    promise.then(done, done);
    return promise.then((a) => resultFor(a, null));
  }

  // 잘린 답(가까운 순 maxRows개)은 더 좁게 누른 자리에 다시 쓰지 않음(받지 못한 별 쪽에 더 밝은 별이 있을 수 있음, #391 검토 2 지적 2)
  const reusable = (c, q) => !(c.answer.truncated && q.rArcsec < c.rArcsec);

  /** ask 답 → 밖에 주는 결과. q가 있으면(기억·함께 기다린 답) 지금 중심에서 반지름 안 별만 다시 골라 고름 */
  function resultFor(a, q) {
    if (a.state !== 'ok') return a.mirror ? { state: a.state, mirror: a.mirror } : { state: a.state };
    let { stars } = a;
    if (q) {
      stars = stars.filter((s) => s.raDeg != null && s.decDeg != null)
        .map((s) => ({ ...s, rArcsec: sepArcsec(s, q) }))
        .filter((s) => s.rArcsec <= q.rArcsec);
    }
    const pick = pickPhotoStar({ stars, distPc: a.distPc });
    if (!pick) return { state: 'none', mirror: a.mirror };
    if (a.truncated) pick.truncated = true;
    return { state: 'ok', pick, mirror: a.mirror };
  }

  async function ask(raDeg, decDeg, rArcsec) {
    const ctrl = new AbortController();
    current = ctrl;
    const start = now();
    const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs);
    try {
      for (const m of [...mirrors]) {
        if (ctrl.signal.aborted) break;
        st.requests += 1;
        try {
          const r = await fetchFn(vizierUrl(m, raDeg, decDeg, rArcsec, opts), { signal: ctrl.signal });
          if (!r.ok) throw new Error(String(r.status));
          const text = await r.text();
          if (!/VizieR/.test(text.slice(0, 400))) throw new Error('not vizier'); // 거울 오류 쪽(HTML)이 200으로 올 때
          const { stars, distPc } = parseVizierTsv(text);
          // 목록 답 그대로 기억(별이 없어도 'ok' 모양으로 두고 고를 때 'none')
          // 가까운 순 maxRows개에서 잘렸는지(밝기순 정렬 -sort=Gmag는 거리 표 I/352가 빠져 쓰지 않음 — 11/27 CfA 실측)
          const answer = { state: 'ok', stars, distPc, truncated: stars.length >= opts.maxRows, mirror: m };
          mirrors = [m, ...mirrors.filter((x) => x !== m)];
          cache.unshift({ raDeg, decDeg, rArcsec, answer });
          cache.length = Math.min(cache.length, opts.cacheMax);
          st.lastMirror = m;
          st.lastMs = now() - start;
          return answer;
        } catch {
          if (ctrl.signal.aborted) break;
          mirrors = [...mirrors.filter((x) => x !== m), m]; // 실패한 거울은 뒤로
        }
      }
      if (current !== ctrl) return { state: 'aborted' };
      st.fails += 1;
      return { state: 'fail' };
    } finally {
      clearTimeout(timer);
      if (current === ctrl) current = null;
    }
  }
  return { lookup, stats: () => ({ ...st, mirrors: [...mirrors], cache: cache.length }) };
}
