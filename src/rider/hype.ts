import * as THREE from 'three';
import { vary } from './flair';

/**
 * Getting hyped before the drop: claps, helmet taps with a shake-out, or an
 * arm wind-up into both hands at the sky. Drawing only. It is laid over the
 * finished pose, so with `w` at 0 Hunter is exactly the plain rider, and the
 * board and both boots never follow it.
 *
 * Every move is a fixed curve of its own clock and seed: same seed, same move.
 *
 * Chest space: origin between the shoulders, +x out of the chest, +y up, +z
 * nose side. Helmet space: the same axes, at the middle of the helmet. Arm 0
 * is on the tail side, 1 on the nose side.
 */
export type HypeMove = 'clap' | 'helmet' | 'sky';
export const HYPE_MOVES: readonly HypeMove[] = ['clap', 'helmet', 'sky'];

export const HYPE = {
  /** Seconds a move takes, before its small tempo change. The hands-off roll to the start line is about 1.4 s. */
  length: { clap: 1.2, helmet: 1.28, sky: 1.3 } as Record<HypeMove, number>,
  tempo: 0.05,
  in: 0.17,
  out: 0.2,
  /** Seconds from the first touch of a control to the plain riding pose. */
  release: 0.09,
  /** In the shop: seconds before the first move, and between moves. */
  idleFirst: 1.6,
  idleGap: 4.6,
} as const;

const step = THREE.MathUtils.smoothstep;
/** 1 at `at`, falling to 0 `a` before it and `b` after it. */
const hit = (t: number, at: number, a: number, b: number) => step(t, at - a, at) * (1 - step(t, at, at + b));
const CLAPS = [[0.27, 0.56, 0.78], [0.25, 0.47, 0.8]];
const TAPS = [0.25, 0.44];
/** The shake-out starts as the second tap lets go. */
const SHAKE = 0.52;

export class Hype {
  move: HypeMove = 'clap';
  /** Decides the order and the small differences. Set it to replay the same moves. */
  seed = 0;
  /** Which way the chest opens: +1 regular, -1 goofy, so the move faces the camera behind either rider. */
  face: 1 | -1 = 1;
  /** 0..1 how much of the move shows. */
  w = 0;

  // Read by RiderModel.apply. Radians (crouch as in PoseParams), already scaled by `w`.
  crouch = 0;
  hipYaw = 0;
  chestPitch = 0;
  chestRoll = 0;
  chestYaw = 0;
  headPitch = 0;
  headRoll = 0;
  headYaw = 0;
  /** Wrists, in chest space and in helmet space, and how much of the second one counts. */
  readonly chest = [new THREE.Vector3(), new THREE.Vector3()];
  readonly helmet = [new THREE.Vector3(), new THREE.Vector3()];
  onHelmet = 0;
  /** Elbow direction from the shoulder, chest space. */
  readonly elbow = [new THREE.Vector3(), new THREE.Vector3()];
  /** Where the fingers point and the palm faces (chest or helmet space), and how firmly the hand holds that. */
  readonly fingers = [new THREE.Vector3(), new THREE.Vector3()];
  readonly palm = [new THREE.Vector3(), new THREE.Vector3()];
  firm = 0;

  private t = -1;
  private rate = 1;
  private side: 1 | -1 = 1;
  private rhythm = 0;
  private count = 0;
  private last = -1;
  private left = 1;
  private readonly wristQ = new THREE.Quaternion();
  private readonly m = new THREE.Matrix4();
  private readonly m2 = new THREE.Matrix4();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();

  get playing() { return this.t >= 0; }

  /** Start a move: the next one in the seeded order (never the same twice running), or the one asked for. */
  play(move?: HypeMove) {
    const s = this.seed + 17 * this.count++;
    let k = move ? HYPE_MOVES.indexOf(move) : Math.floor((vary(s, 1) + 1) * 1.5) % 3;
    if (!move && k === this.last) k = (k + (vary(s, 2) > 0 ? 1 : 2)) % 3;
    this.last = k;
    this.move = HYPE_MOVES[k];
    this.rate = 1 + HYPE.tempo * vary(s, 3);
    this.side = vary(s, 4) > 0 ? 1 : -1;
    this.rhythm = vary(s, 5) > 0 ? 1 : 0;
    this.t = 0;
    this.left = 1;
  }

  /** A control was touched or the run began: ease out from wherever the move is, right now. */
  release() {
    if (this.t >= 0 && this.left === 1) this.left = 0.999;
  }

  /** Gone at once (a new spawn). */
  reset() {
    this.t = -1;
    this.clear();
  }

