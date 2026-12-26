import * as THREE from 'three';
import type { PoseParams } from './riderModel';

/**
 * How Hunter's body gets to each pose. `PoseParams` says what the pose is;
 * this layer gives it weight: hips sink and rebound, the weight moves from
 * foot to foot, chest, shoulders, arms, wrists and head each arrive a beat
 * after the part that carries them, and elbows never lock.
 *
 * Drawing only. It reads the ride and never writes to it, and it leaves the
 * board and both boots exactly where the pose put them. A hand on the board or
 * on the snow (`lock`) goes to its real contact point, with no lag.
 *
 * Rig space: +x chest and toe edge, +y up, +z nose. Arm and leg 0 are on the
 * tail side, 1 on the nose side.
 */
export interface BodyDrive {
  /** 0..1 how much of the layer shows. 0 = the plain pose (rolling, sliding or stuck in a crash). */
  live: number;
  /** End that leads travel: +1 nose side, -1 tail side, eased in between. */
  lead: number;
  /** Turn on snow: + heelside, - toeside, already scaled by how hard it loads the legs. */
  turn: number;
  /** 0..1 */
  speed: number;
  /** 0..1 on snow, in the air, on a rail or box. */
  snow: number;
  air: number;
  grind: number;
  /** Whole-body tilt into the turn that the head levels out (rad, about the board's length). */
  tilt: number;
  /** 0..1 how much of a spin or flip is under way: the trick's own pose leads. */
  trick: number;
  brake: number;
  /** -1..1 falling (+) or rising (-) in the air. */
  fall: number;
}

/** One damped spring. Semi-implicit steps of at most 1/120 s keep it the same at any frame rate. */
class Spring {
  x = 0;
  v = 0;
  step(to: number, w: number, zeta: number, h: number) {
    this.v += (w * w * (to - this.x) - 2 * zeta * w * this.v) * h;
    this.x += this.v * h;
  }
  set(x: number) {
    this.x = x;
    this.v = 0;
  }
}

const TURN = Math.PI * 2;
const clamp = THREE.MathUtils.clamp;
const step = THREE.MathUtils.smoothstep;
/** Rises from a to b, falls from b to c. */
const pulse = (t: number, a: number, b: number, c: number) => step(t, a, b) * (1 - step(t, b, c));

/**
 * Hands stop short of a straight arm (share of its length). `rest` to `bent` is where a relaxed arm
 * settles, `soft` to `most` how far a swing can throw it, `grip` to `full` how far it stretches to hold on.
 */
const REACH = { rest: 0.72, bent: 0.92, soft: 0.86, most: 0.97, grip: 0.985, full: 0.996 } as const;
/** Bring `hand` in so its distance from the shoulder eases toward `most` and never passes it. */
function ease(shoulder: THREE.Vector3, hand: THREE.Vector3, soft: number, most: number, amount: number, r: THREE.Vector3) {
  const d = r.subVectors(hand, shoulder).length(), span = most - soft;
  if (d > soft) hand.addScaledVector(r, ((soft + span * (1 - Math.exp(-(d - soft) / span))) / d - 1) * amount);
}
/** The end of any reach. A hand that is holding on (`hold` 0..1) may use nearly the whole arm. */
export function stretch(shoulder: THREE.Vector3, hand: THREE.Vector3, length: number, hold: number, r: THREE.Vector3) {
  ease(shoulder, hand, (REACH.soft + (REACH.grip - REACH.soft) * hold) * length, (REACH.most + (REACH.full - REACH.most) * hold) * length, 1, r);
}

export class BodyMotion {
  readonly drive: BodyDrive = { live: 1, lead: 1, turn: 0, speed: 0, snow: 0, air: 0, grind: 0, tilt: 0, trick: 0, brake: 0, fall: 0 };

  // Read by RiderModel.apply. Metres and radians, added to the pose.
  crouch = 0;
  hipX = 0;
  hipZ = 0;
  hipTilt = 0;
  hipYaw = 0;
  chestPitch = 0;
  chestRoll = 0;
  chestYaw = 0;
  headPitch = 0;
  headRoll = 0;
  headYaw = 0;
  /** Knees apart (+) or in (-) along the board, tail side and nose side. */
  readonly knee = [0, 0];
  /** Elbow direction from the shoulder. */
  readonly elbow = [new THREE.Vector3(), new THREE.Vector3()];
  /** Read by the skin: hand against forearm (rotation vector, rig space) and shoulder lift (rad). */
  readonly wrist = [new THREE.Vector3(), new THREE.Vector3()];
  readonly shrug = [0, 0];

