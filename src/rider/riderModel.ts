import * as THREE from 'three';

export type GrabName = 'Indy' | 'Melon' | 'Nose grab' | 'Tail grab' | 'Stalefish';

export interface RiderColors {
  jacket: number;
  jacketTrim: number;
  pants: number;
  helmet: number;
  goggles: number;
  boardTop: number;
  boardBase: number;
}

export const DEFAULT_COLORS: RiderColors = {
  jacket: 0xff4d2e,
  jacketTrim: 0xffd23f,
  pants: 0x23364d,
  helmet: 0xf5f7fa,
  goggles: 0xff8a00,
  boardTop: 0x101c2b,
  boardBase: 0x2e86ff,
};

/** Everything the animation needs each frame. All angles in radians. */
export interface PoseParams {
  crouch: number; // 0 standing tall .. 1 deep crouch (negative = extended, e.g. ollie pop)
  edge: number; // -1..1 board edge roll on the snow
  lean: number; // -1..1 body angulation into the turn
  twist: number; // upper body rotation relative to the board (wind-up, counter-rotation, spin lead)
  tuck: number; // 0..1 knees pulled up to the chest (air)
  tweakPitch: number; // board tweak relative to body (grabs)
  tweakRoll: number;
  grab: GrabName | null;
  grabAmount: number; // 0..1
  armSwing: number; // -1..1 arms thrown in a spin direction
  chatter: number; // 0..1 board vibration at speed
  bend: number; // extra forward spine bend
  look: number; // head yaw relative to torso
}

const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

/**
 * Procedurally animated snowboarder.
 *
 * Model space: origin at the base of the board, +z = nose, +x = toe edge
 * (the rider's chest faces +x), +y = up. The rider is a small rig: pelvis,
 * spine, head, two-bone legs from hips to bindings and two-bone arms from
 * shoulders to hand targets, solved with analytic IK every frame. That lets
 * knees really bend, the board lift into a tuck and hands reach the board.
 */
export class RiderModel {
  readonly root = new THREE.Group();
  readonly board = new THREE.Group();
  private pelvis = new THREE.Group();
  private spine = new THREE.Group();
  private head = new THREE.Group();

  private legs: Limb[] = [];
  private arms: Limb[] = [];
  private boots: THREE.Mesh[] = [];
  private t = 0;

  // Rig dimensions (metres).
  private readonly thigh = 0.47;
  private readonly shin = 0.47;
  private readonly upperArm = 0.3;
  private readonly foreArm = 0.29;
  private readonly footZ = 0.27;
  private readonly ankleY = 0.2;
  private readonly hipHalf = 0.12;
  private readonly shoulderHalf = 0.2;
  private readonly shoulderY = 0.5;

  constructor(colors: RiderColors = DEFAULT_COLORS) {
    const mat = (c: number, rough = 0.6, metal = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });
    const jacket = mat(colors.jacket, 0.55);
    const trim = mat(colors.jacketTrim, 0.5);
    const pants = mat(colors.pants, 0.75);
    const helmet = mat(colors.helmet, 0.25);
    const goggle = new THREE.MeshStandardMaterial({ color: colors.goggles, roughness: 0.08, metalness: 0.7, emissive: colors.goggles, emissiveIntensity: 0.12 });
    const dark = mat(0x1a1f26, 0.7);
    const glove = mat(0x1a1f26, 0.8);
    const skin = mat(0xe9bf9d, 0.8);

