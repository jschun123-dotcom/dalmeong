// #86 계약 테스트: 지난 폭풍 다시 보기 — 실제 기록 묶음의 모양, 블록 순서·되풀이, 계약 3절 모양 응답, 바다 단계, 주소 옵션.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  REPLAY,
  bottomLabel,
  REPLAY_BLOCK_SEC,
  REPLAY_START,
  REPLAY_STEP_SEC,
  replayFromSearch,
  replayIndexAt,
  replayLabel,
  replayResponse,
} from './storm-replay.js';
import { forecastView, roundKp } from './forecast.js';
import { STEP_SEC, createMoodState, moodFromForecast } from './sea-mood.js';

const BLOCK_MS = 3 * 3600 * 1000;

describe('기록 묶음(storm-replay.json)', () => {
  it('2024-05-10 폭풍, 출처·모델 해시·묶음 해시가 있음', () => {
    expect(REPLAY.storm).toBe('2024-05-10');
    expect(REPLAY.model.onnx_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(REPLAY.dataset_sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(REPLAY.model.train_t_last < '2020').toBe(true); // 시험 구간(2020~) 날짜라 모델이 본 적 없음
    expect(REPLAY.sources.join(' ')).toMatch(/GFZ/);
  });
  it('블록은 3시간 간격으로 이어지고, kp는 0~9 소수 2자리(계약 3절 표시값)', () => {
    const b = REPLAY.blocks;
    expect(b.length).toBeGreaterThanOrEqual(8);
    for (let i = 0; i < b.length; i++) {
      expect(b[i].kp).toBe(roundKp(b[i].kp));
      if (i > 0) expect(Date.parse(b[i].target_start) - Date.parse(b[i - 1].target_start)).toBe(BLOCK_MS);
    }
  });
  it('잔잔으로 시작해 폭풍을 지나 잔잔으로 끝남(끄고 켤 때 갑자기 바뀌지 않게)', () => {
    const moods = REPLAY.blocks.map((_, i) => moodFromForecast(replayResponse(i)));
    expect(moods[0]).toBe('calm');
    expect(moods.at(-1)).toBe('calm');
    expect(moods).toContain('active');
    expect(moods).toContain('storm');
  });
});

describe('블록 순서', () => {
  it('#202 ⑤ 켜자마자 반응: 첫 블록은 예보가 활동(Kp 4) 이상인 첫 블록(앞의 잔잔 블록을 건너뜀)', () => {
    expect(REPLAY.blocks[replayIndexAt(0)].kp).toBeGreaterThanOrEqual(4);
    expect(REPLAY.blocks.slice(0, REPLAY_START).every((b) => b.kp < 4)).toBe(true);
  });
  it('REPLAY_BLOCK_SEC초마다 다음 블록, 경계 바로 앞은 그대로', () => {
    expect(replayIndexAt(0)).toBe(REPLAY_START);
    expect(replayIndexAt(REPLAY_BLOCK_SEC - 0.001)).toBe(REPLAY_START);
    expect(replayIndexAt(REPLAY_BLOCK_SEC)).toBe(REPLAY_START + 1);
    expect(replayIndexAt(-5)).toBe(REPLAY_START);
  });
  it('끝까지 가면 처음 블록(잔잔 포함)으로 돌아 한 바퀴 뒤 다시 시작 블록', () => {
    const n = REPLAY.blocks.length;
    expect(replayIndexAt((n - REPLAY_START) * REPLAY_BLOCK_SEC)).toBe(0);
    expect(replayIndexAt(n * REPLAY_BLOCK_SEC)).toBe(REPLAY_START);
  });
  it('다시 보기 중에도 바다는 천천히(한 단계 REPLAY_STEP_SEC초 ≥ 블록 길이의 절반), 평소보다는 빠르게', () => {
    expect(REPLAY_STEP_SEC).toBeGreaterThanOrEqual(REPLAY_BLOCK_SEC / 2);
    expect(REPLAY_STEP_SEC).toBeLessThan(STEP_SEC);
    const s = createMoodState();
    s.setTarget('calm');
    s.step(0);
    s.setStepSec(REPLAY_STEP_SEC);
    s.setTarget('storm');
    for (let i = 0; i < REPLAY_STEP_SEC * 30; i++) s.step(1 / 30);
    expect(s.level).toBeCloseTo(1, 6); // 한 단계 시간 뒤에는 활동까지만
  });
});

describe('계약 3절 모양 응답', () => {
  it('화면 검증(forecastView)을 통과하는 정상 응답', () => {
    REPLAY.blocks.forEach((b, i) => {
      const res = replayResponse(i);
      expect(res.status).toBe('ok');
      expect(res.forecast.kp).toBe(b.kp);
      expect(res.forecast.target_start).toBe(b.target_start.replace('.000Z', 'Z'));
      expect(Date.parse(res.forecast.valid_until) - Date.parse(res.forecast.target_start)).toBe(BLOCK_MS);
      expect(forecastView(res).status).toBe('ok'); // storm·g_scale이 kp와 맞아야 통과(계약 9절)
    });
  });
  it('예보 Kp 7.77 블록 → 폭풍, 4.07 → 활동 (계약 12절 경계)', () => {
    const at = (kp) => REPLAY.blocks.findIndex((b) => b.kp === kp);
    expect(moodFromForecast(replayResponse(at(7.77)))).toBe('storm');
    expect(moodFromForecast(replayResponse(at(4.07)))).toBe('active');
  });
});

describe('표시·주소 옵션', () => {
  it("흐린 표시 '다시 보기: 2024-05-10 폭풍 · …'", () => {
    expect(replayLabel(0)).toBe('다시 보기: 2024-05-10 폭풍 · 5/10 12시 UTC 예보 Kp 1.89');
  });
  it('?replay 또는 ?replay=2024-05-10만 켬', () => {
    expect(replayFromSearch('?replay')).toBe(true);
    expect(replayFromSearch('?sea=calm&replay=2024-05-10')).toBe(true);
    expect(replayFromSearch('?replay=2003-10-29')).toBe(false);
    expect(replayFromSearch('')).toBe(false);
    expect(replayFromSearch(undefined)).toBe(false);
  });
});

// #312 ⑦(사람 11/24 03시): 화면 아래 줄의 '바다 돔 (연출)'·'우주 날씨 연출' 삭제 — 출처 패널에만. 다시 보기 진행 문구만 남음
describe('화면 아래 흐린 줄', () => {
  it('다시 보기 중이 아니면 빈 글자(연출 표시 없음)', () => {
    for (const i of [-1, null, undefined, REPLAY.blocks.length, 1.5]) expect(bottomLabel(i)).toBe('');
  });
  it('다시 보기 중이면 그 블록의 진행 문구만', () => {
    expect(bottomLabel(0)).toBe(replayLabel(0));
    expect(bottomLabel(0)).not.toContain('연출');
  });
  it('화면 첫 글자에 바다 돔 (연출) 없음, 출처 패널에 바다 돔·우주 날씨 연출 있음', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    expect(html).not.toContain('바다 돔 (연출)');
    const main = readFileSync(new URL('./main.js', import.meta.url), 'utf8');
    expect(main).not.toContain('우주 날씨 연출: ');
    expect(main).toContain('바다 분위기(우주 날씨 연출 — ');
    expect(main).toContain('바다 돔(연출 — ');
  });
});
