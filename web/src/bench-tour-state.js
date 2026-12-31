// 측정 투어 전용: 이전 구간의 걷기·점프·망원이 다음 구도의 시작값에 섞이지 않게 한다.
import { createMotionState } from './motion.js';
import { createViewState } from './view.js';

export function resetTourMotion({ walk, view, pressed }, { x = 0, z = 0, yaw = 0, mode = 'third' } = {}, groundAt) {
  pressed.clear();
  Object.assign(walk, createMotionState(x, z, groundAt(x, z, yaw)));
  Object.assign(view, createViewState(mode));
}

export function resetTourLook(look, orbit, { yaw, pitch, fov }) {
  Object.assign(look, { yaw, pitch, targetYaw: yaw, targetPitch: pitch, fov, targetFov: fov, velYaw: 0, velPitch: 0, dragging: false, sinceMove: 0 });
  Object.assign(orbit, { yaw: 0, pitch: 0, active: false, from: null, t: 0 });
}
