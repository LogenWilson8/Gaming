import * as THREE from 'three';
import { fbm, valueNoise } from './noise';
import { sparkleQuality } from '../ui/settings';
import { snowGlints } from './sparkle';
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
  private readonly dressed: Float32Array;
  private readonly deep: Float32Array;
  private readonly sin: number;
  private readonly cos: number;
  private readonly nx: number;
  private readonly nz: number;
  private readonly width: number;
  private readonly length: number;
  private readonly z0: number;
  private light!: THREE.BufferAttribute;

  /** Raises `geo`. Take the collider's copy of it first. `pitch` is the slope's angle (rad). */
  constructor(geo: THREE.PlaneGeometry, pitch: number, depthAt: (x: number, z: number) => number, scraped: (x: number, z: number) => number) {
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
    const mask = new THREE.BufferAttribute(new Float32Array(n * 4), 4);
    this.dressed = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i), d = depthAt(x, z);
      this.ground[i] = y;
      pos.setY(i, y + d);
      // Preserve the exact float32 bed for all existing contact, sound and
      // spray queries. The extra relief belongs only to the rendered snow.
      this.deep[i] = pos.getY(i) - y;
      const soft = ss(d, POWDER.groomed, POWDER.thin);
      const hard = Math.max(scraped(x, z), (1 - ss(d, .006, .05)) * ss(z, 6, 12));
      const tracks = fbm(x * .16 - z * .043, z * .08, 3, 319);
      const ribs = fbm(.117 * x + .061 * z, .27 * z - .098 * x, 3, 148);
      const scour = ss(ribs, .5, .74) * soft;
      mask.setXYZW(i, soft, ss(tracks, .47, .72), hard, scour);
      // A convex drift top, a steep lee lip by the lane, and softer swells
      // offshore. Draw only over existing powder. Bare gaps remain bare.
      const lip = 4 * soft * (1 - soft);
      const swell = ss(ribs, .23, .71) * soft;
      const drift = (.086 * lip + .108 * swell - .043 * soft) * (1 - hard);
      pos.setY(i, y + Math.min(POWDER.max, d + drift));
      this.dressed[i] = pos.getY(i) - y;
    }
    geo.setAttribute('snowMask', mask);
  }

  /** Collect windblown snow on the lee side of a real obstruction at load. */
  driftAround(geo: THREE.PlaneGeometry, x: number, z: number, radius: number) {
    const pos = geo.getAttribute('position'), dx = this.width / this.nx, dz = this.length / this.nz;
    const left = Math.max(0, Math.floor((x + this.width / 2 - radius * 1.7) / dx));
    const top = Math.max(0, Math.floor((z - this.z0 - radius) / dz));
    for (let j = top; j <= this.nz && this.z0 + j * dz < z + radius; ++j) {
      for (let i = left; i <= this.nx && i * dx < x + this.width / 2 + radius; ++i) {
        const k = i + j * (this.nx + 1), d = this.deep[k];
        if (d <= POWDER.groomed) continue;
        const u = (pos.getX(k) - x) / radius, v = (pos.getZ(k) - z) / radius;
        const heap = 1 - ss(Math.hypot((u + .24) * .84, v + .13 * u), .09, 1);
        pos.setY(k, this.ground[k] + Math.min(POWDER.max, this.dressed[k] + heap * .105));
        this.dressed[k] = pos.getY(k) - this.ground[k];
      }
    }
  }

  /** Bake a soft loss of open sky in hollows. Use the solid bed for the
   * rolling terrain so individual powder ripples cannot cast broad shadows. */
  shade(geo: THREE.PlaneGeometry) {
    const pos = geo.getAttribute('position'), row = this.nx + 1;
    const col = new THREE.BufferAttribute(new Float32Array(pos.count * 3).fill(1), 3);
    const dx = this.width / this.nx, dz = this.length / this.nz, bed = this.ground;
    // Opposite pairs cancel a constant grade. Measure the average angle of
    // the enclosing slopes at two scales, in metres on either grid.
    const enclosure = (k: number, x: number, z: number) =>
      .25 * ((bed[k - x] + bed[k + x] - 2 * bed[k]) / (x * dx)
        + (bed[k - z * row] + bed[k + z * row] - 2 * bed[k]) / (z * dz));
    const cells = (span: number, spacing: number) => Math.max(1, Math.round(span / spacing));
    const nearX = cells(5, dx), nearZ = cells(5, dz);
    const farX = cells(13, dx), farZ = cells(13, dz);
    // Project the same low sun into the slope frame. Sample the solid
    // horizon, never the small ripples in the loose layer or a neighbouring
    // row outside the mesh. A wide penumbra avoids a second hard shadow.
    const sun = SKY.sunDir;
    const along = sun.z * this.cos - sun.y * this.sin;
    const across = Math.hypot(sun.x, along);
    const elevation = sun.dot(this.up) / across;
    const taps = [3, 6, 11, 18, 28].map(distance => {
      const u = Math.round(distance * sun.x / (across * dx));
      const v = Math.round(distance * along / (across * dz));
      return { u, v, offset: v * row + u, inv: 1 / Math.hypot(u * dx, v * dz) };
    });
    const normal = geo.getAttribute('normal'), mask = geo.getAttribute('snowMask');
    const smooth = new THREE.Vector3();
    for (let j = 1; j < this.nz; j++) for (let i = 1; i < this.nx; i++) {
      const k = j * row + i;
      const hollow = .25 * (pos.getY(k + 1) + pos.getY(k - 1) + pos.getY(k + row) + pos.getY(k - row)) - pos.getY(k);
      const x = Math.min(i, this.nx - i), z = Math.min(j, this.nz - j);
      const near = enclosure(k, Math.min(nearX, x), Math.min(nearZ, z));
      const far = enclosure(k, Math.min(farX, x), Math.min(farZ, z));
      const fade = ss(Math.min(x * dx, z * dz), 0, 5);
      const bend = .61 * near + .39 * far;
      const shelter = ss(bend, -.008, .115), crest = ss(-bend, .004, .117);
      let horizon = 0;
      for (const tap of taps) {
        if (i + tap.u < 0 || i + tap.u > this.nx || j + tap.v < 0 || j + tap.v > this.nz) break;
        horizon = Math.max(horizon, (bed[k + tap.offset] - bed[k]) * tap.inv);
      }
      const lee = ss(horizon - elevation, -.19, .13);
      const light = (1 - .048 * ss(hollow, 0, .2) + fade * (.105 * crest - .218 * shelter)) * (1 - .23 * lee);
      // Ease the lighting across metre-wide drifts. Blend a symmetric
      // gradient into the mesh normals without moving a single vertex.
      const loose = mask.getX(k);
      if (loose > 0) {
        const nw = pos.getY(k - row - 1), ne = pos.getY(k - row + 1);
        const sw = pos.getY(k + row - 1), se = pos.getY(k + row + 1);
        const sx = (nw + sw - ne - se + 2 * (pos.getY(k - 1) - pos.getY(k + 1))) / (8 * dx);
        const sz = (nw + ne - sw - se + 2 * (pos.getY(k - row) - pos.getY(k + row))) / (8 * dz);
        const weight = .55 * loose;
        smooth.fromBufferAttribute(normal, k).multiplyScalar(1 - weight);
        smooth.set(smooth.x + sx * weight, smooth.y + weight, smooth.z + sz * weight).normalize();
        normal.setXYZ(k, smooth.x, smooth.y, smooth.z);
      }
      col.setXYZ(k, light, light, light);
    }
    geo.setAttribute('color', col);
    this.light = col;
  }

  /** Bake missing skylight below fixed obstructions into the snow grid.
   * Linear falloff would leave a visible rim at the edge of each footprint. */
  shelter(x: number, z: number, radius: number, loss: number, length = 0, width = 0) {
    const dx = this.width / this.nx, dz = this.length / this.nz;
    const cx = x + this.width / 2, cz = z - this.z0, span = width / 2 + radius;
    const first = Math.max(0, Math.floor((cx - span) / dx));
    const start = Math.max(0, Math.floor((cz - radius) / dz));
    for (let j = start; j <= this.nz && j * dz < cz + length + radius; j++) {
      const v = Math.max(0, cz - j * dz, j * dz - cz - length);
      for (let i = first; i <= this.nx && i * dx < cx + span; i++) {
        const u = Math.max(0, Math.abs(i * dx - cx) - width / 2);
        const k = j * (this.nx + 1) + i;
        const openness = ss(Math.hypot(u, v), 0, radius);
        const light = this.light.getX(k) * (1 - loss * (1 - openness));
        this.light.setXYZ(k, light, light, light);
      }
    }
  }

  /** Look up the snow at a world point. False off the ground mesh, or where something else is underfoot. */
  sample(p: THREE.Vector3, reach = 0.3, drawn = false) {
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
    const d = drawn ? this.dressed : this.deep;
    this.depth = d[i] * w + d[j] * wj + d[k] * wk;
    return true;
  }

  /** Penetration of the drawn board into the trench floor, along up. Leave loose drifts alone. */
  boardRise(base: THREE.Vector3) {
    if (!this.sample(base) || this.depth <= 0 || this.rise <= 0) return 0;
    return this.rise * (1 - ss(this.depth, POWDER.groomed, POWDER.thin));
  }

  /** Depth of the loose snow at a point on the ground (m), 0 where there is none. */
  at(p: THREE.Vector3) {
    return this.sample(p) ? this.depth : 0;
  }
}

