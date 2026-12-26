import * as THREE from 'three';
import type { Rider } from '../rider/rider';
import type { KickerInfo } from './chaseCamera';
import { CLOSE_TRICK as C } from '../config/tuning';

/** A real pop arms just one lip. Fixed-step observation only. No steering,
 * time scale, pose or collision writes, even if the player misses the shot. */
export class LipShot {
  private ramp: KickerInfo | null = null;
  private readonly along = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private readonly delta = new THREE.Vector3();
  private age = -1;
  private passed = false;
  private close = false;
  weight = 0;
  sign = 1;
  get cleared() { return this.close && this.passed; }

  reset() {
    this.ramp = null;
    this.age = -1;
    this.passed = this.close = false;
    this.weight = 0;
  }

  pop(r: Rider, kickers: readonly KickerInfo[]) {
    this.reset();
    if (!r.snowContact || r.state !== 'ride') return;
    for (let i = 0; i < kickers.length; i++) {
      const k = kickers[i];
      const dir = this.along.subVectors(k.lip, k.start).setY(0).normalize();
      const d = this.delta.subVectors(r.physicsPosition, k.start);
      const ahead = -d.dot(dir);
      if (ahead < 0 || ahead > 9 || r.velocity.dot(dir) < 12) continue;
      if (Math.abs(d.x * dir.z - d.z * dir.x) > k.halfWidth) continue;
      this.ramp = k;
      return;
    }
  }

  step(r: Rider, dt: number) {
    const k = this.ramp;
    if (!k) return;
    if (!r.readFlight(this.up, this.side) || r.grabbing || r.grounded) return this.reset();
    const dir = this.along, d = this.delta.subVectors(r.physicsPosition, k.lip);
    if (d.dot(dir) > 1) this.passed = true;
    d.addScaledVector(this.up, C.head);
    const across = d.x * dir.z - d.z * dir.x;
    const z = d.dot(dir);
    if (!this.passed && Math.abs(across) + C.headRadius > k.halfWidth) return this.reset();
    if (this.up.y < -0.45 && Math.abs(z) < 1.25 && Math.abs(across) + C.headRadius <= k.halfWidth) {
      // Distance to the finite top edge, including the helmet radius.
      const gap = Math.hypot(z, d.y) - C.headRadius;
      if (gap < 0.05 || (Math.abs(z) < 0.2 && d.y < C.headRadius)) return this.reset();
      if (d.y > C.headRadius && gap < 0.88 && r.physicsAirVelocity.dot(dir) >= 10) {
        this.close = true;
        if (this.age < 0) {
          this.age = 0;
          this.sign = across > 0 ? -1 : 1;
        }
      }
    }
    if (this.age < 0) return;
    this.age += dt;
    const smooth = THREE.MathUtils.smoothstep;
    this.weight = smooth(this.age, 0, 0.145) * (1 - smooth(this.age, 0.18, 0.43))
      * smooth(r.airTimeLeft, 0.05, 0.21);
  }
}
