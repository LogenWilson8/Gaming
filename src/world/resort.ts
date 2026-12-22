import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { SolidKind } from '../rider/splat';
import { mulberry32 } from './noise';

/**
 * The resort: a timber-and-stone base lodge and chalets in the valley below
 * the finish, and a fixed-grip chairlift running up beside the run to the
 * start. Built from simple shapes but with the details that sell it at a
 * glance: snow loaded on every roof, stone plinths, warm lit windows,
 * chimneys, and chairs that actually move.
 *
 * Every building and lift tower has a collider.
 */

type MatKey = 'stone' | 'timber' | 'timberDark' | 'roof' | 'snow' | 'glass' | 'steel' | 'seat';

const MATS: Record<MatKey, THREE.MeshStandardMaterial> = {
  stone: new THREE.MeshStandardMaterial({ color: 0x77706a, roughness: 0.95 }),
  timber: new THREE.MeshStandardMaterial({ color: 0x7a5236, roughness: 0.85 }),
  timberDark: new THREE.MeshStandardMaterial({ color: 0x4a3122, roughness: 0.9 }),
  roof: new THREE.MeshStandardMaterial({ color: 0x2c2a2b, roughness: 0.7 }),
  snow: new THREE.MeshStandardMaterial({ color: 0xf4f7fc, roughness: 0.92 }),
  glass: new THREE.MeshStandardMaterial({ color: 0x2a2018, roughness: 0.25, emissive: 0xffb062, emissiveIntensity: 0.9 }),
  steel: new THREE.MeshStandardMaterial({ color: 0x5c646c, roughness: 0.45, metalness: 0.7 }),
  seat: new THREE.MeshStandardMaterial({ color: 0x1f3550, roughness: 0.6 }),
};

/** What the solid parts of the buildings and lift towers are made of. */
export const RESORT_SOLID = [MATS.stone, MATS.timber, MATS.timberDark, MATS.glass, MATS.steel];

class Kit {
  parts = new Map<MatKey, THREE.BufferGeometry[]>();
  add(key: MatKey, g: THREE.BufferGeometry, m: THREE.Matrix4) {
    const gg = (g.index ? g.toNonIndexed() : g.clone()).applyMatrix4(m);
    for (const k of Object.keys(gg.attributes)) if (k !== 'position' && k !== 'normal') gg.deleteAttribute(k);
    let list = this.parts.get(key);
    if (!list) this.parts.set(key, (list = []));
    list.push(gg);
  }
  build() {
    const g = new THREE.Group();
    for (const [key, list] of this.parts) {
      const mesh = new THREE.Mesh(mergeGeometries(list)!, MATS[key]);
      mesh.castShadow = key !== 'glass';
      mesh.receiveShadow = true;
      g.add(mesh);
    }
    return g;
  }
}

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const at = (base: THREE.Matrix4, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) =>
  base.clone().multiply(new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz)), new THREE.Vector3(1, 1, 1)));