    // ---------------------------------------------------------------- board
    const deck = new THREE.Mesh(roundedBoard(1.56, 0.29, 0.035), mat(colors.boardTop, 0.4));
    deck.position.y = 0.035;
    const base = new THREE.Mesh(roundedBoard(1.56, 0.29, 0.012), mat(colors.boardBase, 0.3, 0.1));
    base.position.y = 0.006;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.004, 1.0), mat(colors.jacket, 0.4));
    stripe.position.set(0, 0.072, 0);
    this.board.add(deck, base, stripe);
    for (const z of [-this.footZ, this.footZ]) {
      const binding = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.09, 0.17), dark);
      binding.position.set(0, 0.11, z);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.15, 0.13), dark);
      boot.position.set(0.03, 0.17, z);
      this.board.add(binding, boot);
      this.boots.push(boot);
    }
    this.root.add(this.board);

    // --------------------------------------------------------- pelvis/spine
    this.root.add(this.pelvis);
    const hips = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), pants);
    hips.scale.set(0.95, 0.8, 1.25);
    this.pelvis.add(hips);
    this.pelvis.add(this.spine);
    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.3, 6, 14), jacket);
    chest.scale.set(0.82, 1, 1.18);
    chest.position.y = 0.3;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.06, 14), trim);
    band.scale.set(0.82, 1, 1.18);
    band.position.y = 0.1;
    const zipper = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.42, 0.03), trim);
    zipper.position.set(0.158, 0.3, 0);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.045, 6, 14), jacket);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.56;
    this.spine.add(chest, band, zipper, collar);

    this.head.position.y = 0.7;
    const lid = new THREE.Mesh(new THREE.SphereGeometry(0.14, 18, 14), helmet);
    lid.scale.set(1, 1.04, 1.05);
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.115, 14, 10), skin);
    face.position.set(0.04, -0.05, 0);
    const lens = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.13, 4, 10), goggle);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0.125, -0.005, 0);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.142, 0.016, 6, 22), dark);
    strap.rotation.x = Math.PI / 2;
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.12, 8), skin);
    neck.position.y = -0.14;
    this.head.add(neck, face, lid, lens, strap);
    this.spine.add(this.head);

    // ------------------------------------------------------------ limbs
    for (let i = 0; i < 2; i++) this.legs.push(new Limb(this.root, 0.085, 0.07, pants, pants, null));
    for (let i = 0; i < 2; i++) this.arms.push(new Limb(this.root, 0.062, 0.052, jacket, jacket, glove, trim));

    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.apply(defaultPose(), 0);
  }

  /** Solve the rig for this frame. */
  apply(p: PoseParams, dt: number) {
    this.t += dt;
    const t = this.t;

    // ---------------------------------------------------------- board
    // On snow the board rolls onto its edge; in the air the legs pull it up
    // towards the hips and grabs tweak it.
    const chat = p.chatter;
    const buzz = (Math.sin(t * 61) * 0.6 + Math.sin(t * 97 + 1.3) * 0.4) * chat;
    this.board.position.set(0, p.tuck * 0.42 + buzz * 0.006, 0);
    this.board.rotation.set(p.tweakPitch, 0, -p.edge * 0.6 + p.tweakRoll + buzz * 0.025, 'ZXY');
    this.board.updateMatrix();

    // ---------------------------------------------------------- pelvis
    // Hip height from crouch; hips drop and shift into the turn.
    const crouch = THREE.MathUtils.clamp(p.crouch, -0.25, 1);
    const hipY = 0.97 - crouch * 0.34 + p.tuck * 0.1;
    this.pelvis.position.set(-0.03 - p.lean * 0.13 + crouch * 0.03, hipY, 0);
    // Body angulates less than the board edge; slight bob with speed chatter.
    this.pelvis.rotation.set(0, p.twist * 0.35, -p.lean * 0.3, 'YXZ');
    this.pelvis.position.y += buzz * 0.008;

    // ---------------------------------------------------------- spine
    const idle = Math.sin(t * 1.6) * 0.025;
    const forward = 0.14 + crouch * 0.38 + p.bend + p.grabAmount * 0.35 + p.tuck * 0.25;
    this.spine.rotation.set(idle, p.twist * 0.65, -forward + p.lean * 0.22, 'YXZ');
    this.head.rotation.set(0, 0.85 + p.look - p.twist * 0.5, forward * 0.6 - p.lean * 0.2, 'YXZ');
    this.root.updateMatrixWorld(true);

    // ---------------------------------------------------------- legs (IK)
    const rootInv = new THREE.Matrix4().copy(this.root.matrixWorld).invert();
    const toRoot = (o: THREE.Object3D, local: THREE.Vector3) => local.applyMatrix4(o.matrixWorld).applyMatrix4(rootInv);
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1; // 0 = back (tail) leg, 1 = front (nose) leg
      const hip = toRoot(this.pelvis, v(0, -0.04, side * this.hipHalf));
      const foot = v(0.03, this.ankleY, side * this.footZ).applyMatrix4(this.board.matrix);
      // Knees point over the toes and slightly towards each other (a relaxed, bow-legged stance).
      const pole = hip.clone().lerp(foot, 0.5).add(v(0.9, 0, -side * 0.12));
      this.legs[i].solve(hip, foot, this.thigh, this.shin, pole);
    }

    // ---------------------------------------------------------- arms (IK)
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1; // 0 = back arm, 1 = front (lead) arm
      const shoulder = toRoot(this.spine, v(0, this.shoulderY, side * this.shoulderHalf));
      // Relaxed riding hands: out to the side, a bit forward, swaying with the turn.
      const sway = Math.sin(t * 1.3 + i) * 0.03;
      let hand = toRoot(
        this.spine,
        v(0.18 + p.lean * 0.12, this.shoulderY - 0.46 + sway, side * (0.4 + Math.max(0, side * p.lean) * 0.1)),
      );
      // Spin: lead arm wraps the way you're going, back arm follows.
      if (Math.abs(p.armSwing) > 0.01) {
        const swing = toRoot(this.spine, v(0.35 * p.armSwing * side, this.shoulderY - 0.05, side * 0.38));
        hand.lerp(swing, Math.min(1, Math.abs(p.armSwing)));
      }
      // Grab: the grabbing hand goes to the board itself.
      const g = p.grab ? GRAB_TARGETS[p.grab] : null;
      if (g && g.hand === i && p.grabAmount > 0.01) {
        const target = g.point.clone().applyMatrix4(this.board.matrix);
        hand = hand.lerp(target, p.grabAmount);
      } else if (g && p.grabAmount > 0.01) {
        // Free arm out for style.
        const style = toRoot(this.spine, v(0.1, this.shoulderY + 0.15, side * 0.62));
        hand.lerp(style, p.grabAmount * 0.85);
      }
      const pole = shoulder.clone().add(v(-0.3, -0.25, side * 0.6));
      this.arms[i].solve(shoulder, hand, this.upperArm, this.foreArm, pole);
    }
  }
}

