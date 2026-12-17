import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { RiderModel, type GrabName } from './riderModel';
import type { RideInput } from '../input/input';

type Rapier = typeof RAPIER_NS;

/** Tuning values for how the board feels. Kept together so they are easy to tweak. */
export const FEEL = {
  turnRateSlow: 2.7, // rad/s at low speed
  turnRateFast: 1.35, // rad/s at top speed
  gripSlow: 11, // how fast sideways slip is removed on a fully engaged edge, per second
  gripFast: 6.5,
  gripFlat: 3.2, // flat-based board drifts a little
  edgeRate: 6.5, // how quickly the board rolls onto its edge (per second)
  gripBraking: 2.2, // braking lets the board skid
  carveKeep: 0.82, // share of sideways speed turned into forward speed when the edge bites
  snowFriction: 0.35, // m/s² constant drag from the snow
  brakeDecel: 9, // m/s² at full brake
  pushAccel: 4.5, // m/s² when tucking from (almost) a standstill
  pushMaxSpeed: 6, // m/s, pushing stops helping above this
  dragNormal: 0.0042, // quadratic air drag
  dragTuck: 0.0028,
  dragBrake: 0.004,
  // --- air
  popBase: 4.0, // m/s upward on an ollie
  popCharged: 2.4, // extra m/s at full charge
  chargeTime: 0.45, // s to fully load an ollie
  spinMax: 7.2, // rad/s
  flipMax: 7.6, // rad/s
  // --- landings (radians)
  cleanYaw: 0.45, // ~26°
  bailYaw: 1.05, // ~60°
  cleanPitch: 0.55,
  bailPitch: 1.0,
  // --- grinds
  grindFriction: 0.6, // m/s²
};

export type RiderState = 'ride' | 'air' | 'grind' | 'bail';
export type Landing = 'clean' | 'sketchy' | 'bail';

/** A grindable line (rail top or box top) in world space. */
export interface Rail {
  a: THREE.Vector3;
  b: THREE.Vector3;
  halfWidth: number;
  kind: 'rail' | 'box';
}

export interface TrickResult {
  name: string;
  landing: Landing;
  airTime: number;
  spinDeg: number;
  flips: number;
  grabs: { name: GrabName; time: number }[];
  grinds: { name: string; time: number }[];
}

const UP = new THREE.Vector3(0, 1, 0);
const TAU = Math.PI * 2;
const wrapPi = (a: number) => a - TAU * Math.round(a / TAU);

/**
 * The player's snowboarder. A capsule rigid body (rotation locked) carries the
 * physics; this class steers its velocity every physics step for arcade
 * snowboard handling, and runs the trick system: ollies, spins, flips,
 * grabs, rail grinds and landing checks.
 */
export class Rider {
  readonly model = new RiderModel();
  readonly object = new THREE.Group();
  private visual = new THREE.Group();
  private body: RAPIER_NS.RigidBody | null = null;
  private collider: RAPIER_NS.Collider | null = null;
  private ray: RAPIER_NS.Ray;

  state: RiderState = 'ride';
  /** Board heading (yaw, radians). 0 = facing world +z. */
  yaw = 0;
  /** Flip rotation (radians) about the board's cross axis; 0 = upright. */
  pitch = 0;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly groundNormal = new THREE.Vector3(0, 1, 0);
  grounded = false;
  airTime = 0;
  lastAir = 0;
  edge = 0;
  slip = 0;
  compress = 0;
  /** Ollie charge 0..1 while the jump button is held. */
  charge = 0;
  readonly contact = new THREE.Vector3();
  readonly across = new THREE.Vector3(1, 0, 0);
  rails: Rail[] = [];

  onLand: ((impact: number) => void) | null = null;
  onTrick: ((t: TrickResult) => void) | null = null;
  onGrind: ((name: string) => void) | null = null;

  private lastNormalSpeed = 0;
  private jumpHeld = false;
  private popGrace = 0;
  private coyote = 0;
  private spinVel = 0;
  /** Inputs held through takeoff don't count until released (so carving into a jump doesn't spin you). */
  private spinLatch = false;
  private flipLatch = false;
  private flipVel = 0;
  private spinAccum = 0;
  private flipAccum = 0;
  private grab: GrabName | null = null;
  private grabTime = 0;
  private grabAmount = 0;
  private lastGrab: GrabName | null = null;
  private grabs: { name: GrabName; time: number }[] = [];
  private grinds: { name: string; time: number }[] = [];
  private grind: { rail: Rail; dir: THREE.Vector3; len: number; t: number; sign: number; speed: number; name: string; time: number } | null = null;
  private grindCooldown = 0;
  private bailTime = 0;
  private bailSide = 1;
  private wobble = 0;

