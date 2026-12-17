import * as THREE from 'three';
import type RAPIER_NS from '@dimforge/rapier3d-compat';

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
  length: 420,
  width: 80,
  runout: 140,
};

/** Lanes (slope-space x) used when dropping the test rider. */
export const LANES = { kickers: 0, rail: -22, box: 22 };

type ColliderKind = 'box' | 'mesh' | 'none';

export class TestSlope {
  readonly frame = new THREE.Group();
  readonly root = new THREE.Group();
  private colliderMeshes: { mesh: THREE.Mesh; kind: ColliderKind; friction: number }[] = [];

  private mats = {
    snow: new THREE.MeshStandardMaterial({ color: 0xf4f8ff, roughness: 0.9, map: makeSnowTexture() }),
    feature: new THREE.MeshStandardMaterial({ color: 0xc6d6ea, roughness: 0.75 }),
    lip: new THREE.MeshStandardMaterial({ color: 0x2e86ff, roughness: 0.6 }),
    rail: new THREE.MeshStandardMaterial({ color: 0xff4d2e, roughness: 0.35, metalness: 0.6 }),
    post: new THREE.MeshStandardMaterial({ color: 0x404a57, roughness: 0.6 }),
    box: new THREE.MeshStandardMaterial({ color: 0xffb020, roughness: 0.5 }),
    gate: new THREE.MeshStandardMaterial({ color: 0x0d1b2a, roughness: 0.5 }),
    banner: new THREE.MeshStandardMaterial({ color: 0xff4d2e, roughness: 0.6 }),
  };

  constructor(private scene: THREE.Scene, private world: RAPIER_NS.World, private R: Rapier) {
    this.frame.rotation.x = THREE.MathUtils.degToRad(SLOPE.angleDeg);
    this.root.add(this.frame);
    scene.add(this.root);

    this.buildGround();
    this.buildStartGate();

    // Kicker line down the middle: small, medium, big.
    this.kicker(LANES.kickers, 80, 6, 5, 1.2);
    this.kicker(LANES.kickers, 150, 8, 8, 2.0);
    this.kicker(LANES.kickers, 225, 10, 11, 3.0);

    // Jib lanes on each side.
    this.rail(LANES.rail, 110, 14);
    this.funBox(LANES.box, 110, 3.2, 12);
    this.rail(LANES.rail, 200, 18);
    this.funBox(LANES.box, 200, 4, 16);

    // Short halfpipe near the bottom of the middle lane.
    this.halfpipe(0, 300, 80);

    this.buildScenery();
    this.buildColliders();
  }

  /** Convert a slope-space point to world space. */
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
    const slab = new THREE.Mesh(new THREE.BoxGeometry(width, 4, length + 4), this.mats.snow);
    slab.position.set(0, -2, length / 2);
    setUv(slab, width / 8, length / 8);
    this.add(slab, this.frame, 'box').castShadow = false;

    // Flat top platform.
    const top = new THREE.Mesh(new THREE.BoxGeometry(width, 4, 40), this.mats.snow);
    top.position.set(0, -2, -20);
    setUv(top, width / 8, 5);
    this.add(top, this.root, 'box').castShadow = false;

    // Flat runout at the bottom.
    const bottom = new THREE.Mesh(new THREE.BoxGeometry(width, 4, runout), this.mats.snow);
    bottom.position.set(0, -length * Math.sin(a) - 2, length * Math.cos(a) + runout / 2);
    setUv(bottom, width / 8, runout / 8);
    // Grippier snow on the flat so riders coast to a stop.
    this.add(bottom, this.root, 'box', 0.35).castShadow = false;

