import * as THREE from 'three';
import { Snowball } from './snowball';
import type { SnowSpray } from './snowTrail';
import type { TestSlope } from '../world/testSlope';

/** What the snowball hunt adds to the hill (private test, game/hunt.ts): the ball and its cracks, thrown snow, weapons, blasts and the avalanche monster. */

const v = new THREE.Vector3(), w = new THREE.Vector3(), t = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
const q = new THREE.Quaternion(), e = new THREE.Euler(), m = new THREE.Matrix4(), s = new THREE.Vector3();
let seed = 23;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** The game's own snowball, big and always closed, with cracks that open as it is hit. */
export class BallMesh extends THREE.Group {
  readonly core: Snowball['core'];
  private readonly cracks: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private readonly ends: number[] = [0];
  /** `steps`: hits it takes before it bursts. */
  constructor(snow: THREE.Texture | undefined, steps: number) {
    super();
    this.core = new Snowball(snow).core;
    this.add(this.core);
    // Ribbons that wander over the skin, three long ones with branches for every hit.
    const skin = this.core.geometry.getAttribute('position'), pos: number[] = [], index: number[] = [];
    const rise = (d: THREE.Vector3) => {
      let far = 1;
      for (let i = 0; i < skin.count; i++) {
        const x = skin.getX(i), y = skin.getY(i), z = skin.getZ(i), l = Math.sqrt(x * x + y * y + z * z);
        if (x * d.x + y * d.y + z * d.z > l * 0.997) far = Math.max(far, l);
      }
      return far + 0.006;
    };
    const vein = (from: THREE.Vector3, way: THREE.Vector3, n: number, wide: number, branch: boolean) => {
      const at = from.clone(), dir = way.clone();
      for (let i = 0; i <= n; i++) {
        const r = rise(at), k = wide * (1 - (i / n) ** 2 * 0.9), side = t.crossVectors(at, dir).normalize(), b = pos.length / 3;
        pos.push(at.x * r - side.x * k, at.y * r - side.y * k, at.z * r - side.z * k, at.x * r + side.x * k, at.y * r + side.y * k, at.z * r + side.z * k);
        if (i) index.push(b - 2, b, b - 1, b - 1, b, b + 1);
        dir.applyAxisAngle(at, (rnd() - 0.5) * 1.7);
        if (branch && i && i < n - 1 && rnd() < 0.5) vein(at, dir.clone().applyAxisAngle(at, rnd() < 0.5 ? 0.9 : -0.9), 3, k * 0.6, false);
        at.addScaledVector(dir, 0.13).normalize();
        dir.addScaledVector(at, -dir.dot(at)).normalize();
      }
    };
    for (let c = 0; c < steps; c++) {
      for (let k = 0; k < 3; k++) {
        const y = rnd() * 2 - 1, a = rnd() * 6.283, r = Math.sqrt(1 - y * y), from = new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r);
        vein(from, new THREE.Vector3().crossVectors(from, w.set(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5)).normalize(), 8, 0.042, true);
      }
      this.ends.push(index.length);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setIndex(index);
    this.cracks = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0x0d3a63, side: THREE.DoubleSide }));
    this.cracks.scale.copy(this.core.scale);
    this.add(this.cracks);
    this.crack(0);
    this.visible = false;
  }
  crack(hits: number) {
    this.cracks.geometry.setDrawRange(0, this.ends[Math.min(hits, this.ends.length - 1)]);
    this.cracks.visible = hits > 0;
  }
}

/** Snow thrown off the ball. */
export interface Lump { mesh: THREE.Mesh; pos: THREE.Vector3; prev: THREE.Vector3; vel: THREE.Vector3; life: number; chip: boolean; prey: unknown }
export class Lumps {
  readonly all: Lump[] = [];
  private next = 0;
  constructor(scene: THREE.Scene, core: Snowball['core'], count: number) {
    for (let i = 0; i < count; i++) {
      const mesh = new THREE.Mesh(core.geometry, core.material);
      mesh.scale.setScalar(0.42);
      mesh.castShadow = true;
      mesh.visible = false;
      scene.add(mesh);
      this.all.push({ mesh, pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), life: 0, chip: false, prey: null });
    }
  }
  /** `chip`: a piece knocked off, that hits nobody. */
  throw(from: THREE.Vector3, vel: THREE.Vector3, chip = false) {
    const l = this.all[this.next++ % this.all.length];
    l.pos.copy(from);
    l.prev.copy(from);
    l.vel.copy(vel);
    l.life = 3;
    l.chip = chip;
    l.prey = null;
    l.mesh.visible = true;
    return l;
  }
  draw(alpha: number) {
    for (const l of this.all) if (l.life > 0) {
      l.mesh.position.lerpVectors(l.prev, l.pos, alpha);
      l.mesh.rotation.x = l.life * 9;
    }
  }
  end(l: Lump) { l.life = 0; l.mesh.visible = false; }
  clear() { for (const l of this.all) this.end(l); }
}

