import * as THREE from 'three';
import { fbm } from './noise';
import type RAPIER_NS from '@dimforge/rapier3d-compat';
import type { Rail } from '../rider/rider';
import { Halfpipe } from '../rider/pipe';
import { createForest, createWalls, makeSnowTextures } from './scenery';
import { buildMountain, mountainHeight } from './mountain';
import { buildResort, type Resort } from './resort';
import { buildRocks, scatterOutcrops } from './rocks';
import { addSnowSparkle } from './sparkle';
import { SKY } from './sky';
import { RUN } from '../config/tuning';
import { bakeSnowShade, whiteColors } from './terrainShade';
import { addDetailSet, addTriplanarRock, applyTextureSet, type PhotoAssets } from './photoAssets';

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
  k *= THREE.MathUtils.smoothstep(z, 0, 25);
  k *= 1 - THREE.MathUtils.smoothstep(Math.abs(x), SLOPE.width / 2 - 6, SLOPE.width / 2);
  return h * k + landingShape(x, z);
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
  private pipeDefs: { x: number; z: number; length: number; flat: number; radius: number }[] = [];
  private railDefs: { mesh: THREE.Mesh; half: number; top: number; halfWidth: number; kind: 'rail' | 'box' }[] = [];
  private colliderMeshes: { mesh: THREE.Mesh; kind: ColliderKind; friction: number }[] = [];

  // Mostly natural snow: only a faint trace of old groomer lines.
  private snowTex = makeSnowTextures(0.06);
  private wallMat?: THREE.MeshStandardMaterial;
  private mountainMat?: THREE.MeshStandardMaterial;
  private rockMat?: THREE.MeshStandardMaterial;
  private resort?: Resort;
  /** Animate the world (chairlift). */
  update(dt: number) {
    this.resort?.update(dt);
  }
  private mats = {
    snow: new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.88,
      vertexColors: true, // baked hollows/crests/patches (terrainShade.ts)
      map: this.snowTex.map,
      normalMap: this.snowTex.normal,
      normalScale: new THREE.Vector2(0.7, 0.7),
    }),
    // Shaped park features: packed, slightly bluer snow so they read against the run.
    feature: new THREE.MeshStandardMaterial({
      color: 0xe4eefb,
      roughness: 0.7,
      normalMap: this.snowTex.normal,
      normalScale: new THREE.Vector2(0.25, 0.25),
    }),
    lip: new THREE.MeshStandardMaterial({ color: 0x5fb9e6, roughness: 0.6 }),
    // Park kit in SEND IT colours: brushed steel rails, boxes with a slick
    // dark top and baby-blue sides, white gates with blue banners.
    rail: new THREE.MeshStandardMaterial({ color: 0x7d8a97, roughness: 0.3, metalness: 0.85 }),
    post: new THREE.MeshStandardMaterial({ color: 0x2b3440, roughness: 0.55, metalness: 0.4 }),
    box: new THREE.MeshStandardMaterial({ color: 0x89cff0, roughness: 0.45 }),
    boxTop: new THREE.MeshStandardMaterial({ color: 0x2a3440, roughness: 0.22, metalness: 0.15 }),
    gate: new THREE.MeshStandardMaterial({ color: 0xf4f8fb, roughness: 0.5 }),
    banner: new THREE.MeshStandardMaterial({ color: 0x5fb9e6, roughness: 0.55 }),
  };

  constructor(private scene: THREE.Scene, private world: RAPIER_NS.World, private R: Rapier) {
    this.frame.rotation.x = THREE.MathUtils.degToRad(SLOPE.angleDeg);
    addSnowSparkle(this.mats.snow, SKY.sunDir);
    addSnowSparkle(this.mats.feature, SKY.sunDir, 30, 4);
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
    this.funBox(0, 544, 3.6, 16);
    this.buildGate('FINISH', this.frame, RUN.finishZ);

    this.buildScenery();
    this.buildMarkers();
    this.buildColliders();
    for (const d of this.kickerDefs)
      this.kickers.push({
        start: this.frame.localToWorld(new THREE.Vector3(d.x, 0, d.z)),
        lip: this.frame.localToWorld(new THREE.Vector3(d.x, d.height, d.z + d.length)),
        halfWidth: d.width / 2,
      });
    for (const d of this.pipeDefs) this.pipes.push(new Halfpipe(this.frame, d.x, d.z, d.length, d.flat, d.radius));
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
    geo.computeVertexNormals();
    bakeSnowShade(geo, { cavity: 1.4 });
    const slab = new THREE.Mesh(geo, this.mats.snow);
    setUvFromXZ(slab, 3);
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
    setUv(top, width / 3, 40 / 3);
    this.add(top, this.root, 'box').castShadow = false;

    // Flat runout at the bottom.
    const bottom = new THREE.Mesh(whiteColors(new THREE.BoxGeometry(width, 4, runout)), this.mats.snow);
    bottom.position.set(0, -length * Math.sin(a) - 2, length * Math.cos(a) + runout / 2);
    setUv(bottom, width / 3, runout / 3);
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
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      // Transition curve: starts flush with the snow and ends in a proper
      // 26–32° lip (relative to the hill), like a real slopestyle kicker.
      shape.lineTo(t * length, height * Math.pow(t, LIP_CURVE));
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
    const top = new THREE.Mesh(new THREE.BoxGeometry(width, h, length), [m.box, m.box, m.boxTop, m.box, m.box, m.box]);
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

  /** A halfpipe built up from the slope: flat bottom, two curved walls, decks. */
  private halfpipe(x: number, z: number, length: number) {
    const flat = 7, radius = 6.5, deck = 3, base = -0.4;
    this.pipeDefs.push({ x, z, length, flat, radius });
    const outer = flat + radius + deck;
    const seg = 20;
    // Profile: deck, quarter-circle wall (arc centre at deck height), flat, wall, deck.
    const pts: THREE.Vector2[] = [];
    pts.push(new THREE.Vector2(-outer, base), new THREE.Vector2(-outer, radius), new THREE.Vector2(-(flat + radius), radius));
    for (let i = 1; i <= seg; i++) {
      const a = (i / seg) * (Math.PI / 2); // 0 at coping, 90deg at bottom
      pts.push(new THREE.Vector2(-flat - radius * Math.cos(a), radius - radius * Math.sin(a)));
    }
    pts.push(new THREE.Vector2(flat, 0));
    for (let i = seg - 1; i >= 0; i--) {
      const a = (i / seg) * (Math.PI / 2);
      pts.push(new THREE.Vector2(flat + radius * Math.cos(a), radius - radius * Math.sin(a)));
    }
    pts.push(new THREE.Vector2(outer, radius), new THREE.Vector2(outer, base));
    const pipeShape = new THREE.Shape(pts);

    const geo = new THREE.ExtrudeGeometry(pipeShape, { depth: length, bevelEnabled: false, curveSegments: 1 });
    const mesh = new THREE.Mesh(geo, this.mats.feature);
    mesh.position.set(x, 0, z);
    this.add(mesh, this.frame, 'mesh', 0.04);

    // Blue coping lines painted flush on the deck along both walls (no raised curb).
    for (const side of [-1, 1]) {
      const coping = new THREE.Mesh(new THREE.PlaneGeometry(0.3, length).rotateX(-Math.PI / 2), this.mats.lip);
      coping.position.set(x + side * (flat + radius + 0.15), radius + 0.01, z + length / 2);
      this.add(coping, this.frame, 'none').castShadow = false;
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
      normalScale: new THREE.Vector2(0.35, 0.35),
    }));
    addSnowSparkle(wallMat, SKY.sunDir);
    for (const wall of createWalls(half, -70, length + 30, wallMat)) {
      setUvFromXZ(wall, 4);
      this.add(wall, this.frame, 'mesh', 0.06).castShadow = false;
    }

    this.root.updateMatrixWorld(true);
    const forest = createForest(isTouch ? 850 : 1400, half, -60, length + 25, (x, y, z) => this.frame.localToWorld(new THREE.Vector3(x, y, z)));
    this.root.add(forest);

    // The mountain all around, out to the horizon: it continues the walls,
    // climbs to the summit behind the start, opens into the resort valley
    // below the finish and builds into real ranges in the distance.
    const mtn = buildMountain({ lowDetail: isTouch });
    this.mountainMat = mtn.material;
    addSnowSparkle(mtn.material, SKY.sunDir, 22, 4);
    this.scene.add(mtn.mesh, mtn.forest);

    // Resort in the valley and a chairlift up the right side of the run.
    const ground = (x: number, z: number) => mountainHeight(x, z, false);
    this.resort = buildResort(ground, this.world, this.R);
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
    const far = scatterOutcrops(isTouch ? 90 : 180, 9, (rand) => {
      const a = rand() * Math.PI * 2, r = 220 + rand() * 1800;
      const X = Math.cos(a) * r, Z = 300 + Math.sin(a) * r;
      if (Math.abs(X) < half + 150 && Z > -80 && Z < 1100) return null;
      const n = normalAt(X, Z);
      if (n.y > 0.93 || n.y < 0.55) return null; // on slopes, where rock pokes through
      return { p: new THREE.Vector3(X, ground(X, Z), Z), n, collide: false, scale: 2.5 };
    }, ground);
    const rocks = buildRocks([...near, ...far], this.world, this.R);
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
   * Swap the procedural snow and rock for photo-scanned textures.
   * UV units: run slab 3 m, park features 1 m (extruded in metres), walls 4 m.
   */
  applyPhotoAssets(a: PhotoAssets) {
    if (a.snow) {
      // Run: natural snow, the scan's grain, crust and tone over a faint trace of old corduroy.
      // A second scan shows through in soft patches a few tens of metres across.
      addDetailSet(this.mats.snow, a.snow, 3 / a.snow.info.meters, { normal: 1.1, color: 0.8, roughness: 0.95, alt: a.snow2, altPatch: 0.12 });
      // Shaped park snow: smoother, slicker, slightly bluer, same scan.
      addDetailSet(this.mats.feature, a.snow, 1 / a.snow.info.meters, { normal: 0.4, color: 0.35, roughness: 0.8 });
      // Off-piste walls are ungroomed, so the raw scan reads right there.
      if (this.wallMat) applyTextureSet(this.wallMat, a.snow2 ?? a.snow, 4, { normalScale: 0.8, roughness: 1 });
    }
    if (a.rock) {
      if (this.wallMat) addTriplanarRock(this.wallMat, a.rock, 6);
      if (this.mountainMat) addTriplanarRock(this.mountainMat, a.rock, 14);
      if (this.rockMat) addTriplanarRock(this.rockMat, a.rock, 3);
    }
  }

  /** Orange boundary poles and blue dye lines: give the white run shape and a sense of speed. */
  private buildMarkers() {
    const { length, width } = SLOPE;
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

    // Dye lines marking the edges of the groomed run.
    const dye = new THREE.MeshBasicMaterial({ color: 0x3a8dff, transparent: true, opacity: 0.55, depthWrite: false });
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
        const geo = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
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
