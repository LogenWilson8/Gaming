import { Tumble } from './tumble';
import { GrabShape } from './grabShape';
import * as THREE from 'three';
import { BodyMotion, stretch } from './bodyMotion';
import { Hype } from './hype';
import { BOARDS, type Board, type BoardId } from './gear';
import { drawMapBoard } from './mapBoard';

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

// Logen's concept: bright orange shell, loose black snow pants, black
// gloves and boots, navy beanie, tinted goggles, white board with colour.
export const DEFAULT_COLORS: RiderColors = {
  jacket: 0xff5a1a,
  jacketTrim: 0x1b1d22,
  pants: 0x141619,
  helmet: 0x1c2747, // beanie
  goggles: 0x2f5fb8,
  boardTop: 0xffffff,
  boardBase: 0x15171a,
};

/**
 * Where the procedural rig put everything this frame, in rider-root space.
 * The skinned rider reads this to pose a real skeleton the same way.
 */
export interface RigState {
  pelvisPos: THREE.Vector3;
  pelvisQ: THREE.Quaternion;
  spineQ: THREE.Quaternion;
  headQ: THREE.Quaternion;
  boardQ: THREE.Quaternion;
  hip: THREE.Vector3[]; // [back, front]
  foot: THREE.Vector3[];
  legPole: THREE.Vector3[];
  shoulder: THREE.Vector3[];
  hand: THREE.Vector3[];
  armPole: THREE.Vector3[];
}

/** Everything the animation needs each frame. All angles in radians. */
export interface PoseParams {
  bomb: number; // signed by travel direction
  crouch: number; // 0 standing tall .. 1 deep crouch (negative = extended, e.g. ollie pop)
  edge: number; // -1..1 board edge roll on the snow
  lean: number; // -1..1 body angulation into the turn
  twist: number; // upper body rotation relative to the board (wind-up, counter-rotation, spin lead)
  tuck: number; // 0..1 knees pulled up to the chest (air)
  tip: number; // signed landing press, radians about board X
  seat: number;
  recline: number;
  tweakPitch: number; // board tweak relative to body (grabs)
  tweakRoll: number;
  grab: GrabName | null;
  grabAmount: number; // 0..1
  second: number; // 0..1, second hand joining an Indy
  spread: number; // balance and landing reach
  armSwing: number; // -1..1 arms thrown in a spin direction
  chatter: number; // 0..1 board vibration at speed
  bend: number; // extra forward spine bend
  look: number; // head yaw relative to torso
  flail: number; // 0..1 arms thrown around in a wipeout
  load: number; // 0..1 winding up for a jump
  focus: number; // 0..1 eyes locked on the line ahead (no idle head scanning)
  touch: number; // 0..1 back hand down dragging on the snow (knuckle landing)
  skim: number; // real knuckle landing only, distinct from a balance reach
  touchArm: 0 | 1; // which hand `touch` puts down (0 = tail side)
  hipPush: number; // 0..1 toeside: hips driven forward and up over the toe edge, chest tall
  plant: number; // 0..1 both hands on `RiderModel.palms` (handspring)
  kick: number; // board shifted toward the chest (+) or behind the back (-) by the knees, metres
  chin: number; // head tipped back, radians
  cross: number; // 0..1 front hand raised to the forehead (respectful gesture after a saved big-air landing)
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
  // The rig owns its targets. Reuse intermediate poses for each limb.
  private readonly rootInv = new THREE.Matrix4();
  private readonly rootInverseQ = new THREE.Quaternion();
  private readonly boneQ = new THREE.Quaternion();
  private readonly jointStart = v();
  private readonly jointEnd = v();
  private readonly poleTarget = v();
  private readonly poseTarget = v();
  private readonly toRoot = (o: THREE.Object3D, local: THREE.Vector3) =>
    local.applyMatrix4(o.matrixWorld).applyMatrix4(this.rootInv);
  /** Weight, follow-through and balance on top of the pose. The board and the boots do not follow it. */
  readonly motion = new BodyMotion();
  readonly spill = new Tumble();
  spillHeight(dt: number) {
    return this.spill.lift(dt, -this.root.position.y, this.rig, this.arms);
  }
  /** Claps, helmet taps and hands at the sky before the drop, laid over everything else. */
  readonly hype = new Hype();
  readonly root = new THREE.Group();
  readonly board = new THREE.Group();
  private readonly topsheet = boardTexture(256, 1280);
  private readonly baseSheet = boardTexture(128, 640);
  onBoard?: (id: BoardId) => void;
  private boardId: BoardId = 'ridge-day';
  /** Another graphic on the same board. Works on a menu tap, not every frame: it redraws two textures. */
  setBoard(id: BoardId) {
    if (id === this.boardId) return;
    this.boardId = id;
    this.onBoard?.(id);
    boardGraphic(this.topsheet, BOARDS[id]);
    boardBase(this.baseSheet, BOARDS[id]);
  }
  readonly rig: RigState = {
    pelvisPos: new THREE.Vector3(),
    pelvisQ: new THREE.Quaternion(),
    spineQ: new THREE.Quaternion(),
    headQ: new THREE.Quaternion(),
    boardQ: new THREE.Quaternion(),
    hip: [new THREE.Vector3(), new THREE.Vector3()],
    foot: [new THREE.Vector3(), new THREE.Vector3()],
    legPole: [new THREE.Vector3(), new THREE.Vector3()],
    shoulder: [new THREE.Vector3(), new THREE.Vector3()],
    hand: [new THREE.Vector3(), new THREE.Vector3()],
    armPole: [new THREE.Vector3(), new THREE.Vector3()],
  };
  private pelvis = new THREE.Group();
  private spine = new THREE.Group();
  private head = new THREE.Group();