export type Power = 'wall' | 'gap' | 'slab';
/** Half width and half length on the slope, and how high it stands (m). */
export const POWER: Record<Power, { half: number; long: number; high: number }> = {
  wall: { half: 5.5, long: 1, high: 2.1 }, gap: { half: 6.5, long: 1.9, high: 0 }, slab: { half: 3, long: 2.4, high: 1.7 },
};
/** Something the avalanche does to the hill: marked first, then it happens. */
export interface Work { kind: Power; x: number; z: number; age: number; live: boolean; y: number; seen: number; mark: THREE.Mesh; wall: THREE.Mesh; slab: THREE.Mesh; hit: unknown[] }
const MARK = { across: 14, along: 6 };
export class Works {
  readonly all: Work[] = [];
  private next = 0;
  static readonly warn = 1.15;
  private readonly red = new THREE.MeshBasicMaterial({ color: 0xff3b1f, transparent: true, opacity: 0.6, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  private readonly deep = new THREE.MeshBasicMaterial({ color: 0x0b2540, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 });
  constructor(private slope: TestSlope, snow: THREE.Material, count: number) {
    // A ridge of broken snow pushed up out of the hill.
    const pos: number[] = [], index: number[] = [], n = 26, prof = [[-1, -0.3], [-0.6, 0.55], [-0.12, 1], [0.2, 0.9], [0.7, 0.4], [1, -0.3]];
    for (let i = 0; i <= n; i++) {
      const k = i / n, tall = (0.62 + 0.38 * Math.sin(k * 9 + 1) * Math.sin(k * 23) + rnd() * 0.28) * Math.min(1, Math.sin(k * Math.PI) * 3 + 0.12);
      for (const [z, y] of prof) pos.push((k * 2 - 1) * POWER.wall.half + (rnd() - 0.5) * 0.25, y > 0 ? y * tall * POWER.wall.high * 1.25 : y, z * 1.25 + (rnd() - 0.5) * 0.3);
      if (i < n) for (let j = 0; j < prof.length - 1; j++) { const a = i * prof.length + j, b = a + prof.length; index.push(a, a + 1, b, b, a + 1, b + 1); }
    }
    const ridge = new THREE.BufferGeometry();
    ridge.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    ridge.setIndex(index);
    ridge.computeVertexNormals();
    const block = new THREE.DodecahedronGeometry(1, 1), bp = block.getAttribute('position');
    for (let i = 0; i < bp.count; i++) {
      v.fromBufferAttribute(bp, i);
      const k = 1 + 0.12 * Math.sin(v.x * 5 + v.z * 4) + 0.08 * Math.sin(v.y * 9);
      bp.setXYZ(i, v.x * k, Math.max(-0.75, Math.min(0.75, v.y * k)), v.z * k);
    }
    block.computeVertexNormals();
    const ice = new THREE.MeshStandardMaterial({ color: 0xa9d8f2, roughness: 0.3, flatShading: true, envMapIntensity: 0.8 });
    for (let i = 0; i < count; i++) {
      const plane = new THREE.PlaneGeometry(2, 2, MARK.across, MARK.along).rotateX(-Math.PI / 2);
      const w: Work = { kind: 'wall', x: 0, z: 0, age: 0, live: false, y: 0, seen: 0, mark: new THREE.Mesh(plane, this.red), wall: new THREE.Mesh(ridge, snow), slab: new THREE.Mesh(block, ice), hit: [] };
      w.mark.renderOrder = 3;
      w.wall.castShadow = w.wall.receiveShadow = w.slab.castShadow = true;
      w.slab.scale.set(POWER.slab.half * 1.05, POWER.slab.high, POWER.slab.long * 1.15);
      for (const o of [w.mark, w.wall, w.slab]) { o.visible = o.frustumCulled = false; slope.frame.add(o); }
      this.all.push(w);
    }
  }
  private height(x: number, z: number) {
    this.slope.powder.sample(this.slope.slopeToWorld(x, 0, z), 30);
    return this.slope.powder.rise;
  }
  /** Marks the snow. It happens `Works.warn` seconds later. */
  add(kind: Power, x: number, z: number) {
    const w = this.all[this.next++ % this.all.length], size = POWER[kind], p = w.mark.geometry.getAttribute('position');
    w.kind = kind; w.x = x; w.z = z; w.age = 0; w.live = true; w.hit.length = 0;
    w.seen = Math.random();
    w.y = this.height(x, z);
    // The mark lies on the snow's own shape, with a torn edge.
    for (let j = 0, i = 0; j <= MARK.along; j++) for (let k = 0; k <= MARK.across; k++, i++) {
      const u = (k / MARK.across) * 2 - 1, t = (j / MARK.along) * 2 - 1, rag = 1 - 0.75 * Math.abs(u) ** 3 + 0.22 * Math.sin(k * 5.1 + x);
      const px = x + u * size.half, pz = z + t * size.long * (kind === 'gap' ? rag : 1);
      p.setXYZ(i, px, this.height(px, pz) + 0.07, pz);
    }
    p.needsUpdate = true;
    w.mark.material = this.red;
    w.mark.visible = true;
    w.wall.visible = w.slab.visible = false;
    w.wall.position.set(x, w.y - 0.15, z);
    return w;
  }
  end(w: Work) { w.live = w.mark.visible = w.wall.visible = w.slab.visible = false; }
  clear() { for (const w of this.all) this.end(w); }
  /** Moves them on and says when one goes off. */
  step(dt: number, off: (w: Work) => void) {
    for (const w of this.all) {
      if (!w.live) continue;
      const was = w.age;
      w.age += dt;
      if (was < Works.warn && w.age >= Works.warn) {
        w.mark.visible = w.kind === 'gap';
        if (w.kind === 'gap') w.mark.material = this.deep;
        w.wall.visible = w.kind === 'wall';
        off(w);
      }
      if (w.age > 11) this.end(w);
    }
  }
  draw(clock: number) {
    this.red.opacity = 0.42 + 0.3 * Math.sin(clock * 18);
    for (const w of this.all) {
      if (!w.live) continue;
      const t = w.age - Works.warn;
      if (w.kind === 'wall') w.wall.scale.set(1, Math.min(1, Math.max(0.01, t * 6)), 1);
      else if (w.kind === 'slab') {
        w.slab.visible = t > -0.75;
        w.slab.position.set(w.x, w.y + POWER.slab.high * 0.5 + Math.max(0, -t) ** 1.2 * 42, w.z);
        w.slab.rotation.y = w.x;
      }
    }
  }
}

/** The way out: one little cabin, one seat. */
export class Gondola {
  readonly cabin = new THREE.Group();
  private readonly home = new THREE.Vector3();
  private readonly far = new THREE.Vector3();
  constructor(slope: TestSlope, scene: THREE.Scene) {
    const red = new THREE.MeshStandardMaterial({ color: 0xd8322f, roughness: 0.4 }), steel = new THREE.MeshStandardMaterial({ color: 0x4b5563, roughness: 0.5, metalness: 0.5 });
    const glass = new THREE.MeshStandardMaterial({ color: 0xbfe3f5, roughness: 0.1, transparent: true, opacity: 0.28, depthWrite: false });
    const box = (x: number, y: number, z: number, px: number, py: number, pz: number, mat: THREE.Material, into: THREE.Object3D) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(x, y, z), mat);
      b.position.set(px, py, pz);
      b.castShadow = mat !== glass;
      into.add(b);
      return b;
    };
    const c = this.cabin;
    box(2.3, 0.14, 1.9, 0, 0, 0, steel, c);
    box(2.36, 0.2, 1.96, 0, 2.55, 0, red, c);
    box(1.5, 0.16, 1.2, 0, 2.72, 0, red, c);
    for (const x of [-1.08, 1.08]) for (const z of [-0.88, 0.88]) box(0.12, 2.5, 0.12, x, 1.28, z, red, c);
    for (const x of [-1.12, 1.12]) { box(0.07, 0.75, 1.75, x, 0.42, 0, red, c); box(0.03, 1.6, 1.65, x, 1.6, 0, glass, c); }
    box(2.15, 0.75, 0.07, 0, 0.42, -0.9, red, c);
    box(2.1, 1.6, 0.03, 0, 1.6, -0.9, glass, c);
    box(0.12, 1.5, 0.12, 0, 3.5, 0, steel, c);
    box(0.3, 0.26, 0.9, 0, 4.28, 0, steel, c);
    // The cable runs from a pylon at the finish, over the flat and away across the valley.
    slope.powder.sample(slope.slopeToWorld(0, 0, slope.finishZ + 14), 30);
    this.home.copy(slope.slopeToWorld(0, slope.powder.rise + 0.35, slope.finishZ + 14));
    this.far.copy(this.home).add(v.copy(slope.downhill).setY(0).normalize().multiplyScalar(260)).add(w.set(0, 74, 0));
    const a = this.home.clone().add(w.set(0, 4.4, 0)), b = this.far.clone().add(w.set(0, 4.4, 0));
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, a.distanceTo(b), 6), steel);
    cable.position.copy(a).lerp(b, 0.5);
    cable.quaternion.setFromUnitVectors(up, b.sub(a).normalize());
    const pylon = new THREE.Group();
    box(0.4, 6.4, 0.4, 2.6, 2.6, 0, steel, pylon);
    box(3.2, 0.3, 0.4, 1.2, 4.75, 0, steel, pylon);
    pylon.position.copy(this.home);
    pylon.quaternion.setFromUnitVectors(v.set(0, 0, 1), w.copy(slope.downhill).setY(0).normalize());
    this.cabin.quaternion.copy(pylon.quaternion);
    scene.add(this.cabin, cable, pylon);
    this.go(0);
  }
  /** `t`: seconds since it left. */
  go(t: number) {
    const k = Math.max(0, t - 1) ** 1.6 * 0.011;
    this.cabin.position.copy(this.home).lerp(this.far, Math.min(1, k));
    this.cabin.position.y += Math.min(1, t) * 0.5;
    this.cabin.rotation.z = Math.sin(t * 1.7) * 0.035 * Math.min(1, t);
  }
}

