// #396 망원 사진(?hips=1) 사람 동작 대본 — 실제 그래픽 창에서 0.2초 간격 캡처 → 숫자 판정(깜빡임·경계선·갑자기 나타남).
// 로컬 빌드 미리보기(vite preview)에만 — 운영 서버에 돌리지 않는다. 캡처(가공 DSS 사진)는 저장소 밖(또는 git 무시 incoming/)에만 둔다.
//
// 사용: playwright-core·pngjs를 설치한 저장소 밖 폴더로 복사한 뒤
//   node hips-flicker.mjs capture <url> <outDir> [대상=yp:30,55 (방위,고도 도) 또는 별·천체 키] [창=headed|headless] [화질=b|a|full]   → 대본 4개 캡처 + 판정
//   node hips-flicker.mjs judge <outDir>                                          → 저장된 캡처만 다시 판정
//   node hips-flicker.mjs off <url> <outDir> [대상]                                     → ?hips 없이 같은 대본 한 번, 거울 요청 0회 확인
// 대본(사람 11/27 이슈 #396): ① ×6에서 멈춤 ② ×12에서 사진이 뜬 뒤 줄이기 ③ ×50에서 ×400까지 당기기 ④ 돌리면서 당기기
//   ⑤(검토 2/2) 5단계 타일이 상한(40장) 바로 아래인 배율에서 멈추고 사진이 뜬 뒤 60초 — 하늘이 흐르며 41장으로 넘으면 단계가
//   내려감. 상태값 '멈춘 채 숨음'(단계 내림 뒤)으로 판정. 넘는지는 하늘 자리에 달려 있어 '멈춘 채 단계 내림' 횟수도 함께 적음
//   — 대본마다 새 브라우저 문맥(캐시 비움)으로 시작, 사람처럼 휠·끌기를 나눠 넣음. ONLY=a,b 처럼 일부 대본만.
//   검토 1/2: ①은 4 → 5단계 경계를 막 넘은 배율(경계 ×1.00~1.03, 화질 full·픽셀 비율 1.25에서 ×6.1~6.3)에서 멈추고
//   사진이 뜰 때까지(최대 90초) + 10초 잼. 판정할 멈춘 구간(need)에서 사진이 안 보이면 '판정 못 함' 실패(헛통과 막기)
// 판정(어기면 종료 코드 1) — 그림만으로(앱 상태값은 참고로 함께 적음). 사진 신호 = 헬멧 창 가운데(글자·단추 뺀 곳)에서
//   밝기 > 12이고 둘레보다 밝은 점 빛의 합(둘레보다 밝은 만큼 ÷ 10, 화소당 ‰): 사진이 보이면 그린 별보다 훨씬 많은 별이 찍혀
//   크게 오름(평균 밝기는 0.3 차이라 못 씀). 사진 불투명도에 거의 비례(문턱 넘는 점 수만 세면 끝에 몰려 오름)
//   깜빡임: 멈춘 구간에서 전체 사진 신호가 오르내린 횟수(그 멈춘 구간 자기 신호 폭의 15 % 넘는 흔들림만) > 1
//     — 검토 2/2: 예전에는 대본 전체 폭(당기는 장 포함)의 15 %라 문턱이 멈춘 구간 사진 폭의 약 44 %까지 커져 헛통과.
//     허용 1번(뜬 뒤 한 번 내려가는 것까지, 줄인 뒤 옅어졌다 다시 뜨는 것까지) — '뜸 → 사라짐 → 다시 뜸'(2번)은 실패
//   갑자기: 멈춘 구간 0.5초 안 전체 사진 신호 오름 > 그 구간 사진 신호 폭의 20 %(3초 부드러운 떠오르기의 가장 가파른 곳이 약 25 %)
//   경계선: 멈춘 구간에서 사진이 화면 일부만 덮은 장이 0.6초(3장) 넘게 이어짐 — 칸마다 그 구간 90 % 값 대비 몫을 보고,
//     어느 칸은 partOn(60 %) 넘게 덮였는데 다른 칸은 partOff(15 %) 아래. 타일 경계는 그 사이에 생김.
//     검토 1/2: 칸 기준값은 그 칸 90 % 값과 '칸들 90 % 값의 위 사분위 × cellFloorFrac' 중 큰 것 — 구간 내내 사진이 안 덮인 칸
//     (가장자리가 계속 비는 꼴)도 '덜 덮임'으로 셈. 볼 장은 앱 사진 보이기 ≥ 0.95(다 뜬 장, 상태값이 없으면 사진 신호 80 % 이상)
//     (참고: 별 밀도 지도의 곧은 선 점수 ÷ 사진 신호도 함께 적음 — 별이 고르게 찍힌 사진도 4~6이라 판정에는 쓰지 않음)
// 화면 글자·단추·표시(별 이름표·동그라미)는 들어간 뒤 숨김(캔버스만 남김) — 사진 신호를 흐리지 않게
import { chromium } from 'playwright-core';
import { PNG } from 'pngjs';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';

