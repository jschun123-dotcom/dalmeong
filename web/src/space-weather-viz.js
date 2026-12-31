// 예보로 우주 날씨 보이기(#150, Q95): 태양풍 빛 ① + 자기장 막 ②. #202: 잔잔하면 둘 다 안 보이고 활동·폭풍 때만 아주 옅게(단계가 천천히 바뀌어 서서히). 지구 원판(earth.group)의 자식으로 붙여
// 원판 좌표(x 동쪽, y 북쪽, z 관측자 쪽)를 그대로 쓴다 → 해 방향 = 지구 낮밤 그림자와 같은 sunDisc(하나의 시계).
// 계산은 space-weather-geo.js. 비용: 막 메시 1개(64×40) + 빛기둥 메시 1개(32×1), 그림자·반사 없음.
import * as THREE from 'three';
import {
  BEAM, STREAM, approach, lookFor, needsReshape, magnetopauseR, magnetosphereFor, streamCount, streamSpeed, visRadius,
} from './space-weather-geo.js';

const THETA_MAX = 2.1; // 막을 그리는 범위(해 방향에서 약 120°까지 — 그 뒤 꼬리는 그리지 않음)
const RINGS = 40;
const SEGMENTS = 64;
const TAU_SEC = 20; // 태양풍·단계가 바뀔 때 따라가는 시간 상수(천천히)
// fix/perf-b(#170): 밝기가 이보다 작으면 안 보이는 것과 같아 그리지 않음(단계는 지수로 다가가 정확히 0이 안 되므로 문턱)
export const SW_VISIBLE_MIN = 1e-4;

const Y = new THREE.Vector3(0, 1, 0);

