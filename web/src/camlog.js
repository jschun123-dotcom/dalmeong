// 카메라 진단 기록 ?camlog=1 (11/22 #202 ⑥): 마우스 이동값(쓴 것·버린 것)과 시선·몸·고개·둘레 각도를 최근 것만 모아 두고
// 화면 구석 '기록 복사' 버튼으로 클립보드에 복사한다 — 사람이 "튀었다" 할 때 그 직전 기록을 이슈에 붙이기 위해.
// 주소에 camlog=1이 없으면 아무것도 만들지 않는다(평소 비용 0).

const DEG = 180 / Math.PI;

export const CAMLOG = {
  max: 3000, // 남겨 둘 줄 수(넘으면 오래된 것부터 버림)
  frameEveryMs: 50, // 각도 기록 간격(입력은 올 때마다)
  jumpDeg: 5, // 한 프레임에 카메라 각도가 이보다 크게 바뀌면 'jump' 줄을 따로 남김
};

export const camlogEnabled = (search) => new URLSearchParams(search ?? '').get('camlog') === '1';

const r1 = (v) => (Number.isFinite(v) ? Math.round(v * 10) / 10 : v);

/** now() = 밀리초 시계(시험에서 바꿔 끼움) */
export function createCamLog({ now = () => performance.now(), max = CAMLOG.max } = {}) {
  const t0 = now();
  const lines = [];
  let lastFrameAt = -Infinity;
  let prevCam = null;
  const add = (o) => {
    lines.push({ t: Math.round(now() - t0), ...o });
    if (lines.length > max) lines.splice(0, lines.length - max);
  };
  return {
    /** 입력 한 번: { ev: 'down'|'move'|'drop'|'up', kind, dx?, dy? } */
    input(entry) {
      add({ ...entry, dx: r1(entry.dx), dy: r1(entry.dy) });
    },
    /** 매 프레임 각도(라디안). 간격마다 한 줄, 카메라가 jumpDeg 넘게 튀면 그때도 한 줄 */
    frame({ yaw, pitch, targetYaw, targetPitch, camYaw, camPitch, body, head, headRel, orbitYaw, view, blend }) {
      const t = now();
      const jump = prevCam && (Math.abs(camYaw - prevCam.yaw) * DEG > CAMLOG.jumpDeg || Math.abs(camPitch - prevCam.pitch) * DEG > CAMLOG.jumpDeg);
      prevCam = { yaw: camYaw, pitch: camPitch };
      if (!jump && t - lastFrameAt < CAMLOG.frameEveryMs) return;
      lastFrameAt = t;
      add({
        ev: jump ? 'jump' : 'frame',
        yaw: r1(yaw * DEG), pitch: r1(pitch * DEG), tYaw: r1(targetYaw * DEG), tPitch: r1(targetPitch * DEG),
        cam: [r1(camYaw * DEG), r1(camPitch * DEG)], body: r1(body * DEG), head: r1(head * DEG), rel: r1(headRel * DEG),
        orbit: r1(orbitYaw * DEG), view, blend: r1(blend),
      });
    },
    get size() {
      return lines.length;
    },
    /** 복사할 글: 첫 줄 설명 + 한 줄에 하나씩 JSON(각도는 도) */
    text(meta = {}) {
      return [JSON.stringify({ camlog: 1, ...meta }), ...lines.map((l) => JSON.stringify(l))].join('\n');
    },
  };
}

/** 화면 구석 '기록 복사' 버튼. 복사가 막힌 브라우저면 글을 고를 수 있는 칸으로 보여 줌 */
export function mountCamLogButton(log, meta = () => ({}), doc = document) {
  const btn = doc.createElement('button');
  btn.type = 'button';
  btn.textContent = '기록 복사';
  btn.style.cssText = 'position:fixed;left:8px;bottom:8px;z-index:50;font:12px sans-serif;padding:4px 10px;opacity:.7;cursor:pointer';
  btn.addEventListener('click', async () => {
    const text = log.text(meta());
    try {
      await navigator.clipboard.writeText(text);
      btn.textContent = `복사됨(${log.size}줄)`;
    } catch {
      const ta = doc.createElement('textarea');
      ta.value = text;
      ta.style.cssText = 'position:fixed;left:8px;bottom:40px;width:60vw;height:40vh;z-index:50';
      doc.body.append(ta);
      ta.select();
      btn.textContent = '아래 글을 복사하세요';
    }
    setTimeout(() => { btn.textContent = '기록 복사'; }, 2000);
  });
  doc.body.append(btn);
  return btn;
}
