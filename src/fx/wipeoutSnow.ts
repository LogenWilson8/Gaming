import * as THREE from 'three';
import { WIPEOUT as W } from '../rider/wipeout';
import type { SnowSpray } from './snowTrail';

/** Powder on shell breakout and board slap. */
export class WipeoutSnow {
  private readonly point = new THREE.Vector3();
  private readonly direction = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly forward = new THREE.Vector3();
  private readonly drift = new THREE.Vector3();

  constructor(private spray: SnowSpray, private mobile: boolean) {}

  private basis(n: THREE.Vector3) {
    this.side.set(n.y, -n.x, 0).normalize();
    this.forward.crossVectors(this.side, n);
  }

  /** A body or a pair of hands ploughing: powder peels out to the sides and falls behind. */
  wake(count: number, at: THREE.Vector3, n: THREE.Vector3, across: THREE.Vector3, velocity: THREE.Vector3, hands: boolean) {
    this.forward.crossVectors(across, n);
    this.drift.copy(velocity).multiplyScalar(0.45);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      this.point.copy(at).addScaledVector(across, side * 0.26).addScaledVector(this.forward, hands ? 0.6 : 0.35);
      this.direction.copy(across).multiplyScalar(side).addScaledVector(this.forward, -0.35).addScaledVector(n, 0.45).normalize();
      this.spray.emit((count + i) >> 1, this.point, this.direction, 1.4 + velocity.length() * 0.16, 0.4, this.drift);
    }
  }

  /** Both palms hit the snow: two short jets thrown ahead and out. */
  hands(at: THREE.Vector3, n: THREE.Vector3, across: THREE.Vector3, velocity: THREE.Vector3) {
    this.forward.crossVectors(across, n);
    this.drift.copy(velocity).multiplyScalar(0.7);
    for (let i = 0; i < 2; i++) {
      const side = i ? 1 : -1;
      this.point.copy(at).addScaledVector(across, side * 0.26).addScaledVector(this.forward, 0.75);
      this.direction.copy(this.forward).addScaledVector(across, side * 0.6).addScaledVector(n, 0.3).normalize();
      this.spray.emit(this.mobile ? 7 : 14, this.point, this.direction, 2.4, 0.3, this.drift);
    }
  }

  /** lip: off a kicker, the whole shell goes at once and the powder falls behind the rider. */
  burst(at: THREE.Vector3, n: THREE.Vector3, slap: boolean, velocity: THREE.Vector3, lip = false) {
    this.drift.copy(velocity).multiplyScalar(lip ? W.lipCarry : W.powderCarry);
    this.basis(n);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      this.direction.copy(this.side).multiplyScalar(Math.cos(a)).addScaledVector(this.forward, Math.sin(a));
      this.point.copy(at).addScaledVector(this.direction, slap ? 0.24 : 0.52);
      this.direction.addScaledVector(n, slap ? 0.05 : 0.45);
      this.spray.emit(this.mobile ? 3 : 6, this.point, this.direction, slap ? W.slapSpeed : W.burstSpeed, slap ? 0.38 : 0.18, this.drift);
      if (!lip) continue;
      // A second ring at the height the ball's middle was.
      this.point.addScaledVector(this.direction, 0.4).addScaledVector(n, W.radius * 0.9);
      this.spray.emit(this.mobile ? 3 : 6, this.point, this.direction, W.burstSpeed, 0.45, this.drift);
    }
  }
}
