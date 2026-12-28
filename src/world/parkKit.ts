import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { padSkin, timberSkin } from './surfaces';

const navy = 0x16354b, steel = 0x9daeba, snow = 0xe1e3e4, teal = 0x168a9b;
const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.53, metalness: 0.17 });

/** Join fixed fittings at build time. One material and draw per assembly,
 * with metre-space dimensions so hardware does not stretch with the post. */
class Parts {
  list: THREE.BufferGeometry[] = [];
  add(shape: THREE.BufferGeometry, color: number, x: number, y: number, z: number) {
    const g = shape.index ? shape.toNonIndexed() : shape;
    const count = g.getAttribute('position').count;
    const rgb = new Float32Array(count * 3), c = new THREE.Color(color);
    for (let i = 0; i < count; i++) c.toArray(rgb, i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(rgb, 3));
    this.list.push(g.translate(x, y, z));
  }
  ring(y: number, r: number, h: number, color: number, bottom = r) {
    this.add(new THREE.CylinderGeometry(r, bottom, h, 12), color, 0, y, 0);
  }
  drift(y: number, r: number, h: number, slope = 0) {
    const g = new THREE.SphereGeometry(1, 10, 5, 0, Math.PI * 2, 0, Math.PI * 0.63);
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; ++i) {
      const x = p.getX(i), z = p.getZ(i);
      p.setXYZ(i, r * x, h * (p.getY(i) + 0.15 * Math.sin(4 * x + 3 * z)) - slope * r * z, z * r * 0.9);
    }
    g.computeVertexNormals();
    this.add(g, snow, 0, y, 0);
  }
  build() { return mergeGeometries(this.list)!; }
}

/** Thin boundary wands and larger crash pads share a banded fabric skin. */
export function trailPosts(n: number, height: number, radius: number, slope: number) {
  const large = height > 3;
  const body = new THREE.CylinderGeometry(radius, radius, height, large ? 16 : 8, 1, true);
  const mesh = new THREE.InstancedMesh(body.translate(0, height / 2, 0),
    new THREE.MeshStandardMaterial({ map: padSkin(large ? 0x205071 : 0x138b99, 0xe6f1f6), roughness: 0.65 }), n);
  mesh.receiveShadow = true;
  const parts = new Parts();
  parts.drift(0, radius * (large ? 2.55 : 3.45), large ? 0.29 : 0.13, slope);
  if (large) {
    parts.ring(0.3, 0.296, 0.11, navy, 0.32);
    for (const y of [1.05, 3.47, 5.67, 6.66]) {
      parts.ring(y, 0.282, 0.082, 0x0d2438);
      parts.add(new THREE.BoxGeometry(0.105, 0.074, 0.037), steel, 0, y, -0.28);
      parts.add(new THREE.BoxGeometry(0.057, 0.04, 0.013), navy, 0, y, -0.301);
    }
    parts.ring(height - 0.096, 0.244, 0.11, steel, 0.293);
    parts.ring(height - 0.018, 0.306, 0.078, navy);
    for (let i = 0; i < 6; i++) {
      const a = Math.PI * i / 3;
      parts.add(new THREE.CylinderGeometry(0.015, 0.015, 0.32, 5), navy, 0.226 * Math.cos(a), height + 0.15, 0.226 * Math.sin(a));
    }
    parts.ring(height + 0.31, 0.258, 0.061, navy, 0.305);
    parts.drift(height + 0.34, 0.316, 0.109);
  } else {
    parts.ring(0.21, 0.072, 0.16, navy, 0.088);
    parts.ring(height - 0.04, 0.072, 0.09, navy);
    parts.drift(height, 0.086, 0.051);
  }
  const fittings = new THREE.InstancedMesh(parts.build(), metal, n);
  fittings.instanceMatrix = mesh.instanceMatrix;
  fittings.receiveShadow = true;
  mesh.add(fittings);
  return mesh;
}

export function beacon() {
  // Prismatic amber lens inside a guard cage.
  const g = new THREE.CylinderGeometry(0.205, 0.22, 0.32, 18, 8);
  const p = g.getAttribute('position');
  for (let i = 0; i < p.count; i++) {
    const k = Math.round((p.getY(i) + 0.16) / 0.04) % 2 ? 1.045 : 1;
    p.setXYZ(i, p.getX(i) * k, p.getY(i), p.getZ(i) * k);
  }
  g.computeVertexNormals();
  return g;
}

export function railTube(length: number, r: number, sides: number) {
  const tube = new THREE.CylinderGeometry(r, r, length, sides, 1, true).rotateX(Math.PI / 2);
  const parts = [tube.toNonIndexed()];
  for (const sign of [-1, 1]) {
    const cap = new THREE.SphereGeometry(r, sides, 4, 0, Math.PI * 2, 0, Math.PI / 2);
    cap.rotateX(sign * Math.PI / 2).translate(0, 0, sign * length / 2);
    parts.push(cap.toNonIndexed());
  }
  return mergeGeometries(parts)!;
}

export function railSupport(h: number) {
  const kit = new Parts();
  kit.ring(h / 2, 0.045, h, 0x3c4e60, 0.06);
  kit.ring(h - 0.09, 0.071, 0.055, steel, 0.051);
  kit.ring(0.08, 0.077, 0.095, teal, 0.084);
  // Welded braces and the two ends of a through-bolt in the same draw.
  for (const side of [-1, 1]) {
    kit.add(new THREE.BoxGeometry(.034, .168, .071).rotateZ(side * .41), 0x45616a, side * .074, .122, 0);
    kit.add(new THREE.CylinderGeometry(.024, .024, .021, 6).rotateZ(Math.PI / 2), navy, side * .064, h - .09, 0);
  }
  kit.add(new THREE.BoxGeometry(0.24, 0.034, 0.24), navy, 0, 0.028, 0);
  kit.drift(0, 0.203, 0.079);
  return new THREE.Mesh(kit.build(), metal);
}

export function signSupport() {
  const kit = new Parts();
  kit.add(new THREE.BoxGeometry(0.16, 2.4, 0.09), 0xad805e, 0, 1.2, 0);
  kit.add(new THREE.BoxGeometry(6.06, 1.09, 0.12), 0x80533a, 0, 2.3, 0.02);
  kit.add(new THREE.BoxGeometry(6.12, 0.058, 0.167), snow, 0, 2.86, 0.018);
  for (const x of [-2.1, -0.34, 1.76]) kit.add(new THREE.SphereGeometry(1, 9, 5).scale(0.83, 0.062, 0.1), snow, x, 2.89, 0.013);
  for (const y of [0.23, 1.64]) kit.add(new THREE.BoxGeometry(0.198, 0.085, 0.197), navy, 0, y, 0);
  for (const side of [-1, 1]) {
    kit.add(new THREE.BoxGeometry(1.21, .106, .077).rotateZ(side * .49), 0x926543, side * .57, 1.53, .015);
    kit.add(new THREE.BoxGeometry(.093, 1.08, .16), navy, side * 2.98, 2.3, .015);
    for (const y of [1.87, 2.73]) {
      kit.add(new THREE.CylinderGeometry(.032, .032, .023, 6).rotateX(Math.PI / 2), steel, side * 2.98, y, -.069);
    }
  }
  kit.drift(0, 0.43, 0.21);
  return new THREE.Mesh(kit.build(), new THREE.MeshStandardMaterial({ map: timberSkin(), vertexColors: true, roughness: 0.82 }));
}
