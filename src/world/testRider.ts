import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';

type Rapier = typeof RAPIER_NS;

/**
 * Placeholder rider for step 1. It has no controls: it is a physics body that
 * slides straight down whatever lane it is dropped in, so we can check the
 * course, colliders, camera and phone performance. Real snowboard movement
 * replaces this in step 2.
 */
export class TestRider {
  readonly mesh = new THREE.Group();
  private visual = new THREE.Group();
  private body: RAPIER_NS.RigidBody | null = null;
  private ray: RAPIER_NS.Ray;
  private collider: RAPIER_NS.Collider | null = null;

  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  airborne = false;
  airTime = 0;
  lastAir = 0;

  private readonly radius = 0.35;
  private readonly halfHeight = 0.5;
  private groundNormal = new THREE.Vector3(0, 1, 0);
  private upQuat = new THREE.Quaternion();

  constructor(scene: THREE.Scene, private world: RAPIER_NS.World, private R: Rapier) {
    const jacket = new THREE.MeshStandardMaterial({ color: 0xff4d2e, roughness: 0.6 });
    const pants = new THREE.MeshStandardMaterial({ color: 0x1b2a3a, roughness: 0.8 });
    const boardMat = new THREE.MeshStandardMaterial({ color: 0x0d1b2a, roughness: 0.4 });
    const helmet = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });

    const legs = new THREE.Mesh(new THREE.CapsuleGeometry(0.22, 0.5, 4, 8), pants);
    legs.position.y = -0.35;
    const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.45, 4, 10), jacket);
    torso.position.y = 0.35;
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 10), helmet);
    head.position.y = 0.95;
    const board = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.05, 1.6), boardMat);
    board.position.y = -this.halfHeight - this.radius + 0.03;
    for (const m of [legs, torso, head, board]) {
      m.castShadow = true;
      this.visual.add(m);
    }
    this.mesh.add(this.visual);
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  }

  get active() {
    return this.body !== null;
  }

  get speed() {
    return this.velocity.length();
  }

  spawn(at: THREE.Vector3) {
    this.despawn();
    const R = this.R;
    this.body = this.world.createRigidBody(
      R.RigidBodyDesc.dynamic()
        .setTranslation(at.x, at.y, at.z)
        .lockRotations()
        .setCcdEnabled(true)
        .setLinearDamping(0.02),
    );
    this.collider = this.world.createCollider(
      R.ColliderDesc.capsule(this.halfHeight, this.radius)
        .setFriction(0.02)
        .setFrictionCombineRule(R.CoefficientCombineRule.Min)
        .setRestitution(0),
      this.body,
    );
    this.mesh.visible = true;
    this.airTime = 0;
    this.lastAir = 0;
    this.sync();
  }

  despawn() {
    if (this.body) this.world.removeRigidBody(this.body);
    this.body = null;
    this.collider = null;
    this.mesh.visible = false;
  }

  prePhysics() {
    // No input yet: step 2 adds steering, carving and jumping here.
    // Simple air drag so the test rider tops out at a believable speed.
    if (!this.body) return;
    const v = this.body.linvel();
    const sp = Math.hypot(v.x, v.y, v.z);
    if (sp < 0.01) return;
    const k = 0.0045 * sp; // quadratic drag
    this.body.applyImpulse({ x: -v.x * k * (1 / 60), y: -v.y * k * (1 / 60), z: -v.z * k * (1 / 60) }, true);
  }

  update(dt: number) {
    if (!this.body) return;
    this.sync();

    // Probe the ground under the rider to orient the board and detect air.
    const p = this.body.translation();
    this.ray.origin = { x: p.x, y: p.y, z: p.z };
    const hit = this.world.castRayAndGetNormal(this.ray, 4, true, undefined, undefined, this.collider ?? undefined);
    const footDist = this.halfHeight + this.radius;
    const onGround = !!hit && hit.timeOfImpact < footDist + 0.25;
    if (hit) this.groundNormal.set(hit.normal.x, hit.normal.y, hit.normal.z);
    if (!onGround) this.groundNormal.lerp(new THREE.Vector3(0, 1, 0), 1 - Math.exp(-dt * 2));

    if (onGround && this.airborne) this.lastAir = this.airTime;
    this.airborne = !onGround;
    this.airTime = this.airborne ? this.airTime + dt : 0;

    // Tilt the visual to the snow, and face the direction of travel.
    this.upQuat.setFromUnitVectors(new THREE.Vector3(0, 1, 0), this.groundNormal.clone().normalize());
    const yaw = Math.atan2(this.velocity.x, this.velocity.z);
    const face = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.speed > 0.5 ? yaw : 0);
    const target = this.upQuat.clone().multiply(face);
    this.visual.quaternion.slerp(target, 1 - Math.exp(-dt * 10));
  }

  private sync() {
    if (!this.body) return;
    const t = this.body.translation();
    const v = this.body.linvel();
    this.position.set(t.x, t.y, t.z);
    this.velocity.set(v.x, v.y, v.z);
    this.mesh.position.copy(this.position);
  }
}