  /** +1 the nose-side arm leads, -1 the tail-side arm (switch). Plain poses are built for +1. */
  get leading() { return 1 + (this.lead - 1) * this.live; }

  private live = 1;
  private lead = 1;
  private t = 0;
  private fresh = true;
  private landAge = 9;
  private landDepth = 0;
  private popAge = 9;
  private popPower = 0;
  private turnWas = 0;
  // This frame's landing, wind-up and cruise, for the arms.
  private sit = 0;
  private rise = 0;
  private load = 0;
  private calm = 0;
  private readonly hip = new Spring();
  private readonly weight = new Spring();
  private readonly sideways = new Spring();
  private readonly hipTurn = new Spring();
  private readonly pitch = new Spring();
  private readonly roll = new Spring();
  private readonly yaw = new Spring();
  private readonly nod = new Spring();
  private readonly level = new Spring();
  private readonly gaze = new Spring();
  private readonly knees = [new Spring(), new Spring()];
  private readonly shoulders = [new Spring(), new Spring()];
  private readonly hands = [0, 1].map(() => ({
    at: new THREE.Vector3(), root: new THREE.Vector3(), v: new THREE.Vector3(), want: new THREE.Vector3(), wantV: new THREE.Vector3(), flex: new THREE.Vector3(), flexV: new THREE.Vector3(),
  }));
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3();

  /** A new run or a teleport: start still, in the pose. */
  reset() {
    this.fresh = true;
    this.landAge = this.popAge = 9;
    this.turnWas = 0;
    for (const s of [this.hip, this.weight, this.sideways, this.hipTurn, this.pitch, this.roll, this.yaw, this.nod, this.level, this.gaze, ...this.knees, ...this.shoulders]) s.set(0);
  }

  /** The board has just taken the rider's weight. depth 0..1 how hard, spin -1..1 what was left of a turn. */
  land(depth: number, spin: number) {
    this.landAge = 0;
    this.landDepth = depth;
    const live = this.live;
    // Everything above the boots is still falling: hips first, then chest and head, arms last.
    this.hip.v += 3 * depth * live;
    this.pitch.v += 2.6 * depth * live;
    this.nod.v += 3 * depth * live;
    this.yaw.v += 2.8 * spin * live;
    for (let i = 0; i < 2; i++) {
      const hand = this.hands[i], back = (i ? 1 : -1) * this.lead < 0 ? 1 : 0;
      hand.v.y -= (2.6 + 0.8 * back) * depth * live;
      hand.v.z += (i ? 1 : -1) * 0.8 * depth * live;
      hand.v.x += (i ? 1 : -1) * 1.6 * spin * live;
      this.shoulders[i].v -= 2.2 * depth * live;
    }
  }

  /** The legs have just thrown the rider up. power 0..1. */
  pop(power: number) {
    this.popAge = 0;
    this.popPower = power;
    this.pitch.v -= 2 * power * this.live;
    for (let i = 0; i < 2; i++) {
      const leads = (i ? 1 : -1) * this.lead > 0;
      this.hands[i].v.y += (leads ? 4 : 3) * power * this.live;
      this.shoulders[i].v += 2 * power * this.live;
    }
  }

