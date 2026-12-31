// 표정 소리 조성 맞추기(사람 11/23 #274): C장조 5음계로 적은 표정 음이 곡 조성의 5음계로 옮겨짐
import { describe, expect, it } from 'vitest';
import { FACES } from './led-faces.js';
import { FACE_KEY_DEFAULT, faceKeyRatio, keyOffset } from './face-key.js';

const pitchClass = (f) => ((Math.round(12 * Math.log2(f / 261.6256)) % 12) + 12) % 12; // C = 0
const majorPenta = (tonic) => [0, 2, 4, 7, 9].map((d) => (tonic + d) % 12).sort((a, b) => a - b);

describe('keyOffset: 조표의 장조 으뜸음(가까운 쪽)', () => {
  it('Db +1, A −3, C 0, F# +6이 아닌 −6, a단조 = C장조 0, f#단조 = A장조 −3', () => {
    expect(keyOffset('Db major')).toBe(1);
    expect(keyOffset('A major')).toBe(-3);
    expect(keyOffset('C major')).toBe(0);
    expect(keyOffset('F# major')).toBe(-6);
    expect(keyOffset('a minor')).toBe(0);
    expect(keyOffset('F# minor')).toBe(-3);
  });
  it('모르는 값은 null, 배율은 기본 「달빛」 D♭장조', () => {
    expect(keyOffset('')).toBeNull();
    expect(keyOffset(undefined)).toBeNull();
    expect(keyOffset('H dorian')).toBeNull();
    expect(FACE_KEY_DEFAULT).toBe('Db major');
    expect(faceKeyRatio(undefined)).toBeCloseTo(2 ** (1 / 12), 12);
  });
});

describe('모든 표정 음이 곡 조성의 5음계 안', () => {
  const allNotes = Object.values(FACES).flatMap((f) => f.notes.map(([hz]) => hz));
  it('원래(C장조 5음계) 그대로 C D E G A', () => {
    for (const hz of allNotes) expect(majorPenta(0)).toContain(pitchClass(hz));
  });
  for (const [key, tonic] of [['Db major', 1], ['A major', 9], ['f# minor', 9]]) {
    it(`${key} → 으뜸음 ${tonic}의 장조 5음계`, () => {
      for (const hz of allNotes) expect(majorPenta(tonic)).toContain(pitchClass(hz * faceKeyRatio(key)));
    });
  }
  it('옮긴 음은 반옥타브 안에서만 움직임(너무 높거나 낮아지지 않음)', () => {
    for (const k of ['Db major', 'A major', 'F# major', 'Gb major', 'B minor']) {
      expect(Math.abs(12 * Math.log2(faceKeyRatio(k)))).toBeLessThanOrEqual(6 + 1e-9);
    }
  });
});

describe('곡 목록의 조성(catalog.json 곡의 key)', () => {
  it('적힌 조성은 모두 읽을 수 있고 근거 URL이 있음 — 「달빛」 Db 장조, 「녹턴」 A 장조(IMSLP)', async () => {
    const { readFileSync } = await import('node:fs');
    const { tracks } = JSON.parse(readFileSync(new URL('../music/catalog.json', import.meta.url), 'utf8'));
    for (const t of tracks) if (t.key !== undefined) {
      expect(keyOffset(t.key), t.track_id).not.toBeNull();
      expect(t.key_source, t.track_id).toMatch(/^https:\/\//);
    }
    expect(tracks.find((t) => t.track_id === 'clair-de-lune-goedhart-2011').key).toBe('Db major');
    expect(tracks.find((t) => t.track_id === 'borodin-notturno-musopen-2012').key).toBe('A major');
  });
});