export type Weapon = 'rocket' | 'tnt' | 'glove';
let painted: THREE.MeshStandardMaterial | null = null;
const shapes = {} as Record<Weapon, THREE.BufferGeometry>;
/** Big toy shapes, each one mesh with painted corners. */
function shape(kind: Weapon) {
  if (shapes[kind]) return shapes[kind];
  const pos: number[] = [], normal: number[] = [], colour: number[] = [], c = new THREE.Color();
  const add = (g: THREE.BufferGeometry, hex: number, x: number, y: number, z: number, rx = 0, rz = 0) => {
    const f = g.index ? g.toNonIndexed() : g;
    f.rotateX(rx).rotateZ(rz).translate(x, y, z);
    const p = f.getAttribute('position'), n = f.getAttribute('normal');
    c.set(hex);
    for (let i = 0; i < p.count; i++) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      normal.push(n.getX(i), n.getY(i), n.getZ(i));
      colour.push(c.r, c.g, c.b);
    }
  };
  const cyl = (a: number, b: number, h: number) => new THREE.CylinderGeometry(a, b, h, 14);
  if (kind === 'rocket') {
    // Nose along +z.
    const q = Math.PI / 2;
    add(cyl(0.2, 0.2, 0.95), 0xf4f7fb, 0, 0, 0, q);
    add(cyl(0.205, 0.205, 0.16), 0xe3262b, 0, 0, 0.16, q);
    add(new THREE.ConeGeometry(0.2, 0.42, 14), 0xe3262b, 0, 0, 0.68, q);
    add(cyl(0.15, 0.21, 0.16), 0x2c3440, 0, 0, -0.54, q);
    for (let i = 0; i < 4; i++) add(new THREE.BoxGeometry(0.05, 0.34, 0.36), 0xe3262b, Math.cos(i * q + 0.78) * 0.3, Math.sin(i * q + 0.78) * 0.3, -0.4, 0, i * q + 0.78 - q);
  } else if (kind === 'tnt') {
    for (const [x, z] of [[-0.19, -0.11], [0.19, -0.11], [0, 0.2]]) {
      add(cyl(0.18, 0.18, 0.82), 0xe3262b, x, 0.41, z);
      add(cyl(0.15, 0.18, 0.04), 0xf2d9b0, x, 0.84, z);
    }
    for (const y of [0.24, 0.58]) add(cyl(0.4, 0.4, 0.09), 0x222a35, 0, y, 0);
    add(cyl(0.022, 0.022, 0.3), 0xf4f7fb, 0.04, 0.98, 0, 0.35);
    add(new THREE.SphereGeometry(0.07, 8, 6), 0xffc21a, 0.04, 1.13, 0.05);
  } else {
    // A boxing glove on a spring, punching up.
    for (let i = 0; i < 5; i++) add(new THREE.TorusGeometry(0.2, 0.035, 6, 16), 0x8d99a8, 0, 0.06 + i * 0.11, 0, Math.PI / 2 + 0.14);
    add(cyl(0.21, 0.24, 0.2), 0xf4f7fb, 0, 0.68, 0);
    add(new THREE.SphereGeometry(0.37, 18, 14).scale(1, 1.05, 0.86), 0xe3262b, 0, 1.06, 0);
    add(new THREE.SphereGeometry(0.17, 12, 10).scale(1, 1.5, 1), 0xc91d22, -0.33, 0.98, 0.12, 0, 0.3);
  }
  const geo = shapes[kind] = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  return geo;
}
let arrow: THREE.SpriteMaterial | null = null;
/** An arrow over a rider's head, seen through anything. */
export function pointer() {
  if (!arrow) {
    const c = document.createElement('canvas'), g = c.getContext('2d')!;
    c.width = c.height = 64;
    g.fillStyle = '#ffb300';
    g.strokeStyle = '#12233f';
    g.lineWidth = 7;
    g.lineJoin = 'round';
    g.beginPath();
    g.moveTo(8, 14); g.lineTo(56, 14); g.lineTo(32, 54); g.closePath();
    g.stroke();
    g.fill();
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    arrow = new THREE.SpriteMaterial({ map, depthTest: false, depthWrite: false, fog: false });
  }
  const s = new THREE.Sprite(arrow);
  s.renderOrder = 7;
  s.visible = false;
  return s;
}
export function weaponMesh(kind: Weapon) {
  painted ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, emissive: 0x2a2a2a });
  const mesh = new THREE.Mesh(shape(kind), painted);
  mesh.castShadow = true;
  mesh.visible = false;
  return mesh;
}
export const setWeapon = (mesh: THREE.Mesh, kind: Weapon) => { mesh.geometry = shape(kind); };

