// 돔 바깥 실제 달 지형(#42)의 배치·높이 계산: three.js와 무관한 순수 함수 (계약 테스트 대상).
// 자료: LROC NAC DTM "APOLLO11"(2 m → 4 m 격자) + 정사영상(0.5 m), scripts/terrain_a11.py가 만든 web/public/terrain/.
// 높이 굴곡은 실제 값, 배치(어디에 놓을지·넓은 기울기 빼기·돔 가장자리 이음)는 연출.
//
// 좌표: 장면 x(오른쪽), z(뒤쪽, 관측자는 −z 바다를 봄). 지형 좌표: u = 착륙 지점에서 동쪽 m, v = 북쪽 m.
// 달의 동쪽이 돔 쪽(가까이), 서쪽이 먼 쪽 → 정사영상에 구워진 해(서쪽에서 비춤)가 장면의 해(관측자 뒤 +z)와 같은 쪽.
// 서쪽을 바라볼 때 북쪽은 오른쪽 = 장면 −x (거울상이 아닌 회전).
import { shoreDistance } from './sea-waves.js';
import { landHeight } from './land-height.js';

/** 자른 범위(착륙 지점 기준 m). scripts/terrain_a11.py CROP·a11_terrain.json extentM과 같아야 한다 */
export const CROP = { west: 1300, east: 1100, south: 1200, north: 1200 };

export const TERRAIN = {
  zNear: 60, // 돔 쪽(동쪽 끝)이 놓이는 z. 걷는 범위(room ±48 m, walk-area.js) 바로 바깥
  shoreInset: 110, // 물가에서 이만큼 뭍 쪽부터 돔 바깥(가운데 z 62 m~, 좌우는 해안이 뒤로 휘므로 더 뒤에서 시작)
  ramp: 80, // 돔 가장자리·사각형 테두리에서 실제 높이로 넘어가는 폭(m)
  base: 4, // 실제 지형 높이 0(기울기 뺀 평균)이 놓이는 장면 높이. 돔 뒤 모래(약 5 m)보다 조금 낮게 → 내려다봄
  // #164 경계 띠: 지형은 돔 땅 높이에서 출발해 실제 높이로 넘어간다(전에는 −2 m에서 올라와 돔 땅과 사이에 깊이 약 6 m 도랑이 생김).
  hide: 1.5, // 돔 쪽·테두리(정도 0)에서 지형이 돔 땅 밑에 숨는 깊이(m). 두 격자 모양이 달라 생기는 차이(잔 굴곡 약 0.5 m)보다 깊게
  hideFade: 0.05, // 돔 바깥 정도가 이 값에 이르면 숨김을 다 뺌 → 두 땅이 거의 같은 높이에서 엇갈려 턱이 남지 않음
  sink: 45, // 돔 바깥 깊은 곳(정도 1)에서 돔 땅을 이만큼 내림(실제 지형 아래로. 가장 깊은 크레이터 −27 m + base보다 깊게)
};

const Z_OFF = TERRAIN.zNear + CROP.east; // 착륙 지점이 놓이는 z
/** 실제 지형 사각형(장면 좌표). x = −v 이므로 북쪽 끝이 xMin, 남쪽 끝이 xMax. 동쪽 끝이 zNear, 서쪽 끝이 zFar */
export const BOUNDS = {
  xMin: -CROP.north,
  xMax: CROP.south,
  zNear: TERRAIN.zNear,
  zFar: Z_OFF + CROP.west,
};

/** 지형 좌표(u 동쪽, v 북쪽 m) → 장면 (x, z) */
export function terrainToWorld(u, v) {
  return { x: -v, z: Z_OFF - u };
}
/** 장면 (x, z) → 지형 좌표 */
export function worldToTerrain(x, z) {
  return { u: Z_OFF - z, v: -x };
}

export function smoothstep(x, a, b) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

/**
 * 돔 바깥 정도 0~1. 0 = 돔 안(돔 땅 그대로, 실제 지형은 그 밑에 숨음), 1 = 실제 지형.
 * 사각형 테두리 안쪽 ramp 폭과, 물가에서 shoreInset~+ramp 뭍 쪽에서 0→1. 바다(물가 바깥)는 언제나 0
 */
export function terrainMask(x, z) {
  const e = Math.min(x - BOUNDS.xMin, BOUNDS.xMax - x, z - BOUNDS.zNear, BOUNDS.zFar - z);
  if (e <= 0) return 0;
  const inland = -shoreDistance(x, z);
  return smoothstep(e, 0, TERRAIN.ramp) * smoothstep(inland, TERRAIN.shoreInset, TERRAIN.shoreInset + TERRAIN.ramp);
}