  /** Advance the body for this frame. `free` 0..1: arms with no trick to do. */
  update(p: PoseParams, dt: number, free: number) {
    const D = this.drive;
    this.t += dt;
    this.landAge += dt;
    this.popAge += dt;
    if (this.fresh) {
      this.live = D.live;
      this.lead = D.lead;
      this.hip.set(p.crouch);
    }
    this.live += (D.live - this.live) * (1 - Math.exp(-14 * dt));
    this.lead += (D.lead - this.lead) * (1 - Math.exp(-7 * dt));
    const t = this.t, L = this.lead, A = this.landAge, hit = this.landDepth;
    const heel = Math.max(0, D.turn), toe = Math.max(0, -D.turn), turn = Math.abs(D.turn);
    // A grab folds the body onto the board: let the pose have it.
    const open = 1 - p.grabAmount;
    const going = D.snow * step(D.speed, 0.04, 0.3);
    const calm = going * (1 - turn) * (1 - p.load) * free;
    // Edge to edge the legs let go for a moment: up and light, then down into the new turn.
    const swap = dt > 0 ? going * Math.min(1, Math.abs(D.turn - this.turnWas) / dt / 3.2) : 0;
    this.turnWas = D.turn;

    // Down onto the back foot, then up and forward onto the front one.
    const sit = hit * pulse(A, 0, 0.13, 0.5), rise = hit * pulse(A, 0.2, 0.46, 1.05);
    // Spring off the tail: the front knee comes up first.
    const kick = this.popPower * pulse(this.popAge, 0, 0.09, 0.34);

    // Hang time is never still: small corrections run through hips, chest and arms.
    const float = D.air * (1 - D.trick) * step(this.popAge, 0.1, 0.5);
    const slow = Math.sin(t * 0.83) + 0.55 * Math.sin(t * 1.47 + 1.9);
    // Carry the inside knee through an edge change, then settle on the
    // outside leg. A rail correction comes from drift, not a metronome.
    const carve = D.turn * turn * going;
    const rail = D.grind * clamp(3.4 * p.lean - 0.36 * p.armSwing, -1, 1);
    // The ride's existing tuck defines head clearance for low-flip
    // awards. Gather the arms and knees around it without a second tuck.
    const coil = D.air * D.trick * p.tuck * (1 - p.spread);
    const catchUp = hit * pulse(A, 0.25, 0.39, 0.74) * (1 - p.load);
    const weight = L * (0.035 * calm * slow - 0.075 * p.load * (D.snow + D.grind) - 0.16 * sit + 0.11 * rise - 0.12 * kick
      - 0.035 * D.brake * D.snow + 0.03 * p.bend * D.snow + 0.07 * toe - 0.065 * heel + 0.04 * swap + 0.045 * catchUp)
      + 0.24 * p.tweakPitch * (D.snow + D.grind) + 0.045 * float * Math.sin(t * 2 + 0.4);
    const crouch = p.crouch + 0.42 * hit * pulse(A, 0, 0.12, 0.36) - 0.2 * hit * pulse(A, 0.4, 0.62, 0.95) * (1 - Math.min(1, p.touch * 2))
      + 0.09 * calm * (0.5 + 0.5 * Math.sin(t * 2.1)) + 0.16 * p.load * (D.snow + D.grind) - 0.2 * swap + 0.08 * turn * going;
    const yaw = -L * (0.2 * calm + 0.16 * heel - 0.1 * toe + 0.16 * rise - 0.12 * sit) + 0.05 * calm * Math.sin(t * 0.71 + 0.6) - 0.12 * L * float + 0.09 * float * Math.sin(t * 1.7);
    const roll = L * (0.05 * calm + 0.08 * toe - 0.13 * sit + 0.09 * rise - 0.08 * p.load * D.snow) + 0.03 * calm * Math.sin(t * 1.05) + 0.07 * float * Math.sin(t * 2.3 + 1.2);
    const pitch = 0.18 * sit - 0.14 * rise + 0.05 * calm * Math.sin(t * 1.21 + 2) + 0.1 * heel - 0.06 * toe + 0.16 * p.load * D.snow - 0.1 * swap;

    const n = dt > 0 ? Math.max(1, Math.ceil(dt * 120 - 1e-6)) : 0, h = n ? dt / n : 0;
    for (let i = 0; i < n; i++) {
      this.hip.step(crouch, TURN * 3.1, 0.62, h);
      this.weight.step(weight * open, TURN * 1.9, 0.72, h);
      this.sideways.step(0.05 * heel - 0.03 * toe - 0.08 * carve - 0.045 * rail, TURN * 1.7, 0.7, h);
      this.hipTurn.step(p.twist, TURN * 2.1, 0.7, h);
      this.pitch.step((pitch + 0.09 * turn * going) * open, TURN * 1.9, 0.5, h);
      this.roll.step((roll + 0.16 * L * rail - 0.11 * L * carve) * open - this.weight.x * 1.25, TURN * 1.7, 0.55, h);
      this.yaw.step((yaw - 0.14 * L * carve - 0.2 * rail + L * 0.16 * catchUp) * open, TURN * 1.5, 0.58, h);
      this.nod.step(-0.35 * this.pitch.x, TURN * 2.3, 0.5, h);
      this.level.step(-0.45 * D.tilt, TURN * 1.6, 0.8, h);
      this.gaze.step(-L * 0.42 * D.turn * D.snow + 0.26 * p.armSwing * D.air - 0.22 * D.grind * p.twist, TURN * 1.3, 0.85, h);
      for (let k = 0; k < 2; k++) {
        const leads = 0.5 + (k ? 0.5 : -0.5) * L;
        this.knees[k].step((0.2 * leads - 0.17 * (1 - leads)) * (sit + 0.76 * turn + 0.65 * kick + 0.35 * coil + 0.42 * rail) + 0.05 * calm * (leads - 0.3), TURN * 2.4, 0.6, h);
      }
    }

    // A held grab is the plain pose, so the hand reaches the board exactly as built.
    const w = this.live * open;
    // The hips settle into what the chest is still turning away from.
    this.crouch = (this.hip.x - p.crouch) * w;
    this.hipZ = clamp(this.weight.x, -0.13, 0.13) * w;
    this.hipX = this.sideways.x * w;
    this.hipTilt = this.hipZ * 2.5;
    this.hipYaw = (p.twist - this.hipTurn.x) * 0.3 * w;
    this.chestPitch = clamp(this.pitch.x, -0.4, 0.5) * w;
    this.chestRoll = clamp(this.roll.x, -0.4, 0.4) * w;
    this.chestYaw = (clamp(this.yaw.x, -0.6, 0.6) - clamp(p.twist - this.hipTurn.x, -0.5, 0.5) * 0.65) * w;
    this.headPitch = clamp(this.nod.x, -0.35, 0.45) * w;
    this.headRoll = this.level.x * w;
    this.headYaw = (this.gaze.x - 0.55 * this.yaw.x) * w;
    this.knee[0] = this.knees[0].x * w;
    this.knee[1] = this.knees[1].x * w;
    this.rise = rise;
    this.sit = sit;
    this.load = p.load;
    this.calm = calm;
  }