/** Where weapons float over the snow (x, z on the slope): every line down the hill passes different ones. */
const PLACES: [number, number, Weapon][] = [
  [-10, 56, 'rocket'], [0, 60, 'tnt'], [10, 56, 'glove'], [-15, 112, 'glove'], [0, 104, 'rocket'], [15, 112, 'tnt'],
  [-12, 180, 'tnt'], [0, 186, 'glove'], [13, 180, 'rocket'], [-15, 246, 'rocket'], [15, 246, 'rocket'],
  [-25, 320, 'glove'], [25, 320, 'tnt'], [-25, 366, 'rocket'], [25, 366, 'rocket'],
  [-12, 420, 'tnt'], [0, 416, 'rocket'], [13, 420, 'glove'], [-11, 492, 'rocket'], [10, 498, 'tnt'],
];
export interface Pickup { x: number; z: number; kind: Weapon; at: THREE.Vector3; mesh: THREE.Mesh; gone: number }
export class Pickups {
  readonly all: Pickup[] = [];
  private clock = 0;
  private readonly halo: THREE.InstancedMesh;
  constructor(scene: THREE.Scene, height: (x: number, z: number) => THREE.Vector3) {
    this.halo = new THREE.InstancedMesh(new THREE.TorusGeometry(0.95, 0.055, 8, 32).rotateX(Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0xffb300 }), PLACES.length);
    this.halo.frustumCulled = this.halo.visible = false;
    scene.add(this.halo);
    for (const [x, z, kind] of PLACES) {
      const mesh = weaponMesh(kind);
      mesh.scale.setScalar(1.25);
      scene.add(mesh);
      this.all.push({ x, z, kind, at: height(x, z), mesh, gone: 0 });
    }
  }
  show(on: boolean) {
    this.halo.visible = on;
    for (const p of this.all) { p.gone = 0; p.mesh.visible = on; }
  }
  /** Taken: back a moment later for the next rider. */
  take(p: Pickup) { p.gone = 1.6; p.mesh.visible = false; }
  step(dt: number) { for (const p of this.all) if (p.gone > 0 && (p.gone -= dt) <= 0) p.mesh.visible = true; }
  draw(dt: number) {
    if (!this.halo.visible) return;
    this.clock += dt;
    this.all.forEach((p, i) => {
      p.mesh.position.copy(p.at);
      p.mesh.position.y += 0.75 + Math.sin(this.clock * 2.6 + i) * 0.12;
      p.mesh.rotation.y = this.clock * 1.8 + i;
      this.halo.setMatrixAt(i, m.compose(v.copy(p.at).addScaledVector(up, 0.3), q.identity(), s.setScalar(p.gone > 0 ? 0 : 1 + Math.sin(this.clock * 4 + i) * 0.06)));
    });
    this.halo.instanceMatrix.needsUpdate = true;
  }
}

