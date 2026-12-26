import * as THREE from 'three';
import type { World } from '@dimforge/rapier3d-compat';

// Both trails bake their static snow trimeshes in world coordinates. Index
// triangle offsets once so airborne frames need no Rapier hit objects.
// `loose` is how far the drawn snow stands above that ground.
export function contactShadow(world: World, trimesh: number, loose: (p: THREE.Vector3) => number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const ctx = canvas.getContext('2d')!;
  const fade = ctx.createRadialGradient(48, 48, 0, 48, 48, 48);
  fade.addColorStop(0, '#fff');
  fade.addColorStop(0.45, '#ffffff99');
  fade.addColorStop(1, '#ffffff00');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, 96, 96);
  const material = new THREE.MeshBasicMaterial({
    color: 0x263660, map: new THREE.CanvasTexture(canvas), transparent: true,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(), material);
  mesh.name = 'Air contact shadow';
  mesh.visible = false;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const ray = new THREE.Ray(), hit = new THREE.Vector3(), normal = new THREE.Vector3();
  const axis = new THREE.Vector3(0, 0, 1);
  const cells = new Map<number, number[]>();
  const surfaces: { vertices: Float32Array; indices: Uint32Array }[] = [];
  function triangle(id: number, i: number) {
    const { vertices, indices } = surfaces[id];
    a.fromArray(vertices, 3 * indices[i]);
    b.fromArray(vertices, 3 * indices[i + 1]);
    c.fromArray(vertices, 3 * indices[i + 2]);
  }
  world.forEachCollider(col => {
    if (col.shapeType() !== trimesh || col.parent()?.isFixed()) return; // skip vertical forest hulls
    const indices = col.indices()!;
    const id = surfaces.push({ vertices: col.vertices(), indices }) - 1;
    for (let i = 0; i < indices.length; i += 3) {
      triangle(id, i);
      for (let x = Math.floor(Math.min(a.x,b.x,c.x)/4); x <= Math.floor(Math.max(a.x,b.x,c.x)/4); x++) {
        for (let z = Math.floor(Math.min(a.z,b.z,c.z)/4); z <= Math.floor(Math.max(a.z,b.z,c.z)/4); z++) {
          const key = x + 65536 * z;
          let bucket = cells.get(key);
          if (!bucket) cells.set(key, bucket = []);
          bucket.push(id, i);
        }
      }
    }
  });
  ray.direction.set(0, -1, 0);
  function update(p: THREE.Vector3, airborne: boolean) {
    mesh.visible = false;
    if (!airborne) return;
    const bucket = cells.get(Math.floor(p.x / 4) + 65536 * Math.floor(p.z / 4));
    if (!bucket) return;
    ray.origin.copy(p);
    let y = -Infinity;
    for (let j = 0; j < bucket.length; j += 2) {
      triangle(bucket[j], bucket[j + 1]);
      if (!ray.intersectTriangle(a, b, c, false, hit) || hit.y <= y) continue;
      THREE.Triangle.getNormal(a, b, c, normal);
      if (normal.y < 0) normal.negate();
      y = hit.y;
    }
    if (!Number.isFinite(y) || normal.y < 0.25) return;
    const h = Math.max(0, p.y - y - 0.85);
    const k = h / (h + 4);
    mesh.position.set(p.x, y, p.z);
    mesh.position.y += loose(mesh.position) + 0.025;
    mesh.quaternion.setFromUnitVectors(axis, normal);
    mesh.scale.setScalar(1.85 + 2.8 * k);
    material.opacity = (0.42 - 0.31 * k) * THREE.MathUtils.smoothstep(h, 0, 0.35);
    mesh.visible = material.opacity > 0;
  }
  return { mesh, update };
}
