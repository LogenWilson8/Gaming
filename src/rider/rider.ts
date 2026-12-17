import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { RiderModel, GRAB_TWEAK, defaultPose, type GrabName, type PoseParams } from './riderModel';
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
  brakeBase: 3.5, // m/s² braking at a crawl (full brake)
  brakePerSpeed: 0.35, // extra braking per m/s of speed
  pumpAccel: 1.1, // m/s² extra from tucking once moving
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
  private grabs: { name: GrabName; time: number }[] = [];
  private grinds: { name: string; time: number }[] = [];
  private grind: { rail: Rail; dir: THREE.Vector3; len: number; t: number; sign: number; speed: number; name: string; time: number; base: '50-50' | 'Boardslide'; targetYaw: number; steerLatch: boolean } | null = null;
  /** Rail just popped off: can't re-lock onto it until back on the snow. */
  private ignoreRail: Rail | null = null;
  /** Board press while grinding: +1 nose, -1 tail. */
  pressAmount = 0;
  /** After sliding off a rail sideways, turn the board back to straight ("90 out"). */
  private alignYaw: number | null = null;
  private grindCooldown = 0;
  private bailTime = 0;
  private bailSide = 1;
  private wobble = 0;
  private popTimer = 0;
  // Render interpolation between fixed physics steps.
  private prevPos = new THREE.Vector3();
  private currPos = new THREE.Vector3();
  private prevYaw = 0;
  private currYaw = 0;
  private pose: PoseParams = defaultPose();
  /** Rotation still to come from the trick assist (radians), and time left in the air. */
  private spinRemaining = 0;
  private flipRemaining = 0;
  airTimeLeft = 0;

  // Smoothed values for presentation.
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
    this.skid = this.edge = this.compress = this.tumble = 0;
    this.pose = defaultPose();
    this.spinVel = this.flipVel = 0;
    this.grab = null;
    this.grind = null;
    this.alignYaw = null;
    this.ignoreRail = null;
    this.pressAmount = 0;
    this.resetTrick();
    this.sync();
    this.prevPos.copy(at);
    this.currPos.copy(at);
    this.prevYaw = this.currYaw = yaw;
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
    this.prevPos.copy(this.currPos);
    this.prevYaw = this.currYaw;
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
      this.ignoreRail = null;
      this.alignYaw = null;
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

  /** Called after every fixed physics step. */
  postPhysics() {
    if (!this.body) return;
    const t = this.body.translation();
    this.currPos.set(t.x, t.y, t.z);
    this.currYaw = this.yaw;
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

    // Tuck: push hard from a standstill, then keep pumping a little at any speed.
    if (input.tuck > 0 && !input.jump) {
      const push = Math.abs(along) < F.pushMaxSpeed ? F.pushAccel : F.pumpAccel;
      along += (along >= 0 ? 1 : -1) * input.tuck * push * dt;
    }
    // Brake is progressive: a touch scrubs speed (handy for lining up rails), full brake stops you.
    const brakeDecel = input.brake * (F.brakeBase + F.brakePerSpeed * Math.abs(along));
    const decel = F.snowFriction + brakeDecel;
    along = moveToward(along, 0, decel * dt);
    lat = moveToward(lat, 0, brakeDecel * 0.5 * dt);

    v.copy(f).multiplyScalar(along).addScaledVector(side, lat).addScaledVector(n, Math.min(normal, 0.5));
  }

  private pop(v: THREE.Vector3) {
    const n = this.grounded ? this.groundNormal : UP;
    v.addScaledVector(n, FEEL.popBase + this.charge * FEEL.popCharged);
    this.popTimer = 0.16;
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
    // Trick assist: once you've let go, a spin or flip that is well under way
    // commits and finishes exactly on the next clean orientation by the time
    // you land; a small one unwinds. No more half-rotated "dying duck".
    const tLand = Math.max(0.12, this.timeToLand() - 0.08);
    this.airTimeLeft = tLand;
    this.spinRemaining = 0;
    this.flipRemaining = 0;
    if (spinIn) {
      this.spinVel += (spinIn * F.spinMax - this.spinVel) * k(6);
    } else {
      const acc = Math.abs(this.spinAccum);
      const dirS = Math.sign(this.spinAccum) || 1;
      const half = acc / Math.PI;
      const target = (half - Math.floor(half) > 0.3 ? Math.ceil(half) : Math.floor(half)) * Math.PI;
      const remaining = target - acc;
      const desired = acc > 0.05 ? dirS * THREE.MathUtils.clamp(remaining / tLand, -4, F.spinMax * 1.4) : 0;
      this.spinRemaining = acc > 0.05 && Math.abs(remaining / tLand) <= F.spinMax * 1.4 ? dirS * remaining : 0;
      this.spinVel += (desired - this.spinVel) * k(10);
      // Fine alignment with the direction of travel when the rotation is done.
      if (Math.abs(remaining) < 0.2) {
        const flat = this.velocity.clone().setY(0);
        if (flat.lengthSq() > 4) {
          let d = wrapPi(Math.atan2(flat.x, flat.z) - this.yaw);
          if (Math.abs(d) > Math.PI / 2) d = wrapPi(d - Math.PI); // switch is fine
          if (Math.abs(d) < 0.5) this.yaw += d * k(4);
        }
      }
    }
    if (flipCmd) {
      this.flipVel += (flipCmd * F.flipMax - this.flipVel) * k(5);
    } else {
      const acc = Math.abs(this.flipAccum);
      const dirF = Math.sign(this.flipAccum) || 1;
      const turns = acc / TAU;
      const target = (turns - Math.floor(turns) > 0.35 ? Math.ceil(turns) : Math.floor(turns)) * TAU;
      const remaining = target - acc;
      const desired = acc > 0.05 ? dirF * THREE.MathUtils.clamp(remaining / tLand, -5, F.flipMax * 1.4) : 0;
      this.flipRemaining = acc > 0.05 && Math.abs(remaining / tLand) <= F.flipMax * 1.4 ? dirF * remaining : 0;
      this.flipVel += (desired - this.flipVel) * k(10);
    }
    if (this.alignYaw !== null) {
      if (spinIn) this.alignYaw = null;
      else {
        const d = wrapPi(this.alignYaw - this.yaw);
        this.yaw += d * k(9);
        if (Math.abs(d) < 0.02) this.alignYaw = null;
      }
    }
    this.yaw -= this.spinVel * dt;
    this.spinAccum += this.spinVel * dt;
    this.pitch += this.flipVel * dt;
    this.flipAccum += this.flipVel * dt;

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

  /**
   * Where and how the rider will land if nothing changes: follows the
   * ballistic path to the snow, then grades the board's expected orientation
   * there (including rotation the trick assist will still add).
   */
  predictLanding(): { point: THREE.Vector3; normal: THREE.Vector3; quality: Landing } | null {
    if (!this.body || this.state !== 'air') return null;
    const p0 = this.position, v0 = this.velocity;
    const p = new THREE.Vector3();
    const prev = p0.clone();
    for (let t = 0.05; t < 4; t += 0.05) {
      p.set(p0.x + v0.x * t, p0.y + v0.y * t - 4.905 * t * t, p0.z + v0.z * t);
      const drop = prev.y - p.y;
      this.ray.origin = { x: p.x, y: p.y + Math.max(drop, 0) + 0.2, z: p.z };
      const hit = this.world.castRayAndGetNormal(this.ray, drop + 0.2 + this.foot + 0.2, true, undefined, undefined, this.collider ?? undefined);
      if (hit && hit.timeOfImpact < Math.max(drop, 0) + 0.2 + this.foot) {
        const point = new THREE.Vector3(p.x, p.y + Math.max(drop, 0) + 0.2 - hit.timeOfImpact, p.z);
        const vel = new THREE.Vector3(v0.x, v0.y - 9.81 * t, v0.z).setY(0);
        const finalYaw = this.yaw - this.spinRemaining;
        const finalPitch = this.pitch + this.flipRemaining;
        let yawMis = 0;
        if (vel.lengthSq() > 1) {
          const d = Math.abs(wrapPi(Math.atan2(vel.x, vel.z) - finalYaw));
          yawMis = Math.min(d, Math.PI - d);
        }
        const pitchMis = Math.abs(wrapPi(finalPitch));
        const F = FEEL;
        const quality: Landing =
          yawMis > F.bailYaw || pitchMis > F.bailPitch ? 'bail' : yawMis > F.cleanYaw || pitchMis > F.cleanPitch ? 'sketchy' : 'clean';
        return { point, normal: new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z), quality };
      }
      prev.copy(p);
    }
    return null;
  }

  /** Rough time until touchdown from height above the snow and vertical speed. */
  private timeToLand(): number {
    if (!this.body) return 1;
    const p = this.body.translation();
    this.ray.origin = { x: p.x, y: p.y, z: p.z };
    const hit = this.world.castRay(this.ray, 80, true, undefined, undefined, this.collider ?? undefined);
    const h = Math.max(0, (hit ? hit.timeOfImpact : 80) - this.foot);
    const vy = this.velocity.y;
    return (vy + Math.sqrt(vy * vy + 2 * 9.81 * h)) / 9.81;
  }

  private endGrab() {
    if (this.grab && this.grabTime > 0.15) {
      const last = this.grabs[this.grabs.length - 1];
      if (last && last.name === this.grab) last.time += this.grabTime;
      else this.grabs.push({ name: this.grab, time: this.grabTime });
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
      if (rail === this.ignoreRail) continue;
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
      const name: '50-50' | 'Boardslide' = sideways ? 'Boardslide' : '50-50';
      if (this.state === 'air') this.endGrab();
      this.state = 'grind';
      this.grind = { rail, dir, len, t: THREE.MathUtils.clamp(t, 0.001, 0.999), sign, speed: Math.abs(along), name, time: 0, base: name, targetYaw: this.yaw, steerLatch: Math.abs(this.input.steer) > 0.6 };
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
    const k = (r: number) => 1 - Math.exp(-r * dt);

    // ---- grind tricks
    // Flick left/right: swing the board 90° (50-50 <-> boardslide).
    if (Math.abs(input.steer) < 0.3) g.steerLatch = false;
    if (!g.steerLatch && Math.abs(input.steer) > 0.6) {
      g.steerLatch = true;
      g.base = g.base === '50-50' ? 'Boardslide' : '50-50';
      g.targetYaw = this.yaw + (input.steer > 0 ? -1 : 1) * (Math.PI / 2);
    }
    this.yaw += wrapPi(g.targetYaw - this.yaw) * k(14);
    // Up/down: press the nose or tail (only on a 50-50).
    const press = g.base === '50-50' ? (input.tuck > 0.5 ? 1 : input.brake > 0.5 ? -1 : 0) : 0;
    this.pressAmount += (press - this.pressAmount) * k(10);
    const name = press > 0 ? 'Nose press' : press < 0 ? 'Tail press' : g.base;
    if (name !== g.name) {
      if (g.time > 0.15) this.grinds.push({ name: g.name, time: g.time });
      g.name = name;
      g.time = 0;
      this.onGrind?.(name);
    }

    // ---- motion along the rail: gravity, a little friction (more when sliding sideways)
    const friction = FEEL.grindFriction * (g.base === 'Boardslide' ? 1.4 : 1);
    g.speed += (-9.81 * railDir.y - friction) * dt;
    g.t += (g.speed * dt * g.sign) / g.len;
    g.time += dt;
    const p = g.rail.a.clone().addScaledVector(g.dir, g.t * g.len);
    p.y += this.foot + 0.03;
    body.setTranslation({ x: p.x, y: p.y, z: p.z }, true);
    const v = railDir.clone().multiplyScalar(g.speed);
    this.groundNormal.copy(UP);
    this.grounded = false;
    this.edge *= Math.exp(-6 * dt);

    if (input.jump) this.charge = Math.min(1, this.charge + dt / FEEL.chargeTime);
    const popOff = !input.jump && this.jumpHeld;
    this.jumpHeld = input.jump;
    if (popOff || g.t < 0 || g.t > 1 || g.speed < 0.6) {
      if (g.time > 0.1 || this.grinds.length === 0) this.grinds.push({ name: g.name, time: g.time });
      this.grind = null;
      this.pressAmount = 0;
      this.ignoreRail = g.rail;
      body.setGravityScale(1, true);
      this.grindCooldown = 0.25;
      this.state = 'air';
      this.airTime = 0.01;
      this.spinVel = this.flipVel = 0;
      this.spinAccum = this.flipAccum = 0;
      this.pitch = 0;
      this.grabs = [];
      // Inputs held while leaving the rail don't trigger spins/flips until re-pressed.
      this.spinLatch = Math.abs(input.steer) > 0.2 && !popOff;
      this.flipLatch = Math.abs(input.tuck - input.brake) > 0.3;
      // Coming off a boardslide: swing the board back in line with the rail.
      if (g.base === 'Boardslide') {
        const railYaw = Math.atan2(railDir.x, railDir.z);
        const d = wrapPi(railYaw - this.yaw);
        this.alignYaw = Math.abs(d) < Math.PI / 2 ? railYaw : railYaw + Math.PI;
      }
      if (popOff) {
        v.y += FEEL.popBase * 0.85 + this.charge * FEEL.popCharged * 0.6;
        // Steer while popping to hop off to that side.
        const side = new THREE.Vector3().crossVectors(UP, railDir).normalize();
        v.addScaledVector(side, -input.steer * 3.5);
        this.popGrace = 0.15;
        this.popTimer = 0.16;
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

  /** Position drawn this frame (interpolated between physics steps for smooth motion). */
  get renderPosition() {
    return this.object.position;
  }

  /** Called once per rendered frame. alpha = how far we are between physics steps. */
  update(dt: number, alpha = 1) {
    if (!this.body) return;
    this.sync();
    this.object.position.lerpVectors(this.prevPos, this.currPos, alpha);
    const yaw = this.prevYaw + wrapPi(this.currYaw - this.prevYaw) * alpha;

    const inAir = this.state === 'air';
    if (!inAir && this.airTime > 0) this.lastAir = this.airTime;
    this.airTime = inAir ? this.airTime + dt : 0;

    const k = (rate: number) => 1 - Math.exp(-rate * dt);
    const onSnow = this.state === 'ride';
    const grinding = this.state === 'grind';
    this.visNormal.lerp(onSnow ? this.groundNormal : UP, k(onSnow ? 12 : 3)).normalize();
    this.compress *= Math.exp(-5 * dt);
    this.wobble *= Math.exp(-2.5 * dt);
    this.popTimer = Math.max(0, this.popTimer - dt);
    this.skid += (Math.min(1, this.input.brake * 1.3) * (onSnow ? 1 : 0) - this.skid) * k(7);
    this.grabAmount += ((this.grab ? 1 : 0) - this.grabAmount) * k(12);
    this.tumble += ((this.state === 'bail' ? 1 : 0) - this.tumble) * k(this.state === 'bail' ? 8 : 4);

    // ------------------------------------------------- target pose
    const P = this.pose;
    const speed01 = Math.min(1, this.speed / 25);
    const spin01 = THREE.MathUtils.clamp(this.spinVel / FEEL.spinMax, -1, 1);
    const flip01 = THREE.MathUtils.clamp(this.flipVel / FEEL.flipMax, -1, 1);
    let crouch = 0.22, edge = 0, lean = 0, twist = 0, tuck = 0, armSwing = 0, chatter = 0, bend = 0;
    let tweakPitch = 0, tweakRoll = 0;
    if (onSnow) {
      crouch = Math.max(0.22, this.input.tuck * 0.8, this.input.brake * 0.55, Math.abs(this.edge) * 0.5, this.charge * 0.95);
      edge = this.edge;
      lean = this.edge * 0.9;
      // Counter-rotate against the turn; wind up the shoulders while loading a spin.
      twist = -this.edge * 0.25 - this.input.steer * this.charge * 0.7;
      chatter = speed01 * 0.5 + Math.min(1, this.slip / 4) * 0.5;
      bend = this.input.tuck * 0.25;
    } else if (inAir) {
      crouch = 0.3;
      tuck = 0.3 + this.grabAmount * 0.55 + Math.abs(flip01) * 0.45 + Math.abs(spin01) * 0.15;
      // Shoulders lead the spin, arms throw with it.
      twist = THREE.MathUtils.clamp(this.spinVel * 0.09, -0.75, 0.75);
      armSwing = spin01;
      bend = flip01 * 0.35;
      if (this.grab) {
        const tw = GRAB_TWEAK[this.grab];
        tweakPitch = tw.pitch;
        tweakRoll = tw.roll;
      }
    } else if (grinding) {
      crouch = 0.42 + this.charge * 0.5;
      const sideways = this.grind?.base === 'Boardslide';
      twist = sideways ? 0.75 : 0;
      // Nose/tail press: board tips, body shifts over the pressed end.
      tweakPitch = -this.pressAmount * 0.28;
      bend = this.pressAmount * 0.25;
      chatter = 0.35;
      lean = Math.sin(performance.now() * 0.004) * 0.06; // balancing on the rail
    } else {
      crouch = 0.7;
    }
    if (this.popTimer > 0) crouch = -0.25; // legs snap straight on the pop
    crouch = Math.max(crouch, this.compress * 0.9);

    const sm = (cur: number, tgt: number, rate: number) => cur + (tgt - cur) * k(rate);
    P.crouch = sm(P.crouch, crouch, this.popTimer > 0 ? 30 : 11);
    P.edge = sm(P.edge, edge, 12);
    P.lean = sm(P.lean, lean, 9);
    P.twist = sm(P.twist, twist, 8);
    P.tuck = sm(P.tuck, tuck, 9);
    P.armSwing = sm(P.armSwing, armSwing, 8);
    P.chatter = sm(P.chatter, chatter, 6);
    P.bend = sm(P.bend, bend, 7);
    P.tweakPitch = sm(P.tweakPitch, grinding ? tweakPitch : tweakPitch * this.grabAmount, 10);
    P.tweakRoll = sm(P.tweakRoll, tweakRoll * this.grabAmount, 10);
    P.grab = this.grab ?? (this.grabAmount > 0.02 ? P.grab : null);
    P.grabAmount = this.grabAmount;
    P.look = -P.twist * 0.3;
    this.model.apply(P, dt);

    // ------------------------------------------------- whole-body orientation
    const up = new THREE.Quaternion().setFromUnitVectors(UP, this.visNormal);
    const wob = Math.sin(performance.now() * 0.025) * this.wobble * 0.18;
    const yawQ = new THREE.Quaternion().setFromAxisAngle(UP, yaw + this.skid * 1.1 + wob);
    const pitchQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), this.pitch);
    const fallQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), this.tumble * this.bailSide * 1.35);
    this.visual.quaternion.copy(up.multiply(yawQ).multiply(pitchQ).multiply(fallQ));
    this.visual.position.y = -this.tumble * 0.45;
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
  }
}

function moveToward(v: number, target: number, step: number) {
  if (v > target) return Math.max(target, v - step);
  return Math.min(target, v + step);
}
