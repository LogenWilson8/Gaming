import * as THREE from 'three';
import type { Rider } from '../rider/rider';
import type { SnowSpray } from './snowTrail';

const at = new THREE.Vector3(), dir = new THREE.Vector3();

/** Snow thrown by one touchdown. Call it from `rider.onLand`: it reads that landing's style flags. */
export function landingSnow(
  rider: Pick<Rider, 'landBig' | 'landSketchy' | 'position' | 'groundNormal' | 'physicsAirVelocity' | 'across' | 'snowContact'>,
  spray: Pick<SnowSpray, 'emit'>,
  impact: number,
) {
  // A box, a rail or a rock has no snow to throw.
  if (!rider.snowContact) return;
  // contact still points to the takeoff until ridePhysics runs.
  at.copy(rider.position).addScaledVector(rider.groundNormal, -0.8);
  // Big air: a directional cloud behind the rider.
  if (rider.landBig && impact > 3) {
    const k = THREE.MathUtils.clamp(impact / 12, 0.25, 1);
    dir.copy(rider.physicsAirVelocity).setY(0);
    const moving = dir.lengthSq() > 0.01;
    dir.set(moving ? -dir.x : 0, 0.5, moving ? -dir.z : -1).normalize();
    spray.emit(Math.round(40 + 110 * k), at, dir, 3 + 5 * k, 0.9);
  }
  // Sketchy: skid spray to one side.
  if (rider.landSketchy) {
    dir.copy(rider.across).multiplyScalar(Math.random() < 0.5 ? 1 : -1);
    dir.y += 0.4;
    spray.emit(18, at, dir, 2.2, 0.6);
  }
  // Every touchdown: a ring of snow, bigger for harder landings.
  if (impact > 2) {
    const strength = THREE.MathUtils.smoothstep(impact, 2, 13);
    for (let i = 0; i < 8; i++) {
      const angle = i * Math.PI / 4;
      dir.set(Math.cos(angle), 0, Math.sin(angle)).projectOnPlane(rider.groundNormal);
      spray.emit(2 + Math.round(10 * strength), at, dir, 0.6 + 2.1 * strength, 0.78);
    }
  }
}

/** Continuous powder at the trailing end. Share the existing spray pool. */
export function tailSpray(rider: Rider, spray: Pick<SnowSpray, 'emit'>, dt: number) {
  const count = rider.tailDrag * Math.min(180, rider.speed * 12) * dt;
  if (count <= 0) return;
  dir.copy(rider.velocity).projectOnPlane(rider.groundNormal).normalize().negate();
  at.copy(rider.contact).addScaledVector(dir, 0.68);
  spray.emit(Math.floor(count + Math.random()), at, dir.addScaledVector(rider.groundNormal, 0.55), 2.4, 0.75);
}
