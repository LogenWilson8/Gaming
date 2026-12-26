import * as THREE from 'three';
import { WIPEOUT as W } from '../rider/wipeout';
import { CRUMBS } from './snowTrail';

const smooth = THREE.MathUtils.smoothstep;
const up = new THREE.Vector3(0, 1, 0);

/** Gathering: how fast snow sticks per radian rolled, how thick it can get and the size of the patch on the ground (cosine). */
const GATHER = { rate: 1.5, thick: 0.091, patch: 0.57 } as const;
const DETAIL = 15;

/** Broad drifts give the rotating surface a readable highlight without knobs. */
function drift(x: number, y: number, z: number) {
  return 0.5 + 0.5 * Math.sin(3.1 * x + 1.7 * z) * Math.sin(3.3 * y - 2.2 * x + 1) * Math.cos(2.7 * z + 1.3 * y);
}

/**
 * The snow shell. Every vertex keeps how much snow has stuck to it, and only
 * the patch pressed on the ground picks up more, so the ball builds up in
 * rolled bands where it really touched. The build-up is thin and capped:
 * looks only, the rolling radius never changes.
 */
class Shell {
  readonly geo = new THREE.BufferGeometry();
  private readonly dir: Float32Array;
  private readonly base: Float32Array;
  private readonly drifts: Float32Array;
  private readonly load: Float32Array;
  private readonly pos: THREE.BufferAttribute;
  private readonly nor: THREE.BufferAttribute;
  private readonly col: THREE.BufferAttribute;
  private readonly index: Uint16Array;
  private readonly count: number;

