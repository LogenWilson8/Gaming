import * as THREE from 'three';
import { SLIDE as S } from './handspring';
import type { RigState } from './riderModel';
import { WIPEOUT as W } from './wipeout';

export type Escape = 'cheer' | 'flip' | 'spring' | 'frontside' | 'backside' | 'front360' | 'back360';
const escapes: Escape[] = ['cheer', 'flip', 'spring', 'frontside', 'backside', 'front360', 'back360'];
// Shoulder angle, sweep in half turns, barrel tilt and kick timing.
const saves = [
  { name: 'kip', tilt: 2.04, sweep: 0, cork: 0.06, kick: 0.49 },
  { name: 'side kip', tilt: 1.79, sweep: 0.48, cork: 0.63, kick: 0.46 },
  { name: 'pike kip', tilt: 2.49, sweep: 0, cork: -0.21, kick: 0.43 },
  { name: 'backspin', tilt: 1.65, sweep: 2, cork: 0.1, kick: 0.41 },
  { name: 'windmill', tilt: 2.08, sweep: 2, cork: 0.72, kick: 0.49 },
  { name: 'swipe', tilt: -1.64, sweep: 1.25, cork: -0.5, kick: 0.44 },
];
const step = THREE.MathUtils.smoothstep;
// Constant angular travel through the middle, easing both shoulders of
// the arc. Keep the inversion readable instead of peaking at mid-turn.
function travel(x: number) {
  const t = THREE.MathUtils.clamp(x, 0, 1), ramp = 0.23;
  return (t < ramp ? t * t / (2 * ramp) : t > 1 - ramp
    ? 1 - ramp - (1 - t) * (1 - t) / (2 * ramp) : t - ramp / 2) / (1 - ramp);
}
const up = new THREE.Vector3(0, 1, 0);
const nose = new THREE.Vector3(0, 0, 1);
const toe = new THREE.Vector3(1, 0, 0);

// Body-space contact proxies around the tucked centre of mass. The deck
// is strapped to both boots. Cuffs and elbows use the articulated rig below.
const contacts = [
  new THREE.Vector3(0, -0.61, -0.79), new THREE.Vector3(0, -0.61, 0.79),
  new THREE.Vector3(0, -0.06, 0), new THREE.Vector3(0.08, 0.38, -0.21),
  new THREE.Vector3(0.08, 0.38, 0.21), new THREE.Vector3(0.14, 0.63, 0),
];
const radii = [0.07, 0.07, 0.19, 0.15, 0.15, 0.16];

/** A strapped-in fall. Rapier owns travel. The rotating rig finds support
 * against its contact plane without moving the capsule or chase target. */
export class Tumble {
  // Keep simulated overturn separate from the chosen get-up. A pose never earns powder.
  private readonly drawn = new THREE.Quaternion();
  private readonly prior = new THREE.Quaternion();
  private readonly wheel = new THREE.Vector3();
  private wheelRate = 0;
  private hip = false;
  private save = saves[0];
  private sweepSide = 1;
  private catchLeft = 0;
  private launch = 0;
  private releaseLeft = 0;
  private releaseHeight = 0;
  private liftSpeed = 0;
  private flightHeight = 0;
  get recoveryMove() { return this.takeoff ? (this.edge > 0 ? 'front spring' : 'back spring') : this.save.name; }
  get halfTurns() {
    return this.escape === 'front360' ? 2 : this.escape === 'back360' ? -2
      : this.escape === 'frontside' ? 1 : this.escape === 'backside' ? -1 : 0;
  }
  escape: Escape = 'flip';
  cheer = 0;
  released = 0;
  get plants() { return this.escape === 'spring'; }
  get shock() { return this.active ? this.hitLoad : 0; }
  private readonly axis = new THREE.Vector3();
  private readonly prev = new THREE.Quaternion();
  private readonly spin = new THREE.Quaternion();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  readonly localUp = new THREE.Vector3();
  private readonly gravity = new THREE.Vector3();
  private readonly swing = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly planting = [0, 0];
  private readonly lastReach = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly delta = new THREE.Vector3();
  private readonly velocity = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly omega = new THREE.Vector3();
  private readonly lever = new THREE.Vector3();
  private readonly torque = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private readonly lastNormal = new THREE.Vector3();
  private vertical = 0;
  private gap = 0;
  private oldGap = 0;
  private twist = 0;
  private twistRate = 0;
  private hitLoad = 0;
  private previousPart = -1;
  private edgeRate = 0;
  private bearing = 0;
  private fast = false;
  private coast = false;
  private normalGravity = 0;
  private rootProjection = 0;
  private takeoff = 0;
  private startRoll = 0;
  private rollX = 0;
  private rollZ = 0;
  private tipped = false;
  private readonly change = new THREE.Quaternion();
  private readonly turnAxis = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  get rolling() {
    return !this.edge && this.tipped && Math.hypot(this.rollX, this.rollZ) >= W.packTurn;
  }
  get touching() { return this.gap === 0 && this.vertical <= 0; }
  private readonly caught = new THREE.Quaternion();
  private readonly pinned = [new THREE.Vector3(), new THREE.Vector3()];
  private readonly toSnow = new THREE.Quaternion();
  get transfer() { return this.takeoff ? this.side : this.sweepSide; }
  get supported() { return this.touching && !this.coast && !this.packed; }
  get sink() { return this.soft; }
  private arch = 0;
  private edgeRoll = 0;
  strikes = 0;
  contactPart = -1;
  strike = 0;
  private side = 1;
  private spring = 0;
  private bank = 0;
  snap = 0;
  reach = 0;
  private dragYaw = 0;
  private edge = 0;
  private soft = 0;
  private oblique = 0;
  private recoil = 0;
  private rollBias = 0;
  private collapse = 0;
  private supportWeight = 1;
  private packed = 0;
  skip = 0;
  seat = 0;
  recline = 0;
  private loose = 0;
  active = false;
  private floor = 0;
  private deckFloor = 0;
  deckGap(height: number) { return height + this.rootProjection - this.deckFloor; }
  private height = 0;
  readonly frame = new THREE.Quaternion();
  readonly brace = [0, 0];
  compression = 0;
  sway = 0;
  load = 0;
  push = 0;

