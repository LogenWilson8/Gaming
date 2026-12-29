import * as THREE from 'three';
import type { TestSlope } from '../world/testSlope';
import type { SnowSpray } from './snowTrail';

/** Snow and ice of the power-up race (private test, game/race.ts). */

const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(), m = new THREE.Matrix4(), e = new THREE.Euler();
const up = new THREE.Vector3(0, 1, 0);

/** Height of the snow above the slope's plane at a place on the run. */
function snowAt(slope: TestSlope, x: number, z: number) {
  p.set(x, 0, z).applyMatrix4(slope.frame.matrixWorld);
  slope.powder.sample(p, 30);
  return slope.powder.rise;
}

/** Clear, dark ice in the middle, frosted at the rim, with a few long cracks. */
function iceSkin() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!, fill = g.createRadialGradient(128, 128, 20, 128, 128, 128);
  fill.addColorStop(0, 'rgba(118,160,184,.92)');
  fill.addColorStop(0.62, 'rgba(158,196,214,.86)');
  fill.addColorStop(0.86, 'rgba(226,240,247,.8)');
  fill.addColorStop(1, 'rgba(246,250,253,0)');
  g.fillStyle = fill;
  g.fillRect(0, 0, 256, 256);
  g.lineCap = 'round';
  let seed = 5;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 13; i++) {
    let x = 128 + (rnd() - 0.5) * 60, y = 128 + (rnd() - 0.5) * 60, a = rnd() * 6.28;
    g.beginPath();
    g.moveTo(x, y);
    for (let k = 0; k < 5; k++) { a += (rnd() - 0.5) * 0.9; x += Math.cos(a) * 20; y += Math.sin(a) * 20; g.lineTo(x, y); }
    g.strokeStyle = `rgba(248,252,255,${0.35 + rnd() * 0.45})`;
    g.lineWidth = 0.8 + rnd() * 1.8;
    g.stroke();
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  return map;
}
/** One soft puff of powder. */
function puffSkin() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!, fill = g.createRadialGradient(32, 32, 2, 32, 32, 32);
  fill.addColorStop(0, 'rgba(255,255,255,.85)');
  fill.addColorStop(0.45, 'rgba(255,255,255,.42)');
  fill.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fill;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

const RINGS = 5, SEGS = 26;
/** Glassy patches dropped behind a rider. They lie on the snow's own shape. */
export class IcePatches {
  private readonly patches: { mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>; x: number; z: number; at: THREE.Vector3; life: number; by: unknown; fresh: number }[] = [];
  private next = 0;
  static readonly radius = 2.3;

