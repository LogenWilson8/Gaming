import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { stretch } from './bodyMotion';
import { hideProceduralBody, type RiderModel } from './riderModel';
import { OUTFITS, type Outfit, type OutfitId } from './gear';
import { dressHunter, dyeParts } from './hunterFabric';
import { rigParts } from './partsRig';

/**
 * The realistic rider: a rigged human body (a standard humanoid skeleton),
 * dressed in code as SEND IT's snowboarder and posed every frame from the
 * procedural rig, so every carve, trick, grab and bail drives a real
 * skeleton.
 *
 * Clothing is made from the body itself: each vertex is pushed out along its
 * normal by an amount that depends on which bones move it (baggy pants on
 * the legs, a loose shell on the torso and arms, snug gloves), and coloured
 * by body part. Because the clothes are the skinned body, they bend with
 * the knees and elbows instead of floating as separate pieces.
 */

// Bone names without the rig prefix.
type BoneName =
  | 'Hips' | 'Spine' | 'Spine1' | 'Spine2' | 'Neck' | 'Head' | 'HeadTop_End'
  | 'LeftUpLeg' | 'LeftLeg' | 'LeftFoot' | 'RightUpLeg' | 'RightLeg' | 'RightFoot'
  | 'LeftShoulder' | 'RightShoulder'
  | 'LeftArm' | 'LeftForeArm' | 'LeftHand' | 'RightArm' | 'RightForeArm' | 'RightHand';

const COLORS = {
  jacket: new THREE.Color(0xc4161c), // baggy red hoodie
  jacketDark: new THREE.Color(0x8f1015),
  pants: new THREE.Color(0x131416), // black overalls
  strap: new THREE.Color(0x1d1f22),
  glove: new THREE.Color(0x101113),
  boot: new THREE.Color(0x1c1d20),
  skin: new THREE.Color(0xd9a27f),
};

/** How a rider model file is used. */
export interface RiderModelSpec {
  url: string;
  /** 'dress': a bare body clothed in code. 'clothed': an artist-made outfit used as is. */
  kind: 'dress' | 'clothed' | 'parts';
  /** 'parts' models: uniform scale from file units to metres (no reshaping). */
  modelScale?: number;
  /** Materials to hide (e.g. the model's own board and baked shadow). */
  hideMaterials?: string[];
  /** Scale the model so hips-to-ankle is this many metres (matches the rig). */
  legLength?: number;
  /** How far below the rig's ankle the model's ankle joint sits (m). */
  footDrop?: number;
  /** Shrink a stylised oversized head / boots toward real proportions. */
  headScale?: number;
  footScale?: number;
  /** 0..1 how much of the rig's head turn the head takes (the rest stays with the chest). */
  headFollow?: number;
}

/** Map bone names from Mixamo or Rigify-style rigs to one set of names. */
function canonicalBone(raw: string): BoneName | null {
  let n = raw.replace(/^mixamorig:?/, '');
  const mixamo = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'HeadTop_End', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot', 'LeftShoulder', 'RightShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand'];
  if (mixamo.includes(n)) return n as BoneName;
  n = n.replace(/_\d+$/, '').replace(/\./g, '');
  const rigify: Record<string, BoneName> = {
    // spine.006 is this rig's head control (parented to the hips); spine.005 is a stub.
    spine: 'Hips', spine001: 'Spine', spine002: 'Spine1', spine003: 'Spine2', spine004: 'Neck', spine006: 'Head',
    thighL: 'LeftUpLeg', shinL: 'LeftLeg', footL: 'LeftFoot', thighR: 'RightUpLeg', shinR: 'RightLeg', footR: 'RightFoot',
    upper_armL: 'LeftArm', forearmL: 'LeftForeArm', handL: 'LeftHand', upper_armR: 'RightArm', forearmR: 'RightForeArm', handR: 'RightHand',
  };
  return rigify[n] ?? null;
}

const _v = new THREE.Vector3();
const _q = new THREE.Quaternion();

/** What the skin reads from the rider each frame (the Rider object fits this). */
export interface SkinContext {
  state: string;
  velocity: THREE.Vector3;
}

interface Finger {
  bone: THREE.Bone;
  rest: THREE.Quaternion;
  axis: THREE.Vector3; // curl axis in the bone's own frame
  side: 0 | 1; // rig index: 0 = Left (tail), 1 = Right (nose)
  thumb: boolean;
}

interface Puff {
  s: THREE.Sprite;
  vel: THREE.Vector3;
  age: number;
  life: number;
  size: number;
  alpha: number;
}

export class RiderSkin {
  alpine?: {
    headwear(kind: 'helmet' | 'beanie'): void;
    outfit(id: OutfitId): void;
    shop(open: boolean): void;
    grip(): void;
  };
  readonly holder = new THREE.Group();
  /** Rider state for hands, head look, cloth and breath; set once the rider is loaded. */
  ctx: SkinContext | null = null;
  private fingers: Finger[] = [];
  private curl = [0.5, 0.5];
  private lookPitch = 0;
  private lookLead = 0;
  private lastYaw: number | null = null;
  private lastTime = 0;
  private prevState = 'ride';
  private shake = 0;
  private breathIn = 1.5;
  private puffs: Puff[] = [];
  private readonly dustMask = { value: new THREE.Vector2() };
  private clothU = { uTime: { value: 0 }, uFlap: { value: 0.004 } };
  private bones = new Map<BoneName, THREE.Bone>();
  private restLocalQ = new Map<THREE.Bone, THREE.Quaternion>();
  private restLocalP = new Map<THREE.Bone, THREE.Vector3>();
  /** Rest orientation of each bone in rider-root space. */
  private restRootQ = new Map<THREE.Bone, THREE.Quaternion>();
  /** A direction fixed to each limb bone (bone space) that marks its bend side. */
  private bendLocal = new Map<THREE.Bone, THREE.Vector3>();
  private lengths = { thigh: [0, 0], shin: [0, 0], upperArm: [0, 0], foreArm: [0, 0] };
  private rootInvQ = new THREE.Quaternion();
  private rootInvM = new THREE.Matrix4();

  /** Rest position of the next joint, in each limb bone's own frame (works for rigs whose hands/feet aren't children). */
  private tipLocal = new Map<THREE.Bone, THREE.Vector3>();
  private footDrop: number;
  private readonly shoeQ = new THREE.Quaternion();
  private readonly parentQ = new THREE.Quaternion();
  private readonly knuckles = new THREE.Vector3();
  private readonly foreDir = new THREE.Vector3();
  private readonly waist = new THREE.Vector3();
  private readonly ribs = new THREE.Vector3();
  private readonly collar = new THREE.Vector3();
  private readonly sleeve = new THREE.Vector3();
  private readonly segment = new THREE.Vector3();
  private readonly offset = new THREE.Vector3();
  private readonly wristAxis = new THREE.Vector3();
  private readonly neutral = new THREE.Quaternion();
  private readonly bendQ = new THREE.Quaternion();
  private readonly palmQ = new THREE.Quaternion();
  private readonly palmFlat = new THREE.Quaternion();
  private readonly hypeHead = new THREE.Vector3();
  private readonly hypeMid = new THREE.Vector3();
  private headFollow: number;
  /** Rig leg length vs this body's (thigh + shin): scales hip height so knees bend the same. */
  private legRatio = 1;
  private armRatio = [1, 1];