/** A rocket in flight, or a trap waiting in the snow. */
export interface Shot { mesh: THREE.Mesh; kind: Weapon; pos: THREE.Vector3; prev: THREE.Vector3; vel: THREE.Vector3; x: number; z: number; life: number; age: number; power: number; by: unknown; /** Another rider it is after, or null for the snow. */ prey: unknown; sprung: number }
export class Shots {
  readonly all: Shot[] = [];
  private next = 0;
  constructor(scene: THREE.Scene, count: number) {
    for (let i = 0; i < count; i++) {
      const mesh = weaponMesh('rocket');
      scene.add(mesh);
      this.all.push({ mesh, kind: 'rocket', pos: new THREE.Vector3(), prev: new THREE.Vector3(), vel: new THREE.Vector3(), x: 0, z: 0, life: 0, age: 0, power: 1, by: null, prey: null, sprung: 0 });
    }
  }
  add(kind: Weapon, at: THREE.Vector3, life: number, power: number, by: unknown) {
    const p = this.all[this.next++ % this.all.length];
    p.kind = kind; p.life = life; p.power = power; p.by = by;
    p.age = p.sprung = 0;
    p.prey = null;
    p.pos.copy(at);
    p.prev.copy(at);
    p.vel.set(0, 0, 0);
    p.mesh.rotation.set(0, 0, 0);
    setWeapon(p.mesh, kind);
    p.mesh.visible = true;
    return p;
  }
  end(p: Shot) { p.life = 0; p.mesh.visible = false; }
  clear() { for (const p of this.all) this.end(p); }
  draw(alpha: number, dt: number) {
    for (const p of this.all) {
      if (p.life <= 0) continue;
      p.mesh.position.lerpVectors(p.prev, p.pos, alpha);
      const big = 1.5 + (p.power - 1) * 0.6;
      if (p.kind === 'rocket') {
        p.mesh.scale.setScalar(big);
        p.mesh.quaternion.setFromUnitVectors(v.set(0, 0, 1), w.copy(p.vel).normalize());
      } else if (p.sprung > 0) {
        // The glove shoots up out of the snow on its spring.
        p.sprung += dt;
        p.mesh.scale.set(big * 1.5, big * (1 + 2.4 * Math.sin(Math.min(1, p.sprung * 7) * 1.57)), big * 1.5);
      } else p.mesh.scale.set(big, big * (p.kind === 'glove' ? 0.75 : 1), big);
    }
  }
}