const MIRROR = /skies\.esac\.esa\.int|casda\.csiro\.au|irsa\.ipac\.caltech\.edu|stpubdata\.s3|healpix\.ias\.u-psud\.fr|alasky/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const JUDGE = {
  shotGapMs: 200, // 캡처 간격
  litLevel: 12, // 이 밝기(0~255) 넘는 점을 별로 셈
  pointOver: 6, // … 그리고 둘레 9×9 평균보다 이만큼 밝은 점만(넓은 빛 빼기)
  region: { x0: 0.12, x1: 0.88, y0: 0.2, y1: 0.82 }, // 헬멧 창 안(둥근 테두리·위 글자·아래 단추 뺌)
  grid: [4, 3],
  flickerFrac: 0.15, // 이만큼 넘는 오르내림만 셈(그 멈춘 구간 자기 신호 폭 대비)
  flickerMax: 1, // 멈춘 구간 방향 바뀜 허용 횟수 — 검토 2/2: 2면 '뜸 → 사라짐 → 다시 뜸'(바뀜 2번, 이슈 증상)이 통과해 1로
  suddenSec: 0.5,
  suddenFrac: 0.2, // 0.5초 안 오름 한계(사진 신호 폭 대비)
  minRange: 1, // 사진 신호 폭(‰)이 이보다 작으면 사진이 안 보인 것(그 칸·대본은 깜빡임·갑자기 셈 안 함)
  edgeMinPhoto: 2, // 칸들 기준(위 사분위)이 이 ‰ 넘는 구간만 경계선을 잼
  cellFloorFrac: 0.25, // 칸 기준값 하한 = 칸들 90 % 값의 위 사분위 × 이것(계속 빈 칸도 셈)
  seenLevel: 0.5, // 판정 못 함 검사: 앱 사진 보이기가 이 이상인 장이 있어야 '사진이 보인 구간'
  shownLevel: 0.95,
  lateReady: 0.5, // 숨김 늦음(상태값): 덮인 몫이 이보다 작은데 사진이 다 보이면(앱 hideWaitMin과 같은 값) // 경계선은 앱 사진 보이기가 이 이상인 장만(떠오르는 중은 별 밝기 문턱 때문에 칸마다 빠르기가 다름)
  hideAfterSec: 3, // 멈춘 채 숨음(상태값, 검토 2/2): 멈춘 구간에서 사진이 이만큼 다 보인 뒤 옅어지기 시작하면 셈(줄인 직후 옅어짐은 빼려고)
  partOn: 0.6, partOff: 0.15, // 일부만 덮임: 어느 칸은 60 % 넘게, 다른 칸은 15 % 아래
  partFrames: 3, // 이만큼 이어지면 실패(0.6초)
};

// ── 그림 분석(순수, 저장된 PNG에도 씀) ──
/**
 * 헬멧 창 가운데의 별 점 지도(0/1)를 작은 칸(가로 96)으로 평균한 밀도 지도. 별 점 = 밝기 > litLevel이고 둘레 9×9 평균보다
 * pointOver 넘게 밝은 점(헬멧 테두리·땅 빛처럼 넓게 고른 빛은 빼고 점 같은 빛만)
 */
function densityMap(png, J = JUDGE) {
  const { width: w, height: h, data } = png;
  const X0 = Math.floor(w * J.region.x0), X1 = Math.floor(w * J.region.x1), Y0 = Math.floor(h * J.region.y0), Y1 = Math.floor(h * J.region.y1);
  const W = 96, H = Math.round(((Y1 - Y0) / (X1 - X0)) * W);
  const d = new Float32Array(W * H), n = new Float32Array(W * H);
  const g = new Float64Array(w * h);
  for (let i = 0; i < w * h; i++) g[i] = 0.2126 * data[i * 4] + 0.7152 * data[i * 4 + 1] + 0.0722 * data[i * 4 + 2];
  const S = new Float64Array((w + 1) * (h + 1)); // 적분 그림(둘레 평균)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) S[(y + 1) * (w + 1) + x + 1] = g[y * w + x] + S[y * (w + 1) + x + 1] + S[(y + 1) * (w + 1) + x] - S[y * (w + 1) + x];
  const R = 4;
  const localMean = (x, y) => {
    const xa = Math.max(0, x - R), xb = Math.min(w, x + R + 1), ya = Math.max(0, y - R), yb = Math.min(h, y + R + 1);
    return (S[yb * (w + 1) + xb] - S[ya * (w + 1) + xb] - S[yb * (w + 1) + xa] + S[ya * (w + 1) + xa]) / ((xb - xa) * (yb - ya));
  };
  let lit = 0, all = 0;
  for (let y = Y0; y < Y1; y++) for (let x = X0; x < X1; x++) {
    const v = g[y * w + x];
    const lm = localMean(x, y);
    const on = v > J.litLevel && v > lm + J.pointOver ? (v - lm) / 10 : 0; // 점 빛의 밝기(둘레보다 밝은 만큼) — 사진 불투명도에 비례
    const c = Math.min(H - 1, Math.floor(((y - Y0) / (Y1 - Y0)) * H)) * W + Math.min(W - 1, Math.floor(((x - X0) / (X1 - X0)) * W));
    d[c] += on; n[c] += 1; lit += on; all += 1;
  }
  for (let i = 0; i < d.length; i++) d[i] = n[i] ? d[i] / n[i] : 0;
  return { W, H, d, photo: (lit / all) * 1000 };
}
function cellSignals({ W, H, d }, [gx, gy] = JUDGE.grid) {
  const out = [];
  for (let cy = 0; cy < gy; cy++) for (let cx = 0; cx < gx; cx++) {
    let s = 0, n = 0;
    for (let y = Math.floor((cy * H) / gy); y < Math.floor(((cy + 1) * H) / gy); y++) for (let x = Math.floor((cx * W) / gx); x < Math.floor(((cx + 1) * W) / gx); x++) { s += d[y * W + x]; n += 1; }
    out.push(+((s / n) * 1000).toFixed(2));
  }
  return out;
}
/**
 * 곧은 경계선 점수: 밀도 지도(3×3 흐림)에서 각 2°·간격 1칸 직선마다 선 양쪽(2칸 떨어진 곳) 밀도 차를 더함 —
 * 별·잡음은 부호가 섞여 상쇄되고, 한쪽만 사진(타일 경계)이면 한 부호로 쌓임. 짧은 변 30 % 넘게 걸친 선만.
 * 점수 = |부호 있는 합| / 짧은 변 × 1000(밀도 ‰ 단위). 반환 { score, angleDeg }
 */