  start(orientation: THREE.Quaternion, axis: THREE.Vector3, n: THREE.Vector3, side: number, impact: number, speed: number, height: number, edge: number, powder = 0, variation = 0, spin = 0, flip = 0) {
    this.spin.copy(orientation);
    this.drawn.copy(orientation);
    this.prior.copy(orientation);
    this.wheelRate = 0;
    const pick = (variation + 1) * 0.5;
    this.escape = escapes[Math.min(escapes.length - 1, Math.floor(pick * escapes.length))];
    this.save = saves[Math.min(saves.length - 1, Math.floor(pick * saves.length))];
    this.sweepSide = Math.abs(spin) > 0.18 ? Math.sign(spin) : side;
    this.catchLeft = 0;
    this.releaseLeft = 0;
    // The caught edge twists under the rider, rolling the weight onto
    // one shoulder instead of balancing vertically over the head.
    this.axis.copy(axis).addScaledVector(n, side * (0.16 + 0.54 * (1 - step(speed, 6, 15))) + 0.76 * spin).normalize();
    this.side = side;
    this.edge = edge;
    this.fast = !edge && speed >= W.packSpeed && 1 - n.y * n.y > W.downhill ** 2;
    this.hip = edge < 0;
    this.takeoff = this.bearing = this.rollX = this.rollZ = 0;
    this.tipped = false;
    this.spring = this.bank = 0;
    this.lastNormal.copy(n);
    const fwd = this.v.copy(nose).applyQuaternion(orientation);
    this.dragYaw = Math.atan2(fwd.x, fwd.z);
    // The more sideways the board caught, the more unevenly it kicks back.
    this.soft = THREE.MathUtils.clamp(powder, 0, 1);
    const cross = Math.abs(axis.dot(fwd));
    this.oblique = speed / Math.max(1, Math.hypot(speed, impact));
    this.rollBias = cross * 0.22 + 0.09 * variation + 0.16 * spin * side;
    const hit = Math.min(1, impact / 11);
    // Only the dissipated impact can lift the rig. A fast crossed deck
    // can catch some of the lost tangent too, even on a shallow landing.
    const catchSpeed = cross * speed * (edge ? 0.093 : 0.058);
    const restitution = (0.24 + 0.07 * this.oblique + 0.035 * variation) * (1 - 0.83 * this.soft);
    this.vertical = Math.min((3.05 + 0.42 * cross) * Math.sqrt(n.y),
      Math.hypot(impact * restitution, catchSpeed * (1 - this.soft)));
    this.gap = this.oldGap = this.skip = this.recoil = this.collapse = 0;
    this.twist = this.edgeRoll = this.strikes = 0;
    this.previousPart = this.contactPart = -1;
    this.hitLoad = hit;
    this.twistRate = side * (1.2 + 2.1 * cross + 2 * hit) + 2 * spin;
    this.edgeRate = (edge < 0 ? 1 : -1) * (3.6 + speed * 0.17 + 2.3 * hit);
    // Inherit the unfinished rotation once. Downhill travel cannot keep
    // winding it up between contacts.
    this.omega.copy(this.axis).multiplyScalar(Math.min(9.4, 0.25 * speed + 1.9 * hit + 2.7 * Math.abs(flip)) * (1 + 0.09 * variation))
      .addScaledVector(n, 2.1 * spin).clampLength(0, 11.5);
    // A hard landing throws the shoulders past the board even at low speed.
    if (!edge && !this.fast) this.omega.addScaledVector(this.axis, hit * (1.6 + variation))
      .addScaledVector(n, side * hit * (1.7 - variation));
    this.height = height;
    this.strike = 0;
    for (let i = 0; i < 2; i++) {
      const s = i ? 1 : -1;
      this.planting[i] = 0;
      this.lastReach[i].set(0, 0, 0);
      this.swing[i].set(0.13, -0.42, 0.18 * s);
      const impulse = (0.52 + 0.48 * hit) * (1 - 0.24 * this.soft);
      // The leading cuff is thrown out, the other trails the chest.
      const lead = side * s;
      this.velocity[i].set(-side * (1.6 + this.rollBias) + spin * s * 2.1,
        (1 + lead * 0.65) * (2.4 + 2 * hit) - flip * s * 2.3,
        s * (2.4 + this.oblique) - 1.7 * flip).multiplyScalar(impulse);
    }
  }