  constructor(private model: RiderModel, gltf: { scene: THREE.Group }, spec: RiderModelSpec) {
    const scene = gltf.scene;
    this.footDrop = spec.footDrop ?? 0.03;
    this.headFollow = spec.headFollow ?? 1;
    // The body faces +Z; the rider faces the toe edge (+X).
    this.holder.rotation.y = Math.PI / 2;
    this.holder.add(scene);
    hideProceduralBody(model); // before the new body joins the rider
    model.root.add(this.holder);

    const flutter: [THREE.MeshStandardMaterial, THREE.Object3D][] = [];
    scene.traverse((o) => {
      const b = o as THREE.Bone;
      if (b.isBone) {
        const name = canonicalBone(b.name);
        if (name && !this.bones.has(name)) this.bones.set(name, b);
      }
      const m = o as THREE.SkinnedMesh;
      if (m.isSkinnedMesh) {
        m.castShadow = true;
        m.receiveShadow = true;
        m.frustumCulled = false;
        const mats = (Array.isArray(m.material) ? m.material : [m.material]) as THREE.MeshStandardMaterial[];
        if (mats.some((mt) => mt.name === 'Beanie')) this.beanieMesh = m;
        if (spec.hideMaterials?.some((h) => mats.some((mt) => mt.name === h))) {
          m.visible = false;
        } else if (spec.kind === 'dress') {
          // The body ships as separate shells plus a 'Joints' mesh that fills the
          // gaps at the waist, neck, shoulders, elbows and knees: dress both so
          // the rider is one connected figure.
          this.dress(m);
        } else {
          for (const mt of mats) {
            if (!mt.isMeshStandardMaterial) continue;
            mt.side = THREE.FrontSide;
            // Cloth reads matte; keep metal and lens shine (goggles, buckles).
            if (mt.metalness < 0.3) mt.roughness = Math.max(mt.roughness, spec.kind === 'parts' ? 0.6 : 0.75);
            if (mt.name !== 'Amber') this.clothMats.push(mt);
            if (/^(Jacket|Sleeve|Pants|PantLeg|HelmetR7|KnitR7)/.test(mt.name)) flutter.push([mt, m]);
          }
        }
      }
    });
    if (spec.kind === 'dress') this.addHeadwear();
    if (this.beanieMesh) this.buildHelmet(this.beanieMesh);
    // Real proportions: a smaller head (and hood) and boots that fit the board.
    if (spec.headScale) this.bone('Head').scale.setScalar(spec.headScale);
    if (spec.footScale) for (const n of ['LeftFoot', 'RightFoot'] as BoneName[]) this.bone(n).scale.setScalar(spec.footScale);
    // Size the body to the rig.
    if (spec.legLength) {
      model.root.updateMatrixWorld(true);
      const hy = this.bone('Hips').getWorldPosition(new THREE.Vector3());
      const fy = this.bone('LeftFoot').getWorldPosition(new THREE.Vector3());
      const rootScale = model.root.getWorldScale(new THREE.Vector3()).y;
      const cur = (hy.y - fy.y) / rootScale;
      if (cur > 1e-6) this.holder.scale.setScalar(spec.legLength / cur);
    }

    model.root.updateMatrixWorld(true);
    this.updateRootInv();
    for (const b of this.allBones()) {
      this.restLocalQ.set(b, b.quaternion.clone());
      this.restLocalP.set(b, b.position.clone());
      this.restRootQ.set(b, this.rootQ(b));
    }
    for (const [a, c] of [['Neck', 'Head'], ['LeftUpLeg', 'LeftLeg'], ['LeftLeg', 'LeftFoot'], ['RightUpLeg', 'RightLeg'], ['RightLeg', 'RightFoot'],
      ['LeftArm', 'LeftForeArm'], ['LeftForeArm', 'LeftHand'], ['RightArm', 'RightForeArm'], ['RightForeArm', 'RightHand']] as [BoneName, BoneName][]) {
      const b = this.bone(a);
      this.tipLocal.set(b, b.worldToLocal(this.bone(c).getWorldPosition(new THREE.Vector3())));
    }
    const p = (n: BoneName) => this.rootPos(this.bone(n));
    // Bind poses can be asymmetric. Measure each limb on its own: a borrowed shin length left one boot 2 mm off its binding.
    (['Left', 'Right'] as const).forEach((side, i) => {
      this.lengths.thigh[i] = p(`${side}UpLeg`).distanceTo(p(`${side}Leg`));
      this.lengths.shin[i] = p(`${side}Leg`).distanceTo(p(`${side}Foot`));
      this.lengths.upperArm[i] = p(`${side}Arm`).distanceTo(p(`${side}ForeArm`));
      this.lengths.foreArm[i] = p(`${side}ForeArm`).distanceTo(p(`${side}Hand`));
      this.armRatio[i] = (this.lengths.upperArm[i] + this.lengths.foreArm[i]) / model.armLength;
    });
    this.legRatio = (this.lengths.thigh[0] + this.lengths.shin[0]) / model.legLength;
    for (const [mt, m] of flutter) this.addFlutter(mt, m);
    // Knees bend toward the chest side (+X); elbows point back (-X).
    const fwd = new THREE.Vector3(1, 0, 0), back = new THREE.Vector3(-1, 0, 0);
    for (const n of ['LeftUpLeg', 'LeftLeg', 'RightUpLeg', 'RightLeg'] as BoneName[]) this.setBend(n, fwd);
    for (const n of ['LeftArm', 'LeftForeArm', 'RightArm', 'RightForeArm'] as BoneName[]) this.setBend(n, back);

    // Fingers (Mixamo rigs have them): curl axis = finger direction x palm-down.
    const down = new THREE.Vector3(0, -1, 0);
    scene.traverse((o) => {
      const b = o as THREE.Bone;
      const m = b.isBone && b.name.match(/(Left|Right)Hand(Index|Middle|Ring|Pinky|Thumb)[123]$/);
      if (!m) return;
      const child = b.children.find((c) => (c as THREE.Bone).isBone);
      if (!child) return;
      const d = this.rootPos(child).sub(this.rootPos(b)).normalize();
      const axis = new THREE.Vector3().crossVectors(d, down);
      if (axis.lengthSq() < 1e-6) return;
      axis.normalize().applyQuaternion(this.rootQ(b).invert());
      this.fingers.push({ bone: b, rest: b.quaternion.clone(), axis, side: m[1] === 'Left' ? 0 : 1, thumb: m[2] === 'Thumb' });
    });

  }

  private bone(n: BoneName) {
    const b = this.bones.get(n);
    if (!b) throw new Error('Rider skeleton is missing ' + n);
    return b;
  }
  private allBones() {
    return [...this.bones.values()];
  }
  private setBend(n: BoneName, rootDir: THREE.Vector3) {
    const b = this.bone(n);
    this.bendLocal.set(b, rootDir.clone().applyQuaternion(this.restRootQ.get(b)!.clone().invert()));
  }

  // ---------------------------------------------------------- space helpers
  private updateRootInv() {
    this.rootInvM.copy(this.model.root.matrixWorld).invert();
    this.model.root.getWorldQuaternion(this.rootInvQ).invert();
  }
  /** Bone orientation in rider-root space. */
  private rootQ(b: THREE.Object3D, out = new THREE.Quaternion()) {
    return out.copy(this.rootInvQ).multiply(b.getWorldQuaternion(_q));
  }
  private rootPos(b: THREE.Object3D, out = new THREE.Vector3()) {
    return b.getWorldPosition(out).applyMatrix4(this.rootInvM);
  }
  /** Set a bone's orientation in rider-root space (its parent must be posed). */
  private setRootQ(b: THREE.Bone, q: THREE.Quaternion) {
    const parentQ = this.rootQ(b.parent!, this.parentQ);
    b.quaternion.copy(parentQ.invert().multiply(q));
    b.updateMatrixWorld(true);
  }

  private clothMats: THREE.MeshStandardMaterial[] = [];
  private dust = -1;
  /** Snow caked on after a wipeout: a cold white sheen on the clothes, 0..1. */
  setDust(d: number, side = 1) {
    if (this.alpine) {
      this.dustMask.value.set(d, side);
      return;
    }
    d = Math.round(d * 50) / 50;
    if (d === this.dust) return;
    this.dust = d;
    for (const m of this.clothMats) {
      m.emissive.setRGB(0.55, 0.6, 0.68).multiplyScalar(d * 0.16);
      if (m.roughnessMap) continue;
      m.roughness = (m.name === 'Outerwear' || m.name === 'Beanie' || m.name === 'Mask') ? 0.81 + d * 0.04 : 0.62 + d * 0.3;
    }
  }