function edgeScore({ W, H, d }) {
  const m = new Float32Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    let s = 0, n = 0;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && xx >= 0 && yy < H && xx < W) { s += d[yy * W + xx]; n += 1; } }
    m[y * W + x] = s / n;
  }
  let best = { score: 0, angleDeg: 0 };
  const D = 2, diag = Math.hypot(W, H), short = Math.min(W, H);
  for (let a = 0; a < 180; a += 2) {
    const th = (a * Math.PI) / 180, nx = Math.cos(th), ny = Math.sin(th);
    for (let rho = -diag / 2; rho <= diag / 2; rho += 1) {
      let sum = 0, len = 0;
      for (let t = -diag / 2; t <= diag / 2; t += 1) {
        const x = rho * nx - t * ny + W / 2, y = rho * ny + t * nx + H / 2;
        const x1 = Math.round(x + D * nx), y1 = Math.round(y + D * ny), x2 = Math.round(x - D * nx), y2 = Math.round(y - D * ny);
        if (x1 < 0 || x2 < 0 || y1 < 0 || y2 < 0 || x1 >= W || x2 >= W || y1 >= H || y2 >= H) continue;
        sum += m[y1 * W + x1] - m[y2 * W + x2];
        len += 1;
      }
      if (len < short * 0.3) continue;
      const sc = (Math.abs(sum) / short) * 1000;
      if (sc > best.score) best = { score: +sc.toFixed(2), angleDeg: a };
    }
  }
  return best;
}
export function analyzePng(buf) {
  const dm = densityMap(PNG.sync.read(buf));
  return { photo: +dm.photo.toFixed(2), cells: cellSignals(dm), edge: edgeScore(dm) };
}

/**
 * 방향 바뀜 셈(이력: 마지막 극값에서 thr 넘게 반대로 가야 바뀜으로 셈). 첫 방향(처음 값에서 thr 넘게 간 쪽)은 세지 않음.
 * 검토 2/2에서 찾음: 예전 식은 방향이 정해지기 전에 극값이 매 장 따라 움직여(오를 때·내릴 때 모두 극값 = 지금 값) 늘 0을 냄
 */
export function reversals(xs, thr) {
  let dir = 0, hi = xs[0], lo = xs[0], ext = xs[0], n = 0;
  for (const x of xs) {
    if (dir === 0) {
      hi = Math.max(hi, x); lo = Math.min(lo, x);
      if (x < hi - thr) { dir = -1; ext = x; } else if (x > lo + thr) { dir = 1; ext = x; }
    } else if (dir > 0) {
      if (x > ext) ext = x; else if (x < ext - thr) { n += 1; dir = -1; ext = x; }
    } else if (x < ext) ext = x; else if (x > ext + thr) { n += 1; dir = 1; ext = x; }
  }
  return n;
}
const stillSegments = (frames) => {
  const segs = [];
  let seg = [];
  for (const f of frames) { if (f.still) seg.push(f); else if (seg.length) { segs.push(seg); seg = []; } }
  if (seg.length) segs.push(seg);
  return segs;
};

