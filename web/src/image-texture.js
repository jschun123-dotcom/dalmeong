// 사진 텍스처를 그리기 밖에서 풀어 두고 받기(#170 최적화, 사람 11/23 23:5x '낮음·중간').
// 보통 방법(THREE.TextureLoader)은 사진을 처음 GPU에 올리는 프레임에 풀기(JPEG 해독)·뒤집기를 그리기 스레드에서 해서 그 프레임이 멈춤.
// 화면 시각이 95배로 흐르므로 지구 구름·히마와리(약 6초마다)·해 SDO 사진이 계속 새로 올라와 3인칭 돌아보기·걷기·지구 망원 때
// 가끔 끊김(p95 65~70 ms, 사람 측정 11/23)의 후보 [추론]. 은하수(#170, main.js loadPanorama)와 같은 방법:
// createImageBitmap으로 미리 풀고 위아래를 뒤집어 두어 flipY는 끔 → 보통 방법과 같은 방향·색. 안 되는 브라우저는 보통 방법.
import * as THREE from 'three';

export const BITMAP_OPTIONS = { imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'default' };

/**
 * url → THREE.Texture 약속. 시험용 바꿔 끼우기: fetchImpl·createBitmap(없으면 보통 방법), fallbackLoad(url) → 약속
 */
export function loadImageTexture(url, {
  fetchImpl = globalThis.fetch?.bind(globalThis),
  createBitmap = typeof globalThis.createImageBitmap === 'function' ? globalThis.createImageBitmap.bind(globalThis) : null,
  fallbackLoad = (u) => new THREE.TextureLoader().loadAsync(u),
} = {}) {
  if (!createBitmap || !fetchImpl) return fallbackLoad(url);
  return Promise.resolve()
    .then(() => fetchImpl(url))
    .then((r) => (r.ok ? r.blob() : Promise.reject(new Error(String(r.status)))))
    .then((blob) => createBitmap(blob, BITMAP_OPTIONS))
    .then((bitmap) => {
      const tex = new THREE.Texture(bitmap);
      tex.flipY = false; // 이미 뒤집어 둠
      tex.needsUpdate = true;
      const dispose = tex.dispose.bind(tex);
      tex.dispose = () => { dispose(); bitmap.close?.(); }; // 버릴 때 풀어 둔 사진 메모리도 바로 돌려줌
      return tex;
    });
}