  constructor(private slope: TestSlope) {
    const material = new THREE.MeshStandardMaterial({
      map: iceSkin(), roughness: 0.05, metalness: 0.1, transparent: true, envMapIntensity: 3,
      polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4, depthWrite: false,
    });
    const index: number[] = [];
    for (let r = 0; r < RINGS; r++) for (let i = 0; i < SEGS; i++) {
      const a = r * SEGS + i, b = r * SEGS + (i + 1) % SEGS;
      index.push(a, b, a + SEGS, b, b + SEGS, a + SEGS);
    }
    const uv = new Float32Array((RINGS + 1) * SEGS * 2);
    for (let r = 0; r <= RINGS; r++) for (let i = 0; i < SEGS; i++) {
      const a = (i / SEGS) * Math.PI * 2, k = (r / RINGS) * 0.5;
      uv[(r * SEGS + i) * 2] = 0.5 + Math.cos(a) * k;
      uv[(r * SEGS + i) * 2 + 1] = 0.5 + Math.sin(a) * k;
    }
    for (let i = 0; i < 8; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array((RINGS + 1) * SEGS * 3), 3));
      geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      geo.setIndex(index);
      const mesh = new THREE.Mesh(geo, material);
      mesh.visible = mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = 3;
      slope.frame.add(mesh);
      this.patches.push({ mesh, x: 0, z: 0, at: new THREE.Vector3(), life: 0, by: null, fresh: 0 });
    }
  }

  /** Laid just behind the rider, so it is for whoever follows. */
  drop(contact: THREE.Vector3, velocity: THREE.Vector3, by: unknown) {
    const d = this.patches[this.next = (this.next + 1) % this.patches.length];
    d.at.copy(contact).addScaledVector(velocity, -3.2 / Math.max(3, velocity.length()));
    p.copy(d.at);
    this.slope.frame.worldToLocal(p);
    d.x = p.x;
    d.z = p.z;
    d.life = 30;
    d.by = by;
    d.fresh = 1.2;
    const pos = d.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let r = 0; r <= RINGS; r++) for (let i = 0; i < SEGS; i++) {
      const a = (i / SEGS) * Math.PI * 2, wide = 1 + 0.13 * Math.sin(a * 3 + d.x) + 0.08 * Math.sin(a * 7 + d.z);
      const k = (r / RINGS) * IcePatches.radius * wide, x = d.x + Math.cos(a) * k, z = d.z + Math.sin(a) * k * 1.25;
      pos.setXYZ(r * SEGS + i, x, snowAt(this.slope, x, z) + 0.045, z);
    }
    pos.needsUpdate = true;
    d.mesh.geometry.computeVertexNormals();
    d.mesh.visible = true;
  }

  step(dt: number) {
    for (const d of this.patches) {
      if (d.life <= 0) continue;
      d.life -= dt;
      d.fresh -= dt;
      if (d.life <= 0) d.mesh.visible = false;
    }
  }

  /** Whose ice this point is on, or null. The one who dropped it has a moment to get away. */
  under(point: THREE.Vector3, rider: unknown) {
    for (const d of this.patches) {
      if (d.life <= 0 || (d.by === rider && d.fresh > 0)) continue;
      if (d.at.distanceToSquared(point) < (IcePatches.radius * 0.95) ** 2) return d.by;
    }
    return null;
  }

  /** How far a careful rider moves over for the ice ahead. One patch in four goes unseen. */
  dodge(x: number, z: number, to: number, rider: unknown) {
    for (const d of this.patches) {
      if (d.life <= 0 || d.by === rider || (Math.floor(d.at.x * 7) & 3) === 0) continue;
      if (d.z > z && d.z < z + 18 && Math.abs(d.x - to) < 3) return (x >= d.x ? 1 : -1) * 3.2;
    }
    return 0;
  }

  clear() {
    for (const d of this.patches) { d.life = 0; d.mesh.visible = false; }
  }
}

/** A wall of tumbling snow that runs down the hill from whoever set it off. */
export class Avalanche {
  active = false;
  /** Middle of the front in slope space, and half its width (m). */
  x = 0; z = 0;
  half = 0;
  private speed = 0;
  private life = 0;
  private clock = 0;
  private readonly lumps: THREE.InstancedMesh;
  private readonly cloud: THREE.Points<THREE.BufferGeometry, THREE.PointsMaterial>;
  private readonly seeds: { x: number; z: number; size: number; turn: number; lag: number }[] = [];
  static readonly most = 9.5;
  private readonly dir = new THREE.Vector3();

