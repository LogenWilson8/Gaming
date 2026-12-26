import { dressRun } from './lanterns';
import * as THREE from 'three';
import { fbm } from './noise';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Rail } from '../rider/rider';
import { Halfpipe, pipeWallGeometry, type PipeOpts } from '../rider/pipe';
import { forestShade } from './forestShade';
import { addForestContact } from './forestContact';
import { createForest, createWalls } from './scenery';
import { boxSideTexture, boxTopSkin, buildRiddenLines, gridHeight, inMetres, makeSnowTextures, railSkin, SNOW_TILE, timberSkin } from './surfaces';
import { buildMountain, mountainHeight } from './mountain';
import { buildResort, RESORT_SOLID, type Resort } from './resort';
import type { SolidKind } from '../rider/splat';
import { buildRocks, scatterOutcrops } from './rocks';
import { RUN } from '../config/tuning';
import { addPowderLook, clearOf, drifted, GROUND_ORDER, Powder } from './powder';
import { bakeSnowShade, whiteColors } from './terrainShade';
import { addTriplanarRock, applyTextureSet, type PhotoAssets } from './photoAssets';

const isTouch = matchMedia('(pointer: coarse)').matches;

type Rapier = typeof RAPIER_NS;

/**
 * Grey-box test mountain for SEND IT.
 *
 * Everything on the run is built inside `frame`, a group tilted to the slope
 * angle. Local axes inside the frame: +x across the hill, +y out of the snow,
 * +z down the fall line. That way features are placed in "slope space" and
 * colliders are generated from their world transforms afterwards.
 */
export const SLOPE = {
  angleDeg: 14,
  length: 610,
  width: 80,
  runout: 140,
};

/** Lanes (slope-space x) used when dropping the test rider. */
export const LANES = { kickers: 0, rail: -22, box: 22 };

/** Park footprints (slope space x, z ranges) kept flat so features sit true. */
const FLAT_ZONES: [number, number, number, number][] = [
  [-7, 7, 62, 290], // kicker line + landings
  [-24, -20, 100, 128], [-24, -20, 190, 222], // rails
  [19, 25, 100, 126], [19, 25, 190, 220], // boxes
  [-18, 18, 290, 384], // halfpipe
  [-24, -20, 404, 432], [19, 25, 404, 430], // lower jib lanes
  [-33, -27, 140, 166], [27, 33, 318, 344], // down rails
  [-7, 7, 455, 530], // final kicker + landing
  [21, 38, 428, 532], // quarterpipe along the right edge
  [-4, 4, 540, 564], // centre box
  [-12, 12, 582, 598], // finish gate
];

/** Height of the run's snow surface above the slope plane (slope space). */
export function runHeight(x: number, z: number) {
  // Big rolling hills (~100 m across, a few metres high) that change the
  // pitch of the run, plus rollers and bumps (~10–15 m) you can pump or pop
  // off, and only a whisper of fine texture so the surface reads as snow,
  // not lumps of ice.
  const hills = (fbm(x * 0.011 + 3, z * 0.009, 3, 41) - 0.5) * 5.5;
  const tilt = Math.sin(z * 0.035 + 1.3) * x * 0.012;
  const rollers = (fbm(x * 0.06 + 5, z * 0.075, 2, 17) - 0.5) * 1.6;
  const fine = (fbm(x * 0.3, z * 0.3, 2, 29) - 0.5) * 0.06;
  const h = hills + tilt + rollers + fine;
  // Ease flat around features, at the very top, and meet the valley walls at 0.
  let k = 1;
  for (const [x0, x1, z0, z1] of FLAT_ZONES) {
    const dx = Math.max(x0 - x, 0, x - x1), dz = Math.max(z0 - z, 0, z - z1);
    k = Math.min(k, THREE.MathUtils.smoothstep(Math.hypot(dx, dz), 0, 10));
  }
  k *= THREE.MathUtils.smoothstep(z, 0, 25) * (1 - THREE.MathUtils.smoothstep(z, SLOPE.length - RUNOUT_BLEND - 15, SLOPE.length - RUNOUT_BLEND));
  k *= 1 - THREE.MathUtils.smoothstep(Math.abs(x), SLOPE.width / 2 - 6, SLOPE.width / 2);
  return h * k + landingShape(x, z) + runoutShape(x, z);
}

