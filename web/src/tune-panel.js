// 조정 패널(?tune=1, AGENTS 작업 방식 5): 크기·밝기처럼 사람이 눈으로 고르는 값을 슬라이더로 바로 바꿔 보고, 고른 값을 적어 한 번만 커밋.
// 저장하지 않음(새로 고치면 코드의 기본값). 주소에 ?tune=1이 없으면 아무것도 만들지 않음.

/** 주소에 ?tune=1이 있나 */
export function tuneEnabled(search) {
  try { return new URLSearchParams(search ?? '').get('tune') === '1'; } catch { return false; }
}

/**
 * on = tuneEnabled(...). 반환 { add(label, { min, max, step, value, fix }, onInput) } — on이 아니면 add는 아무것도 안 함.
 * fix(v) → 허용되는 값(다른 슬라이더와 맞물린 범위, 예: 끝 ≥ 시작) — 슬라이더도 그 값으로 되돌림
 * 오른쪽 위 작은 상자, 값은 슬라이더 옆에 숫자로(사람이 그 숫자를 PR 댓글로 알려 줌)
 */
export function createTunePanel(on) {
  if (!on) return { add: () => {} };
  const box = document.createElement('div');
  box.id = 'tune-panel';
  Object.assign(box.style, {
    position: 'fixed', right: '10px', top: '50px', zIndex: '40', padding: '8px 10px', borderRadius: '8px',
    background: 'rgba(0,0,0,.6)', color: '#ddd', font: '12px/1.6 system-ui, sans-serif', minWidth: '220px',
  });
  box.innerHTML = '<div style="opacity:.7">조정 패널(저장 안 됨)</div>';
  document.body.append(box);
  return {
    add(label, { min, max, step, value, fix = (v) => v }, onInput) {
      const row = document.createElement('label');
      row.style.display = 'block';
      const input = Object.assign(document.createElement('input'), { type: 'range', min, max, step, value });
      input.style.width = '120px';
      const out = document.createElement('span');
      const show = () => { out.textContent = ` ${Number(input.value)}`; };
      input.addEventListener('input', () => {
        const v = fix(Number(input.value));
        if (v !== Number(input.value)) input.value = v;
        show();
        onInput(Number(input.value));
      });
      show();
      row.append(`${label} `, input, out);
      box.append(row);
    },
  };
}
