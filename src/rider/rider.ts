import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { RiderModel } from './riderModel';
import type { RideInput } from '../input/input';

type Rapier = typeof RAPIER_NS;

/** Tuning values for how the board feels. Kept together so they are easy to tweak. */
export const FEEL = {
  turnRateSlow: 2.7, // rad/s at low speed
  turnRateFast: 1.35, // rad/s at top speed
  airTurnRate: 1.2, // small mid-air adjustment (proper spins come in step 3)
  gripSlow: 11, // how fast sideways slip is removed, per second
  gripFast: 6.5,
  gripBraking: 2.2, // braking lets the board skid
  carveKeep: 0.82, // share of sideways speed turned into forward speed when the edge bites
  snowFriction: 0.35, // m/s² constant drag from the snow
  brakeDecel: 9, // m/s² at full brake
  pushAccel: 4.5, // m/s² when tucking from (almost) a standstill
  pushMaxSpeed: 6, // m/s, pushing stops helping above this
  dragNormal: 0.0042, // quadratic air drag
  dragTuck: 0.0028,
  dragBrake: 0.004,
};

/**
 * The player's snowboarder. A capsule rigid body (rotation locked) carries the
 * physics; this class steers its velocity every physics step to get arcade
 * snowboard handling: heading-based carving, edge grip that converts slip
 * into speed, skid braking, tuck and push.
 */
export class Rider {
  readonly model = new RiderModel();
  readonly object = new THREE.Group();
  private visual = new THREE.Group();
  private body: RAPIER_NS.RigidBody | null = null;
  private collider: RAPIER_NS.Collider | null = null;
  private ray: RAPIER_NS.Ray;

  /** Board heading (yaw, radians). 0 = facing world +z. */
  yaw = 0;
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly groundNormal = new THREE.Vector3(0, 1, 0);
  grounded = false;
  airTime = 0;
  lastAir = 0;

  // Smoothed values for presentation.
  private lean = 0;
  private crouch = 0;
  private skid = 0;
  private visNormal = new THREE.Vector3(0, 1, 0);
  private input: RideInput = { steer: 0, tuck: 0, brake: 0 };

  private readonly radius = 0.35;
  private readonly halfHeight = 0.5;

  constructor(scene: THREE.Scene, private world: RAPIER_NS.World, private R: Rapier) {
    this.model.root.position.y = -this.halfHeight - this.radius;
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
    this.object.visible = true;
    this.airTime = this.lastAir = 0;
    this.lean = this.crouch = this.skid = 0;
    this.sync();
  }

  despawn() {
    if (this.body) this.world.removeRigidBody(this.body);
    this.body = null;
    this.collider = null;
    this.object.visible = false;
  }

  /** Called before every fixed physics step. */
  prePhysics(input: RideInput, dt: number) {
    if (!this.body) return;
    this.input = input;
    this.probeGround();

    const t = this.body.linvel();
    const v = new THREE.Vector3(t.x, t.y, t.z);
    const speed = v.length();
    const F = FEEL;

    if (this.grounded) {
      const n = this.groundNormal;
      // Board direction projected onto the snow.
      const f = this.heading;
      f.addScaledVector(n, -f.dot(n)).normalize();
      const side = new THREE.Vector3().crossVectors(n, f).normalize();

      let along = v.dot(f);
      let lat = v.dot(side);
      const normal = v.dot(n);

      // Steering: quicker at low speed, more committed at high speed.
      const s01 = Math.min(1, speed / 25);
      const turn = THREE.MathUtils.lerp(F.turnRateSlow, F.turnRateFast, s01) * (1 + input.brake * 0.25);
      this.yaw -= input.steer * turn * dt;

      // Edge grip: remove sideways slip and turn most of it into forward speed.
      const grip = THREE.MathUtils.lerp(
        THREE.MathUtils.lerp(F.gripSlow, F.gripFast, s01),
        F.gripBraking,
        input.brake,
      );
      const newLat = lat * Math.exp(-grip * dt);
      // Redirect (not create) energy: a share of the sideways speed lost is kept as forward speed.
      const keep = F.carveKeep * (1 - input.brake);
      const dir = along >= 0 ? 1 : -1;
      along = dir * Math.sqrt(along * along + (lat * lat - newLat * newLat) * keep);
      lat = newLat;

      // Push off when tucking from slow speed (so flats are never a dead end).
      if (input.tuck > 0 && Math.abs(along) < F.pushMaxSpeed) along += input.tuck * F.pushAccel * dt;

      // Snow friction and braking.
      const decel = F.snowFriction + input.brake * F.brakeDecel;
      along = moveToward(along, 0, decel * dt);
      lat = moveToward(lat, 0, input.brake * F.brakeDecel * 0.5 * dt);

      v.copy(f).multiplyScalar(along).addScaledVector(side, lat).addScaledVector(n, Math.min(normal, 0.5));
    } else {
      // In the air: a little yaw control so you can line up the landing.
      this.yaw -= input.steer * F.airTurnRate * dt;
    }

    // Air drag (less when tucked).
    const drag = this.grounded
      ? THREE.MathUtils.lerp(F.dragNormal, F.dragTuck, input.tuck) + input.brake * F.dragBrake
      : F.dragNormal * 0.8;
    const sp = v.length();
    if (sp > 0.01) v.multiplyScalar(Math.max(0, 1 - drag * sp * dt));

    this.body.setLinvel({ x: v.x, y: v.y, z: v.z }, true);
  }

  /** Called once per rendered frame. */
  update(dt: number) {
    if (!this.body) return;
    this.sync();

    if (this.grounded && this.airTime > 0) this.lastAir = this.airTime;
    this.airTime = this.grounded ? 0 : this.airTime + dt;

    // Presentation: tilt to the snow, lean into turns, crouch when tucking, skid when braking.
    const k = (rate: number) => 1 - Math.exp(-rate * dt);
    this.visNormal.lerp(this.grounded ? this.groundNormal : new THREE.Vector3(0, 1, 0), k(this.grounded ? 14 : 3)).normalize();
    const s01 = Math.min(1, this.speed / 12);
    this.lean += ((this.grounded ? this.input.steer * s01 : this.input.steer * 0.3) - this.lean) * k(8);
    this.crouch += ((this.grounded ? Math.max(this.input.tuck, this.input.brake * 0.6) : 0.5) - this.crouch) * k(8);
    this.skid += (this.input.brake * (this.grounded ? 1 : 0) - this.skid) * k(7);

    const up = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.visNormal);
    const yawQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.yaw + this.skid * 1.1);
    this.visual.quaternion.copy(up.multiply(yawQ));
    this.model.pose(this.lean, this.crouch);
  }

  private probeGround() {
    if (!this.body) return;
    const p = this.body.translation();
    this.ray.origin = { x: p.x, y: p.y, z: p.z };
    const foot = this.halfHeight + this.radius;
    const hit = this.world.castRayAndGetNormal(this.ray, foot + 0.6, true, undefined, undefined, this.collider ?? undefined);
    this.grounded = !!hit && hit.timeOfImpact < foot + 0.18 && hit.normal.y > 0.35;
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