/** A chalet: stone plinth, timber walls, steep snow-loaded gable roof, lit windows, chimney. */
function chalet(kit: Kit, base: THREE.Matrix4, w: number, d: number, floors: number, rand: () => number) {
  const plinth = 1.1, storey = 2.9;
  const wallH = floors * storey;
  kit.add('stone', box(w + 0.3, plinth, d + 0.3), at(base, 0, plinth / 2 - 0.4, 0));
  kit.add('timber', box(w, wallH, d), at(base, 0, plinth + wallH / 2 - 0.4, 0));
  // Corner posts and a floor band in darker timber.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) kit.add('timberDark', box(0.3, wallH, 0.3), at(base, sx * w / 2, plinth + wallH / 2 - 0.4, sz * d / 2));
  for (let f = 1; f < floors; f++) kit.add('timberDark', box(w + 0.1, 0.25, d + 0.1), at(base, 0, plinth + f * storey - 0.4, 0));
  // Windows: a row per floor on the long sides, two on each gable end.
  const top = plinth + wallH - 0.4;
  for (let f = 0; f < floors; f++) {
    const y = plinth + f * storey + 1.4 - 0.4;
    const n = Math.max(2, Math.floor(w / 2.6));
    for (let i = 0; i < n; i++) {
      const x = (i - (n - 1) / 2) * (w / n);
      if (rand() < 0.2) continue;
      for (const sz of [-1, 1]) kit.add('glass', box(1.1, 1.2, 0.08), at(base, x, y, sz * (d / 2 + 0.03)));
    }
    for (const sx of [-1, 1]) for (const z of [-d / 4, d / 4]) kit.add('glass', box(0.08, 1.2, 1.0), at(base, sx * (w / 2 + 0.03), y, z));
  }
  // Gable roof along x, ~40° pitch, generous overhang. Snow lies thick on top.
  const pitch = THREE.MathUtils.degToRad(40);
  const half = d / 2 + 0.9;
  const slab = half / Math.cos(pitch);
  const rise = Math.tan(pitch) * half;
  for (const sz of [-1, 1]) {
    const cz = sz * half / 2, cy = top + rise / 2;
    kit.add('roof', box(w + 1.6, 0.3, slab), at(base, 0, cy, cz, sz * pitch));
    kit.add('snow', box(w + 1.8, 0.45, slab + 0.15), at(base, 0, cy + 0.34 / Math.cos(pitch), cz, sz * pitch));
  }
  // Gable end triangles (timber).
  const tri = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(0, rise * (d / 2) / half)]);
  const gable = new THREE.ExtrudeGeometry(tri, { depth: 0.2, bevelEnabled: false }).rotateY(Math.PI / 2);
  for (const sx of [-1, 1]) kit.add('timber', gable, at(base, sx * w / 2 - 0.1, top, 0));
  // Chimney.
  const cx = (rand() - 0.5) * w * 0.5;
  kit.add('stone', box(0.9, 2.2, 0.9), at(base, cx, top + rise * 0.7, d * 0.12));
  kit.add('snow', box(1.05, 0.25, 1.05), at(base, cx, top + rise * 0.7 + 1.2, d * 0.12));
  // Snow piled against the walls (cleared from the doors).
  for (const sz of [-1, 1]) kit.add('snow', new THREE.CylinderGeometry(0.9, 1.3, w * 0.9, 8, 1).rotateZ(Math.PI / 2).scale(1, 0.55, 0.8), at(base, 0, -0.15, sz * (d / 2 + 0.5)));
  return { w: w + 0.3, h: plinth + wallH + rise, d: d + 0.3 };
}

export interface Resort {
  group: THREE.Group;
  update(dt: number): void;
}