  private legs: Limb[] = [];
  private arms: Limb[] = [];
  private boots: THREE.Mesh[] = [];
  /** World position of hand i (0 = back hand) after the last apply. */
  handWorld(i: number, target: THREE.Vector3) {
    return target.copy(this.rig.hand[i]).applyMatrix4(this.root.matrixWorld);
  }
  /** World position of the middle of the head (after the last apply). */
  headWorld(target: THREE.Vector3, current = false) {
    if (current) this.head.updateWorldMatrix(true, false);
    return target.set(0, 0.13, 0).applyMatrix4(this.head.matrixWorld);
  }
  hideStandInBoots() {
    for (const b of this.boots) b.visible = false;
  }
  private readonly shape = new GrabShape();
  /** Shared by the rig and skin. Wrist centres are in board space. */
  readonly gripPoint = [new THREE.Vector3(), new THREE.Vector3()];
  readonly contact = [0, 0];
  private t = 0;

  // Rig dimensions (metres).
  private readonly thigh = 0.47;
  private readonly shin = 0.47;
  get armLength() {
    return this.upperArm + this.foreArm;
  }
  get legLength() {
    return this.thigh + this.shin;
  }
  private readonly upperArm = 0.3;
  private readonly foreArm = 0.29;
  private readonly footZ = 0.275;
  readonly bindingYaw = [1, -1].map(side =>
    new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), side * Math.PI / 18));
  private readonly ankleY = 0.2;
  private readonly hipHalf = 0.12;
  private readonly shoulderHalf = 0.2;
  private readonly shoulderY = 0.5;

  constructor(colors: RiderColors = DEFAULT_COLORS) {
    const mat = (c: number, rough = 0.6, metal = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });
    const jacket = mat(colors.jacket, 0.55);
    const trim = mat(colors.jacketTrim, 0.5);
    const pants = mat(colors.pants, 0.75);
    const goggle = new THREE.MeshStandardMaterial({ color: colors.goggles, roughness: 0.05, metalness: 0.9, emissive: 0x7a3cff, emissiveIntensity: 0.15, side: THREE.DoubleSide });
    const dark = mat(0x1a1f26, 0.7);
    const glove = mat(0x1a1f26, 0.8);
    const skin = mat(0xe9bf9d, 0.8);

    // ---------------------------------------------------------------- board
    // A real board shape: thin core, sidecut, rockered nose and tail,
    // glossy topsheet graphic, printed base and black sidewalls.
    // 166 cm, ~28 cm waist: drawn a touch big so it reads well under the rider at game camera distance.
    const shape = boardSurfaces(1.66, 0.325, 0.013);
    const top = new THREE.MeshPhysicalMaterial({ map: boardGraphic(this.topsheet, BOARDS['ridge-day']), roughness: 0.28, clearcoat: 0.8, clearcoatRoughness: 0.15 });
    const baseMat = new THREE.MeshStandardMaterial({ map: boardBase(this.baseSheet, BOARDS['ridge-day']), roughness: 0.35, metalness: 0.05 });
    const wall = new THREE.MeshStandardMaterial({ color: 0x0d0e10, roughness: 0.5, metalness: 0.3, side: THREE.DoubleSide });
    const deck = new THREE.Mesh(shape.top, top);
    const base = new THREE.Mesh(shape.base, baseMat);
    const edge = new THREE.Mesh(shape.wall, wall);
    for (const m of [deck, base, edge]) {
      m.position.y = 0.006;
      m.castShadow = true;
    }
    this.board.add(deck, base, edge);
    // Bindings: baseplate, highback and two straps; the boots belong to the body.
    const bindMat = new THREE.MeshStandardMaterial({ color: 0x18191c, roughness: 0.45, metalness: 0.2 });
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x39495b, roughness: 0.6 });
    for (const z of [-this.footZ, this.footZ]) {
      const b = new THREE.Group();
      b.position.set(0, 0.02, z);
      b.quaternion.copy(this.bindingYaw[z < 0 ? 0 : 1]);
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.27, 0.018, 0.15), bindMat);
      plate.position.y = 0.01;
      const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.012, 20), bindMat);
      disc.position.y = 0.005;
      // Scalloped sides let the boot flex forward while the centre cups the calf.
      const highback = new THREE.CylinderGeometry(0.085, 0.075, 0.2, 16, 6, true, Math.PI * 1.1, Math.PI * 0.8);
      const hp = highback.getAttribute('position');
      for (let i = 0; i < hp.count; i++) {
        const h = (hp.getY(i) + 0.1) / 0.2;
        const side = Math.abs(hp.getZ(i)) / 0.085;
        hp.setXYZ(i, hp.getX(i) - 0.01 * h,
          hp.getY(i) - h * (0.015 + 0.085 * side ** 4), hp.getZ(i) * (1 - 0.12 * h));
      }
      highback.computeVertexNormals();
      const high = new THREE.Mesh(highback, bindMat);
      high.material = bindMat.clone();
      (high.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
      // Highback: behind the calf with forward lean (toward the toe edge), so
      // it hugs the back of the boot instead of standing up on its own.
      high.position.set(-0.025, 0.1, 0);
      high.rotation.z = -0.3;
      const ankle = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.018, 6, 16, Math.PI), strapMat);
      ankle.rotation.set(0, Math.PI / 2, 0);
      ankle.position.set(0.054, 0.064, 0);
      ankle.scale.set(1, 0.92, 1.24);
      const toe = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.014, 6, 14, Math.PI), strapMat);
      toe.rotation.set(0, Math.PI / 2, -0.3);
      toe.position.set(0.132, 0.045, 0);
      toe.scale.set(1, 0.82, 1);
      b.add(plate, disc, high, ankle, toe);
      b.traverse((o) => ((o as THREE.Mesh).isMesh ? (o.castShadow = true) : null));
      this.board.add(b);
      // Stand-in boots for the simple body (hidden once the real rider loads).
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.15, 0.13), dark);
      boot.quaternion.copy(b.quaternion);
      boot.position.set(0.03, 0.17, z);
      this.board.add(boot);
      this.boots.push(boot);
    }
    this.root.add(this.board);

    // --------------------------------------------------------- pelvis/spine
    this.root.add(this.pelvis);
    const hips = new THREE.Mesh(new THREE.SphereGeometry(0.16, 14, 10), pants);
    hips.scale.set(0.95, 0.8, 1.25);
    this.pelvis.add(hips);
    this.pelvis.add(this.spine);
    // Oversized shell: boxy, long hem that hangs over the hips, hood on the back.
    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.215, 0.36, 6, 16), jacket);
    chest.scale.set(0.92, 1, 1.22);
    chest.position.y = 0.25;
    const hem = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.225, 0.14, 16), jacket);
    hem.scale.set(0.95, 1, 1.22);
    hem.position.y = 0.02;
    const pocket = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.12, 0.26), trim);
    pocket.position.set(0.19, 0.12, 0);
    // Hoodie: hood bunched on the upper back, drawstrings, kangaroo pocket.
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.15, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.6), jacket);
    hood.scale.set(0.7, 0.75, 1.1);
    hood.rotation.z = Math.PI * 0.62;
    hood.position.set(-0.1, 0.5, 0);
    const hoodRim = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.035, 8, 18, Math.PI * 1.3), jacket);
    hoodRim.rotation.set(Math.PI / 2, 0, Math.PI * 0.35);
    hoodRim.position.set(-0.02, 0.56, 0);
    const string = new THREE.CylinderGeometry(0.008, 0.008, 0.16, 5);
    const str1 = new THREE.Mesh(string, trim);
    str1.position.set(0.19, 0.44, 0.05);
    const str2 = new THREE.Mesh(string, trim);
    str2.position.set(0.19, 0.44, -0.05);
    const collar = new THREE.Mesh(new THREE.TorusGeometry(0.1, 0.045, 6, 16), jacket);
    collar.rotation.x = Math.PI / 2;
    collar.position.y = 0.56;
    this.spine.add(chest, hem, pocket, hood, hoodRim, str1, str2, collar);

    // Head at real-world proportions (no bobble head).
    this.head.position.y = 0.67;
    this.head.scale.setScalar(0.84);
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.11, 16, 12), skin);
    face.scale.set(1, 1.1, 0.95);
    face.position.set(0.015, -0.02, 0);
    const jaw = new THREE.Mesh(new THREE.SphereGeometry(0.075, 12, 8), skin);
    jaw.position.set(0.05, -0.085, 0);
    // Fitted beanie with a folded cuff, slouching a little at the back.
    const beanieMat = mat(colors.helmet, 0.95);
    const beanie = new THREE.Mesh(new THREE.SphereGeometry(0.122, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.56), beanieMat);
    beanie.scale.set(1.02, 1.12, 1.04);
    beanie.position.set(-0.01, 0.025, 0);
    beanie.rotation.z = 0.2;
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.124, 0.127, 0.055, 20), beanieMat);
    cuff.position.set(-0.004, 0.03, 0);
    cuff.rotation.z = 0.14;
    const patch = new THREE.Mesh(new THREE.BoxGeometry(0.012, 0.03, 0.05), mat(0x111111, 0.6));
    patch.position.set(0.125, 0.035, 0);
    patch.rotation.z = 0.14;
    // Wraparound snow goggles: curved mirrored shield in a dark frame, over the cuff.
    const arc = 2.3;
    const frame = new THREE.Mesh(new THREE.CylinderGeometry(0.128, 0.128, 0.085, 24, 1, true, Math.PI / 2 - arc / 2 - 0.05, arc + 0.1), dark);
    frame.position.set(0.012, -0.01, 0);
    (frame.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    const lens = new THREE.Mesh(new THREE.CylinderGeometry(0.133, 0.133, 0.068, 24, 1, true, Math.PI / 2 - arc / 2, arc), goggle);
    lens.position.set(0.012, -0.01, 0);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.128, 0.014, 6, 24), dark);
    strap.rotation.x = Math.PI / 2;
    strap.position.set(0.0, -0.005, 0);
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.07, 0.12, 8), skin);
    neck.position.y = -0.14;
    this.head.add(neck, face, jaw, beanie, cuff, patch, frame, lens, strap);
    this.spine.add(this.head);

    // ------------------------------------------------------------ limbs
    // Baggy pants that flare and stack over the boots; roomy sleeves.
    for (let i = 0; i < 2; i++) this.legs.push(new Limb(this.root, 0.11, 0.1, pants, pants, null, pants, { flare: true, cuffR: 0.125 }));
    for (let i = 0; i < 2; i++) this.arms.push(new Limb(this.root, 0.075, 0.066, jacket, jacket, glove, jacket, { cuffR: 0.07 }));

    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    this.apply(defaultPose(), 0);
  }

  /** Solve the rig for this frame. */
  /** The last pose applied (read by the skinned rider for fingers and cloth). */
  lastPose: PoseParams | null = null;
  /** Where planted hands go, in root space (back arm, front arm), and which way the fingers lie. */
  readonly palms = [new THREE.Vector3(), new THREE.Vector3()];
  readonly palmDir = new THREE.Vector3(0, 0, 1);
  resetMotion() {
    this.motion.reset();
    this.shape.reset();
  }

  apply(p: PoseParams, dt: number, room = 0, changingGrip = false) {
    this.lastPose = p;
    this.t += dt;
    const t = this.t;

    // ---------------------------------------------------------- board
    // On snow the board rolls onto its edge; in the air the legs pull it up
    // towards the hips and grabs tweak it.
    const chat = p.chatter;
    const buzz = (Math.sin(t * 61) * 0.6 + Math.sin(t * 97 + 1.3) * 0.4) * chat;
    // Big edge angles, like a real carve: the board tips up to ~55 degrees and
    // pivots on the edge that's in the snow, so the other edge lifts clear
    // instead of the whole board sinking into the slope.
    const roll = p.edge * 0.95;
    const halfW = 0.13;
    const ar = Math.abs(roll) * (1 - Math.min(1, p.tuck * 2));
    this.board.position.set(-Math.sign(roll) * halfW * (1 - Math.cos(ar)), p.tuck * 0.42 + buzz * 0.006 + halfW * Math.sin(ar), 0);
    // Edge > 0 = heelside: the heel edge (-x) goes down into the snow.
    // (This was the wrong way round: the board dug its toe edge while the
    // body sat back on its heels, which is what looked "opposite".)
    // Pivot about the running surface before solving both legs to the bindings.
    this.board.position.y += 0.68 * Math.abs(Math.sin(p.tip));
    this.board.rotation.set(p.tweakPitch + p.tip, 0, roll + p.tweakRoll + buzz * 0.025, 'ZXY');
    const g = this.shape, grip = p.grab ? GRAB_TARGETS[p.grab] : null;
    // The torso can finish a release. Each glove follows the actual grip clock.
    const held = grip ? p.grabAmount : 0;
    g.update(p.grab, held, dt, p.second, room, changingGrip);
    const w = g.weight, mix = THREE.MathUtils.lerp;
    if (w) {
      // Lift the feet into the hand before the shoulders finish folding.
      this.board.position.lerp(g.deck, g.lift);
      const r = this.board.rotation;
      r.set(mix(r.x, g.tweak.x, w), w * g.tweak.y, mix(r.z, g.tweak.z, w), 'ZXY');
    }
    this.board.position.x += p.kick;
    this.board.updateMatrix();

    // ---------------------------------------------------------- pelvis
    // Hip height from crouch; hips drop and shift into the turn.
    // Arms with no trick, jump or balance pose to hold hang loose.
    const relax = 1 - Math.min(1, Math.max(Math.abs(p.armSwing), p.flail, p.touch, p.cross, p.grabAmount, p.load, Math.abs(p.bomb), p.tuck));
    const m = this.motion;
    m.update(p, dt, relax);
    const crouch = THREE.MathUtils.clamp(p.crouch + m.crouch, -0.25, 1.22);
    // Charge and impact have travel below the normal riding crouch.
    const hipY = 1.03 - crouch * 0.3 + p.tuck * 0.1 - m.drop;
    this.pelvis.position.set(-0.03 - p.lean * 0.13 + crouch * 0.03 + p.hipPush * 0.1, hipY + p.hipPush * 0.04, 0);
    // Body angulates less than the board edge; slight bob with speed chatter.
    this.pelvis.rotation.set(0, p.twist * 0.35, -p.lean * 0.3, 'YXZ');
    this.pelvis.position.y += buzz * 0.008;
    this.pelvis.position.z += p.tip * 0.55;
    this.pelvis.position.x -= p.seat * 0.35;
    this.pelvis.position.y = THREE.MathUtils.lerp(this.pelvis.position.y, 0.29 - 0.09 * p.recline, p.seat);
    this.pelvis.rotation.z += 0.56 * p.recline;
    this.pelvis.position.x += m.hipX;
    this.pelvis.position.z += m.hipZ;
    this.pelvis.rotation.x += m.hipTilt;
    this.pelvis.rotation.y += m.hipYaw;

    // ---------------------------------------------------------- spine
    const idle = Math.sin(t * 1.6) * 0.025 * (1 - m.drive.inverted);
    // Chest stays fairly tall when loading a jump (no hunch); the lead shoulder dips toward the nose.
    const forward = 0.05 + crouch * 0.24 - p.hipPush * 0.12 + p.bend + p.tuck * 0.25 - p.load * 0.05;
    this.spine.rotation.set(idle + p.bomb * 0.22 - m.leading * p.load * 0.12, p.twist * 0.65 - p.bomb * 0.33, -forward + p.lean * 0.22, 'YXZ');
    this.spine.rotation.z += 0.38 * p.seat + (0.75 + forward) * p.recline - m.chestPitch;
    this.spine.rotation.x += m.chestRoll;
    this.spine.rotation.y += m.chestYaw;
    // Fold over the toe edge, lower the trailing shoulder and move the
    // hips back. Put the target below that shoulder without stretching the arm.
    const skim = p.skim * (1 - w);
    if (skim) {
      this.pelvis.position.x -= 0.1 * skim;
      this.pelvis.position.y -= 0.07 * skim;
      this.spine.rotation.x -= 0.46 * skim;
      this.spine.rotation.z = mix(this.spine.rotation.z, -1.45, skim);
      this.spine.rotation.y = mix(this.spine.rotation.y, 0.22, skim);
    }
    if (w) {
      this.pelvis.position.lerp(g.seat, g.lift);
      const hips = this.pelvis.rotation, chest = this.spine.rotation;
      hips.set(mix(hips.x, g.hips.x, w), mix(hips.y, g.hips.y, w), mix(hips.z, g.hips.z, w), 'YXZ');
      chest.set(mix(chest.x, g.chest.x, w), mix(chest.y, g.chest.y, w), mix(chest.z, g.chest.z, w), 'YXZ');
    }
    // Head turned over the lead shoulder toward the nose (where you're going),
    // with a gentle swivel: scanning the line, glancing into the turn.
    const scan = (Math.sin(t * 0.55) * 0.12 + Math.sin(t * 1.7 + 1) * 0.04) * (1 - 0.8 * p.focus);
    this.head.rotation.set(0, -1.05 + scan + p.look - p.twist * 0.5 + p.lean * 0.2, forward * (0.55 + 0.35 * Math.abs(p.bomb)) - p.lean * 0.15 + p.chin, 'YXZ');
    this.head.rotation.x += 0.26 * skim - m.chestRoll * 0.6;
    this.head.rotation.z += 0.6 * skim;
    this.head.rotation.y += m.headYaw;
    this.head.rotation.z += m.headRoll - m.headPitch;
    // Keep spotting the line while the shoulders turn under the chin.
    this.head.rotation.y -= w * g.chest.y * 0.68;
    this.head.rotation.x -= w * g.chest.x * 0.42;
    this.head.rotation.z += w * g.chin; // keep the chin up through a two-hand release
    if (m.airHinge) {
      // Rotate around the same fitted helmet point used by the lip
      // camera and sweep. Solve the pelvis translation before leg IK.
      // Feet remain planted in the bindings as the seat swings across.
      const neck = this.jointStart.set(0, 0.13 * this.head.scale.y, 0)
        .applyQuaternion(this.head.quaternion).add(this.head.position);
      const before = this.jointEnd.copy(neck).applyQuaternion(this.spine.quaternion);
      this.spine.rotation.set(this.spine.rotation.x + m.airBank,
        this.spine.rotation.y + m.airYaw, this.spine.rotation.z - m.airHinge, 'YXZ');
      this.pelvis.position.add(before.sub(neck.applyQuaternion(this.spine.quaternion))
        .applyQuaternion(this.pelvis.quaternion));
    }
    this.root.updateMatrixWorld(true);

    // ---------------------------------------------------------- legs (IK)
    this.rootInv.copy(this.root.matrixWorld).invert();
    const toRoot = this.toRoot;
    this.solveLegs(p, crouch);
    if (this.spill.active) {
      this.rig.pelvisPos.copy(this.pelvis.position);
      for (let i = 0; i < 2; i++)
        toRoot(this.spine, this.rig.shoulder[i].set(0, this.shoulderY, i ? this.shoulderHalf : -this.shoulderHalf));
      this.spill.support(this.rig, this.board, this.legs, toRoot(this.head, this.poseTarget.set(0, 0.13, 0)));
    }

    // ---------------------------------------------------------- arms (IK)
    const chestFrame = this.rig.spineQ.multiplyQuaternions(this.pelvis.quaternion, this.spine.quaternion);
    // Let the arms hang from the shoulder in a neutral stance. Fade the
    // relaxed pose out as the active trick, jump or balance pose takes over.
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1; // 0 = back arm, 1 = front (lead) arm
      const shoulder = toRoot(this.spine, this.jointStart.set(0, this.shoulderY, side * this.shoulderHalf));
      // Relaxed riding hands: out to the side, a bit forward, swaying with the turn.
      const sway = Math.sin(t * 1.3 + i) * 0.03;
      let hand = toRoot(this.spine, this.jointEnd.set(
        0.18 + p.lean * 0.12 + relax * (side * 0.045 - 0.08),
        this.shoulderY - 0.46 + sway - relax * (0.055 + sway * 0.5),
        side * (0.4 + Math.max(0, side * p.lean) * 0.1 + relax * (side * 0.035 + 0.045)),
      ));
      // Spin: lead arm wraps the way you're going, back arm follows.
      if (Math.abs(p.armSwing) > 0.01) {
        const swing = toRoot(this.spine, this.poseTarget.set(0.35 * p.armSwing * side, this.shoulderY - 0.05, side * 0.38));
        hand.lerp(swing, Math.min(1, Math.abs(p.armSwing)));
      }
      if (p.spread > 0.01) {
        const reach = toRoot(this.spine, this.poseTarget.set(0.13 + p.armSwing * side * 0.22,
          this.shoulderY - 0.12 + side * (0.07 * m.leading - p.lean * 0.4) + sway, side * 0.72));
        hand.lerp(reach, p.spread);
      }
      // Loading a jump: lead hand reaches forward over the nose, back hand
      // low by the back knee, like a rider winding up to pop.
      if (p.load > 0.01) {
        const front = 0.5 + 0.5 * side * m.leading;
        const ready = toRoot(this.spine, this.poseTarget.set(0.12 + 0.16 * front, this.shoulderY - 0.45 + 0.13 * front, side * (0.38 + 0.12 * front)));
        hand.lerp(ready, Math.min(1, p.load));
      }
      if (p.bomb) {
        const lead = side * p.bomb > 0;
        const low = toRoot(this.pelvis, this.poseTarget.set(lead ? 0.28 : -0.09, lead ? -0.06 : 0, side * 0.35));
        hand.lerp(low, Math.abs(p.bomb));
      }
      // Wipeout: arms windmill and fling out trying to catch yourself.
      if (p.flail > 0.01) {
        const ph = t * 9 + i * 2.1;
        const fl = toRoot(
          this.spine,
          this.poseTarget.set(0.25 * Math.sin(ph), this.shoulderY + 0.05 + 0.4 * Math.sin(ph * 0.83 + 1), side * (0.5 + 0.18 * Math.cos(ph * 1.1))),
        );
        hand.lerp(fl, Math.min(1, p.flail));
      }
      // Slide the rear mitt a little toward its boot to make room for
      // the front mitt. Neither arm has to let go to add the other one.
      const point = this.gripPoint[i], primary = grip?.hand === i;
      const contact = this.contact[i] = primary ? held : held * p.second;
      if (grip && held) {
        if (primary) point.copy(grip.point);
        if (p.second) {
          if (primary) point.lerp(DOUBLE_INDY[i], p.second);
          else point.copy(DOUBLE_INDY[i]);
        }
        if (!primary) {
          // Open the balancing arm with the chest, then lead the hand down
          // as the knees extend. Both grips still use the board itself.
          const balance = this.poseTarget.addVectors(shoulder, g.free);
          balance.y -= 0.095 * (w - held) + 0.065 * m.drive.approach;
          hand.lerp(balance, held * (1 + 0.5 * (w - held)) * (1 - p.second));
          if (changingGrip && !p.second) {
            const ready = this.poseTarget.set(0.12, -0.44, side * 0.12).add(shoulder);
            hand.lerp(ready, 1 - held);
          }
        }
        if (contact) hand.lerp(this.poseTarget.copy(point).applyMatrix4(this.board.matrix), contact);
      }
      // Knuckle landing: the back hand reaches down and drags on the snow
      // off the heel edge behind you, the front arm out for balance.
      if (p.touch > 0.01) {
        const t2 = i === p.touchArm ? this.poseTarget.set(mix(-0.42, 0.41, skim), 0.065 * skim, side * 0.32).applyMatrix4(this.board.matrix) : toRoot(this.spine, this.poseTarget.set(0.15, this.shoulderY + 0.1, side * 0.6));
        hand.lerp(t2, Math.min(1, p.touch));
      }
      // Respectful gesture: the front hand comes up to the forehead.
      if (p.cross > 0.01 && i === 1) {
        const brow = toRoot(this.spine, this.poseTarget.set(0.12, this.shoulderY + 0.42, side * 0.12));
        hand.lerp(brow, Math.min(1, p.cross));
      }
      if (p.plant > 0.01) hand.lerp(this.palms[i], p.plant);
      m.arm(i, shoulder, hand, this.armLength, Math.max(p.plant, contact, i === 0 ? skim : 0), relax, p.twist + m.chestYaw + m.hipYaw, dt, this.pelvis, chestFrame);
      const pole = this.poleTarget.copy(m.elbow[i]);
      if (contact && point.x > 0) pole.x += 0.8 * contact;
      pole.add(shoulder);
      if (this.spill.active) this.spill.arm(i, hand, shoulder, pole, this.palmDir, dt);
      this.arms[i].solve(shoulder, hand, this.upperArm, this.foreArm, pole, this.spill);
      this.rig.shoulder[i].copy(shoulder);
      this.rig.hand[i].copy(hand);
      this.rig.armPole[i].copy(pole);
    }
    if (this.hype.w) this.layHype(p, crouch);
    const rootQinv = this.root.getWorldQuaternion(this.rootInverseQ).invert();
    this.rig.pelvisPos.copy(this.pelvis.position);
    this.rig.pelvisQ.copy(rootQinv).multiply(this.pelvis.getWorldQuaternion(this.boneQ));
    this.rig.spineQ.copy(rootQinv).multiply(this.spine.getWorldQuaternion(this.boneQ));
    this.rig.headQ.copy(rootQinv).multiply(this.head.getWorldQuaternion(this.boneQ));
    this.rig.boardQ.copy(this.board.quaternion);
  }

  private solveLegs(p: PoseParams, crouch: number) {
    const m = this.motion, toRoot = this.toRoot, shape = this.shape;
    for (let i = 0; i < 2; i++) {
      const side = i === 0 ? -1 : 1; // 0 = back (tail) leg, 1 = front (nose) leg
      const hip = toRoot(this.pelvis, this.jointStart.set(0, -0.04, side * this.hipHalf));
      const foot = this.jointEnd.set(-0.045, this.ankleY, 0).applyQuaternion(this.bindingYaw[i]);
      foot.z += side * this.footZ;
      foot.applyMatrix4(this.board.matrix);
      // Open the knees during compression so the reaching arm can pass between them.
      const pole = this.poleTarget.copy(hip).lerp(foot, 0.5).add(this.poseTarget.set(0.9, 0, side * (0.14 + 0.1 * crouch + 0.22 * shape.weight + m.knee[i])));
      pole.addScaledVector(shape.knee, shape.weight);
      // As the seat drops below the boots, bend toward the sky instead of through the snow.
      pole.y += p.seat * 1.5;
      pole.x -= p.seat * 0.72;
      this.legs[i].solve(hip, foot, this.thigh, this.shin, pole);
      this.rig.hip[i].copy(hip);
      this.rig.foot[i].copy(foot);
      this.rig.legPole[i].copy(pole);
    }
  }

  /** Lay the hype move over the finished pose. The springs of the riding pose never see it, so nothing of it is left once it lets go. */
  private layHype(p: PoseParams, crouch: number) {
    const h = this.hype, toRoot = this.toRoot;
    const sink = THREE.MathUtils.clamp(crouch + h.crouch, -0.25, 1.22) - crouch;
    this.pelvis.position.y -= sink * 0.3;
    this.pelvis.rotation.y += h.hipYaw;
    this.spine.rotation.x += h.chestRoll;
    this.spine.rotation.y += h.chestYaw;
    this.spine.rotation.z -= h.chestPitch + sink * 0.24;
    this.head.rotation.x += h.headRoll;
    this.head.rotation.y += h.headYaw;
    this.head.rotation.z -= h.headPitch;
    this.root.updateMatrixWorld(true);
    this.solveLegs(p, crouch + sink);
    const chestQ = this.spine.getWorldQuaternion(this.boneQ).premultiply(this.root.getWorldQuaternion(this.rootInverseQ).invert());
    for (let i = 0; i < 2; i++) {
      const shoulder = toRoot(this.spine, this.jointStart.set(0, this.shoulderY, i ? this.shoulderHalf : -this.shoulderHalf));
      // The riding arm comes along with the shoulder, then goes over to the move.
      const hand = this.rig.hand[i].sub(this.rig.shoulder[i]).add(shoulder), pole = this.rig.armPole[i].sub(this.rig.shoulder[i]);
      const to = this.jointEnd.copy(h.chest[i]);
      to.y += this.shoulderY;
      toRoot(this.spine, to);
      if (h.onHelmet) to.lerp(toRoot(this.head, this.poseTarget.copy(h.helmet[i])), h.onHelmet);
      h.carry(hand, to, chestQ);
      stretch(shoulder, hand, this.armLength, 0, this.poseTarget);
      pole.lerp(this.poseTarget.copy(h.elbow[i]).applyQuaternion(chestQ), h.w).add(shoulder);
      this.arms[i].solve(shoulder, hand, this.upperArm, this.foreArm, pole);
      this.rig.shoulder[i].copy(shoulder);
    }
  }
}