/** 대본 하나의 판정. frames = [{ t, still, photo, cells, edge }] */
export function judgeRun(frames, J = JUDGE) {
  const range = (xs) => Math.max(...xs) - Math.min(...xs);
  const pr = range(frames.map((f) => f.photo));
  // 사진이 보였나: 그림 신호 폭 + (상태값이 있으면) 앱 사진 보이기가 seenLevel 넘은 장이 있음 — 당기는 동안 그린 별 밀도가 바뀌어도 신호 폭이 생기므로
  const hasState = frames.some((f) => f.hips?.photo != null);
  const seenIn = (fs) => (hasState ? fs.some((f) => (f.hips?.photo ?? 0) >= J.seenLevel) : range(fs.map((f) => f.photo)) >= J.minRange);
  const photoSeen = pr >= J.minRange && seenIn(frames);
  const segs = stillSegments(frames);
  // 깜빡임: 멈춘 구간마다 전체 사진 신호의 오르내림. 검토 2/2: 칸마다는 셈에서 뺌 — 오르내림 셈을 고치고 보니 앱 상태가 그대로인
  // 장(사진 다 뜸·다 덮임)에서도 칸 신호가 1.4~6.2 ‰ 흔들림(하늘이 흐르며 별이 칸을 드나듦, 전체 신호는 0.35 ‰) → 칸은 경계선 판정에만
  let flicker = 0, flickerWhere = null;
  const series = [['전체', (f) => f.photo]];
  for (const [name, get] of series) {
    for (const seg of segs) {
      if (seg.length < 4) continue;
      const r = range(seg.map(get)); // 검토 2/2: 그 멈춘 구간 자기 신호 폭(움직이는 장 빼고)
      if (r < J.minRange) continue;
      const n = reversals(seg.map(get), r * J.flickerFrac);
      if (n > flicker) { flicker = n; flickerWhere = `${name} ${seg[0].t}~${seg.at(-1).t}초`; }
    }
  }
  // 갑자기: 멈춘 구간 안 0.5초 오름
  let jump = 0, jumpAt = null;
  for (const seg of segs) {
    const xs = seg.map((f) => f.photo), hi = Math.max(...xs), lo = Math.min(...xs);
    const sr = hi - lo; // 그 멈춘 구간의 사진 신호 폭(사진이 없다 → 다 뜬 만큼)
    if (sr < J.minRange || lo > hi * 0.3) continue; // 그 구간 안에서 사진이 떠오른 때만(이미 떠 있던 사진의 흔들림은 '깜빡임'에서 봄)
    for (let i = 0; i < seg.length; i++) for (let j = i + 1; j < seg.length && seg[j].t - seg[i].t <= J.suddenSec + 0.05; j++) {
      const d = (seg[j].photo - seg[i].photo) / sr;
      if (d > jump) { jump = d; jumpAt = seg[i].t; }
    }
  }
  // 경계선: 멈춘 구간마다 칸별 90 % 값(그 칸이 다 덮였을 때쯤) 대비 몫 → 일부만 덮인 장이 이어지는지
  let partRun = 0, partAt = null;
  const p90 = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length * 0.9)];
  for (const seg of segs) {
    const own = seg[0].cells.map((_, k) => p90(seg.map((f) => f.cells[k])));
    const q75 = [...own].sort((a, b) => a - b)[Math.floor(own.length * 0.75)];
    if (q75 < J.edgeMinPhoto) continue; // 이 구간에 사진이 거의 없음
    const ref = own.map((r) => Math.max(r, q75 * J.cellFloorFrac)); // 계속 빈 칸은 다른 칸 기준으로(빠지지 않게)
    let run = 0;
    const top = p90(seg.map((f) => f.photo));
    for (const f of seg) {
      const full = f.hips?.photo != null ? f.hips.photo >= J.shownLevel : f.photo >= top * 0.8;
      if (!full) { run = 0; continue; } // 사진이 다 뜬 장만
      const cov = f.cells.map((c, k) => c / ref[k]);
      const part = Math.max(...cov) >= J.partOn && Math.min(...cov) <= J.partOff;
      run = part ? run + 1 : 0;
      if (run > partRun) { partRun = run; partAt = f.t; }
    }
  }
  // 숨김 늦음(상태값 보조, 검토 1/2): 멈춘 구간에서 원하는 타일이 거의 안 덮였는데(ready < lateReady) 사진이 다 보이는 장이 이어짐 —
  // 크게 줄인 뒤 옛 좁은 단계 타일만 남는 #390 '가운데 네모' 상태. 캐시된 타일이 둘레를 덮으면 그림으로는 잘 안 보여 상태값으로 봄
  let lateRun = 0, lateAt = null;
  for (const seg of segs) {
    let run = 0;
    for (const f of seg) {
      run = f.hips && f.hips.photo >= J.shownLevel && f.hips.ready < J.lateReady ? run + 1 : 0;
      if (run > lateRun) { lateRun = run; lateAt = f.t; }
    }
  }
  // 멈춘 채 숨음(상태값, 검토 2/2): 멈춘 구간에서 사진이 hideAfterSec 넘게 다 보인 뒤 옅어지기 시작한 횟수와, 그 직전 3초 안에
  // 단계가 내려갔는지(멈춘 채 하늘이 돌아 타일 40 → 41장으로 넘어 넓은 단계로 바뀐 경우 — 이슈 증상 '멈춘 채 사라졌다 다시 뜸')
  let stillHides = 0, dropHides = 0, orderDrops = 0;
  const hideAt = [];
  for (const seg of segs) {
    let upSince = null, prevOrder = null, lastDrop = -1e9, hidden = false;
    for (const f of seg) {
      const h = f.hips;
      if (!h) continue;
      if (prevOrder != null && h.order < prevOrder && h.order > 0) { orderDrops += 1; lastDrop = f.t; }
      prevOrder = h.order;
      if (h.photo >= J.shownLevel) { upSince ??= f.t; hidden = false; continue; }
      if (!hidden && upSince != null && f.t - upSince >= J.hideAfterSec) {
        stillHides += 1; hideAt.push(f.t);
        if (f.t - lastDrop <= 3) dropHides += 1;
        hidden = true;
      }
      upSince = null;
    }
  }
  // 참고: 곧은 선 점수 ÷ 사진 신호(사진이 보이는 멈춘 장)
  let edgeTop = null;
  for (const seg of segs) for (const f of seg) {
    if (f.photo < J.edgeMinPhoto) continue;
    const ratio = f.edge.score / f.photo;
    if (!edgeTop || ratio > edgeTop.ratio) edgeTop = { ratio: +ratio.toFixed(3), t: f.t, angleDeg: f.edge.angleDeg };
  }
  // 검토 1/2: 판정할 멈춘 구간(need)에서 사진이 안 보이면 판정 못 함(예전: 사진이 안 뜬 대본도 통과)
  const blind = [];
  for (const seg of segs) if (seg.some((f) => f.need) && !seenIn(seg)) blind.push(`${seg[0].t}~${seg.at(-1).t}초`);
  const fails = [];
  const lvMax = hasState ? Math.max(...frames.map((f) => f.hips?.photo ?? 0)) : null;
  if (!photoSeen) fails.push(`판정 못 함: 대본 내내 사진이 안 보임(그림 신호 폭 ${pr.toFixed(2)} ‰${hasState ? `, 앱 사진 보이기 최대 ${lvMax}` : ''})`);
  else if (blind.length) fails.push(`판정 못 함: 판정할 멈춘 구간에 사진이 안 보임(${blind.join(', ')})`);
  if (flicker > J.flickerMax) fails.push(`깜빡임: 멈춘 구간 오르내림 ${flicker}번(> ${J.flickerMax}, ${flickerWhere})`);
  if (jump > J.suddenFrac) fails.push(`갑자기 나타남: ${J.suddenSec}초 안 ${(jump * 100).toFixed(0)} % 오름(> ${J.suddenFrac * 100} %, ${jumpAt}초)`);
  if (lateRun >= J.partFrames) fails.push(`숨김 늦음(상태값): 덮인 몫 < ${J.lateReady}인데 사진이 다 보인 장 ${lateRun}장 이어짐(≥ ${J.partFrames}, ${lateAt}초까지)`);
  if (stillHides > 0) fails.push(`멈춘 채 숨음(상태값): ${stillHides}번(그중 단계 내림 3초 안 ${dropHides}번, ${hideAt.join('·')}초)`);
  if (partRun >= J.partFrames) fails.push(`경계선: 사진이 화면 일부만 덮은 장 ${partRun}장 이어짐(≥ ${J.partFrames}, ${partAt}초까지)`);
  return {
    photoSeen, photoRange: +pr.toFixed(2), flicker, flickerWhere, jumpPct: +(jump * 100).toFixed(1), jumpAt,
    partRun, partAt, lateRun, stillHides, dropHides, orderDrops, edgeRatio: edgeTop?.ratio ?? null, edgeAt: edgeTop?.t ?? null, fails,
  };
}