/**
 * Bottom of the run: the 14° slope bends smoothly into the flat runout
 * instead of meeting it in a crease. A cubic over the last 20 m starts level
 * with the slope and ends level with the (world-flat) runout, with a gentle
 * dip in between like a real compression. Past the end it carries on flat.
 */
const RUNOUT_BLEND = 20;
function runoutShape(x: number, z: number) {
  const t = Math.tan(THREE.MathUtils.degToRad(SLOPE.angleDeg));
  const z0 = SLOPE.length - RUNOUT_BLEND;
  if (z <= z0) return 0;
  const edge = 1 - THREE.MathUtils.smoothstep(Math.abs(x), SLOPE.width / 2 - 6, SLOPE.width / 2);
  if (z >= SLOPE.length) return (z - SLOPE.length) * t * edge;
  const u = (z - z0) / RUNOUT_BLEND;
  return RUNOUT_BLEND * t * (u * u * u - u * u) * edge;
}

/**
 * Kicker line: each jump is sized for the speed you carry into it, and its
 * landing is dug into the hill so it's steeper than the run (soft, fast
 * landings when you clear the knuckle) and then flattens into a runout.
 * [lane x, lip z, half width, knuckle gap, landing length, depth]
 */
export const LANDINGS: [number, number, number, number, number, number][] = [
  [0, 85, 3, 6, 28, 3.4],
  [0, 157, 4, 8, 34, 4.2],
  [0, 234, 5, 9, 32, 4.0], // runout must end before the halfpipe at 300 (a step there stops you dead)
  [0, 470, 5, 9, 40, 4.8],
];
function landingShape(x: number, z: number) {
  let y = 0;
  for (const [lx, lip, hw, gap, len, depth] of LANDINGS) {
    const knuckle = lip + gap;
    if (z < knuckle - 1 || z > knuckle + len + 22) continue;
    const across = 1 - THREE.MathUtils.smoothstep(Math.abs(x - lx), hw + 2, hw + 7);
    if (across <= 0) continue;
    const down = THREE.MathUtils.smoothstep(z, knuckle, knuckle + len); // landing slope
    const back = THREE.MathUtils.smoothstep(z, knuckle + len, knuckle + len + 22); // runout
    y -= depth * (down - back) * across;
  }
  return y;
}

/** Lips, rails, boxes and pipe walls stay bare: [x range, z range]. */
const BARE: [number, number, number, number][] = [
  [-4, 4, 70, 91], [-5, 5, 140, 165], [-6, 6, 215, 243], [-5, 5, 452, 479], // kickers, from the run-in to the knuckle
  [-19, 19, 288, 386], [19, 39, 428, 532], // halfpipe and quarterpipe
  [-23, -21, 104, 126], [-23, -21, 194, 220], [-23, -21, 406, 430], [-31, -29, 140, 162], [29, 31, 318, 340], // rails
  [20, 24, 104, 124], [20, 24, 194, 218], [20, 24, 406, 428], [-3, 3, 538, 562], // boxes
  [-11, 11, 586, 594], // finish gate
];
/** Lanes the groomer works: [x range, z range]. */
const GROOMED: [number, number, number, number][] = [
  [-6, 6, -4, 290], [-6, 6, 384, SLOPE.length + 4], [-24, -20, 92, 232], [20, 24, 92, 228], [-24, -20, 396, 440], [20, 24, 396, 434],
];

