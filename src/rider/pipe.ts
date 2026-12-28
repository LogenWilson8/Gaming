import * as THREE from 'three';

/** Options for a pipe: which walls it has and how its walls start and end. */
export interface PipeOpts {
  /** Wall on the -x side (default true). */
  left?: boolean;
  /** Wall on the +x side (default true). */
  right?: boolean;
  /** Metres over which the walls grow out of the snow at the start (0 = full height straight away). */
  taperIn?: number;
  /** Metres over which the walls sink back into the snow at the end. */
  taperOut?: number;
  /** Deck width beyond each wall (m). */
  deck?: number;
  /**
   * How far from the wall the pipe takes over from normal riding on an open
   * (wall-less) side, i.e. a quarterpipe's run-up. Infinity = the whole floor.
   */
  captureOpen?: number;
  /** Riders check their speed down the pipe (more walls in a short pipe). */
  speedCheck?: boolean;
}

/**
 * Analytic pipe: a halfpipe, or a quarterpipe when one side has no wall.
 *
 * The visible pipe is a mesh, but riding it is handled here exactly: the
 * rider's position is an arc length `s` across the pipe's cross-section plus
 * a distance `z` along it, so the board follows the curved wall perfectly
 * (no facets, no seams), speed is kept through the transitions, and airs go
 * straight up off a vertical wall and come back in.
 *
 * Cross-section: a flat floor of half-width `flat`, then on each walled side
 * a quarter circle of radius `radius` (tangent to the floor, so the slope
 * changes smoothly from flat to vertical), then a flat deck. Where the walls
 * taper in or out, the circle is cut off at a lower angle, so the wall grows
 * smoothly out of the snow instead of starting as a cliff.
 *
 * Local space is the pipe's frame: +x across, +y out of the pipe floor,
 * +z down the pipe (the fall line). The frame may be tilted with the slope.
 */
export class Halfpipe {
  readonly sMax: number;
  readonly left: boolean;
  readonly right: boolean;
  readonly taperIn: number;
  readonly taperOut: number;
  readonly deck: number;
  readonly captureOpen: number;
  readonly speedCheck: boolean;
  private toWorldM = new THREE.Matrix4();
  private toLocalM = new THREE.Matrix4();
  private rotW = new THREE.Matrix3();
  private rotL = new THREE.Matrix3();

  constructor(
    frame: THREE.Object3D,
    readonly x0: number,
    readonly z0: number,
    readonly length: number,
    readonly flat: number, // half-width of the flat bottom
    readonly radius: number, // wall transition radius
    opts: PipeOpts = {},
  ) {
    frame.updateMatrixWorld(true);
    this.toWorldM.copy(frame.matrixWorld);
    this.toLocalM.copy(frame.matrixWorld).invert();
    this.rotW.setFromMatrix4(this.toWorldM);
    this.rotL.setFromMatrix4(this.toLocalM);
    this.sMax = flat + (radius * Math.PI) / 2;
    this.left = opts.left ?? true;
    this.right = opts.right ?? true;
    this.taperIn = opts.taperIn ?? 0;
    this.taperOut = opts.taperOut ?? 0;
    this.deck = opts.deck ?? 3;
    this.captureOpen = opts.captureOpen ?? Infinity;
    this.speedCheck = opts.speedCheck ?? true;
  }

  toLocal(p: THREE.Vector3, out = new THREE.Vector3()) {
    out.copy(p).applyMatrix4(this.toLocalM);
    out.x -= this.x0;
    return out;
  }
  toWorld(p: THREE.Vector3) {
    return p.clone().add(new THREE.Vector3(this.x0, 0, 0)).applyMatrix4(this.toWorldM);
  }
  dirToLocal(d: THREE.Vector3) {
    return d.clone().applyMatrix3(this.rotL);
  }
  dirToWorld(d: THREE.Vector3, out = new THREE.Vector3()) {
    return out.copy(d).applyMatrix3(this.rotW);
  }

  /** Does the side of the pipe that `s` (or local x) is on have a wall? */
  hasWall(s: number) {
    return s >= 0 ? this.right : this.left;
  }

  /** Steepest angle the wall reaches at local z (pi/2 = vertical; less where it tapers). */
  maxAngle(z: number) {
    let k = 1;
    if (this.taperIn > 0) k = Math.min(k, THREE.MathUtils.smootherstep(z, this.z0, this.z0 + this.taperIn));
    if (this.taperOut > 0) k = Math.min(k, 1 - THREE.MathUtils.smootherstep(z, this.z0 + this.length - this.taperOut, this.z0 + this.length));
    return (Math.PI / 2) * k;
  }

  /** Arc length at the top of the wall (the lip) at local z, on the side of `s`. */
  lipS(z: number, s: number) {
    return this.hasWall(s) ? this.flat + this.radius * this.maxAngle(z) : Infinity;
  }

  /** Point, tangent (direction of increasing s) and inward normal on the profile at arc length s. */
  profile(s: number, z?: number) {
    const F = this.flat, R = this.radius;
    const sign = Math.sign(s) || 1;
    if (Math.abs(s) <= F || !this.hasWall(s)) return { u: s, y: 0, tu: 1, ty: 0, nu: 0, ny: 1, angle: 0 };
    const top = z === undefined ? Math.PI / 2 : this.maxAngle(z);
    const a = Math.min(top, (Math.abs(s) - F) / R);
    return {
      u: sign * (F + R * Math.sin(a)),
      y: R * (1 - Math.cos(a)),
      tu: Math.cos(a),
      ty: sign * Math.sin(a),
      nu: -sign * Math.sin(a),
      ny: Math.cos(a),
      angle: a,
    };
  }

