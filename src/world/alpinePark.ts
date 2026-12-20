import * as THREE from 'three';
import { fbm } from './noise';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Rail } from '../rider/rider';
import { Halfpipe, pipeWallGeometry } from '../rider/pipe';
import { createForest, createWalls, makeSnowTextures } from './scenery';
import { buildMountain } from './mountain';
import { addSnowSparkle } from './sparkle';
import { SKY } from './sky';
import { bakeSnowShade, whiteColors } from './terrainShade';
import { addDetailSet, addTriplanarRock, applyTextureSet, type PhotoAssets } from './photoAssets';

const isTouch = matchMedia('(pointer: coarse)').matches;

type Rapier = typeof RAPIER_NS;

/**
 * ALPINE PARK: a second trail. One shaped snow heightfield (the jumps, landings,
 * hip, side hits and wind lip are part of the same surface, so there are no
 * seams) with rails, boxes, a wall ride and a tree island as separate pieces.
 *
 * Same slope frame as the run (testSlope.ts): +x across the hill, +y out of
 * the snow, +z down the fall line, tilted by PARK.angleDeg. It exposes the same
 * API the game uses on the run (rails, pipes, kickers, worldToSlope, ...).
 *
 * Lanes (slope-space x): A = jump line (left), B = rail and box line (middle),
 * C = creative / natural line (right). Shared entry at the top, shared runout.
 */
export const PARK = {
  name: 'ALPINE PARK',
  angleDeg: 14,
  /** Feature length down the fall line (m). The park's snow runs out at `length + runout`. */
  length: 430,
  /** Matches the valley walls and the run's mountain sink. */
  width: 80,
  /** Flat-ish runout beyond the last feature (m). Ends where the run's terrain does. */
  runout: 190,
  /** Where the timed run ends (slope z). */
  finishZ: 460,
};

export const LANE_X = { A: -24, B: 0, C: 24 };

/** The jump's ramp curve: height grows as t^LIP_CURVE, as on the run's kickers. */
const LIP_CURVE = 1.6;
const RUNOUT_BLEND = 24;

/**
 * A ramp feature. Travel is along +u (the direction `ang` turns from straight
 * down the fall line, positive toward +x); `hw` is the half width across it.
 * Ramp rises over L to a lip H; the snow falls away behind the lip, a gap of
 * `gap` metres is air, then a dug landing of length `Ll` drops `dig` metres
 * below the run and flattens out again over 22 m.
 */
export interface Kicker {
  x: number;
  z: number;
  hw: number;
  L: number;
  H: number;
  gap: number;
  Ll: number;
  dig: number;
  ang?: number;
}

/** Lane A: three progressive jumps, each bigger than the last. */
// Lip height over ramp length is about 0.25 (the run's kickers are 0.2 to 0.26):
// a longer, lower ramp throws you flat and back onto the landing lip.
const JUMPS: Kicker[] = [
  { x: LANE_X.A, z: 60, hw: 5, L: 6, H: 1.5, gap: 6, Ll: 28, dig: 3.4 }, // Jump 1, medium
  { x: LANE_X.A, z: 150, hw: 6, L: 7, H: 1.8, gap: 7, Ll: 34, dig: 4.2 }, // Jump 2, large
  { x: LANE_X.A, z: 244, hw: 7, L: 8, H: 2.2, gap: 8, Ll: 38, dig: 4.8 }, // Jump 3, XL
];
/** Lane A side hits, on the inside edge of the line (rideable alternatives). */
const SIDE_HITS_A: Kicker[] = [44, 134, 234].map((z) => ({ x: -8, z, hw: 3.5, L: 4, H: 0.7, gap: 4, Ll: 6, dig: 0.6 }));
/** Lane C: a hip (angled, redirects your jump), a transfer kicker, side hits and a wind lip. */
const HIP: Kicker = { x: LANE_X.C, z: 60, hw: 6, L: 7, H: 1.5, gap: 6, Ll: 14, dig: 1.2, ang: THREE.MathUtils.degToRad(-25) };
const TRANSFER: Kicker = { x: 30, z: 200, hw: 5, L: 8, H: 1.8, gap: 6, Ll: 16, dig: 2.2, ang: THREE.MathUtils.degToRad(-30) };
const SIDE_HITS_C: Kicker[] = [110, 250].map((z) => ({ x: 34, z, hw: 3.5, L: 4, H: 0.7, gap: 4, Ll: 6, dig: 0.6 }));
const WIND_LIP: Kicker = { x: 18, z: 385, hw: 4, L: 5, H: 0.8, gap: 5, Ll: 10, dig: 0.8 };
const ALL_KICKERS: Kicker[] = [...JUMPS, ...SIDE_HITS_A, HIP, TRANSFER, ...SIDE_HITS_C, WIND_LIP];