  // Smoothed values for presentation.
  private lean = 0;
  private crouch = 0;
  private skid = 0;
  private tumble = 0;
  private visNormal = new THREE.Vector3(0, 1, 0);
  private input: RideInput = { steer: 0, tuck: 0, brake: 0, jump: false, grab: false };

  private readonly radius = 0.35;
  private readonly halfHeight = 0.5;
  private get foot() {
    return this.halfHeight + this.radius;
  }

  constructor(scene: THREE.Scene, private world: RAPIER_NS.World, private R: Rapier) {
    this.model.root.position.y = -this.foot;
    this.visual.add(this.model.root);
    this.object.add(this.visual);
    this.object.visible = false;
    scene.add(this.object);
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  }

  get active() {
    return this.body !== null;
  }
  get speed() {
    return this.velocity.length();
  }
  get heading() {
    return new THREE.Vector3(Math.sin(this.yaw), 0, Math.cos(this.yaw));
  }
  get rigidBody() {
    return this.body;
  }
  get grabName() {
    return this.grab;
  }

  spawn(at: THREE.Vector3, yaw = 0) {
    this.despawn();
    const R = this.R;
    this.body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic().setTranslation(at.x, at.y, at.z).lockRotations().setCcdEnabled(true),
    );
    this.collider = this.world.createCollider(
      R.ColliderDesc.capsule(this.halfHeight, this.radius)
        .setFriction(0)
        .setFrictionCombineRule(R.CoefficientCombineRule.Min)
        .setRestitution(0)
        .setRestitutionCombineRule(R.CoefficientCombineRule.Min),
      this.body,
    );
    this.yaw = yaw;
    this.pitch = 0;
    this.state = 'ride';
    this.object.visible = true;
    this.airTime = this.lastAir = 0;
    this.lean = this.crouch = this.skid = this.edge = this.compress = this.tumble = 0;
    this.spinVel = this.flipVel = 0;
    this.grab = null;
    this.grind = null;
    this.resetTrick();
    this.sync();
  }

  despawn() {
    if (this.body) this.world.removeRigidBody(this.body);
    this.body = null;
    this.collider = null;
    this.object.visible = false;
  }

  // ===================================================================== physics

  /** Called before every fixed physics step. */
  prePhysics(input: RideInput, dt: number) {
    if (!this.body) return;
    this.input = input;
    this.sync();
    this.grindCooldown = Math.max(0, this.grindCooldown - dt);
    this.popGrace = Math.max(0, this.popGrace - dt);

    if (this.state === 'bail') return this.bailStep(dt);
    if (this.state === 'grind') return this.grindStep(input, dt);

    this.probeGround();
    if (this.popGrace > 0) this.grounded = false;
    const v = this.velocity.clone();

    // Ollie: hold to load, release to pop. A short grace period after leaving
    // a lip still counts, so you can pop off the end of a kicker.
    if (input.jump && (this.grounded || this.coyote > 0)) this.charge = Math.min(1, this.charge + dt / FEEL.chargeTime);
    if (!input.jump && this.jumpHeld && (this.grounded || this.coyote > 0)) this.pop(v);
    if (!input.jump && !this.grounded && this.coyote <= 0) this.charge = 0;
    this.jumpHeld = input.jump;

    if (this.grounded && this.state === 'air') {
      if (!this.land(v)) return; // bailed
    }

    if (this.grounded) {
      this.state = 'ride';
      this.coyote = 0.12;
      this.ridePhysics(v, input, dt);
    } else {
      if (this.state === 'ride') this.takeoff();
      this.coyote = Math.max(0, this.coyote - dt);
      this.airPhysics(input, dt);
      this.lastNormalSpeed = v.y;
    }

    // Air drag (less when tucked).
    const drag = this.grounded
      ? THREE.MathUtils.lerp(FEEL.dragNormal, FEEL.dragTuck, input.tuck) + input.brake * FEEL.dragBrake
      : FEEL.dragNormal * 0.8;
    const sp = v.length();
    if (sp > 0.01) v.multiplyScalar(Math.max(0, 1 - drag * sp * dt));

    if (this.grindCooldown <= 0 && this.tryGrind(v)) return;
    this.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
  }

  private ridePhysics(v: THREE.Vector3, input: RideInput, dt: number) {
    const F = FEEL;
    const n = this.groundNormal;
    const speed = v.length();
    const f = this.heading;
    f.addScaledVector(n, -f.dot(n)).normalize();
    const side = new THREE.Vector3().crossVectors(n, f).normalize();
    let along = v.dot(f);
    let lat = v.dot(side);
    const normal = v.dot(n);

    // Edge: the board rolls onto its edge over a moment rather than instantly.
    const s01 = Math.min(1, speed / 25);
    const edgeTarget = input.steer * Math.min(1, 0.35 + speed / 10);
    this.edge += (edgeTarget - this.edge) * (1 - Math.exp(-F.edgeRate * dt));

    // Steering follows the edge; at a crawl you can just pivot the board.
    const crawl = Math.min(1, speed / 5);
    const steer = THREE.MathUtils.lerp(input.steer, this.edge, crawl);
    const turn = THREE.MathUtils.lerp(F.turnRateSlow, F.turnRateFast, s01) * (1 + input.brake * 0.25);
    this.yaw -= steer * turn * dt;

    // Edge grip: remove sideways slip and redirect most of it into forward speed.
    const edgeGrip = THREE.MathUtils.lerp(F.gripFlat, THREE.MathUtils.lerp(F.gripSlow, F.gripFast, s01), Math.min(1, Math.abs(this.edge) * 1.6 + 0.25));
    const grip = THREE.MathUtils.lerp(edgeGrip, F.gripBraking, input.brake);
    this.slip = Math.abs(lat);
    this.contact.copy(this.position).addScaledVector(n, -this.foot);
    this.across.copy(side);
    const newLat = lat * Math.exp(-grip * dt);
    const keep = F.carveKeep * (1 - input.brake);
    const dir = along >= 0 ? 1 : -1;
    along = dir * Math.sqrt(along * along + (lat * lat - newLat * newLat) * keep);
    lat = newLat;

    if (input.tuck > 0 && Math.abs(along) < F.pushMaxSpeed && !input.jump) along += input.tuck * F.pushAccel * dt;
    const decel = F.snowFriction + input.brake * F.brakeDecel;
    along = moveToward(along, 0, decel * dt);
    lat = moveToward(lat, 0, input.brake * F.brakeDecel * 0.5 * dt);

    v.copy(f).multiplyScalar(along).addScaledVector(side, lat).addScaledVector(n, Math.min(normal, 0.5));
  }

  private pop(v: THREE.Vector3) {
    const n = this.grounded ? this.groundNormal : UP;
    v.addScaledVector(n, FEEL.popBase + this.charge * FEEL.popCharged);
    this.charge = 0;
    this.popGrace = 0.15;
    this.coyote = 0;
    this.grounded = false;
    if (this.state !== 'air') this.takeoff();
  }

  private takeoff() {
    this.state = 'air';
    this.spinVel = 0;
    this.flipVel = 0;
    this.spinAccum = 0;
    this.flipAccum = 0;
    this.pitch = 0;
    this.grab = null;
    this.grabTime = 0;
    this.grabs = [];
    this.lastGrab = null;
    this.spinLatch = Math.abs(this.input.steer) > 0.2;
    this.flipLatch = Math.abs(this.input.tuck - this.input.brake) > 0.3;
    // Grinds that led into this air are kept so the trick name strings them together.
  }

  private airPhysics(input: RideInput, dt: number) {
    const F = FEEL;
    const k = (r: number) => 1 - Math.exp(-r * dt);
    // Spin with left/right, flip with up/down. Rotation winds up and settles quickly.
    const flipIn = input.tuck - input.brake;
    if (Math.abs(input.steer) <= 0.2) this.spinLatch = false;
    if (Math.abs(flipIn) <= 0.3) this.flipLatch = false;
    const spinIn = Math.abs(input.steer) > 0.2 && !this.spinLatch ? input.steer : 0;
    const flipCmd = Math.abs(flipIn) > 0.3 && !this.flipLatch ? flipIn : 0;
    this.spinVel += (spinIn * F.spinMax - this.spinVel) * k(spinIn ? 6 : 7);
    this.flipVel += (flipCmd * F.flipMax - this.flipVel) * k(flipCmd ? 5 : 7);
    this.yaw -= this.spinVel * dt;
    this.spinAccum += this.spinVel * dt;
    this.pitch += this.flipVel * dt;
    this.flipAccum += this.flipVel * dt;

    // Gentle auto-straighten when you let go, so landings are achievable on a phone.
    if (!spinIn) {
      const flat = this.velocity.clone().setY(0);
      if (flat.lengthSq() > 4) {
        const velYaw = Math.atan2(flat.x, flat.z);
        let d = wrapPi(velYaw - this.yaw);
        if (Math.abs(d) > Math.PI / 2) d = wrapPi(d - Math.PI); // switch is fine
        if (Math.abs(d) < 0.8) this.yaw += d * k(3);
      }
    }
    if (!flipCmd) {
      const r = wrapPi(this.pitch);
      if (Math.abs(r) < 1.0) this.pitch -= r * k(4);
    }

    // Grabs: the direction you hold when you press grab picks the grab.
    if (input.grab && !this.grab) {
      const s = input.steer, t = input.tuck, b = input.brake;
      this.grab =
        Math.abs(s) > 0.5 ? (s > 0 ? 'Melon' : 'Stalefish') : t > 0.5 ? 'Nose grab' : b > 0.5 ? 'Tail grab' : 'Indy';
      this.grabTime = 0;
    }
    if (this.grab) {
      this.grabTime += dt;
      if (!input.grab) this.endGrab();
    }
    this.edge *= Math.exp(-4 * dt);
    this.slip = 0;
  }

  private endGrab() {
    if (this.grab && this.grabTime > 0.15) {
      const last = this.grabs[this.grabs.length - 1];
      if (last && last.name === this.grab) last.time += this.grabTime;
      else this.grabs.push({ name: this.grab, time: this.grabTime });
      this.lastGrab = this.grab;
    }
    this.grab = null;
    this.grabTime = 0;
  }

  /** Touchdown. Returns false if the rider bailed. */
  private land(v: THREE.Vector3): boolean {
    const F = FEEL;
    const holding = this.grab !== null;
    this.endGrab();
    const flat = v.clone().setY(0);
    let yawMis = 0;
    if (flat.lengthSq() > 1) {
      const d = Math.abs(wrapPi(Math.atan2(flat.x, flat.z) - this.yaw));
      yawMis = Math.min(d, Math.PI - d); // landing switch counts as straight
    }
    const pitchMis = Math.abs(wrapPi(this.pitch));
    const landing: Landing =
      yawMis > F.bailYaw || pitchMis > F.bailPitch
        ? 'bail'
        : yawMis > F.cleanYaw || pitchMis > F.cleanPitch || holding
          ? 'sketchy'
          : 'clean';

    const impact = Math.max(0, -this.lastNormalSpeed);
    this.compress = Math.min(1, impact / 9);
    this.onLand?.(impact);
    this.reportTrick(landing);

    if (landing === 'bail') {
      this.enterBail();
      return false;
    }
    // Straighten the board onto the line of travel (forward or switch).
    if (flat.lengthSq() > 1) {
      const velYaw = Math.atan2(flat.x, flat.z);
      let d = wrapPi(velYaw - this.yaw);
      if (Math.abs(d) > Math.PI / 2) d = wrapPi(d - Math.PI);
      this.yaw += d;
    }
    if (landing === 'sketchy') {
      v.multiplyScalar(0.8);
      this.wobble = 1;
    }
    this.pitch = 0;
    this.spinVel = this.flipVel = 0;
    return true;
  }

  private reportTrick(landing: Landing) {
    const spinDeg = Math.round(Math.abs(this.spinAccum) / Math.PI) * 180;
    const flips = Math.round(Math.abs(this.flipAccum) / TAU);
    const parts: string[] = [];
    if (flips > 0) parts.push(`${flips === 2 ? 'Double ' : flips === 3 ? 'Triple ' : flips > 3 ? `${flips}x ` : ''}${this.flipAccum > 0 ? 'Front flip' : 'Back flip'}`);
    if (spinDeg >= 180) parts.push(`${this.spinAccum > 0 ? 'Frontside' : 'Backside'} ${spinDeg}`);
    const grabNames = [...new Set(this.grabs.map((g) => g.name))];
    if (grabNames.length) parts.push(grabNames.join(' / '));
    let air = parts.join(' ');
    if (!air && this.airTime > 1.0) air = 'Big air';
    const chain = [...this.grinds.map((g) => g.name), air].filter(Boolean);
    const result: TrickResult = {
      name: chain.join(' to '),
      landing,
      airTime: this.airTime,
      spinDeg,
      flips,
      grabs: this.grabs,
      grinds: this.grinds,
    };
    if (result.name || landing !== 'clean') this.onTrick?.(result);
    this.resetTrick();
  }

  private resetTrick() {
    this.spinAccum = this.flipAccum = 0;
    this.grabs = [];
    this.grinds = [];
  }

  // ---------------------------------------------------------------- grinds

  private tryGrind(v: THREE.Vector3): boolean {
    if (!this.body || v.y > 2) return false;
    const feet = this.position.clone().addScaledVector(UP, -this.foot);
    for (const rail of this.rails) {
      const ab = rail.b.clone().sub(rail.a);
      const len = ab.length();
      const dir = ab.divideScalar(len);
      const t = feet.clone().sub(rail.a).dot(dir) / len;
      if (t < -0.03 || t > 0.97) continue;
      const closest = rail.a.clone().addScaledVector(dir, t * len);
      const d = feet.clone().sub(closest);
      const vertical = d.y;
      const horiz = Math.hypot(d.x, d.z);
      if (horiz > rail.halfWidth + 0.3 || vertical < -0.3 || vertical > 0.5) continue;
      const along = v.dot(dir);
      if (Math.abs(along) < 2) continue;

      const sign = along >= 0 ? 1 : -1;
      const railDir = dir.clone().multiplyScalar(sign);
      const railYaw = Math.atan2(railDir.x, railDir.z);
      const mis = Math.abs(wrapPi(railYaw - this.yaw));
      const sideways = Math.min(mis, Math.PI - mis) > 0.6;
      // Snap the board: along the rail (50-50) or across it (boardslide).
      if (sideways) {
        const a = wrapPi(railYaw + Math.PI / 2 - this.yaw);
        const b = wrapPi(railYaw - Math.PI / 2 - this.yaw);
        this.yaw += Math.abs(a) < Math.abs(b) ? a : b;
      } else {
        let dd = wrapPi(railYaw - this.yaw);
        if (Math.abs(dd) > Math.PI / 2) dd = wrapPi(dd - Math.PI);
        this.yaw += dd;
      }
      const name = sideways ? 'Boardslide' : '50-50';
      if (this.state === 'air') this.endGrab();
      this.state = 'grind';
      this.grind = { rail, dir, len, t: THREE.MathUtils.clamp(t, 0.001, 0.999), sign, speed: Math.abs(along), name, time: 0 };
      this.pitch = 0;
      this.spinVel = this.flipVel = 0;
      this.body.setGravityScale(0, true);
      this.onGrind?.(name);
      this.grindStep(this.input, 0);
      return true;
    }
    return false;
  }

  private grindStep(input: RideInput, dt: number) {
    const g = this.grind!;
    const body = this.body!;
    const railDir = g.dir.clone().multiplyScalar(g.sign);
    // Gravity along the rail, minus a little friction.
    g.speed += (-9.81 * railDir.y - FEEL.grindFriction) * dt;
    g.t += (g.speed * dt * g.sign) / g.len;
    g.time += dt;
    const p = g.rail.a.clone().addScaledVector(g.dir, g.t * g.len);
    p.y += this.foot + 0.03;
    body.setTranslation({ x: p.x, y: p.y, z: p.z }, true);
    const v = railDir.multiplyScalar(g.speed);
    this.groundNormal.copy(UP);
    this.grounded = false;
    this.edge *= Math.exp(-6 * dt);

    if (input.jump) this.charge = Math.min(1, this.charge + dt / FEEL.chargeTime);
    const popOff = !input.jump && this.jumpHeld;
    this.jumpHeld = input.jump;
    if (popOff || g.t < 0 || g.t > 1 || g.speed < 0.6) {
      this.grinds.push({ name: g.name, time: g.time });
      this.grind = null;
      body.setGravityScale(1, true);
      this.grindCooldown = 0.4;
      this.state = 'air';
      this.airTime = 0.01;
      this.spinVel = this.flipVel = 0;
      this.spinAccum = this.flipAccum = 0;
      this.grabs = [];
      if (popOff) {
        v.y += FEEL.popBase * 0.8 + this.charge * FEEL.popCharged * 0.6;
        this.popGrace = 0.15;
      }
      this.charge = 0;
    }
    body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
  }

  // ------------------------------------------------------------------ bails

  private enterBail() {
    this.state = 'bail';
    this.bailTime = 0;
    this.bailSide = Math.random() < 0.5 ? -1 : 1;
    this.spinVel = this.flipVel = 0;
    this.grab = null;
  }

  private bailStep(dt: number) {
    this.bailTime += dt;
    this.probeGround();
    const v = this.velocity.clone();
    if (this.grounded) {
      // Sliding on your side: lots of friction.
      const n = this.groundNormal;
      const normal = v.dot(n);
      const tang = v.clone().addScaledVector(n, -normal);
      const sp = tang.length();
      const nsp = Math.max(0, sp - 7 * dt);
      tang.multiplyScalar(sp > 0 ? nsp / sp : 0);
      v.copy(tang).addScaledVector(n, Math.min(normal, 0));
    }
    this.body!.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
    if (this.bailTime > 1.8 && this.grounded) {
      // Get back up facing down the fall line (or along the slide).
      const flat = v.clone().setY(0);
      const n = this.groundNormal;
      const fall = new THREE.Vector3(0, -1, 0).addScaledVector(n, n.y).setY(0);
      const dir = flat.lengthSq() > 1 ? flat : fall.lengthSq() > 1e-4 ? fall : this.heading;
      this.yaw = Math.atan2(dir.x, dir.z);
      this.pitch = 0;
      this.state = 'ride';
    }
  }

  // ============================================================ presentation

  /** Called once per rendered frame. */
  update(dt: number) {
    if (!this.body) return;
    this.sync();

    const inAir = this.state === 'air';
    if (!inAir && this.airTime > 0) this.lastAir = this.airTime;
    this.airTime = inAir ? this.airTime + dt : 0;

    const k = (rate: number) => 1 - Math.exp(-rate * dt);
    const onSnow = this.state === 'ride';
    this.visNormal.lerp(onSnow ? this.groundNormal : UP, k(onSnow ? 14 : 3)).normalize();
    this.compress *= Math.exp(-5 * dt);
    this.wobble *= Math.exp(-2.5 * dt);

    this.lean += ((onSnow ? this.edge : 0) - this.lean) * k(12);
    const carveCrouch = Math.abs(this.lean) * 0.5;
    let target = Math.max(this.input.tuck, this.input.brake * 0.6, carveCrouch, this.charge * 0.9);
    if (inAir) target = this.grab ? 1 : 0.45;
    if (this.state === 'grind') target = 0.35 + this.charge * 0.5;
    this.crouch += (Math.max(target, this.compress) - this.crouch) * k(10);
    this.skid += (this.input.brake * (onSnow ? 1 : 0) - this.skid) * k(7);
    this.grabAmount += ((this.grab ? 1 : 0) - this.grabAmount) * k(14);
    this.tumble += ((this.state === 'bail' ? 1 : 0) - this.tumble) * k(this.state === 'bail' ? 8 : 4);

    const up = new THREE.Quaternion().setFromUnitVectors(UP, this.visNormal);
    const wob = Math.sin(performance.now() * 0.025) * this.wobble * 0.18;
    const yawQ = new THREE.Quaternion().setFromAxisAngle(UP, this.yaw + this.skid * 1.1 + wob);
    const pitchQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.pitch);
    // Bail: rider ends up lying on their side in the snow.
    const fallQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.tumble * this.bailSide * 1.35);
    this.visual.quaternion.copy(up.multiply(yawQ).multiply(pitchQ).multiply(fallQ));
    this.visual.position.y = -this.tumble * 0.45;

    this.model.pose(this.lean + wob * 2, this.crouch, this.input.tuck * (onSnow ? 1 : 0), dt);
    this.model.setGrab(this.grab ?? this.lastGrab, this.grabAmount);
  }

  private probeGround() {
    if (!this.body) return;
    const p = this.body.translation();
    this.ray.origin = { x: p.x, y: p.y, z: p.z };
    const hit = this.world.castRayAndGetNormal(this.ray, this.foot + 0.6, true, undefined, undefined, this.collider ?? undefined);
    this.grounded = !!hit && hit.timeOfImpact < this.foot + 0.18 && hit.normal.y > 0.35;
    if (hit && hit.normal.y > 0.35) this.groundNormal.set(hit.normal.x, hit.normal.y, hit.normal.z);
    else this.groundNormal.set(0, 1, 0);
  }

  private sync() {
    if (!this.body) return;
    const t = this.body.translation();
    const v = this.body.linvel();
    this.position.set(t.x, t.y, t.z);
    this.velocity.set(v.x, v.y, v.z);
    this.object.position.copy(this.position);
  }
}

function moveToward(v: number, target: number, step: number) {
  if (v > target) return Math.max(target, v - step);
  return Math.min(target, v + step);
}
