// 설정창 정리(#169, 사람 11/22 "정리안 추천대로" — docs/drafts/settings-inventory-169.md).
// 여러 모듈이 각자 설정 한 줄씩 붙이므로, 모두 붙은 뒤 이 표 순서대로 묶음에 옮긴다(기능은 그대로, 자리만).
// 일반 화면에는 쉬는 데 필요한 줄만. 측정·시연용 줄은 '개발·시연' 묶음에 두고 ?dev=1일 때만 보인다(개발 서버·?demo에서도 숨김 — Codex d80b129 지적 3, 이슈 조건).

/** 묶음 → 설정 칸 id(보이는 순서). 칸이 없으면(그 기능이 꺼진 빌드) 건너뜀 */
export const SETTINGS_GROUPS = [
  { id: 'set-view', legend: '보기', ids: ['sensitivity', 'reduced-motion', 'quality', 'frame-cap', 'helmet-feel', 'helmet-hud-on', 'aurora-show', 'compass-mode', 'planet-zoom'] }, // #312 ⑧ 하늘 보기는 오른쪽 아래 단추 창으로
  { id: 'set-sound', legend: '소리', ids: ['vol-master', 'vol-music', 'vol-mic', 'vol-face', 'sea-sound', 'space-sound', 'wx-voice'] },
  { id: 'set-weather', legend: '우주 날씨', ids: ['sea-view'] },
  { id: 'set-sky', legend: '하늘 시계', ids: ['sky-clock-note'] },
  { id: 'set-keep', legend: null, ids: ['remember'] },
  {
    id: 'set-dev', legend: '개발·시연', dev: true,
    ids: ['frame-meter-show', 'radio-click', 'wx-voice-test', 'sky-style', 'replay', 'visor-sparkle-show', 'visor-reflect', 'fc-demo'],
  },
];

/** 개발·시연 묶음이 보이는지: ?dev=1일 때만 */
export function devSettingsShown({ search }) {
  try {
    const q = new URLSearchParams(search ?? '');
    return q.get('dev') === '1';
  } catch {
    return false;
  }
}

/** 브라우저 전용: #settings 안의 칸을 묶음으로 옮김. 표에 없는 칸은 맨 아래 개발 묶음으로(새 칸이 일반 화면에 몰래 늘지 않게) */
export function arrangeSettings({ dev }) {
  const root = document.getElementById('settings');
  if (!root) return;
  const listed = new Set(SETTINGS_GROUPS.flatMap((g) => g.ids));
  const box = (id) => {
    const el = document.getElementById(id);
    if (!el) return null;
    if (el.tagName === 'FIELDSET' || el.tagName === 'DETAILS' || el.tagName === 'P') return el;
    return el.closest('label') ?? el;
  };
  const leftovers = [...root.querySelectorAll('input, select, button')]
    .filter((el) => el.id && !listed.has(el.id) && !el.closest('#fc-demo, #sky-list'))
    .map((el) => box(el.id));
  const groups = SETTINGS_GROUPS.map((g) => {
    const fs = document.createElement('fieldset');
    fs.id = g.id;
    if (g.legend) fs.append(Object.assign(document.createElement('legend'), { textContent: g.legend }));
    for (const id of g.ids) {
      const el = box(id);
      if (!el) continue;
      fs.append(el);
      // 개발 묶음 안의 칸이 따로 숨겨져 있으면(#fc-demo 등) 묶음과 같은 조건(?dev=1)으로 보이게 — Codex 008f770 지적 1
      if (g.dev) el.hidden = !dev;
    }
    if (g.dev) {
      for (const el of leftovers) if (el && !fs.contains(el)) fs.append(el);
      fs.hidden = !dev;
    }
    return fs;
  });
  // 비게 된 예전 묶음(음량 fieldset 등)은 지움
  for (const fs of root.querySelectorAll('fieldset')) {
    if (!fs.id.startsWith('set-') && fs.id !== 'fc-demo' && !fs.querySelector('input, select, details')) fs.remove();
  }
  root.prepend(...groups.filter((fs) => fs.querySelector('input, select, details, p')));
}