/** 같은 식의 GLSL(물 셰이더가 돔 바깥에서 그리지 않으려고 씀). shoreDist(vec2)가 먼저 있어야 한다 */
const f = (v) => (Number.isInteger(v) ? `${v}.0` : String(v));
export const TERRAIN_MASK_GLSL = /* glsl */ `
  float terrainMask(vec2 p) {
    float e = min(min(p.x - (${f(BOUNDS.xMin)}), ${f(BOUNDS.xMax)} - p.x), min(p.y - ${f(BOUNDS.zNear)}, ${f(BOUNDS.zFar)} - p.y));
    if (e <= 0.0) return 0.0;
    return smoothstep(0.0, ${f(TERRAIN.ramp)}, e) * smoothstep(${f(TERRAIN.shoreInset)}, ${f(TERRAIN.shoreInset + TERRAIN.ramp)}, -shoreDist(p));
  }
`;

/**
 * 돔 땅을 돔 바깥에서 얼마나 내릴지(m). 정도의 제곱이라 경계 띠 시작에서는 천천히 내려간다(#164):
 * 지형이 숨김을 벗고 올라오는 동안 돔 땅이 먼저 푹 꺼지면 그 사이가 패여 보인다
 */
export function domeLandSink(x, z) {
  const m = terrainMask(x, z);
  return TERRAIN.sink * m * m;
}

/** u16 높이 → m (scripts/terrain_a11.py to_u16의 역: h = min + v/65535·(max − min)) */
export function decodeHeights(u16, minM, maxM) {
  const out = new Float32Array(u16.length);
  const k = (maxM - minM) / 65535;
  for (let i = 0; i < u16.length; i++) out[i] = minM + u16[i] * k;
  return out;
}

/**
 * 높이 격자에서 (u, v)의 높이(bilinear). grid: { data: Float32Array, cols, rows, stepM }.
 * 칸 (i, j) 중심 = u: −west + (i + 0.5)·step, v: north − (j + 0.5)·step (행은 북→남, 열은 서→동). 바깥은 가장자리 값
 */
export function sampleHeight(grid, u, v) {
  const { data, cols, rows, stepM } = grid;
  const fi = Math.min(cols - 1, Math.max(0, (u + CROP.west) / stepM - 0.5));
  const fj = Math.min(rows - 1, Math.max(0, (CROP.north - v) / stepM - 0.5));
  const i0 = Math.floor(fi), j0 = Math.floor(fj);
  const i1 = Math.min(cols - 1, i0 + 1), j1 = Math.min(rows - 1, j0 + 1);
  const a = fi - i0, b = fj - j0;
  const h00 = data[j0 * cols + i0], h10 = data[j0 * cols + i1];
  const h01 = data[j1 * cols + i0], h11 = data[j1 * cols + i1];
  return (h00 * (1 - a) + h10 * a) * (1 - b) + (h01 * (1 - a) + h11 * a) * b;
}

/**
 * 장면 높이: 돔 쪽·테두리(정도 0)는 돔 땅(landHeight)보다 hide 아래, 경계 띠에서는 돔 땅 높이 → base + 실제 높이로 섞음,
 * 안쪽(정도 1)은 base + 실제 높이. heightAt(u, v) 없으면 실제 높이 0(불러오기 전).
 * 정점마다 한 번(만들 때·불러올 때)만 계산 — 그리기 비용은 그대로
 */
export function terrainY(x, z, heightAt) {
  const m = terrainMask(x, z);
  const land = landHeight(x, z);
  if (m === 0) return land - TERRAIN.hide;
  const { u, v } = worldToTerrain(x, z);
  const h = heightAt ? heightAt(u, v) : 0;
  return land + (TERRAIN.base + h - land) * m - TERRAIN.hide * (1 - smoothstep(m, 0, TERRAIN.hideFade));
}

/** 텍스처 좌표: 서쪽 끝 0 → 동쪽 끝 1, 남쪽 끝 0 → 북쪽 끝 1(이미지 위 = 북, three의 flipY 기본) */
export function terrainUV(u, v) {
  return [(u + CROP.west) / (CROP.west + CROP.east), (v + CROP.south) / (CROP.south + CROP.north)];
}

/**
 * 멀수록 가벼운 격자 한 축: 0~1 사이 n+1개 값, 시작(관측자 쪽)이 촘촘하고 끝으로 갈수록 성김. t_i = (i/n)^power
 * symmetric이면 가운데(0.5)가 촘촘하고 양 끝이 성김(좌우 축)
 */
export function lodAxis(n, power, symmetric = false) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    if (!symmetric) {
      out.push(Math.pow(i / n, power));
    } else {
      const s = (2 * i) / n - 1;
      out.push(0.5 + 0.5 * Math.sign(s) * Math.pow(Math.abs(s), power));
    }
  }
  return out;
}

/** 화질 단계별 격자·사진. 낮음은 이 PC(내장 그래픽) 기준 */
export const TERRAIN_DETAIL = {
  low: { nx: 96, nz: 96, power: 1.8, ortho: 'a11_ortho_1024.jpg' },
  high: { nx: 160, nz: 160, power: 1.8, ortho: 'a11_ortho_2048.jpg' },
};
