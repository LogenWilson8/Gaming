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

  burst(at: THREE.Vector3, n: THREE.Vector3, slap: boolean, velocity: THREE.Vector3) {
    this.drift.copy(velocity).multiplyScalar(W.powderCarry);
    this.basis(n);
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      this.direction.copy(this.side).multiplyScalar(Math.cos(a)).addScaledVector(this.forward, Math.sin(a));
      this.point.copy(at).addScaledVector(this.direction, slap ? 0.24 : 0.52);
      this.direction.addScaledVector(n, slap ? 0.05 : 0.45);
      this.spray.emit(this.mobile ? 3 : 6, this.point, this.direction, slap ? W.slapSpeed : W.burstSpeed, slap ? 0.38 : 0.18, this.drift);
    }
  }
}
