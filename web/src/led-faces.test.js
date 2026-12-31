// LED 표정: 6개(face_id 1~6, 계약 1절), 12×6 격자, 0.8초 전환(계약 1절 표정 표시), 깜빡임 없이 천천히 바뀜(결정 008).
import { describe, expect, it } from 'vitest';
import { DEFAULT_FACE, FACES, FACE_IDS, LED_H, LED_W, createLedPlayer, faceTimeline, heldFaceToShow } from './led-faces.js';
import { FACE_FADE_MS } from './face-queue.js';

describe('FACES', () => {
  it('face_id 1~6, 모든 프레임이 12×6, 밝기 0~1', () => {
    expect(FACE_IDS).toEqual([1, 2, 3, 4, 5, 6]);
    for (const id of FACE_IDS) {
      for (const f of FACES[id].frames()) {
        expect(f.g).toHaveLength(LED_H);
        f.g.forEach((row) => expect(row).toHaveLength(LED_W));
        expect(f.g.flat().every((v) => v >= 0 && v <= 1)).toBe(true);
        expect(f.lvl).toBeGreaterThan(0);
        expect(f.lvl).toBeLessThanOrEqual(1);
      }
    }
  });
  it('음은 C장조 5음계(C D E G A)만', () => {
    const pent = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25];
    for (const id of FACE_IDS) FACES[id].notes.forEach(([f]) => expect(pent).toContain(f));
  });
});

describe('faceTimeline', () => {
  it('바뀔 때 첫 두 프레임(어두워짐 + 밝아짐)의 전환 합 = 0.8초', () => {
    for (const id of FACE_IDS) {
      const [dip, first] = faceTimeline(id);
      expect(dip.lvl).toBe(0);
      expect(dip.fade + first.fade).toBe(FACE_FADE_MS);
    }
  });
  it('한 표정 전체 길이 3~4.5초(결정 008: 한 표정 3~4초, 쉬는 밝기로 넘어가는 1초 포함) — 유지 표정(잠)은 아래 따로', () => {
    for (const id of FACE_IDS.filter((i) => !FACES[i].hold)) {
      const total = faceTimeline(id).reduce((s, f) => s + f.ms, 0);
      expect(total).toBeGreaterThanOrEqual(3000);
      expect(total).toBeLessThanOrEqual(4500);
    }
  });
  it('밝기 전환이 0.2초보다 빠른 프레임 없음(초당 3회 넘는 깜빡임 방지)', () => {
    for (const id of FACE_IDS) for (const f of faceTimeline(id)) expect(f.fade ?? Math.min(f.ms, 900)).toBeGreaterThanOrEqual(200);
  });
  it('움직임 줄이기: 마지막 모양만, 밝기 전환 0.8초는 유지', () => {
    const t = faceTimeline(3, true);
    expect(t).toHaveLength(2);
    expect(t[0].fade).toBe(FACE_FADE_MS);
    expect(t[0].g).toEqual(FACES[3].frames().at(-1).g);
  });
});

describe('createLedPlayer', () => {
  it('처음엔 평온 표정의 쉬는 밝기, play 뒤 0.3초에 걸쳐 어두워졌다 다시 밝아짐', () => {
    const p = createLedPlayer(1);
    const start = Math.max(...p.values);
    expect(start).toBeCloseTo(0.5, 6);
    p.play(3, 0);
    p.update(150);
    const mid = Math.max(...p.values);
    expect(mid).toBeGreaterThan(0);
    expect(mid).toBeLessThan(start); // 한 번에 꺼지지 않고 서서히
    p.update(300);
    expect(Math.max(...p.values)).toBeCloseTo(0, 6);
    p.update(300 + 500 + 1);
    expect(Math.max(...p.values)).toBeGreaterThan(0.6);
  });
  it('잠 말고는 잠깐 보였다가 기본 표정(평온)의 쉬는 모양으로 돌아가고, 더 바뀌지 않으면 update는 false(사람 11/22)', () => {
    for (const id of FACE_IDS.filter((i) => !FACES[i].hold)) {
      const p = createLedPlayer(1);
      p.play(id, 0);
      for (let t = 0; t <= 6000; t += 16) p.update(t);
      expect(p.update(6100)).toBe(false);
      expect(p.holding).toBeNull();
      expect(Array.from(p.values)).toEqual(Array.from(createLedPlayer(DEFAULT_FACE).values));
    }
  });
});

describe("'잠'(6번) 유지 — 사람 11/22(결정 018 끝): 다른 표정이나 움직임까지", () => {
  const sum = (v) => v.reduce((s, x) => s + x, 0);
  it('잠(6번 키, 맨 끝)만 유지 표정, 끝에 쉬는 모양으로 줄지 않음', () => {
    expect(FACE_IDS.filter((id) => FACES[id].hold)).toEqual([6]);
    expect(FACES[6].name).toBe('잠');
    const t = faceTimeline(6);
    const body = FACES[6].frames();
    expect(t.at(-1).lvl).toBe(body.at(-1).lvl);
  });
  it('보통 표정이 끝날 시각을 한참 지나도(1분) Z 프레임을 되풀이 — 밝기가 계속 바뀜', () => {
    const p = createLedPlayer(1);
    p.play(6, 0);
    for (let t = 0; t <= 60_000; t += 50) p.update(t);
    expect(p.holding).toBe(6);
    const a = sum(p.values);
    let changed = false;
    for (let t = 60_050; t <= 62_000; t += 50) { p.update(t); if (Math.abs(sum(p.values) - a) > 0.05) changed = true; }
    expect(changed).toBe(true);
  });
  it('wake → 기본 표정의 쉬는 모양으로 가고 유지가 풀림, 다른 표정을 누르면 유지가 풀림', () => {
    const p = createLedPlayer(1);
    p.play(6, 0);
    p.update(10_000);
    p.wake(10_000);
    expect(p.holding).toBeNull();
    for (let t = 10_000; t <= 14_000; t += 50) p.update(t);
    const rest = createLedPlayer(DEFAULT_FACE); // 깨면 기본 표정의 쉬는 모양
    expect(Array.from(p.values)).toEqual(Array.from(rest.values));
    p.play(6, 20_000);
    p.play(2, 21_000);
    expect(p.holding).toBeNull();
  });
  it('보통 표정은 유지하지 않음(holding null), wake는 아무것도 안 함', () => {
    const p = createLedPlayer(1);
    p.play(3, 0);
    expect(p.holding).toBeNull();
    for (let t = 0; t <= 10_000; t += 50) p.update(t);
    const before = Array.from(p.values);
    p.wake(10_000);
    p.update(11_000);
    expect(Array.from(p.values)).toEqual(before);
  });
  it('움직임 줄이기: 잠 마지막 모양 그대로 유지', () => {
    const p = createLedPlayer(1);
    p.play(6, 0, true);
    for (let t = 0; t <= 30_000; t += 100) p.update(t);
    expect(p.holding).toBe(6);
    expect(sum(p.values)).toBeGreaterThan(0);
  });
});

describe('heldFaceToShow: 나중에 들어온 사람에게도 잠 (계약 22절)', () => {
  it('처음 보이는 사람 + hold 6(잠) → 6', () => {
    expect(heldFaceToShow(true, 6)).toBe(6);
  });
  it('이미 보던 사람·hold 없음·유지 표정 아님·이상한 값 → null', () => {
    expect(heldFaceToShow(false, 6)).toBeNull();
    for (const h of [null, undefined, 1, 5, 7, '6', 6.5]) expect(heldFaceToShow(true, h)).toBeNull();
  });
});
