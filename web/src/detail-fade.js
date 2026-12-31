// 망원 지구 조각 두 칸(A 아래·B 위)의 느긋한 바꾸기(#243, PR #258 검토 ①·②). 순수 상태 — 그리기는 earth-globe.js가 칸 값을 uniform으로 옮김.
// - 새 조각은 B 칸에서 0 → 1로 나타남. 나타나는 도중 또 오면 기다렸다가(pending, 가장 새 것 하나) 지금 전환이 끝난 뒤 이어서 — 가중치가 튀지 않음
// - B가 다 나타나면 A는 바로 지우지 않고 서서히 걷힘(B가 덮지 않는 곳의 A가 툭 사라지지 않게). A가 다 걷힌 뒤 B를 A 칸으로 옮김(보이는 것은 같음)
// - clear(): 둘 다 서서히 걷고 기다리던 것은 버림(화면 날짜가 바뀌어 그날 사진이 아님)

/** 빈 칸 */
const empty = () => ({ tex: null, box: null, clouds: false, w: 0, out: false });

export function createDetailFade({ fadeSec = 1.5, dispose = () => {} } = {}) {
  const s = { A: empty(), B: empty(), pending: null };
  const drop = (k) => { if (s[k].tex) dispose(s[k].tex); s[k] = empty(); };
  const put = (p) => { s.B = { tex: p.tex, box: p.box, clouds: p.clouds, w: 0, out: false }; };

  return {
    state: s,
    /** 조각 도착: B 칸이 비었으면 바로 B로(0부터), 아니면 기다림(앞서 기다리던 것은 버림) */
    set(tex, box, clouds) {
      const p = { tex, box, clouds };
      if (!s.B.tex) return put(p);
      if (s.pending) dispose(s.pending.tex);
      s.pending = p;
    },
    clear() {
      if (s.A.tex) s.A.out = true;
      if (s.B.tex) s.B.out = true;
      if (s.pending) { dispose(s.pending.tex); s.pending = null; }
    },
    /** 한 프레임. 가중치는 모두 fadeSec 동안 곧게 */
    step(dt) {
      const d = Math.max(0, dt) / fadeSec;
      if (s.A.tex && s.A.out) {
        s.A.w = Math.max(0, s.A.w - d);
        if (s.A.w <= 0) drop('A');
      }
      if (s.B.tex) {
        if (s.B.out) {
          s.B.w = Math.max(0, s.B.w - d);
          if (s.B.w <= 0) drop('B');
        } else {
          s.B.w = Math.min(1, s.B.w + d);
          if (s.B.w >= 1) {
            if (s.A.tex) s.A.out = true; // 아래 A는 서서히 걷음(②)
            else { s.A = { ...s.B, w: 1 }; s.B = empty(); } // A가 다 걷힌 뒤 칸만 옮김
          }
        }
      }
      if (!s.B.tex && s.pending) { put(s.pending); s.pending = null; }
      return s;
    },
  };
}
