import * as THREE from 'three';

/**
 * Analytic halfpipe. The visible pipe is a mesh, but riding it is handled
 * here exactly: the rider's position is an arc length `s` across the pipe's
 * cross-section plus a distance `z` along it, so walls ride smoothly all the
 * way to vertical and airs go straight up off the coping and come back in.
 *
 * Local space is the pipe's frame: +x across, +y out of the pipe floor,
 * +z down the pipe (the fall line). The frame may be tilted with the slope.
 */
export class Halfpipe {
  readonly sMax: number;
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
  ) {
    frame.updateMatrixWorld(true);
    this.toWorldM.copy(frame.matrixWorld);
    this.toLocalM.copy(frame.matrixWorld).invert();
    this.rotW.setFromMatrix4(this.toWorldM);
    this.rotL.setFromMatrix4(this.toLocalM);
    this.sMax = flat + (radius * Math.PI) / 2;
  }

  toLocal(p: THREE.Vector3) {
    return p.clone().applyMatrix4(this.toLocalM).sub(new THREE.Vector3(this.x0, 0, 0));
  }
  toWorld(p: THREE.Vector3) {
    return p.clone().add(new THREE.Vector3(this.x0, 0, 0)).applyMatrix4(this.toWorldM);
  }
  dirToLocal(d: THREE.Vector3) {
    return d.clone().applyMatrix3(this.rotL);
  }
  dirToWorld(d: THREE.Vector3) {
    return d.clone().applyMatrix3(this.rotW);
  }

  /** Point, tangent (direction of increasing s) and inward normal on the profile at arc length s. */
  profile(s: number) {
    const F = this.flat, R = this.radius;
    const sign = Math.sign(s) || 1;
    if (Math.abs(s) <= F) return { u: s, y: 0, tu: 1, ty: 0, nu: 0, ny: 1, angle: 0 };
    const a = Math.min(Math.PI / 2, (Math.abs(s) - F) / R);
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
   * If a local point is at or below the riding surface (rider centre within
   * `foot` of the snow), return the arc length there; otherwise null.
   */
  contact(local: THREE.Vector3, foot: number): number | null {
    const F = this.flat, R = this.radius;
    const au = Math.abs(local.x);
    const sign = Math.sign(local.x) || 1;
    if (au <= F) return local.y <= foot + 0.05 ? local.x : null;
    if (au > F + R) return null; // over the deck
    // Distance from the wall's arc centre: riding surface is at R, rider centre at R - foot.
    const du = au - F, dy = R - local.y;
    if (dy < 0) return null; // above the coping
    const dist = Math.hypot(du, dy);
    if (dist < R - foot - 0.05) return null;
    const a = Math.min(Math.PI / 2, Math.atan2(du, dy));
    return sign * (F + R * a);
  }
}
