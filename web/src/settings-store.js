// '내 설정 기억하기'(결정 018, 사람 11/22 새벽): 설정은 매번 기본값으로 시작하고, 이 칸을 켰을 때만 브라우저에 저장한다(#169).
// 각 설정 모듈은 지금처럼 storage.getItem/setItem을 부르되, 그 storage를 이 모듈이 준다:
//   꺼짐(기본) → 이번 접속 동안만 메모리에 둠(새로 열면 기본값). 켜짐 → 메모리 + 브라우저(localStorage).
// 켜는 순간 지금까지 고른 값을 브라우저에 옮겨 적고, 끄는 순간 브라우저의 달멍 설정을 지운다(다음 접속은 기본값).
// 순수 부분(createSettingsStore)은 가짜 storage로 시험한다.

export const REMEMBER_KEY = 'dalmeong.remember';
const PREFIX = 'dalmeong.';

/** local = 브라우저 저장소(없거나 막혀 있으면 undefined) */
export function createSettingsStore(local) {
  const mem = new Map();
  const safe = (fn, fallback) => { try { return fn(); } catch { return fallback; } };
  let remember = safe(() => local?.getItem(REMEMBER_KEY) === '1', false);

  const storage = {
    getItem(k) {
      if (mem.has(k)) return mem.get(k);
      return remember ? safe(() => local?.getItem(k) ?? null, null) : null;
    },
    setItem(k, v) {
      mem.set(k, String(v));
      if (remember) safe(() => local?.setItem(k, String(v)));
    },
    removeItem(k) {
      mem.delete(k);
      if (remember) safe(() => local?.removeItem(k));
    },
  };

  /** 브라우저에 있는 달멍 설정 키(기억하기 표시 자체는 뺌) */
  const savedKeys = () => safe(() => {
    const out = [];
    for (let i = 0; i < (local?.length ?? 0); i++) {
      const k = local.key(i);
      if (k && k.startsWith(PREFIX) && k !== REMEMBER_KEY) out.push(k);
    }
    return out;
  }, []);

  return {
    storage,
    get remember() { return remember; },
    setRemember(on) {
      if (on === remember) return;
      if (on) {
        // 켜는 순간: 이번에 고른 값이 그대로 다음에도 — 꺼져 있던 동안 무시하던 예전 저장값은 지우고(Codex 5df10ed 지적 1)
        // 이번 접속의 값만 브라우저에 옮겨 적음
        for (const k of savedKeys()) safe(() => local.removeItem(k));
        for (const [k, v] of mem) safe(() => local?.setItem(k, v));
        safe(() => local?.setItem(REMEMBER_KEY, '1'));
      } else {
        // 끄는 순간: 이번 접속은 그대로, 다음 접속은 기본값 — 브라우저 쪽 달멍 설정을 지움
        for (const k of savedKeys()) {
          const v = safe(() => local.getItem(k), null);
          if (v !== null && !mem.has(k)) mem.set(k, v); // 이번 접속에서 쓰던 값은 메모리로 옮겨 둠
          safe(() => local.removeItem(k));
        }
        safe(() => local?.removeItem(REMEMBER_KEY));
      }
      remember = on;
    },
  };
}

let shared = null;
/** 브라우저 전용: 모든 설정 모듈이 같은 저장소를 씀 */
export function settingsStore() {
  if (!shared) shared = createSettingsStore((() => { try { return window.localStorage; } catch { return undefined; } })());
  return shared;
}
/** 설정 모듈이 쓰는 storage(getItem·setItem) */
export const settingsStorage = () => settingsStore().storage;