  // Resolve gravity and closing speed in the current support frame.
  // The velocity here is relative to the travelling capsule. The brace,
  // powder and jump clocks never advance a ballistic step.
  private contact(dt: number, n: THREE.Vector3, speed: number, across: THREE.Vector3, soft: number, stance: number) {
    const gravity = 9.81 * n.y;
    const turn = this.v.crossVectors(across, this.lastNormal).dot(n);
    // Convex drops open the gap, rising faces close it. A registered
    // lip or a real loss of support is handled separately by Rider.
    this.vertical -= speed * turn * 0.46 * step(this.gap, 0, 0.12);
    this.lastNormal.copy(n);
    this.oldGap = this.gap;
    this.gap += (this.vertical - 0.5 * gravity * dt) * dt;
    this.vertical -= gravity * dt;
    this.strike = 0;
    this.hitLoad *= Math.exp(-9 * dt);
    this.collapse *= Math.exp(-6 * dt);
    if (this.gap > 0) return;

    this.gap = 0;
    const local = this.v.copy(n).applyQuaternion(this.q.copy(this.spin).invert());
    // Contact offsets are authored with the chest towards +X.
    // Match the 180-degree root rotation on the opposite stance.
    local.x *= stance;
    local.z *= stance;
    let min = Infinity;
    for (let i = 0; i < contacts.length; ++i) {
      const d = contacts[i].dot(local) - radii[i];
      if (d < min) { min = d; this.contactPart = i; }
    }
    const part = this.contactPart;
    const arm = this.lever.copy(contacts[part]);
    arm.x *= stance;
    arm.z *= stance;
    arm.applyQuaternion(this.spin);
    // At a flat deck both ends share the load, avoiding a spurious nose kick.
    if (part < 2) arm.lerp(this.offset.set(0, -0.61, 0).applyQuaternion(this.spin), 1 - step(Math.abs(local.z), 0, 0.13));
    const axis = this.torque.crossVectors(arm, n);
    const inward = Math.max(0, -this.vertical);
    const closing = Math.max(0, inward - axis.dot(this.omega));
    const shoulder = part >= 3;
    const restitution = (shoulder ? 0.29 : 0.41) * (1 - 0.82 * soft);
    const shock = Math.max(inward, this.previousPart >= 0 && this.previousPart !== part && !this.edge ? closing : 0);
    if (shock > 0.95) {
      this.strike = Math.min(1, shock / 4);
      this.strikes++;
      this.hitLoad = Math.max(this.hitLoad, this.strike);
      this.collapse = Math.max(this.collapse, this.strike * (shoulder ? 1 : 0.47));
      if (!this.edge && !this.fast) {
        // A glancing cuff or deck-end hit trades some rebound for twist.
        const kick = this.strike * (part % 2 ? 1 : -1) * (1 - soft);
        this.omega.addScaledVector(n, kick * 2.8).addScaledVector(across, kick * this.rollBias * 4);
      }
      this.twistRate += this.strike * (part === 3 || part === 0 ? -1 : 1) * 4;
      for (let i = 0; i < 2; ++i) {
        this.velocity[i].addScaledVector(local, -this.strike * (i === part % 2 ? 2.6 : 1.1));
      }
    }
    this.previousPart = part;
    // Impulse about the actual low point, with a compact body's inverse
    // inertia per unit mass. Each collision loses energy to the snow.
    const impulse = (1 + restitution) * closing / (1 + 3.6 * axis.lengthSq());
    // A fast, tucked roll carries more of its angular momentum through
    // a glancing shoulder strike than a body falling straight down.
    const slide = this.fast ? step(speed, 12, 20) : 0;
    const loss = 2.6 + 5 * soft + (shoulder ? 4 : 0);
    this.omega.addScaledVector(axis, 3.6 * impulse * (1 - 0.52 * slide))
      .multiplyScalar(Math.exp(-dt * loss * (1 - 0.45 * slide)));
    // Tangent friction acts at the low point. A fast skidding body
    // rolls towards the speed of the moving snow at its contact radius.
    // Limit the transfer by normal load and slip. Never spin a stopped rig.
    if (this.fast && speed > 10) {
      const slip = speed - 0.68 * this.omega.dot(across);
      const grip = step(speed, 10, 19) * (1.18 + 1.24 * soft);
      const torque = Math.min(Math.max(0, slip * 0.56), (inward + gravity * dt) * grip);
      this.omega.addScaledVector(across, torque);
      // Deflect axial spin into a cartwheel at the loaded shoulder. A
      // rolling board shouldn't lose its whole turn to a glancing strike.
      const spine = this.forward.copy(up).applyQuaternion(this.spin);
      this.omega.addScaledVector(spine, -this.omega.dot(spine) * (1 - Math.exp(-8 * dt)))
        .clampLength(0, 11.5);
    }
    const outgoing = inward * restitution;
    this.vertical = outgoing > 0.46 ? outgoing : 0;
    if (!this.edge && !this.fast && part < 2 && this.hitLoad > 0.02) {
      // When the feet stop first, the upper body still folds under
      // gravity about the supporting end of the deck.
      this.omega.addScaledVector(axis, 3.6 * gravity * dt);
    }
    if (this.edge) {
      this.edgeRate *= 1 - 0.64 * this.strike;
      this.edgeRate += this.omega.dot(this.v.copy(nose).applyQuaternion(this.spin)) * this.strike * 0.19;
    }
  }