// ── 캡처 ──
async function capture(base, outDir, target, windowMode, hips = true, preset = '') {
  mkdirSync(outDir, { recursive: true });
  const headless = windowMode === 'headless';
  const browser = await chromium.launch({
    channel: 'chrome', headless,
    args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--autoplay-policy=user-gesture-required', '--window-position=0,0', '--window-size=1536,860'],
  });
  const VIEW = { width: 1536, height: 730 }; // 이 PC 화면(1536×864 논리 픽셀)에서 브라우저 창 안쪽쯤
  const DSF = Number(process.env.DSF || 1.25); // 이 PC 픽셀 비율(1920×1080 화면을 125 %로) — 그리는 판 크기가 같아야 타일 단계가 같음
  const all = { base, target, window: windowMode, hips, preset: preset || '(저장값·처음이면 b)', dsf: DSF, runs: {} };
  const url = `${base}${base.includes('?') ? '&' : '?'}${hips ? 'hips=1' : 'nohips=1'}${preset ? `&preset=${preset}` : ''}`;
  let mirrorReq = 0;

  async function scenario(name, body) {
    const ctx = await browser.newContext({ viewport: VIEW, deviceScaleFactor: DSF }); // 대본마다 캐시 비움
    const page = await ctx.newPage();
    page.on('request', (q) => { if (MIRROR.test(new URL(q.url()).host)) mirrorReq += 1; });
    const cdp = await ctx.newCDPSession(page);
    const stats = () => page.evaluate(() => { const s = window.__dalmeong.stats(); return { fov: s.fov, yaw: s.yawDeg, pitch: s.pitchDeg, hips: s.hips && { order: s.hips.order, want: s.hips.want, wantFull: s.hips.wantFull, photo: s.hips.photo, ready: s.hips.ready, zoomFade: s.hips.zoomFade, shown: s.hips.shown, loading: s.hips.loading, requests: s.hips.requests } }; });
    const settled = async () => {
      let prev = (await stats()).fov, calm = 0;
      for (let i = 0; i < 40 && calm < 2; i++) { await sleep(300); const f = (await stats()).fov; calm = Math.abs(f - prev) <= prev * 0.003 ? calm + 1 : 0; prev = f; }
      return prev;
    };
    const aim = (px) => page.evaluate(([k, p]) => window.__dalmeong.aim(k, p), [target, px]);
    let baseFov = 36;
    const zoomTo = async (zoom) => {
      const fovDeg = baseFov / zoom;
      if (!(await aim(8000))) throw new Error(`대상 ${target}을 겨눌 수 없음`);
      let step = 120, dir = 0;
      for (let i = 0; i < 30; i++) {
        const f = await settled();
        if (Math.abs(f / fovDeg - 1) <= 0.04) return f;
        const want = f < fovDeg ? -1 : 1;
        if (dir && want !== dir) step = Math.max(4, step / 2);
        dir = want;
        await aim(want * step);
      }
      throw new Error(`×${zoom}로 못 맞춤`);
    };
    // 0.2초 간격 캡처: 화면 스트림(Page.startScreencast, 새 그림이 나올 때마다) 중 0.2초마다 한 장 + 같은 시각 상태값(페이지 안 0.1초 기록)
    // (Page.captureScreenshot은 실제 창에서 장당 약 0.4초라 간격을 못 맞춤)
    const frames = [];
    let t0 = 0, stillNow = true, needNow = false, idx = 0, rec = false, lastKept = -1e9;
    const pending = [];
    cdp.on('Page.screencastFrame', async ({ data, metadata, sessionId }) => {
      cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
      if (!rec) return;
      const ms = metadata.timestamp * 1000;
      if (ms - lastKept < JUDGE.shotGapMs - 15) return;
      lastKept = ms;
      const file = `${name}-${String(idx++).padStart(3, '0')}.png`;
      writeFileSync(`${outDir}/${file}`, Buffer.from(data, 'base64'));
      pending.push({ ms, file, still: stillNow, need: stillNow && needNow });
    });
    await page.addInitScript(() => {
      window.__rec396 = [];
      setInterval(() => { const s = window.__dalmeong?.stats?.(); if (!s) return; window.__rec396.push({ ms: Date.now(), fov: s.fov, hips: s.hips && { order: s.hips.order, want: s.hips.want, wantFull: s.hips.wantFull, photo: s.hips.photo, ready: s.hips.ready, zoomFade: s.hips.zoomFade, shown: s.hips.shown, hold: s.hips.hold } }); if (window.__rec396.length > 4000) window.__rec396.splice(0, 1000); }, 100);
    });
    const record = async (sec) => { rec = true; await sleep(sec * 1000); rec = false; };
    const finishFrames = async () => {
      const log = await page.evaluate(() => window.__rec396).catch(() => []);
      for (const f of pending) {
        let near = log[0];
        for (const l of log) if (Math.abs(l.ms - f.ms) < Math.abs(near.ms - f.ms)) near = l;
        frames.push({ t: +((f.ms - t0) / 1000).toFixed(2), file: f.file, still: f.still, need: !!f.need, zoom: near ? +(baseFov / near.fov).toFixed(1) : null, hips: near?.hips ?? null });
      }
    };
    let note = {};
    try {
      await page.goto(url, { waitUntil: 'load', timeout: 120000 });
      await page.waitForSelector('#enter', { state: 'visible', timeout: 60000 });
      await page.click('#enter');
      await page.waitForFunction(() => { const s = window.__dalmeong?.stats(); return s && s.milkyWay.face >= 1024 && !s.quality.swapping.sky; }, null, { timeout: 60000, polling: 500 });
      await sleep(2500);
      await page.addStyleTag({ content: 'body > :not(canvas) { visibility: hidden !important; }' }); // 글자·단추·표시 숨김
      baseFov = await settled();
      await cdp.send('Page.startScreencast', { format: 'png', maxWidth: VIEW.width / 2, maxHeight: VIEW.height / 2, everyNthFrame: 1 });
      note = await body({ page, zoomTo, settled, stats, record, aim, setStill: (v, need = false) => { stillNow = v; needNow = v && need; }, startClock: () => { t0 = Date.now(); }, baseFov: () => baseFov });
      await cdp.send('Page.stopScreencast').catch(() => {});
      await finishFrames();
    } catch (e) {
      note = { error: String(e?.message || e) };
    } finally {
      await ctx.close();
    }
    all.runs[name] = { frames, note };
    writeFileSync(`${outDir}/capture.json`, JSON.stringify(all, null, 2));
  }

  const wheelSteps = async (page, total, n, gapMs) => {
    await page.mouse.move(VIEW.width / 2, VIEW.height / 2);
    for (let i = 0; i < n; i++) { await page.mouse.wheel(0, total / n); await sleep(gapMs); }
  };
  const only = (process.env.ONLY || '').split(',').filter(Boolean);
  const run = (name, body) => (only.length && !only.includes(name[0]) ? Promise.resolve() : scenario(name, body));
  try {
    // ① ×6에서 멈춤: 넓게 본 채 겨눈 뒤 사람처럼 휠을 한 칸씩(0.15초 간격) 4 → 5단계 경계를 막 넘은 배율까지(경계 ×1.00~1.03),
    //   그 자리에서 사진이 뜰 때까지(앱 사진 보이기 1, 최대 90초) + 10초. 경계는 hipsOrder 규칙(타일 한 픽셀 ≤ 화면 한 픽셀)으로 계산
    await run('a-x6-hold', async ({ page, aim, stats, record, setStill, startClock, baseFov }) => {
      await aim(0);
      await sleep(1500);
      const screenPx = await page.evaluate(() => Math.floor(window.innerHeight * window.__dalmeong.stats().quality.dpr));
      const tileDeg0 = Math.sqrt((4 * Math.PI) / 12) * (180 / Math.PI);
      const zEdge = baseFov() / ((tileDeg0 * screenPx) / (512 * 16)); // 이 배율 넘으면 5단계가 필요
      startClock(); setStill(false);
      let on = true;
      const rolling = (async () => { while (on) await record(1); })();
      await page.mouse.move(VIEW.width / 2, VIEW.height / 2);
      let z = 0;
      for (let i = 0; i < 160; i++) {
        z = baseFov() / (await stats()).fov;
        if (z >= zEdge * 1.003) break;
        await page.mouse.wheel(0, z < zEdge * 0.75 ? -100 : z < zEdge * 0.95 ? -20 : -5); await sleep(150); // 가까워지면 잘게(지나치지 않게)
      }
      await sleep(600); // 시야가 따라가 멈출 때까지
      const at = await stats();
      z = baseFov() / at.fov;
      setStill(true, true);
      const t = Date.now();
      let upAt = null;
      while (Date.now() - t < 90000) { const s = await stats(); if (s.hips?.photo >= 1) { upAt = (Date.now() - t) / 1000; break; } await sleep(500); }
      if (upAt !== null) await sleep(10000);
      on = false;
      await rolling;
      return { zEdge: +zEdge.toFixed(2), zoom: +z.toFixed(2), overEdge: +(z / zEdge).toFixed(3), screenPx, order: at.hips?.order, want: at.hips?.want, photoUpSec: upAt };
    });
    // ⑤ 검토 2/2: ①의 경계에서 휠을 한 칸씩 더 당겨 5단계(타일 ≤ 40장)가 된 첫 배율에서 멈춤 → 사진이 뜰 때까지(최대 90초) + 60초
    await run('e-flow-hold', async ({ page, aim, stats, record, setStill, startClock, baseFov }) => {
      await aim(0);
      await sleep(1500);
      const screenPx = await page.evaluate(() => Math.floor(window.innerHeight * window.__dalmeong.stats().quality.dpr));
      const tileDeg0 = Math.sqrt((4 * Math.PI) / 12) * (180 / Math.PI);
      const zEdge = baseFov() / ((tileDeg0 * screenPx) / (512 * 16));
      startClock(); setStill(false);
      let on = true;
      const rolling = (async () => { while (on) await record(1); })();
      await page.mouse.move(VIEW.width / 2, VIEW.height / 2);
      let z = 0, s = null;
      for (let i = 0; i < 200; i++) {
        s = await stats();
        z = baseFov() / s.fov;
        if (z >= zEdge * 1.003 && s.hips?.order === 5) break;
        await page.mouse.wheel(0, z < zEdge * 0.75 ? -100 : z < zEdge * 0.95 ? -20 : -5); await sleep(z >= zEdge ? 400 : 150);
      }
      await sleep(600);
      const at = await stats();
      setStill(true, true);
      const t = Date.now();
      let upAt = null;
      while (Date.now() - t < 90000) { const q = await stats(); if (q.hips?.photo >= 1) { upAt = (Date.now() - t) / 1000; break; } await sleep(500); }
      if (upAt !== null) await sleep(60000);
      on = false;
      await rolling;
      return { zEdge: +zEdge.toFixed(2), zoom: +(baseFov() / at.fov).toFixed(2), overEdge: +(baseFov() / at.fov / zEdge).toFixed(3), screenPx, order: at.hips?.order, want: at.hips?.want, photoUpSec: upAt };
    });
    // ② ×12에서 사진이 뜬 뒤 줄이기 — 검토 1/2: 넓은 단계로 바뀌게 ×4.5쯤까지(휠 800, 사람처럼 네 번 나눠. 예전 300은 ×8.2로 같은 단계에 머물러
    //   #390 '가운데 네모'(좁은 단계 타일만 남음) 구간을 만들지 못함)
    await run('b-x12-out', async ({ page, zoomTo, record, setStill, startClock, stats }) => {
      await zoomTo(12);
      for (let i = 0; i < 120; i++) { const s = await stats(); if (s.hips?.photo >= 1) break; await sleep(500); } // 사진이 다 뜰 때까지(최대 60초)
      startClock(); setStill(true);
      await record(1);
      setStill(false);
      const out = (async () => { await wheelSteps(page, 800, 4, 120); })(); // 줄이기
      await record(0.5);
      await out;
      setStill(true, true); // 검토 1/2: 휠을 놓은 직후부터 판정(예전에는 1.2초를 움직임으로 빼서 가운데 네모 구간을 안 잼)
      await record(11);
      return {};
    });
    // ③ ×50에서 사진이 뜬 뒤 ×400까지 당기기(3초에 걸쳐)
    await run('c-x50-x400', async ({ page, zoomTo, record, setStill, startClock, stats }) => {
      await zoomTo(50);
      for (let i = 0; i < 120; i++) { const s = await stats(); if (s.hips?.photo >= 1) break; await sleep(500); } // 사진이 다 뜰 때까지(최대 60초)
      startClock(); setStill(true);
      await record(1);
      setStill(false);
      const t = performance.now();
      const pull = (async () => { await wheelSteps(page, -1400, 14, 200); })();
      await record(4.5);
      await pull;
      setStill(true);
      await record(5);
      return { pullMs: Math.round(performance.now() - t) };
    });
    // ④ 돌리면서 당기기: ×8에서 사진이 뜬 뒤 왼쪽 끌기로 돌리며 휠로 ×30 쪽, 놓고 멈춤
    await run('d-rotate-pull', async ({ page, zoomTo, record, setStill, startClock, stats }) => {
      await zoomTo(8);
      for (let i = 0; i < 120; i++) { const s = await stats(); if (s.hips?.photo >= 1) break; await sleep(500); } // 사진이 다 뜰 때까지(최대 60초)
      startClock(); setStill(true);
      await record(1);
      setStill(false);
      const cx = VIEW.width / 2, cy = VIEW.height / 2;
      await page.mouse.move(cx, cy);
      await page.mouse.down();
      const act = (async () => {
        for (let i = 0; i < 20; i++) { await page.mouse.move(cx + i * 12, cy + i * 2, { steps: 3 }); if (i % 2 === 0) await page.mouse.wheel(0, -60); await sleep(150); }
        await page.mouse.up();
      })();
      await record(3.5);
      await act;
      await record(0.8);
      setStill(true, true);
      await record(10);
      return {};
    });
  } finally {
    await browser.close();
  }
  all.mirrorRequests = mirrorReq;
  writeFileSync(`${outDir}/capture.json`, JSON.stringify(all, null, 2));
  return all;
}

