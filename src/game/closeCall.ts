import type * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { SLOWMO_CONFIG as C } from '../config/tuning';

export interface CloseCallProp {
  center: THREE.Vector3;
  halfHeight: number;
  coreRadius: number;
  outerRadius: number;
  collider: RAPIER.Collider;
}

/** Upright capsule markers. Distances include the rider capsule when screening the core. */
const RIDER_RADIUS = 0.35, RIDER_HALF = 0.5;
const safeRadius = (p: CloseCallProp) => p.coreRadius + RIDER_RADIUS + 0.12;

export class CloseCalls {
  private readonly scored: Uint8Array;
  private readonly inside: Uint8Array;
  private shot = -1;
  private hold = -1;
  private cooldown = 0;
  private shotAge = 0;
  scale = 1;
  private strength = 0;
  private blend = 0;
  constructor(readonly props: readonly CloseCallProp[]) {
    this.scored = new Uint8Array(props.length);
    this.inside = new Uint8Array(props.length);
  }
  get focus() { return this.shot < 0 ? null : this.props[this.shot].center; }
  get weight() { return this.strength; }

  reset() {
    this.scored.fill(0);
    this.cancel();
    this.cooldown = 0;
  }
  cancel() {
    this.inside.fill(0);
    this.shot = -1; this.hold = -1;
    this.scale = 1; this.strength = 0; this.blend = 0;
    this.cooldown = C.cooldown;
  }

  /** Fixed-step trajectory screen and actual closest-point scoring. No sensors/raycast interference. */
  step(pos: THREE.Vector3, v: THREE.Vector3, airborne: boolean, cinematic: boolean): number {
    if (!airborne) {
      this.inside.fill(0);
      if (this.shot >= 0 && this.hold < 0) this.hold = C.leadOut;
      return 0;
    }
    let points = 0;
    const speed2 = v.x * v.x + v.z * v.z;
    let bestTime = Infinity;
    let next = -1;
    for (let i = 0; i < this.props.length; i++) {
      const p = this.props[i];
      const dx = p.center.x - pos.x, dz = p.center.z - pos.z;
      const h2 = dx * dx + dz * dz;
      if (h2 > 10000) continue;
      const safe = safeRadius(p);
      const vertical = Math.max(0, Math.abs(pos.y - p.center.y) - p.halfHeight - RIDER_HALF);
      const dist2 = h2 + vertical * vertical;
      const toward = dx * v.x + dz * v.z;
      if (!this.scored[i] && dist2 < p.outerRadius ** 2 && h2 > safe * safe && toward > 0) this.inside[i] = 1;
      if (h2 <= safe * safe) this.inside[i] = 0;
      if (toward <= 0 && this.inside[i]) {
        this.inside[i] = 0;
        if (!this.scored[i] && dist2 < p.outerRadius ** 2 && h2 > safe * safe) {
          this.scored[i] = 1;
          points += C.bonus;
        }
      }
      if (i === this.shot && this.hold < 0 && (toward <= 0 || h2 <= safe * safe)) this.hold = C.leadOut;
      if (!cinematic || this.shot >= 0 || this.cooldown > 0 || this.scored[i] || speed2 < 9) continue;
      const t = toward / speed2;
      if (t < 0.10 || t > C.leadIn || t >= bestTime) continue;
      const px = dx - v.x * t, pz = dz - v.z * t;
      const near2 = px * px + pz * pz;
      const y = pos.y + v.y * t - 4.905 * t * t;
      const dy = Math.max(0, Math.abs(y - p.center.y) - p.halfHeight - RIDER_HALF);
      if (near2 <= safe * safe || near2 + dy * dy >= p.outerRadius ** 2) continue;
      bestTime = t; next = i;
    }
    if (next >= 0) { this.shot = next; this.hold = -1; this.shotAge = 0; }
    return points;
  }

  /** Real-time easing and cooldown. Scale snaps exactly to 1 after recovery. */
  update(realDt: number) {
    this.cooldown = Math.max(0, this.cooldown - realDt);
    if (this.shot >= 0 && this.hold < 0 && (this.shotAge += realDt) > 2.8) this.hold = C.leadOut;
    if (this.hold >= 0) this.hold = Math.max(0, this.hold - realDt);
    const slow = this.shot >= 0 && this.hold !== 0;
    this.blend = slow ? Math.min(1, this.blend + realDt / C.easeIn) : Math.max(0, this.blend - realDt / C.easeOut);
    this.strength = this.blend * this.blend * (3 - 2 * this.blend);
    this.scale = this.blend === 1 ? C.scale : 1 - (1 - C.scale) * this.strength;
    if (!slow && this.scale === 1 && this.shot >= 0) {
      this.shot = -1; this.hold = -1; this.cooldown = C.cooldown;
    }
  }
}