  // Follow the actual bounce until support returns. Then wind the board
  // across a shoulder and kick out over a planted cuff. Only the visible
  // orientation changes here, never the free-rotation accumulator.
  private get kickTime() { return Math.min(this.catchLeft * 0.61, this.save.kick * 1.42); }
  private recover(dt: number, left: number, n: THREE.Vector3, yaw: number, stance: number, jump: boolean) {
    const m = this.save;
    const kick = this.kickTime;
    const fold = step(left, 0, kick);
    const sweep = travel(left / this.catchLeft);
    const swing = Math.PI * m.sweep * this.sweepSide;
    const roll = m.cork * Math.sin(Math.PI * sweep) + this.bank * 0.25;
    const target = this.q.setFromUnitVectors(up, n)
      .multiply(this.aim.setFromAxisAngle(up, yaw - swing * sweep))
      .multiply(this.aim.setFromAxisAngle(nose, stance * (m.tilt + 0.32 * Math.sin(sweep * Math.PI)) * fold))
      .multiply(this.aim.setFromAxisAngle(toe, stance * this.sweepSide * roll * fold));
    // Carry the actual supporting shoulder into the move. Avoid jumping
    // to the nearest canned orientation on the first frame after a skip.
    const blend = step(this.catchLeft - left, 0, Math.min(0.48, 0.42 * this.catchLeft));
    target.slerp(this.caught, 1 - blend);
    this.drawn.rotateTowards(target, dt * (jump ? 16 : 10.4));
  }

  /** Curl up from any fall: drop the planned get-up and roll on from the pose as drawn. */
  curl() {
    this.edge = this.catchLeft = this.takeoff = this.releaseLeft = this.wheelRate = 0;
    this.hip = false;
    this.spin.copy(this.drawn);
  }

  step(dt: number, left: number, speed: number, n: THREE.Vector3, across: THREE.Vector3, yaw: number, stance: number, packed = false, jump = false, steer = 0, softness = this.soft) {
    this.prev.copy(this.spin);
    this.prior.copy(this.drawn);
    if (!this.catchLeft && !this.takeoff) this.contact(dt, n, speed, across, softness, stance);
    else {
      this.oldGap = 0;
      this.strike = 0;
      this.hitLoad *= Math.exp(-9 * dt);
      this.collapse *= Math.exp(-6 * dt);
    }
    if (packed) {
      this.pack(dt, left, speed, n, across, yaw, stance);
      return;
    }
    if (this.catchLeft) {
      this.recover(dt, left, n, yaw, stance, jump);
      return;
    }
    this.twistRate += (-56 * this.twist - 6 * this.twistRate) * dt;
    this.twist += this.twistRate * dt;
    if (left > 0.66) {
      this.bank += (steer - this.bank) * (1 - Math.exp(-dt * 6));
      const load = this.edge < 0 ? step(speed, 5, 12) : 0.45 * this.oblique;
      this.spring = Math.max(this.spring, load * (jump ? 1 : 0.73));
    }
    // A recoverable edge must first fold and bear weight on snow.
    // A skip or a slow slide can run out of room for a handspring.
    if (this.edge && !this.takeoff && left > 0.67) {
      if (this.touching && speed >= 7 && -this.edge * this.edgeRoll > 0.47) this.bearing += dt;
      else this.bearing = 0;
      if (this.bearing >= 0.05 && left <= S.land - S.turn + 0.035 * step(speed, 8, 18)) {
        this.takeoff = left;
        this.startRoll = this.edgeRoll;
      }
    }
    if (this.takeoff) {
      // Stay on the original edge axis until the board passes overhead.
      // Turn the board towards the exit only as the legs come down.
      const phase = travel(1 - left / this.takeoff);
      const exit = step(phase, 0.27, 0.99);
      const delta = yaw - this.dragYaw;
      const heading = this.dragYaw + Math.atan2(Math.sin(delta), Math.cos(delta)) * exit;
      this.edgeRoll = THREE.MathUtils.lerp(this.startRoll, -this.edge * 2 * Math.PI, phase);
      this.spin.setFromUnitVectors(up, n)
        .multiply(this.aim.setFromAxisAngle(up, heading + 0.53 * this.twist * (1 - phase)))
        .multiply(this.aim.setFromAxisAngle(nose, stance * this.edgeRoll))
        .multiply(this.aim.setFromAxisAngle(toe, stance * (0.11 * this.side + 0.65 * this.twist + 0.16 * this.bank) * (1 - phase)));
      this.drawn.copy(this.spin);
      return;
    }
    const window = this.edge ? 0.67 : this.fast ? W.righting : 1.35;
    if (left <= window && this.touching) {
      this.catchLeft = left;
      this.caught.copy(this.drawn);
      if (this.omega.dot(n) > 1 || this.omega.dot(n) < -1) this.sweepSide = Math.sign(this.omega.dot(n));
      this.recover(dt, left, n, yaw, stance, jump);
      return;
    }
    if (this.edge) {
      // A caught heel folds under the hips. Toes take the chest down.
      // Integrate the edge hinge through flight and damp it on contact.
      const rest = (this.edge < 0 ? 0.51 : -1.19) + 0.14 * this.twist;
      const grip = this.gap > 0 ? 0.22 : 1;
      this.edgeRate += ((rest - this.edgeRoll) * (15 + 80 * grip)
        - this.edgeRate * (3 + (10 + 4 * softness) * grip)) * dt;
      this.edgeRoll += this.edgeRate * dt;
      const target = this.q.setFromUnitVectors(up, n);
      target.multiply(this.aim.setFromAxisAngle(up, this.dragYaw + 0.53 * this.twist))
        .multiply(this.aim.setFromAxisAngle(nose, stance * this.edgeRoll))
        .multiply(this.aim.setFromAxisAngle(toe, stance * (0.11 * this.side + 0.65 * this.twist)));
      this.spin.rotateTowards(target, 11.8 * dt);
    } else if (!this.edge) {
      const w = this.omega.length();
      if (w > 0.001) {
        this.spin.premultiply(this.q.setFromAxisAngle(this.v.copy(this.omega).divideScalar(w), w * dt)).normalize();
      }
    }
    // Measure the actual change of orientation before any righting
    // animation. Resolve it in the snow plane so yaw never earns a roll.
    if (this.fast) {
      this.change.copy(this.spin).multiply(this.q.copy(this.prev).invert());
      const a = this.turnAxis.set(this.change.x, this.change.y, this.change.z);
      const len = a.length();
      if (len > 1e-6) {
        a.multiplyScalar(2 * Math.atan2(len, this.change.w) / len);
        this.rollX += a.dot(across);
        this.rollZ += a.dot(this.forward.crossVectors(across, n));
      }
      if (this.v.copy(up).applyQuaternion(this.spin).dot(n) < -0.72) this.tipped = true;
    }
    this.drawn.copy(this.spin);
  }

