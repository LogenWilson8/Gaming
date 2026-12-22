import * as THREE from 'three';

const COLORS = [0xd9b47c, 0xc79a5f, 0x5b4434, 0x35535c];
const LIFE = 0.95;

/** A short burst of chunky wood chips and needles from a snapped trunk. One pool, reused, hidden when idle. */
export class WoodChips {
  readonly mesh: THREE.InstancedMesh;
  private readonly p: Float32Array;
  private readonly v: Float32Array;
  private readonly floor = new THREE.Vector3();
  private readonly normal = new THREE.Vector3(0, 1, 0);
  private readonly at = new THREE.Vector3();
  private readonly size = new THREE.Vector3();
  private readonly axis = new THREE.Vector3();
  private readonly turn = new THREE.Quaternion();
  private readonly m = new THREE.Matrix4();
  private age = LIFE;

  constructor(private readonly count: number) {
    this.p = new Float32Array(count * 3);
    this.v = new Float32Array(count * 3);
    this.mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.05, 0.2, 0.035), new THREE.MeshStandardMaterial({ roughness: 0.9 }), count);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) this.mesh.setColorAt(i, c.set(COLORS[i % COLORS.length]));
  }

  /** From the break, along with the hit (`along` = the rider's velocity before it), never below the snow at `floor`. */
  burst(at: THREE.Vector3, along: THREE.Vector3, floor: THREE.Vector3, normal: THREE.Vector3) {
    this.age = 0;
    this.floor.copy(floor);
    this.normal.copy(normal);
    this.mesh.visible = true;
    for (let i = 0, b = 0; i < this.count; i++, b += 3) {
      const a = i * 2.4, r = 1.2 + Math.random() * 2.6, k = 0.12 + Math.random() * 0.4;
      this.p[b] = at.x;
      this.p[b + 1] = at.y + (Math.random() - 0.4) * 0.8;
      this.p[b + 2] = at.z;
      this.v[b] = along.x * k + Math.cos(a) * r;
      this.v[b + 1] = along.y * k + 1.4 + Math.random() * 3;
      this.v[b + 2] = along.z * k + Math.sin(a) * r;
    }
    this.update(1e-4);
  }

  clear() {
    this.age = LIFE;
    this.mesh.visible = false;
  }

  update(dt: number) {
    if (!this.mesh.visible || dt <= 0) return;
    this.age += dt;
    if (this.age >= LIFE) return this.clear();
    const shrink = 1 - THREE.MathUtils.smoothstep(this.age, LIFE * 0.6, LIFE);
    for (let i = 0, b = 0; i < this.count; i++, b += 3) {
      const at = this.at.set(this.p[b], this.p[b + 1], this.p[b + 2]);
      at.x += this.v[b] * dt;
      at.y += this.v[b + 1] * dt;
      at.z += this.v[b + 2] * dt;
      this.v[b + 1] -= 9.81 * dt;
      const under = this.size.copy(at).sub(this.floor).dot(this.normal) - 0.03;
      if (under < 0) {
        at.addScaledVector(this.normal, -under);
        this.v[b] *= 0.7;
        this.v[b + 1] = 0;
        this.v[b + 2] *= 0.7;
      }
      this.p[b] = at.x;
      this.p[b + 1] = at.y;
      this.p[b + 2] = at.z;
      this.axis.set(Math.sin(i * 1.7), Math.cos(i * 2.9), Math.sin(i * 0.6 + 1)).normalize();
      this.turn.setFromAxisAngle(this.axis, i + this.age * (6 + (i % 5) * 2));
      const s = shrink * (0.45 + (i % 4) * 0.2);
      this.mesh.setMatrixAt(i, this.m.compose(at, this.turn, this.size.set(s, s, s)));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
