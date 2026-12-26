import { JUMP_CONFIG, SLOWMO_CONFIG } from '../config/tuning';
import type { CloseCallProp } from '../game/closeCall';
import type { SolidKind } from '../rider/splat';
import type { Crown } from '../camera/chaseCamera';
import { SMALL_TREE, SmallTree, SmallTrees } from './smallTrees';
import { dressRun } from './lanterns';
import { spruce } from './trees';
import * as THREE from 'three';
import { fbm } from './noise';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Rail, Rider } from '../rider/rider';
import { Halfpipe, pipeWallGeometry } from '../rider/pipe';
import { forestShade } from './forestShade';
import { addForestContact } from './forestContact';
import { createForest, createWalls, wallHeight } from './scenery';
import { boughSkin, boxSideTexture, boxTopSkin, buildRiddenLines, gridHeight, inMetres, makeSnowTextures, padSkin, railSkin, SNOW_TILE, stoneSkin, timberSkin } from './surfaces';
import { buildMountain } from './mountain';
import { addPowderLook, clearOf, drifted, GROUND_ORDER, Powder } from './powder';
import { bakeSnowShade, whiteColors } from './terrainShade';
import { addTriplanarRock, applyTextureSet, type PhotoAssets } from './photoAssets';

const isTouch = matchMedia('(pointer: coarse)').matches;

type Rapier = typeof RAPIER_NS;

/**
 * ALPINE PARK: a second trail. One shaped snow heightfield (the jumps, landings,
 * hip, side hits and wind lip are part of the same surface, so there are no
 * seams) with rails, boxes, a wall ride and tree gates as separate pieces.
 *
 * Same slope frame as the run (testSlope.ts): +x across the hill, +y out of
 * the snow, +z down the fall line, tilted by PARK.angleDeg. It exposes the same
 * API the game uses on the run (rails, pipes, kickers, worldToSlope, ...).
 *
 * A winding jump line links three glades, with alternate features on either bank.
 */
export const PARK = {
  name: 'ALPINE PARK',
  angleDeg: JUMP_CONFIG.slopeDeg,
  /** Feature length down the fall line (m). The park's snow runs out at `length + runout`. */
  length: 635,
  /** Matches the valley walls and the run's mountain sink. */
  width: 80,
  /** Flat-ish runout beyond the last feature (m). */
  runout: 85,
  /** Where the timed run ends (slope z). */
  finishZ: 640,
};

/** The jump's ramp curve: height grows as t^LIP_CURVE, as on the run's kickers. */
const LIP_CURVE = 1.6;
const RUNOUT_BLEND = 10;

/**
 * A ramp feature. Travel is along +u (the direction `ang` turns from straight
 * down the fall line, positive toward +x); `hw` is the half width across it.
 * Ramp rises over L to a lip H; the snow falls away behind the lip, a gap of
 * `gap` metres is air, then a dug landing of length `Ll` drops `dig` metres
 * below the run and eases back toward the run over a pitch-limited exit.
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
  step?: number;
}

// Straight takeoffs on both 1 m and 1.25 m grids. Speed is measured 20 m uphill.
const JUMPS = [
  { name: 'Medium', x: 0, z: 55, hw: 5, L: 10, H: 2.5, gap: 13, Ll: 32, dig: 3.6, speed: 13 },
  { name: 'Large', x: 12, z: 180, hw: 6, L: 15, H: 3.75, gap: 20, Ll: 40, dig: 4.6, speed: 17 },
  { name: 'XL', x: -10, z: 315, hw: 7, L: 15, H: 3.95, gap: 26, Ll: 46, dig: 5.5, speed: 20 },
  { name: 'Step-down', x: 5, z: 465, hw: 8, L: 20, H: 5, gap: 32, Ll: 57, dig: 6.6, step: 2.5, speed: 23 },
];
const HIP = { name: 'Hip', speed: 13, x: 21, z: 60, hw: 5, L: 10, H: 2.5, gap: 12, Ll: 30, dig: 3, ang: 0.18 };
const TRANSFER = { name: 'Transfer', speed: 16, x: -28, z: 202, hw: 5, L: 10, H: 2.5, gap: 18, Ll: 36, dig: 4, ang: 0.32 };
const SIDE_HITS = [
  { x: -26, z: 125 }, { x: 29, z: 275 }, { x: -28, z: 430 },
].map(p => ({ ...p, name: 'Side hit ' + p.z, speed: 12, hw: 3, L: 5, H: 1.25, gap: 9, Ll: 28, dig: 2 }));
export const ALL_KICKERS: (Kicker & { name: string; speed: number })[] = [...JUMPS, HIP, TRANSFER, ...SIDE_HITS].map(k => ({ ...k,
  dig: ((k as Kicker).step ?? 0) + Math.tan(THREE.MathUtils.degToRad(JUMP_CONFIG.landingDeg - PARK.angleDeg)) * k.Ll * 0.8,
}));

// Avoid an uphill exit on the pitched section; the final runout blends separately.
function recovery(k: Kicker) {
  // The final exit uses a longer constant-grade middle to clear the runout.
  if (k.step) return 51;
  return Math.max(24, 1.5 * k.dig / (Math.tan(THREE.MathUtils.degToRad(PARK.angleDeg)) * 0.88));
}

const first = ALL_KICKERS[0];
const bottom = first.z + first.L + first.gap + first.Ll;
const pitch = THREE.MathUtils.degToRad(PARK.angleDeg);
const downY = -Math.sin(pitch), downZ = Math.cos(pitch);

/** Test only registered ramp faces, allowing the capsule to reach the
 * first facet from the preceding snow. Project the angled hips in XZ. */