    // Snow berm at the very end as a backstop.
    const berm = new THREE.Mesh(new THREE.BoxGeometry(width, 3, 4), this.mats.snow);
    berm.position.set(0, -length * Math.sin(a) + 1.5, length * Math.cos(a) + runout - 2);
    this.add(berm, this.root, 'box', 0.5);
  }

  private buildStartGate() {
    const g = new THREE.Group();
    g.position.set(0, 0, -6);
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
      new THREE.MeshBasicMaterial({ map: makeTextTexture('SEND IT'), transparent: true }),
    );
    label.position.set(0, 6, 0.16);
    label.rotation.y = Math.PI; // face riders coming from behind the gate... and the camera
    const label2 = label.clone();
    label2.position.z = -0.16;
    label2.rotation.y = 0;
    g.add(label, label2);
    this.root.add(g);
  }

  /** A jump: curved ramp rising to a lip, then a flat-ish table that drops off. */
  private kicker(x: number, z: number, width: number, length: number, height: number) {
    const shape = new THREE.Shape();
    const steps = 16;
    shape.moveTo(0, -0.3);
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      // Transition curve: starts flush with the snow, ends at a steep-ish lip.
      shape.lineTo(t * length, height * Math.pow(t, 1.8));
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
    lip.rotation.x = -Math.atan(1.8 * height / length);
    this.add(lip, this.frame, 'none');
  }

  private rail(x: number, z: number, length: number) {
    const g = new THREE.Group();
    g.position.set(x, 0, z);
    // Front end starts at snow level so the no-controls test rider can slide on.
    // (Once ollies exist in step 2 this can become a proper raised rail.)
    const frontH = 0.04, backH = 0.9;
    const pitch = Math.atan2(backH - frontH, length);
    const bar = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, length), this.mats.rail);
    bar.position.set(0, (frontH + backH) / 2, length / 2);
    bar.rotation.x = -pitch;
    this.add(bar, g, 'box', 0.02);
    for (const t of [0.08, 0.5, 0.92]) {
      const h = frontH + (backH - frontH) * t;
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.12, h, 0.12), this.mats.post);
      post.position.set(0, h / 2, length * t);
      this.add(post, g, 'none');
    }
    this.frame.add(g);
  }

  private funBox(x: number, z: number, width: number, length: number) {
    const h = 0.7;
    const top = new THREE.Mesh(new THREE.BoxGeometry(width, h, length), this.mats.box);
    top.position.set(x, h / 2, z + length / 2);
    this.add(top, this.frame, 'box', 0.03);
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

    // Blue coping lines along both walls.
    for (const side of [-1, 1]) {
      const coping = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.1, length), this.mats.lip);
      coping.position.set(x + side * (flat + radius + 0.15), radius + 0.05, z + length / 2);
      this.add(coping, this.frame, 'none');
    }
  }

  private buildScenery() {
    const rand = mulberry32(7);
    const { length, width } = SLOPE;

    // Pine trees along both edges of the run (instanced for phone performance).
    const count = 260;
    const foliage = new THREE.InstancedMesh(
      new THREE.ConeGeometry(1.8, 6, 7),
      new THREE.MeshStandardMaterial({ color: 0x1f5a45, roughness: 0.9, flatShading: true }),
      count,
    );
    const trunk = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(0.25, 0.3, 1.6, 6),
      new THREE.MeshStandardMaterial({ color: 0x5a3d2b, roughness: 1 }),
      count,
    );
    foliage.castShadow = true;
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    this.frame.updateMatrix();
    for (let i = 0; i < count; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const x = side * (width / 2 + 3 + rand() * 22);
      const z = -20 + rand() * (length + 30);
      const k = 0.7 + rand() * 0.9;
      p.set(x, 0, z);
      p.applyMatrix4(this.frame.matrix);
      // Trees grow straight up in world space even though the ground is tilted.
      q.identity();
      s.set(k, k, k);
      m.compose(p.clone().add(new THREE.Vector3(0, 0.8 * k, 0)), q, s);
      trunk.setMatrixAt(i, m);
      m.compose(p.clone().add(new THREE.Vector3(0, 4.2 * k, 0)), q, s);
      foliage.setMatrixAt(i, m);
    }
    this.root.add(foliage, trunk);

    // Snow beyond the run edges so trees are not floating.
    for (const side of [-1, 1]) {
      const shoulder = new THREE.Mesh(new THREE.BoxGeometry(60, 4, length + 40), this.mats.snow);
      shoulder.position.set(side * (width / 2 + 30), -2.05, length / 2 - 10);
      setUv(shoulder, 8, length / 8);
      shoulder.receiveShadow = true;
      this.frame.add(shoulder);
    }

    // Distant peaks for a sense of place.
    const peakMat = new THREE.MeshStandardMaterial({ color: 0xe9f1fb, roughness: 1, flatShading: true });
    const rockMat = new THREE.MeshStandardMaterial({ color: 0x6f7d8c, roughness: 1, flatShading: true });
    for (let i = 0; i < 14; i++) {
      const ang = (i / 14) * Math.PI * 2 + rand() * 0.3;
      const dist = 700 + rand() * 300;
      const h = 180 + rand() * 260;
      const peak = new THREE.Mesh(new THREE.ConeGeometry(h * 0.9, h, 6), rand() > 0.35 ? peakMat : rockMat);
      peak.position.set(Math.cos(ang) * dist, this.bottomY - 40 + h / 2, length / 2 + Math.sin(ang) * dist);
      peak.rotation.y = rand() * Math.PI;
      this.scene.add(peak);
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
        desc = R.ColliderDesc.trimesh(verts, idx);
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

function makeSnowTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f4f8ff';
  g.fillRect(0, 0, 256, 256);
  const rand = mulberry32(3);
  // Faint corduroy grooves give a strong sense of speed.
  for (let x = 0; x < 256; x += 8) {
    g.fillStyle = `rgba(150,175,210,${0.08 + rand() * 0.06})`;
    g.fillRect(x, 0, 3, 256);
  }
  for (let i = 0; i < 900; i++) {
    g.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.9)' : 'rgba(170,190,220,0.25)';
    g.fillRect(rand() * 256, rand() * 256, 1 + rand() * 2, 1 + rand() * 2);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function makeTextTexture(text: string) {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 96;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.font = 'italic 900 80px Arial Black, Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 512, 52);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function mulberry32(seed: number) {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
