import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { SolidKind } from '../rider/splat';

export const TRUNK = { radius: 0.23, bottom: -0.6, top: 6.5, sides: 8 };

/** The first two rings of a full spruce are its trunk. Copy that exact wood
 * into one indexed surface per forest. Rapier can prune whole subtrees of
 * its spatial index, instead of processing thousands of shapes every tick.
 * A fixed body keeps these out of the existing close-trick target list. */
export function addForestContact(world: RAPIER.World, R: typeof RAPIER, solids: Map<number, SolidKind>, ...forests: THREE.Group[]) {
  const body = world.createRigidBody(R.RigidBodyDesc.fixed());
  const p = new THREE.Vector3(), m = new THREE.Matrix4();
  const sides = TRUNK.sides;
  for (const forest of forests) {
    let count = 0;
    for (const mesh of forest.children) if (mesh instanceof THREE.InstancedMesh && mesh.userData.forest) count += mesh.count;
    const vertices = new Float32Array(count * sides * 6), indices = new Uint32Array(count * sides * 6);
    let offset = 0;
    for (const mesh of forest.children) {
      if (!(mesh instanceof THREE.InstancedMesh) || !mesh.userData.forest) continue;
      const trunk = mesh.userData.trunk as THREE.BufferGeometry;
      const pos = trunk.getAttribute('position'), idx = trunk.getIndex()!;
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, m);
        for (let j = 0; j < sides * 2; j++) p.fromBufferAttribute(pos, j).applyMatrix4(m).toArray(vertices, (offset + j) * 3);
        for (let j = 0; j < sides * 6; j++) indices[offset * 3 + j] = offset + idx.getX(j);
        offset += sides * 2;
      }
    }
    const desc = R.ColliderDesc.trimesh(vertices, indices).setFriction(0.5).setDensity(0);
    solids.set(world.createCollider(desc, body).handle, 'tree');
  }
}