function onRamp(rider: Rider) {
  const p = rider.physicsPosition;
  for (const k of rider.kickers) {
    const a = k.start;
    if (!a || p.z < a.z - k.halfWidth - 1 || p.z > k.lip.z + k.halfWidth) continue;
    const dx = k.lip.x - a.x, dz = k.lip.z - a.z;
    const length = Math.hypot(dx, dz);
    const x = p.x - a.x, z = p.z - a.z;
    const along = x * dx + z * dz;
    if (along >= -length && along < length * length
      && Math.abs(x * dz - z * dx) <= (k.halfWidth + 0.35) * length) return true;
  }
  return false;
}

/** Finish the tick after CCD hits successive facets of a curved ramp
 * or the first Alpine landing exit. Keep the normal limit elsewhere. */
export function stepTrailPhysics(world: RAPIER_NS.World, rider: Rider, alpine: boolean) {
  const p = rider.physicsPosition;
  const z = p.y * downY + p.z * downZ;
  const exit = alpine && Math.abs(p.x - first.x) <= first.hw + 6
    && z >= bottom - first.Ll * 0.2 - 1.25 && z <= bottom + recovery(first) / 2 + 1.25;
  if (rider.state !== 'ride' || !rider.snowContact || !(exit || onRamp(rider))) {
    world.step();
    return;
  }
  const params = world.integrationParameters;
  const previous = params.maxCcdSubsteps;
  if (previous >= 8) {
    world.step();
    return;
  }
  params.maxCcdSubsteps = 8;
  try {
    world.step();
  } finally {
    params.maxCcdSubsteps = previous;
  }
}

const WALL = { x: 24, z: 137, length: 25, flat: 1.5, radius: 3.5 };
const QUARTER = { x: 22, z: 350, length: 48, flat: 3, radius: 5 };
const WALL_OPTS = { left: false, taperIn: 3, taperOut: 3, deck: 1, captureOpen: 2.5, speedCheck: false };
const CLIFF = { x: -23, z: 500 };
const GLADES = [
  { x: 6, z: 145, dx: 0.2 }, { x: 1, z: 280, dx: -0.33 }, { x: -3, z: 430, dx: 0.2 },
];
/** The only breakable glade trees, by planting order: two per glade, where a tucked run can reach 20 m/s. */
const SMALL = [10, 11, 13, 16, 24, 35];
/** The space a glade crown fills (m, before scaling). The camera steers round it, so the drawn boughs are fitted to it. */
const CROWN = { low: 1.3572388887405396, high: 10.07439136505127, radius: 2.5161478519439697 };
export const JIBS = [
  { x: -19, z: 75, len: 12, hf: 0.5, hb: 0.5 },
  { x: -7, z: 156, len: 14, hf: 0.55, hb: 0.15 },
  { x: 12, z: 305, len: 16, hf: 0.45, hb: 0.1, kink: 6 },
  { x: 24, z: 452, len: 14, hf: 0.4, hb: 0.4, kink: 0 },
  { x: -17, z: 570, len: 14, hf: 0.5, hb: 0.15, kink: 0 },
];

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
  else if (u <= knuckle) y = -(k.step ?? 0) * ss(L + back, knuckle, u);
  else {
    const w = u - knuckle;
    // Roll over the knuckle quickly, hold a constant pitch, then ease out.
    if (w <= Ll) {
      const step = k.step ?? 0;
      const t = w / Ll;
      const fall = t < 0.2 ? 2.5 * t * t : t > 0.8 ? 0.8 - 2.5 * (1 - t) ** 2 : t - 0.1;
      y = -step - (dig - step) * fall / 0.8;
    } else if (w <= Ll + recovery(k)) {
      const t = (w - Ll) / recovery(k);
      // Integrate a trapezoidal grade: ease in/out over 10% at either end.
      const rise = t < 0.1 ? 5 * t * t : t > 0.9 ? 0.9 - 5 * (1 - t) ** 2 : t - 0.05;
      y = -dig * (1 - (k.step ? rise / 0.9 : ss(0, 1, t)));
    } else y = 0;
  }
  return y * across;
}