export const DOUBLE_INDY = [v(0.246, 0.105, -0.083), v(0.256, 0.105, 0.083)] as const;

/** Where each grab puts which hand (board space). hand 0 = back arm, 1 = front arm. */
export const GRAB_TARGETS: Record<GrabName, { hand: number; point: THREE.Vector3 }> = {
  Indy: { hand: 0, point: v(0.18, 0.105, -0.02) }, // back hand, toe edge between the feet
  Melon: { hand: 1, point: v(-0.18, 0.105, 0.05) }, // front hand, heel edge
  'Nose grab': { hand: 1, point: v(0, 0.125, 0.70) },
  'Tail grab': { hand: 0, point: v(0, 0.125, -0.70) },
  Stalefish: { hand: 0, point: v(-0.18, 0.105, -0.05) }, // back hand, heel edge
};

export function defaultPose(): PoseParams {
  return { tip: 0, seat: 0, recline: 0, bomb: 0, crouch: 0.2, edge: 0, lean: 0, twist: 0, tuck: 0, tweakPitch: 0, tweakRoll: 0, grab: null, grabAmount: 0, second: 0, spread: 0, armSwing: 0, chatter: 0, bend: 0, look: 0, flail: 0, load: 0, focus: 1, touch: 0, skim: 0, touchArm: 0, hipPush: 0, plant: 0, kick: 0, chin: 0, cross: 0 };
}