  // Follow the travelling shoulder at R7 speed only AFTER a supported
  // overturn. As the shell closes it absorbs the arms and carries the roll.
  private pack(dt: number, left: number, speed: number, n: THREE.Vector3, across: THREE.Vector3, yaw: number, stance: number) {
    const t = W.slap - left;
    if (!this.wheelRate) {
      this.wheel.copy(this.omega).projectOnPlane(n);
      if (this.wheel.lengthSq() < 0.01) this.wheel.copy(across);
      this.wheel.normalize();
      this.wheelRate = Math.min(12, speed * 0.75);
    }
    const inverted = Math.max(0, -this.v.copy(up).applyQuaternion(this.spin).dot(n));
    const drive = Math.min(13.6, speed * 0.75);
    this.wheelRate += (drive - this.wheelRate) * (1 - Math.exp(-dt * 6));
    const axis = this.v.copy(across);
    if (axis.dot(this.wheel) < 0) axis.negate();
    // Turn through the crown of the head. An off-axis collision can
    // otherwise leave the rider spinning around the spine like a log.
    const bodyUp = this.forward.copy(up).applyQuaternion(this.spin);
    this.wheel.lerp(axis, 1 - Math.exp(-dt * (3 + 4 * inverted)))
      .addScaledVector(bodyUp, -this.wheel.dot(bodyUp) * (1 - Math.exp(-dt * 10))).normalize();
    const turn = this.wheelRate * (1 - 0.14 * inverted);
    this.omega.copy(this.wheel).multiplyScalar(turn);
    // Line up inside the opaque shell. Half turns start switch and
    // finish on the original travelling stance, with no scoring input.
    if (t <= W.full + 0.14) {
      this.spin.premultiply(this.q.setFromAxisAngle(this.wheel, turn * dt)).normalize();
      this.drawn.copy(this.spin);
      return;
    }
    const phase = travel((t - W.burst + 0.07) / (W.slap - W.burst + 0.07));
    const half = this.halfTurns;
    const open = this.escape === 'cheer' ? 0.9 * (1 - step(phase, 0.45, 1)) : 0;
    const target = this.q.setFromUnitVectors(up, n)
      .multiply(this.aim.setFromAxisAngle(up, yaw + stance * (open - half * Math.PI * (1 - phase))));
    if (this.escape === 'flip') target.multiply(this.aim.setFromAxisAngle(toe, -2 * Math.PI * (1 - phase)));
    else if (this.escape === 'spring') target.multiply(this.aim.setFromAxisAngle(nose, stance * 1.56 * Math.PI * (1 - phase)));
    else target.multiply(this.aim.setFromAxisAngle(toe, (this.escape === 'cheer' ? -0.35 : 0.21) * (1 - phase)));
    this.spin.rotateTowards(target, 15 * dt);
    this.drawn.copy(this.spin);
  }