  constructor() {
    // A cube sphere, welded, so neighbouring faces share their snow.
    const n = DETAIL, at = new Map<string, number>(), dir: number[] = [], idx: number[] = [];
    const vertex = (x: number, y: number, z: number) => {
      const key = `${x},${y},${z}`;
      let id = at.get(key);
      if (id === undefined) {
        at.set(key, id = dir.length / 3);
        // Even spacing: warp the cube by the tangent before it is made round.
        const a = Math.tan((x / n) * Math.PI / 4), b = Math.tan((y / n) * Math.PI / 4), c = Math.tan((z / n) * Math.PI / 4), l = Math.hypot(a, b, c);
        dir.push(a / l, b / l, c / l);
      }
      return id;
    };
    for (let face = 0; face < 6; face++) {
      const s = face & 1 ? 1 : -1, axis = face >> 1;
      const on = (u: number, v: number) => axis === 0 ? vertex(s * n, u, v) : axis === 1 ? vertex(v, s * n, u) : vertex(u, v, s * n);
      for (let u = -n; u < n; u += 2) for (let v = -n; v < n; v += 2) {
        const a = on(u, v), b = on(u + 2, v), c = on(u + 2, v + 2), d = on(u, v + 2);
        if (s > 0) idx.push(a, b, c, a, c, d);
        else idx.push(a, c, b, a, d, c);
      }
    }
    this.count = dir.length / 3;
    this.dir = new Float32Array(dir);
    this.index = new Uint16Array(idx);
    this.base = new Float32Array(this.count);
    this.drifts = new Float32Array(this.count);
    this.load = new Float32Array(this.count);
    for (let i = 0; i < this.count; i++) {
      const x = dir[i * 3], y = dir[i * 3 + 1], z = dir[i * 3 + 2];
      this.drifts[i] = drift(x, y, z);
      this.base[i] = 1 + 0.011 * Math.sin(4 * x + 2 * z) * Math.cos(3 * y - z);
    }
    const attribute = () => new THREE.BufferAttribute(new Float32Array(this.count * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.geo.setAttribute('position', this.pos = attribute());
    this.geo.setAttribute('normal', this.nor = attribute());
    this.geo.setAttribute('color', this.col = attribute());
    this.geo.setIndex(new THREE.BufferAttribute(this.index, 1));
    this.geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1.2);
    this.build();
  }

  /** Average snow gathered, 0..1. */
  get gathered() {
    let sum = 0;
    for (let i = 0; i < this.count; i++) sum += this.load[i];
    return sum / this.count;
  }

  reset() {
    this.load.fill(0);
    this.build();
  }

  /** Pick up snow with the patch that faces `down` (unit, in the shell's own frame) over `turned` radians of rolling. */
  roll(down: THREE.Vector3, turned: number) {
    const { dir, load } = this, k = GATHER.rate * turned;
    for (let i = 0; i < this.count; i++) {
      const facing = dir[i * 3] * down.x + dir[i * 3 + 1] * down.y + dir[i * 3 + 2] * down.z;
      if (facing < GATHER.patch) continue;
      // Feather the pressure at the edges of the contact patch.
      const press = smooth(facing, GATHER.patch, 0.94) * (0.88 + 0.24 * this.drifts[i]);
      load[i] += (1 - load[i]) * (1 - Math.exp(-press * k));
    }
    this.build();
  }

  /** Shape, normals and colour from the snow on each vertex. No allocation. */
  private build() {
    const { dir, base, drifts, load, index } = this;
    const p = this.pos.array, n = this.nor.array, c = this.col.array;
    for (let i = 0, k = 0; i < this.count; i++, k += 3) {
      const l = load[i], r = base[i] + GATHER.thick * l * (0.78 + 0.22 * drifts[i]);
      p[k] = dir[k] * r;
      p[k + 1] = dir[k + 1] * r;
      p[k + 2] = dir[k + 2] * r;
      n[k] = n[k + 1] = n[k + 2] = 0;
      // Packed snow is cool and a little grey, fresh snow on top is bright, the creases between drifts are blue.
      const crease = (1 - drifts[i]) * (0.35 + 0.65 * l), fresh = 0.35 + 0.65 * l;
      c[k] = 0.74 + 0.26 * fresh - 0.245 * crease;
      c[k + 1] = 0.84 + 0.16 * fresh - 0.16 * crease;
      c[k + 2] = 0.95 + 0.05 * fresh - 0.065 * crease;
    }
    for (let f = 0; f < index.length; f += 3) {
      const a = index[f] * 3, b = index[f + 1] * 3, d = index[f + 2] * 3;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[d] - p[a], vy = p[d + 1] - p[a + 1], vz = p[d + 2] - p[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      n[a] += x; n[a + 1] += y; n[a + 2] += z;
      n[b] += x; n[b + 1] += y; n[b + 2] += z;
      n[d] += x; n[d + 1] += y; n[d + 2] += z;
    }
    for (let k = 0; k < n.length; k += 3) {
      const l = 1 / (Math.sqrt(n[k] * n[k] + n[k + 1] * n[k + 1] + n[k + 2] * n[k + 2]) || 1);
      n[k] *= l; n[k + 1] *= l; n[k + 2] *= l;
    }
    this.pos.needsUpdate = this.nor.needsUpdate = this.col.needsUpdate = true;
  }
}

export class Snowball extends THREE.Group {
  private readonly shell = new Shell();
  private readonly core = new THREE.Mesh(this.shell.geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  private readonly pressure = new THREE.Group();
  private readonly point = new THREE.Vector3();
  private readonly inverse = new THREE.Quaternion();
  private readonly turn = new THREE.Quaternion();
  private rolled = 0;
  private travel = 0;
  private fresh = true;
  /** How wide the ball is on the snow right now (m). */
  width = 0;

  /** How much of the snow it can carry has stuck to it, 0..1. */
  get gathered() { return this.shell.gathered; }

  /** `snow`: the run's own snow normal map, for the same crumbs on the ball. */
  constructor(snow?: THREE.Texture) {
    super();
    if (snow) this.core.material.onBeforeCompile = (shader) => {
      shader.uniforms.crumbs = { value: snow };
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vShell;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvShell = position;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', `#include <common>\nvarying vec3 vShell;\n${CRUMBS}`)
        // From the side the surface faces, so nothing stretches.
        .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 face = pow(abs(normalize(vShell)), vec3(4.0));
        vec2 crumb = (crumbAt(vShell.yz * 0.23) * face.x + crumbAt(vShell.zx * 0.23 + 0.31) * face.y + crumbAt(vShell.xy * 0.23 + 0.67) * face.z) / (face.x + face.y + face.z);
        diffuseColor.rgb *= 1.0 + crumb.x * 0.45;`)
        .replace('#include <normal_fragment_maps>', 'normal = normalize(normal - vec3(crumb, 0.0) * 0.64);');
    };
    this.pressure.add(this.core);
    this.add(this.pressure);
    this.visible = false;
    this.core.castShadow = this.core.receiveShadow = true;
  }

  /** `onSnow`: the ball really touches snow. Off it (air, metal, rock) it keeps what it has and gathers nothing. */
  update(t: number, angle: number, at: THREE.Vector3, n: THREE.Vector3, axis: THREE.Vector3, _velocity: THREE.Vector3, onSnow = true) {
    this.visible = t > W.gather && t < W.crest;
    if (!this.visible) {
      this.width = this.rolled = this.travel = 0;
      this.core.quaternion.identity();
      if (!this.fresh) this.shell.reset();
      this.fresh = true;
      return;
    }
    if (this.fresh) this.rolled = angle;
    this.fresh = false;
    this.position.copy(at);
    this.quaternion.setFromUnitVectors(up, n);
    this.inverse.copy(this.quaternion).invert();
    // Start as a cushion scraping up under Hunter. More distance packed
    // into the same time rounds it out earlier, never later than full cover.
    if (onSnow) this.travel += W.radius * Math.abs(angle - this.rolled);
    const age = smooth(t, W.gather, W.packed);
    const grow = age + age * (1 - age) * 0.68 * smooth(this.travel, 1, 9);
    const squeeze = smooth(t, W.swell, W.breach) - smooth(t, W.breach, W.burst);
    const split = smooth(t, W.breach, W.crest);
    const radius = W.radius * grow;
    const height = radius * (0.52 + 0.48 * grow) * (1 - W.squash * squeeze);
    const width = radius * (1.48 - 0.48 * grow) * (1 + W.squash * squeeze * 0.5);
    // Compress normal to the slope while the surface rolls inside that frame.
    // Add only the new roll, so steering turns the axis without swinging the turns already made.
    this.core.quaternion.premultiply(this.turn.setFromAxisAngle(this.point.copy(axis).applyQuaternion(this.inverse), angle - this.rolled));
    // Whatever part of the shell is on the ground now, seen from the shell.
    const turned = Math.min(0.5, Math.abs(angle - this.rolled));
    if (onSnow && turned > 0 && t < W.burst) this.shell.roll(this.point.set(0, -1, 0).applyQuaternion(this.turn.copy(this.core.quaternion).invert()), turned);
    this.rolled = angle;
    this.width = width * (1 - split);
    const remaining = 1 - split;
    const packed = height * remaining * remaining;
    this.pressure.position.y = packed * 0.94;
    this.pressure.scale.set(width * remaining, packed, width * remaining);
  }
}
