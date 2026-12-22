import * as THREE from 'three';
import { WIPEOUT as W } from '../rider/wipeout';

const smooth = THREE.MathUtils.smoothstep;
const up = new THREE.Vector3(0, 1, 0);
const pieces = 12;

// Broad pressure marks and fine wind-packed grain, baked once in object space.
// Sample by direction so duplicate vertices along triangle edges stay joined.
function packedSnow() {
  const geo = new THREE.IcosahedronGeometry(1, 8);
  const p = geo.getAttribute('position');
  const normals = geo.getAttribute('normal');
  const direction = new THREE.Vector3();
  const colors = new THREE.BufferAttribute(new Float32Array(p.count * 3), 3);
  const tint = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const fold = Math.sin(5 * x + 2 * z) * Math.cos(4 * y - z);
    const band = 13 * y + 3 * Math.sin(4 * z) + 5 * x;
    const ridge = Math.sin(band);
    const grain = Math.sin(39 * x + 7 * y) * Math.cos(37 * z - 18 * y);
    const r = 1 + 0.021 * fold + 0.008 * ridge + 0.004 * grain;
    p.setXYZ(i, x * r, y * r, z * r);
    // Tilt the smooth normals across each ridge without faceting the outline.
    const slope = 0.011 * Math.cos(band);
    direction.set(x - 5 * slope, y - 13 * slope, z - 12 * slope * Math.cos(4 * z)).normalize();
    normals.setXYZ(i, direction.x, direction.y, direction.z);
    const shade = 0.5 - 0.21 * fold - 0.17 * ridge - 0.12 * grain;
    tint.setRGB(0.98 - 0.33 * shade, 1 - 0.17 * shade, 1 - 0.03 * shade);
    colors.setXYZ(i, tint.r, tint.g, tint.b);
  }
  geo.setAttribute('color', colors);
  return geo;
}

export class Snowball extends THREE.Group {
  private readonly core = new THREE.Mesh(packedSnow(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
  private readonly flakes = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0),
    new THREE.MeshStandardMaterial({ color: 0xe7f4ff, roughness: 1 }), pieces);
  private readonly pressure = new THREE.Group();
  private readonly offsets: THREE.Vector3[] = [];
  private readonly point = new THREE.Vector3();
  private readonly drift = new THREE.Vector3();
  private readonly inverse = new THREE.Quaternion();
  private readonly transform = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion();
  private rolled = 0;
  /** How wide the ball is on the snow right now (m). */
  width = 0;

  constructor() {
    super();
    this.pressure.add(this.core);
    this.add(this.pressure, this.flakes);
    this.flakes.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.flakes.frustumCulled = false;
    this.visible = false;
    this.core.castShadow = this.core.receiveShadow = true;
    for (let i = 0; i < pieces; i++) {
      this.offsets.push(new THREE.Vector3().setFromSphericalCoords(1, Math.acos(1 - 2 * (i + 0.5) / pieces), i * 2.4));
    }
  }

  update(t: number, angle: number, at: THREE.Vector3, n: THREE.Vector3, axis: THREE.Vector3, velocity: THREE.Vector3) {
    this.visible = t > W.gather && t < W.slap;
    if (!this.visible) {
      this.rolled = 0;
      this.core.quaternion.identity();
      return;
    }
    this.position.copy(at);
    this.quaternion.setFromUnitVectors(up, n);
    this.inverse.copy(this.quaternion).invert();
    const grow = smooth(t, W.gather, W.cover);
    const squeeze = smooth(t, W.swell, W.breach) - smooth(t, W.breach, W.burst);
    const split = smooth(t, W.burst, W.crest);
    const radius = W.radius * grow;
    const height = radius * (1 - W.squash * squeeze);
    const width = radius * (1 + W.squash * squeeze * 0.5);
    // Compress normal to the slope while the surface rolls inside that frame.
    // Add only the new roll, so steering turns the axis without swinging the turns already made.
    this.core.quaternion.premultiply(this.turn.setFromAxisAngle(this.point.copy(axis).applyQuaternion(this.inverse), angle - this.rolled));
    this.rolled = angle;
    this.width = width * (1 - split);
    const remaining = 1 - split;
    const packed = height * remaining * remaining;
    this.pressure.position.y = packed * 0.94;
    this.pressure.scale.set(width * remaining, packed, width * remaining);
    this.pressure.visible = split < 1;

    const age = t - W.burst;
    this.flakes.visible = age > 0;
    if (!this.flakes.visible) return;
    this.drift.copy(velocity).applyQuaternion(this.inverse).multiplyScalar(-0.32 * age);
    for (let i = 0; i < pieces; i++) {
      const p = this.point.copy(this.offsets[i]).applyQuaternion(this.core.quaternion);
      const h = p.y;
      const size = (0.065 + 0.022 * (i % 4)) * smooth(age, 0, 0.05)
        * (1 - smooth(t, W.burst, W.crest + 0.05 * (i % 5)));
      p.multiplyScalar(radius * 0.86 + age * (1.3 + i % 3));
      p.y = height * (0.94 + h * 0.86) + age * (0.8 + h * 1.6 - 4.905 * age);
      p.add(this.drift);
      this.setFlake(i, size, p);
    }
    this.flakes.instanceMatrix.needsUpdate = true;
  }

  private setFlake(i: number, size: number, p: THREE.Vector3) {
    this.flakes.setMatrixAt(i, this.transform.makeScale(size, size * 0.68, size * 0.9).setPosition(p));
  }
}