/** Depth of the loose snow on the run (m). */
export function runPowder(x: number, z: number) {
  const wander = (fbm(x * 0.09 + 2, z * 0.06, 2, 83) - 0.5) * 5;
  let bare = 1 - THREE.MathUtils.smoothstep(Math.abs(x), SLOPE.width / 2 - 6, SLOPE.width / 2 - 3), loose = 1;
  for (const [x0, x1, z0, z1] of BARE) bare = Math.min(bare, clearOf(x, z, x0, x1, z0, z1));
  for (const [x0, x1, z0, z1] of GROOMED) loose = Math.min(loose, clearOf(x + wander, z, x0, x1, z0, z1, 3));
  return drifted(x, z, loose, bare * THREE.MathUtils.smoothstep(z, -1, 6) * (1 - THREE.MathUtils.smoothstep(z, SLOPE.length - 12, SLOPE.length - 4)));
}

/**
 * Ramp curve of the kickers (height grows as t^LIP_CURVE). The lip angle is
 * LIP_CURVE x height / length: 1.6 gives a ~18-23° lip off the slope, which
 * suits the dug landings (steeper ramps throw you too high for them).
 */
const LIP_CURVE = 1.6;

type ColliderKind = 'box' | 'mesh' | 'none';

export class TestSlope {
  readonly frame = new THREE.Group();
  readonly root = new THREE.Group();
  /** Grindable lines, filled in once the course is built. */
  readonly rails: Rail[] = [];
  readonly pipes: Halfpipe[] = [];
  /** Jumps, for the approach camera: lip and start points (world) and half width. */
  readonly kickers: { start: THREE.Vector3; lip: THREE.Vector3; halfWidth: number }[] = [];
  private kickerDefs: { x: number; z: number; width: number; length: number; height: number }[] = [];
  private pipeDefs: { x: number; z: number; length: number; flat: number; radius: number; opts: PipeOpts }[] = [];
  private railDefs: { mesh: THREE.Mesh; half: number; top: number; halfWidth: number; kind: 'rail' | 'box' }[] = [];
  /** Trees, walls and rocks that knock the rider down (by collider handle). */
  readonly solids = new Map<number, SolidKind>();
  /** Materials that can show the dent of a hit. */
  readonly solidMaterials = RESORT_SOLID;
  private colliderMeshes: { mesh: THREE.Mesh; kind: ColliderKind; friction: number }[] = [];

  /** Loose snow lying on the run (looks only). */
  powder!: Powder;
  // Soft wind-packed snow.
  readonly snowTex = makeSnowTextures();
  private wallMat?: THREE.MeshStandardMaterial;
  private rockMat?: THREE.MeshStandardMaterial;
  private resort?: Resort;
  /** Animate the world (chairlift). */
  private forest?: ReturnType<typeof createForest>;
  private outerForest?: ReturnType<typeof createForest>;
  update(dt: number, eye?: THREE.Vector3) {
    this.resort?.update(dt);
    if (eye) {
      this.forest?.updateLod(eye);
      this.outerForest?.updateLod(eye);
    }
  }
  private mats = {
    snow: new THREE.MeshStandardMaterial({
      color: 0xfffefe,
      roughness: 0.98,
      vertexColors: true, // baked hollows/crests/patches (terrainShade.ts)
      map: this.snowTex.map,
      normalMap: this.snowTex.normal,
      normalScale: new THREE.Vector2(0.8, 0.8),
    }),
    // Shaped park features: packed, slightly bluer snow so they read against the run.
    feature: new THREE.MeshStandardMaterial({
      color: 0xdcecfb,
      roughness: 0.95,
      map: inMetres(this.snowTex.map),
      normalMap: inMetres(this.snowTex.normal),
      normalScale: new THREE.Vector2(0.9, 0.9),
    }),
    lip: new THREE.MeshStandardMaterial({ color: 0x0e98ad, roughness: 0.6 }),
    // Park kit in SEND IT colours: brushed steel rails, boxes with a slick
    // dark top and baby-blue sides, white gates with blue banners.
    rail: new THREE.MeshStandardMaterial({ map: railSkin(0x7d8a97), roughness: 0.34, metalness: 0.3 }),
    post: new THREE.MeshStandardMaterial({ color: 0x2b3440, roughness: 0.55, metalness: 0.4 }),
    box: new THREE.MeshStandardMaterial({ color: 0x3f9fd4, roughness: 0.45 }),
    boxSide: new THREE.MeshStandardMaterial({ map: boxSideTexture('#2f86b8', '#bfe4f5'), roughness: 0.5 }),
    boxTop: new THREE.MeshStandardMaterial({ map: boxTopSkin(0x46566a), roughness: 0.3, metalness: 0.15 }),
    gate: new THREE.MeshStandardMaterial({ color: 0xc08a5c, map: timberSkin(), roughness: 0.75 }),
    banner: new THREE.MeshStandardMaterial({ color: 0x35b8b4, roughness: 0.55 }),
  };