/** Bounding box (slope space) of a ramp feature, plus a margin for the approach. */
function footprint(k: Kicker): [number, number, number, number] {
  const A = k.ang ?? 0;
  const s = Math.sin(A), c = Math.cos(A);
  const uMax = k.L + k.gap + k.Ll + recovery(k) + 2, hw = k.hw + 8;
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
  [QUARTER.x - 9, QUARTER.x + 11, QUARTER.z - 6, QUARTER.z + QUARTER.length + 6],
  [CLIFF.x - 12, CLIFF.x + 12, CLIFF.z - 20, CLIFF.z + 60],
  ...JIBS.map(({ x, z, len }): [number, number, number, number] => [x - 6, x + 6, z - 6, z + len + 6]),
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
  // Shelf with a sharp break and a recessed, gradually rising exit.
  const dz = z - CLIFF.z;
  h -= (1 - ss(6, 12, Math.abs(x - CLIFF.x))) * ss(0, 2, dz)
    * (4 + 2 * ss(2, 30, dz)) * (1 - ss(30, 60, dz));
  return h + runoutShape(z, x);
}

/**
 * Depth of the loose snow in the park (m). The jump line, the lips, the jibs and the walls
 * stay groomed or bare. The glades and everything beside the line are untouched.
 */
export function parkPowder(x: number, z: number) {
  let bare = 1 - ss(PARK.width / 2 - 7, PARK.width / 2 - 3.5, Math.abs(x)), loose = 1;
  const wander = (fbm(x * 0.09 + 2, z * 0.06, 2, 83) - 0.5) * 6;
  // The groomed line winds from jump to jump.
  let i = 0;
  while (i < JUMPS.length - 1 && z > JUMPS[i + 1].z) i++;
  const a = JUMPS[i], b = JUMPS[Math.min(i + 1, JUMPS.length - 1)];
  const line = a.x + (b.x - a.x) * ss(a.z + a.L + a.gap + a.Ll, b.z - 15, z);
  loose = ss(5.5, 9, Math.abs(x + wander - line));
  for (const g of GLADES) {
    const dz = z - g.z;
    loose = Math.max(loose, (1 - ss(15, 20, Math.abs(dz))) * (1 - ss(9, 13, Math.abs(x + wander - g.x - dz * g.dx))));
  }
  for (const k of ALL_KICKERS) {
    const s = Math.sin(k.ang ?? 0), c = Math.cos(k.ang ?? 0), dx = x - k.x, dz = z - k.z;
    const u = dx * s + dz * c, v = dx * c - dz * s;
    bare = Math.min(bare, clearOf(v, u, -k.hw - 1.5, k.hw + 1.5, -5, k.L + k.gap + 1));
    loose = Math.min(loose, clearOf(v + wander * 0.3, u, -k.hw, k.hw, -20, k.L + k.gap + k.Ll + 4));
  }
  for (const j of JIBS) {
    const half = j.kink === undefined ? 1 : 2.8;
    bare = Math.min(bare, clearOf(x, z, j.x - half, j.x + half, j.z - 5, j.z + j.len + 3));
    loose = Math.min(loose, clearOf(x + wander * 0.3, z, j.x - half, j.x + half, j.z - 16, j.z + j.len + 10));
  }
  for (const w of [WALL, QUARTER]) bare = Math.min(bare, clearOf(x, z, w.x - 5, w.x + 12, w.z - 5, w.z + w.length + 5));
  // The edge of the drop stays sharp.
  bare = Math.min(bare, clearOf(x, z, CLIFF.x - 12, CLIFF.x + 12, CLIFF.z - 3, CLIFF.z + 4));
  loose *= 1 - ss(PARK.length - 30, PARK.length - 15, z) * 0.8;
  return drifted(x, z, loose, bare * ss(-2, 6, z) * (1 - ss(PARK.length - 14, PARK.length - 6, z)));
}

type ColliderKind = 'box' | 'mesh' | 'none';

