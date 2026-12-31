// 표정 소리를 지금 곡의 조성에 맞추기(사람 11/23 #274). 표정 음(led-faces.js notes)은 C장조 5음계(C D E G A)로 적혀 있고,
// 지금 듣는 곡의 조성(web/music/catalog.json 곡의 key)으로 통째로 옮겨 그 조성의 5음계가 되게 한다.
// 단조는 나란한조(같은 조표의 장조)의 5음계 — 예: a단조 = C장조 5음계(A C D E G와 같은 음들). 조성을 모르는 곡은 기본 「달빛」(D♭장조).
// 조성 근거: IMSLP 작품 정보(「달빛」 Db, 보로딘 「녹턴」 A — catalog.json key_source)

/** 기본 조성 = 「달빛」(Debussy, Suite bergamasque 3곡) — IMSLP 'Andante très expressif (Db, 72 bars)' */
export const FACE_KEY_DEFAULT = 'Db major';

const PC = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/**
 * 조성 이름('Db major', 'F# minor', 'A major') → 그 조표의 장조 으뜸음이 C에서 몇 반음(−6~5, 가까운 쪽으로 옮김). 모르면 null
 */
export function keyOffset(key) {
  const m = /^\s*([A-Ga-g])\s*(#|b|♯|♭)?\s*(major|minor)\s*$/i.exec(key ?? '');
  if (!m) return null;
  let pc = PC[m[1].toUpperCase()];
  if (m[2] === '#' || m[2] === '♯') pc += 1;
  if (m[2] === 'b' || m[2] === '♭') pc -= 1;
  if (m[3].toLowerCase() === 'minor') pc += 3; // 나란한조의 장조
  const n = ((pc % 12) + 12) % 12;
  return n > 5 ? n - 12 : n;
}

/** 표정 음에 곱할 배율: 그 조성으로 옮김. 모르는 조성·없음은 기본 「달빛」 */
export function faceKeyRatio(key) {
  const off = keyOffset(key) ?? keyOffset(FACE_KEY_DEFAULT);
  return 2 ** (off / 12);
}
