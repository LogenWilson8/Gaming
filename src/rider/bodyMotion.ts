import * as THREE from 'three';
import type { PoseParams } from './riderModel';
import { RideLine } from './rideLine';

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
  /** Signed rotation, for leading with the eyes and unwinding at touchdown. */
  spin: number;
  /** Signed flip rate in the direction of travel, independent of stance. */
  flip: number;
  /** Spread into rail balance just before contact. */
  metal: number;
  brake: number;
  /** -1..1 falling (+) or rising (-) in the air. */
  fall: number;
  /** Projected landing pressure as the feet reach down. */
  approach: number;
  /** How far the flight is inverted, independent of flip direction. */
  inverted: number;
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
// One starting sequence per session. Each rider consumes their own copy.
const STYLE_SEED = (Date.now() ^ Math.floor(performance.now() * 1000)) >>> 0;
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
  readonly line = new RideLine();
  readonly drive: BodyDrive = { live: 1, lead: 1, turn: 0, speed: 0, snow: 0, air: 0, grind: 0, tilt: 0, trick: 0, spin: 0, flip: 0, metal: 0, brake: 0, fall: 0, approach: 0, inverted: 0 };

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
  private charge = 0;
  private bomb = 0;
  // Keep style draws independent of terrain, crash and scoring randomness.
  // A restart continues the sequence. A held jump draws only once.
  private styleSeed = STYLE_SEED;
  private loaded = false;
  private tuckBias = 0;
  private reachBias = 0;
  private driftBias = 0;
  private readonly squat = new Spring();
  private readonly rail = new Spring();
  private readonly trim = new Spring();
  sleeveRoom = 0;
  drop = 0;

  private accent() {
    this.styleSeed = (Math.imul(1664525, this.styleSeed) + 1013904223) >>> 0;
    return this.styleSeed / 2147483648 - 1;
  }
  private gather = 0;
  private calm = 0;
  private coast = 0;
  private guide = 0;
  private sweep = 0;
  private foldAir = 0;
  private openAir = 0;
  private carry = 0;
  /** Delayed response of loose fabric to compression and extension. */
  billow = 0;
  // Torso angles about the helmet during a free inversion.
  airHinge = 0;
  airBank = 0;
  airYaw = 0;
  private readonly counter = new Spring();
  private readonly compression = new Spring();
  private readonly hinge = new Spring();
  private readonly wind = new Spring();
  private readonly hip = new Spring();
  private readonly weight = new Spring();
  private readonly sideways = new Spring();
  private readonly hipTurn = new Spring();
  private readonly fold = new Spring();
  private readonly pitch = new Spring();
  private readonly roll = new Spring();
  private readonly yaw = new Spring();
  private readonly nod = new Spring();
  private readonly level = new Spring();
  private readonly gaze = new Spring();
  private readonly knees = [new Spring(), new Spring()];
  private readonly shoulders = [new Spring(), new Spring()];
  private readonly hands = [0, 1].map(() => ({
    axis: new THREE.Vector3(), bend: new THREE.Vector3(), reaching: 0,
    at: new THREE.Vector3(), root: new THREE.Vector3(), v: new THREE.Vector3(), want: new THREE.Vector3(), wantV: new THREE.Vector3(), flex: new THREE.Vector3(), flexV: new THREE.Vector3(),
  }));
  private frameTime = 0;
  private readonly rotate = new THREE.Quaternion();
  private readonly a = new THREE.Vector3();
  private readonly b = new THREE.Vector3();
  private readonly c = new THREE.Vector3();

  /** A new run or a teleport: start still, in the pose. */
  reset(styleSeed = this.styleSeed) {
    this.styleSeed = styleSeed;
    this.line.reset();
    this.loaded = false;
    this.tuckBias = this.reachBias = this.driftBias = 0;
    this.squat.set(0);
    this.rail.set(0);
    this.trim.set(0);
    this.fresh = true;
    this.t = this.landDepth = this.popPower = 0;
    this.landAge = this.popAge = 9;
    this.turnWas = this.coast = this.guide = this.carry = this.billow = 0;
    for (const s of [this.counter, this.compression, this.hinge, this.wind, this.hip, this.weight, this.sideways, this.hipTurn, this.fold, this.pitch, this.roll, this.yaw, this.nod, this.level, this.gaze, ...this.knees, ...this.shoulders]) s.set(0);
  }

  /** The board has just taken the rider's weight. depth 0..1 how hard, spin -1..1 what was left of a turn. */
  land(depth: number, spin: number) {
    this.landAge = 0;
    this.landDepth = depth;
    const live = this.live;
    // Everything above the boots is still falling: hips first, then chest and head, arms last.
    this.hip.v += 3 * depth * live;
    // No simultaneous head and chest kick. The rib cage follows hip
    // velocity, and the head follows the rib cage.
    this.fold.v += 1.4 * depth * live;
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
    this.landAge = 9;
    this.hip.v -= 1.8 * power * this.live;
    // Shoulder travel already pulls the arms up. Their existing velocity
    // carries through takeoff while the legs extend under the jacket.
  }

  /** Advance the body for this frame. `free` 0..1: arms with no trick to do. */
  update(p: PoseParams, dt: number, free: number) {
    const D = this.drive;
    this.frameTime = dt;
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

    // Let each edge load the feet in sequence. On a rail use the actual
    // correction and spread the arms around it, even at low speed.
    const bank = D.turn * going, balance = D.grind * clamp(p.lean * 3.6 - p.armSwing * 0.24, -1, 1);
    const coil = D.air * D.trick * (1 - p.spread);
    // Down onto the back foot, then up and forward onto the front one.
    const sit = hit * pulse(A, 0, 0.16, 0.56), rise = hit * pulse(A, 0.24, 0.58, 1.12);
    // Spring off the tail: the front knee comes up first.
    const kick = this.popPower * pulse(this.popAge, 0, 0.075, 0.29);
    const drive = this.popPower * pulse(this.popAge, 0.07, 0.24, 0.51);
    const gather = Math.max(0, p.load - Math.abs(p.bomb)) * (D.snow + D.grind);
    if (dt > 0 && gather > 0.035 && !this.loaded && D.live) {
      this.loaded = true;
      this.tuckBias = this.accent();
      this.reachBias = this.accent();
      this.driftBias = this.accent();
    }
    if (p.load < 0.015) this.loaded = false;
    const rail = Math.max(D.grind, D.metal);
    const depth = step(gather, 0.02, 0.95) * (1 - 0.64 * rail);
    const settle = hit * pulse(A, 0, 0.11 + 0.035 * this.tuckBias, 0.49 + 0.08 * this.tuckBias);
    // The hands and shoulders start opening while the deck is still
    // turning. Keep the direction of the flip separate from its speed.
    const sight = Math.max(D.approach, D.metal);
    const spot = sight * (1 - D.trick);
    const flight = D.air * (1 - D.metal) * (1 - p.flail);
    const turnOver = D.flip * flight * (1 - sight);
    const foldAir = (0.36 * D.trick + 0.64 * D.inverted) * flight * (1 - sight);
    const sweep = kick + 0.52 * drive;
    this.sweep = sweep;
    this.foldAir = foldAir;
    this.openAir = sight * flight;

    // Hang time is never still: small corrections run through hips, chest and arms.
    const float = D.air * (1 - D.trick) * step(this.popAge, 0.1, 0.5);
    const slow = Math.sin(t * 0.83) + 0.55 * Math.sin(t * 1.47 + 1.9);
    const weight = L * (this.line.weight + 0.035 * calm * slow - 0.108 * gather - 0.126 * sit + 0.076 * rise - 0.083 * kick + 0.068 * drive + 0.038 * spot
      - 0.035 * D.brake * D.snow + 0.09 * p.bend * D.snow + 0.07 * toe - 0.065 * heel + 0.04 * swap)
      + 0.24 * p.tweakPitch * (D.snow + D.grind) + 0.045 * float * Math.sin(t * 2 + 0.4);
    // The suspension already moves the knees. Absorb only the remaining
    // travel, without pulling them back above the riding pose on rebound.
    // The ground tuck loads the lead leg. In powder, sit back on the tail.
    const pressure = bank * step(p.crouch, 0.52, 0.8) * (1 - gather);
    const arc = D.spin * (1 - D.approach);
    const cushion = Math.max(0, 1.12 - p.crouch);
    const crouch = p.crouch + this.line.flex + 0.61 * cushion * sit - 0.052 * rise + 0.085 * gather + 0.095 * Math.abs(pressure)
      + 0.09 * calm * (0.5 + 0.5 * Math.sin(t * 2.1)) + 0.16 * p.load * (D.snow + D.grind) - 0.2 * swap;
    const yaw = L * this.line.turn - L * (0.2 * calm + 0.16 * heel - 0.1 * toe + 0.16 * rise - 0.12 * sit) + 0.05 * calm * Math.sin(t * 0.71 + 0.6) - 0.12 * L * float + 0.09 * float * Math.sin(t * 1.7);
    const roll = L * (-0.08 * this.line.reach + 0.05 * calm + 0.08 * toe - 0.13 * sit + 0.09 * rise - 0.08 * p.load * D.snow) + 0.03 * calm * Math.sin(t * 1.05) + 0.07 * float * Math.sin(t * 2.3 + 1.2);
    const pitch = 0.18 * sit - 0.14 * rise + 0.05 * calm * Math.sin(t * 1.21 + 2) + 0.1 * heel - 0.06 * toe + 0.16 * p.load * D.snow - 0.1 * swap;

    const n = dt > 0 ? Math.max(1, Math.ceil(dt * 120 - 1e-6)) : 0, h = n ? dt / n : 0;
    for (let i = 0; i < n; i++) {
      // Stack over the board before popping. Let the ribs follow the
      // legs, then let the shoulders unwind as the feet come through.
      // Ankles and knees take the load. Follow the balance correction
      // into a rail and let it unwind over the first frames off the end.
      this.squat.step(depth * (0.125 + 0.022 * this.tuckBias) + 0.067 * settle,
        this.squat.x > depth * 0.12 ? 23 : 17, 0.95, h);
      this.rail.step(rail, 19, 0.96, h);
      this.trim.step(balance + 0.32 * D.spin * D.metal, 13, 0.88, h);
      this.counter.step(L * (turnOver - 0.4 * D.spin * flight), 19, 0.84, h);
      this.compression.step(going * free * (0.3 + 0.08 * turn) + 0.16 * gather
        + 0.19 * cushion * sit - 0.28 * kick + 0.41 * drive + 0.18 * foldAir, 20, 0.78, h);
      this.hinge.step(going * free * (0.30 - 0.09 * toe) + 0.15 * gather + 0.11 * sit - 0.14 * sweep
        + 0.16 * foldAir + 0.013 * this.compression.v, 15, 0.82, h);
      this.wind.step(L * (-0.29 * going * free + 0.26 * gather - 0.46 * sweep
        - 0.33 * foldAir + 0.17 * sit), 13, 0.8, h);
      this.hip.step(crouch, TURN * 3.1, this.hip.v < 0 && this.popAge > 0.18 ? 0.86 : 0.68, h);
      this.weight.step((weight + L * (0.035 * Math.abs(pressure) - 0.026 * this.line.float)) * open, TURN * 1.9, 0.72, h);
      this.sideways.step(0.05 * heel - 0.03 * toe - 0.065 * bank - 0.055 * balance, TURN * 1.7, 0.78, h);
      this.hipTurn.step(p.twist - 0.12 * arc + 0.09 * L * pressure, TURN * 2.1, 0.7, h);
      // The same transfer drives the knees and the spine. The shoulders
      // catch up as the pelvis slows, then release through the elbows.
      const sink = clamp(this.hip.v * 0.055, -0.24, 0.24);
      this.fold.step((sink + 0.095 * gather - 0.09 * kick + 0.052 * spot) * open, TURN * 2.9, 0.84, h);
      this.pitch.step((pitch + this.fold.x) * open, TURN * 2.1, 0.76, h);
      this.roll.step((roll + L * (0.18 * balance - 0.09 * bank)) * open - this.weight.x * 1.25, TURN * 1.7, 0.65, h);
      this.yaw.step((yaw + 0.64 * this.weight.x - 0.12 * bank * L - 0.17 * pressure * L + 0.22 * arc) * open, TURN * 1.75, 0.76, h);
      this.nod.step(this.line.nod - 0.48 * this.pitch.x + 0.12 * spot + 0.23 * this.fold.x, TURN * 2.35, 0.72, h);
      this.level.step(-0.45 * D.tilt, TURN * 1.6, 0.8, h);
      this.gaze.step(-L * (0.42 * D.turn * D.snow + 0.16 * pressure) + 0.46 * arc, TURN * 2.1, 0.85, h);
      for (let k = 0; k < 2; k++) {
        const leads = 0.5 + (k ? 0.5 : -0.5) * L;
        this.knees[k].step((0.2 * leads - 0.17 * (1 - leads)) * (sit + 0.68 * turn + 0.5 * kick + 0.4 * coil + 0.45 * balance + 0.48 * turnOver) + 0.05 * calm * (leads - 0.3)
          + (k ? 1 : -1) * this.weight.x * 0.58 + sink * 0.32 + gather * 0.065 * (1 - leads), TURN * 2.55, 0.73, h);
      }
    }

    // A held grab is the plain pose, so the hand reaches the board exactly as built.
    const w = this.live * open;
    // The hips settle into what the chest is still turning away from.
    // Lengthen the torso-to-deck line slightly under the pull of an
    // inverted board. Keep the original helmet clearance on low flips.
    this.crouch = (this.hip.x - p.crouch - 0.046 * D.inverted) * w;
    this.hipZ = clamp(this.weight.x, -0.13, 0.13) * w;
    this.hipX = this.sideways.x * w;
    this.hipTilt = this.hipZ * 2.5;
    this.hipYaw = (p.twist - this.hipTurn.x) * 0.3 * w;
    this.chestPitch = clamp(this.pitch.x, -0.4, 0.5) * w;
    this.chestRoll = clamp(this.roll.x, -0.4, 0.4) * w;
    this.chestYaw = (clamp(this.yaw.x, -0.6, 0.6) - clamp(p.twist - this.hipTurn.x, -0.5, 0.5) * 0.65) * w;
    this.headPitch = clamp(this.nod.x, -0.35, 0.45) * w;
    this.headRoll = this.level.x * w;
    this.headYaw = (this.line.look + this.gaze.x - 0.55 * this.yaw.x) * w;
    this.knee[0] = this.knees[0].x * w;
    this.knee[1] = this.knees[1].x * w;
    // A loose shell follows the hips through both pop and absorption.
    const pressureChange = Math.min(1, Math.abs(this.hip.v + this.compression.v) * 0.17 + foldAir * 0.45);
    this.billow += (pressureChange * w - this.billow) * (1 - Math.exp(-9 * dt));
    // Snow proximity and helmet contacts use the fitted head. Ease
    // the extra torso motion away before inversion, keeping the movement
    // through the knees and free gloves while the head passes the lip.
    const upright = w * D.live * (D.snow + D.air * (1 - step(D.inverted, 0, 0.65)));
    this.crouch += upright * this.compression.x;
    this.chestPitch += upright * this.hinge.x;
    this.chestYaw += upright * this.wind.x;
    this.headPitch -= upright * 0.48 * this.hinge.x;
    this.headYaw -= upright * 0.55 * this.wind.x;
    // A flip winds around the leading shoulder. Counter through the
    // hips, reaching one knee through the opening under the other arm.
    // Lead the inversion with the knees. Tuck builds over the ascent
    // and gives us the release on descent without an angle threshold.
    const pivot = w * D.live * flight * step(p.tuck, 0.08, 0.6);
    this.airHinge = pivot * (0.075 + 0.055 * foldAir);
    this.airBank = -pivot * 0.135 * this.counter.x;
    this.airYaw = pivot * (0.45 * this.wind.x - 0.1 * this.counter.x);
    const shift = upright * L * (0.011 * this.wind.v + 0.05 * this.line.reach - 0.05 * sit);
    this.hipZ = clamp(this.hipZ + shift, -0.145, 0.145);
    this.hipTilt += 1.7 * shift;
    this.chestRoll -= 1.6 * shift;
    const bar = this.rail.x * w;
    const trim = this.trim.x * w;
    const load = this.squat.x * w * (1 - step(D.inverted, 0, 0.55));
    this.drop = load + 0.052 * bar;
    this.hipX -= 0.56 * load + 0.035 * trim;
    this.hipZ += L * (0.16 * load * this.driftBias + 0.028 * trim);
    this.knee[0] -= 0.87 * load + 0.065 * bar;
    this.knee[1] += 0.87 * load + 0.065 * bar;
    this.chestPitch -= 1.44 * load + 0.095 * bar;
    this.headPitch += 0.71 * load;
    this.chestYaw += load * (0.6 * this.driftBias - 2.8 * p.twist) - 0.15 * trim;
    this.chestRoll += L * (0.48 * load * this.reachBias + 0.07 * bar) - 0.14 * trim;
    this.rise = rise;
    this.sit = sit;
    // Follow the actual load through release, including tuck + jump.
    // Hold the gloves clear of the folded jacket as the chest turns.
    this.charge = step(p.load, 0.03, 0.74) * D.live * (1 - p.grabAmount)
      * (1 - step(Math.max(p.touch, p.plant, p.flail, p.seat), 0, 0.2));
    this.bomb = Math.abs(p.bomb);
    this.sleeveRoom = Math.max(this.charge * (1 - this.bomb), this.rail.x, D.air, p.grabAmount,
      D.snow * (1 - step(A, 0.28, 0.78))) * D.live;
    this.calm = calm;
    // A straight jump gathers the arms close. A hill bomb also holds jump
    // and a tail press, but keeps the low, relaxed tuck.
    this.gather = Math.max(0, p.load - Math.abs(p.bomb));
    const press = Math.abs(p.tweakPitch) * 3 - Math.abs(p.bomb);
    const task = Math.max(press, p.grabAmount, p.touch, p.plant, p.cross, p.flail, p.seat, Math.abs(p.tip));
    const rolling = Math.max(Math.abs(p.bomb), step(D.speed, 0.01, 0.08));
    // Steering changes which hand balances the edge. It never releases the
    // other arm from its stance, even when the turn is fully loaded.
    const coast = D.snow * D.live * rolling * step(A, 0.32, 0.9) * (1 - step(Math.max(task, p.spread), 0.02, 0.4));
    // The hands open on takeoff and landing, but keep the elbows bending
    // the same way. Ease back to the trick pole when a hand has a job.
    this.coast = this.fresh ? coast : this.coast + (coast - this.coast) * (1 - Math.exp(-(D.air ? 7 : 14) * dt));
    // Keep one arc through takeoff, flight and the first compression.
    // A grab, hand plant, recovery or balance on metal owns its original targets.
    const carry = (flight + D.snow * (1 - step(A, 0.18, 0.72))) * (1 - step(task, 0, 0.2)) * D.live;
    this.carry += (carry - this.carry) * (1 - Math.exp(-18 * dt));
    const openArms = D.air + D.snow * (1 - step(A, 0.45, 0.9));
    const guide = D.live * openArms * (1 - step(task, 0.02, 0.4));
    this.guide += (guide - this.guide) * (1 - Math.exp(-16 * dt));
  }

  /** Keep a bent elbow on its previous side of the shoulder-wrist axis
   * as that axis passes through the aim pole. Transporting the old bend
   * before turning it avoids a half-turn in one frame. Wrist IK is exact. */
  guideElbow(i: number, axis: THREE.Vector3, bend: THREE.Vector3, chest: THREE.Quaternion, poleWeight: number) {
    const arm = this.hands[i];
    // Work in the moving shoulder frame. A fixed aim pole can point
    // straight down the arm. As the wrist crosses it the projected pole
    // reverses, even if a speed limit spreads the reversal over many frames.
    const dir = this.a.copy(axis).applyQuaternion(this.rotate.copy(chest).invert());
    const side = i ? 1 : -1;
    const outward = side * (0.29 + 0.37 * this.sleeveRoom - 0.69 * this.rail.x);
    const hinge = this.b.set(-1, 0, outward);
    // Shortest swing from a hanging arm to this reach. Transport the
    // elbow out with the upper arm, never through the middle of the sleeve.
    const down = this.c.set(0, -1, 0);
    hinge.applyQuaternion(this.rotate.setFromUnitVectors(down, dir)).applyQuaternion(chest).normalize();
    const sine = this.c.crossVectors(hinge, bend).dot(axis);
    const swivel = Math.atan2(sine, hinge.dot(bend));
    // A sine weight agrees on both sides of the pole's +/-pi seam.
    const range = (0.26 + 0.44 * arm.reaching) * poleWeight;
    const amount = this.live * (1 - step(dir.y, 0.66, 0.95));
    bend.applyQuaternion(this.rotate.setFromAxisAngle(axis, (range * sine - swivel) * amount));
    if (arm.bend.lengthSq() && axis.lengthSq()) {
      arm.bend.applyQuaternion(this.rotate.setFromUnitVectors(arm.axis, axis));
      const angle = Math.atan2(this.a.crossVectors(arm.bend, bend).dot(axis), arm.bend.dot(bend));
      const limit = this.frameTime * (9 + 3 * arm.reaching);
      if (Math.abs(angle) > limit)
        bend.copy(arm.bend).applyQuaternion(this.rotate.setFromAxisAngle(axis, clamp(angle, -limit, limit)));
    }
    arm.axis.copy(axis);
    arm.bend.copy(bend);
  }

  /**
   * Move hand `i` toward its pose target. `hand` comes in as the target and
   * goes out as where the hand really is. `lock` 0..1: it is holding on to something.
   */
  arm(i: number, shoulder: THREE.Vector3, hand: THREE.Vector3, length: number, lock: number, free: number, twist: number, dt: number, pelvis?: THREE.Object3D, chest?: THREE.Quaternion) {
    const D = this.drive, s = i ? 1 : -1, t = this.t + i * 2.7, H = this.hands[i], live = this.live;
    const L = this.lead, leads = 0.5 + 0.5 * s * L, trails = 1 - leads;
    const heel = Math.max(0, D.turn), toe = Math.max(0, -D.turn), loose = free * (1 - lock);
    // The leading glove opens over the toe edge as the knees absorb the
    // landing. Keep the other forearm forward as the shoulders catch up.
    const o = this.a.set(0, 0, 0);
    const go = D.snow * step(D.speed, 0.04, 0.3) * loose, flat = go * (1 - heel - toe);
    o.x = flat * (0.18 * leads + 0.045 * trails) + go * (heel * 0.2 * leads + toe * 0.14 * trails) + this.calm * 0.07 * Math.sin(t * 0.93);
    o.y = flat * (0.07 * leads + 0.1 * trails + 0.05 * D.speed) + go * (heel * (0.2 * leads + 0.12 * trails) + toe * (0.12 * leads + 0.02 * trails)) + this.calm * 0.06 * Math.sin(t * 1.31 + 1);
    o.z = s * go * (0.03 * leads + 0.08 * trails + 0.07 * D.speed + 0.06 * (heel + toe) + 0.12 * toe * leads);
    // Touchdown: arms go wide to catch the balance, then float up as the legs stand, the leading one first.
    o.x += (1 - lock) * ((this.sit + this.rise) * 0.14 * leads);
    o.y += (1 - lock) * this.rise * (0.18 * leads + 0.14 * trails);
    o.z += s * (1 - lock) * this.rise * 0.1;
    o.y += (1 - lock) * this.fold.x * (0.26 * leads + 0.16 * trails);
    o.z += (1 - lock) * (0.47 * this.weight.x + 0.09 * s * D.approach);
    // Let the arms open away from the sides as the legs come up.
    const hang = D.air * (1 - lock) * (1 - D.trick) * (0.35 + 0.65 * free), drop = Math.max(0, D.fall);
    o.x += hang * (0.14 * leads + 0.025 * trails + 0.035 * Math.sin(t * 2.3));
    o.y += hang * (0.06 * leads + 0.05 * trails + 0.07 * drop + 0.07 * Math.sin(t * 2.9 + 0.8));
    o.z += s * hang * (0.09 + 0.04 * leads + 0.05 * drop);
    // The inside hand drops with the edge. Fold the elbows in rotation,
    // then let the lead hand open first as the rider spots the landing.
    const coil = D.air * D.trick * (1 - lock) * (1 - free);
    o.y -= go * 0.14 * (heel * trails + toe * leads) + coil * (0.11 + 0.075 * trails);
    o.z -= s * 0.12 * coil;
    o.x += hang * drop * (0.1 * leads - 0.04 * trails);
    const balance = (D.grind + D.metal) * (1 - lock) * (1 - D.trick);
    o.z += s * 0.12 * balance;
    o.y += balance * s * (clamp(this.roll.x, -0.17, 0.17) + 0.025 * Math.sin(this.t * 4.3));
    o.x += balance * (0.12 * leads - 0.1 * trails - 0.17 * this.yaw.x);
    // Free hands stay under the shoulders: lifting stops as they get there.
    if (o.y > 0) o.y *= step(shoulder.y - hand.y, 0.06, 0.34);
    hand.addScaledVector(o, live);
    // Settle beside the hips before the hand spring. Follow some of the
    // shoulder's forward travel as the rider folds, with a little free swing.
    const rest = pelvis ? this.coast * (1 - lock) : 0;
    if (pelvis && rest) {
      const fold = Math.max(0, shoulder.x - pelvis.position.x);
      const drop = Math.min(-0.04, shoulder.y - pelvis.position.y - 0.88 * length);
      // The front hand opens just beyond the knee. Let the trailing glove
      // sink beside the thigh as the shoulders roll, on either edge.
      const edge = heel + toe;
      const side = this.b.set(
        0.179 + 0.32 * fold + 0.035 * leads + 0.045 * (heel * trails + toe * leads) + 0.03 * toe
          + 0.015 * Math.sin(t * 1.6) + this.gather * (0.07 * leads - 0.035 * trails),
        drop + leads * (0.09 * heel + 0.045 * toe + 0.065 * this.gather) + 0.012 * Math.sin(t * 2.1),
        s * (0.37 + 0.015 * leads - 0.16 * drop + edge * (0.05 + 0.06 * leads)),
      );
      this.line.balance(side, leads, s);
      // Let the elbows trail. The downhill hand moves ahead as the hips sink.
      const edgeLoad = edge * (1 - this.gather);
      side.x += 0.055 * edgeLoad - 0.038 * trails;
      side.y += 0.042 * trails + 0.035 * edgeLoad * (trails - leads);
      side.z += s * (0.054 * edgeLoad * leads - 0.028 * trails);
      // The front sleeve clears the ribs. The rear arm trails the hip
      // instead of mirroring the same right angle at both elbows.
      side.x += (0.19 - 0.16 * heel) * leads + (0.04 + 0.055 * heel) * trails + 0.23 * fold - 0.05 * trails * this.gather;
      side.y += 0.085 * leads - 0.09 * trails - 0.115 * this.gather;
      side.z += s * (0.016 + 0.01 * edgeLoad + 0.045 * this.gather);
      hand.lerp(side.applyQuaternion(pelvis.quaternion).add(pelvis.position), rest);
    }
    if (pelvis && this.charge) {
      // Target the outside of each knee in the pelvis frame. A target
      // below a pitched rib cage points backwards during a deep tuck.
      // Wind the arms around the turn with their own shoulders.
      const knee = this.b.set(0.47 + 0.08 * leads + 0.06 * heel + 0.055 * this.driftBias,
        -0.19 + 0.07 * leads + 0.06 * (heel * trails + toe * leads) + 0.11 * s * L * this.reachBias,
        s * (0.55 + 0.07 * leads + 0.035 * (heel + toe) + 0.065 * this.driftBias));
      // A hill bomb holds the same button but keeps both gloves tucked.
      if (this.bomb) knee.lerp(this.c.set(0.46 + 0.14 * leads + 0.06 * heel,
        -0.255 + 0.115 * leads + 0.045 * (heel * trails + toe * leads),
        s * (0.42 + 0.045 * leads + 0.035 * (heel + toe))), this.bomb);
      knee.applyQuaternion(pelvis.quaternion).add(pelvis.position);
      hand.lerp(knee, this.charge * (1 - lock));
    }
    const rail = this.rail.x * live * (1 - lock) * (1 - this.charge * 0.7);
    if (rail) {
      // Keep the leading glove out over the line. The trailing elbow
      // floats wider as the hips correct a slip in the opposite direction.
      const lean = this.trim.x, offset = s * L;
      const balance = this.b.set(0.16 + 0.17 * leads - 0.19 * lean + 0.08 * this.driftBias,
        -0.3 + 0.18 * leads + s * lean * 0.23 + offset * 0.15 * this.reachBias
          + 0.012 * offset * this.rail.v - 0.08 * trails * this.driftBias,
        s * (0.48 + 0.15 * trails + 0.075 * Math.abs(lean)));
      hand.lerp(balance.add(shoulder), rail);
    }
    const carryArm = this.carry * live * (1 - lock) * (1 - rail);
    if (carryArm) {
      // Let the front hand lead the pop. Draw it toward the knee as
      // the rear sleeve opens, then trade reach while spotting snow.
      const fold = this.foldAir, reach = this.openAir, lift = this.sweep;
      const swing = s * D.spin * (1 - reach);
      const side = this.b.set(
        0.36 * leads + 0.015 * trails + fold * (0.065 * trails - 0.41 * leads)
          + 0.19 * swing + 0.13 * reach * leads - 0.075 * lift * trails + 0.09 * this.driftBias,
        -0.39 + 0.12 * leads - lift * (0.075 * leads + 0.045 * trails)
          + s * L * this.reachBias * (0.15 - 0.12 * fold)
          + fold * (0.235 * trails - 0.32 * leads) + 0.085 * reach - 0.08 * this.sit * trails,
        s * (0.33 + 0.065 * lift + fold * (0.18 * trails - 0.16 * leads) + 0.24 * reach + 0.075 * this.sit),
      );
      hand.lerp(side.add(shoulder), carryArm);
    }
    const hold = lock;
    H.reaching = hold;
    // A free arm aims for a bent elbow. Only its own swing opens it further.
    const drape = Math.max(rest, carryArm, rail);
    ease(shoulder, hand, (REACH.rest + 0.095 * drape) * length, (REACH.bent + 0.03 * drape) * length, live * (1 - hold), this.b);

    if (this.fresh) {
      H.bend.set(0, 0, 0);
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
    // The shoulder carries most of the arm along. The rest is swing.
    H.at.addScaledVector(this.b.subVectors(shoulder, H.root), 0.68 - 0.15 * rest);
    H.root.copy(shoulder);
    // In a crash the arms keep up with the tumble, but still never teleport.
    const drift = live * loose;
    const w = TURN * (2.5 - 0.52 * drift + carryArm * (0.46 + 0.32 * leads)) * (1 + 2.5 * hold + 1.6 * (1 - live)), z = 0.55 + 0.45 * hold + 0.14 * drift;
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
    // The free forearm follows through along a curved path. A straight
    // chord between opposite reaches would fold the hand into the shoulder.
    if (carryArm) {
      const span = this.b.subVectors(hand, shoulder).length();
      const radius = length * (0.86 - 0.11 * leads * this.foldAir);
      if (span > 0.001 && span < radius) {
        const slack = radius - span;
        hand.addScaledVector(this.b, carryArm * slack * step(slack, 0, 0.07) / span);
      }
    }
    // A bent arm needs more room in front of the shoulder than a
    // long reach. Rotate the free wrist into that range in chest space.
    // Keep the reach length so that the elbow doesn't fold back as the
    // hand comes forward. A board grip or a snow plant owns its target.
    if (chest && D.live && lock < 1) {
      const reach = this.b.subVectors(hand, shoulder).applyQuaternion(this.rotate.copy(chest).invert());
      const span = reach.length();
      if (span > 1e-5) {
        const range = D.live * (1 - step(lock, 0, 0.65));
        const near = clamp(span / length, 0.04, 1);
        // Half-angle of the two-bone solve minus 36 degrees of extension.
        const limit = 0.809 * Math.sqrt(1 - near * near) - 0.588 * near;
        const forward = reach.x / span;
        if (forward < limit) {
          // Preserve the lateral sweep across the body during wind-up.
          const radius = span * Math.sqrt(1 - limit * limit);
          const around = Math.hypot(reach.y, reach.z);
          if (around > 1e-5) reach.multiplyScalar(radius / around);
          else reach.set(0, -radius, 0);
          reach.x = limit * span;
          reach.applyQuaternion(chest);
          hand.lerp(reach.add(shoulder), range);
        }
      }
    }
    // Keep the sleeve clear of the ribs even when a free hand swings
    // across a twisted chest. Open the whole reach sideways, preserving
    // its length, before solving either bone. Ease off for a planted hand.
    if (chest && this.sleeveRoom && lock < 1) {
      const reach = this.b.subVectors(hand, shoulder).applyQuaternion(this.rotate.copy(chest).invert());
      const span = reach.length();
      const width = span * (0.34 - 0.22 * step(reach.x, 0.16, 0.4));
      if (s * reach.z < width && span > 1e-5) {
        const plane = Math.hypot(reach.x, reach.y);
        const radius = Math.sqrt(span * span - width * width);
        if (plane > 1e-5) reach.multiplyScalar(radius / plane);
        else reach.set(0, -radius, 0);
        reach.z = s * width;
        hand.lerp(reach.applyQuaternion(chest).add(shoulder), this.sleeveRoom * (1 - step(lock, 0, 0.88)));
      }
    }
    // Reach: ease into the end of the arm instead of snapping straight. A hand that is holding on may use nearly all of it.
    stretch(shoulder, hand, length, hold, this.b);

    // Elbows hang behind and under the hands and turn with the chest.
    const c = Math.cos(twist * live), q = Math.sin(twist * live);
    const px = -0.3, pz = s * (0.6 - free * 0.43 + 0.12 * this.sit * live);
    this.elbow[i].set(px * c + pz * q, -0.25 - 0.12 * live * loose, pz * c - px * q);

    // Keep the bend behind the wrist as it drops. A pole pointing along
    // the upper limb can flip the elbow to the other side in a single frame.
    const counter = D.air * (1 - lock) * (1 - free);
    // Leave the inside of the elbow open and the palm below the shoulder.
    if (counter) this.elbow[i].lerp(this.b.set(-0.22, -0.52, s * 0.32), counter * 0.74);
    const guide = Math.max(rest, this.guide * (1 - lock));
    if (guide) {
      // As the arm spreads, lower the elbow slightly below the shoulder.
      const down = 0.17 * (1 - rest);
      this.elbow[i].lerp(this.b.set(Math.min(-0.25, hand.y - shoulder.y), shoulder.x - hand.x - down, s * 0.19), guide);
    }

    // Keep the elbow out of the shell, with the forearm falling along
    // the glove's path. Use the same pole across the snow/air boundary.
    if (drape) {
      this.elbow[i].lerp(this.b.set(-0.48 * c + s * 0.14 * q, -0.23 - 0.13 * leads, s * 0.14 * c + 0.48 * q), drape);
    }

    if (carryArm) {
      // Rotate below the shoulder rather than keeping the upper arm
      // horizontal with a vertical forearm as a free hand opens.
      this.elbow[i].lerp(this.b.set(-0.32, -0.48, 0.09 * s), carryArm * 0.82);
    }

    // The hand trails the wrist, and hangs a little when nothing is asked of it.
    const f = this.c.subVectors(hand, shoulder).normalize(), y = f.y;
    o.copy(H.v).multiplyScalar(-0.085);
    o.y -= 0.18 * loose;
    o.cross(f).negate().clampLength(0, 0.34).multiplyScalar(1 - hold);
    for (let k = 0; k < n; k++) {
      H.flexV.addScaledVector(this.b.subVectors(o, H.flex), 25 * 25 * h).multiplyScalar(1 / (1 + 2 * 0.5 * 25 * h));
      H.flex.addScaledVector(H.flexV, h);
      this.shoulders[i].step(clamp(0.26 * (y + 0.68), 0, 0.3) * (1 - hold), TURN * 2.6, 0.55, h);
    }
    this.wrist[i].copy(H.flex).multiplyScalar(live * (1 - hold) * (1 - 0.65 * rest));
    const carry = this.fold.x * 0.34 + s * (this.weight.x * 0.48 - this.roll.x * 0.16);
    this.shrug[i] = clamp(this.shoulders[i].x + carry, -0.16, 0.45) * live * (1 - hold);
  }
}