function judgeDir(outDir) {
  const all = JSON.parse(readFileSync(`${outDir}/capture.json`, 'utf8'));
  const report = { base: all.base, window: all.window, runs: {}, fails: [] };
  for (const [name, run] of Object.entries(all.runs)) {
    if (run.note?.error) report.fails.push(`[${name}] 대본 실패: ${run.note.error}`);
    if (run.note && 'photoUpSec' in run.note && run.note.photoUpSec === null) report.fails.push(`[${name}] 판정 못 함: 멈춘 뒤 90초 안에 사진이 다 뜨지 않음(앱 상태값)`);
    const frames = run.frames.filter((f) => existsSync(`${outDir}/${f.file}`)).map((f) => ({ ...f, ...analyzePng(readFileSync(`${outDir}/${f.file}`)) }));
    if (!frames.length) { report.fails.push(`[${name}] 캡처 없음`); continue; }
    const gaps = frames.slice(1).map((f, i) => f.t - frames[i].t);
    const r = judgeRun(frames);
    r.frames = frames.length;
    r.gapMs = Math.round((gaps.reduce((a, b) => a + b, 0) / Math.max(1, gaps.length)) * 1000);
    r.series = frames.map((f) => `${f.t}s ×${f.zoom} 사진 ${f.photo} 칸 ${f.cells.join(",")} 경계 ${f.edge.score}${f.still ? '' : ' (움직임)'} photo ${f.hips?.photo ?? '-'} order ${f.hips?.order ?? '-'} ready ${f.hips?.ready ?? '-'}`);
    r.note = run.note;
    report.runs[name] = r;
    for (const m of r.fails) report.fails.push(`[${name}] ${m}`);
  }
  writeFileSync(`${outDir}/judge.json`, JSON.stringify(report, null, 2));
  return report;
}

