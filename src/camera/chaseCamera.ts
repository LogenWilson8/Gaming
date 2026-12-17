import * as THREE from 'three';
import type { Rider } from '../rider/rider';

/**
 * Third-person chase camera. Sits behind and above the rider along the
 * direction of travel, pulls back and widens its field of view with speed,
 * and eases off while the rider is in the air so jumps feel big.
 */
export class ChaseCamera {
  private dir = new THREE.Vector3(0, 0, 1);
  private look = new THREE.Vector3();
  private pos = new THREE.Vector3();
  private started = false;

  constructor(
    private camera: THREE.PerspectiveCamera,
    /** Height of the ground below a point, or null if none. */
    private groundAt: (p: THREE.Vector3) => number | null,
  ) {}

  reset() {
    this.started = false;
  }

  update(dt: number, rider: Rider) {
    const speed = rider.speed;
    const s01 = Math.min(1, speed / 28);
    const k = (rate: number) => 1 - Math.exp(-rate * dt);

    // Follow the direction of travel; at low speed follow the board instead.
    const flat = rider.velocity.clone().setY(0);
    const target = flat.lengthSq() > 9 ? flat.normalize() : rider.heading;
    this.dir.lerp(target, k(rider.grounded ? 3.2 : 1.2)).normalize();

    const dist = THREE.MathUtils.lerp(4.4, 6.4, s01);
    const height = THREE.MathUtils.lerp(1.65, 2.15, s01);
    const goal = rider.position.clone().addScaledVector(this.dir, -dist);
    goal.y += height;

    // Never dip into the snow (e.g. riding off a kicker towards a down-slope).
    const g = this.groundAt(goal);
    if (g !== null) goal.y = Math.max(goal.y, g + 1.1);

    const lookGoal = rider.position.clone().addScaledVector(this.dir, 4).add(new THREE.Vector3(0, 0.75, 0));

    if (!this.started) {
      this.pos.copy(goal);
      this.look.copy(lookGoal);
      this.started = true;
    } else {
      // Track sideways quickly but let height lag, which sells jumps and drops.
      const kx = k(7);
      const ky = k(rider.grounded ? 5 : 2.2);
      this.pos.x += (goal.x - this.pos.x) * kx;
      this.pos.z += (goal.z - this.pos.z) * kx;
      this.pos.y += (goal.y - this.pos.y) * ky;
      if (g !== null) this.pos.y = Math.max(this.pos.y, g + 0.8);
      this.look.lerp(lookGoal, k(10));
    }

    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);

    const fov = THREE.MathUtils.lerp(60, 74, s01 * s01);
    if (Math.abs(this.camera.fov - fov) > 0.05) {
      this.camera.fov += (fov - this.camera.fov) * k(3);
      this.camera.updateProjectionMatrix();
    }
  }

  get lookTarget() {
    return this.look;
  }
}
