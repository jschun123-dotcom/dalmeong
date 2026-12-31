// 달 라디오 우주 날씨 소리(#49 ①): 실제 자기권 코러스 녹음(Van Allen Probes, NASA/University of Iowa)을 낮게 깔고,
// 활동·폭풍이면 가끔 휘슬러 한 번. 음량은 예보 단계 level(바다와 같은 신호)을 따라 수 초에 걸쳐 바뀐다.
// 숫자는 storm-feel.js(순수 함수, 테스트). 여기서는 Web Audio만 한다. 소리 장치는 사용자 클릭 뒤에만 만든다.
import { SOUND, chorusGain, feelParams, loopSchedule, nextGapSec, rng } from './storm-feel.js';
import { SPACE_SOUND } from './sources.js';

/**
 * @param {{ context: () => AudioContext|null, output?: AudioNode|(() => AudioNode|null)|null, seed?: number }} opts
 *   context: 소리 장치(처음 쓸 때 만들어 돌려줌, 오디오를 못 쓰면 null), output: 이어 붙일 곳(달 라디오 채널, 또는 그것을 돌려주는 함수). 없으면 스피커
 */
export function createSpaceWeatherSound({ context, output, seed = 82 }) {
  let ctx = null;
  let gain = null;
  let chorus = null; // AudioBuffer
  let whistler = null;
  let started = false;
  let enabled = true;
  let channel = 1;
  let level = 0;
  let loopTimer = 0;
  let origin = 0;
  let nextIdx = 0;
  let whistleIn = null; // 다음 휘슬러까지 남은 초
  const r = rng(seed);

  async function load(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    return ctx.decodeAudioData(await res.arrayBuffer());
  }

  // 코러스: 같은 녹음을 겹쳐 이어 틀기(조각마다 시작 위치를 조금씩 달리해 반복이 덜 들리게)
  function scheduleChorus() {
    const len = chorus.duration;
    const now = ctx.currentTime;
    for (;;) {
      const { start, fade } = loopSchedule(origin, len, nextIdx);
      if (start > now + 8) break;
      nextIdx += 1;
      if (start + len < now) continue; // 탭이 숨어 늦은 조각은 건너뜀
      const src = ctx.createBufferSource();
      src.buffer = chorus;
      src.playbackRate.value = 0.96 + r() * 0.08; // 조각마다 아주 조금 다른 높이
      const env = ctx.createGain();
      const at = Math.max(start, now);
      env.gain.setValueAtTime(0, at);
      env.gain.linearRampToValueAtTime(1, at + fade);
      env.gain.setValueAtTime(1, start + len - fade);
      env.gain.linearRampToValueAtTime(0, start + len);
      src.connect(env).connect(gain);
      src.start(at, at - start);
      src.stop(start + len + 0.05);
    }
  }

  function playWhistle() {
    if (!whistler) return;
    const src = ctx.createBufferSource();
    src.buffer = whistler;
    const env = ctx.createGain();
    const now = ctx.currentTime;
    const len = Math.min(whistler.duration, 12);
    const off = r() * Math.max(0, whistler.duration - len); // 긴 녹음에서 한 토막만
    env.gain.setValueAtTime(0, now);
    env.gain.linearRampToValueAtTime(SOUND.whistleGain, now + 2);
    env.gain.setValueAtTime(SOUND.whistleGain, now + len - 3);
    env.gain.linearRampToValueAtTime(0, now + len);
    src.connect(env).connect(gain);
    src.start(now, off);
    src.stop(now + len + 0.05);
  }

  let lastTarget = null;
  function applyGain(tc = SOUND.rampSec, force = true) {
    if (!gain) return;
    const target = chorusGain(level, channel, enabled);
    if (!force && lastTarget !== null && Math.abs(target - lastTarget) < 0.002) return; // 매 프레임 예약을 쌓지 않음
    lastTarget = target;
    gain.gain.setTargetAtTime(target, ctx.currentTime, tc);
  }

  return {
    /** 사용자 클릭 안에서 부름. 녹음을 받아 천천히(8초) 시작 */
    async start() {
      if (started) return;
      started = true;
      try {
        ctx = context();
        if (!ctx) { started = false; return; } // 오디오를 못 쓰는 브라우저: 조용히
        gain = ctx.createGain();
        gain.gain.value = 0;
        const out = typeof output === 'function' ? output() : output;
        gain.connect(out ?? ctx.destination);
        chorus = await load(SPACE_SOUND.chorus.url);
        whistler = await load(SPACE_SOUND.whistler.url).catch(() => null); // 휘슬러가 없어도 코러스는
        origin = ctx.currentTime + 0.1;
        scheduleChorus();
        loopTimer = setInterval(scheduleChorus, 2000);
        applyGain(8 / 3); // 처음엔 8초쯤에 걸쳐 들리게
      } catch (e) {
        console.warn('우주 날씨 소리를 못 엶', e);
      }
    },
    /** 매 프레임: 예보 단계 level(0~2). 휘슬러는 활동·폭풍일 때 드물게 */
    update(dt, lv) {
      level = Number.isFinite(lv) ? lv : 0;
      if (!gain || !chorus) return;
      applyGain(SOUND.rampSec, false);
      const perMin = enabled ? feelParams(level).whistlePerMin : 0;
      if (!(perMin > 0)) { whistleIn = null; return; }
      if (whistleIn === null) whistleIn = nextGapSec(perMin, r(), SOUND.minWhistleGapSec);
      whistleIn -= dt;
      if (whistleIn <= 0) {
        playWhistle();
        whistleIn = nextGapSec(perMin, r(), SOUND.minWhistleGapSec);
      }
    },
    /** 채널 음량(0~1, 슬라이더 제곱 곡선 뒤 값) */
    setChannel(v) { channel = v; applyGain(0.3); },
    setEnabled(on) { enabled = !!on; applyGain(on ? 3 : 1); },
    stop() { clearInterval(loopTimer); },
    stats: () => ({ started, enabled, loaded: !!chorus, gain: gain ? +gain.gain.value.toFixed(4) : 0, target: +chorusGain(level, channel, enabled).toFixed(4) }),
  };
}