  // ---------------------------------------------------------------- pose
  update() {
    const rig = this.model.rig;
    this.updateRootInv();
    for (const b of this.allBones()) {
      b.quaternion.copy(this.restLocalQ.get(b)!);
      b.position.copy(this.restLocalP.get(b)!);
    }
    this.holder.updateMatrixWorld(true);

    // Hips: placed and turned like the rig's pelvis.
    const hips = this.bone('Hips');
    // Hip height scaled to this body's leg length, so the knees bend like the rig's.
    // Measured from this body's own ankles (boots can be taller than the rig's).
    const drop = new THREE.Vector3(0, -this.footDrop, 0).applyQuaternion(rig.boardQ);
    const feetMid = rig.foot[0].clone().add(rig.foot[1]).multiplyScalar(0.5).add(drop);
    const pelvis = feetMid.clone().add(rig.pelvisPos.clone().sub(feetMid).multiplyScalar(this.legRatio));
    const world = pelvis.applyMatrix4(this.model.root.matrixWorld);
    hips.parent!.updateMatrixWorld(true);
    hips.position.copy(hips.parent!.worldToLocal(world));
    hips.updateMatrixWorld(true);
    this.drive('Hips', rig.pelvisQ);

    // Spine: the rig's spine bend spread over three vertebrae, then neck and head.
    const s1 = rig.pelvisQ.clone().slerp(rig.spineQ, 1 / 3);
    const s2 = rig.pelvisQ.clone().slerp(rig.spineQ, 2 / 3);
    this.drive('Spine', s1);
    this.drive('Spine1', s2);
    this.drive('Spine2', rig.spineQ);
    // Part of the look-ahead turn stays in the chest so the neck (and hood) don't wring.
    const headQ = rig.spineQ.clone().slerp(rig.headQ, this.headFollow);
    this.drive('Neck', rig.spineQ.clone().slerp(headQ, 0.5));
    this.attach('Head', 'Neck'); // keeps the head on the neck for rigs where it isn't the neck's child
    this.drive('Head', headQ);
    const dt = this.frameDt();
    this.lifeLayer(headQ, dt);

    // Follow the fitted spine, including the bend between the waist
    // and chest. These points are in rider space, like the grip targets.
    this.rootPos(hips, this.waist);
    this.rootPos(this.bone('Spine1'), this.ribs);
    this.rootPos(this.bone('Neck'), this.collar);
    // Legs and arms: two-bone IK with this body's own bone lengths.
    // Rig index 0 is the tail side (the body's left), 1 the nose side (right).
    const sides = ['Left', 'Right'] as const;
    for (let i = 0; i < 2; i++) {
      const s = sides[i];
      // Ankle a touch lower than the stand-in rig's so boots sit on the bindings.
      const ankle = rig.foot[i].clone().add(drop);
      this.limb(`${s}UpLeg` as BoneName, `${s}Leg` as BoneName, ankle, rig.legPole[i], this.lengths.thigh[i], this.lengths.shin[i]);
      // Feet stay flat on the board, at the end of the shin.
      this.attach(`${s}Foot` as BoneName, `${s}Leg` as BoneName);
      this.drive(`${s}Foot` as BoneName, this.shoeQ.multiplyQuaternions(rig.boardQ, this.model.bindingYaw[i]));
      // Shoulders ride up and drop with the arms' weight (rigs without collarbones skip it).
      const collar = this.bones.get(`${s}Shoulder` as BoneName), shrug = this.model.motion.shrug[i];
      if (collar && shrug) {
        const chest = this.palmQ.setFromAxisAngle(_v.set(1, 0, 0).applyQuaternion(rig.spineQ), i ? -shrug : shrug);
        this.setRootQ(collar, chest.multiply(this.rootQ(collar, this.palmFlat)));
      }
      // Hands: the rig's reach, measured from this body's own shoulder and
      // scaled to its arm length (so a shorter torso doesn't yank the arms straight).
      const sh = this.rootPos(this.bone(`${s}Arm` as BoneName));
      const reach = rig.hand[i].clone().sub(rig.shoulder[i]).multiplyScalar(this.armRatio[i]);
      const wrist = reach.add(sh);
      const pose = this.model.lastPose;
      const point = this.model.gripPoint[i], contact = this.model.contact[i];
      if (contact) {
        // Use the board-space wrist target directly at contact. Scaling the
        // shoulder-relative vector moves it off the edge on shorter bodies.
        wrist.lerp(_v.copy(point).applyMatrix4(this.model.board.matrix), contact);
        stretch(sh, wrist, this.lengths.upperArm[i] + this.lengths.foreArm[i], contact, _v);
      }
      const free = this.model.motion.sleeveRoom * (1 - THREE.MathUtils.smoothstep(contact, 0.52, 1));
      if (free && !this.model.spill.active && !pose?.plant && !pose?.touch && !this.model.hype.w) {
        // On release the glove must round the jacket on its way back out.
        const sleeve = this.sleeve.subVectors(wrist, sh);
        const length = sleeve.length();
        if (length > 1e-5) {
          this.clearJacket(sh, sleeve, length, this.waist, this.ribs, 0.72, 0.235, free);
          this.clearJacket(sh, sleeve, length, this.ribs, this.collar, 0.72, 0.235, free);
          this.clearJacket(sh, sleeve, length, this.waist, this.ribs, 1, 0.27, free);
          this.clearJacket(sh, sleeve, length, this.ribs, this.collar, 1, 0.28, free);
          wrist.addVectors(sh, sleeve);
        }
      }
      // Planted hands go to the snow itself, whatever this body's arm length.
      const brace = this.model.spill.brace[i];
      if (brace) wrist.lerp(rig.hand[i], brace);
      const spill = this.model.spill;
      if (spill.active) wrist.addScaledVector(spill.localUp, Math.max(0, 0.075 - spill.clearance(wrist)));
      if (pose?.plant) wrist.lerp(this.model.palms[i], pose.plant);
      // Hands that meet, or meet the helmet, go by this body's own shoulders and head.
      const hype = this.model.hype;
      if (hype.w) {
        this.rootPos(this.bone('Head'), this.hypeHead).add(_v.set(0.01, 0.11, 0).applyQuaternion(headQ));
        this.rootPos(this.bone('LeftArm'), this.hypeMid).add(this.rootPos(this.bone('RightArm'), _v)).multiplyScalar(0.5);
        hype.carry(wrist, hype.wrist(i, this.hypeMid, rig.spineQ, this.hypeHead, headQ, _v), rig.spineQ);
        stretch(sh, wrist, this.lengths.upperArm[i] + this.lengths.foreArm[i], 0.5, _v);
      }
      this.limb(`${s}Arm` as BoneName, `${s}ForeArm` as BoneName, wrist, rig.armPole[i], this.lengths.upperArm[i], this.lengths.foreArm[i], i);
      // Hands follow the forearm (for rigs where they aren't its children).
      const hand = this.bone(`${s}Hand` as BoneName), fore = this.bone(`${s}ForeArm` as BoneName);
      if (hand.parent !== fore) {
        this.attach(`${s}Hand` as BoneName, `${s}ForeArm` as BoneName);
        const turn = this.rootQ(fore).multiply(this.restRootQ.get(fore)!.clone().invert());
        this.setRootQ(hand, turn.multiply(this.restRootQ.get(hand)!));
      }
      // The hand trails the wrist (a rotation vector in rig space).
      const flex = this.model.motion.wrist[i], bent = flex.length() * (1 - hype.firm);
      if (bent > 1e-4) {
        this.palmQ.setFromAxisAngle(_v.copy(flex).normalize(), bent);
        this.setRootQ(hand, this.palmQ.multiply(this.rootQ(hand, this.palmFlat)));
      }
      if (contact) {
        // Only the hand on the board rolls into the grip. Keep the wrist
        // within its range, easing back to the live free-hand pose on release.
        const dir = this.rootPos(hand, this.foreDir).sub(this.rootPos(fore, _v)).normalize();
        const q = this.rootQ(hand, this.palmQ);
        const axis = this.knuckles.set(0, 0, i ? 1 : -1)
          .applyQuaternion(this.palmFlat.copy(this.restRootQ.get(hand)!).invert());
        const finger = this.wristAxis.copy(axis).applyQuaternion(q);
        const neutral = this.neutral.copy(q).premultiply(this.bendQ.setFromUnitVectors(finger, dir));
        const roll = (i ? -1 : 1) * (0.14 + 0.24 * Math.max(0, -dir.y) + 0.25 * contact);
        neutral.premultiply(this.bendQ.setFromAxisAngle(dir, roll));
        const edge = finger.set(0, -1, point.x ? 0 : Math.sign(point.z) * 0.85).normalize().applyQuaternion(rig.boardQ);
        const hinge = _v.crossVectors(dir, edge);
        const angle = Math.atan2(hinge.length(), dir.dot(edge));
        if (hinge.lengthSq() > 1e-9) neutral.premultiply(this.bendQ.setFromAxisAngle(hinge.normalize(), Math.min(angle, 0.27 + 0.38 * contact)));
        this.setRootQ(hand, q.slerp(neutral, contact));
      }
      if (hype.firm) this.setRootQ(hand, this.rootQ(hand, this.palmQ).slerp(hype.turn(i, rig.spineQ, headQ, this.restRootQ.get(hand)!, this.palmFlat), hype.firm));
      const plant = Math.max(pose?.plant ?? 0, brace);
      if (plant) {
        // Lay the mitten flat along the snow instead of stabbing the fingers into it.
        const q = this.rootQ(hand, this.palmQ);
        const axis = _v.set(0, 0, i ? 1 : -1)
          .applyQuaternion(this.palmFlat.copy(this.restRootQ.get(hand)!).invert()).applyQuaternion(q);
        const flat = this.palmFlat.setFromUnitVectors(axis, this.model.palmDir).multiply(q);
        this.setRootQ(hand, q.slerp(flat, plant));
      }
      if (spill.active) {
        // Even the unplanted glove can drag along the surface.
        const gap = spill.clearance(this.rootPos(hand, this.foreDir));
        if (gap < 0.24) {
          const q = this.rootQ(hand, this.palmQ);
          const finger = this.wristAxis.set(0, 0, i ? 1 : -1)
            .applyQuaternion(this.palmFlat.copy(this.restRootQ.get(hand)!).invert()).applyQuaternion(q);
          const into = finger.dot(spill.localUp);
          const limit = Math.min(0, (0.066 - gap) / 0.18);
          if (into < limit) {
            const tangent = this.knuckles.copy(finger).addScaledVector(spill.localUp, -into).normalize();
            tangent.multiplyScalar(Math.sqrt(1 - limit * limit)).addScaledVector(spill.localUp, limit);
            this.setRootQ(hand, q.premultiply(this.bendQ.setFromUnitVectors(finger, tangent)));
          }
        }
      }
    }
    this.alpine?.grip();
    this.poseFingers(dt);
    this.updatePuffs(dt);
  }

  // ------------------------------------------------------- life layer
  private frameDt() {
    const now = performance.now() / 1000;
    const dt = this.lastTime ? Math.min(0.1, now - this.lastTime) : 1 / 60;
    this.lastTime = now;
    return dt;
  }