/** The avalanche: a wave of tumbling snow right across the run, with a face, two arms and very bad manners. */
export class Monster {
  private readonly lumps: THREE.InstancedMesh;
  private readonly head = new THREE.Group();
  private readonly jaw = new THREE.Group();
  private readonly seeds: { x: number; z: number; size: number; turn: number; lag: number }[] = [];
  private clock = 0;
  private readonly arm: number;
  constructor(scene: THREE.Scene, private slope: TestSlope, private spray: SnowSpray, private phone: boolean, core: Snowball['core']) {
    const n = phone ? 90 : 170;
    this.arm = 11;
    const geo = new THREE.SphereGeometry(1, phone ? 16 : 20, phone ? 11 : 14), pos = geo.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      v.multiplyScalar(1 + 0.11 * Math.sin(v.x * 5 + v.y * 3) + 0.09 * Math.sin(v.z * 6 - v.y * 4));
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
    this.lumps = new THREE.InstancedMesh(geo, core.material, n + this.arm * 2);
    this.lumps.castShadow = true;
    this.lumps.receiveShadow = true;
    this.lumps.frustumCulled = this.lumps.visible = false;
    for (let i = 0; i < n; i++) {
      const back = rnd();
      this.seeds.push({ x: ((i + rnd()) / n) * 2 - 1, z: -back * 8, size: (0.9 + rnd() * 1.4) * (1 - 0.3 * back), turn: 2 + rnd() * 3, lag: rnd() * 6 });
    }
    // The face looks down the hill (+z): icy eyes under a heavy brow, a wide mouth full of icicles.
    const face = new THREE.Mesh(core.geometry, core.material), dark = new THREE.MeshBasicMaterial({ color: 0x0b2540 });
    const glow = new THREE.MeshBasicMaterial({ color: 0x35d6ff }), ice = new THREE.MeshStandardMaterial({ color: 0xcfeeff, roughness: 0.15, emissive: 0x2b5a78 });
    face.scale.set(1.12, 1, 0.95);
    face.castShadow = true;
    this.head.add(face, this.jaw);
    const ball = new THREE.SphereGeometry(1, 16, 12);
    for (const x of [-1, 1]) {
      const socket = new THREE.Mesh(ball, dark), eye = new THREE.Mesh(ball, glow), brow = new THREE.Mesh(core.geometry, core.material);
      socket.position.set(x * 0.4, 0.34, 0.83); socket.scale.set(0.25, 0.19, 0.17); socket.rotation.z = x * 0.4;
      eye.position.set(x * 0.38, 0.32, 0.95); eye.scale.set(0.11, 0.09, 0.08);
      brow.position.set(x * 0.42, 0.55, 0.88); brow.scale.set(0.34, 0.1, 0.16); brow.rotation.z = x * 0.5;
      this.head.add(socket, eye, brow);
    }
    const mouth = new THREE.Mesh(ball, dark);
    mouth.position.set(0, -0.28, 0.83); mouth.scale.set(0.56, 0.3, 0.2);
    this.jaw.add(mouth);
    const tooth = new THREE.ConeGeometry(0.075, 0.27, 7);
    for (let i = 0; i < 12; i++) {
      const top = i < 7, k = top ? (i - 3) / 3 : (i - 9) / 2.6, c = new THREE.Mesh(tooth, ice);
      c.position.set(k * 0.45, top ? -0.1 - k * k * 0.1 : -0.46 + k * k * 0.13, 1.0 - k * k * 0.12);
      if (top) c.rotation.z = Math.PI;
      this.jaw.add(c);
    }
    this.head.visible = false;
    scene.add(this.lumps, this.head);
  }
  get visible() { return this.head.visible; }
  hide() { this.head.visible = this.lumps.visible = false; this.clock = 0; }

