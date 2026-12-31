// 측정 모드(#99 ①)가 끄고 켜는 기능들. 각 기능의 코드는 건드리지 않고, 밖에서 보이기·패스·설정만 바꿨다가 되돌린다.
// 설정 패널 값(타임랩스·일러스트 하늘·오로라)은 그 입력을 바꾸고 change를 보내 같은 길로 — 끝나면 원래 값으로 다시 저장된다.
// view: 'first'는 1인칭에서만 의미가 있는 기능(헬멧 화면).
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';

/** 입력(체크박스·선택)을 바꾸고 사람이 바꾼 것처럼 change를 보낸다 */
function setInput(id, apply) {
  const el = document.getElementById(id);
  if (!el) return;
  apply(el);
  el.dispatchEvent(new Event('change'));
}

/**
 * 측정할 기능 목록 [{ name, view, isOn(), set(on) }]. h: main.js가 가진 것들
 * { scene, renderer, composer, dpr, sea, earth, earthLapse, helmetView, visorReflect, crowd }
 */
export function benchToggles(h) {
  const { scene, renderer, composer, dpr, sea, earth, earthLapse, helmetView, visorReflect, crowd, fxaaPass, moonTerrain, spaceWeatherViz, domeEdge } = h;
  const reflectors = () => { const r = []; scene.traverse((o) => { if (o.isReflector) r.push(o); }); return r; };
  const stars = () => scene.children.filter((o) => o.isPoints);
  const bloom = composer.passes.find((p) => p instanceof UnrealBloomPass);
  let savedReflect = null;
  let savedBackground = null;
  let savedHelmetUpdate = null;
  const visorMode = visorReflect.mode;
  const list = [];

  if (crowd) list.push({ name: `아바타 ${crowd.count}명`, isOn: () => crowd.visible, set: (on) => crowd.setVisible(on) });
  list.push(
    {
      name: '바다 반사(지구·별이 수면에 비침)',
      isOn: () => savedReflect === null,
      set(on) {
        const rs = reflectors();
        if (!on && savedReflect === null) { savedReflect = rs.map((r) => r.onBeforeRender); rs.forEach((r) => { r.onBeforeRender = () => {}; }); }
        if (on && savedReflect) { rs.forEach((r, k) => { r.onBeforeRender = savedReflect[k] ?? r.onBeforeRender; }); savedReflect = null; }
      },
    },
    { name: '파도 부서짐 띠', isOn: () => sea.parts.breaker.visible, set: (on) => { sea.parts.breaker.visible = on; } },
    { name: '바다 물 전체(반사 포함)', isOn: () => sea.parts.water.visible, set: (on) => { sea.parts.water.visible = on; } },
    { name: '언덕·해변 땅(달 지형)', isOn: () => sea.parts.land.visible, set: (on) => { sea.parts.land.visible = on; } },
    { name: '지구(사진·구름·오로라)', isOn: () => earth.group.visible, set: (on) => { earth.group.visible = on; } },
    { name: '지구 공(바탕·구름·히마와리)', isOn: () => earthLapse.mesh.visible, set: (on) => { earthLapse.mesh.visible = on; } },
    // #169: '타임랩스' 토글은 뺌 — 그 칸(tl-on)이 하나의 시계(#187)로 없어져 아무것도 바꾸지 못했음
    { name: '별(점)', isOn: () => stars().some((s) => s.visible), set: (on) => stars().forEach((s) => { s.visible = on; }) },
    {
      name: '은하수 배경',
      isOn: () => savedBackground === null,
      set(on) {
        if (!on && savedBackground === null) { savedBackground = scene.background; scene.background = null; }
        if (on && savedBackground !== null) { scene.background = savedBackground; savedBackground = null; }
      },
    },
  );
  if (domeEdge) list.push({ name: '돔 가장자리 유리막·안개 띠(#148)', isOn: () => domeEdge.mesh.visible, set: (on) => { domeEdge.mesh.visible = on; } });
  if (spaceWeatherViz) list.push({ name: '태양풍 빛·자기장 막(#150)', isOn: () => spaceWeatherViz.group.visible, set: (on) => spaceWeatherViz.setVisible(on) });
  if (moonTerrain) list.push({ name: '돔 바깥 실제 지형(#42)', isOn: () => moonTerrain.mesh.visible, set: (on) => { moonTerrain.mesh.visible = on; } });
  if (fxaaPass) list.push({ name: '가장자리 부드럽게(FXAA)', isOn: () => !fxaaPass.userData.off, set: (on) => { fxaaPass.userData.off = !on; } });
  if (bloom) list.push({ name: '해 빛 번짐(블룸)', isOn: () => bloom.enabled, set: (on) => { bloom.enabled = on; } });
  list.push(
    {
      name: '바이저 반사(큐브 카메라)',
      isOn: () => visorReflect.mode !== 'off',
      set: (on) => visorReflect.setMode(on ? (visorMode === 'off' ? 'low' : visorMode) : 'off'),
    },
    {
      name: '계단 현상 줄이기(MSAA ×4)',
      isOn: () => composer.renderTarget1.samples > 0,
      set(on) {
        for (const rt of [composer.renderTarget1, composer.renderTarget2]) {
          rt.samples = on ? 4 : 0;
          rt.dispose(); // 다음 그리기에서 새 표본 수로 다시 만들어짐
        }
      },
    },
    {
      name: `해상도(픽셀 비율 ${dpr} → ${Math.round(dpr * 0.75 * 100) / 100})`,
      isOn: () => renderer.getPixelRatio() === dpr,
      set(on) {
        const r = on ? dpr : dpr * 0.75;
        renderer.setPixelRatio(r);
        composer.setPixelRatio(r);
        renderer.setSize(window.innerWidth, window.innerHeight);
        composer.setSize(window.innerWidth, window.innerHeight);
        sea.resize();
      },
    },
    {
      name: '일러스트 하늘(기본 끔)',
      isOn: () => document.getElementById('sky-style')?.value === 'illust',
      set: (on) => setInput('sky-style', (el) => { el.value = on ? 'illust' : 'original'; }),
    },
    {
      name: '오로라 그림(기본 끔)',
      isOn: () => !!document.getElementById('aurora-show')?.checked,
      set: (on) => setInput('aurora-show', (el) => { el.checked = on; }),
    },
    {
      name: '헬멧 화면(테두리·유리·김 서림)',
      view: 'first',
      isOn: () => savedHelmetUpdate === null,
      set(on) {
        if (!on && savedHelmetUpdate === null) {
          savedHelmetUpdate = helmetView.update;
          helmetView.update = () => { helmetView.pass.enabled = false; };
        }
        if (on && savedHelmetUpdate) { helmetView.update = savedHelmetUpdate; savedHelmetUpdate = null; }
      },
    },
  );
  return list;
}