  constructor(private scene: THREE.Scene, private world: RAPIER_NS.World, private R: Rapier) {
    this.frame.rotation.x = THREE.MathUtils.degToRad(SLOPE.angleDeg);
    this.root.add(this.frame);
    scene.add(this.root);

    this.buildGround();
    this.buildStartGate();

    // Kicker line down the middle: small, medium, big.
    // Heights suit the speed you arrive with (~45, ~65, ~75 km/h).
    this.kicker(LANES.kickers, 80, 6, 5, 1.0);
    this.kicker(LANES.kickers, 150, 8, 7, 1.6);
    this.kicker(LANES.kickers, 225, 10, 9, 2.3);

    // Jib lanes on each side.
    this.rail(LANES.rail, 110, 14);
    this.funBox(LANES.box, 110, 3.2, 12);
    this.rail(LANES.rail, 200, 18);
    this.funBox(LANES.box, 200, 4, 16);

    // Short halfpipe near the bottom of the middle lane.
    this.halfpipe(0, 300, 80);

    // Lower section: one more jib on each side, a final kicker, a centre box, then the finish.
    this.rail(LANES.rail, 412, 16);
    // Down rails that follow the fall line: ollie on, ride it out.
    this.rail(-30, 146, 14, 0.6, 0.6);
    this.rail(30, 324, 14, 0.6, 0.6);
    this.funBox(LANES.box, 412, 3.6, 14);
    this.kicker(LANES.kickers, 462, 10, 8, 2.1);
    // Quarterpipe along the right edge of the lower run: a 4 m wall facing the
    // run that grows out of the snow and sinks back into it, so you can carve
    // up it straight or on an angle from the box lane.
    this.quarterpipe(26, 436, 90);
    this.funBox(0, 544, 3.6, 16);
    this.buildGate('FINISH', this.frame, RUN.finishZ);

    this.buildScenery();
    this.buildMarkers();
    dressRun(this.frame, SLOPE.length, SLOPE.width, runHeight, this.kickerDefs.map(k => ({ x: k.x, z: k.z + k.length, half: k.width / 2 })));
    this.buildColliders();
    for (const d of this.kickerDefs)
      this.kickers.push({
        start: this.frame.localToWorld(new THREE.Vector3(d.x, 0, d.z)),
        lip: this.frame.localToWorld(new THREE.Vector3(d.x, d.height, d.z + d.length)),
        halfWidth: d.width / 2,
      });
    for (const d of this.pipeDefs) this.pipes.push(new Halfpipe(this.frame, d.x, d.z, d.length, d.flat, d.radius, d.opts));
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

  /** Where the timed run ends (slope z). */
  get finishZ(): number {
    return RUN.finishZ;
  }

  /** Height (world y) of the flat runout at the bottom. */
  get bottomY(): number {
    return -SLOPE.length * Math.sin(THREE.MathUtils.degToRad(SLOPE.angleDeg));
  }

  // ---------------------------------------------------------------- builders

  private add(mesh: THREE.Mesh, parent: THREE.Object3D, kind: ColliderKind, friction = 0.05) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    parent.add(mesh);
    if (kind !== 'none') this.colliderMeshes.push({ mesh, kind, friction });
    return mesh;
  }

