// 하늘 시계 표시(#187, 결정 018): 구석의 흐린 '화면 날짜·시각 · 배속', 설정에 시계 설명 한 줄.
// 예전 바이저 가장자리의 사이드미러 문구는 망원 배율 표시 위 거리 문구로 옮김(#232, distance-note.js)
// 시계 계산은 sky-clock.js(순수), 여기는 DOM만. 예전 timelapse-ui.js(따로 된 해 표면 7일 시계)를 대신한다.
import { clockLabel } from './sky-clock.js';

/** speed = 빨리 감기 배율, sunMin = 해 한 바퀴(화면 분), earthMin = 지구 자전(화면 분), windowH = 해 한 바퀴의 실제 시간 */
export function installSkyClockUi({ speed, sunMin, earthMin, windowH }) {
  // #169: '구석에 화면 시각 표시' 칸은 뺌 — 1인칭은 헬멧 화면, 3인칭은 구석에 작게 늘(시계 설명 한 줄만 설정에)
  const labelOn = true;
  const note = document.createElement('p');
  note.id = 'sky-clock-note';
  note.className = 'note';
  note.textContent = `모두 같은 시계 ${Math.round(speed)}배: 해 한 바퀴 ${Math.round(sunMin)}분 · 지구 자전 ${Math.round(earthMin)}분. 화면은 지난 약 ${Math.round(windowH)}시간을 다시 보다 지금에 닿고, 바퀴마다 최신 시간이 붙음`;
  document.getElementById('settings')?.append(note);

  // 흐린 작은 시각 표시: 오른쪽 아래 줄(#70 ① hud-dock) 맨 아래
  const label = document.createElement('div');
  label.id = 'tl-ago';
  label.setAttribute('aria-hidden', 'true');
  Object.assign(label.style, {
    position: 'fixed', right: '16px', bottom: '40px', font: '11.5px/1 system-ui, sans-serif', color: '#ddd',
    opacity: '0', transition: 'opacity 1.2s ease', pointerEvents: 'none', textShadow: '0 0 4px #000',
  });
  const dock = document.getElementById('br-dock');
  if (dock) {
    Object.assign(label.style, { position: 'static', right: 'auto', bottom: 'auto', paddingRight: '4px' });
    dock.append(label);
  } else document.body.append(label);

  let shownText = '';
  let shownVisible = null;
  return {
    /** 매 프레임: 화면 시각(ms) */
    update(screenMs) {
      const text = clockLabel(screenMs, speed);
      if (text !== shownText) { shownText = text; label.textContent = text; }
      if (labelOn !== shownVisible) { shownVisible = labelOn; label.style.opacity = labelOn ? '0.45' : '0'; }
    },
    stats: () => ({ label: shownText, labelOn }),
  };
}