/** Wall ride: a quarterpipe-style wall on the +x side of lane C, riding on its own physics. */
const WALL = { x: LANE_X.C, z: 150, length: 14, flat: 1.5, radius: 3.5 };
const WALL_OPTS = { left: false, taperIn: 3, taperOut: 3, deck: 1, captureOpen: 2.5, speedCheck: false };

/** Tree island in lane C: ride around it, left (lane B) or right (the edge). */
const ISLAND = { x: 30, z: 340, r: 6.5 };

/** Rails and boxes in lane B: [kind, x, z, ...] */
const RAIL_FLAT = { z: 100, len: 12, h: 0.5 };
const RAIL_DOWN = { z: 180, len: 14, hf: 0.55, hb: 0.15 };
const RAINBOW = { z: 260, len: 16, n: 4, base: 0.12, peak: 1.1 };
const FLAT_DOWN = { z: 296, flatLen: 6, downLen: 10, hf: 0.45, hb: 0.1 };

/** Smooth step with the same shape as THREE's, for quick local use. */
const ss = (e0: number, e1: number, x: number) => THREE.MathUtils.smoothstep(x, e0, e1);

/** Height contribution of one ramp feature at (x, z), in slope space. */
export function kickerHeight(k: Kicker, x: number, z: number): number {
  const A = k.ang ?? 0;
  const s = Math.sin(A), c = Math.cos(A);
  const dx = x - k.x, dz = z - k.z;
  const u = dx * s + dz * c; // along travel
  const v = dx * c - dz * s; // across travel
  const across = 1 - ss(k.hw, k.hw + 6, Math.abs(v));
  if (across <= 0 || u < 0) return 0;
  const { L, H, gap, Ll, dig } = k;
  const back = 0.9 * H;
  const knuckle = L + gap;
  let y: number;
  if (u <= L) y = H * Math.pow(u / L, LIP_CURVE);
  else if (u <= L + back) y = H * (1 - ss(0, 1, (u - L) / back));
  else if (u <= knuckle) y = 0;
  else {
    const w = u - knuckle;
    if (w <= Ll) y = -dig * ss(0, 1, w / Ll);
    else if (w <= Ll + 22) y = -dig * (1 - ss(0, 1, (w - Ll) / 22));
    else y = 0;
  }
  return y * across;
}

/** Bounding box (slope space) of a ramp feature, plus a margin for the approach. */
function footprint(k: Kicker): [number, number, number, number] {
  const A = k.ang ?? 0;
  const s = Math.sin(A), c = Math.cos(A);
  const uMax = k.L + k.gap + k.Ll + 24, hw = k.hw + 8;
  const pts: [number, number][] = [[-4, -hw], [-4, hw], [uMax, -hw], [uMax, hw]];
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [u, v] of pts) {
    const x = k.x + u * s + v * c;
    const z = k.z + u * c - v * s;
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  return [x0, x1, z0, z1];
}