export class AlpinePark {
  readonly frame = new THREE.Group();
  readonly root = new THREE.Group();
  /** Grindable lines (lane B), in slope space as world points. */
  readonly rails: Rail[] = [];
  readonly closeCallProps: CloseCallProp[] = [];
  readonly pipes: Halfpipe[] = [];
  /** Jumps, for the approach camera: start and lip points (world) and half width. */
  readonly kickers: { start: THREE.Vector3; lip: THREE.Vector3; halfWidth: number }[] = [];
  /** Where the timed run ends (slope z). */
  readonly finishZ = PARK.finishZ;
  /** Trees that knock the rider down (by collider handle). */
  readonly solids = new Map<number, SolidKind>();
  /** What the glade crowns fill, for the camera only. */
  readonly crowns: Crown[] = [];
  /** Loose snow lying on the park (looks only). */
  powder!: Powder;
  /** The few small glade trees a fast, square hit can snap. */
  smallTrees!: SmallTrees;
  private railDefs: { mesh: THREE.Mesh; half: number; top: number; halfWidth: number; kind: 'rail' | 'box' }[] = [];
  private colliderMeshes: { mesh: THREE.Mesh; kind: ColliderKind; friction: number }[] = [];
  readonly snowTex = makeSnowTextures();
  private wallMat?: THREE.MeshStandardMaterial;
  private forest?: ReturnType<typeof createForest>;
  private outerForest?: ReturnType<typeof createForest>;
  /** The wall ride: one pipe, shared by its mesh and the rider's physics. */
  private mats = {
    snow: new THREE.MeshStandardMaterial({
      color: 0xfffefe,
      roughness: 0.98,
      vertexColors: true,
      map: this.snowTex.map,
      normalMap: this.snowTex.normal,
      normalScale: new THREE.Vector2(0.8, 0.8),
    }),
    feature: new THREE.MeshStandardMaterial({
      color: 0xdcecfb,
      roughness: 0.95,
      map: inMetres(this.snowTex.map),
      normalMap: inMetres(this.snowTex.normal),
      normalScale: new THREE.Vector2(0.9, 0.9),
    }),
    rail: new THREE.MeshStandardMaterial({ map: railSkin(0x176674), roughness: 0.36, metalness: 0.2 }),
    sock: new THREE.MeshStandardMaterial({ color: 0x176674, roughness: 0.6 }),
    post: new THREE.MeshStandardMaterial({ color: 0x2b3440, roughness: 0.55, metalness: 0.4 }),
    box: new THREE.MeshStandardMaterial({ color: 0x008c9e, roughness: 0.45 }),
    boxSide: new THREE.MeshStandardMaterial({ map: boxSideTexture('#087c8f', '#9fe0e4', 0.55), roughness: 0.5 }),
    boxTop: new THREE.MeshStandardMaterial({ map: boxTopSkin(0x42597a), roughness: 0.34, metalness: 0.15 }),
    trunk: new THREE.MeshStandardMaterial({ color: 0x5b4636, map: timberSkin(), roughness: 0.9 }),
    crown: new THREE.MeshStandardMaterial({ map: boughSkin(), vertexColors: true, roughness: 0.85 }),
  };

  /** Materials that can show the dent of a hit. */
  readonly solidMaterials = [this.mats.trunk, this.mats.crown];

