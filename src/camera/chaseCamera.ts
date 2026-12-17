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
  private roll = 0;
  private cine = 0;
  private cineSide = 0;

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
    // Slow to swing round: the camera trails your line rather than snapping to it.
    this.dir.lerp(target, k(rider.state === 'ride' ? 2.0 : 0.8)).normalize();

    const dist = THREE.MathUtils.lerp(3.7, 5.4, s01);
    const height = THREE.MathUtils.lerp(1.45, 1.85, s01);
    const pos = rider.renderPosition;
    const goal = pos.clone().addScaledVector(this.dir, -dist);
    goal.y += height;

    // Big air: swing round to a low three-quarter side angle so you can see
    // the rider's rotation and the landing coming up.
    const bigAir = rider.state === 'air' && rider.airTime > 0.2 && rider.airTimeLeft > 0.45;
    this.cine += ((bigAir ? 1 : 0) - this.cine) * k(bigAir ? 2.2 : 3.5);
    if (this.cine > 0.001) {
      const right = new THREE.Vector3(-this.dir.z, 0, this.dir.x);
      if (!bigAir || this.cineSide === 0) {
        // Stay on whichever side the camera already is to avoid a big swing.
        this.cineSide = Math.sign(this.pos.clone().sub(pos).dot(right)) || 1;
      }
      const side = pos.clone().addScaledVector(right, this.cineSide * 4.6).addScaledVector(this.dir, 1.2);
      side.y = pos.y + 0.6;
      goal.lerp(side, this.cine);
    }
    if (!bigAir && this.cine < 0.05) this.cineSide = 0;

    // Never dip into the snow (e.g. riding off a kicker towards a down-slope).
    const g = this.groundAt(goal);
    if (g !== null) goal.y = Math.max(goal.y, g + 1.1);

    const lookGoal = pos.clone().addScaledVector(this.dir, 4 * (1 - this.cine)).add(new THREE.Vector3(0, 0.75 - this.cine * 0.6, 0));

    if (!this.started) {
      this.pos.copy(goal);
      this.look.copy(lookGoal);
      this.started = true;
    } else {
      // Track sideways quickly but let height lag, which sells jumps and drops.
      const kx = k(this.cine > 0.05 ? 3.2 : 5);
      const ky = k(rider.state === 'ride' ? 4 : this.cine > 0.3 ? 3 : 1.8);
      this.pos.x += (goal.x - this.pos.x) * kx;
      this.pos.z += (goal.z - this.pos.z) * kx;
      this.pos.y += (goal.y - this.pos.y) * ky;
      if (g !== null) this.pos.y = Math.max(this.pos.y, g + 0.8);
      this.look.lerp(lookGoal, k(7));
    }

    this.camera.position.copy(this.pos);
    this.camera.lookAt(this.look);
    // Slight bank with the carve, like a follow-cam rider leaning with you.
    this.roll += (-rider.edge * 0.06 - this.roll) * k(4);
    this.camera.rotateZ(this.roll);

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