/** Flat footprints: the terrain eases to flat under every feature so takeoffs, rails and boxes sit true. */
const FLAT: [number, number, number, number][] = [
  ...ALL_KICKERS.map(footprint),
  [WALL.x - 9, WALL.x + 9, WALL.z - 6, WALL.z + WALL.length + 6],
  [ISLAND.x - 10, ISLAND.x + 10, ISLAND.z - 10, ISLAND.z + 10],
  [LANE_X.B - 6, LANE_X.B + 6, RAIL_FLAT.z - 6, RAIL_FLAT.z + RAIL_FLAT.len + 6],
  [LANE_X.B - 6, LANE_X.B + 6, RAIL_DOWN.z - 6, RAIL_DOWN.z + RAIL_DOWN.len + 6],
  [LANE_X.B - 6, LANE_X.B + 6, RAINBOW.z - 6, RAINBOW.z + RAINBOW.len + 6],
  [LANE_X.B - 6, LANE_X.B + 6, FLAT_DOWN.z - 6, FLAT_DOWN.z + FLAT_DOWN.flatLen + FLAT_DOWN.downLen + 6],
  [-PARK.width / 2, PARK.width / 2, -30, 42], // entry: flat for the first 40 m, so the start and the first approach are true
];

/** Runout: the slope bends into a flat runout (world-flat), as on the run. */
function runoutShape(z: number, x: number) {
  const t = Math.tan(THREE.MathUtils.degToRad(PARK.angleDeg));
  const z0 = PARK.length - RUNOUT_BLEND;
  if (z <= z0) return 0;
  const edge = 1 - ss(PARK.width / 2 - 6, PARK.width / 2, Math.abs(x));
  if (z >= PARK.length) return (z - PARK.length) * t * edge;
  const u = (z - z0) / RUNOUT_BLEND;
  return RUNOUT_BLEND * t * (u * u * u - u * u) * edge;
}

/** Snow height (slope space) at x, z: rolling base, eased flat under the features, plus the features. */
export function parkHeight(x: number, z: number): number {
  // Groomed park: gentle rolls, not the run's big hills, so approaches stay true.
  const hills = (fbm(x * 0.011 + 3, z * 0.009, 3, 41) - 0.5) * 1.0;
  const tilt = Math.sin(z * 0.035 + 1.3) * x * 0.008;
  const rollers = (fbm(x * 0.06 + 5, z * 0.075, 2, 17) - 0.5) * 0.4;
  const fine = (fbm(x * 0.3, z * 0.3, 2, 29) - 0.5) * 0.05;
  let k = 1;
  for (const [x0, x1, z0, z1] of FLAT) {
    const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1);
    k = Math.min(k, ss(0, 10, Math.hypot(dx, dz)));
  }
  k *= ss(0, 25, z) * (1 - ss(PARK.length - RUNOUT_BLEND - 15, PARK.length - RUNOUT_BLEND, z));
  k *= 1 - ss(PARK.width / 2 - 6, PARK.width / 2, Math.abs(x));
  let h = (hills + tilt + rollers + fine) * k;
  for (const kk of ALL_KICKERS) h += kickerHeight(kk, x, z);
  return h + runoutShape(z, x);
}

type ColliderKind = 'box' | 'mesh' | 'none';