/** The hidden vertical return shares vertices with the bottom edge of the
 * arc. Give the contact row the floor's lighting normal. Vertices and
 * indices stay untouched, including where the arc tapers to zero. */
export function pipeSnow(geo: THREE.BufferGeometry) {
  const p = geo.getAttribute('position'), n = geo.getAttribute('normal');
  for (let i = 0; i < p.count; i++) {
    if (p.getY(i) === 0 && n.getY(i) >= 0) n.setXYZ(i, 0, 1, 0);
  }
  return geo;
}

// Centre and long axis of the rendered deck, shared by ground, pipe and track.
// A capsule with a tight core lets the tips lift clear during presses.
export const deckCentre = { value: new THREE.Vector3() };
export const deckAxis = { value: new THREE.Vector3() };
export const deckUniforms = 'uniform vec3 deckCentre, deckAxis;';
export const deckShade = `
        vec3 toDeck = snowPoint - deckCentre;
        float along = clamp(dot(toDeck, deckAxis), -.54, .54);
        vec3 deltaDeck = toDeck - along * deckAxis;
        float d2 = dot(deltaDeck, deltaDeck);
        float shelter = .42 * (1. - smoothstep(.003, .145, d2))
                      + .24 * (1. - smoothstep(.01, .73, d2));
        reflectedLight.indirectDiffuse *= 1. - shelter;
        reflectedLight.directDiffuse *= 1. - .28 * shelter;`;