  /** Is a local point (rider centre) inside the pipe's footprint along its length? */
  inZ(z: number, margin = 0.5) {
    return z > this.z0 + margin && z < this.z0 + this.length - margin;
  }

  /**
   * How far across the floor from the (only) wall a quarterpipe's rider is
   * (0 at the foot of the wall), or -Infinity for a halfpipe.
   */
  fromWall(x: number) {
    if (this.left && this.right) return -Infinity;
    return this.flat - x * (this.right ? 1 : -1);
  }

  /** Is a local point inside the part of the floor/walls this pipe handles (across)? */
  inX(local: THREE.Vector3, margin = 0.3) {
    const x = local.x;
    if (this.fromWall(x) > Math.min(2 * this.flat, this.captureOpen)) return false;
    if (this.hasWall(x) && Math.abs(x) > this.flat) return Math.abs(x) <= this.flat + this.radius * Math.sin(this.maxAngle(local.z)) - margin;
    return Math.abs(x) <= this.flat;
  }

  /**
   * If a local point is at or below the riding surface (rider centre within
   * `foot` of the snow), return the arc length there; otherwise null.
   */
  contact(local: THREE.Vector3, foot: number): number | null {
    const F = this.flat, R = this.radius;
    const au = Math.abs(local.x);
    const sign = Math.sign(local.x) || 1;
    if (au <= F || !this.hasWall(local.x)) return local.y <= foot + 0.05 ? local.x : null;
    const top = this.maxAngle(local.z);
    if (au > F + R * Math.sin(top)) return null; // over the deck
    // Distance from the wall's arc centre: riding surface is at R, rider centre at R - foot.
    const du = au - F, dy = R - local.y;
    if (dy < 0) return null; // above the coping
    const dist = Math.hypot(du, dy);
    if (dist < R - foot - 0.05) return null;
    const a = Math.atan2(du, dy);
    if (a > top + 0.02) return null; // above the lip where the wall is cut lower
    return sign * (F + R * a);
  }
}

/**
 * Geometry for a pipe's walls, matching the analytic profile exactly.
 * Each wall is a closed solid: the curved riding face, the deck, the outer
 * side, the bottom, and end caps. The floor itself is the run's own snow, so
 * there is no floor edge for the board to catch on; where a wall tapers in,
 * it rises out of the snow from nothing.
 * Returns geometry in the pipe frame's coordinates (x already offset by x0).
 */
export function pipeWallGeometry(hp: Halfpipe, base = -0.4) {
  const F = hp.flat, R = hp.radius, D = hp.deck;
  // Rows along the pipe: dense where the walls taper, sparser where constant.
  const zs: number[] = [];
  const add = (z: number) => {
    if (!zs.length || z - zs[zs.length - 1] > 0.05) zs.push(z);
  };
  const zEnd = hp.z0 + hp.length;
  for (let z = hp.z0; z < zEnd; ) {
    add(z);
    const tapering = (hp.taperIn > 0 && z < hp.z0 + hp.taperIn) || (hp.taperOut > 0 && z > zEnd - hp.taperOut - 0.01);
    z += tapering ? 0.5 : 4;
  }
  add(zEnd);
  const arcSeg = 24;
  const verts: number[] = [];
  const idx: number[] = [];
  for (const side of [-1, 1]) {
    if (!hp.hasWall(side)) continue;
    // Cross-section ring (inner face first, then deck, outer side, bottom back to start).
    const ring = (z: number) => {
      const top = hp.maxAngle(z);
      const pts: [number, number][] = [];
      for (let i = 0; i <= arcSeg; i++) {
        const a = (i / arcSeg) * top;
        pts.push([F + R * Math.sin(a), R * (1 - Math.cos(a))]);
      }
      const lipY = R * (1 - Math.cos(top));
      const outer = F + R + D;
      pts.push([outer, lipY], [outer, base], [F, base]);
      return pts.map(([u, y]) => [hp.x0 + side * u, y, z] as const);
    };
    const n = arcSeg + 4;
    const start = verts.length / 3;
    for (const z of zs) for (const p of ring(z)) verts.push(p[0], p[1], p[2]);
    for (let r = 0; r < zs.length - 1; r++) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const a = start + r * n + i, b = start + r * n + j, c = a + n, d = b + n;
        // Winding so the faces point out of the solid on both sides.
        if (side > 0) idx.push(a, c, b, b, c, d);
        else idx.push(a, b, c, b, d, c);
      }
    }
    // End caps (fan around the ring's centroid).
    for (const [r, flip] of [[0, true], [zs.length - 1, false]] as const) {
      const ring0 = start + r * n;
      let cx = 0, cy = 0;
      for (let i = 0; i < n; i++) {
        cx += verts[(ring0 + i) * 3];
        cy += verts[(ring0 + i) * 3 + 1];
      }
      const ci = verts.length / 3;
      verts.push(cx / n, cy / n, zs[r]);
      for (let i = 0; i < n; i++) {
        const a = ring0 + i, b = ring0 + ((i + 1) % n);
        const f = side > 0 ? flip : !flip;
        if (f) idx.push(ci, b, a);
        else idx.push(ci, a, b);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  // UVs in metres: across the wall (x plus height, close to the arc length) and along it.
  const uv: number[] = [];
  for (let i = 0; i < verts.length; i += 3) uv.push(Math.abs(verts[i] - hp.x0) + verts[i + 1], verts[i + 2]);
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