  private buildGround() {
    const { length, width, runout, angleDeg } = SLOPE;
    const a = THREE.MathUtils.degToRad(angleDeg);

    // Main slope: a thick slab whose top face is the snow surface (y = 0).
    // Natural mountain snow: long rolls, cross-slope tilts and wind-blown lumps,
    // eased flat around the park features so takeoffs and rails stay true.
    const segX = 60, segZ = Math.round(length / 1.9);
    const geo = new THREE.PlaneGeometry(width, length + 4, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, 0, length / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) pos.setY(i, runHeight(pos.getX(i), pos.getZ(i)));
    const slab = new THREE.Mesh(geo, this.mats.snow);
    slab.userData.solid = geo.clone(); // what you ride on, under the loose snow
    this.powder = new Powder(geo, a, runPowder);
    addPowderLook(this.mats.snow);
    slab.renderOrder = GROUND_ORDER;
    geo.computeVertexNormals();
    bakeSnowShade(geo, { cavity: 1.4 });
    this.powder.shade(geo);
    setUvFromXZ(slab, SNOW_TILE);
    const lines = buildRiddenLines(gridHeight(geo), width / 2, length, isTouch ? 26 : 44);
    lines.renderOrder = 1;
    this.frame.add(lines);
    this.add(slab, this.frame, 'mesh').castShadow = false;
    // Solid base underneath so nothing can slip through a seam. It must sit
    // below the lowest dip of the snow (hills and dug landings go ~5 m down),
    // or it becomes an invisible flat floor you land on instead of the snow.
    const base = new THREE.Mesh(whiteColors(new THREE.BoxGeometry(width, 4, length + 4)), this.mats.snow);
    base.position.set(0, -9, length / 2);
    this.add(base, this.frame, 'box').castShadow = false;

    // Flat top platform.
    const top = new THREE.Mesh(whiteColors(new THREE.BoxGeometry(width, 4, 40)), this.mats.snow);
    top.position.set(0, -2, -20);
    setUv(top, width / SNOW_TILE, 40 / SNOW_TILE);
    this.add(top, this.root, 'box').castShadow = false;

    // Flat runout at the bottom.
    const bottom = new THREE.Mesh(whiteColors(new THREE.BoxGeometry(width, 4, runout)), this.mats.snow);
    // 3 cm under the end of the run's snow, so its front edge sits below the
    // surface instead of flush with it (a flush edge snags the board).
    bottom.position.set(0, -length * Math.sin(a) - 2.03, length * Math.cos(a) + runout / 2);
    setUv(bottom, width / SNOW_TILE, runout / SNOW_TILE);
    // Grippier snow on the flat so riders coast to a stop.
    this.add(bottom, this.root, 'box', 0.35).castShadow = false;

    // No berm: the runout flows on into the resort valley.
  }

  private buildStartGate() {
    this.buildGate('SEND IT', this.root, -6);
  }

