import * as THREE from 'three';
import type { RigState } from './riderModel';
import { WIPEOUT as W } from './wipeout';

const step = THREE.MathUtils.smoothstep;
const up = new THREE.Vector3(0, 1, 0);
const long = new THREE.Vector3(0, 0, 1);

/**
 * A visual ragdoll with both boots still fixed to the board. The capsule owns
 * travel. This only integrates orientation, hanging arms and contact height.
 */
export class Tumble {
  packs = false;
  private rate = 0;
  private phase = 0;
  private side = 1;
  private hit = 0;
  private readonly axis = new THREE.Vector3();
  private readonly before = new THREE.Quaternion();
  private readonly now = new THREE.Quaternion();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly localUp = new THREE.Vector3();
  private readonly gravity = new THREE.Vector3();
  private readonly swing = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly speed = [new THREE.Vector3(), new THREE.Vector3()];
  private height = 0;
  private vy = 0;
  private loose = 0;
  private plant = 0;
  readonly frame = new THREE.Quaternion();
  compression = 0;
  sway = 0;

  start(orientation: THREE.Quaternion, axis: THREE.Vector3, side: number, impact: number, speed: number, height: number) {
    // Decide once, before downhill acceleration or steering. Never turn a
    // half-completed get-up into a ball when the speed crosses the threshold.
    this.packs = speed >= W.packSpeed;
    this.now.copy(orientation);
    this.axis.copy(axis);
    this.side = side;
    this.hit = Math.min(1, impact / 11);
    this.phase = 0;
    this.rate = Math.min(13, speed * 0.73 + 3.1 + 3 * this.hit);
    this.vy = 0;
    this.height = height;
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      this.swing[i].set(0.12, -0.38, 0.26 * s);
      this.speed[i].set(-side * 1.8, (1 + s * side * 0.6) * (1 + 2.4 * this.hit), 2.4 * s);
    }
  }

  /** Same fixed steps as the glide. The caught edge starts the rotation,
   * then snow drag turns it across the line. Shoulders and hips catch in turn. */
  step(dt: number, t: number, speed: number, n: THREE.Vector3, across: THREE.Vector3, yaw: number) {
    this.before.copy(this.now);
    const drag = step(t, 0.14, this.packs ? 0.98 : 1.22);
    const contact = Math.max(0, this.v.set(0, 1, 0).applyQuaternion(this.now).dot(n) * -1);
    // The weight of the strapped board carries the boots past the head.
    const drive = Math.min(12.5, speed * 0.91 + 3.4 * contact) * (1 - drag);
    this.rate += (drive - this.rate) * (1 - Math.exp(-dt * (3 + 6 * contact)));
    const turn = this.rate * dt * (1 - 0.35 * contact);
    this.phase += turn;
    this.v.copy(across).addScaledVector(n, this.side * (0.16 + 0.28 * contact));
    // Let a backwards over-rotation carry through instead of cancelling it.
    if (this.axis.dot(across) < -0.45) this.v.negate();
    this.axis.lerp(this.v, 1 - Math.exp(-dt * (2 + 3 * contact))).normalize();
    this.now.premultiply(this.q.setFromAxisAngle(this.axis, turn)).normalize();

    // Settle on one hip, then lever the board back underneath the body.
    // A packed rider instead coils up for the last forward rotation.
    const settle = step(t, this.packs ? 0.87 : 0.74, this.packs ? 1.22 : 1.37);
    if (settle) {
      const fall = this.packs ? 0 : this.side * 1.37 * (1 - step(t, 1.46, W.slap));
      const aim = this.frame.setFromUnitVectors(up, n).multiply(this.q.setFromAxisAngle(up, yaw));
      aim.multiply(this.q.setFromAxisAngle(long, fall));
      this.now.slerp(aim, 1 - Math.exp(-dt * settle * 13));
    }
  }

  sample(t: number, alpha: number, root: THREE.Quaternion, n: THREE.Vector3) {
    if (!t) {
      this.loose = this.sway = this.compression = 0;
      return;
    }
    this.frame.slerpQuaternions(this.before, this.now, alpha);
    this.q.copy(this.frame).multiply(root).invert();
    this.localUp.copy(n).applyQuaternion(this.q);
    this.gravity.set(0, -1, 0).applyQuaternion(this.q);
    this.loose = step(t, 0, 0.11) * (1 - step(t, this.packs ? 0.41 : 1.44, this.packs ? 0.86 : 2));
    this.plant = this.packs ? 0 : step(t, 1.06, 1.53) * (1 - step(t, 1.68, 2.02));
    this.compression = (0.5 - 0.5 * this.localUp.y) * this.loose;
    this.sway = this.side * Math.sin(this.phase + 0.6) * this.loose;
  }

  /** Cuffs lag the turning chest in world space. Spring limits prevent a
   * straight-arm pinwheel. The lower hand braces against the actual slope. */
  arm(i: number, shoulder: THREE.Vector3, hand: THREE.Vector3, dt: number) {
    if (!this.loose) return;
    const s = i ? 1 : -1, p = this.swing[i], v = this.speed[i], n = this.localUp;
    const steps = Math.ceil(dt * 120), h = steps ? dt / steps : 0;
    const load = 0.5 + s * this.side * 0.22;
    for (let j = 0; j < steps; j++) {
      const target = this.v.set(0.12 - this.sway * 0.18, -0.1, s * (0.27 + load * 0.14));
      target.addScaledVector(this.gravity, 0.34 + load * 0.12);
      target.lerp(this.gravity, this.plant * (i ? 0.78 : 0.45));
      v.addScaledVector(target.sub(p), h * (76 + 36 * load)).multiplyScalar(Math.exp(-8 * h));
      p.addScaledVector(v, h).clampLength(0, 0.565);
      const gap = this.height + shoulder.dot(n) - 0.85 * n.y + p.dot(n) - 0.085;
      if (gap < 0) {
        p.addScaledVector(n, -gap).clampLength(0, 0.565);
        v.addScaledVector(n, -1.24 * Math.min(0, v.dot(n)));
      }
    }
    hand.lerp(this.v.addVectors(shoulder, p), this.loose);
  }

  /** Project deck, hips, shoulders and head onto the contact plane. Follow
   * the high points immediately, but fall under gravity between contacts. */
  support(dt: number, orientation: THREE.Quaternion, root: THREE.Group, n: THREE.Vector3, rig: RigState,
    board: THREE.Group, legs: { middle: THREE.Vector3 }[], arms: { middle: THREE.Vector3 }[]) {
    const normal = this.localUp.copy(n).applyQuaternion(this.q.copy(orientation).multiply(root.quaternion).invert());
    const deck = this.v.copy(normal).applyQuaternion(this.q.copy(board.quaternion).invert());
    const edge = 0.16 * Math.abs(deck.x) + 0.81 * Math.abs(deck.z) - board.position.dot(normal);
    const head = this.v.set(0, 0.78, 0).applyQuaternion(rig.spineQ).add(rig.pelvisPos);
    let floor = Math.max(edge, 0.166 - head.dot(normal), 0.18 - rig.pelvisPos.dot(normal));
    for (let i = 0; i < 2; i++) {
      floor = Math.max(floor, 0.135 - rig.shoulder[i].dot(normal), 0.075 - rig.hand[i].dot(normal),
        0.11 - legs[i].middle.dot(normal), 0.08 - arms[i].middle.dot(normal));
    }
    floor -= root.position.y * normal.y;
    if (dt > 0) {
      const previous = this.height;
      this.vy -= 12 * dt;
      this.height += this.vy * dt;
      // Loose snow absorbs the bounce. Never hover above the new support.
      this.height = Math.max(previous - 4.8 * dt, Math.min(this.height, floor + 0.085));
      if (this.height < floor) {
        this.vy = Math.min(0.96, -0.17 * this.vy);
        this.height = floor;
      }
    }
    return this.height;
  }
}