export const snowLighting = `
        // Snow scatters bounced skylight broadly. Preserve a hint of sky in
        // shadow and the sun's warmth on the ridges without dyeing the snow.
        const vec3 ySnow = vec3(.2126, .7152, .0722);
        float fillY = dot(reflectedLight.indirectDiffuse, ySnow);
        float keyY = dot(reflectedLight.directDiffuse, ySnow);
        reflectedLight.indirectDiffuse = (1.21 + .095 * (1. - smoothstep(.0, .36, keyY)))
          * mix(vec3(fillY), reflectedLight.indirectDiffuse, .10);
        reflectedLight.directDiffuse = mix(vec3(keyY), reflectedLight.directDiffuse, .14)
          * (.704 / (1. + .31 * max(0., keyY - .85)));
`;

/**
 * One white snow response, including the independent pipe and jump meshes.
 * Project once in world metres so the grain keeps its scale and phase through
 * a join, regardless of how a modeller unwrapped the individual faces.
 */
export function trailSnow(tex: { map: THREE.Texture; normal: THREE.Texture }, feature = false) {
  const mat = new THREE.MeshStandardMaterial({
    color: 0xffffff, roughness: .96, map: tex.map, vertexColors: !feature,
  });
  mat.onBeforeCompile = shader => {
    shader.uniforms.deckCentre = deckCentre;
    shader.uniforms.deckAxis = deckAxis;
    shader.uniforms.sparkleQuality = sparkleQuality;
    shader.uniforms.snowDetail = { value: tex.normal };
    shader.uniforms.snowSun = { value: SKY.sunDir };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
        uniform vec3 snowSun;
        attribute vec4 snowMask;
        attribute vec3 snowDune;
        varying vec4 vBed;
        varying vec4 vSlope;`)
      .replace('#include <beginnormal_vertex>', `#include <beginnormal_vertex>
        vec3 atSnow = (modelMatrix * vec4(position, 1.)).xyz;
        float fill = 1. - smoothstep(6., 10.3, distance(cameraPosition, atSnow));
        objectNormal.xz += snowDune.yz * fill;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        transformed.y += snowDune.x * fill;
        // Grade only the broad face, before adding the moving powder
        // detail or grain. Keep the same continuous response on the pipe.
        vec3 face = normalize(mat3(modelMatrix) * normal);
        float aspect = smoothstep(.125, .66, dot(face, snowSun));
        vSlope = vec4(atSnow, .746 + .386 * aspect);
        vBed = ${feature ? 'vec4(0., .25, 1., 0.)' : 'snowMask'};`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        ${deckUniforms}
        uniform sampler2D snowDetail;
        uniform float sparkleQuality;
        varying vec4 vBed;
        varying vec4 vSlope;`)
      .replace('#include <map_fragment>', `
        // Shear the grain up the vertical walls. Keep the groomer's path
        // straight across the join and let pressure change only the relief.
        vec2 snowAt = vSlope.xz + vSlope.y * vec2(.41, -.28);
        vec4 swell = texture2D(map, mat2(.027, .013, -.009, .043) * snowAt) - .5;
        vec4 crush = texture2D(map, mat2(.365, -.131, .127, .359) * snowAt + swell.rg * .077) - .5;
        vec2 bedAt = vec2(vSlope.x, snowAt.y) / 6.;
        bedAt += vec2(.007 * swell.a + .0015 * crush.a, .031 * swell.r);
        // The live normal field carries rounded 13 cm grooming across X
        // and uncombed fine grain along Y. Sample it once for both.
        vec2 detail = texture2D(snowDetail, bedAt).rg * 2. - 1.;
        float footprint = fwidth(bedAt.x) * 46.;
        // Grade the interpolated mask once. Feather its boundary with
        // the same wind field on both sides, preserving the endpoints.
        float soft = vBed.x + vBed.x * (1. - vBed.x) * swell.a;
        float compressed = vBed.z;
        float worn = smoothstep(.06, .95, .68 * vBed.y + .26 + .63 * swell.a + .37 * crush.a);
        float brushed = (1. - soft) * (1. - .73 * compressed) * (1. - .85 * worn);
        float comb = brushed * (1. - smoothstep(.18, .50, footprint));
        float pressure = .32 * compressed + .23 * vBed.w;
        vec2 grain = crush.rg * (.207 + .092 * worn - .07 * pressure)
          + swell.rg * (.105 + .115 * soft) + detail.y * vec2(.39, .56);
        grain.x += detail.x * .59 * comb;
        // Keep fine grain in soft light without darkening the bed at a join.
        float dust = crush.b * .34 + swell.b * .085 + swell.a * .028 + detail.y * .11;
        diffuseColor.rgb *= .81 * vSlope.w * (1. + dust);
      `)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(.94 + .055 * soft - .21 * pressure + .042 * crush.a, .78, 1.);`)
      .replace('#include <normal_fragment_maps>', `
        // Only tilt in the tangent plane. On a steep pipe wall the horizontal
        // component along the normal would otherwise change the grain scale.
        vec3 slopeGrain = mat3(viewMatrix) * vec3(grain.x, 0., grain.y);
        normal = normalize(normal + slopeGrain - normal * dot(normal, slopeGrain));`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        ${snowLighting}
        vec3 snowPoint = vSlope.xyz;
        ${deckShade}
        ${snowGlints}`);
  };
  mat.customProgramCacheKey = () => feature ? 'snow-feature' : 'snow-ground';
  return mat;
}