export function createSpaceWeatherViz({ radius }) {
  const group = new THREE.Group();
  group.name = 'space-weather';

  // ── ② 자기장 막: Shue 모양을 해 방향 축으로 돌린 면 ──
  const pts = Array.from({ length: RINGS + 1 }, () => new THREE.Vector2());
  const shellGeo = new THREE.LatheGeometry(pts, SEGMENTS);
  const shellMat = new THREE.ShaderMaterial({
    uniforms: { uGlow: { value: 0 }, uColor: { value: new THREE.Color() }, uLen: { value: 1 } },
    vertexShader: /* glsl */ `
      varying vec3 vN; varying vec3 vView; varying float vAxial;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vN = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        vAxial = position.y; // 막의 축(해 방향) 좌표
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uGlow; uniform vec3 uColor; uniform float uLen;
      varying vec3 vN; varying vec3 vView; varying float vAxial;
      void main() {
        float rim = pow(1.0 - abs(dot(normalize(vN), normalize(vView))), 3.0); // 비스듬히 볼수록(테두리) 밝음
        float day = smoothstep(-0.6, 1.0, vAxial / uLen); // 해 쪽(눌리는 곳)이 더 밝고 꼬리 쪽은 사라짐
        gl_FragColor = vec4(uColor * uGlow * rim * day, 1.0);
      }`,
    side: THREE.DoubleSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const shell = new THREE.Mesh(shellGeo, shellMat);
  shell.renderOrder = 2;
  group.add(shell);

  function setShellShape(r0, alpha) {
    for (let i = 0; i <= RINGS; i++) {
      const th = (THETA_MAX * i) / RINGS;
      const r = visRadius(magnetopauseR(th, r0, alpha)) * radius;
      pts[i].set(Math.max(1e-3, r * Math.sin(th)), r * Math.cos(th)); // (축에서 거리, 축 방향)
    }
    // Codex c7983a2 ①: 새 속성으로 갈아 끼우면 이전 GPU 버퍼가 남아 갱신할 때마다 쌓임 → 같은 크기의 기존 배열에 값만 옮겨 담고 needsUpdate.
    // 점 수(RINGS + 1)·SEGMENTS가 같으므로 꼭짓점 수·삼각형(index)은 그대로. g는 계산용(그리지 않아 GPU에 올라가지 않음)
    const g = new THREE.LatheGeometry(pts, SEGMENTS);
    for (const name of ['position', 'normal']) {
      const attr = shellGeo.getAttribute(name);
      attr.array.set(g.getAttribute(name).array);
      attr.needsUpdate = true;
    }
    g.dispose();
    shellMat.uniforms.uLen.value = visRadius(r0) * radius;
  }

  // ── ① 태양풍 빛(#202, 사람 11/21 15시): 선(흐름 띠) 대신 해 쪽에서 막의 코까지 오는 부드러운 햇살 같은 빛기둥 하나.
  // 해 방향 축(+y) 원기둥, 정면으로 볼수록 밝고 가장자리는 스러짐(빛줄기처럼), 밝기 무늬만 천천히 흘러감. 막 코(uEnd) 앞에서 사라짐.
  // 비용: 원기둥 메시 1개(32×1), 매 프레임 CPU 계산 없음. 밝기 식은 beamBrightness(space-weather-geo.js)와 같음
  const beamGeo = new THREE.CylinderGeometry(BEAM.width * radius, BEAM.width * radius, 1, 32, 1, true);
  beamGeo.translate(0, 0.5, 0); // y 0~1 → 셰이더에서 축 위치(uEnd ~ start)로
  const beamMat = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color() }, uGlow: { value: 0 }, uFlow: { value: 0 }, uEnd: { value: 1 }, uScale: { value: radius } },
    vertexShader: /* glsl */ `
      uniform float uEnd; uniform float uScale;
      varying float vA; varying vec3 vN; varying vec3 vView;
      void main() {
        vA = mix(uEnd, ${BEAM.start.toFixed(2)}, position.y); // 축 위치(지구 반지름)
        vec3 p = vec3(position.x, vA * uScale, position.z);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * normal);
        vView = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor; uniform float uGlow; uniform float uFlow; uniform float uEnd;
      varying float vA; varying vec3 vN; varying vec3 vView;
      void main() {
        float edge = clamp(min((${BEAM.start.toFixed(2)} - vA) / ${BEAM.fadeInRe.toFixed(2)}, (vA - uEnd) / ${BEAM.fadeOutRe.toFixed(2)}), 0.0, 1.0);
        float wave = 0.5 + 0.5 * cos(6.2831853 * (vA + uFlow) / ${BEAM.wavelengthRe.toFixed(2)});
        float soft = pow(abs(dot(normalize(vN), normalize(vView))), 2.0); // 기둥 가운데를 지나 볼수록 밝고 테두리는 스러짐
        gl_FragColor = vec4(uColor * uGlow * soft * edge * (${(1 - BEAM.contrast).toFixed(2)} + ${BEAM.contrast.toFixed(2)} * wave), 1.0);
      }`,
    side: THREE.DoubleSide,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const beam = new THREE.Mesh(beamGeo, beamMat);
  beam.frustumCulled = false;
  beam.renderOrder = 2;
  group.add(beam);
  let flow = 0;
  const s = new THREE.Vector3(0, 0, 1);
  const state = { speedKms: NaN, densityCc: NaN, bzNt: NaN, level: NaN, r0: 0, alpha: 0, drawn: null, density: 0, real: false };

  return {
    group,
    /** sunDisc: 원판 좌표 해 방향, wind: windFor() 결과, level: 예보 단계 0~2, reduced: 움직임 줄이기 */
    update(dt, { sunDisc, wind, level, reduced, immediate = false }) {
      // 태양풍·단계는 천천히 따라감
      // 측정 투어만 즉시 맞춤: 짧은 구간에서 이전 단계의 빛·막을 재지 않도록.
      state.speedKms = immediate ? wind.speedKms : approach(state.speedKms, wind.speedKms, dt, TAU_SEC);
      state.densityCc = immediate ? wind.densityCc : approach(state.densityCc, wind.densityCc, dt, TAU_SEC);
      state.bzNt = immediate ? wind.bzNt : approach(state.bzNt, wind.bzNt, dt, TAU_SEC);
      state.level = immediate ? level : approach(state.level, level, dt, TAU_SEC);
      state.real = wind.real;
      const m = magnetosphereFor({ speedKms: state.speedKms, densityCc: state.densityCc, bzNt: state.bzNt });
      state.r0 = m.r0;
      state.alpha = m.alpha;
      if (needsReshape(state.drawn, m)) { setShellShape(m.r0, m.alpha); state.drawn = { r0: m.r0, alpha: m.alpha }; } // r0·alpha 둘 다 봄

      s.set(sunDisc[0], sunDisc[1], sunDisc[2]).normalize();
      shell.quaternion.setFromUnitVectors(Y, s);

      const look = lookFor(state.level);
      shellMat.uniforms.uGlow.value = look.shell;
      shell.visible = look.shell > SW_VISIBLE_MIN; // fix/perf-b: 밝기가 거의 0이면 그리기 목록에서 뺌(잔잔). 단계가 천천히 오르면 그때 다시
      shellMat.uniforms.uColor.value.setRGB(...look.shellColor);
      beamMat.uniforms.uColor.value.setRGB(...look.color);

      state.density = streamCount(state.densityCc) / STREAM.max; // 밀도 → 빛 진하기(0.15~1)
      beamMat.uniforms.uGlow.value = look.stream * state.density * BEAM.gain; // 잔잔이면 look.stream = 0 → 안 보임
      beam.visible = beamMat.uniforms.uGlow.value > SW_VISIBLE_MIN;
      beamMat.uniforms.uEnd.value = visRadius(state.r0); // 막의 코(해 쪽 끝) 앞에서 사라짐
      if (!reduced) flow += streamSpeed(state.speedKms) * dt; // 움직임 줄이기: 흐름 멈춤(빛은 그대로)
      beamMat.uniforms.uFlow.value = flow % BEAM.wavelengthRe;
      beam.quaternion.copy(shell.quaternion);
    },    setVisible(on) { group.visible = on; },
    stats: () => ({
      visible: group.visible, real: state.real, speedKms: +state.speedKms.toFixed(0), densityCc: +state.densityCc.toFixed(1),
      bzNt: +state.bzNt.toFixed(1), level: +state.level.toFixed(2), r0Re: +state.r0.toFixed(2), flowDensity: +state.density.toFixed(2), drawn: state.drawn && { r0: +state.drawn.r0.toFixed(3), alpha: +state.drawn.alpha.toFixed(4) },
    }),
  };
}