  /** Sample the free fall, two-hand vault or ground recovery relative to touchdown. */
  sample(t: number, left: number, alpha: number, root: THREE.Group, n: THREE.Vector3, rolling = false, powderStart = 0) {
    this.brace[0] = this.brace[1] = 0;
    this.seat = this.recline = this.arch = this.cheer = this.released = 0;
    this.coast = false;
    this.loose = this.load = this.sway = this.compression = this.skip = this.push = 0;
    this.active = !!t;
    if (!t) return;
    this.frame.slerpQuaternions(this.prior, this.drawn, alpha);
    const saving = !rolling && this.catchLeft > 0;
    const settle = saving ? step(this.catchLeft - left, 0, Math.min(0.32, this.catchLeft * 0.32)) : 0;
    this.launch = 0;
    this.push = 1 - step(left, 0.01, 0.44);
    this.reach = this.spring * step(left, 0.16, 0.44) * (1 - step(left, 0.46, 0.76));
    this.snap = this.spring * step(left, -0.08, 0.13) * (1 - step(left, 0.13, 0.38));
    this.load = settle * (1 - this.push) * (1 - step(this.gap, 0, 0.08));
    // During breakout the glove can reach, but cannot bear weight until
    // the powder supporting the body has collapsed.
    this.supportWeight = rolling ? step(t - powderStart, W.burst, W.crest) : 1;
    this.packed = rolling ? step(t - powderStart, 0.4, W.full) * (1 - this.supportWeight) : 0;
    if (rolling) {
      const clock = t - powderStart;
      const phase = travel((clock - W.burst + 0.07) / (W.slap - W.burst + 0.07));
      const spring = this.escape === 'spring';
      this.load = spring ? step(phase, 0.04, 0.21) * (1 - step(phase, 0.4, 0.62)) : 0;
      this.arch = this.load * (0.53 + 0.47 * step(phase, 0.2, 0.39));
      this.push = step(phase, 0.56, 0.98);
      this.snap = step(phase, 0.45, 0.77) * (1 - step(phase, 0.8, 1));
      this.reach = this.load;
      this.released = step(clock, W.burst - 0.12, W.crest - 0.05) * (1 - step(phase, 0.56, 1));
      if (this.escape === 'cheer') this.cheer = this.released;
      this.normalGravity = 9.81 * n.y;
      this.coast = spring && phase >= 0.42;
      this.launch = 0.85;
    } else if (this.takeoff) {
      const phase = travel(1 - left / this.takeoff);
      this.load = step(phase, 0, 0.22) * (1 - step(phase, 0.45, 0.65));
      this.arch = (0.48 * step(phase, 0.08, 0.23) + 0.52 * step(phase, 0.31, 0.46)) * (1 - step(phase, 0.46, 0.72));
      // Carry the centre over the palms until the descending board
      // becomes the low point. The travelling capsule stays on its tangent.
      this.coast = phase >= 0.46;
      this.launch = 1.65 + 0.42 * this.spring;
      this.normalGravity = 9.81 * n.y;
      this.reach = this.load;
      this.push = step(phase, 0.44, 0.86);
      this.snap = step(phase, 0.32, 0.5) * (1 - step(phase, 0.56, 0.9));
    }
    if (saving) {
      const kick = this.kickTime;
      this.reach = settle * step(left, kick - 0.23, kick - 0.01);
      this.snap = step(left, 0.04, kick * 0.51) * (1 - step(left, kick * 0.68, kick));
      this.push = 1 - step(left, 0.04, kick);
      this.load = this.reach * (1 - step(this.gap, 0, 0.035));
      this.normalGravity = 9.81 * n.y;
      this.coast = left <= kick - 0.15;
      // Push from the height actually reached on the shoulder. The deeper
      // pike needs more extension to clear the snow on the way to the feet.
      this.launch = Math.min(3.55, 1.68 + Math.max(0, 0.85 - this.height) * 2.6 + 0.25 * this.spring);
    } else if (this.hip) {
      // Heel catch. Hips hit before the back. Draw the board underneath
      // before leaving the supporting hand, keeping the chest low.
      const fold = step(t, 0.02, 0.23) * (1 - step(this.push, 0.07, 0.95));
      this.seat = fold * (0.78 - 0.09 * settle);
      this.recline = 0.22 * this.reach + step(t, 0.12, 0.38) * (0.72 - 0.31 * settle) * (1 - step(this.push, 0, 0.63));
      if (this.takeoff) {
        const unfold = step(left, this.takeoff * 0.63, this.takeoff);
        this.seat *= unfold;
        this.recline *= unfold;
      }
    }
    // The launch comes from the achieved plant height. Solve the arc once
    // in pose time so a hurried save still lands on the board-slap frame.
    // The actual collision gaps and powder contact above use real seconds.
    if (this.coast && left > 0) {
      if (!this.releaseLeft) {
        this.releaseLeft = left;
        this.releaseHeight = this.height;
        this.liftSpeed = Math.min(this.launch, (Math.abs(root.position.y) - this.height) / left + 0.5 * this.normalGravity * left);
      }
      const elapsed = this.releaseLeft - left;
      this.flightHeight = this.releaseHeight + elapsed * (this.liftSpeed - 0.5 * this.normalGravity * elapsed);
    } else {
      this.coast = false;
      this.releaseLeft = 0;
    }
    this.toSnow.copy(this.frame).multiply(root.quaternion);
    this.q.copy(this.toSnow).invert();
    this.localUp.copy(n).applyQuaternion(this.q);
    // Leave room for a bent sleeve under each shoulder on the two-handed
    // kips. Without that space the fitted elbow lifts both gloves.
    if (saving && !this.save.sweep) this.arch = 0.58 * this.load * step(-this.localUp.y, 0, 0.52);
    this.rootProjection = root.position.y * this.localUp.y;
    this.gravity.set(0, -1, 0).applyQuaternion(this.q);
    this.loose = step(t, 0, 0.12) * (1 - step(this.push, 0, 0.9));
    this.skip = THREE.MathUtils.lerp(this.oldGap, this.gap, alpha);
    this.recoil = this.hitLoad * (1 - settle);
    this.compression = Math.min(1, 0.44 * (1 - this.localUp.y) + 0.34 * this.recoil + 0.34 * this.collapse) * this.loose;
    this.sway = THREE.MathUtils.clamp(1.45 * this.twist + 0.41 * this.localUp.z + this.side * 0.26 * this.recoil, -1, 1)
      * this.loose * (1 - settle);
  }
  private readonly aim = new THREE.Quaternion();