  constructor(private scene: THREE.Scene, private world: RAPIER_NS.World, private R: Rapier) {
    this.frame.rotation.x = THREE.MathUtils.degToRad(PARK.angleDeg);
    this.root.add(this.frame);
    scene.add(this.root);
    this.pipes.push(new Halfpipe(this.frame, WALL.x, WALL.z, WALL.length, WALL.flat, WALL.radius, WALL_OPTS),
      new Halfpipe(this.frame, QUARTER.x, QUARTER.z, QUARTER.length, QUARTER.flat, QUARTER.radius, WALL_OPTS));

    const terrain = this.buildTerrain();
    this.buildJumps(terrain);
    this.buildJibs();
    this.buildGladesAndWalls();
    this.buildSigns();
    this.buildScenery();
    this.buildMarkers();
    dressRun(this.frame, PARK.length, PARK.width, parkHeight, []);
    this.buildCloseCallProps();
    this.buildDressing();
    this.buildColliders();

    for (const k of ALL_KICKERS) {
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
    if (eye) {
      this.forest?.updateLod(eye);
      this.outerForest?.updateLod(eye);
    }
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
    const slab = new THREE.Mesh(geo, this.mats.snow);
    slab.userData.solid = geo.clone(); // what you ride on, under the loose snow
    geo.computeBoundingBox();
    const lowest = geo.boundingBox!.min.y;
    this.powder = new Powder(geo, pitch, parkPowder);
    addPowderLook(this.mats.snow);
    slab.renderOrder = GROUND_ORDER;
    geo.computeVertexNormals();
    bakeSnowShade(geo, { cavity: 1.6, steep: 1.25 });
    this.powder.shade(geo);
    setUvFromXZ(slab, SNOW_TILE);
    this.add(slab, this.frame, 'mesh').castShadow = false;
    // Solid base below the snow so nothing can slip through a seam (sits under the deepest landing).
    const base = new THREE.Mesh(whiteColors(new THREE.BoxGeometry(W, 4, zLen)), this.mats.snow);
    // The slab is visual only. Keep its top 1 m below the lowest mesh vertex.
    base.position.set(0, lowest - 3, zStart + zLen / 2);
    this.frame.add(base);
    base.castShadow = false;
    return geo;
  }

  /** One terrain-conforming decal batch: takeoff dye plus pre-ridden grooves.
   * Sample the actual mesh triangles, not the continuous height function, so
   * the marks stay attached even to the steep, coarser phone takeoffs. */
  private buildJumps(terrain: THREE.PlaneGeometry) {
    const surfaceY = gridHeight(terrain);
    const lines = buildRiddenLines(surfaceY, PARK.width / 2, PARK.length, isTouch ? 26 : 44);
    lines.renderOrder = 1;
    this.frame.add(lines);
    const vertices: number[] = [], colors: number[] = [], indices: number[] = [];
    const color = new THREE.Color();
    // A ribbon in kicker-local (u, v) coordinates, assembled only at load.
    const ribbon = (k: Kicker, start: number, end: number, across: number, half: number,
      hex: number, alpha: number, transverse = false, wave = 0) => {
      const angle = k.ang ?? 0, sin = Math.sin(angle), cos = Math.cos(angle);
      const steps = Math.ceil(Math.abs(end - start) / 0.2);
      const first = vertices.length / 3;
      color.setHex(hex);
      for (let i = 0; i <= steps; i++) {
        const t = i / steps, along = THREE.MathUtils.lerp(start, end, t);
        const center = across + Math.sin(t * Math.PI * 2) * wave;
        for (const edge of [-1, 1]) {
          const u = transverse ? center + edge * half : along;
          const v = transverse ? along : center + edge * half;
          const x = k.x + u * sin + v * cos, z = k.z + u * cos - v * sin;
          vertices.push(x, surfaceY(x, z) + 0.055, z);
          colors.push(color.r, color.g, color.b, transverse ? alpha : alpha * Math.min(1, t * 7, (1 - t) * 7));
        }
        if (i) {
          const a = first + (i - 1) * 2, b = a + 2;
          indices.push(a, b, a + 1, a + 1, b, b + 1);
        }
      }
    };
    for (const k of ALL_KICKERS) {
      const big = k.H >= 1.4;
      ribbon(k, -k.hw, k.hw, k.L - 0.35, 0.38, big ? 0x0e98ad : 0x0077a3, 0.98, true);
      for (const side of [-1, 1]) {
        ribbon(k, -8, k.L - 0.82, side * k.hw * 0.38, 0.13, 0x7796b5, 0.65, false, 0.38);
        ribbon(k, k.L + k.gap + 0.8, k.L + k.gap + Math.min(k.Ll, 22), side * k.hw * 0.38,
          0.18, 0x7796b5, 0.48, false, 0.52);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 4));
    geo.setIndex(indices);
    const marks = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    }));
    marks.renderOrder = 1;
    this.frame.add(marks);
  }

  private buildJibs() {
    for (const { x, z, len, hf, hb, kink } of JIBS) {
      if (kink === undefined) this.rail(x, z, len, hf, hb);
      else {
        if (kink) this.box(x, z, 3.6, kink, hf, hf);
        this.box(x, z + kink, 3.6, len - kink, hf, hb);
      }
    }
  }

  private buildGladesAndWalls() {
    for (const pipe of this.pipes) {
      this.add(new THREE.Mesh(pipeWallGeometry(pipe), this.mats.feature), this.frame, 'mesh', 0.04);
    }
    // Two draw calls for all three corridors. Only trunks have collision.
    const count = GLADES.length * 12;
    const trunks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.44, 3.2, 0.44), this.mats.trunk, count);
    const crowns = new THREE.InstancedMesh(spruce(45, false, false, undefined, false), this.mats.crown, count);

    this.mats.crown.defines = { ...this.mats.crown.defines, PRINT_FIR: 1 };
    fitCrown(crowns.geometry);
    const skirt = CROWN;
    crowns.receiveShadow = true;
    this.frame.add(trunks, crowns);
    this.smallTrees = new SmallTrees(this.frame, trunks, crowns, parkHeight, SMALL.length);
    const m = new THREE.Matrix4(), pCrown = new THREE.Vector3(), q = new THREE.Quaternion(), scale = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    let i = 0;
    for (const g of GLADES) for (let dz = -15; dz <= 15; dz += 6) for (const side of [-1, 1]) {
      const rawX = g.x + dz * g.dx + side * (5 + Math.cos(dz));
      // Reserve a straight through-line. Move the visible trunk and collider together.
      const x = Math.abs(rawX) < 2 ? 2 * side : rawX;
      const z = g.z + dz + side;
      const y = parkHeight(x, z);
      const small = SMALL.includes(i), half = small ? SMALL_TREE.half : 0.22, tall = small ? SMALL_TREE.height / 2 : 1.6;
      trunks.setMatrixAt(i, m.makeTranslation(x, y + 1.6, z));
      q.setFromAxisAngle(up, i * 1.3);
      pCrown.set(x, y, z);
      scale.set(0.77, 0.74 + 0.06 * Math.sin(i), 0.77);
      crowns.setMatrixAt(i, m.compose(pCrown, q, scale));
      const p = this.frame.localToWorld(new THREE.Vector3(x, y + tall, z));
      const trunk = this.world.createCollider(this.R.ColliderDesc.cuboid(half, tall, half)
        .setTranslation(p.x, p.y, p.z).setRotation(this.frame.quaternion).setFriction(0.5));
      this.solids.set(trunk.handle, 'tree');
      if (small) this.smallTrees.add(new SmallTree(trunk, i, new THREE.Vector3(x, y, z), i * 1.3));
      const wide = small ? SMALL_TREE.crownWide : scale.x, high = small ? SMALL_TREE.crownTall : scale.y;
      this.crowns.push({
        foot: this.frame.localToWorld(new THREE.Vector3(x, y, z)), up: up.clone().applyQuaternion(this.frame.quaternion),
        low: skirt.low * high, high: skirt.high * high, radius: skirt.radius * wide, tree: small ? this.smallTrees.items.at(-1) : undefined,
      });
      i++;
    }
  }

  private buildSigns() {
    const labels: [number, string][] = [
      [-28, 'FLAT RAIL'], [-8, 'JUMP LINE'], [30, 'HIP'],
    ];
    for (const [x, text] of labels) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 2.4, 6), this.mats.post);
      post.position.set(x, parkHeight(x, 25) + 1.2, 25);
      this.frame.add(post);
      const board = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.05), new THREE.MeshBasicMaterial({ map: makeTextTexture(text), transparent: true }));
      board.position.set(x, parkHeight(x, 25) + 2.3, 24.95);
      board.rotation.y = Math.PI;
      this.frame.add(board);
    }
  }

  /** Upright, instanced lip/knuckle markers; only the slim pole core collides. */
  private buildCloseCallProps() {
    const n = ALL_KICKERS.length * 2;
    const { coreRadius, visualRadius, outerRadius } = SLOWMO_CONFIG;
    const height = 7;
    const postGeo = new THREE.CylinderGeometry(visualRadius, visualRadius, height, 8);
    postGeo.translate(0, height / 2, 0);
    const flagGeo = new THREE.BoxGeometry(0.85, 0.42, 0.07);
    flagGeo.translate(0.55, height - 0.35, 0);
    const sockGeo = new THREE.CylinderGeometry(0.16, 0.25, 1.02, 8);
    sockGeo.rotateZ(-Math.PI / 2);
    sockGeo.translate(0.73, height - 0.35, 0);
    const lampGeo = new THREE.BoxGeometry(0.42, 0.34, 0.42);
    lampGeo.translate(0, height + 0.1, 0);
    const post = new THREE.InstancedMesh(postGeo, new THREE.MeshStandardMaterial({ map: padSkin(0x24506e, 0xe6f1f6), roughness: 0.7 }), n);
    const flag = new THREE.InstancedMesh(flagGeo, this.mats.box, n / 2);
    const sock = new THREE.InstancedMesh(sockGeo, this.mats.sock, n / 2);
    const lamp = new THREE.InstancedMesh(lampGeo, new THREE.MeshStandardMaterial({ color: 0xffc16b, emissive: 0xff9e3d, emissiveIntensity: 0.35 }), n);
    const matrix = new THREE.Matrix4();
    let i = 0;
    for (const jump of ALL_KICKERS) for (const atLip of [true, false]) {
      const a = jump.ang ?? 0;
      // The board must already be airborne when the lookahead reaches the flag.
      // Include the tilted lip’s world-Z offset and a short late-pop allowance.
      const lead = jump.speed * SLOWMO_CONFIG.leadIn + jump.H * Math.tan(this.frame.rotation.x) + 1.15;
      const u = jump.L + (atLip ? lead : jump.gap + 4);
      const side = atLip ? 1 : -1;
      const v = side * (jump.hw - (atLip ? 0.19 : 0.35) + outerRadius);
      const x = jump.x + Math.sin(a) * u + Math.cos(a) * v;
      const z = jump.z + Math.cos(a) * u - Math.sin(a) * v;
      const foot = this.frame.localToWorld(new THREE.Vector3(x, parkHeight(x, z), z));
      matrix.makeTranslation(foot.x, foot.y, foot.z);
      post.setMatrixAt(i, matrix); lamp.setMatrixAt(i, matrix);
      if (atLip) flag.setMatrixAt(i >> 1, matrix);
      else sock.setMatrixAt(i >> 1, matrix);
      const center = foot.clone().add(new THREE.Vector3(0, height / 2, 0));
      const collider = this.world.createCollider(this.R.ColliderDesc.capsule(height / 2 - coreRadius, coreRadius)
        .setTranslation(center.x, center.y, center.z).setFriction(0));
      this.closeCallProps.push({ center, halfHeight: height / 2 - coreRadius, coreRadius, outerRadius, collider });
      i++;
    }
    for (const batch of [post, flag, sock, lamp]) {
      batch.instanceMatrix.needsUpdate = true;
      batch.computeBoundingSphere();
      this.root.add(batch);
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
      normalScale: new THREE.Vector2(0.3, 0.3),
    }));
    for (const wall of createWalls(half, -70, zEnd + 20, wallMat)) {
      setUvFromXZ(wall, 4);
      this.add(wall, this.frame, 'mesh', 0.06).castShadow = false;
    }

    this.root.updateMatrixWorld(true);
    const forest = createForest(isTouch ? 850 : 1400, half, -60, zEnd + 20, (x, y, z) => this.frame.localToWorld(new THREE.Vector3(x, y, z)), true);
    this.root.add(forest);
    this.forest = forest;
    forestShade(forest, this.frame, this.mats.snow, wallMat);
    if (isTouch) forest.lodDist = 47;

    // Mountain all around to the horizon, sunk under the park like the run's.
    const mtn = buildMountain({ lowDetail: isTouch, slopeDeg: PARK.angleDeg });
    this.scene.add(mtn.mesh, mtn.forest);
    this.outerForest = mtn.forest;
    addForestContact(this.world, this.R, this.solids, forest, mtn.forest);
    this.world.createCollider(
      this.R.ColliderDesc.trimesh(mtn.collider.vertices, mtn.collider.indices, this.R.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setFriction(0.06)
        .setFrictionCombineRule(this.R.CoefficientCombineRule.Min),
    );
  }

  /** Teal boundary poles and dye lines on both edges, as on the run. */
  private buildMarkers() {
    const { length, width } = PARK;
    const poleGeo = new THREE.CylinderGeometry(0.06, 0.06, 1.8, 6);
    poleGeo.translate(0, 0.9, 0);
    const n = Math.floor(length / 16) * 2;
    const poles = new THREE.InstancedMesh(poleGeo, new THREE.MeshStandardMaterial({ color: 0x35b8b4, roughness: 0.5 }), n);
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

    const dye = new THREE.MeshBasicMaterial({ color: 0x35b8b4, transparent: true, opacity: 0.55, depthWrite: false });
    for (const side of [-1, 1]) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.35, length), dye);
      line.rotation.x = -Math.PI / 2;
      line.position.set(side * (width / 2 - 2.5), 0.02, length / 2);
      this.frame.add(line);
    }
  }

  /** Low-poly park dressing, instanced and built once. Keep props on the
   * margins, not in the riding/landing lines; no new collision shapes. */
  private buildDressing() {
    const navy = 0x123752, teal = 0x35b8b4, cyan = 0x35b8b4, white = 0xf4faff;
    const props: { p: THREE.Vector3; s: THREE.Vector3; r: THREE.Euler; color: number }[] = [];
    const box = (x: number, y: number, z: number, w: number, h: number, d: number,
      color: number, roll = 0) => props.push({ p: new THREE.Vector3(x, y, z), s: new THREE.Vector3(w, h, d),
      r: new THREE.Euler(0, 0, roll), color });
    // Boundary fencing and tall flags: all outside the feature corridors.
    for (const side of [-1, 1]) {
      const x = side * (PARK.width / 2 - 0.55);
      for (let z = 12; z < PARK.length; z += 32) {
        for (let j = 0; j < 3; j++) {
          const zz = z + j * 2.8, y = parkHeight(x, zz);
          box(x, y + 0.54, zz, 0.13, 1.08, 0.13, navy);
          if (j < 2) box(x, parkHeight(x, zz + 1.4) + 0.65, zz + 1.4, 0.08, 0.33, 2.8, teal);
        }
        if (z % 64 === 12) {
          const y = parkHeight(x, z);
          box(x, y + 2.1, z, 0.11, 4.2, 0.11, navy);
          box(x - side * 0.6, y + 3.45, z, 1.2, 1.45, 0.07, cyan);
          box(x - side * 0.6, y + 3.03, z - 0.045, 1.2, 0.18, 0.03, white);
        }
      }
    }
    // Start tent off the left shoulder, with a pitched roof and padded legs.
    const tx = -34, tz = 8, ty = parkHeight(tx, tz);
    for (const dx of [-2.2, 2.2]) for (const dz of [-2.1, 2.1])
      box(tx + dx, ty + 1.35, tz + dz, 0.18, 2.7, 0.18, navy);
    for (const side of [-1, 1])
      box(tx + side * 1.24, ty + 3.25, tz, 2.8, 0.13, 4.9, cyan, -side * 0.4);
    box(tx, ty + 2.65, tz - 2.35, 4.7, 0.42, 0.08, teal);
    // Finish gate above the runout: supports sit well clear of the centre.
    const fz = this.finishZ, fx = 22, fy = parkHeight(0, fz);
    for (const side of [-1, 1]) {
      box(side * fx, fy + 2.65, fz, 0.7, 5.3, 0.75, navy);
      box(side * fx, fy + 0.85, fz, 1.0, 1.7, 1.0, teal);
    }
    box(0, fy + 5.45, fz, 44.7, 1.0, 0.7, cyan);
    const finish = new THREE.Mesh(new THREE.PlaneGeometry(12, 1.5), new THREE.MeshBasicMaterial({
      map: makeTextTexture('ALPINE PARK  /  FINISH'),
    }));
    finish.position.set(0, fy + 5.45, fz - 0.38);
    finish.rotation.y = Math.PI;
    this.frame.add(finish);

    const batch = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ roughness: 0.72 }), props.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    props.forEach((o, i) => {
      batch.setMatrixAt(i, m.compose(o.p, q.setFromEuler(o.r), o.s));
      batch.setColorAt(i, c.setHex(o.color));
    });
    batch.receiveShadow = true;
    this.frame.add(batch);

    // Slate boulders with snowy tops beyond the groomed boundary.
    const rockGeo = new THREE.DodecahedronGeometry(1, 0);
    const rp = rockGeo.getAttribute('position');
    const rockColors = new Float32Array(rp.count * 3);
    const slate = new THREE.Color(0x6c7480), snow = new THREE.Color(0xd6e6f7);
    for (let i = 0; i < rp.count; i++) {
      c.copy(slate).lerp(snow, THREE.MathUtils.smoothstep(rp.getY(i), 0.18, 0.8));
      rockColors.set([c.r, c.g, c.b], i * 3);
    }
    rockGeo.setAttribute('color', new THREE.BufferAttribute(rockColors, 3));
    const rocks = new THREE.InstancedMesh(rockGeo,
      new THREE.MeshStandardMaterial({ map: stoneSkin(), vertexColors: true, roughness: 0.95 }), 30);
    const p = new THREE.Vector3(), scale = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < 30; i++) {
      const side = i % 2 ? -1 : 1, z = 18 + i * (PARK.length - 36) / 29, d = 6 + i % 4 * 1.6;
      const x = side * (PARK.width / 2 + d), y = wallHeight(d, z, side);
      p.set(x, y + 0.45, z);
      scale.set(1.15 + i % 3 * 0.25, 0.85 + i % 4 * 0.18, 1.4);
      rocks.setMatrixAt(i, m.compose(p, q.setFromAxisAngle(up, i * 2.4), scale));
    }
    rocks.receiveShadow = true;
    this.frame.add(rocks);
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
    const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, length, 12).rotateX(Math.PI / 2), this.mats.rail);
    vis.add(tube);
    for (const end of [-1, 1]) {
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 6), this.mats.rail);
      cap.position.set(0, 0, (end * length) / 2);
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
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(width, thick, length), [m.boxSide, m.boxSide, m.boxTop, m.box, m.box, m.box]);
    mesh.position.set(x, top - (thick / 2) * Math.cos(pitch), z + length / 2);
    mesh.rotation.x = -pitch;
    this.add(mesh, this.frame, 'box', 0.03);
    this.railDefs.push({ mesh, half: length / 2, top: thick / 2, halfWidth: width / 2, kind: 'box' });
  }

  /** Photo detail on the mountain backdrop. */
  applyPhotoAssets(a: PhotoAssets) {
    // Keep groomers and lips clean. Reserve the scans for off-piste walls.
    if (a.snow) {
      if (this.wallMat) applyTextureSet(this.wallMat, a.snow2 ?? a.snow, 4, { normalScale: 0.8, roughness: 1, color: false });
    }
    if (a.rock) {
      if (this.wallMat) addTriplanarRock(this.wallMat, a.rock, 6);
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
        const geo = ((mesh.userData.solid as THREE.BufferGeometry | undefined) ?? mesh.geometry).clone().applyMatrix4(mesh.matrixWorld);
        delete mesh.userData.solid;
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

/** Scales a tree's boughs to fill CROWN exactly. */
function fitCrown(geo: THREE.BufferGeometry) {
  const p = geo.getAttribute('position');
  let low = Infinity, high = -Infinity, radius = 0;
  for (let i = 0; i < p.count; i++) {
    low = Math.min(low, p.getY(i));
    high = Math.max(high, p.getY(i));
    radius = Math.max(radius, Math.hypot(p.getX(i), p.getZ(i)));
  }
  const k = CROWN.radius / radius, t = (CROWN.high - CROWN.low) / (high - low);
  geo.translate(0, -low, 0).scale(k, t, k).translate(0, CROWN.low, 0);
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
  // Timber frame, painted panel, snow along the top edge and arrows at both ends.
  g.fillStyle = '#7a5138';
  g.fillRect(0, 0, 1024, 128);
  g.fillStyle = '#163750';
  g.fillRect(14, 14, 996, 100);
  g.fillStyle = '#eef4fb';
  g.fillRect(0, 0, 1024, 12);
  g.fillStyle = '#35b8b4';
  if (text.length < 12) for (const x of [70, 120, 170, 814, 864, 914]) {
    g.beginPath();
    for (const [dx, dy] of [[0, 34], [26, 34], [40, 64], [26, 94], [0, 94], [14, 64]]) g.lineTo(x + dx, dy);
    g.fill();
  }
  g.fillStyle = '#fff';
  g.font = "italic 800 80px 'Barlow Condensed', Arial Black, Arial, sans-serif";
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 512, 66);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