  /** `rise` 0..1 out of the snow; `at` the middle of the head, `r` its size; `lunge` 0..1 arms coming down. */
  draw(dt: number, at: THREE.Vector3, x0: number, z0: number, facing: THREE.Quaternion, r: number, rise: number, lunge: number) {
    this.clock += dt;
    const frame = this.slope.frame.matrixWorld, c = this.clock, h = this.head;
    h.visible = this.lumps.visible = true;
    h.position.copy(at).addScaledVector(up, r * (0.3 + 0.1 * Math.sin(c * 7)) - (1 - rise) * r * 2.4);
    h.quaternion.copy(facing).multiply(q.setFromEuler(e.set(0.12 + Math.sin(c * 5) * 0.07 + lunge * 0.3, Math.sin(c * 2.3) * 0.12, Math.sin(c * 3.1) * 0.08)));
    h.scale.setScalar(r * 1.05 * (0.5 + 0.5 * rise));
    this.jaw.scale.set(1, 1 + 0.35 * Math.max(0, Math.sin(c * 6)) + lunge * 0.5, 1);
    let i = 0;
    for (const d of this.seeds) {
      const x = d.x * 37, z = z0 + d.z - Math.abs(x - x0) * SPREAD + 1.2;
      const bounce = Math.abs(Math.sin(c * d.turn * 1.6 + d.lag)) * 0.9, size = d.size * rise * (1.25 - 0.4 * Math.abs(d.x - x0 / 37));
      v.set(x, 0, z).applyMatrix4(frame);
      this.slope.powder.sample(v, 30);
      v.set(x, this.slope.powder.rise + size * 0.4 + bounce * rise, z).applyMatrix4(frame);
      this.lumps.setMatrixAt(i++, m.compose(v, q.setFromEuler(e.set(c * d.turn * 2 + d.lag, d.lag, d.lag * 2)), s.setScalar(Math.max(0.001, size))));
    }
    // Two arms of balled snow, up over its head and down in front of it, with a fist on each.
    for (const side of [-1, 1]) for (let k = 0; k < this.arm; k++) {
      const f = k / (this.arm - 1), lift = Math.sin(c * 4 + side) * 0.25 * f, fist = k === this.arm - 1;
      v.set(side * (0.95 + Math.sin(f * 2.4) * 0.95), f * (1.9 - 2 * lunge) + lift, f * f * (0.35 + 1.5 * lunge)).multiplyScalar(r).applyQuaternion(facing).add(at);
      v.y -= (1 - rise) * r * 2.4;
      this.lumps.setMatrixAt(i++, m.compose(v, q.setFromEuler(e.set(k + c, k * 2, side)), s.setScalar(r * (fist ? 0.4 : 0.31 - 0.1 * f) * Math.max(0.01, rise))));
    }
    this.lumps.instanceMatrix.needsUpdate = true;
    if (dt <= 0) return;
    for (let k = this.phone ? 2 : 6; k > 0; k--) {
      const x = (Math.random() * 2 - 1) * 34;
      v.set(x, 0, z0 - Math.abs(x - x0) * SPREAD).applyMatrix4(frame);
      this.slope.powder.sample(v, 30);
      v.y += this.slope.powder.rise + 0.8;
      this.spray.emit(this.phone ? 2 : 4, v, up, 8, 0.95);
    }
  }
}
/** How far the wave hangs back for each metre out from the head. */
export const SPREAD = 0.42;