/** 시점 바꾸기: room.js가 V 키로 1인칭/3인칭을 바꾸므로 같은 키를 보낸다 */
export function setViewByKey(mode) {
  if ((document.body.dataset.view ?? 'third') === mode) return;
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyV', key: 'v' }));
}

/** 진행·결과 패널(측정 모드에서만). 끝나면 표와 '표 복사' 단추. 결과는 window.__dalmeong.bench와 콘솔에도 */
export function mountBenchPanel() {
  const box = document.createElement('div');
  box.id = 'bench-panel';
  Object.assign(box.style, {
    position: 'fixed', left: '16px', top: '16px', zIndex: 50, maxWidth: 'min(720px, calc(100vw - 32px))', maxHeight: '80vh',
    overflow: 'auto', padding: '10px 12px', background: 'rgba(0,0,0,0.72)', color: '#eee', borderRadius: '8px',
    font: '12px/1.45 ui-monospace, Menlo, Consolas, monospace', whiteSpace: 'pre-wrap',
  });
  document.body.append(box);
  return {
    /** 투어(#170)처럼 다른 진행 글을 그대로 보여 줄 때 */
    text(msg) { box.textContent = msg; },
    progress({ index, total, step, remainSec }) {
      const what = step.kind === 'warm' ? '준비(사진·셰이더 올리는 중)' : step.kind === 'base' ? '기준' : `${step.toggle.name} ${step.toggle.initial ? '끔' : '켬'}`;
      box.textContent = `측정 모드 #99 — ${index + 1}/${total} · ${what}\n남은 시간 약 ${Math.ceil(remainSec)}초 · 창을 건드리지 말고 기다려 주세요`;
    },
    done(markdown) {
      box.textContent = markdown + '\n\n';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '표 복사(PR 댓글에 붙이기)';
      btn.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(markdown); btn.textContent = '복사했습니다'; } catch { btn.textContent = '복사 실패 — 콘솔(F12)의 표를 쓰세요'; }
      });
      box.append(btn);
    },
  };
}

/** GPU 이름(가능하면). 측정 표 머리에 적는다 */
export function gpuName(gl) {
  try {
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  } catch { return '모름'; }
}