  /**
   * Move hand `i` toward its pose target. `hand` comes in as the target and
   * goes out as where the hand really is. `lock` 0..1: it is holding on to something.
   */
  arm(i: number, shoulder: THREE.Vector3, hand: THREE.Vector3, length: number, lock: number, free: number, twist: number, dt: number) {
    const D = this.drive, s = i ? 1 : -1, t = this.t + i * 2.7, H = this.hands[i], live = this.live;
    const L = this.lead, leads = 0.5 + 0.5 * s * L, trails = 1 - leads;
    const heel = Math.max(0, D.turn), toe = Math.max(0, -D.turn), loose = free * (1 - lock);
    // Each arm has its own job. Cruising, the leading one points over the toe edge and the trailing one
    // rides behind the back. In a turn they bank like wings: inside hand low, outside hand high.
    const o = this.a.set(0, 0, 0);
    const go = D.snow * step(D.speed, 0.04, 0.3) * loose, flat = go * (1 - heel - toe);
    o.x = flat * (0.16 * leads - 0.21 * trails) + go * (heel * (0.3 * leads - 0.24 * trails) + toe * (0.3 * trails - 0.3 * leads)) + this.calm * 0.07 * Math.sin(t * 0.93);
    o.y = flat * (0.07 * leads + 0.1 * trails + 0.05 * D.speed) + go * (heel * (0.2 * leads + 0.12 * trails) + toe * (0.12 * leads + 0.02 * trails)) + this.calm * 0.06 * Math.sin(t * 1.31 + 1);
    o.z = s * go * (0.03 * leads + 0.08 * trails + 0.07 * D.speed + 0.06 * (heel + toe) + 0.12 * toe * leads);
    // Winding up: the arms swing down and back, ready to throw.
    o.x -= clamp(this.load, 0, 1) * D.snow * (0.1 * leads + 0.2 * trails);
    // Touchdown: arms go wide to catch the balance, then float up as the legs stand, the leading one first.
    o.x += (1 - lock) * (this.sit * (0.14 * leads - 0.2 * trails) + this.rise * (0.14 * leads - 0.18 * trails));
    o.y += (1 - lock) * this.rise * (0.18 * leads + 0.14 * trails);
    o.z += s * (1 - lock) * this.rise * 0.1;
    // Hang time: the trailing arm drifts out behind, the leading one stays over the nose. Both lift as the rider drops.
    const hang = D.air * (1 - lock) * (1 - D.trick) * (0.35 + 0.65 * free), drop = Math.max(0, D.fall);
    o.x += hang * (0.14 * leads - 0.28 * trails + 0.05 * Math.sin(t * 2.3));
    o.y += hang * (0.06 * leads + 0.05 * trails + 0.07 * drop + 0.07 * Math.sin(t * 2.9 + 0.8));
    o.z += s * hang * (0.07 + 0.05 * drop);
    // Gather the elbows toward the ribs in rotation. Open on the fall,
    // with the leading arm already pointing at the landing.
    const coil = D.air * D.trick * ((1 - free) * (1 - lock));
    o.y -= coil * (0.18 + 0.06 * trails);
    o.z -= s * 0.14 * coil;
    o.x += D.air * drop * (1 - lock) * (0.08 * leads - 0.07 * trails);
    // On a carve, let the inside arm skim low. Counter a rail wobble
    // across the shoulders, and track the rail with the lead hand.
    const saw = D.grind * (1 - lock) * (1 - D.trick);
    const balance = this.roll.x - 0.5 * this.weight.x;
    o.y -= go * 0.15 * (heel * trails + toe * leads);
    o.y += saw * s * clamp(balance * 0.82 + 0.022 * Math.sin(this.t * 4.3), -0.16, 0.16);
    o.x += saw * (0.12 * leads - 0.09 * trails - this.yaw.x * 0.21);
    // Free hands stay under the shoulders: lifting stops as they get there.
    if (o.y > 0) o.y *= step(shoulder.y - hand.y, 0.06, 0.34);
    hand.addScaledVector(o, live);
    const hold = lock;
    // A free arm aims for a bent elbow. Only its own swing opens it further.
    ease(shoulder, hand, REACH.rest * length, REACH.bent * length, live * (1 - hold), this.b);

    if (this.fresh) {
      H.at.copy(hand);
      H.root.copy(shoulder);
      H.want.copy(hand);
      H.v.set(0, 0, 0);
      H.flex.set(0, 0, 0);
      H.flexV.set(0, 0, 0);
      if (i) this.fresh = false;
    }
    const n = dt > 0 ? Math.max(1, Math.ceil(dt * 120 - 1e-6)) : 0, h = n ? dt / n : 0;
    if (n) H.wantV.subVectors(hand, H.want).divideScalar(dt);
    H.want.copy(hand);
    // The shoulder carries half of the arm along. The rest is swing.
    H.at.addScaledVector(this.b.subVectors(shoulder, H.root), 0.5);
    H.root.copy(shoulder);
    // In a crash the arms keep up with the tumble, but still never teleport.
    const w = TURN * 2.5 * (1 + 2.5 * hold + 1.6 * (1 - live)), z = 0.55 + 0.45 * hold;
    for (let k = 0; k < n; k++) {
      H.v.addScaledVector(this.b.subVectors(hand, H.at), w * w * h).multiplyScalar(1 / (1 + 2 * z * w * h));
      H.at.addScaledVector(H.v, h);
    }
    if (hold > 0.985) {
      H.at.copy(hand);
      H.v.copy(H.wantV).clampLength(0, 3);
    }
    // Never further off than the arm can swing back from.
    this.b.subVectors(H.at, hand).clampLength(0, 0.6);
    H.at.addVectors(hand, this.b);
    hand.lerpVectors(H.at, hand, hold * hold);
    // Keep the backswing in the shoulder's range even as the chest turns
    // through switch. A planted palm or a grab keeps its world-space target.
    const c = Math.cos(twist * live), q = Math.sin(twist * live);
    const local = this.b.subVectors(hand, shoulder);
    const back = -(local.x * c - local.z * q) / length, limit = 0.28;
    if (back > limit) {
      const beyond = back - limit;
      const give = length * (beyond - 0.15 * Math.tanh(beyond / 0.15)) * live * (1 - hold);
      hand.x += c * give;
      hand.z -= q * give;
    }
    stretch(shoulder, hand, length, hold, this.b);

    // Send the elbow behind the wrist on an extension. A fixed down pole
    // otherwise crosses the arm axis as the rear arm swings past the hip.
    const behind = step(back, 0, 0.45) * live * (1 - hold);
    const px = -0.36 - 0.32 * behind, pz = s * (0.56 - free * 0.38 + 0.09 * this.sit * live);
    this.elbow[i].set(px * c + pz * q, -0.24 - 0.1 * live * loose + 0.22 * behind, pz * c - px * q);

    // The hand trails the wrist, and hangs a little when nothing is asked of it.
    const f = this.c.subVectors(hand, shoulder).normalize(), y = f.y;
    o.copy(H.v).multiplyScalar(-0.068);
    o.y -= 0.14 * loose;
    o.cross(f).negate().clampLength(0, 0.25).multiplyScalar(1 - hold);
    for (let k = 0; k < n; k++) {
      H.flexV.addScaledVector(this.b.subVectors(o, H.flex), 25 * 25 * h).multiplyScalar(1 / (1 + 2 * 0.5 * 25 * h));
      H.flex.addScaledVector(H.flexV, h);
      this.shoulders[i].step(clamp(0.34 * (y + 0.72), 0, 0.3) * (1 - hold), TURN * 2.6, 0.55, h);
    }
    this.wrist[i].copy(H.flex).multiplyScalar(live * (1 - hold));
    this.shrug[i] = clamp(this.shoulders[i].x, -0.16, 0.45) * live * (1 - hold);
  }
}
