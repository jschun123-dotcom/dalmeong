// 별자리 선·이름 그리기 (#232 ③). 자료 정리는 constellations.js(순수), 여기는 three.js·DOM만.
// 선은 별과 같은 구(반지름 radius)에 구운 뒤 별과 같은 회전(하늘 시계)을 받음. 이름은 화면 위 작은 글자(DOM)로 매 프레임 자리만 바꿈.
import * as THREE from 'three';
import { mulMatVec } from './sky.js';
import { CONSTELLATION_LOOK, constellationVectors, labelShown, revealTarget, segmentsShown, stepReveal, twinkleAt } from './constellations.js';

const LINE_COLOR = [0.62, 0.72, 0.9]; // 옅은 푸른 회색(별빛보다 차분하게)

/** data = constellations.json, eqToScene = 구울 때의 적도 → 장면(별과 같은 것), parent = 이름 글자를 넣을 DOM */
export function createConstellations({ data, eqToScene, radius, parent = document.body }) {
  const { segs, labels } = constellationVectors(data);
  const pos = new Float32Array(segs.length * 6);
  segs.forEach(([a, b], i) => {
    const pa = mulMatVec(eqToScene, a), pb = mulMatVec(eqToScene, b);
    pos.set([pa[0] * radius, pa[1] * radius, pa[2] * radius, pb[0] * radius, pb[1] * radius, pb[2] * radius], i * 6);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  // 선마다 밝기(반짝임, #281): 색 = 기본색 × 밝기 × 반짝임. 박자는 선마다 고정된 다른 값(함께 깜빡이지 않게)
  const col = new Float32Array(segs.length * 6);
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  const phase = segs.map((_, i) => (i * 0.618034) % 1);
  geo.setDrawRange(0, 0);
  const mat = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const lines = new THREE.LineSegments(geo, mat);
  lines.frustumCulled = false;
  lines.renderOrder = -1; // 별과 같이 하늘 바로 위
  const look = { ...CONSTELLATION_LOOK };
  const tmp = new THREE.Color();
  const setLineAlpha = (a) => { look.lineAlpha = a; };
  let reveal = 0; // 보이는 정도 0~1(켜면 1 쪽으로, 끄면 0 쪽으로 천천히)
  let shownSegs = 0;
  function paintLines(tSec) {
    const n = shownSegs;
    for (let i = 0; i < n; i++) {
      const k = look.lineAlpha * twinkleAt(tSec, phase[i], look.twinkle, look.twinkleSec);
      tmp.setRGB(LINE_COLOR[0] * k, LINE_COLOR[1] * k, LINE_COLOR[2] * k, THREE.SRGBColorSpace); // 예전 한 색과 같은 밝기 곡선
      const r = tmp.r, g = tmp.g, b = tmp.b;
      col[i * 6] = r; col[i * 6 + 1] = g; col[i * 6 + 2] = b;
      col[i * 6 + 3] = r; col[i * 6 + 4] = g; col[i * 6 + 5] = b;
    }
    geo.attributes.color.needsUpdate = true;
  }

  const box = document.createElement('div');
  box.id = 'constellation-labels';
  box.setAttribute('aria-hidden', 'true');
  Object.assign(box.style, { position: 'fixed', inset: '0', pointerEvents: 'none', opacity: '0', transition: 'opacity 1.5s ease' });
  parent.append(box);
  const items = labels.map((l) => {
    const el = document.createElement('span');
    el.textContent = l.name;
    Object.assign(el.style, {
      position: 'absolute', left: '0', top: '0', font: '11px/1 system-ui, sans-serif', color: '#b9c6e0', whiteSpace: 'nowrap',
      textShadow: '0 0 3px #000', display: 'none', willChange: 'transform',
    });
    box.append(el);
    return { ...l, base: mulMatVec(eqToScene, l.eq), el, shown: false };
  });

  const v = new THREE.Vector3();
  let on = null;
  return {
    lines,
    /** 켜고 끄기(오른쪽 단추, #300). 바로 사라지지 않고 revealSec에 걸쳐 선이 하나씩 풀리며 꺼짐 */
    setOn(next) { on = !!next; },
    setLineAlpha,
    setLabelAlpha: (a) => { look.labelAlpha = a; },
    /** ?tune=1(#281): 반짝임 깊이·길이 */
    setTwinkle: (depth) => { look.twinkle = depth; },
    setTwinkleSec: (sec) => { look.twinkleSec = sec; },
    /**
     * 매 프레임: rotation = 별과 같은 회전(THREE.Matrix4, 구운 기준 → 지금), dt = 지난 프레임부터 초, tSec = 시계(초).
     * 켜면 넓게 볼 때도 선이 하나씩 이어지며 옅게 반짝, 이름도 함께(#300 — 예전 '망원 때만'(#281)은 뺌)
     */
    update(camera, rotation, width, height, dt = 0, tSec = 0) {
      if (!on && reveal === 0) return;
      reveal = stepReveal(reveal, revealTarget(on), dt, look.revealSec);
      const n = segmentsShown(reveal, segs.length);
      if (n !== shownSegs) { shownSegs = n; geo.setDrawRange(0, n * 2); }
      lines.visible = n > 0;
      if (n > 0) paintLines(tSec);
      const a = look.labelAlpha * reveal;
      box.style.opacity = String(a > 0.01 ? 1 : 0);
      for (const it of items) {
        v.set(it.base[0], it.base[1], it.base[2]).applyMatrix4(rotation);
        const dir = [v.x, v.y, v.z];
        v.multiplyScalar(radius).add(lines.position).project(camera); // #377 선 구의 가운데(눈)를 더함
        const show = a > 0.01 && labelShown(dir, [v.x, v.y, v.z]);
        if (show !== it.shown) { it.shown = show; it.el.style.display = show ? 'block' : 'none'; }
        if (!show) continue;
        const x = (v.x * 0.5 + 0.5) * width, y = (-v.y * 0.5 + 0.5) * height;
        it.el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
        it.el.style.opacity = String(a);
      }
    },
    stats: () => ({ on, segments: segs.length, reveal: +reveal.toFixed(3), shownSegs, labels: items.filter((i) => i.shown).length, ...look }),
  };
}
