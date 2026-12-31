// 달 표면 질감(#42)을 재질에 끼워 넣기: 돔 땅(sea.js)과 돔 바깥 실제 지형(moon-terrain.js)이 같은 uniform(같은 사진 한 장)을 나눠 씀.
// 재질의 색(color·정점 색)은 배율로 남고, 그 위에 regolithAlbedo(장면 위치)를 곱한다. 식은 regolith.js.
import * as THREE from 'three';
import { REGOLITH_GLSL } from './regolith.js';

export function createRegolith() {
  const uniforms = {
    uRegolithMap: { value: null },
    uRegolithOn: { value: 0 },
  };
  return {
    uniforms,
    /** 정사영상을 받으면 한 번. 거울 반복으로 사진 범위 밖(돔 안 해변)도 끊김 없이 이어짐 */
    setMap(tex) {
      tex.wrapS = THREE.MirroredRepeatWrapping;
      tex.wrapT = THREE.MirroredRepeatWrapping;
      tex.needsUpdate = true;
      uniforms.uRegolithMap.value = tex;
      uniforms.uRegolithOn.value = 1;
    },
    /** 재질에 끼워 넣기. 먼저 있던 onBeforeCompile(예: 물가 스워시 surf-shore.js)은 그대로 먼저 돈다 */
    apply(material) {
      const prev = material.onBeforeCompile;
      const prevKey = material.customProgramCacheKey;
      material.onBeforeCompile = (shader, renderer) => {
        prev?.call(material, shader, renderer);
        Object.assign(shader.uniforms, uniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vRegoWorld;')
          .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRegoWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
        // 첫 번째 color_fragment 바로 뒤(물가 젖은 모래·스워시보다 먼저)에 사진 색을 곱함
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>\nvarying vec3 vRegoWorld;\n${REGOLITH_GLSL}`)
          .replace(
            '#include <color_fragment>',
            '#include <color_fragment>\ndiffuseColor.rgb *= regolithAlbedo(vRegoWorld.xz, length(vRegoWorld - cameraPosition));',
          );
      };
      material.customProgramCacheKey = () => `${prevKey ? prevKey.call(material) : ''}|regolith`;
      material.needsUpdate = true;
    },
  };
}