/** Sparks and blasts. One draw call and no allocations while it runs. */
export class Fireworks extends THREE.Points {
  private readonly at: Float32Array;
  private readonly vel: Float32Array;
  private readonly tint: Float32Array;
  private readonly life: Float32Array;
  private next = 0;
  private live = 0;
  constructor(private readonly most: number) {
    const geo = new THREE.BufferGeometry();
    super(geo, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { px: { value: 600 } },
      vertexShader: 'attribute vec3 tint; attribute vec2 life; uniform float px; varying vec4 c; void main() { vec4 p = modelViewMatrix * vec4(position, 1.); c = vec4(tint, clamp(life.x * 2.2, 0., 1.)); gl_Position = projectionMatrix * p; gl_PointSize = life.x > 0. ? clamp(life.y * px / -p.z, 1.5, 60.) : 0.; }',
      fragmentShader: 'varying vec4 c; void main() { float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard; gl_FragColor = vec4(mix(c.rgb, vec3(1.), smoothstep(.45, 0., d) * .75), c.a * smoothstep(1., .55, d)); }',
    }));
    this.at = new Float32Array(most * 3);
    this.vel = new Float32Array(most * 3);
    this.tint = new Float32Array(most * 3);
    this.life = new Float32Array(most * 2);
    geo.setAttribute('position', new THREE.BufferAttribute(this.at, 3));
    geo.setAttribute('tint', new THREE.BufferAttribute(this.tint, 3));
    geo.setAttribute('life', new THREE.BufferAttribute(this.life, 2));
    this.frustumCulled = false;
    this.visible = false;
    this.renderOrder = 6;
  }
  private spark(p: THREE.Vector3, x: number, y: number, z: number, hue: number, life: number, size: number) {
    const i = this.next++ % this.most, c = COLOURS[hue % COLOURS.length];
    this.at[i * 3] = p.x; this.at[i * 3 + 1] = p.y; this.at[i * 3 + 2] = p.z;
    this.vel[i * 3] = x; this.vel[i * 3 + 1] = y; this.vel[i * 3 + 2] = z;
    this.tint[i * 3] = c.r; this.tint[i * 3 + 1] = c.g; this.tint[i * 3 + 2] = c.b;
    this.life[i * 2] = life;
    this.life[i * 2 + 1] = size;
    this.live = 3;
    this.visible = true;
  }
  /** Sparks behind a rocket. */
  trail(p: THREE.Vector3, n: number, hue: number) {
    for (let i = 0; i < n; i++) this.spark(p, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, (Math.random() - 0.5) * 3, hue + (i % 2), 0.3 + Math.random() * 0.4, 0.22);
  }
  /** A round shell going off. */
  burst(p: THREE.Vector3, n: number, hue: number, speed: number) {
    for (let i = 0; i < n; i++) {
      const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), t = i * 2.4, s = speed * (0.85 + Math.random() * 0.25);
      this.spark(p, Math.cos(t) * r * s, y * s, Math.sin(t) * r * s, i % 5 ? hue : hue + 1, 0.9 + Math.random() * 0.6, 0.34);
    }
  }
  step(dt: number, px: number) {
    if (!this.visible || dt <= 0) return;
    (this.material as THREE.ShaderMaterial).uniforms.px.value = px;
    if ((this.live -= dt) <= 0) { this.visible = false; return; }
    const drag = Math.exp(-1.7 * dt), { at, vel, life } = this;
    for (let i = 0; i < this.most; i++) {
      if (life[i * 2] <= 0) continue;
      life[i * 2] -= dt;
      const k = i * 3;
      vel[k] *= drag; vel[k + 1] = vel[k + 1] * drag - 6 * dt; vel[k + 2] *= drag;
      at[k] += vel[k] * dt; at[k + 1] += vel[k + 1] * dt; at[k + 2] += vel[k + 2] * dt;
    }
    for (const n of SENT) this.geometry.getAttribute(n).needsUpdate = true;
  }
  stop() { this.life.fill(0); this.visible = false; }
}
const SENT = ['position', 'tint', 'life'] as const;
const COLOURS = [0xffc21a, 0xff6a1f, 0xff2f7d, 0x19a7e0, 0xffffff].map((hex) => new THREE.Color(hex));