export function buildResort(
  ground: (x: number, z: number) => number,
  world: RAPIER_NS.World,
  R: typeof RAPIER_NS,
  solids: Map<number, SolidKind>,
): Resort {
  const group = new THREE.Group();
  const kit = new Kit();
  const rand = mulberry32(2026);
  const collide = (m: THREE.Matrix4, hw: number, hh: number, hd: number) => {
    const p = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3();
    m.decompose(p, q, s);
    const c = world.createCollider(R.ColliderDesc.cuboid(hw, hh, hd).setTranslation(p.x, p.y + hh - 0.4, p.z).setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }));
    solids.set(c.handle, 'wall');
  };
  const placeBuilding = (x: number, z: number, yaw: number, w: number, d: number, floors: number) => {
    // Sit on the lowest corner so no corner floats.
    let y = Infinity;
    for (const [dx, dz] of [[-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2], [0, 0]]) {
      const c = Math.cos(yaw), s = Math.sin(yaw);
      y = Math.min(y, ground(x + dx * c + dz * s, z - dx * s + dz * c));
    }
    const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(1, 1, 1));
    const size = chalet(kit, m, w, d, floors, rand);
    collide(m, size.w / 2, (size.h * 0.8) / 2, size.d / 2);
  };

  // Base lodge: big, three storeys, facing up the run, at the left of the finish area.
  placeBuilding(-92, 812, 0.12, 30, 14, 3);
  placeBuilding(-58, 842, 0.5, 12, 9, 2);
  // Chalets scattered round the valley.
  let n = 0, guard = 0;
  while (n < 14 && guard++ < 400) {
    const x = (rand() - 0.5) * 640, z = 770 + rand() * 330;
    if (Math.abs(x) < 70 && z < 900) continue; // keep the run-out and lift station clear
    if (Math.hypot(x + 92, z - 812) < 34) continue;
    // Not on steep ground.
    const s = Math.abs(ground(x + 5, z) - ground(x - 5, z)) + Math.abs(ground(x, z + 5) - ground(x, z - 5));
    if (s > 4) continue;
    placeBuilding(x, z, rand() * Math.PI, 8 + rand() * 6, 6 + rand() * 3, rand() < 0.4 ? 2 : 1);
    n++;
  }

  // ------------------------------------------------------------- chairlift
  const LX = 60; // lift line, just right of the run
  const z0 = 726, z1 = -52; // bottom and top bullwheels
  const towerH = 10, gauge = 1.7;
  const nTowers = 13;
  const tops: THREE.Vector3[] = [];
  const steel = new THREE.CylinderGeometry(0.28, 0.36, towerH, 8).translate(0, towerH / 2, 0);
  const arm = box(gauge * 2 + 1.2, 0.3, 0.35);
  const sheave = box(0.25, 0.5, 2.2);
  for (let i = 0; i <= nTowers + 1; i++) {
    const z = THREE.MathUtils.lerp(z0, z1, i / (nTowers + 1));
    const y = ground(LX, z);
    const end = i === 0 || i === nTowers + 1;
    const h = end ? 5.5 : towerH;
    tops.push(new THREE.Vector3(LX, y + h, z));
    const m = new THREE.Matrix4().makeTranslation(LX, y - 0.5, z);
    if (end) {
      // Terminal: a station hut with the bullwheel on top.
      kit.add('timberDark', box(8, 4, 7), at(m, 0, 2, 0));
      kit.add('roof', box(9, 0.4, 8), at(m, 0, 4.2, 0));
      kit.add('snow', box(9.2, 0.35, 8.2), at(m, 0, 4.55, 0));
      kit.add('steel', new THREE.CylinderGeometry(gauge + 0.3, gauge + 0.3, 0.4, 24), at(m, 0, h + 0.5, 0));
      kit.add('steel', box(0.8, h - 4, 0.8), at(m, 0, 4 + (h - 4) / 2, 0));
      collide(m, 4, 2.2, 3.5);
    } else {
      kit.add('steel', steel, m);
      kit.add('steel', arm, at(m, 0, h + 0.5, 0));
      for (const sx of [-1, 1]) kit.add('steel', sheave, at(m, sx * gauge, h + 0.15, 0));
      // A steel post you can wrap yourself round, like a trunk.
      solids.set(world.createCollider(R.ColliderDesc.cylinder(towerH / 2, 0.4).setTranslation(LX, y - 0.5 + towerH / 2, z)).handle, 'tree');
    }
  }
  // Haul rope: up on +x, down on -x, sagging a little between towers.
  const path = (side: number) => {
    const pts: THREE.Vector3[] = [];
    for (let i = 0; i < tops.length - 1; i++) {
      const a = tops[i], b = tops[i + 1];
      for (let k = 0; k < 12; k++) {
        const t = k / 12;
        const p = a.clone().lerp(b, t);
        p.y -= Math.sin(t * Math.PI) * 0.9;
        p.x += side * gauge;
        pts.push(p);
      }
    }
    const last = tops[tops.length - 1].clone();
    last.x += side * gauge;
    pts.push(last);
    return pts;
  };
  const up = path(1), down = path(-1).reverse();
  for (const pts of [up, down]) {
    const curve = new THREE.CatmullRomCurve3(pts);
    kit.add('steel', new THREE.TubeGeometry(curve, pts.length * 2, 0.035, 4), new THREE.Matrix4());
  }
  // One loop: up the +x side, round the top wheel, down the -x side.
  const loop = [...up, ...down];
  const segLen: number[] = [];
  let total = 0;
  for (let i = 0; i < loop.length; i++) {
    const d = loop[i].distanceTo(loop[(i + 1) % loop.length]);
    segLen.push(d);
    total += d;
  }
  const chairGeo = mergeGeometries([
    box(0.07, 2.3, 0.07).translate(0, -1.15, 0),
    box(1.9, 0.1, 0.55).translate(0, -2.3, 0.05),
    box(1.9, 0.55, 0.07).translate(0, -2.0, -0.22),
    box(1.9, 0.05, 0.05).translate(0, -2.75, 0.45),
  ].map((g) => g.toNonIndexed()))!;
  const nChairs = Math.floor(total / 15);
  const chairs = new THREE.InstancedMesh(chairGeo, MATS.seat, nChairs);
  chairs.castShadow = true;
  chairs.frustumCulled = false;
  group.add(chairs);
  const speed = 2.3; // m/s, a fixed-grip double
  let t0 = 0;
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const one = new THREE.Vector3(1, 1, 1);
  const p = new THREE.Vector3();
  const yAxis = new THREE.Vector3(0, 1, 0);
  const sample = (s: number) => {
    s = ((s % total) + total) % total;
    let i = 0;
    while (s > segLen[i]) { s -= segLen[i]; i = (i + 1) % loop.length; }
    const a = loop[i], b = loop[(i + 1) % loop.length];
    p.copy(a).lerp(b, s / segLen[i]);
    return Math.atan2(b.x - a.x, b.z - a.z);
  };
  const update = (dt: number) => {
    t0 += dt * speed;
    for (let i = 0; i < nChairs; i++) {
      const yaw = sample(t0 + (i * total) / nChairs);
      q.setFromAxisAngle(yAxis, yaw);
      m.compose(p, q, one);
      chairs.setMatrixAt(i, m);
    }
    chairs.instanceMatrix.needsUpdate = true;
  };
  update(0);

  group.add(kit.build());
  return { group, update };
}