const [cmd, ...rest] = process.argv.slice(2);
if (cmd === 'capture' || cmd === 'off') {
  const [base = 'http://localhost:4173/', outDir = './hips-flicker', target = 'yp:30,55', windowMode = 'headed', preset = ''] = rest;
  const all = await capture(base, outDir, target, cmd === 'off' ? 'headless' : windowMode, cmd !== 'off', preset);
  if (cmd === 'off') {
    console.log(JSON.stringify({ mirrorRequests: all.mirrorRequests }));
    if (all.mirrorRequests !== 0) { console.error(`?hips 없이 거울 요청 ${all.mirrorRequests}회(0회여야 함)`); process.exit(1); }
    console.log('통과: ?hips 없이 거울 요청 0회');
    process.exit(0);
  }
}
if (cmd === 'capture' || cmd === 'judge') {
  const outDir = cmd === 'judge' ? rest[0] : (rest[1] ?? './hips-flicker');
  const rep = judgeDir(outDir);
  for (const [name, r] of Object.entries(rep.runs)) console.log(`${name}: 사진 ${r.photoSeen ? '보임' : '없음'} · 신호 폭 ${r.photoRange} ‰ · 오르내림 ${r.flicker} · 0.5초 오름 ${r.jumpPct} % · 일부만 덮임 ${r.partRun}장 · 숨김 늦음 ${r.lateRun}장 · 멈춘 채 숨음 ${r.stillHides}번(단계 내림 뒤 ${r.dropHides}, 멈춘 채 단계 내림 ${r.orderDrops}) · 곧은 선 비(참고) ${r.edgeRatio} · ${r.frames}장 평균 ${r.gapMs} ms${r.note?.zEdge ? ` · 멈춘 배율 ×${r.note.zoom}(경계 ×${r.note.zEdge}의 ${r.note.overEdge}배, ${r.note.order}단계 ${r.note.want}장, 다 뜸 ${r.note.photoUpSec ?? '없음'}초)` : ''}`);
  if (rep.fails.length) { console.error(`실패 ${rep.fails.length}건:\n- ${rep.fails.join('\n- ')}`); process.exit(1); }
  console.log('통과: 깜빡임·곧은 경계선·갑자기 나타남 없음');
}
if (!['capture', 'judge', 'off'].includes(cmd)) { console.error('사용: node hips-flicker.mjs capture|judge|off …'); process.exit(2); }