  /** Project the deck, torso, knees and head before solving the arms.
   * Distances are in rig space with zero at the running surface. */
  support(rig: RigState, board: THREE.Group, knees: { middle: THREE.Vector3 }[], head: THREE.Vector3) {
    const n = this.localUp;
    const deck = this.v.copy(n).applyQuaternion(this.q.copy(board.quaternion).invert());
    this.deckFloor = 0.15 * Math.abs(deck.x) + 0.83 * Math.abs(deck.z)
      + 0.09 * Math.max(0, -deck.y) - board.position.dot(n);
    this.floor = Math.max(this.deckFloor, 0.175 - head.dot(n), 0.185 - rig.pelvisPos.dot(n));
    for (let i = 0; i < 2; i++) {
      // Extend through both shoulders during inversion. Solve the
      // support plane before placing either palm, keeping the elbows bent.
      if (this.arch) this.floor = Math.max(this.floor, W.wrist + 0.43 * this.arch - rig.shoulder[i].dot(n));
      this.floor = Math.max(this.floor, 0.11 - knees[i].middle.dot(n), 0.14 - rig.shoulder[i].dot(n));
    }
  }

  /** Different inertia for the two cuffs. The lower arm resists the snow
   * before it straightens under load, the other trails behind the chest. */
  arm(i: number, hand: THREE.Vector3, shoulder: THREE.Vector3, pole: THREE.Vector3, palmDir: THREE.Vector3, dt: number) {
    const s = i ? 1 : -1, p = this.swing[i], v = this.velocity[i], n = this.localUp;
    const weight = s * this.side;
    const steps = Math.ceil(dt * 120), h = steps ? dt / steps : 0;
    for (let j = 0; j < steps; j++) {
      const target = this.v.set(0.11 - this.sway * 0.2, -0.12, s * (0.32 + 0.07 * weight));
      target.addScaledVector(this.gravity, 0.41 + 0.08 * weight);
      // A brace goes down first on the impact side. On the rebound the
      // free arm lags behind the mass of the board.
      target.addScaledVector(n, -0.19 * this.recoil * (1 + 0.66 * weight) - this.skip);
      target.y += this.snap * (weight < 0 ? 0.37 : 0.16);
      target.z += 0.16 * this.bank * this.load;
      target.z += s * (this.collapse * 0.14 - 0.15 * weight * this.recoil + 0.13 * this.sway * weight);
      v.addScaledVector(target.sub(p), h * (92 + 31 * weight)).multiplyScalar(Math.exp(-7.5 * h));
      p.addScaledVector(v, h).clampLength(0, 0.56);
    }
    // Include the falling centre before solving wrist reach, even on
    // the last frame a glove is still in contact.
    if (this.coast) this.floor = Math.max(this.floor, this.flightHeight + this.rootProjection);
    const distance = this.floor + this.skip + shoulder.dot(n) - W.wrist;
    const depth = -distance - p.dot(n);
    if (depth > 0) {
      p.addScaledVector(n, depth).clampLength(0, 0.56);
      v.addScaledVector(n, -(1.27 - 0.22 * this.soft) * Math.min(0, v.dot(n)));
    }
    hand.lerp(this.v.addVectors(shoulder, p), this.loose);
    // The snow folds the cuffs into the chest as it closes over the rider.
    if (this.packed) hand.lerp(this.v.set(0.14, -0.26, s * 0.035).add(shoulder), this.packed);
    // A rolling shoulder carries the load through inversion. The glove
    // skims and releases rather than locking to a passing contact.
    const takeWeight = this.supportWeight * step(this.load, 0.28, 0.9) * (1 - step(distance, 0.45, 0.64));
    const vault = this.takeoff || this.arch;
    const strength = vault || this.save.sweep === 0 ? takeWeight
      : takeWeight * (s * this.sweepSide > 0 ? 1 : 0.18);
    if (this.cheer) hand.lerp(this.v.set(0.04, 0.42, s * 0.42).add(shoulder), this.cheer);
    const previous = this.planting[i];
    const plant = this.planting[i] += THREE.MathUtils.clamp(strength - previous, -dt * 8, dt * (9 + weight));
    this.brace[i] = plant;
    // Carry the glove with its shoulder as the rider rolls out of the
    // plant. Limit only the free swing. Never drag a brace off the snow.
    const prev = this.lastReach[i];
    if (!dt && prev.lengthSq()) {
      hand.addVectors(shoulder, prev);
      if (plant) {
        pole.addScaledVector(n, plant * 0.42);
        palmDir.set(0, 1, 0).addScaledVector(n, -n.y).normalize();
      }
      return;
    }
    const reach = this.v.subVectors(hand, shoulder);
    // A glove carried back by gravity can otherwise pass directly through
    // its own shoulder and reverse the IK axis. Sweep around the sleeve.
    const clearance = this.loose * (1 - plant) * (1 - step(reach.lengthSq(), 0.032, 0.125));
    if (clearance) {
      reach.z += s * clearance * Math.max(0, 0.205 - s * reach.z);
      reach.addScaledVector(n, Math.max(0, -distance - reach.dot(n)));
      hand.addVectors(shoulder, reach);
    }
    if (prev.lengthSq() && plant < 1) {
      this.delta.subVectors(reach, prev).clampLength(0, dt * (5.4 + 3 * this.cheer));
      reach.addVectors(prev, this.delta);
      reach.addScaledVector(n, Math.max(0, -distance - reach.dot(n)));
      hand.addVectors(shoulder, reach);
    }
    prev.copy(reach);
    if (!plant) return;
    // Both wrists reach over the head in a vault. A ground brace
    // stays alongside the board.
    const target = this.v.set(vault ? 0.12 * (this.edge || 1) : 0.08,
      vault ? 0.22 : 0.16, (0.18 + 0.045 * this.rollBias) * s);
    target.addScaledVector(n, -target.dot(n) - distance).clampLength(0, 0.57);
    // Store each palm in the sliding snow frame. Let the elbow fold as
    // the shoulder crosses it, slipping only when the sleeve runs out of reach.
    const anchor = this.pinned[i];
    if (previous < 0.5) anchor.copy(target).add(shoulder).applyQuaternion(this.toSnow);
    else {
      target.copy(anchor).applyQuaternion(this.q.copy(this.toSnow).invert()).sub(shoulder);
      target.addScaledVector(n, -target.dot(n));
      target.clampLength(0, Math.sqrt(Math.max(0, 0.57 ** 2 - distance ** 2)));
      target.addScaledVector(n, -distance).clampLength(0, 0.57);
      anchor.copy(target).add(shoulder).applyQuaternion(this.toSnow);
    }
    hand.lerp(target.add(shoulder), plant);
    prev.subVectors(hand, shoulder);
    pole.addScaledVector(n, plant * 0.42);
    palmDir.set(0, 1, 0).addScaledVector(n, -n.y).normalize();
  }

