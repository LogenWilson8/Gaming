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

/**
 * Stylized snowboarder built from primitives. Origin is the bottom of the
 * board. The board points along +z (direction of travel); the rider stands
 * sideways on it, chest facing +x, knees bent in an athletic stance.
 *
 * Exposes a few joints so later steps can animate lean, crouch and grabs.
 */
export class RiderModel {
  readonly root = new THREE.Group();
  readonly board = new THREE.Group();
  readonly body = new THREE.Group(); // everything above the bindings
  readonly hips = new THREE.Group();
  readonly torso = new THREE.Group();
  readonly armL = new THREE.Group();
  readonly armR = new THREE.Group();

  constructor(colors: RiderColors = DEFAULT_COLORS) {
    const mat = (c: number, rough = 0.6, metal = 0) =>
      new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });
    const jacket = mat(colors.jacket, 0.55);
    const trim = mat(colors.jacketTrim, 0.5);
    const pants = mat(colors.pants, 0.75);
    const helmet = mat(colors.helmet, 0.25);
    const goggle = new THREE.MeshStandardMaterial({ color: colors.goggles, roughness: 0.1, metalness: 0.6, emissive: colors.goggles, emissiveIntensity: 0.15 });
    const dark = mat(0x1a1f26, 0.7);
    const glove = mat(0x1a1f26, 0.8);

    // ---------------------------------------------------------------- board
    const deck = new THREE.Mesh(roundedBoard(1.56, 0.29, 0.035), mat(colors.boardTop, 0.4));
    deck.position.y = 0.035;
    const base = new THREE.Mesh(roundedBoard(1.56, 0.29, 0.012), mat(colors.boardBase, 0.3, 0.1));
    base.position.y = 0.006;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.004, 1.0), mat(colors.jacket, 0.4));
    stripe.position.set(0, 0.072, 0);
    this.board.add(deck, base, stripe);
    for (const z of [-0.27, 0.27]) {
      const binding = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.1, 0.16), dark);
      binding.position.set(0, 0.11, z);
      const boot = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.13), dark);
      boot.position.set(0.02, 0.19, z);
      this.board.add(binding, boot);
    }
    this.root.add(this.board);

    // ------------------------------------------------------------ legs/hips
    this.body.position.y = 0.26;
    this.root.add(this.body);
    for (const z of [-0.27, 0.27]) {
      // Shin from boot to knee, thigh from knee to hip: knees bent forward (+x).
      const knee = new THREE.Vector3(0.12, 0.42, z * 0.92);
      const hip = new THREE.Vector3(-0.02, 0.8, z * 0.6);
      this.body.add(limb(new THREE.Vector3(0.02, 0, z), knee, 0.075, pants));
      this.body.add(limb(knee, hip, 0.085, pants));
      const kneePad = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), pants);
      kneePad.position.copy(knee);
      this.body.add(kneePad);
    }
    this.hips.position.set(-0.02, 0.8, 0);
    this.body.add(this.hips);

    // --------------------------------------------------------------- torso
    this.torso.rotation.z = -0.12; // slight forward lean towards the toes
    this.hips.add(this.torso);
    const pelvis = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.22, 4, 10), pants);
    pelvis.rotation.x = Math.PI / 2;
    this.hips.add(pelvis);
    const chest = new THREE.Mesh(new THREE.CapsuleGeometry(0.19, 0.32, 6, 12), jacket);
    chest.scale.set(0.85, 1, 1.15);
    chest.position.y = 0.3;
    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.06, 12), trim);
    band.scale.set(0.85, 1, 1.15);
    band.position.y = 0.12;
    const zipper = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.4, 0.03), trim);
    zipper.position.set(0.165, 0.32, 0);
    const hood = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.045, 6, 12), jacket);
    hood.rotation.x = Math.PI / 2;
    hood.position.y = 0.58;
    this.torso.add(chest, band, zipper, hood);

    // ----------------------------------------------------------------- head
    const head = new THREE.Group();
    head.position.y = 0.73;
    head.rotation.y = 0.9; // looking down the hill over the front shoulder
    const lid = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), helmet);
    lid.scale.set(1, 1.05, 1.05);
    const face = new THREE.Mesh(new THREE.SphereGeometry(0.12, 12, 10), mat(0xf2c7a5, 0.8));
    face.position.set(0.035, -0.04, 0);
    const lens = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.12, 4, 8), goggle);
    lens.rotation.x = Math.PI / 2;
    lens.position.set(0.12, 0.0, 0);
    const strap = new THREE.Mesh(new THREE.TorusGeometry(0.142, 0.016, 6, 20), dark);
    strap.rotation.x = Math.PI / 2;
    strap.position.y = 0.0;
    head.add(face, lid, lens, strap);
    this.torso.add(head);

    // ----------------------------------------------------------------- arms
    for (const [arm, side] of [[this.armL, -1], [this.armR, 1]] as const) {
      arm.position.set(0, 0.48, side * 0.2);
      // Arms out for balance, slightly forward.
      const elbow = new THREE.Vector3(0.08, -0.2, side * 0.22);
      const hand = new THREE.Vector3(0.2, -0.38, side * 0.32);
      arm.add(limb(new THREE.Vector3(), elbow, 0.062, jacket));
      arm.add(limb(elbow, hand, 0.055, jacket));
      const cuff = new THREE.Mesh(new THREE.SphereGeometry(0.06, 8, 6), trim);
      cuff.position.copy(hand).lerp(elbow, 0.15);
      const g = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8), glove);
      g.position.copy(hand);
      arm.add(cuff, g);
      this.torso.add(arm);
    }

    this.root.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
  }

  private sway = 0;
  private t = 0;

  /**
   * Pose the body.
   * edge:   -1..1 board edge angle (sign = which edge)
   * crouch: 0..1 how low the rider is
   * tuck:   0..1 tucked for speed
   */
  pose(edge: number, crouch: number, tuck: number, dt: number) {
    this.t += dt;
    // Board rolls up onto its edge; the body angulates less than the board,
    // with hips dropping into the turn and shoulders staying more level.
    this.board.rotation.z = -edge * 0.6;
    this.body.rotation.z = -edge * 0.32;
    this.body.position.x = -edge * 0.1;
    this.body.position.y = 0.26 - crouch * 0.12;
    this.body.scale.y = 1 - crouch * 0.14;
    this.hips.position.x = -0.02 - edge * 0.08;
    this.torso.rotation.z = -0.12 - crouch * 0.3 + edge * 0.18;
    // Upper body counter-rotates slightly against the turn, like a real rider.
    this.torso.rotation.y = edge * 0.22;
    // Tiny idle sway so the rider never looks frozen.
    this.sway += (Math.sin(this.t * 1.7) * 0.03 - this.sway) * 0.1;
    this.torso.rotation.x = this.sway;
    // Arms: out for balance, leading hand reaches into the turn, tucked in when tucking.
    const reach = 1 - tuck;
    this.armL.rotation.set(0.2 * reach + edge * 0.5, 0, -0.3 * tuck + edge * 0.35);
    this.armR.rotation.set(-0.2 * reach + edge * 0.5, 0, -0.3 * tuck + edge * 0.35);
  }

  /**
   * Blend in a grab pose: knees up, one hand reaching to the board.
   * armL is the back (tail-side) arm, armR the front (nose-side) arm.
   */
  setGrab(grab: GrabName | null, amount: number) {
    if (!grab || amount < 0.01) return;
    // Knees up towards the chest.
    this.body.position.y += amount * 0.08;
    this.torso.rotation.z -= amount * 0.35;
    const targets: Record<GrabName, { arm: THREE.Group; x: number; z: number }> = {
      Indy: { arm: this.armL, x: -0.2, z: 1.25 }, // back hand, toe edge
      Melon: { arm: this.armR, x: 0.3, z: -0.9 }, // front hand, heel edge
      'Nose grab': { arm: this.armR, x: -1.0, z: 0.9 }, // front hand, nose
      'Tail grab': { arm: this.armL, x: 1.0, z: 0.9 }, // back hand, tail
      Stalefish: { arm: this.armL, x: 0.1, z: -1.0 }, // back hand, heel edge
    };
    const t = targets[grab];
    t.arm.rotation.x += (t.x - t.arm.rotation.x) * amount;
    t.arm.rotation.z += (t.z - t.arm.rotation.z) * amount;
    // Free arm out for style.
    const free = t.arm === this.armL ? this.armR : this.armL;
    free.rotation.x += ((free === this.armR ? -0.9 : 0.9) - free.rotation.x) * amount * 0.7;
    free.rotation.z += (-0.4 - free.rotation.z) * amount * 0.7;
  }
}

/** Capsule stretched between two points. */
function limb(a: THREE.Vector3, b: THREE.Vector3, r: number, m: THREE.Material) {
  const len = a.distanceTo(b);
  const mesh = new THREE.Mesh(new THREE.CapsuleGeometry(r, Math.max(0.01, len - r), 4, 8), m);
  mesh.position.copy(a).add(b).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  return mesh;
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
  g.rotateX(Math.PI / 2); // shape XY -> XZ plane, extrude downward
  g.translate(0, thick / 2, 0);
  return g;
}