/** Where each grab puts which hand (board space). hand 0 = back arm, 1 = front arm. */
const GRAB_TARGETS: Record<GrabName, { hand: number; point: THREE.Vector3 }> = {
  Indy: { hand: 0, point: v(0.15, 0.08, -0.02) }, // back hand, toe edge between the feet
  Melon: { hand: 1, point: v(-0.15, 0.08, 0.05) }, // front hand, heel edge
  'Nose grab': { hand: 1, point: v(0, 0.08, 0.68) },
  'Tail grab': { hand: 0, point: v(0, 0.08, -0.68) },
  Stalefish: { hand: 0, point: v(-0.15, 0.08, -0.05) }, // back hand, heel edge
};

export function defaultPose(): PoseParams {
  return { crouch: 0.2, edge: 0, lean: 0, twist: 0, tuck: 0, tweakPitch: 0, tweakRoll: 0, grab: null, grabAmount: 0, armSwing: 0, chatter: 0, bend: 0, look: 0 };
}

/** Board tweak that goes with each grab. */
export const GRAB_TWEAK: Record<GrabName, { pitch: number; roll: number }> = {
  Indy: { pitch: 0, roll: -0.32 },
  Melon: { pitch: 0.12, roll: 0.38 },
  'Nose grab': { pitch: -0.35, roll: 0 },
  'Tail grab': { pitch: 0.35, roll: 0 },
  Stalefish: { pitch: -0.1, roll: 0.3 },
};