  /**
   * Head and eyes: spot the landing in the air, look down the rail, lead
   * the head into spins. Plus a shake-off after a crash and cold-air breath.
   */
  private lifeLayer(headQ: THREE.Quaternion, dt: number) {
    const ctx = this.ctx;
    if (!ctx) return;
    const state = ctx.state;
    // Yaw rate of the whole rider (spins).
    const rq = this.model.root.getWorldQuaternion(new THREE.Quaternion());
    const f = new THREE.Vector3(1, 0, 0).applyQuaternion(rq);
    const yaw = Math.atan2(f.x, f.z);
    let rate = 0;
    if (this.lastYaw !== null) {
      let d = yaw - this.lastYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      rate = d / Math.max(dt, 1e-3);
    }
    this.lastYaw = yaw;
    const air = state === 'air' || state === 'pipe';
    // Look down at the landing as the rider starts to fall, at the rail while grinding.
    const pitch = air ? THREE.MathUtils.clamp(0.12 - ctx.velocity.y * 0.06, 0, 0.5) : state === 'grind' ? 0.32 : 0.05;
    const lead = air ? THREE.MathUtils.clamp(rate * 0.09, -0.6, 0.6) : 0;
    const k = 1 - Math.exp(-8 * dt);
    // The hair and hood share the head, neck and chest weights. Let the
    // head trail the impact while the jacket settles a little later.
    const spill = this.model.spill;
    const shock = spill.shock;
    this.lookPitch += (pitch + shock * 0.18 - this.lookPitch) * k;
    this.lookLead += (lead - shock * spill.sway * 0.23 - this.lookLead) * k;
    // Shake the snow off after getting up from a crash.
    if (this.prevState === 'bail' && state !== 'bail') {
      this.shake = 0.9;
      this.burst();
    }
    this.prevState = state;
    let wob = 0;
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt);
      // Follow the shoulders as they rise. Fade in from the planted
      // posture instead of adding a second immediate head jolt.
      const age = 0.9 - this.shake;
      wob = Math.sin(age * 18) * 0.11 * this.shake * THREE.MathUtils.smoothstep(age, 0, 0.15);
      const sp = this.bone('Spine2');
      sp.quaternion.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), wob));
      sp.updateMatrixWorld(true);
    }
    // Head: pitch about its own right axis, lead about up.
    const fwd = new THREE.Vector3(1, 0, 0).applyQuaternion(headQ);
    const right = fwd.clone().cross(new THREE.Vector3(0, -1, 0)).normalize();
    const extra = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), this.lookLead + wob * 1.5)
      .multiply(new THREE.Quaternion().setFromAxisAngle(right, this.lookPitch));
    this.attach('Head', 'Neck');
    this.drive('Head', extra.multiply(headQ));
    // Breath in the cold air every couple of seconds (when slow enough to see it).
    this.breathIn -= dt;
    if (this.breathIn <= 0) {
      this.breathIn = 1.8 + Math.random() * 1.2;
      if (state !== 'bail' && ctx.velocity.length() < 14) this.breath();
    }
  }

  /** Gloves: relaxed fists riding, a hard grip on grabs, splayed in a wipeout. */
  private poseFingers(dt: number) {
    if (!this.fingers.length) return;
    const p = this.model.lastPose;
    const grab = p?.grab ? p.grabAmount : 0;
    const flail = p?.flail ?? 0;
    const k = 1 - Math.exp(-12 * dt);
    for (let i = 0; i < 2; i++) {
      const want = flail > 0.2 || (p?.plant ?? 0) > 0.5 ? -0.15 : 0.45 + (grab * 0.25 + this.model.contact[i] * 0.7) + (this.ctx?.state === 'air' ? 0.1 : 0);
      this.curl[i] += (want - this.curl[i]) * k;
    }
    const q = new THREE.Quaternion();
    for (const fg of this.fingers) {
      const a = THREE.MathUtils.lerp(this.curl[fg.side], 0.08, this.model.hype.firm) * (fg.thumb ? 0.45 : 1);
      fg.bone.quaternion.copy(fg.rest).multiply(q.setFromAxisAngle(fg.axis, a));
    }
  }

  /** Fabric that moves: a ripple along the normals, stronger with speed and in the air. */
  private addFlutter(mt: THREE.MeshStandardMaterial, mesh: THREE.Object3D) {
    // Geometry units per metre: the tallest skinned mesh (the body) is about 1.8 m.
    let tall = 0;
    this.holder.traverse((o) => {
      const sm = o as THREE.SkinnedMesh;
      if (!sm.isSkinnedMesh) return;
      sm.geometry.computeBoundingBox();
      const bb = sm.geometry.boundingBox!;
      tall = Math.max(tall, bb.max.y - bb.min.y);
    });
    void mesh;
    const unitsPerMetre = tall > 0 ? tall / 1.8 : 1;
    const u = this.clothU;
    const scale = { value: unitsPerMetre };
    const masked = !!(mesh as THREE.Mesh).geometry.getAttribute('_flap');
    const powder = mt.name === 'JacketR7';
    mt.onBeforeCompile = (sh) => {
      sh.uniforms.uTime = u.uTime;
      sh.uniforms.uFlap = u.uFlap;
      sh.uniforms.uUnits = scale;
      if (masked) sh.vertexShader = 'attribute float _flap;\n' + sh.vertexShader;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform float uFlap;\nuniform float uUnits;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          // Ripple in view space (metres), along the skinned normal.
          vec3 pm = position / uUnits;
          float w = sin(uTime * 13.0 + pm.y * 9.0 + pm.x * 6.0) * 0.6 + sin(uTime * 23.0 + pm.z * 12.0 + pm.y * 4.0) * 0.4;
          mvPosition.xyz += normalize(transformedNormal) * (w * 0.76 + ${masked ? '0.56' : '0.0'}) * uFlap ${masked ? '* _flap' : ''};
          gl_Position = projectionMatrix * mvPosition;`);
      if (powder) {
        // R7 packs pants, gloves and outerwear on one material. Work in
        // bind space so a patch stays attached as the sleeve bends.
        sh.uniforms.uDust = this.dustMask;
        sh.vertexShader = 'varying vec3 vCloth;\n' + sh.vertexShader.replace(
          'vec3 pm = position / uUnits;', 'vec3 pm = position / uUnits; vCloth = pm;');
        sh.fragmentShader = 'varying vec3 vCloth;\nuniform vec2 uDust;\n' + sh.fragmentShader.replace(
          '#include <color_fragment>', `#include <color_fragment>
          if (uDust.x > 0.008) {
            vec3 p = vCloth;
            float sleeve = smoothstep(0.25, 0.55, abs(p.x)) * smoothstep(0.82, 1.12, p.y);
            float knee = (1.0 - smoothstep(0.08, 0.24, abs(p.y - 0.55))) * smoothstep(-0.06, 0.1, p.z);
            float seat = (1.0 - smoothstep(0.08, 0.26, abs(p.y - 0.88))) * smoothstep(0.02, 0.14, -p.z);
            float side = 0.48 + 0.52 * smoothstep(-0.23, 0.22, p.x * uDust.y);
            float grain = sin(51.0 * p.x + 19.0 * p.z) * sin(67.0 * p.y - 41.0 * p.x)
              + 0.46 * sin(211.0 * p.z + 163.0 * p.y + 122.0 * p.x);
            float patchSnow = max(sleeve, max(knee, seat)) * side * uDust.x;
            float snow = smoothstep(0.16, 0.97, patchSnow * (1.0 + 0.67 * grain));
            diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.76, 0.84, 0.91), snow * 0.82);
          }`);
      }
    };
    mt.customProgramCacheKey = () => powder ? 'r7-powder' : masked ? 'alpine-flutter' : 'flutter';
    mt.needsUpdate = true;
  }

  private puffTex: THREE.Texture | null = null;
  private world(): THREE.Object3D {
    let o: THREE.Object3D = this.model.root;
    while (o.parent) o = o.parent;
    return o;
  }
  private spawnPuff(pos: THREE.Vector3, vel: THREE.Vector3, size: number, life: number, alpha: number) {
    if (!this.puffTex) {
      const c = document.createElement('canvas');
      c.width = c.height = 64;
      const g = c.getContext('2d')!;
      const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      gr.addColorStop(0, 'rgba(255,255,255,1)');
      gr.addColorStop(0.5, 'rgba(250,252,255,0.45)');
      gr.addColorStop(1, 'rgba(250,252,255,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, 64, 64);
      this.puffTex = new THREE.CanvasTexture(c);
    }
    let p = this.puffs.find((x) => x.age >= x.life);
    if (!p) {
      if (this.puffs.length > 24) return;
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.puffTex, transparent: true, depthWrite: false }));
      this.world().add(s);
      p = { s, vel: new THREE.Vector3(), age: 0, life: 1, size: 0.1, alpha: 0.4 };
      this.puffs.push(p);
    }
    p.s.position.copy(pos);
    p.vel.copy(vel);
    p.age = 0;
    p.life = life;
    p.size = size;
    p.alpha = alpha;
    p.s.visible = true;
  }
  private breath() {
    const head = this.bone('Head');
    const pos = head.getWorldPosition(new THREE.Vector3());
    const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(head.getWorldQuaternion(new THREE.Quaternion())).normalize();
    pos.addScaledVector(fwd, 0.13).y -= 0.05;
    const v = this.ctx!.velocity.clone().multiplyScalar(0.6).addScaledVector(fwd, 0.35);
    v.y += 0.08;
    this.spawnPuff(pos, v, 0.09, 1.3, 0.32);
  }
  private burst() {
    const c = this.bone('Spine1').getWorldPosition(new THREE.Vector3());
    for (let i = 0; i < 10; i++) {
      const a = Math.random() * Math.PI * 2;
      const v = new THREE.Vector3(Math.cos(a), 0.6 + Math.random() * 0.8, Math.sin(a)).multiplyScalar(1.2);
      // It comes off with the rider's own speed, so it falls beside them and not into the lens.
      v.addScaledVector(this.ctx!.velocity, 0.92);
      const p = c.clone().add(new THREE.Vector3((Math.random() - 0.5) * 0.4, (Math.random() - 0.3) * 0.9, (Math.random() - 0.5) * 0.4));
      this.spawnPuff(p, v, 0.09, 0.7, 0.6);
    }
  }
  private updatePuffs(dt: number) {
    const sp = this.ctx ? this.ctx.velocity.length() : 0;
    this.clothU.uTime.value += dt;
    // Flutter: a little at rest, more with speed, most in the air.
    const want = 0.003 + Math.min(1, sp / 20) * 0.009 + (this.ctx?.state === 'air' ? 0.006 : 0)
      + 0.013 * this.model.motion.billow + 0.016 * this.model.spill.shock;
    this.clothU.uFlap.value += (want - this.clothU.uFlap.value) * Math.min(1, dt * 4);
    for (const p of this.puffs) {
      if (p.age >= p.life) continue;
      p.age += dt;
      const t = p.age / p.life;
      if (t >= 1) {
        p.s.visible = false;
        continue;
      }
      p.vel.multiplyScalar(Math.exp(-1.6 * dt));
      p.vel.y -= (p.alpha > 0.5 ? 3 : -0.05) * dt; // snow falls, breath drifts up
      p.s.position.addScaledVector(p.vel, dt);
      p.s.scale.setScalar(p.size * (1 + t * 2.6));
      (p.s.material as THREE.SpriteMaterial).opacity = p.alpha * (1 - t) * Math.min(1, t * 8);
    }
  }

  /** Rotate a bone by the rig rotation `d` (applied to its rest pose). */
  private drive(n: BoneName, d: THREE.Quaternion) {
    const b = this.bone(n);
    this.setRootQ(b, d.clone().multiply(this.restRootQ.get(b)!));
  }

  /** Sweep the free sleeve around the jacket. Work on the reach sphere
   * so a correction near the waist cannot straighten the elbow. */
  private clearJacket(sh: THREE.Vector3, arm: THREE.Vector3, length: number, from: THREE.Vector3,
    to: THREE.Vector3, along: number, radius: number, amount: number) {
    const axis = this.segment.subVectors(to, from);
    const delta = this.offset.subVectors(sh, from).addScaledVector(arm, along);
    delta.addScaledVector(axis, -THREE.MathUtils.clamp(delta.dot(axis) / Math.max(1e-6, axis.lengthSq()), 0, 1));
    const d2 = delta.lengthSq();
    if (d2 >= radius * radius) return;
    delta.addScaledVector(arm, -delta.dot(arm) / (length * length));
    const shift = amount * (radius - Math.sqrt(d2)) / along;
    arm.addScaledVector(delta, shift / Math.max(0.05, delta.length())).setLength(length);
  }

  private limb(upperN: BoneName, lowerN: BoneName, target: THREE.Vector3, pole: THREE.Vector3, l1: number, l2: number, arm = -1) {
    const upper = this.bone(upperN), lower = this.bone(lowerN);
    const a = this.rootPos(upper);
    const ac = target.clone().sub(a);
    const d = Math.min(ac.length(), (l1 + l2) * 0.999);
    const dir = ac.normalize();
    const pd = pole.clone().sub(a);
    pd.addScaledVector(dir, -pd.dot(dir));
    const poleSq = pd.lengthSq();
    if (poleSq < 1e-8) {
      // Choose a perpendicular even if the reach itself is along X.
      pd.set(Math.abs(dir.x) < 0.9 ? 1 : 0, Math.abs(dir.x) < 0.9 ? 0 : 1, 0);
      pd.addScaledVector(dir, -pd.dot(dir));
    }
    pd.normalize();
    if (arm >= 0) {
      // Fade out a nearly collinear pole before its projection reverses.
      const weight = THREE.MathUtils.smoothstep(poleSq, 0, 0.12 * 0.12);
      this.model.motion.guideElbow(arm, dir, pd, this.model.rig.spineQ, weight);
    }
    const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
    const h = Math.sqrt(Math.max(0, l1 * l1 - x * x));
    if (arm >= 0 && this.model.spill.active) this.model.spill.supportElbow(a, dir, pd, x, h);
    const knee = a.clone().addScaledVector(dir, x).addScaledVector(pd, h);
    const end = a.clone().addScaledVector(dir, d);
    this.aim(upper, knee, pd);
    this.aim(lower, end, pd);
  }

  /** Where the end of a limb bone is now, in rider-root space. */
  private tipPos(b: THREE.Bone) {
    return b.localToWorld(this.tipLocal.get(b)!.clone()).applyMatrix4(this.rootInvM);
  }
  /** Put a joint that isn't parented to its limb (Rigify hands/feet) at the limb's end. */
  private attach(n: BoneName, limbN: BoneName) {
    const b = this.bone(n), limb = this.bone(limbN);
    if (b.parent === limb) return;
    const w = limb.localToWorld(this.tipLocal.get(limb)!.clone());
    b.parent!.updateMatrixWorld(true);
    b.position.copy(b.parent!.worldToLocal(w));
    b.updateMatrixWorld(true);
  }

  /** Turn `b` so its child lands on `target` and its bend side faces `bend`. */
  private aim(b: THREE.Bone, target: THREE.Vector3, bend: THREE.Vector3) {
    const p = this.rootPos(b);
    const cur = this.tipPos(b).sub(p).normalize();
    const want = target.clone().sub(p).normalize();
    const q = this.rootQ(b);
    const q1 = new THREE.Quaternion().setFromUnitVectors(cur, want);
    const nq = q1.multiply(q);
    // Twist about the bone so its bend side lines up with the IK plane.
    const side = this.bendLocal.get(b)!.clone().applyQuaternion(nq);
    side.addScaledVector(want, -side.dot(want));
    const wantSide = bend.clone().addScaledVector(want, -bend.dot(want));
    if (side.lengthSq() > 1e-8 && wantSide.lengthSq() > 1e-8) {
      side.normalize();
      wantSide.normalize();
      const ang = Math.atan2(_v.crossVectors(side, wantSide).dot(want), side.dot(wantSide));
      nq.premultiply(new THREE.Quaternion().setFromAxisAngle(want, ang));
    }
    this.setRootQ(b, nq);
  }

  // ------------------------------------------------------------- clothing
  private dress(mesh: THREE.SkinnedMesh) {
    const geo = mesh.geometry;
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const nor = geo.getAttribute('normal') as THREE.BufferAttribute;
    const si = geo.getAttribute('skinIndex') as THREE.BufferAttribute;
    const sw = geo.getAttribute('skinWeight') as THREE.BufferAttribute;
    const names = mesh.skeleton.bones.map((b) => b.name.replace(/^mixamorig:?/, ''));
    // Work in centimetres whatever units the file uses (assume a ~175 cm body).
    geo.computeBoundingBox();
    const U = (geo.boundingBox!.max.y - geo.boundingBox!.min.y) / 175; // file units per cm
    // Hips joint height splits jacket from pants.
    const hipsIdx = names.indexOf('Hips');
    const hipsY = new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[hipsIdx].clone().invert()).y / U;

    const part = (n: string) =>
      /Hand|Thumb|Index|Middle|Ring|Pinky/.test(n) ? 'glove'
      : /Foot|Toe/.test(n) ? 'boot'
      : /Leg/.test(n) ? 'pants'
      : /Head|Eye/.test(n) ? 'skin'
      : /Neck/.test(n) ? 'collar'
      : /Arm|Shoulder/.test(n) ? 'sleeve'
      : 'torso';
    // How far out each part's cloth sits (cm): loose shell, baggy pants.
    const puff: Record<string, number> = { glove: 0.8, boot: 2.4, pants: 4.4, skin: 0, collar: 3.6, sleeve: 4.2, torso: 4.0 };
    const headIdx = names.indexOf('Head');
    const headY = new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[headIdx].clone().invert()).y / U;
    {
      const box = new THREE.Box3();
      const v = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        let best = -1, bw = 0;
        for (let k = 0; k < 4; k++) if (sw.getComponent(i, k) > bw) { bw = sw.getComponent(i, k); best = si.getComponent(i, k); }
        if (/Head|Eye/.test(names[best]) && pos.getY(i) / U > headY) box.expandByPoint(v.fromBufferAttribute(pos, i));
      }
      if (!box.isEmpty() && (!this.headInfo || box.max.y - box.min.y > this.headInfo.box.max.y - this.headInfo.box.min.y)) this.headInfo = { mesh, U, box, headIdx };
    }
    const hem = hipsY + 4; // jacket ends at the hips, pants cover the seat
    const colors = new Float32Array(pos.count * 3);
    const offsets = new Float32Array(pos.count);
    const kinds: string[] = new Array(pos.count);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      let inflate = 0, best = -1, bestW = 0;
      for (let k = 0; k < 4; k++) {
        const w = sw.getComponent(i, k);
        if (w <= 0) continue;
        const n = names[si.getComponent(i, k)];
        inflate += w * puff[part(n)];
        if (w > bestW) { bestW = w; best = si.getComponent(i, k); }
      }
      const y = pos.getY(i) / U, x = pos.getX(i) / U, z = pos.getZ(i) / U;
      let p = part(names[best]);
      // Overalls: everything below the hem is baggy black pants.
      if ((p === 'torso' || p === 'pants') && /Hips|Spine|UpLeg/.test(names[best])) p = y > hem ? 'torso' : 'pants';
      if (p === 'torso') inflate = Math.max(inflate, 4.2);
      // The bib comes up the chest in front, lower at the back; straps over the shoulders.
      const bibTop = hipsY + 27; // straight line along the mesh's own rings, so the edge stays clean
      let bib = false;
      if (p === 'torso' && y < bibTop) bib = true;
      // A shell hangs straight from the chest: fill in the waist so it doesn't pinch.
      if (p === 'torso') inflate += Math.max(0, 1 - Math.abs(y - (hipsY + 13)) / 12) * 3.2;
      // Pants sit high and roomy at the seat so the jacket hem lies over them.
      if (p === 'pants' && y > hem - 14) inflate -= 0.8; // seat sits close, legs go baggy below
      // The hem flares out a touch so it reads as a jacket over the pants.
      if (p === 'torso' && y < hem + 6) inflate += (1 - (y - hem) / 6) * 1.8;
      // Neck gaiter pulled up over the chin, under the goggles.
      if ((p === 'skin' || p === 'collar') && y < headY + 5) { p = 'gaiter'; inflate = Math.max(inflate, 1.2); }
      // Super baggy: legs flare toward the boots and stack over them.
      if (p === 'pants') inflate += THREE.MathUtils.clamp((62 - y) / 40, 0, 1) * 4.6;
      if (p === 'boot' && y > 6) { p = 'pants'; inflate += 4.5; }
      if (bib) { p = 'bib'; inflate += 0.8; }
      // Fabric folds: low-frequency wrinkles so the cloth doesn't look sprayed on.
      if (p === 'pants' || p === 'torso' || p === 'sleeve' || p === 'bib') {
        inflate += (Math.sin(y * 0.55 + x * 0.3) * 0.5 + Math.sin(y * 1.3 + z * 0.8) * 0.3) * (p === 'pants' ? 1 : 0.6);
      }
      offsets[i] = inflate * U;
      kinds[i] = p;
      const base = p === 'torso' || p === 'sleeve' || p === 'collar' ? COLORS.jacket : p === 'pants' || p === 'bib' ? (bib && y >= bibTop ? COLORS.strap : COLORS.pants) : p === 'glove' || p === 'gaiter' ? COLORS.glove : p === 'boot' ? COLORS.boot : COLORS.skin;
      c.copy(base);
      // Darker band at the jacket hem and the cuffs.
      if ((p === 'torso' && y < hem + 2.5) || (p === 'sleeve' && /ForeArm/.test(names[best]) && bestW < 0.75)) c.copy(COLORS.jacketDark);
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;
    }
    // Push out along the normals, then relax the cloth so muscle shapes
    // underneath disappear into loose fabric (hands and face stay as is).
    const P = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      P[i * 3] = pos.getX(i) + nor.getX(i) * offsets[i];
      P[i * 3 + 1] = pos.getY(i) + nor.getY(i) * offsets[i];
      P[i * 3 + 2] = pos.getZ(i) + nor.getZ(i) * offsets[i];
    }
    // Tailor the clothes: push the cloth out to clean garment shapes around
    // the skeleton (a boxy hoodie and bib, straight baggy legs, loose
    // sleeves), so no muscles, pinched waist or seams show and every part
    // flows into the next.
    {
      const bp = (n: string) => {
        const k = names.indexOf(n);
        return k < 0 ? null : new THREE.Vector3().setFromMatrixPosition(mesh.skeleton.boneInverses[k].clone().invert());
      };
      const spine = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck'].map(bp).filter((v): v is THREE.Vector3 => !!v);
      const axisZ = (y: number) => {
        if (y <= spine[0].y) return spine[0].z;
        for (let k = 1; k < spine.length; k++) if (y <= spine[k].y) return THREE.MathUtils.lerp(spine[k - 1].z, spine[k].z, (y - spine[k - 1].y) / (spine[k].y - spine[k - 1].y));
        return spine[spine.length - 1].z;
      };
      const sm = THREE.MathUtils.smoothstep;
      // Torso garment: half-width (x) and half-depth (z) in cm by height above the hips joint.
      const torsoA = (h: number) => 21.5 + 0.8 * sm(h, 14, 32) - 4 * sm(h, 38, 50);
      const torsoB = (h: number) => 15.2 + 0.6 * sm(h, 14, 30) - 2.8 * sm(h, 36, 48);
      const seg = (p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3) => {
        const ab = b.clone().sub(a);
        const t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / ab.lengthSq(), 0, 1);
        return { t, c: a.clone().addScaledVector(ab, t) };
      };
      const tube = (p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3, r: (t: number) => number) => {
        const { t, c } = seg(p, a, b);
        const d = p.clone().sub(c);
        const len = d.length();
        const want = r(t) * U;
        return len < 1e-6 || len >= want ? p.clone() : c.addScaledVector(d, want / len);
      };
      const legs: Record<string, THREE.Vector3[]> = {};
      const arms: Record<string, THREE.Vector3[]> = {};
      for (const sd of ['Left', 'Right']) {
        legs[sd] = [bp(sd + 'UpLeg')!, bp(sd + 'Leg')!, bp(sd + 'Foot')!];
        arms[sd] = [bp(sd + 'Shoulder')!, bp(sd + 'Arm')!, bp(sd + 'ForeArm')!, bp(sd + 'Hand')!];
      }
      const shaped = new THREE.Vector3(), q = new THREE.Vector3(), acc = new THREE.Vector3();
      for (let i = 0; i < pos.count; i++) {
        const kind = kinds[i];
        if (!(kind === 'torso' || kind === 'bib' || kind === 'pants' || kind === 'sleeve')) continue;
        q.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
        acc.set(0, 0, 0);
        let wsum = 0;
        for (let k = 0; k < 4; k++) {
          const w = sw.getComponent(i, k);
          if (w <= 0) continue;
          const n = names[si.getComponent(i, k)];
          const sd = n.startsWith('Left') ? 'Left' : n.startsWith('Right') ? 'Right' : '';
          shaped.copy(q);
          if (/^(Hips|Spine\d?)$/.test(n)) {
            const h = q.y / U - hipsY;
            if (h > -4) {
              const zc = axisZ(q.y);
              const ax = torsoA(h) * U, bz = torsoB(h) * U;
              const rho = Math.hypot(q.x / ax, (q.z - zc) / bz);
              if (rho < 1 && rho > 1e-4) shaped.set(q.x / rho, q.y, zc + (q.z - zc) / rho);
            }
          } else if (/UpLeg$/.test(n) && sd) {
            shaped.copy(tube(q, legs[sd][0], legs[sd][1], (t) => 10.2 + t * 0.3));
          } else if (/Leg$/.test(n) && sd) {
            shaped.copy(tube(q, legs[sd][1], legs[sd][2], (t) => 10.5 + t * 1.8));
          } else if (/Shoulder$/.test(n) && sd) {
            shaped.copy(tube(q, arms[sd][0], arms[sd][1], () => 8.6));
          } else if (/Arm$/.test(n) && !/Fore/.test(n) && sd) {
            shaped.copy(tube(q, arms[sd][1], arms[sd][2], (t) => 8.4 - t * 0.6));
          } else if (/ForeArm$/.test(n) && sd) {
            shaped.copy(tube(q, arms[sd][2], arms[sd][3], (t) => 7.6 - t * 1.2));
          }
          acc.addScaledVector(shaped, w);
          wsum += w;
        }
        if (wsum > 0) {
          acc.multiplyScalar(1 / wsum);
          P.set([acc.x, acc.y, acc.z], i * 3);
        }
      }
    }
    relaxCloth(geo, P, (i) => kinds[i] === 'torso' || kinds[i] === 'sleeve' || kinds[i] === 'pants' || kinds[i] === 'collar' || kinds[i] === 'bib', 8);
    for (let i = 0; i < pos.count; i++) pos.setXYZ(i, P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
    pos.needsUpdate = true;
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    geo.computeBoundingSphere();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0 });
    mesh.material = mat;
    this.clothMats.push(mat);
  }

  private beanieMesh: THREE.SkinnedMesh | null = null;
  private helmet: THREE.Group | null = null;
  /** Helmet (default) or the beanie. */
  setHeadwear(kind: 'helmet' | 'beanie') {
    if (this.alpine) return this.alpine.headwear(kind);
    if (!this.helmet || !this.beanieMesh) return;
    this.helmet.visible = kind === 'helmet';
    this.beanieMesh.visible = kind !== 'helmet';
  }

  /** Repaints the jacket atlas. Only Hunter has one: older fallback riders keep their own clothes. */
  repaint: ((look: Outfit) => void) | null = null;
  private outfit: OutfitId = 'sage-day';
  /** Another outfit on the same clothes. Works on a menu tap, not every frame: it redraws one texture. */
  setOutfit(id: OutfitId) {
    if (this.alpine) return this.alpine.outfit(id);
    if (!this.repaint || id === this.outfit) return;
    this.outfit = id;
    this.repaint(OUTFITS[id]);
    this.holder.traverse((o) => {
      const m = o as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
      if (m.isMesh && m.material.vertexColors && m.material.name !== 'Amber') dyeParts(m.geometry, OUTFITS[id]);
    });
  }

  /**
   * A modern snowboard helmet over the head: a low matte shell that drops over
   * the ears, a short brim, sunk vents along the crown, and the goggle strap
   * around the outside. Built from the beanie's measured shape (in the body's
   * bind space) and parented to the head bone. Two meshes: shell and trim.
   */
  private buildHelmet(beanie: THREE.SkinnedMesh) {
    const sk = beanie.skeleton;
    const headIdx = sk.bones.findIndex((b) => canonicalBone(b.name) === 'Head');
    if (headIdx < 0) return;
    // The knit dome that fits the head (bind space). The beanie's slack and thick cuff are not part of the fit.
    const box = new THREE.Box3(new THREE.Vector3(-0.251, 3.521, -0.272), new THREE.Vector3(0.251, 3.826, 0.284));
    const c = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const g = new THREE.Group();
    g.matrixAutoUpdate = false;
    g.matrix.copy(sk.boneInverses[headIdx]).multiply(beanie.bindMatrix);
    sk.bones[headIdx].add(g);
    const rx = size.x * 0.56, ry = size.y * 0.86, rz = size.z * 0.565;
    const cy = box.min.y + size.y * 0.42;
    const smooth = THREE.MathUtils.smoothstep;
    // How far the edge sits below the widest line: high over the goggles, low
    // over the ears, a little higher at the nape. a = 0 faces forward.
    const edge = (a: number) => size.y * (0.12 + 0.72 * smooth(Math.abs(a), 1.12, 1.62) - 0.16 * smooth(Math.abs(a), 2.1, 2.9));
    /** A point on the shell: k 0..1 runs crown to widest line, 1..2 on down to the edge. */
    const shellAt = (a: number, k: number, out: number, v: THREE.Vector3) => {
      const t = Math.min(k, 1) * Math.PI / 2, drop = Math.max(0, k - 1);
      const s = Math.sin(t) * (1 - 0.07 * drop * drop) + out;
      v.set(Math.sin(a) * s * rx, Math.cos(t) * (1 + out) * ry - drop * edge(a), Math.cos(a) * s * rz);
      // Two shallow channels front to back carry the vents.
      const ch = Math.abs(v.x) / rx - 0.3;
      if (k < 1) v.y -= 0.045 * ry * Math.exp(-ch * ch * 130) * smooth(1 - k, 0, 0.35);
      return v.add(_v.set(c.x, cy, c.z - size.z * 0.02));
    };
    const build = () => ({ P: [] as number[], C: [] as number[], I: [] as number[] });
    const p = new THREE.Vector3(), tint = new THREE.Color();
    const grid = (m: ReturnType<typeof build>, rows: number, cols: number, color: number | ((r: number) => number), at: (r: number, u: number) => void) => {
      const base = m.P.length / 3;
      for (let r = 0; r <= rows; r++) for (let i = 0; i <= cols; i++) {
        at(r, i / cols);
        m.P.push(p.x, p.y, p.z);
        tint.set(typeof color === 'number' ? color : color(r));
        m.C.push(tint.r, tint.g, tint.b);
        if (r && i) {
          const k = base + r * (cols + 1) + i, up = k - cols - 1;
          m.I.push(up - 1, k - 1, k, up - 1, k, up);
        }
      }
    };
    const full = (u: number) => (u * 2 - 1) * Math.PI;
    const shell = build(), trim = build();
    const ks = [0, 0.14, 0.28, 0.42, 0.56, 0.7, 0.84, 1, 1.35, 1.7, 2];
    grid(shell, ks.length - 1, 40, 0xffffff, (r, u) => shellAt(full(u), ks[r], 0, p));
    // Short brim, rolling out of the front edge.
    grid(shell, 3, 14, 0xffffff, (r, u) => {
      const w = u * 2 - 1, reach = Math.sqrt(Math.max(0, 1 - w * w));
      shellAt(w * 0.95, 2, 0.115 * [0, 0.6, 1, 0.75][r] * reach, p);
      p.y -= size.y * [0, 0.015, 0.045, 0.085][r] * reach;
    });
    // Rubber edge turning in to the liner.
    grid(trim, 2, 40, (r) => [0x0c0d0f, 0x0c0d0f, 0x2a2d33][r], (r, u) => {
      shellAt(full(u), 2, [0.004, -0.02, -0.14][r], p);
      p.y -= size.y * [0, 0.035, 0][r];
    });
    for (const sx of [-1, 1]) {
      // Three vents in each channel.
      for (const z0 of [-0.42, 0, 0.4]) grid(trim, 3, 2, 0x050607, (r, u) => {
        const z = z0 + 0.13 - (r / 3) * 0.26, x = sx * 0.3 + (u - 0.5) * 0.085 * (r % 3 ? 1 : 0.4);
        shellAt(Math.atan2(x, z), Math.asin(Math.hypot(x, z)) / (Math.PI / 2), 0.008, p);
      });
      // Soft ear pad showing below the shell.
      grid(trim, 5, 10, 0x2a2d33, (r, u) => {
        const t = (r / 5) * Math.PI, a = u * Math.PI * 2 * -sx;
        p.set(c.x + sx * (rx * 0.86 + Math.cos(t) * size.x * 0.05), cy - size.y * 0.72 + Math.sin(t) * Math.cos(a) * size.y * 0.2, c.z - size.z * 0.04 + Math.sin(t) * Math.sin(a) * size.z * 0.15);
      });
    }
    // Painted cream stripe over the crown, off centre, and a sage one beside it. Both end above the brim and the nape.
    for (const [x0, x1, color] of [[-0.02, 0.185, 0xd6caae], [-0.1, -0.05, 0x7b8f77]]) grid(trim, 16, 2, color, (r, u) => {
      const z = 0.995 * Math.cos((r / 16) * Math.PI), x = (x0 + (x1 - x0) * u) * (1 - 0.35 * z * z);
      shellAt(Math.atan2(x, z), Math.asin(Math.min(1, Math.hypot(x, z))) / (Math.PI / 2), 0.007, p);
    });
    // Goggle strap over the shell, with the same sage band as under the beanie.
    const strapH = [0.36, 0.28, 0.275, 0.13, 0.125, 0.04]; // top edge to bottom edge
    grid(trim, 5, 32, (r) => (r === 2 || r === 3 ? 0x7b8f77 : 0x17181b), (r, u) => {
      const back = (u * 2 - 1) * (Math.PI - 1.3), a = back > 0 ? back - Math.PI : back + Math.PI;
      shellAt(a, 1 + Math.min(1, (size.y * (0.44 - strapH[r])) / edge(a)), 0.022, p);
    });
    const mesh = (m: ReturnType<typeof build>, mat: THREE.Material) => {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(m.P, 3));
      if (m === trim) geo.setAttribute('color', new THREE.Float32BufferAttribute(m.C, 3));
      geo.setIndex(m.I);
      geo.computeVertexNormals();
      const o = new THREE.Mesh(geo, mat);
      o.castShadow = true;
      g.add(o);
    };
    const trimMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
    mesh(shell, new THREE.MeshPhysicalMaterial({ color: 0x33373c, roughness: 0.5, metalness: 0, clearcoat: 0.35, clearcoatRoughness: 0.45, side: THREE.DoubleSide }));
    mesh(trim, trimMat);
    this.helmet = g;
    this.clothMats.push(trimMat);
    this.setHeadwear('helmet');
  }

  /** Navy cuffed beanie and tinted goggles, fixed to the head bone (cm). */
  /** Head size measured from the body mesh (mesh space), filled by dress(). */
  private headInfo: { mesh: THREE.SkinnedMesh; U: number; box: THREE.Box3; headIdx: number } | null = null;

  /**
   * Beanie and goggles, built in the body's own mesh space from the measured
   * head (so they always sit on the face whatever the bone axes are), then
   * parented to the Head bone so they follow it.
   */
  private addHeadwear() {
    const info = this.headInfo;
    if (!info) return;
    const { mesh, U, box, headIdx } = info;
    const head = mesh.skeleton.bones[headIdx];
    const g = new THREE.Group();
    g.matrixAutoUpdate = false;
    g.matrix.copy(mesh.skeleton.boneInverses[headIdx]).multiply(mesh.bindMatrix);
    head.add(g);
    const c = box.getCenter(new THREE.Vector3());
    const top = box.max.y, front = box.max.z;
    const rx = (box.max.x - box.min.x) / 2, rz = (box.max.z - box.min.z) / 2;
    const r = Math.max(rx, rz);
    const cm = U; // mesh units per cm
    const knit = new THREE.MeshStandardMaterial({ color: 0x1c2747, roughness: 1 });
    this.clothMats.push(knit);
    // Beanie: a slouchy dome down to the brow, with a folded cuff.
    const domeR = r + 1.1 * cm;
    const beanie = new THREE.Mesh(new THREE.SphereGeometry(domeR, 28, 18, 0, Math.PI * 2, 0, Math.PI * 0.52), knit);
    const browY = top - 8.5 * cm;
    beanie.scale.set(1.02, 1.18, 1.05);
    beanie.position.set(c.x, browY + 1.5 * cm, c.z - 0.5 * cm);
    beanie.rotation.x = -0.12;
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(domeR * 1.04, domeR * 1.07, 4 * cm, 28, 1, true), knit);
    cuff.material = knit.clone();
    (cuff.material as THREE.MeshStandardMaterial).side = THREE.DoubleSide;
    cuff.position.set(c.x, browY + 1.6 * cm, c.z - 0.5 * cm);
    cuff.rotation.x = -0.12;
    cuff.scale.set(1.02, 1, 1.05);
    const patch = new THREE.Mesh(new THREE.BoxGeometry(3.4 * cm, 1.8 * cm, 0.4 * cm), new THREE.MeshStandardMaterial({ color: 0xeeeeee, roughness: 0.6 }));
    patch.position.set(c.x, browY + 1.8 * cm, c.z + domeR * 1.1);
    // Goggles: a wide curved tinted lens in a black frame, eyes just under the beanie.
    const eyeY = browY - 3.2 * cm;
    const gR = Math.max(front - c.z, r) + 1.4 * cm;
    const arc = 2.3;
    const frame = new THREE.Mesh(
      new THREE.CylinderGeometry(gR, gR, 6.2 * cm, 32, 1, true, -arc / 2 - 0.08, arc + 0.16),
      new THREE.MeshStandardMaterial({ color: 0x0e0f11, roughness: 0.5, side: THREE.DoubleSide }),
    );
    frame.position.set(c.x, eyeY, c.z);
    const lens = new THREE.Mesh(
      new THREE.CylinderGeometry(gR + 0.5 * cm, gR + 0.5 * cm, 4.9 * cm, 32, 1, true, -arc / 2, arc),
      new THREE.MeshStandardMaterial({ color: 0x2f5fb8, roughness: 0.05, metalness: 0.9, emissive: 0x4a2a8a, emissiveIntensity: 0.35, side: THREE.DoubleSide }),
    );
    lens.position.copy(frame.position);
    const strap = new THREE.Mesh(new THREE.CylinderGeometry(gR - 0.2 * cm, gR - 0.2 * cm, 3.6 * cm, 32, 1, true), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.8, side: THREE.DoubleSide }));
    strap.position.set(c.x, eyeY + 0.4 * cm, c.z);
    strap.scale.set(1.01, 1, 1.0);
    // Hood up over the beanie: a loose red shell open at the face, falling to the neck.
    const hoodMat = new THREE.MeshStandardMaterial({ color: COLORS.jacket, roughness: 0.85, side: THREE.DoubleSide, vertexColors: true });
    this.clothMats.push(hoodMat);
    const open = 1.15; // half-angle of the face opening
    const hoodR = domeR * 1.1;
    const hoodGeo = new THREE.SphereGeometry(hoodR, 32, 20, Math.PI / 2 + open, Math.PI * 2 - open * 2, 0, Math.PI * 0.72);
    // Loosen it: slightly lumpy fabric, and let the back hang lower and fuller.
    const hp = hoodGeo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < hp.count; i++) {
      const vx = hp.getX(i), vy = hp.getY(i), vz = hp.getZ(i);
      const back = Math.max(0, -vz / hoodR);
      const up = Math.max(0, vy / hoodR);
      // Soft peak at the back of the crown, fabric slack, fuller at the bottom.
      const f = 1 + Math.sin(vx * 40 + vy * 25) * 0.02 + back * 0.05 + back * up * 0.12;
      hp.setXYZ(i, vx * f * (1 - up * 0.08), vy * (1 + back * 0.1) - back * 1.2 * cm, vz * f);
    }
    hoodGeo.computeVertexNormals();
    {
      const cols = new Float32Array(hp.count * 3);
      for (let i = 0; i < hp.count; i++) {
        const t = 0.72 + 0.28 * THREE.MathUtils.clamp(hp.getY(i) / hoodR + 0.4, 0, 1) + Math.sin(hp.getX(i) * 55 + hp.getY(i) * 30) * 0.05;
        cols.set([t, t, t], i * 3);
      }
      hoodGeo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    }
    const hood = new THREE.Mesh(hoodGeo, hoodMat);
    hood.scale.set(1.0, 1.18, 1.08);
    hood.position.set(c.x, browY - 2.5 * cm, c.z - 2.4 * cm);
    hood.rotation.x = -0.1;
    // Rolled edge around the face opening.
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(hoodR * 0.86, 1.1 * cm, 8, 32, Math.PI * 1.25),
      new THREE.MeshStandardMaterial({ color: COLORS.jacketDark, roughness: 0.9 }),
    );
    this.clothMats.push(rim.material as THREE.MeshStandardMaterial);
    rim.rotation.set(0, 0, Math.PI * 1.375 - Math.PI);
    rim.position.set(c.x, browY - 3.5 * cm, c.z + hoodR * 0.62);
    rim.rotation.x = -0.25;
    g.add(beanie, cuff, patch, frame, lens, strap, hood, rim);
    g.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
  }
}

/**
 * Laplacian smoothing over the welded mesh (UV seams share a position, so
 * duplicates move together and no cracks open). Only vertices that pass
 * `soft` move.
 */
function relaxCloth(geo: THREE.BufferGeometry, P: Float32Array, soft: (i: number) => boolean, iterations: number) {
  const n = P.length / 3;
  const key = (i: number) => `${Math.round(P[i * 3] * 1e4)},${Math.round(P[i * 3 + 1] * 1e4)},${Math.round(P[i * 3 + 2] * 1e4)}`;
  const weld = new Int32Array(n);
  const ids = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const k = key(i);
    let id = ids.get(k);
    if (id === undefined) ids.set(k, (id = ids.size));
    weld[i] = id;
  }
  const m = ids.size;
  const nbr: Set<number>[] = Array.from({ length: m }, () => new Set());
  const idx = geo.getIndex();
  const tri = idx ? idx.array : Array.from({ length: n }, (_, i) => i);
  for (let t = 0; t < tri.length; t += 3) {
    const a = weld[tri[t]], b = weld[tri[t + 1]], c = weld[tri[t + 2]];
    nbr[a].add(b).add(c);
    nbr[b].add(a).add(c);
    nbr[c].add(a).add(b);
  }
  const W = new Float32Array(m * 3);
  const movable = new Uint8Array(m);
  for (let i = 0; i < n; i++) {
    W.set(P.subarray(i * 3, i * 3 + 3), weld[i] * 3);
    if (soft(i)) movable[weld[i]] = 1;
  }
  const next = new Float32Array(m * 3);
  for (let it = 0; it < iterations; it++) {
    for (let v = 0; v < m; v++) {
      if (!movable[v] || nbr[v].size === 0) {
        next.set(W.subarray(v * 3, v * 3 + 3), v * 3);
        continue;
      }
      let x = 0, y = 0, z = 0;
      for (const u of nbr[v]) {
        x += W[u * 3];
        y += W[u * 3 + 1];
        z += W[u * 3 + 2];
      }
      const k = 1 / nbr[v].size;
      next[v * 3] = W[v * 3] * 0.5 + x * k * 0.5;
      next[v * 3 + 1] = W[v * 3 + 1] * 0.5 + y * k * 0.5;
      next[v * 3 + 2] = W[v * 3 + 2] * 0.5 + z * k * 0.5;
    }
    W.set(next);
  }
  for (let i = 0; i < n; i++) P.set(W.subarray(weld[i] * 3, weld[i] * 3 + 3), i * 3);
}

/** Load the rider body and dress it. Resolves to null if it can't load (the stand-in rider stays). */
export async function loadRiderSkin(model: RiderModel, spec: RiderModelSpec): Promise<RiderSkin | null> {
  try {
    const gltf = await new GLTFLoader().loadAsync(spec.url);
    const repaint = spec.url.endsWith('/hunter-sage.glb') ? dressHunter(gltf.scene) : null;
    if (spec.kind !== 'parts') {
      const skin = new RiderSkin(model, gltf, spec);
      skin.repaint = repaint;
      return skin;
    }
    // An unrigged parts model: give it a skeleton, and put its own board on the physics board.
    const rig = rigParts(gltf.scene, spec.modelScale ?? 1);
    const bs = 1.56 / rig.boardLength; // board scaled to the physics board's 156 cm
    const deck = rig.boardTop * bs;
    const skin = new RiderSkin(model, { scene: rig.scene }, { ...spec, footDrop: 0.2 - deck - rig.ankleAboveDeck });
    model.board.traverse((o) => ((o as THREE.Mesh).isMesh ? (o.visible = false) : null));
    rig.board.scale.setScalar(bs);
    model.board.add(rig.board);
    return skin;
  } catch (e) {
    console.warn('Rider model failed to load; using the stand-in rider.', e);
    return null;
  }
}