/** Board tweak that goes with each grab. */
export const GRAB_TWEAK: Record<GrabName, { pitch: number; roll: number }> = {
  Indy: { pitch: 0, roll: 0.32 },
  Melon: { pitch: 0.12, roll: -0.38 },
  'Nose grab': { pitch: -0.35, roll: 0 },
  'Tail grab': { pitch: 0.35, roll: 0 },
  Stalefish: { pitch: -0.1, roll: -0.3 },
};

/** Two-bone limb drawn as tapered cylinders with round joints, posed by IK. */
class Limb {
  private readonly axis = v();
  private readonly poleDir = v();
  readonly middle = v();
  private readonly tip = v();
  private upper: THREE.Mesh;
  private lower: THREE.Mesh;
  private joint: THREE.Mesh;
  private start: THREE.Mesh;
  private end: THREE.Mesh | null;
  private cuff: THREE.Mesh | null;

  constructor(
    parent: THREE.Object3D,
    r1: number,
    r2: number,
    m1: THREE.Material,
    m2: THREE.Material,
    endMat: THREE.Material | null,
    cuffMat?: THREE.Material,
    opts: { flare?: boolean; cuffR?: number } = {},
  ) {
    const cyl = (a: number, b: number) => {
      const g = new THREE.CylinderGeometry(b, a, 1, 10);
      g.translate(0, 0.5, 0);
      return g;
    };
    this.upper = new THREE.Mesh(cyl(r1, r1 * 0.88), m1);
    this.lower = new THREE.Mesh(opts.flare ? cyl(r2 * 0.95, r2 * 1.12) : cyl(r2 * 1.05, r2 * 0.85), m2);
    this.joint = new THREE.Mesh(new THREE.SphereGeometry(r1 * 0.95, 10, 8), m1);
    this.start = new THREE.Mesh(new THREE.SphereGeometry(r1, 10, 8), m1);
    this.end = endMat ? new THREE.Mesh(new THREE.SphereGeometry(r2 * 1.15, 10, 8), endMat) : null;
    this.cuff = cuffMat ? new THREE.Mesh(new THREE.CylinderGeometry(opts.cuffR ?? r2 * 1.15, (opts.cuffR ?? r2 * 1.15) * 1.08, opts.flare ? 0.1 : 0.05, 12), cuffMat) : null;
    for (const m of [this.upper, this.lower, this.joint, this.start, this.end, this.cuff]) if (m) parent.add(m);
  }