/** Two-bone limb drawn as tapered cylinders with round joints, posed by IK. */
class Limb {
  private upper: THREE.Mesh;
  private lower: THREE.Mesh;
  private joint: THREE.Mesh;
  private start: THREE.Mesh;
  private end: THREE.Mesh | null;
  private cuff: THREE.Mesh | null;

  constructor(parent: THREE.Object3D, r1: number, r2: number, m1: THREE.Material, m2: THREE.Material, endMat: THREE.Material | null, cuffMat?: THREE.Material) {
    const cyl = (a: number, b: number) => {
      const g = new THREE.CylinderGeometry(b, a, 1, 10);
      g.translate(0, 0.5, 0);
      return g;
    };
    this.upper = new THREE.Mesh(cyl(r1, r1 * 0.88), m1);
    this.lower = new THREE.Mesh(cyl(r2 * 1.05, r2 * 0.85), m2);
    this.joint = new THREE.Mesh(new THREE.SphereGeometry(r1 * 0.95, 10, 8), m1);
    this.start = new THREE.Mesh(new THREE.SphereGeometry(r1, 10, 8), m1);
    this.end = endMat ? new THREE.Mesh(new THREE.SphereGeometry(r2 * 1.15, 10, 8), endMat) : null;
    this.cuff = cuffMat ? new THREE.Mesh(new THREE.CylinderGeometry(r2 * 1.15, r2 * 1.15, 0.05, 10), cuffMat) : null;
    for (const m of [this.upper, this.lower, this.joint, this.start, this.end, this.cuff]) if (m) parent.add(m);
  }

  solve(a: THREE.Vector3, c: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3) {
    const ac = c.clone().sub(a);
    const d = Math.min(ac.length(), (l1 + l2) * 0.999);
    const dir = ac.normalize();
    // Pole direction, perpendicular to the limb axis.
    const pd = pole.clone().sub(a);
    pd.addScaledVector(dir, -pd.dot(dir));
    if (pd.lengthSq() < 1e-6) pd.set(1, 0, 0);
    pd.normalize();
    const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    const b = a.clone().addScaledVector(dir, x).addScaledVector(pd, h);
    const end = a.clone().addScaledVector(dir, d);
    place(this.upper, a, b);
    place(this.lower, b, end);
    this.joint.position.copy(b);
    this.start.position.copy(a);
    if (this.end) this.end.position.copy(end);
    if (this.cuff) {
      this.cuff.position.copy(end).lerp(b, 0.12);
      this.cuff.quaternion.copy(this.lower.quaternion);
    }
  }
}

const UP = new THREE.Vector3(0, 1, 0);
function place(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
  const d = b.clone().sub(a);
  const len = d.length();
  mesh.position.copy(a);
  mesh.scale.set(1, Math.max(0.001, len), 1);
  mesh.quaternion.setFromUnitVectors(UP, d.divideScalar(len || 1));
}

/** Snowboard outline: rounded nose and tail, slight waist. */
function roundedBoard(length: number, width: number, thick: number) {
  const s = new THREE.Shape();
  const L = length / 2, W = width / 2, r = W * 0.95;
  s.moveTo(-W, -L + r);
  s.quadraticCurveTo(-W * 0.92, 0, -W, L - r);
  s.quadraticCurveTo(-W, L, 0, L);
  s.quadraticCurveTo(W, L, W, L - r);
  s.quadraticCurveTo(W * 0.92, 0, W, -L + r);
  s.quadraticCurveTo(W, -L, 0, -L);
  s.quadraticCurveTo(-W, -L, -W, -L + r);
  const g = new THREE.ExtrudeGeometry(s, { depth: thick, bevelEnabled: false, curveSegments: 8 });
  g.rotateX(Math.PI / 2);
  g.translate(0, thick / 2, 0);
  return g;
}
