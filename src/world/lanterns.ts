import * as THREE from 'three';
import { timberSkin } from './surfaces';

// Margins and jump shoulders only. Two static batches, no extra scene lights.
export function dressRun(frame: THREE.Object3D, length: number, width: number,
  ground: (x: number, z: number) => number,
  jumps: { x: number; z: number; half: number }[]) {
  const wood = 0x8a5a3c, teal = 0x35b8b4;
  const parts: { m: THREE.Matrix4; color: number }[] = [], bulbs: THREE.Matrix4[] = [];
  function part(x: number, y: number, z: number, w: number, h: number, d: number, color: number) {
    parts.push({ m: new THREE.Matrix4().makeScale(w, h, d).setPosition(x, y, z), color });
  }
  function lamp(x: number, z: number, side: number) {
    const y = ground(x, z), hook = x - side * 0.74;
    part(x, y + 1.22, z, 0.16, 2.7, 0.16, wood);
    part(x - side * 0.38, y + 2.35, z, 1.12, 0.14, 0.16, wood);
    part(x - side * 0.38, y + 2.46, z, 1.14, 0.09, 0.2, 0xe8ebf5);
    part(hook, y + 2.14, z, 0.055, 0.32, 0.055, wood);
    part(hook, y + 2, z, 0.5, 0.09, 0.5, wood);
    part(hook, y + 1.51, z, 0.41, 0.08, 0.41, wood);
    part(hook, y + 2.075, z, 0.52, 0.075, 0.52, 0xe8f0f5);
    for (const dx of [-0.175, 0.175]) for (const dz of [-0.175, 0.175])
      part(hook + dx, y + 1.76, z + dz, 0.034, 0.48, 0.034, 0x233742);
    part(x, y + 0.19, z, 0.21, 0.38, 0.21, 0x35444e);
    part(x, y + 2.33, z, 0.19, 0.19, 0.2, 0x344251);
    part(x, y + 2.35, z - 0.112, 0.065, 0.065, 0.033, 0xb3c2ca);
    part(x, y + 2.59, z, 0.208, 0.082, 0.22, 0xe8f0f5);
    bulbs.push(new THREE.Matrix4().makeTranslation(hook, y + 1.76, z));
  }
  for (const side of [-1, 1]) {
    for (let z = 20; z < length; z += 48) lamp(side * (width / 2 - 1.6), z, side);
    for (const j of jumps) {
      const x = j.x + side * (j.half + 0.55), y = ground(x, j.z);
      part(x, y + 1.75, j.z, 0.07, 3.6, 0.07, 0x194450);
      part(x + side * 0.34, y + 2.68, j.z, 0.66, 1.65, 0.05, teal);
      lamp(x + side * 3, j.z - 10, side);
    }
  }
  const posts = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshStandardMaterial({ map: timberSkin() }), parts.length);
  const lights = new THREE.InstancedMesh(new THREE.BoxGeometry(0.34, 0.43, 0.34),
    new THREE.MeshStandardMaterial({ color: 0xf4b860, emissive: 0xf4b860, emissiveIntensity: 1.55 }), bulbs.length);
  parts.forEach(({ m, color }, i) => { posts.setMatrixAt(i, m); posts.setColorAt(i, new THREE.Color(color)); });
  bulbs.forEach((m, i) => lights.setMatrixAt(i, m));
  frame.add(posts, lights);
}
