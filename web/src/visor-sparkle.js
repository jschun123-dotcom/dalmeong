// 바이저 입자 반짝임(#49 ②): 양성자 폭풍 때 위성 카메라(SOHO LASCO 등)에 찍히는 흰 점처럼, 바이저에 드물게 작은 빛 점.
// 실제로는 한 장에만 찍히는 점이지만 여기서는 1.8초에 걸쳐 부드럽게 나타났다 사라진다(깜빡임 없이, 결정 008).
// 화면 위에 얹은 2D 캔버스 한 장 — 점이 없으면 그리지 않는다(지운 뒤 쉼). 설정 '바이저 반짝임'으로 끔.
import { settingsStorage } from './settings-store.js'; // #169 내 설정 기억하기
import { createSparkles, feelParams, loadSparkleEnabled, saveSparkleEnabled } from './storm-feel.js';

export function createVisorSparkle({ seed = 49 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.id = 'visor-sparkle';
  canvas.setAttribute('aria-hidden', 'true');
  Object.assign(canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '1' });
  document.body.append(canvas);
  const g = canvas.getContext('2d');
  const sparkles = createSparkles(seed);
  const storage = settingsStorage();
  let enabled = loadSparkleEnabled(storage);
  let drawn = false;

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawn = true; // 크기가 바뀌면 한 번 지움
  }
  resize();
  window.addEventListener('resize', resize);

  return {
    /** dt초, level(0~2, 바다와 같은 신호), visor(0~1: 1인칭 = 1, 3인칭 = 0 — 바이저 안에서만 보임) */
    update(dt, level, visor = 1) {
      const perMin = enabled && visor > 0 ? feelParams(level).sparklePerMin : 0;
      const dots = sparkles.step(dt, perMin);
      if (!dots.length) {
        if (drawn) { g.clearRect(0, 0, window.innerWidth, window.innerHeight); drawn = false; }
        return;
      }
      const w = window.innerWidth;
      const h = window.innerHeight;
      g.clearRect(0, 0, w, h);
      for (const p of dots) {
        const a = p.alpha * Math.min(1, Math.max(0, visor));
        if (a <= 0.002) continue;
        const x = p.x * w;
        const y = p.y * h;
        const rr = p.r * 3; // 부드러운 가장자리
        const grad = g.createRadialGradient(x, y, 0, x, y, rr);
        grad.addColorStop(0, `rgba(255,255,255,${a})`);
        grad.addColorStop(0.35, `rgba(235,240,255,${a * 0.45})`);
        grad.addColorStop(1, 'rgba(235,240,255,0)');
        g.fillStyle = grad;
        g.fillRect(x - rr, y - rr, rr * 2, rr * 2);
      }
      drawn = true;
    },
    setEnabled(on) {
      enabled = !!on;
      saveSparkleEnabled(storage, enabled);
    },
    get enabled() { return enabled; },
    stats: () => ({ enabled, dots: sparkles.count }),
  };
}

/** 설정 체크박스(#visor-sparkle-show)를 이어 붙임 */
export function mountSparkleSetting(sparkle, input = document.getElementById('visor-sparkle-show')) {
  if (!input) return;
  input.checked = sparkle.enabled;
  input.addEventListener('change', () => sparkle.setEnabled(input.checked));
}
