// 돔 안 리틀 웨스트 크레이터(#201, 사람 결정 11/21 15:30): 돔 바깥 실제 지형 자료에서 자른 크레이터 모양(crater-data.js)을
// 돔 안 빈 곳에 실제 크기로 옮겨 놓는다. 모양(높이)은 실제 자료, 놓은 자리는 연출. 순수 계산(땅 메시·걷기가 함께 씀, land-height.js).
// 방향은 돔 바깥 실제 지형과 같게 돌림(moon-terrain-geo.js terrainToWorld: 장면 x = −북쪽, z = −동쪽) → 사진에 구워진 그늘 쪽과 어긋나지 않음.
import { CRATER_PATCH } from './crater-data.js';

/**
 * 놓는 자리 [연출]: 관측자 뒤 왼쪽 빈 땅. 반지름 fadeOuter 안이 시작 자리(언덕 꼭대기 x −8~8, z 0)·앉을 자리·바다를 피하고
 * 걷는 범위(±48, walk-area.js)·room 계약(±50) 안에 들어감(테스트로 확인).
 * scale 1 = 실제 크기(사람: 실제 크기로 먼저, 비좁으면 줄이고 출처에 '크기는 연출').
 * fadeInner~fadeOuter(m, 실제 크기 기준): 이 고리에서 크레이터 높이를 0으로 부드럽게 줄여 돔 땅에 이음새 없이 붙임
 */
export const CRATER = { x: -22, z: 22, scale: 1, fadeInner: 18, fadeOuter: 23 };

const smoothstep = (x, a, b) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Catmull-Rom 한 축: p0~p3, t 0~1(p1 → p2). 칸 경계에서도 기울기가 이어짐 */
const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));

/**
 * 조각에서 (동쪽 m, 북쪽 m)의 높이(m). 칸 중심에서는 자료 값 그대로, 사이는 Catmull-Rom(bicubic) — bilinear는 칸 경계가
 * 꺾여(주름) 부츠 밑면이 오목한 주름 위에서 땅에 묻혔다(land-height.test.js 1 cm 계약). 조각 밖은 0, 가장자리 칸은 늘려 씀
 */
export function patchHeight(u, v, patch = CRATER_PATCH) {
  const { step, half, cm } = patch;
  const n = 2 * half + 1;
  const fi = u / step + half; // 열(서→동)
  const fj = half - v / step; // 행(북→남)
  if (fi < 0 || fj < 0 || fi > n - 1 || fj > n - 1) return 0;
  const i0 = Math.min(n - 2, Math.floor(fi)), j0 = Math.min(n - 2, Math.floor(fj));
  const a = fi - i0, b = fj - j0;
  const c = (k) => Math.min(n - 1, Math.max(0, k));
  const at = (i, j) => cm[c(j) * n + c(i)] / 100;
  const row = (j) => cr(at(i0 - 1, j), at(i0, j), at(i0 + 1, j), at(i0 + 2, j), a);
  return cr(row(j0 - 1), row(j0), row(j0 + 1), row(j0 + 2), b);
}

/** 장면 (x, z)에서 돔 땅에 더할 크레이터 높이(m). 가운데에서 fadeOuter·scale보다 멀면 0 */
export function craterHeight(x, z, c = CRATER, patch = CRATER_PATCH) {
  const dx = (x - c.x) / c.scale;
  const dz = (z - c.z) / c.scale;
  const r = Math.hypot(dx, dz);
  if (r >= c.fadeOuter) return 0;
  const w = 1 - smoothstep(r, c.fadeInner, c.fadeOuter);
  return patchHeight(-dz, -dx, patch) * w * c.scale; // 장면 x = −북쪽, z = −동쪽(돔 바깥 지형과 같은 돌림)
}
