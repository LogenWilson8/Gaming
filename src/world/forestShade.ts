import * as THREE from 'three';
import { SKY } from './sky';

/**
 * Bake the evergreen silhouettes into one single-channel light mask at load.
 * Project both the trees and the receiving snow along the sun onto the same
 * plane, so the shadow follows rolls in the terrain. One filtered read even
 * on phones, with no extra scene pass or camera-distance cut at the treeline.
 */
export function forestShade(forest: THREE.Group, frame: THREE.Group, ...snow: THREE.MeshStandardMaterial[]) {
  const w = 1024, h = 2048, pixels = new Uint8Array(w * h);
  const inverse = frame.matrixWorld.clone().invert();
  const sun = SKY.sunDir.clone().transformDirection(inverse);
  const up = new THREE.Vector3(0, 1, 0).transformDirection(inverse);
  const sx = sun.x / sun.y, sz = sun.z / sun.y;
  const dx = 2 * (up.x - up.y * sx), dz = 2 * (up.z - up.y * sz);
  const p = new THREE.Vector3();
  for (const obj of forest.children) {
    if (!(obj instanceof THREE.InstancedMesh) || !obj.userData.forest) continue;
    const m = obj.instanceMatrix.array;
    for (let i = 0; i < obj.count * 16; i += 16) {
      p.fromArray(m, i + 12).applyMatrix4(inverse);
      const x0 = (p.x - p.y * sx) * 2 + w / 2, z0 = (p.z - p.y * sz) * 2 + 220;
      const tall = m[i + 5] * 11, reach = Math.hypot(m[i], m[i + 2]) * 4.7;
      for (let j = 0; j <= 56; j++) {
        const f = j / 56, x = x0 + dx * tall * f, z = z0 + dz * tall * f;
        // A dark stem, with distinct tiers and narrow gaps at the bough tips.
        const r = f < 0.09 ? reach * 0.17 : 0.85 + reach * (1 - f ** 1.35) * (1 - (j % 5) * 0.115);
        for (let t = Math.max(0, Math.ceil(z - r)); t <= Math.min(h - 1, z + r); t++)
          for (let u = Math.max(0, Math.ceil(x - r)); u <= Math.min(w - 1, x + r); u++) {
            const d2 = (x - u) ** 2 + (z - t) ** 2;
            if (d2 < r * r) pixels[t * w + u] = Math.max(pixels[t * w + u], 255 * Math.min(1, (r * r - d2) / (2 * r)));
          }
      }
    }
  }
  const mask = new THREE.DataTexture(pixels, w, h, THREE.RedFormat);
  mask.generateMipmaps = true;
  mask.minFilter = THREE.LinearMipmapLinearFilter;
  mask.magFilter = THREE.LinearFilter;
  mask.needsUpdate = true;
  const project = new THREE.Vector2(sx, sz);
  for (const mat of snow) {
    mat.defines = { ...mat.defines, PRINT_SNOW: 1 };
    const compile = mat.onBeforeCompile, key = mat.customProgramCacheKey();
    mat.customProgramCacheKey = () => key + '-evergreen';
    mat.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      shader.uniforms.forestMask = { value: mask };
      shader.uniforms.sunSlope = { value: project };
      shader.vertexShader = 'varying vec2 vForest; uniform vec2 sunSlope;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', `#include <begin_vertex>
        vForest = ((position.xz - position.y * sunSlope) * 2.0 + vec2(512.0, 220.0)) / vec2(1024.0, 2048.0);`);
      shader.fragmentShader = 'varying vec2 vForest; uniform sampler2D forestMask;\n' + shader.fragmentShader.replace(
        '#include <lights_fragment_end>', `#include <lights_fragment_end>
        float canopy = texture2D(forestMask, vForest).r;
        reflectedLight.directDiffuse *= 1.0 - canopy * 0.95;
        reflectedLight.directSpecular *= 1.0 - canopy;
        reflectedLight.indirectDiffuse *= 1.0 - canopy * vec3(0.28, 0.12, 0.02);`);
    };
  }
}
