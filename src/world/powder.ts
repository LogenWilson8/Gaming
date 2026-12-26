import * as THREE from 'three';
import { fbm, valueNoise } from './noise';
import { SKY } from './sky';

const ss = THREE.MathUtils.smoothstep;

/** How deep the loose snow lies (m): groomed lanes, then the range the wind leaves elsewhere. Shin deep at most. */
export const POWDER = { groomed: 0.055, thin: 0.13, drift: 0.2, max: 0.33 };

/** Drawn before everything else on the ground, so a trench can be cut into it (see SnowTrail). */
export const GROUND_ORDER = -3;

/** 0 inside a rectangle, 1 from `ease` metres outside it. */
export function clearOf(x: number, z: number, x0: number, x1: number, z0: number, z1: number, ease = 4) {
  return ss(Math.hypot(Math.max(x0 - x, 0, x - x1), Math.max(z0 - z, 0, z - z1)), 0, ease);
}

/**
 * Loose snow at a point: wind drifts lying across the slope with soft scoops between them.
 * `loose` 0 is a groomed lane, 1 is untouched snow. `clear` 0 is bare: at a lip, a rail, a box or a wall.
 */
export function drifted(x: number, z: number, loose: number, clear: number) {
  if (clear <= 0) return 0;
  // Crests are sharp on top and scooped between, longer along the wind than across it. Broad noise decides where they stand.
  const a = x * 0.94 + z * 0.34, b = z * 0.94 - x * 0.34;
  const crest = 1 - Math.abs(2 * fbm(a * 0.075 + 3, b * 0.17, 2, 61) - 1);
  const pillow = valueNoise(x * 0.36 + 5, z * 0.36, 71);
  const drift = (crest * crest * 1.1 - 0.35) * (0.45 + 0.9 * fbm(x * 0.035, z * 0.035 + 4, 2, 67)) + pillow * 0.42;
  const deep = POWDER.thin + POWDER.drift * THREE.MathUtils.clamp(drift, 0, 1);
  return Math.min(POWDER.max, THREE.MathUtils.lerp(POWDER.groomed, deep, loose)) * clear;
}

/**
 * The bed of loose snow over a trail's ground. Looks only: the riding surface and its
 * collider stay where they were, and the drawn snow stands above them by its depth.
 * No extra mesh and no extra draw, the ground's own points are raised once at load.
 */
export class Powder {
  /** Up from the slope (world): the way the bed is raised. */
  readonly up = new THREE.Vector3(0, 1, 0);
  /** Set by `sample`: how far the riding surface is above the point along `up`, and how deep the snow on it is (m). */
  rise = 0;
  depth = 0;
  private readonly ground: Float32Array;
  private readonly deep: Float32Array;
  private readonly sin: number;
  private readonly cos: number;
  private readonly nx: number;
  private readonly nz: number;
  private readonly width: number;
  private readonly length: number;
  private readonly z0: number;