export class AlpinePark {
  readonly frame = new THREE.Group();
  readonly root = new THREE.Group();
  /** Grindable lines (lane B), in slope space as world points. */
  readonly rails: Rail[] = [];
  readonly pipes: Halfpipe[] = [];
  /** Jumps, for the approach camera: start and lip points (world) and half width. */
  readonly kickers: { start: THREE.Vector3; lip: THREE.Vector3; halfWidth: number }[] = [];
  /** Where the timed run ends (slope z). */
  readonly finishZ = PARK.finishZ;
  private railDefs: { mesh: THREE.Mesh; half: number; top: number; halfWidth: number; kind: 'rail' | 'box' }[] = [];
  private colliderMeshes: { mesh: THREE.Mesh; kind: ColliderKind; friction: number }[] = [];
  private snowTex = makeSnowTextures(0.06);
  private wallMat?: THREE.MeshStandardMaterial;
  private mountainMat?: THREE.MeshStandardMaterial;
  private forest?: ReturnType<typeof createForest>;
  /** The wall ride: one pipe, shared by its mesh and the rider's physics. */
  private wallPipe: Halfpipe;
  private mats = {
    snow: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      vertexColors: true,
      map: this.snowTex.map,
      normalMap: this.snowTex.normal,
      normalScale: new THREE.Vector2(0.7, 0.7),
    }),
    feature: new THREE.MeshStandardMaterial({
      color: 0xe4eefb,
      roughness: 0.7,
      normalMap: this.snowTex.normal,
      normalScale: new THREE.Vector2(0.25, 0.25),
    }),
    lip: new THREE.MeshStandardMaterial({ color: 0x5fb9e6, roughness: 0.6 }),
    rail: new THREE.MeshStandardMaterial({ color: 0x7d8a97, roughness: 0.3, metalness: 0.85 }),
    post: new THREE.MeshStandardMaterial({ color: 0x2b3440, roughness: 0.55, metalness: 0.4 }),
    box: new THREE.MeshStandardMaterial({ color: 0x89cff0, roughness: 0.45 }),
    boxTop: new THREE.MeshStandardMaterial({ color: 0x2a3440, roughness: 0.22, metalness: 0.15 }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x3b2c22, roughness: 0.9 }),
    crown: new THREE.MeshStandardMaterial({ color: 0x1f4a36, roughness: 0.85 }),
    sign: new THREE.MeshStandardMaterial({ color: 0x5fb9e6, roughness: 0.55 }),
  };

  constructor(private scene: THREE.Scene, private world: RAPIER_NS.World, private R: Rapier) {
    this.frame.rotation.x = THREE.MathUtils.degToRad(PARK.angleDeg);
    addSnowSparkle(this.mats.snow, SKY.sunDir);
    addSnowSparkle(this.mats.feature, SKY.sunDir, 30, 4);
    this.root.add(this.frame);
    scene.add(this.root);
    this.wallPipe = new Halfpipe(this.frame, WALL.x, WALL.z, WALL.length, WALL.flat, WALL.radius, WALL_OPTS);

    this.buildTerrain();
    this.buildJumps();
    this.buildLaneB();
    this.buildLaneC();
    this.buildSigns();
    this.buildScenery();
    this.buildMarkers();
    this.buildColliders();

    for (const k of [...JUMPS, HIP, TRANSFER, WIND_LIP]) {
      const A = k.ang ?? 0;
      this.kickers.push({
        start: this.frame.localToWorld(new THREE.Vector3(k.x, 0, k.z)),
        lip: this.frame.localToWorld(new THREE.Vector3(k.x + k.L * Math.sin(A), k.H, k.z + k.L * Math.cos(A))),
        halfWidth: k.hw,
      });
    }
    for (const r of this.railDefs) {
      this.rails.push({
        a: r.mesh.localToWorld(new THREE.Vector3(0, r.top, -r.half)),
        b: r.mesh.localToWorld(new THREE.Vector3(0, r.top, r.half)),
        halfWidth: r.halfWidth,
        kind: r.kind,
      });
    }
    this.pipes.push(this.wallPipe);
  }

  /** Convert a slope-space point to world space. */
  worldToSlope(p: THREE.Vector3): THREE.Vector3 {
    return this.frame.worldToLocal(p.clone());
  }
  slopeToWorld(x: number, y: number, z: number): THREE.Vector3 {
    this.root.updateMatrixWorld(true);
    return this.frame.localToWorld(new THREE.Vector3(x, y, z));
  }

  /** World-space direction pointing straight down the fall line. */
  get downhill(): THREE.Vector3 {
    return new THREE.Vector3(0, 0, 1).applyQuaternion(this.frame.quaternion).normalize();
  }

  /** Height (world y) of the flat runout at the bottom. */
  get bottomY(): number {
    return -PARK.length * Math.sin(THREE.MathUtils.degToRad(PARK.angleDeg));
  }

  update(_dt: number, eye?: THREE.Vector3) {
    if (eye) this.forest?.updateLod(eye);
  }

  // ---------------------------------------------------------------- builders

  private add(mesh: THREE.Mesh, parent: THREE.Object3D, kind: ColliderKind, friction = 0.05) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    if (kind !== 'none') this.colliderMeshes.push({ mesh, kind, friction });
    return mesh;
  }

  /** The whole park surface as one heightfield: visible mesh and trimesh collider share it. */
  private buildTerrain() {
    const cell = isTouch ? 1.25 : 1.0;
    const zStart = -20;
    const zLen = PARK.length + PARK.runout + 30 - zStart;
    const W = PARK.width;
    const geo = new THREE.PlaneGeometry(W, zLen, Math.round(W / cell), Math.round(zLen / cell));
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, zStart + zLen / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, parkHeight(pos.getX(i), pos.getZ(i)));
    geo.computeVertexNormals();
    bakeSnowShade(geo, { cavity: 1.4 });
    const slab = new THREE.Mesh(geo, this.mats.snow);
    setUvFromXZ(slab, 3);
    this.add(slab, this.frame, 'mesh').castShadow = false;
    // Solid base below the snow so nothing can slip through a seam (sits under the deepest landing).
    const base = new THREE.Mesh(whiteColors(new THREE.BoxGeometry(W, 4, zLen)), this.mats.snow);
    base.position.set(0, -9, zStart + zLen / 2);
    this.frame.add(base);
    base.castShadow = false;
  }

  /** Lane A: the jumps' lip strips (the shape is in the terrain). */
  private buildJumps() {
    for (const k of [...JUMPS, HIP, TRANSFER, WIND_LIP]) this.lipStrip(k);
  }

  private lipStrip(k: Kicker) {
    const A = k.ang ?? 0;
    const tilt = Math.atan((LIP_CURVE * k.H) / k.L);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(2 * k.hw, 0.08, 0.5), this.mats.lip);
    strip.rotation.set(-tilt, A, 0, 'YXZ');
    strip.position.set(k.x + k.L * Math.sin(A), k.H + 0.04, k.z + k.L * Math.cos(A));
    strip.castShadow = false;
    this.frame.add(strip);
  }

  /** Lane B: flat rail, down rail, a rainbow rail (four straight segments) and a flat-down box. */
  private buildLaneB() {
    const x = LANE_X.B;
    this.rail(x, RAIL_FLAT.z, RAIL_FLAT.len, RAIL_FLAT.h, RAIL_FLAT.h);
    this.rail(x, RAIL_DOWN.z, RAIL_DOWN.len, RAIL_DOWN.hf, RAIL_DOWN.hb);
    const seg = RAINBOW.len / RAINBOW.n;
    const y = (t: number) => RAINBOW.base + RAINBOW.peak * Math.sin(Math.PI * t);
    for (let i = 0; i < RAINBOW.n; i++) {
      this.rail(x, RAINBOW.z + i * seg, seg, y(i / RAINBOW.n), y((i + 1) / RAINBOW.n));
    }
    this.box(x, FLAT_DOWN.z, 3.6, FLAT_DOWN.flatLen, FLAT_DOWN.hf, FLAT_DOWN.hf);
    this.box(x, FLAT_DOWN.z + FLAT_DOWN.flatLen, 3.6, FLAT_DOWN.downLen, FLAT_DOWN.hf, FLAT_DOWN.hb);
  }

  /** Lane C: the wall ride (its own pipe physics, see the constructor) and the tree island. */
  private buildLaneC() {
    const wall = new THREE.Mesh(pipeWallGeometry(this.wallPipe), this.mats.feature);
    this.add(wall, this.frame, 'mesh', 0.04);
    // Tree island: a ring of conifers round a clearing. Trunks are colliders, so the rider rides round them.
    const n = 16;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + (i % 2) * 0.12;
      const r = ISLAND.r + Math.sin(i * 2.3) * 1.0;
      const x = ISLAND.x + Math.cos(a) * r;
      const z = ISLAND.z + Math.sin(a) * r;
      const y = parkHeight(x, z);
      const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.44, 3.2, 0.44), this.mats.trunk);
      trunk.position.set(x, y + 1.6, z);
      this.add(trunk, this.frame, 'box', 0.5);
      const crown = new THREE.Mesh(new THREE.ConeGeometry(1.4, 4.4, 7), this.mats.crown);
      crown.position.set(x, y + 4.4, z);
      crown.castShadow = true;
      this.frame.add(crown);
    }
  }

  /** Lane signs at the top, on the left, centre and right edges. Visual only. */
  private buildSigns() {
    const labels: [number, string][] = [
      [-PARK.width / 2 + 4, 'A  JUMP LINE'],
      [LANE_X.B, 'B  RAIL & BOX'],
      [PARK.width / 2 - 4, 'C  CREATIVE / NATURAL'],
    ];
    for (const [x, text] of labels) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.4, 6), this.mats.post);
      post.position.set(x, 1.2, -6);
      this.frame.add(post);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(6, 0.8), new THREE.MeshBasicMaterial({ map: makeTextTexture(text), transparent: true }));
      board.position.set(x, 2.3, -6.05);
      this.frame.add(board);
    }
  }

  private buildScenery() {
    const { length, width } = PARK;
    const half = width / 2;
    const zEnd = length + PARK.runout + 30;

    const wallMat = (this.wallMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      normalMap: this.snowTex.normal,
      normalScale: new THREE.Vector2(0.35, 0.35),
    }));
    addSnowSparkle(wallMat, SKY.sunDir);
    for (const wall of createWalls(half, -70, zEnd + 20, wallMat)) {
      setUvFromXZ(wall, 4);
      this.add(wall, this.frame, 'mesh', 0.06).castShadow = false;
    }

    this.root.updateMatrixWorld(true);
    const forest = createForest(isTouch ? 850 : 1400, half, -60, zEnd + 20, (x, y, z) => this.frame.localToWorld(new THREE.Vector3(x, y, z)));
    this.root.add(forest);
    this.forest = forest;
    if (isTouch) forest.lodDist = 35;

    // Mountain all around to the horizon, sunk under the park like the run's.
    const mtn = buildMountain({ lowDetail: isTouch });
    this.mountainMat = mtn.material;
    addSnowSparkle(mtn.material, SKY.sunDir, 22, 4);
    this.scene.add(mtn.mesh, mtn.forest);
    this.world.createCollider(
      this.R.ColliderDesc.trimesh(mtn.collider.vertices, mtn.collider.indices, this.R.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setFriction(0.06)
        .setFrictionCombineRule(this.R.CoefficientCombineRule.Min),
    );
  }

  /** Orange-blue boundary poles and dye lines on both edges, as on the run. */
  private buildMarkers() {
    const { length, width } = PARK;
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.8, 6);
    poleGeo.translate(0, 0.9, 0);
    const n = Math.floor(length / 16) * 2;
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x5fb9e6, roughness: 0.5 }), n);
    poles.castShadow = true;
    const m = new THREE.Matrix4();
    let i = 0;
    this.root.updateMatrixWorld(true);
    for (let z = 8; z < length && i < n; z += 16) {
      for (const side of [-1, 1]) {
        const p = this.frame.localToWorld(new THREE.Vector3(side * (width / 2 - 1), 0, z));
        m.makeTranslation(p.x, p.y, p.z);
        poles.setMatrixAt(i++, m);
      }
    }
    poles.count = i;
    this.root.add(poles);

    const dye = new THREE.MeshBasicMaterial({ color: 0x3a8dff, transparent: true, opacity: 0.55, depthWrite: false });
    for (const side of [-1, 1]) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.35, length), dye);
      line.rotation.x = -Math.PI / 2;
      line.position.set(side * (width / 2 - 2.5), 0.02, length / 2);
      this.frame.add(line);
    }
  }

  /** Round steel rail, as on the run: a hidden collision bar plus visible tube and posts. */
  private rail(x: number, z: number, length: number, frontH: number, backH: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const pitch = Math.atan2(backH - frontH, length);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, length), this.mats.rail);
    bar.position.set(0, (frontH + backH) / 2, length / 2);
    bar.rotation.x = -pitch;
    this.add(bar, g, 'box', 0.02);
    bar.visible = false;
    const vis = new THREE.Group();
    vis.position.copy(bar.position);
    vis.rotation.copy(bar.rotation);
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, length, 16).rotateX(Math.PI / 2), this.mats.rail);
    tube.position.y = 0.025;
    vis.add(tube);
    for (const end of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.055, 12, 8), this.mats.rail);
      cap.position.set(0, 0.025, (end * length) / 2);
      vis.add(cap);
    }
    vis.traverse((o) => { o.castShadow = true; o.receiveShadow = true; });
    g.add(vis);
    this.railDefs.push({ mesh: bar, half: length / 2, top: 0.08, halfWidth: 0.08, kind: 'rail' });
    for (const t of [0.08, 0.5, 0.92]) {
      const h = frontH + (backH - frontH) * t;
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.06, h, 10), this.mats.post);
      post.position.set(0, h / 2, length * t);
      this.add(post, g, 'none');
    }
    this.frame.add(g);
  }

  /** A box rail: top runs from `hf` to `hb` above the snow (flat when equal). */
  private box(x: number, z: number, width: number, length: number, hf: number, hb: number) {
    const thick = 0.7;
    const pitch = Math.atan2(hb - hf, length);
    const top = (hf + hb) / 2;
    const m = this.mats;
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, thick, length), [m.box, m.box, m.boxTop, m.box, m.box, m.box]);
    mesh.position.set(x, top - (thick / 2) * Math.cos(pitch), z + length / 2);
    mesh.rotation.x = -pitch;
    this.add(mesh, this.frame, 'box', 0.03);
    this.railDefs.push({ mesh, half: length / 2, top: thick / 2, halfWidth: width / 2, kind: 'box' });
  }

  /** Visible park snow only: photo textures swap in when they load, as on the run. */
  applyPhotoAssets(a: PhotoAssets) {
    if (a.snow) {
      addDetailSet(this.mats.snow, a.snow, 3 / a.snow.info.meters, { normal: 1.1, color: 0.8, roughness: 0.95, alt: isTouch ? undefined : a.snow2, altPatch: 0.12 });
      addDetailSet(this.mats.feature, a.snow, 1 / a.snow.info.meters, { normal: 0.4, color: 0.35, roughness: 0.8 });
      if (this.wallMat) applyTextureSet(this.wallMat, a.snow2 ?? a.snow, 4, { normalScale: 0.8, roughness: 1 });
    }
    if (a.rock) {
      if (this.wallMat) addTriplanarRock(this.wallMat, a.rock, 6);
      if (this.mountainMat && !isTouch) addTriplanarRock(this.mountainMat, a.rock, 14);
    }
  }

  private buildColliders() {
    this.root.updateMatrixWorld(true);
    const R = this.R;
    for (const { mesh, kind, friction } of this.colliderMeshes) {
      const pos = new THREE.Vector3();
      const quat = new THREE.Quaternion();
      const scl = new THREE.Vector3();
      mesh.matrixWorld.decompose(pos, quat, scl);
      let desc: RAPIER_NS.ColliderDesc;
      if (kind === 'box') {
        const p = (mesh.geometry as THREE.BoxGeometry).parameters;
        desc = R.ColliderDesc.cuboid((p.width * scl.x) / 2, (p.height * scl.y) / 2, (p.depth * scl.z) / 2)
          .setTranslation(pos.x, pos.y, pos.z)
          .setRotation({ x: quat.x, y: quat.y, z: quat.z, w: quat.w });
      } else {
        const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        const merged = geo.index ? geo : indexSequential(geo);
        const verts = new Float32Array(merged.getAttribute('position').array as ArrayLike<number>);
        const idx = new Uint32Array(merged.index!.array as ArrayLike<number>);
        desc = R.ColliderDesc.trimesh(verts, idx, R.TriMeshFlags.FIX_INTERNAL_EDGES);
      }
      desc.setFriction(friction).setFrictionCombineRule(R.CoefficientCombineRule.Min);
      this.world.createCollider(desc);
    }
  }
}

// ------------------------------------------------------------------ helpers

function indexSequential(geo: THREE.BufferGeometry) {
  const n = geo.getAttribute('position').count;
  const idx = new Uint32Array(n);
  for (let i = 0; i < n; i++) idx[i] = i;
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  return geo;
}

function setUvFromXZ(mesh: THREE.Mesh, scale: number) {
  const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const uv = mesh.geometry.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / scale, pos.getZ(i) / scale);
  uv.needsUpdate = true;
}

function makeTextTexture(text: string) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(20, 30, 40, 0.75)';
  g.fillRect(0, 0, 1024, 128);
  g.fillStyle = '#89cff0';
  g.font = "italic 800 80px 'Barlow Condensed', Arial Black, Arial, sans-serif";
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 512, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