  clearance(point: THREE.Vector3) {
    return this.floor + point.dot(this.localUp);
  }

  /** Resolve the clothed elbow around the actual shoulder-wrist line.
   * The skin and the underlying rig have slightly different proportions. */
  supportElbow(shoulder: THREE.Vector3, axis: THREE.Vector3, pole: THREE.Vector3, along: number, radius: number) {
    const n = this.localUp;
    const centre = this.clearance(shoulder) + along * axis.dot(n);
    if (radius > 0.005 && centre + radius * pole.dot(n) < 0.104) {
      const side = this.delta.crossVectors(axis, n);
      const span = side.length();
      if (span > 0.001) {
        side.multiplyScalar(1 / span);
        const up = this.v.crossVectors(side, axis);
        const c = THREE.MathUtils.clamp((0.104 - centre) / (radius * span), -1, 1);
        const sign = pole.dot(side) < 0 ? -1 : 1;
        pole.copy(up).multiplyScalar(c).addScaledVector(side, sign * Math.sqrt(1 - c * c));
      }
    }
    this.floor += Math.max(0, 0.096 - centre - radius * pole.dot(n));
  }

  lift(dt: number, foot: number, rig: RigState, elbows: { middle: THREE.Vector3 }[]) {
    const n = this.localUp;
    for (let i = 0; i < 2; i++) {
      this.floor = Math.max(this.floor, 0.075 - elbows[i].middle.dot(n), W.wrist - rig.hand[i].dot(n));
    }
    const low = this.floor + foot * n.y;
    if (dt) this.height = Math.max(low, this.coast ? this.flightHeight : this.height - dt * (5.8 + 6 * this.load));
    return this.height + this.skip;
  }
}
