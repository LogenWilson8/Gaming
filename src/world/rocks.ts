import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { SolidKind } from '../rider/splat';
import { scenicHeight } from './cirque';
import { fbm, mulberry32, valueNoise } from './noise';

/**
 * Boulders and rock outcrops: lumpy, faceted granite with snow settled on
 * every upward-facing ledge (vertex colours: white on top, rock below, so the
 * triplanar rock texture shows on the sides). Partly buried so they grow out
 * of the slope. Instanced; the ones a rider can reach get convex colliders.
 */

function boulderGeometry(seed: number) {
  const g = new THREE.IcosahedronGeometry(1, 2);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  // Flattened, blocky shapes: a few big planes (fractures) plus noise.
  const rand = mulberry32(seed);
  const cuts = Array.from({ length: 5 }, () => {
    const n = new THREE.Vector3(rand() - 0.5, (rand() - 0.3) * 0.8, rand() - 0.5).normalize();
    return { n, d: 0.55 + rand() * 0.3 };
  });
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    let r = 1 + (valueNoise(v.x * 2.2 + seed, v.z * 2.2 + v.y * 1.7, seed) - 0.5) * 0.45 + (valueNoise(v.x * 6 + 3, v.y * 6 + v.z * 5, seed + 7) - 0.5) * 0.12;
    v.multiplyScalar(r);
    for (const c of cuts) {
      const k = v.dot(c.n);
      if (k > c.d) v.addScaledVector(c.n, (c.d - k) * 0.85);
    }
    v.y *= 0.62;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute;
  const col = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    const up = nrm.getY(i);
    const snow = THREE.MathUtils.smoothstep(up, 0.5, 0.75);
    // Granite: warm grey, darker in cracks.
    const l = 0.3 + valueNoise(p.getX(i) * 4, p.getZ(i) * 4 + p.getY(i) * 3, seed + 2) * 0.12;
    col[i * 3] = THREE.MathUtils.lerp(l * 1.02, 0.93, snow);
    col[i * 3 + 1] = THREE.MathUtils.lerp(l, 0.95, snow);
    col[i * 3 + 2] = THREE.MathUtils.lerp(l * 0.97, 1.0, snow);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.deleteAttribute('uv');
  return g;
}

export interface RockSpot {
  p: THREE.Vector3;
  /** Size in metres (longest radius). */
  size: number;
  /** Ground normal, so the rock sits into the slope. */
  n: THREE.Vector3;
  collide: boolean;
}

export function buildRocks(
  spots: RockSpot[],
  world: RAPIER_NS.World,
  R: typeof RAPIER_NS,
  solids: Map<number, SolidKind>,
): { group: THREE.Group; material: THREE.MeshStandardMaterial } {
  const kinds = [11, 23, 37, 41, 59].map(boulderGeometry);
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88, flatShading: false });
  const group = new THREE.Group();
  const rand = mulberry32(808);
  // Solid (near) rocks cast shadows; far scenery rocks don't (and are culled as their own batch).
  const byKind: THREE.Matrix4[][] = kinds.map(() => []);
  const byKindFar: THREE.Matrix4[][] = kinds.map(() => []);
  const q = new THREE.Quaternion();
  const qy = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const m = new THREE.Matrix4();
  const up = new THREE.Vector3(0, 1, 0);
  for (const spot of spots) {
    const k = Math.floor(rand() * kinds.length);
    // Lean the rock a little with the slope, spin it, and bury its base.
    q.setFromUnitVectors(up, up.clone().lerp(spot.n, 0.5).normalize());
    qy.setFromAxisAngle(up, rand() * Math.PI * 2);
    q.multiply(qy);
    const sz = spot.size;
    s.set(sz * (0.8 + rand() * 0.5), sz * (0.7 + rand() * 0.6), sz * (0.8 + rand() * 0.5));
    const pos = spot.p.clone().addScaledVector(spot.n, -sz * 0.25);
    // Scatter uses the historical height field and random order. Only seat
    // the cosmetic outcrops beyond the skyline on the drawn mountain.
    if (!spot.collide) pos.y += scenicHeight(spot.p.x, spot.p.z, spot.p.y) - spot.p.y;
    m.compose(pos, q, s);
    (spot.collide ? byKind : byKindFar)[k].push(m.clone());
    if (spot.collide) {
      const g = kinds[k];
      const p = g.getAttribute('position') as THREE.BufferAttribute;
      // Hull from every 4th vertex (plenty for a convex boulder), in world space.
      const pts: number[] = [];
      const v = new THREE.Vector3();
      for (let i = 0; i < p.count; i += 4) {
        v.fromBufferAttribute(p, i).applyMatrix4(m);
        pts.push(v.x, v.y, v.z);
      }
      const desc = R.ColliderDesc.convexHull(new Float32Array(pts));
      if (desc) solids.set(world.createCollider(desc.setFriction(0.3)).handle, 'rock');
    }
  }
  for (const [lists, shadow] of [[byKind, true], [byKindFar, false]] as const) kinds.forEach((geo, i) => {
    if (!lists[i].length) return;
    const mesh = new THREE.InstancedMesh(geo, material, lists[i].length);
    lists[i].forEach((mm, j) => mesh.setMatrixAt(j, mm));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    group.add(mesh);
  });
  return { group, material };
}

/** Clustered outcrops: a few big rocks with smaller ones scattered round them. */
export function scatterOutcrops(
  count: number,
  seed: number,
  pick: (rand: () => number) => { p: THREE.Vector3; n: THREE.Vector3; collide: boolean; scale: number } | null,
  ground: (x: number, z: number) => number,
): RockSpot[] {
  const rand = mulberry32(seed);
  const spots: RockSpot[] = [];
  let guard = 0;
  while (spots.length < count && guard++ < count * 20) {
    const c = pick(rand);
    if (!c) continue;
    if (fbm(c.p.x * 0.01, c.p.z * 0.01, 2, seed) < 0.4) continue;
    const big = (1.2 + rand() * 2.2) * c.scale;
    spots.push({ p: c.p, n: c.n, size: big, collide: c.collide });
    const extra = Math.floor(rand() * 4);
    for (let i = 0; i < extra; i++) {
      const a = rand() * Math.PI * 2, r = big * (1 + rand() * 1.6);
      const p = c.p.clone().add(new THREE.Vector3(Math.cos(a) * r, 0, Math.sin(a) * r));
      p.y = ground(p.x, p.z);
      spots.push({ p, n: c.n, size: big * (0.25 + rand() * 0.4), collide: c.collide });
    }
  }
  return spots;
}