  /** A banner gate across the run (start or finish). */
  private buildGate(text: string, parent: THREE.Object3D, z: number) {
    const g = new THREE.Group();
    g.position.set(0, parent === this.frame ? runHeight(0, z) : 0, z);
    for (const x of [-9, 9]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.6, 6, 0.6), this.mats.gate);
      post.position.set(x, 3, 0);
      this.add(post, g, 'none');
    }
    const banner = new THREE.Mesh(new THREE.BoxGeometry(19, 1.6, 0.3), this.mats.banner);
    banner.position.set(0, 6, 0);
    this.add(banner, g, 'none');
    const label = new THREE.Mesh(
      new THREE.PlaneGeometry(14, 1.3),
      new THREE.MeshBasicMaterial({ map: makeTextTexture(text), transparent: true }),
    );
    label.position.set(0, 6, 0.16);
    label.rotation.y = Math.PI; // face riders coming from behind the gate... and the camera
    const label2 = label.clone();
    label2.position.z = -0.16;
    label2.rotation.y = 0;
    g.add(label, label2);
    parent.add(g);
  }

  /** A jump: curved ramp rising to a lip, then a flat-ish table that drops off. */
  private kicker(x: number, z: number, width: number, length: number, height: number) {
    this.kickerDefs.push({ x, z, width, length, height });
    const shape = new THREE.Shape();
    const steps = 16;
    shape.moveTo(0, -0.3);
    // The ramp starts a few centimetres under the run's snow and rises out of
    // it, so the board meets a gently tilted face, never the kicker's front
    // edge (a separate collider's edge lying flush with the snow catches the
    // board and costs speed).
    const sink = 0.04;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      // Transition curve: starts flush with the snow and ends in a proper
      // 26–32° lip (relative to the hill), like a real slopestyle kicker.
      shape.lineTo(t * length, (height + sink) * Math.pow(t, LIP_CURVE) - sink);
    }
    shape.lineTo(length + height * 0.6, height * 0.92);
    shape.lineTo(length + height * 1.6, -0.3);
    shape.lineTo(0, -0.3);

    const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false, curveSegments: 1 });
    geo.rotateY(-Math.PI / 2); // shape X -> slope z, extrusion -> slope x
    geo.translate(width / 2, 0, 0);
    const mesh = new THREE.Mesh(geo, this.mats.feature);
    mesh.position.set(x, 0, z);
    this.add(mesh, this.frame, 'mesh', 0.04);

    // Blue lip marker so the takeoff reads at speed.
    const lip = new THREE.Mesh(new THREE.BoxGeometry(width + 0.05, 0.08, 0.5), this.mats.lip);
    lip.position.set(x, height + 0.02, z + length - 0.2);
    lip.rotation.x = -Math.atan(LIP_CURVE * height / length);
    this.add(lip, this.frame, 'none');
  }

  /**
   * A rail. Default: a slide-on rail that starts at snow level and rises a
   * little above the hill (an easy "up" rail). frontH = backH gives a down
   * rail that follows the slope (ollie onto it).
   */
  private rail(x: number, z: number, length: number, frontH = -0.07, backH = 0.9) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    const pitch = Math.atan2(backH - frontH, length);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, length), this.mats.rail);
    bar.position.set(0, (frontH + backH) / 2, length / 2);
    bar.rotation.x = -pitch;
    this.add(bar, g, 'box', 0.02);
    // What you see: a round steel tube along the (hidden) collision bar's top.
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

  private funBox(x: number, z: number, width: number, length: number) {
    const h = 0.7;
    // Sides baby blue, slick dark riding surface on top.
    const m = this.mats;
    const top = new THREE.Mesh(new THREE.BoxGeometry(width, h, length), [m.boxSide, m.boxSide, m.boxTop, m.box, m.box, m.box]);
    top.position.set(x, h / 2, z + length / 2);
    this.add(top, this.frame, 'box', 0.03);
    this.railDefs.push({ mesh: top, half: length / 2, top: h / 2, halfWidth: width / 2, kind: 'box' });
    // Little on-ramp so it can be ridden straight onto.
    const shape = new THREE.Shape();
    shape.moveTo(0, -0.1);
    shape.lineTo(2.4, h);
    shape.lineTo(2.4, -0.1);
    shape.lineTo(0, -0.1);
    const geo = new THREE.ExtrudeGeometry(shape, { depth: width, bevelEnabled: false });
    geo.rotateY(-Math.PI / 2);
    geo.translate(width / 2, 0, 0);
    const ramp = new THREE.Mesh(geo, this.mats.feature);
    ramp.position.set(x, 0, z - 2.4);
    this.add(ramp, this.frame, 'mesh', 0.04);
  }

  /**
   * A halfpipe built up from the slope: the run's own snow is the floor, with
   * two curved walls and decks. The walls grow out of the snow over the first
   * 10 m (no cliff-like wall ends to ride into), and the visible shape and the
   * collision shape are the same geometry as the analytic riding profile.
   */
  private halfpipe(x: number, z: number, length: number) {
    this.pipe(x, z, length, 7, 6.5, { taperIn: 10, deck: 3, speedCheck: true }, true);
  }

  /** A quarterpipe: one curved wall (on the +x side) facing the run. */
  private quarterpipe(x: number, z: number, length: number) {
    this.pipe(x, z, length, 4, 4, { left: false, taperIn: 14, taperOut: 14, deck: 2.5, captureOpen: 2.5, speedCheck: false }, false);
  }

  private pipe(x: number, z: number, length: number, flat: number, radius: number, opts: PipeOpts, floor: boolean) {
    this.pipeDefs.push({ x, z, length, flat, radius, opts });
    const hp = new Halfpipe(this.frame, x, z, length, flat, radius, opts);
    const walls = new THREE.Mesh(pipeWallGeometry(hp), this.mats.feature);
    this.add(walls, this.frame, 'mesh', 0.04);
    if (floor) {
      // Packed pipe floor (looks only: the run's snow underneath is what you ride on).
      const fl = new THREE.Mesh(new THREE.PlaneGeometry(flat * 2, length).rotateX(-Math.PI / 2), this.mats.feature);
      fl.position.set(x, 0.012, z + length / 2);
      setUv(fl, flat * 2, length);
      this.add(fl, this.frame, 'none').castShadow = false;
    }
    // Blue coping lines painted along each lip, following it where the wall tapers.
    for (const side of [-1, 1]) {
      if (!hp.hasWall(side)) continue;
      const pts: number[] = [];
      const idx: number[] = [];
      const n = Math.ceil(length / 0.5);
      for (let i = 0; i <= n; i++) {
        const zz = z + (i / n) * length;
        const top = hp.maxAngle(zz);
        const u = flat + radius * Math.sin(top), y = radius * (1 - Math.cos(top)) + 0.012;
        pts.push(x + side * (u + 0.02), y, zz, x + side * (u + 0.32), y, zz);
        if (i < n) {
          const a = i * 2;
          if (side > 0) idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
          else idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      g.setIndex(idx);
      g.computeVertexNormals();
      this.add(new THREE.Mesh(g, this.mats.lip), this.frame, 'none').castShadow = false;
    }
  }

  private buildScenery() {
    const { length, width } = SLOPE;
    const half = width / 2;

    // Valley walls either side of the run (rideable, so they get colliders).
    const wallMat = (this.wallMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: 0.92,
      normalMap: this.snowTex.normal,
      normalScale: new THREE.Vector2(0.3, 0.3),
    }));
    for (const wall of createWalls(half, -70, length + 30, wallMat)) {
      setUvFromXZ(wall, 4);
      this.add(wall, this.frame, 'mesh', 0.06).castShadow = false;
    }

    this.root.updateMatrixWorld(true);
    // The mountain all around, out to the horizon: it continues the walls,
    // climbs to the summit behind the start, opens into the resort valley
    // below the finish and builds into real ranges in the distance.
    const mtn = buildMountain({ lowDetail: isTouch });
    this.scene.add(mtn.mesh, mtn.forest);
    this.outerForest = mtn.forest;
    // The sun's shadow box only covers ~80 m round the rider, so on phones the
    // far mountain and its forest skip shadow lookups on every pixel they cover.
    if (isTouch) for (const o of [mtn.mesh, mtn.forest]) o.traverse((m) => ((m as THREE.Mesh).isMesh ? ((m as THREE.Mesh).receiveShadow = false) : null));

    // Resort in the valley and a chairlift up the right side of the run.
    const ground = (x: number, z: number) => mountainHeight(x, z, false);
    this.resort = buildResort(ground, this.world, this.R, this.solids);
    this.scene.add(this.resort.group);

    // Rock outcrops: on the slopes beside the run (solid) and across the mountain (scenery).
    const normalAt = (x: number, z: number) =>
      new THREE.Vector3(ground(x - 2, z) - ground(x + 2, z), 4, ground(x, z - 2) - ground(x, z + 2)).normalize();
    const near = scatterOutcrops(isTouch ? 40 : 60, 5, (rand) => {
      const side = rand() < 0.5 ? -1 : 1;
      const d = 26 + rand() * 110;
      const X = side * (half + d);
      if (Math.abs(X - 60) < 9) return null; // lift line
      const Z = -40 + rand() * 640;
      return { p: new THREE.Vector3(X, ground(X, Z), Z), n: normalAt(X, Z), collide: true, scale: 0.8 };
    }, ground);
    const forest = createForest(isTouch ? 850 : 1400, half, -60, length + 25, (x, y, z) => this.frame.localToWorld(new THREE.Vector3(x, y, z)), false, near);
    this.root.add(forest);
    this.forest = forest;
    forestShade(forest, this.frame, this.mats.snow, wallMat);
    if (isTouch) forest.lodDist = 47;

    addForestContact(this.world, this.R, this.solids, forest, mtn.forest);
    const far = scatterOutcrops(isTouch ? 90 : 180, 9, (rand) => {
      const a = rand() * Math.PI * 2, r = 220 + rand() * 1800;
      const X = Math.cos(a) * r, Z = 300 + Math.sin(a) * r;
      if (Math.abs(X) < half + 150 && Z > -80 && Z < 1100) return null;
      const n = normalAt(X, Z);
      if (n.y > 0.93 || n.y < 0.55) return null; // on slopes, where rock pokes through
      return { p: new THREE.Vector3(X, ground(X, Z), Z), n, collide: false, scale: 2.5 };
    }, ground);
    const rocks = buildRocks([...near, ...far], this.world, this.R, this.solids);
    this.rockMat = rocks.material;
    this.scene.add(rocks.group);
    const R = this.R;
    this.world.createCollider(
      R.ColliderDesc.trimesh(mtn.collider.vertices, mtn.collider.indices, R.TriMeshFlags.FIX_INTERNAL_EDGES)
        .setFriction(0.06)
        .setFrictionCombineRule(R.CoefficientCombineRule.Min),
    );
  }

  /**
   * Apply mountain backdrop textures.
   * UV units: run slab 3 m, park features 1 m (extruded in metres), walls 4 m.
   */
  applyPhotoAssets(a: PhotoAssets) {
    // Keep groomers and lips clean. Reserve the scans for off-piste walls.
    if (a.snow) {
      if (this.wallMat) applyTextureSet(this.wallMat, a.snow2 ?? a.snow, 4, { normalScale: 0.8, roughness: 1, color: false });
    }
    if (a.rock) {
      if (this.wallMat) addTriplanarRock(this.wallMat, a.rock, 6);
      if (this.rockMat) addTriplanarRock(this.rockMat, a.rock, 3);
    }
  }

  /** Orange boundary poles and blue dye lines: give the white run shape and a sense of speed. */
  private buildMarkers() {
    const { length, width } = SLOPE;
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

    // Dye lines marking the edges of the groomed run.
    const dye = new THREE.MeshBasicMaterial({ color: 0x35b8b4, transparent: true, opacity: 0.55, depthWrite: false });
    for (const side of [-1, 1]) {
      const line = new THREE.Mesh(new THREE.PlaneGeometry(0.35, length), dye);
      line.rotation.x = -Math.PI / 2;
      line.position.set(side * (width / 2 - 2.5), 0.02, length / 2);
      this.frame.add(line);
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
        desc = R.ColliderDesc.trimesh(verts, idx, R.TriMeshFlags.FIX_INTERNAL_EDGES); // no bumps at triangle seams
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

function setUv(mesh: THREE.Mesh, u: number, v: number) {
  const uv = mesh.geometry.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * u, uv.getY(i) * v);
  uv.needsUpdate = true;
}

function makeTextTexture(text: string) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.font = "italic 800 84px 'Barlow Condensed', Arial Black, Arial, sans-serif";
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 512, 52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function setUvFromXZ(mesh: THREE.Mesh, scale: number) {
  const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const uv = mesh.geometry.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / scale, pos.getZ(i) / scale);
  uv.needsUpdate = true;
}