  /** Raises `geo`. Take the collider's copy of it first. `pitch` is the slope's angle (rad). */
  constructor(geo: THREE.PlaneGeometry, pitch: number, depthAt: (x: number, z: number) => number) {
    const pos = geo.getAttribute('position'), n = pos.count, g = geo.parameters;
    this.sin = Math.sin(pitch);
    this.cos = Math.cos(pitch);
    this.up.set(0, this.cos, this.sin);
    this.nx = g.widthSegments;
    this.nz = g.heightSegments;
    this.width = g.width;
    this.length = g.height;
    this.z0 = pos.getZ(0);
    this.ground = new Float32Array(n);
    this.deep = new Float32Array(n);
    const loose = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const y = pos.getY(i), d = depthAt(pos.getX(i), pos.getZ(i));
      this.ground[i] = y;
      pos.setY(i, y + d);
      // From what is really drawn, so a track meets it exactly.
      this.deep[i] = pos.getY(i) - y;
      loose[i] = ss(d, POWDER.groomed, POWDER.thin);
    }
    geo.setAttribute('loose', new THREE.BufferAttribute(loose, 1));
  }

  /** Bake the drifts' own light into the ground's colours: the side facing the sun stays warm, the lee side and the scoops go blue. */
  shade(geo: THREE.PlaneGeometry) {
    const col = geo.getAttribute('color') as THREE.BufferAttribute, d = this.deep, row = this.nx + 1;
    const cx = this.width / this.nx, cz = this.length / this.nz, sun = SKY.sunDir;
    for (let j = 1; j < this.nz; j++) for (let i = 1; i < this.nx; i++) {
      const k = j * row + i;
      if (!d[k]) continue;
      const lean = -((d[k + 1] - d[k - 1]) / (2 * cx)) * sun.x - ((d[k + row] - d[k - row]) / (2 * cz)) * sun.z;
      const scoop = (d[k + 1] + d[k - 1] + d[k + row] + d[k - row]) / 4 - d[k];
      const dark = THREE.MathUtils.clamp(0.01 - lean * 6.7 + scoop * 3.8, -0.1, 0.55);
      col.setXYZ(k, col.getX(k) * (1 - dark), col.getY(k) * (1 - dark * 0.72), col.getZ(k) * (1 - dark * 0.3));
    }
  }

  /** Look up the snow at a world point. False off the ground mesh, or where something else is underfoot. */
  sample(p: THREE.Vector3, reach = 0.3) {
    this.rise = this.depth = 0;
    const y = p.y * this.cos + p.z * this.sin, z = p.z * this.cos - p.y * this.sin;
    const u = (p.x / this.width + 0.5) * this.nx, v = ((z - this.z0) / this.length) * this.nz;
    if (!(u >= 0 && v >= 0 && u < this.nx && v < this.nz)) return false;
    const ix = Math.floor(u), iz = Math.floor(v), fx = u - ix, fz = v - iz;
    const a = iz * (this.nx + 1) + ix, b = a + this.nx + 1, low = fx + fz <= 1;
    // The same triangle the mesh draws there: weights of its three corners.
    const i = low ? a : b + 1, wj = low ? fx : 1 - fx, wk = low ? fz : 1 - fz, j = low ? a + 1 : b, k = low ? b : a + 1, w = 1 - wj - wk;
    const rise = this.ground[i] * w + this.ground[j] * wj + this.ground[k] * wk - y;
    if (Math.abs(rise) > reach) return false;
    this.rise = rise;
    this.depth = this.deep[i] * w + this.deep[j] * wj + this.deep[k] * wk;
    return true;
  }

  /** Depth of the loose snow at a point on the ground (m), 0 where there is none. */
  at(p: THREE.Vector3) {
    return this.sample(p) ? this.depth : 0;
  }
}

/** Untouched snow has no groomer ridges: soft, matte and a little brighter, with its own slow lumps. */
export function addPowderLook(mat: THREE.MeshStandardMaterial) {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float loose; varying float vLoose;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoose = loose;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vLoose;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        // G holds crumbs without groomer ridges. A soft field in alpha
        // crosses the 6 m passes diagonally, breaking up repeated highlights.
        vec2 wind = texture2D(normalMap, mat2(0.13, 0.28, 0.28, -0.13) * vNormalMapUv + 0.37).ga - 0.5;
        // Wind-carved lips in the powder. A second octave breaks the regular
        // groomer pattern, with the steep face of each lip in blue shade.
        vec2 pillow = texture2D(normalMap, mat2(0.57, 0.38, -0.41, 1.35) * vNormalMapUv + 0.21).ga - 0.5;
        float lip = smoothstep(-0.16, 0.08, pillow.y + wind.y * 0.4);
        float lump = wind.x + 0.63 * pillow.x;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.95, 0.98) * (1.0 + lump * 0.5), vLoose * 0.9);
        diffuseColor.rgb *= 1.0 + wind.y * vec3(0.72, 0.51, 0.26);
        diffuseColor.rgb *= mix(vec3(0.68, 0.8, 0.96), vec3(1.05), mix(0.82, lip, vLoose));`)
      .replace('#include <normal_fragment_maps>', `vec3 smoothSnow = normal;
        #include <normal_fragment_maps>
        normal = normalize(mix(normal, smoothSnow + (viewMatrix * vec4(lump * 1.12 + pillow.y * 0.29, 0.0, lump * 1.6, 0.0)).xyz, vLoose));`);
  };
  mat.customProgramCacheKey = () => 'powder-look';
}
