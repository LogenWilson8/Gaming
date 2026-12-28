import * as THREE from 'three';
import type { Rider } from '../rider/rider';
import { CLOSE_TRICK as C } from '../config/tuning';
import type { KickerInfo } from './chaseCamera';

/** One arc per flight. A helmet strike can start it independently or
 * tighten the existing shot. This observer never moves or scores the rider. */
export class LipShot {
  private ramp: KickerInfo | null = null;
  private readonly along = new THREE.Vector3();
  private readonly delta = new THREE.Vector3();
  private readonly up = new THREE.Vector3();
  private readonly side = new THREE.Vector3();
  private age = -1;
  private hold = 0;
  private strikeAt = -1;
  weight = 0;
  sign = 1;
  get impact() { return this.strikeAt >= 0; }
  get active() { return this.age >= 0; }
  get punch() { return this.impact ? THREE.MathUtils.smoothstep(this.age - this.strikeAt, 0, 0.16) : 0; }
  get scale() { return 1 - 0.75 * this.weight; }

  reset() {
    this.ramp = null;
    this.age = this.strikeAt = -1;
    this.weight = 0;
  }

  pop(r: Rider, ramps: readonly KickerInfo[]) {
    this.reset();
    if (r.state !== 'ride' || !r.snowContact) return;
    for (let i = 0; i < ramps.length; i++) {
      const k = ramps[i], dir = this.along.subVectors(k.lip, k.start).setY(0).normalize();
      const d = this.delta.subVectors(r.physicsPosition, k.start);
      // The Alpine takeoff is ten metres long. The first few metres
      // of transition are still a valid approach to its upper face.
      if (d.dot(dir) < -18 || d.subVectors(r.physicsPosition, k.lip).dot(dir) > 0) continue;
      if (r.velocity.dot(dir) < 8 || Math.abs(d.x * dir.z - d.z * dir.x) > k.halfWidth + 1) continue;
      this.ramp = k;
      break;
    }
  }

  /** Called once, from swept contact with the rendered helmet. */
  strike(side: number) {
    if (this.impact) return;
    if (!this.active) {
      this.sign = side;
      this.age = 0;
      this.hold = 0.44;
    }
    this.strikeAt = this.age;
    this.hold = Math.max(this.hold, this.age + 0.38);
    this.ramp = null;
  }

  step(r: Rider, gap: number) {
    const k = this.ramp;
    if (!k || this.active) return;
    if (r.grounded || !r.readFlight(this.up, this.side)) return this.reset();
    const d = this.delta.subVectors(r.physicsPosition, k.lip).addScaledVector(this.up, C.head);
    const across = d.x * this.along.z - d.z * this.along.x;
    const along = d.dot(this.along);
    if (along > 1.55) { this.ramp = null; return; }
    if (Math.abs(across) > k.halfWidth + C.headRadius || this.up.y > -0.27 ||
        r.flipRate < 2 || r.physicsAirVelocity.dot(this.along) < 7.5 || gap > C.cameraGap) return;
    // Require both actual surface proximity AND a helmet over the ramp
    // or within reach of its edge, not simply close to the run-in.
    const lipGap = Math.hypot(along, d.y) - C.headRadius;
    if (lipGap > 1.85 && (along > 0 || d.subVectors(k.start, k.lip).dot(this.along) > along)) return;
    this.age = 0;
    this.hold = 0.58;
    this.sign = across > 0 ? -1 : 1;
  }

  /** Wall time, separate from the 60 Hz clock, with no extra physics steps. */
  update(dt: number) {
    if (!this.active) return;
    this.age += dt;
    if (this.age >= this.hold + 0.48) return this.reset();
    const smooth = THREE.MathUtils.smoothstep;
    this.weight = smooth(this.age, 0, this.strikeAt === 0 ? 0.14 : 0.17)
      * (1 - smooth(this.age, this.hold, this.hold + 0.48));
  }
}