  /** `snow`: the snowball's own packed snow. */
  constructor(scene: THREE.Scene, private slope: TestSlope, private spray: SnowSpray, private phone: boolean, snow: THREE.Material) {
    const n = phone ? 70 : 150, geo = new THREE.SphereGeometry(1, phone ? 14 : 20, phone ? 10 : 14), pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      p.fromBufferAttribute(pos, i);
      const r = 1 + 0.11 * Math.sin(p.x * 5 + p.y * 3) + 0.09 * Math.sin(p.z * 6 - p.y * 4) + 0.04 * Math.sin(p.y * 11 + p.x * 8);
      pos.setXYZ(i, p.x * r, p.y * r, p.z * r);
    }
    geo.computeVertexNormals();
    this.lumps = new THREE.InstancedMesh(geo, snow, n);
    this.lumps.castShadow = this.lumps.receiveShadow = true;
    this.lumps.frustumCulled = this.lumps.visible = false;
    const puffs = new THREE.BufferGeometry();
    puffs.setAttribute('position', new THREE.BufferAttribute(new Float32Array((phone ? 40 : 110) * 3), 3));
    this.cloud = new THREE.Points(puffs, new THREE.PointsMaterial({ map: puffSkin(), size: 5.5, transparent: true, depthWrite: false, opacity: 0.5, color: 0xf4f8ff }));
    this.cloud.frustumCulled = this.cloud.visible = false;
    this.cloud.renderOrder = 6;
    scene.add(this.lumps, this.cloud);
    for (let i = 0; i < n; i++) {
      const front = i / n;
      this.seeds.push({ x: Math.random() * 2 - 1, z: -front * front * 9 + Math.random() * 1.4, size: (0.75 + Math.random() * 1.15) * (1 - 0.45 * front), turn: 2 + Math.random() * 3, lag: Math.random() * 6 });
    }
  }

  start(x: number, z: number, speed: number) {
    this.active = true;
    this.x = THREE.MathUtils.clamp(x, -26, 26);
    this.z = z;
    this.half = 2;
    this.speed = Math.max(14, speed);
    this.life = 7;
    this.clock = 0;
  }
  stop() {
    this.active = this.lumps.visible = this.cloud.visible = false;
    this.life = 0;
  }

  step(dt: number) {
    if (!this.active) return;
    this.life -= dt;
    this.half = Math.min(Avalanche.most, this.half + 9 * dt);
    this.speed = Math.min(29, this.speed + 9 * dt);
    this.z += this.speed * dt;
    if (this.life <= 0 || this.z > this.slope.finishZ - 12) this.active = false;
  }

  /** Is this rider above the top of it? */
  clears(world: THREE.Vector3) {
    p.copy(world);
    this.slope.frame.worldToLocal(p);
    const y = p.y;
    return y - snowAt(this.slope, this.x, this.z) > 3;
  }

  draw(dt: number) {
    this.clock += dt;
    const shown = this.active ? Math.min(1, this.clock * 2.5) : this.lumps.visible ? this.fade - dt * 1.1 : 0;
    this.fade = shown;
    this.lumps.visible = this.cloud.visible = shown > 0;
    if (shown <= 0) return;
    if (!this.active) this.z += this.speed * 0.25 * dt;
    const frame = this.slope.frame.matrixWorld;
    for (let i = 0; i < this.seeds.length; i++) {
      const d = this.seeds[i], x = this.x + d.x * this.half, z = this.z + d.z - Math.abs(d.x) ** 2 * 3.5;
      const bounce = Math.abs(Math.sin(this.clock * d.turn * 1.6 + d.lag)) * 0.7;
      const size = d.size * shown;
      p.set(x, 0, z).applyMatrix4(frame);
      this.slope.powder.sample(p, 30);
      p.set(x, this.slope.powder.rise + size * 0.35 + bounce * shown, z).applyMatrix4(frame);
      q.setFromEuler(e.set(this.clock * d.turn * 2 + d.lag, d.lag, d.lag * 2));
      this.lumps.setMatrixAt(i, m.compose(p, q, s.setScalar(size)));
    }
    this.lumps.instanceMatrix.needsUpdate = true;
    // Powder boils up off the front and hangs over what it buried.
    const puffs = this.cloud.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < puffs.count; i++) {
      const d = this.seeds[i % this.seeds.length], age = (this.clock * 0.7 + d.lag + i * 0.37) % 1;
      const x = this.x + Math.sin(i * 2.4) * this.half * 1.05, z = this.z + 1 - age * 13 - (x - this.x) ** 2 * 0.035;
      p.set(x, 0, z).applyMatrix4(frame);
      this.slope.powder.sample(p, 30);
      p.set(x, this.slope.powder.rise + 0.7 + Math.sqrt(age) * 3.2, z).applyMatrix4(frame);
      puffs.setXYZ(i, p.x, p.y, p.z);
    }
    puffs.needsUpdate = true;
    this.cloud.material.opacity = 0.5 * shown;
    if (!dt || !this.active) return;
    // A cloud boils off the front.
    this.dir.copy(this.slope.downhill).multiplyScalar(0.6).add(up);
    for (let i = this.phone ? 2 : 6; i > 0; i--) {
      const x = this.x + (Math.random() * 2 - 1) * this.half;
      p.set(x, snowAt(this.slope, x, this.z) + 0.6, this.z - Math.random() * 4).applyMatrix4(frame);
      this.spray.emit(this.phone ? 1 : 3, p, this.dir, 7, 0.95);
    }
  }
  private fade = 0;
}