  private clear() {
    this.w = this.firm = this.onHelmet = 0;
    this.crouch = this.hipYaw = this.chestPitch = this.chestRoll = this.chestYaw = this.headPitch = this.headRoll = this.headYaw = 0;
  }

  update(dt: number) {
    if (this.t < 0) return;
    this.t += dt * this.rate;
    if (this.left < 1) this.left -= dt / HYPE.release;
    const t = this.t, end = HYPE.length[this.move];
    if (t >= end || this.left <= 0) return this.reset();
    this.clear();
    if (this.move === 'clap') this.clap(t);
    else if (this.move === 'helmet') this.taps(t);
    else this.sky(t);
    const w = (this.w = step(t, 0, HYPE.in) * (1 - step(t, end - HYPE.out, end)) * step(this.left, 0, 1));
    this.crouch *= w;
    this.hipYaw *= w * this.face;
    this.chestPitch *= w;
    this.chestRoll *= w;
    this.chestYaw *= w * this.face;
    this.headPitch *= w;
    this.headRoll *= w;
    this.headYaw *= w * this.face;
    this.firm *= w;
  }

  /** Big, sharp claps up in front of the face, one hand above the other so they read from behind the rider. */
  private clap(t: number) {
    const at = CLAPS[this.rhythm], q = this.side;
    let shut = 0, dip = 0, nod = 0;
    for (let k = 0; k < at.length; k++) {
      shut = Math.max(shut, step(t, at[k] - 0.1, at[k] - 0.012) * (1 - step(t, at[k] + 0.025, at[k] + 0.13)));
      dip += hit(t, at[k] + 0.02, 0.1, 0.17);
      nod += hit(t, at[k] + 0.06, 0.1, 0.18);
    }
    const open = 1 - shut;
    this.crouch = 0.3 * dip - 0.16 * open;
    this.hipYaw = 0.16;
    this.chestYaw = 0.42 + 0.08 * dip;
    this.chestPitch = 0.16 * dip - 0.1 * open;
    this.chestRoll = 0.07 * q * open;
    this.headPitch = 0.2 * nod - 0.08;
    this.headYaw = 0.2;
    this.firm = 1;
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, part = 0.07 + 0.25 * open;
      // The hands part along a slant: one goes up and out, the other down and out.
      this.a.set(0, 0.74 * q, 0.67);
      this.chest[i].set(0.36 - 0.05 * open, -0.03, 0).addScaledVector(this.a, s * part);
      this.palm[i].copy(this.a).multiplyScalar(-s);
      this.fingers[i].set(0.86, 0.36 - 0.12 * s * q, -0.3 * q);
      this.elbow[i].set(-0.1, -0.5 + 0.25 * s * q * open, s * 0.8);
    }
  }

  /** Two knocks on the helmet with both hands, then the whole body shakes loose. */
  private taps(t: number) {
    let on = 0, jolt = 0;
    for (let k = 0; k < TAPS.length; k++) {
      on = Math.max(on, step(t, TAPS[k] - 0.085, TAPS[k] - 0.01) * (1 - step(t, TAPS[k] + 0.02, TAPS[k] + 0.105)));
      jolt += hit(t, TAPS[k] + 0.02, 0.06, 0.13);
    }
    const loose = step(t, SHAKE - 0.04, SHAKE + 0.2), up = 1 - loose;
    // Hips lead, chest and head follow a beat later, all dying away.
    const s0 = t - SHAKE, fade = loose * (1 - 0.75 * step(t, SHAKE + 0.3, HYPE.length.helmet));
    const wag = (lag: number) => Math.sin(Math.PI * 2 * 4.6 * (s0 - lag)) * fade * this.side;
    this.crouch = 0.1 * up + 0.2 * jolt + loose * 0.16 + 0.12 * fade * Math.sin(Math.PI * 2 * 9.2 * s0);
    this.hipYaw = 0.12 * up + 0.2 * wag(0);
    this.chestYaw = 0.4 * up + 0.42 * wag(0.03) + 0.3 * loose;
    this.chestRoll = 0.24 * wag(0.05);
    this.chestPitch = 0.12 * up + 0.08 * jolt + 0.1 * loose;
    this.headPitch = 0.1 * up + 0.18 * jolt + 0.12 * loose;
    this.headYaw = 0.5 * up + 0.3 * loose - 0.6 * wag(0.075);
    this.headRoll = 0.22 * wag(0.09);
    this.onHelmet = up;
    this.firm = up;
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, off = 1 - on, ph = Math.PI * 2 * 6.4 * s0 + i * 2.2;
      this.helmet[i].set(0.02 + 0.05 * off, 0.03 + 0.05 * off, s * (0.192 + 0.12 * off));
      this.palm[i].set(0, -0.25, -s);
      this.fingers[i].set(0.05, 1, -s * (0.45 - 0.35 * off));
      this.chest[i].set(0.2 * loose + 0.09 * fade * Math.sin(ph), -0.36 + 0.09 * fade * Math.cos(ph * 1.13), s * (0.47 + 0.06 * fade * Math.sin(ph * 0.9 + 1)));
      this.elbow[i].set(-0.25, -0.35 - 0.1 * loose, s * (0.9 - 0.3 * loose));
    }
  }

  /** One arm goes round like a windmill and throws both hands at the sky, chest open, up on tall legs. */
  private sky(t: number) {
    const round = step(t, 0.05, 0.5), up = step(t, 0.44, 0.62), pump = hit(t, 0.8, 0.09, 0.11) + hit(t, 1, 0.09, 0.11);
    const wind = hit(t, 0.3, 0.26, 0.22), a = this.side > 0 ? 1 : 0;
    this.crouch = 0.34 * wind - 0.42 * up + 0.2 * pump;
    this.hipYaw = 0.18;
    this.chestYaw = 0.42 + 0.2 * up - 0.2 * this.side * wind;
    this.chestPitch = 0.16 * wind - 0.26 * step(t, 0.47, 0.67) + 0.06 * pump;
    this.chestRoll = 0.14 * this.side * wind;
    this.headPitch = 0.12 * wind - 0.34 * step(t, 0.5, 0.72);
    this.headYaw = 0.25;
    this.firm = up;
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1, ang = -Math.PI * 0.5 - Math.PI * 2 * round;
      if (i === a) this.chest[i].set(0.05 + 0.47 * Math.cos(ang), 0.5 * Math.sin(ang), s * 0.4);
      else this.chest[i].set(0.16 - 0.1 * wind, -0.3, s * (0.42 + 0.08 * wind));
      this.a.set(0.06 + 0.07 * s * this.side, 0.57 - 0.13 * pump, s * 0.33);
      this.chest[i].lerp(this.a, up);
      this.palm[i].set(1, 0.1, -s * 0.35);
      this.fingers[i].set(0, 1, s * 0.2);
      this.elbow[i].set(-0.35 + 0.3 * up, -0.4 + 0.2 * up, s * (0.5 + 0.4 * up));
    }
  }

  /** Carry a wrist from its riding place `from` onto the move at `to`, round the front of the jacket and not through it. */
  carry(from: THREE.Vector3, to: THREE.Vector3, chestQ: THREE.Quaternion) {
    return from.lerp(to, this.w).add(this.b.set(0.6 * this.w * (1 - this.w), 0, 0).applyQuaternion(chestQ));
  }

  /** Where wrist `i` goes, root space. `mid` is between the shoulders, `head` the middle of the helmet. */
  wrist(i: number, mid: THREE.Vector3, chestQ: THREE.Quaternion, head: THREE.Vector3, headQ: THREE.Quaternion, out: THREE.Vector3) {
    out.copy(this.chest[i]).applyQuaternion(chestQ).add(mid);
    return this.onHelmet ? out.lerp(this.b.copy(this.helmet[i]).applyQuaternion(headQ).add(head), this.onHelmet) : out;
  }

  /** Turn hand `i` from its rest (fingers straight out to the side, palm down) to where this move wants it. */
  turn(i: number, chestQ: THREE.Quaternion, headQ: THREE.Quaternion, rest: THREE.Quaternion, out: THREE.Quaternion) {
    basis(this.m, this.fingers[i], this.palm[i]);
    out.setFromRotationMatrix(this.m).premultiply(this.onHelmet > 0.5 ? headQ : chestQ);
    basis(this.m2, this.a.set(0, 0, i ? 1 : -1), DOWN);
    return out.multiply(this.wristQ.setFromRotationMatrix(this.m2).invert()).multiply(rest);
  }
}

const DOWN = new THREE.Vector3(0, -1, 0);
const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3();
/** Right-handed axes from the way the fingers point and the way the palm faces. */
function basis(m: THREE.Matrix4, fingers: THREE.Vector3, palm: THREE.Vector3) {
  X.copy(fingers).normalize();
  Y.copy(palm).addScaledVector(X, -palm.dot(X)).normalize();
  m.makeBasis(X, Y, Z.crossVectors(X, Y));
}
