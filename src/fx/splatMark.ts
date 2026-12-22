import * as THREE from 'three';

/** Size of the mark (m), seconds it stays and fades, and how far off the contact plane it still shades (m). */
const WIDE = 2, TALL = 2.3, HOLD = 7, FADE = 1.5, REACH = 1.9;
const W = 128, H = 148;

const seg = (x: number, y: number, ax: number, ay: number, bx: number, by: number, r: number) => {
  const dx = bx - ax, dy = by - ay;
  const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - dx * t, y - ay - dy * t) - r;
};
/** Distance (m) to a spread-eagled rider with the board under the boots, feet at y = 0. */
function rider(px: number, y: number) {
  const x = Math.abs(px);
  return Math.min(
    seg(x, y, 0, 1.72, 0, 1.8, 0.135), // head and beanie
    seg(x, y, 0, 1.0, 0, 1.4, 0.21), // body
    seg(x, y, 0.16, 1.47, 0.45, 1.5, 0.075), seg(x, y, 0.45, 1.5, 0.66, 1.78, 0.066), seg(x, y, 0.67, 1.8, 0.68, 1.84, 0.085), // arms and gloves
    seg(x, y, 0.1, 0.92, 0.27, 0.5, 0.115), seg(x, y, 0.27, 0.5, 0.28, 0.16, 0.1), // legs
    seg(x, y, 0, 0.06, 0.74, 0.06, 0.055), // board
  );
}

/** Red = depth of the dent, green = pushed-up rim, blue and alpha = slope of the surface across and up. */
function silhouette() {
  const data = new Uint8Array(W * H * 4), h = new Float32Array(W * H);
  const smooth = THREE.MathUtils.smoothstep;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const d = rider(((i + 0.5) / W - 0.5) * WIDE, ((j + 0.5) / H) * TALL - 0.12);
    const k = j * W + i, dent = 1 - smooth(d, -0.06, 0.012), rim = smooth(d, 0, 0.02) * (1 - smooth(d, 0.02, 0.07));
    h[k] = rim * 0.35 - dent;
    data[k * 4] = dent * 255;
    data[k * 4 + 1] = rim * 255;
  }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const k = j * W + i;
    const gx = h[j * W + Math.min(W - 1, i + 1)] - h[j * W + Math.max(0, i - 1)];
    const gy = h[Math.min(H - 1, j + 1) * W + i] - h[Math.max(0, j - 1) * W + i];
    data[k * 4 + 2] = THREE.MathUtils.clamp(128 + gx * 127, 0, 255);
    data[k * 4 + 3] = THREE.MathUtils.clamp(128 + gy * 127, 0, 255);
  }
  const t = new THREE.DataTexture(data, W, H);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/**
 * The rider-shaped dent left on a trunk or a wall. It is shading inside the
 * obstacle's own material, so it lies exactly on the surface that was hit,
 * adds no geometry or draw calls, and there is only ever one. Colliders and
 * meshes stay as they are.
 */
export class SplatMark {
  private readonly uniforms = {
    splatMap: { value: silhouette() as THREE.Texture },
    /** World to mark space: x and y run 0..1 over the silhouette, z is metres off the contact plane. */
    splatFrame: { value: new THREE.Matrix4() },
    splatOut: { value: new THREE.Vector3(0, 0, 1) },
    splatAcross: { value: new THREE.Vector3(1, 0, 0) },
    splatUp: { value: new THREE.Vector3(0, 1, 0) },
    splatOn: { value: 0 },
  };
  private age = -1;
  private readonly foot = new THREE.Vector3();

  get visible() { return this.uniforms.splatOn.value > 0; }

  /** Let these materials take the mark. Call once, before their first render. */
  attach(materials: readonly THREE.MeshStandardMaterial[]) {
    for (const m of materials) {
      const before = m.onBeforeCompile, key = m.customProgramCacheKey();
      m.onBeforeCompile = (shader, renderer) => {
        before.call(m, shader, renderer);
        Object.assign(shader.uniforms, this.uniforms);
        shader.vertexShader = shader.vertexShader
          .replace('#include <common>', '#include <common>\nvarying vec3 vSplat;\nvarying vec3 vSplatN;\nuniform mat4 splatFrame;')
          .replace('#include <project_vertex>', `#include <project_vertex>
            vec4 splatP = vec4(transformed, 1.0);
            vec3 splatN = objectNormal;
            #ifdef USE_INSTANCING
              splatP = instanceMatrix * splatP;
              splatN = mat3(instanceMatrix) * splatN;
            #endif
            vSplat = (splatFrame * modelMatrix * splatP).xyz;
            vSplatN = mat3(modelMatrix) * splatN;`);
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <common>', `#include <common>
            varying vec3 vSplat;
            varying vec3 vSplatN;
            uniform sampler2D splatMap;
            uniform float splatOn;
            uniform vec3 splatOut, splatAcross, splatUp;`)
          .replace('#include <color_fragment>', `#include <color_fragment>
            vec4 splat = vec4(0.0, 0.0, 0.5, 0.5);
            float splatW = 0.0;
            if (splatOn > 0.0 && all(greaterThan(vSplat, vec3(0.0, 0.0, -0.35))) && all(lessThan(vSplat, vec3(1.0, 1.0, ${REACH.toFixed(2)})))) {
              // Only the side that was hit.
              splatW = splatOn * smoothstep(0.02, 0.3, dot(normalize(vSplatN), splatOut));
              splat = texture2D(splatMap, vSplat.xy);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.24, splat.r * splatW);
              diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 1.5 + 0.06, splat.g * splatW);
            }`)
          .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
            totalEmissiveRadiance *= 1.0 - 0.7 * splat.r * splatW; // lit windows
          `)
          .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
            if (splatW > 0.0) {
              vec2 splatSlope = (splat.ba - 0.5) * 5.0 * splatW;
              normal = normalize(normal - (viewMatrix * vec4(splatAcross * splatSlope.x + splatUp * splatSlope.y, 0.0)).xyz);
            }`);
      };
      m.customProgramCacheKey = () => key + '|splat';
      m.needsUpdate = true;
    }
  }

  /** Press the rider into a surface: `at` on the surface at hip height, `n` out of it, `up` along the rider. */
  stamp(at: THREE.Vector3, n: THREE.Vector3, up: THREE.Vector3, hip: number) {
    const u = this.uniforms;
    const out = u.splatOut.value.copy(n).normalize();
    const top = u.splatUp.value.copy(up).addScaledVector(out, -up.dot(out)).normalize();
    const across = u.splatAcross.value.crossVectors(top, out).normalize();
    // Lower left corner of the mark.
    const o = this.foot.copy(at).addScaledVector(top, -hip - 0.12).addScaledVector(across, -WIDE / 2);
    u.splatFrame.value.set(
      across.x / WIDE, across.y / WIDE, across.z / WIDE, -across.dot(o) / WIDE,
      top.x / TALL, top.y / TALL, top.z / TALL, -top.dot(o) / TALL,
      out.x, out.y, out.z, -out.dot(o),
      0, 0, 0, 1,
    );
    u.splatOn.value = 1;
    this.age = 0;
  }

  update(dt: number) {
    if (this.age < 0) return;
    this.age += dt;
    this.uniforms.splatOn.value = 1 - THREE.MathUtils.smoothstep(this.age, HOLD, HOLD + FADE);
    if (this.age > HOLD + FADE) this.clear();
  }

  clear() {
    this.age = -1;
    this.uniforms.splatOn.value = 0;
  }
}