  solve(a: THREE.Vector3, c: THREE.Vector3, l1: number, l2: number, pole: THREE.Vector3, spill?: Tumble) {
    const ac = this.axis.subVectors(c, a);
    const d = Math.min(ac.length(), (l1 + l2) * 0.999);
    const dir = ac.normalize();
    // Pole direction, perpendicular to the limb axis.
    const pd = this.poleDir.subVectors(pole, a);
    pd.addScaledVector(dir, -pd.dot(dir));
    if (pd.lengthSq() < 1e-6) pd.set(1, 0, 0);
    pd.normalize();
    const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    // Turn the elbow clear before it can jack the supporting wrist off
    // the snow. The fitted skin solves the same constraint on its own bones.
    if (spill?.active) spill.supportElbow(a, dir, pd, x, h);
    const b = this.middle.copy(a).addScaledVector(dir, x).addScaledVector(pd, h);
    const end = this.tip.copy(a).addScaledVector(dir, d);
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
const segmentDirection = v();
function place(mesh: THREE.Mesh, a: THREE.Vector3, b: THREE.Vector3) {
  const d = segmentDirection.subVectors(b, a);
  const len = d.length();
  mesh.position.copy(a);
  mesh.scale.set(1, Math.max(0.001, len), 1);
  mesh.quaternion.setFromUnitVectors(UP, d.divideScalar(len || 1));
}

/** Snowboard outline: rounded nose and tail, slight waist. */
/** Hide the stand-in body (the skinned rider takes over); the board stays. */
export function hideProceduralBody(model: RiderModel) {
  model.root.traverse((o) => {
    if ((o as THREE.Mesh).isMesh && !isUnder(o, model.board)) o.visible = false;
  });
  model.hideStandInBoots();
}
function isUnder(o: THREE.Object3D, parent: THREE.Object3D) {
  for (let p: THREE.Object3D | null = o; p; p = p.parent) if (p === parent) return true;
  return false;
}

/**
 * Topsheet graphic (no brands): a white deck with a big hand-drawn mountain
 * ridge, colour-blocked sunset bands, line-work and a small wordmark.
 * UVs: u across (0..1), v nose (1) to tail (0).
 */
function boardGraphic(tex: THREE.CanvasTexture<HTMLCanvasElement>, look: Board) {
  const c = tex.image;
  const g = c.getContext('2d')!;
  tex.needsUpdate = true;
  if (look.map) {
    drawMapBoard(g, look.map);
    return tex;
  }
  g.fillStyle = '#f4f3ee';
  g.fillRect(0, 0, c.width, c.height);
  // Sunset bands through the middle.
  const bands = ['#ff3d6e', '#ff7a2f', '#ffc93c', '#28c2a5', '#3a6cf4'];
  bands.forEach((col, i) => {
    g.fillStyle = col;
    g.fillRect(0, 420 + i * 70, c.width, 70);
  });
  // Ridge line cut out of the bands.
  g.fillStyle = '#f4f3ee';
  g.beginPath();
  g.moveTo(0, 420);
  const peaks = [[0, 560], [40, 470], [70, 520], [120, 400], [150, 470], [190, 430], [256, 540], [256, 420]];
  for (const [x, y] of peaks) g.lineTo(x, y);
  g.closePath();
  g.fill();
  g.strokeStyle = '#141414';
  g.lineWidth = 6;
  g.beginPath();
  peaks.slice(0, 7).forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
  // Contour lines flowing toward nose and tail.
  g.lineWidth = 3;
  for (let k = 0; k < 9; k++) {
    for (const dir of [-1, 1]) {
      const y0 = dir < 0 ? 380 - k * 36 : 820 + k * 36;
      g.beginPath();
      g.moveTo(0, y0);
      g.bezierCurveTo(70, y0 + dir * 26, 180, y0 - dir * 22, 256, y0 + dir * 8);
      g.stroke();
    }
  }
  // Paint splats.
  const splat = (x: number, y: number, r: number, col: string) => {
    g.fillStyle = col;
    g.beginPath();
    for (let i = 0; i <= 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const rr = r * (0.75 + ((i * 7919) % 11) / 22);
      g.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    g.fill();
  };
  splat(70, 170, 34, '#ff3d6e');
  splat(190, 1080, 30, '#28c2a5');
  splat(180, 260, 18, '#ffc93c');
  // Small wordmark near the tail, along the board.
  g.save();
  g.translate(128, 1000);
  g.rotate(-Math.PI / 2);
  g.font = 'italic 900 46px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 7;
  g.strokeStyle = '#141414';
  g.strokeText('SEND IT', 0, 0);
  g.fillStyle = '#ffffff';
  g.fillText('SEND IT', 0, 0);
  g.restore();
  return tex;
}

/** Sintered base: dark with a bold colour stripe, seen when the board flips. */
function boardBase(tex: THREE.CanvasTexture<HTMLCanvasElement>, { base: [ground, bar, pin] }: Board) {
  const g = tex.image.getContext('2d')!;
  tex.needsUpdate = true;
  g.fillStyle = ground;
  g.fillRect(0, 0, 128, 640);
  g.fillStyle = bar;
  g.beginPath();
  g.moveTo(0, 250);
  g.lineTo(128, 180);
  g.lineTo(128, 300);
  g.lineTo(0, 370);
  g.fill();
  g.fillStyle = pin;
  g.beginPath();
  g.moveTo(0, 390);
  g.lineTo(128, 320);
  g.lineTo(128, 345);
  g.lineTo(0, 415);
  g.fill();
  return tex;
}

function boardTexture(width: number, height: number) {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Snowboard surfaces: top, base and sidewall, with sidecut (narrower waist),
 * rounded tips and nose/tail kick. Board space: +z nose, base at y = 0.
 */
function boardSurfaces(length: number, width: number, thick: number) {
  const N = 48, M = 8;
  const L = length / 2, W = width / 2, contact = L * 0.7;
  const outline = (t: number) => {
    // t in -1..1 along the board. Half width with sidecut and round tips.
    const z = t * L, az = Math.abs(z);
    if (az <= contact) return W * (0.86 + 0.14 * (az / contact) ** 2);
    const u = (az - contact) / (L - contact);
    return W * Math.sqrt(Math.max(0, 1 - u ** 2.2)) * (1 - 0.02 * u);
  };
  const lift = (t: number) => {
    const az = Math.abs(t * L);
    if (az <= contact) return 0;
    const u = (az - contact) / (L - contact);
    return 0.075 * u * u;
  };
  const grid = (y0: number, flip: boolean) => {
    const pos: number[] = [], uv: number[] = [], idx: number[] = [];
    for (let i = 0; i <= N; i++) {
      const t = -1 + (2 * i) / N;
      const hw = Math.max(outline(t), 0.0005);
      for (let j = 0; j <= M; j++) {
        const s = -1 + (2 * j) / M;
        pos.push(s * hw, lift(t) + y0, t * L);
        uv.push(s * 0.5 * (hw / W) + 0.5, (t + 1) / 2);
      }
    }
    for (let i = 0; i < N; i++)
      for (let j = 0; j < M; j++) {
        const a = i * (M + 1) + j, b = a + M + 1;
        if (flip) idx.push(a, a + 1, b, a + 1, b + 1, b);
        else idx.push(a, b, a + 1, a + 1, b, b + 1);
      }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    return geo;
  };
  const top = grid(thick, false);
  const base = grid(0, true);
  // Sidewall strip all the way round.
  const pos: number[] = [], idx: number[] = [];
  const ring: [number, number, number][] = [];
  for (let i = 0; i <= N; i++) {
    const t = -1 + (2 * i) / N;
    ring.push([outline(t), lift(t), t * L]);
  }
  const loop = [...ring.map(([x, y, z]) => [x, y, z]), ...ring.reverse().map(([x, y, z]) => [-x, y, z])];
  loop.forEach(([x, y, z]) => pos.push(x, y, z, x, y + thick, z));
  for (let k = 0; k < loop.length; k++) {
    const a = k * 2, b = ((k + 1) % loop.length) * 2;
    idx.push(a, b, a + 1, a + 1, b, b + 1);
  }
  const wall = new THREE.BufferGeometry();
  wall.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  wall.setIndex(idx);
  wall.computeVertexNormals();
  return { top, base, wall };
}
