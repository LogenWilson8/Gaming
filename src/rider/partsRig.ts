import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/**
 * Gives SEND_IT_Rider_v2 (a model built from ~120 separate, unrigged parts)
 * a humanoid skeleton at load time, without changing any of its geometry.
 *
 * - Every part keeps its exact shape. Limb parts are bound rigidly to one
 *   bone (thigh, shin, foot, upper arm, forearm, hand, neck, head); the
 *   sphere "joint" caps the model already has cover the seams.
 * - Torso parts (jacket, hood, collar, pack) are blended smoothly over the
 *   spine bones by height, so the jacket bends instead of cracking.
 * - The board and deck graphic come out as their own group so the game can
 *   put them on its physics board.
 *
 * The bones use Mixamo names, so RiderSkin drives them exactly like any
 * other rigged rider (IK legs and arms, spine, head look).
 *
 * The file is Z-up and faces +Y with the board along X. It is turned to
 * Y-up facing +Z (the glTF / Mixamo convention RiderSkin expects).
 */

type Bone =
  | 'Hips' | 'Spine' | 'Spine1' | 'Spine2' | 'Neck' | 'Head' | 'HeadTop_End'
  | 'LeftUpLeg' | 'LeftLeg' | 'LeftFoot' | 'RightUpLeg' | 'RightLeg' | 'RightFoot'
  | 'LeftArm' | 'LeftForeArm' | 'LeftHand' | 'RightArm' | 'RightForeArm' | 'RightHand';

// Joint centres in the file's own coordinates (Z up, front +Y), read off the
// model's joint caps. Index 0 parts sit at -X, index 1 at +X.
const J = {
  Hips: [0, -0.01, 1.12], Spine: [0, 0.0, 1.28], Spine1: [0, 0.04, 1.44], Spine2: [0, 0.08, 1.6],
  Neck: [0, 0.13, 1.725], Head: [0, 0.155, 1.935], HeadTop_End: [0, 0.13, 2.36],
  UpLeg: [0.19, -0.015, 1.115], Leg: [0.39, 0.19, 0.77], Foot: [0.495, 0.025, 0.59],
  Arm: [0.305, 0.11, 1.68], ForeArm: [0.675, 0.21, 1.495], Hand: [0.92, 0.11, 1.6],
} as const;

/**
 * Real-person proportions (Logen: "less chunky, a bit taller, an actual
 * person"). Applied part by part in file space: lengths along each limb,
 * thickness across it, so every part keeps its own shape and detail.
 */
const SHAPE = {
  head: 0.6, // head + helmet + goggles (were ~27% of body height; a person is ~13%)
  legLen: 1.35, // thigh and shin length
  legR: 0.72, // pants thickness (still baggy)
  armR: 0.68, // sleeve thickness
  torsoX: 0.8, // jacket width
  torsoY: 0.85, // jacket depth
  neckR: 0.75,
  boot: 0.7, // boots and bindings (were ~45 cm long at rider scale)
  hand: 0.66,
  pack: 0.62, // backpack depth (it stuck out like a shell)
};
const SOLE_Z = 0.21;
const SPINE_Y = 0.05; // the spine line, front-back (file y)
type V3 = THREE.Vector3;
const v3 = (p: readonly number[], mx = 1) => new THREE.Vector3(p[0] * mx, p[1], p[2]);
/** Where every joint goes after the reshape (file space). mx = -1 for the index-0 side. */
function newJoints(mx: number) {
  const rise = (J.UpLeg[2] - J.Foot[2]) * (SHAPE.legLen - 1);
  const torso = (p: V3) => new THREE.Vector3(p.x * SHAPE.torsoX, SPINE_Y + (p.y - SPINE_Y) * SHAPE.torsoY, p.z + rise);
  const hip = torso(v3(J.UpLeg, mx));
  const knee = hip.clone().addScaledVector(v3(J.Leg, mx).sub(v3(J.UpLeg, mx)), SHAPE.legLen);
  const ankle = knee.clone().addScaledVector(v3(J.Foot, mx).sub(v3(J.Leg, mx)), SHAPE.legLen);
  const sh = torso(v3(J.Arm, mx));
  const el = sh.clone().add(v3(J.ForeArm, mx).sub(v3(J.Arm, mx)));
  const wr = el.clone().add(v3(J.Hand, mx).sub(v3(J.ForeArm, mx)));
  return { rise, torso, hip, knee, ankle, sh, el, wr };
}
/** Scale along a segment (from a to b) by `len` and across it by `rad`, then move it to start at `to`. */
function segMap(a: V3, b: V3, to: V3, len: number, rad: number) {
  const u = b.clone().sub(a).normalize();
  return (p: V3) => {
    const d = p.clone().sub(a);
    const along = d.dot(u);
    const perp = d.addScaledVector(u, -along);
    return to.clone().addScaledVector(u, along * len).addScaledVector(perp, rad);
  };
}
/** Reshape one part's geometry (file space) to real proportions. */
function reshape(g: THREE.BufferGeometry, name: string, bone: string) {
  const mx = name.match(/_(\d)(?:_|$)/)?.[1] === '0' ? -1 : 1;
  const N = newJoints(mx);
  let map: (p: V3) => V3;
  let round = 1; // joint caps stay round: moved with their limb, scaled evenly
  if (bone.endsWith('UpLeg')) map = segMap(v3(J.UpLeg, mx), v3(J.Leg, mx), N.hip, SHAPE.legLen, (round = SHAPE.legR));
  else if (bone.endsWith('Leg')) map = segMap(v3(J.Leg, mx), v3(J.Foot, mx), N.knee, SHAPE.legLen, (round = SHAPE.legR));
  else if (bone.endsWith('Foot')) {
    const o = new THREE.Vector3(J.Foot[0] * mx, J.Foot[1], SOLE_Z), to = new THREE.Vector3(N.ankle.x, N.ankle.y, SOLE_Z);
    map = (p) => to.clone().addScaledVector(p.clone().sub(o), SHAPE.boot);
  } else if (bone.endsWith('ForeArm')) map = segMap(v3(J.ForeArm, mx), v3(J.Hand, mx), N.el, 1, (round = SHAPE.armR));
  else if (bone.endsWith('Arm')) map = segMap(v3(J.Arm, mx), v3(J.ForeArm, mx), N.sh, 1, (round = SHAPE.armR));
  else if (bone.endsWith('Hand')) map = (p) => N.wr.clone().addScaledVector(p.clone().sub(v3(J.Hand, mx)), SHAPE.hand);
  else if (bone === 'Head') {
    const to = N.torso(v3(J.Head));
    map = (p) => to.clone().addScaledVector(p.clone().sub(v3(J.Head)), SHAPE.head);
  } else if (bone === 'Neck') {
    const t = N.torso(v3(J.Neck));
    map = (p) => new THREE.Vector3(p.x * SHAPE.neckR, t.y + (p.y - J.Neck[1]) * SHAPE.neckR, p.z + N.rise);
  } else if (/^Rider_pack|^Pack_front/.test(name)) {
    // A slimmer pack: flatter against the back and a bit smaller.
    map = (p) => N.torso(new THREE.Vector3(p.x * 0.85, -0.14 + (p.y + 0.14) * SHAPE.pack, 1.46 + (p.z - 1.46) * 0.88));
  } else if (name === 'Hood_back') {
    // Hood down and lying flat on the back, not a dome.
    map = (p) => N.torso(new THREE.Vector3(p.x * 0.85, -0.04 + (p.y + 0.04) * 0.6, 1.72 + (p.z - 1.72) * 0.85));
  } else map = N.torso;
  const P = g.attributes.position as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  if (/joint|knee_volume|Knee_panel|elbow|cuff/i.test(name) && round !== 1) {
    g.computeBoundingBox();
    const c = g.boundingBox!.getCenter(new THREE.Vector3());
    const to = map(c);
    for (let i = 0; i < P.count; i++) {
      p.fromBufferAttribute(P, i).sub(c).multiplyScalar(round).add(to);
      P.setXYZ(i, p.x, p.y, p.z);
    }
  } else
    for (let i = 0; i < P.count; i++) {
      const q = map(p.fromBufferAttribute(P, i));
      P.setXYZ(i, q.x, q.y, q.z);
    }
  g.computeVertexNormals();
}

/** Face detail the file doesn't have: an oval head shape, nose, lips and chin. */
function faceDetail(face: THREE.Mesh): THREE.Mesh[] {
  // Oval, not a ball: narrower and a touch longer, jaw tucked.
  face.geometry.computeBoundingBox();
  const c = face.geometry.boundingBox!.getCenter(new THREE.Vector3());
  const P = face.geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < P.count; i++) {
    const x = P.getX(i) - c.x, y = P.getY(i) - c.y, z = P.getZ(i) - c.z;
    const jaw = z < 0 ? 1 - Math.min(1, -z / 0.19) * 0.22 : 1; // narrower toward the chin
    P.setXYZ(i, c.x + x * 0.86 * jaw, c.y + y * (0.95 + 0.05 * jaw), c.z + z * 1.1);
  }
  face.geometry.computeVertexNormals();
  const skin = face.material as THREE.MeshStandardMaterial;
  const lip = skin.clone();
  lip.color.multiplyScalar(0.72);
  lip.color.r = Math.min(1, lip.color.r * 1.12);
  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.034, 14, 10), skin);
  nose.scale.set(0.8, 1, 1.35);
  nose.position.set(0, c.y + 0.175, 1.955);
  nose.rotation.x = -0.35;
  const tip = new THREE.Mesh(new THREE.SphereGeometry(0.026, 12, 8), skin);
  tip.position.set(0, c.y + 0.2, 1.93);
  const mouth = new THREE.Mesh(new THREE.CapsuleGeometry(0.012, 0.07, 4, 10), lip);
  mouth.rotation.z = Math.PI / 2;
  mouth.scale.set(1, 1, 0.6);
  mouth.position.set(0, c.y + 0.155, 1.875);
  const chin = new THREE.Mesh(new THREE.SphereGeometry(0.06, 14, 10), skin);
  chin.scale.set(1.15, 0.7, 0.75);
  chin.position.set(0, c.y + 0.11, 1.82);
  for (const m of [nose, tip, mouth, chin]) m.name = 'Face_detail';
  return [nose, tip, mouth, chin];
}

const PARENT: Record<Bone, Bone | null> = {
  Hips: null, Spine: 'Hips', Spine1: 'Spine', Spine2: 'Spine1', Neck: 'Spine2', Head: 'Neck', HeadTop_End: 'Head',
  LeftUpLeg: 'Hips', LeftLeg: 'LeftUpLeg', LeftFoot: 'LeftLeg', RightUpLeg: 'Hips', RightLeg: 'RightUpLeg', RightFoot: 'RightLeg',
  LeftArm: 'Spine2', LeftForeArm: 'LeftArm', LeftHand: 'LeftForeArm', RightArm: 'Spine2', RightForeArm: 'RightArm', RightHand: 'RightForeArm',
};
const SPINE: Bone[] = ['Hips', 'Spine', 'Spine1', 'Spine2'];

/** Which bone a part follows. 'torso' = blended over the spine; 'board' = the board group. */
function boneFor(name: string): Bone | 'torso' | 'board' {
  if (/^01_Snowboard|^Deck_/.test(name)) return 'board';
  // File index 0 is at -X, which becomes +X (the body's left) after the turn.
  const m = name.match(/_(\d)(?:_|$)/);
  const side = m ? (m[1] === '0' ? 'Left' : 'Right') : '';
  if (/^(Binding|Boot)_/.test(name)) return `${side}Foot` as Bone;
  if (/^Pant_thigh_\d_jointB|^Pant_knee_volume|^Knee_panel|^Pant_shin|^Pant_cuff/.test(name)) return `${side}Leg` as Bone;
  if (/^Pant_thigh|^Cargo_/.test(name)) return `${side}UpLeg` as Bone;
  if (/^Jacket_upper_sleeve_\d_jointB|^Jacket_elbow|^Jacket_forearm|^Forearm_seam|^Glove_cuff/.test(name)) return `${side}ForeArm` as Bone;
  if (/^Jacket_upper_sleeve|^Sleeve_patch/.test(name)) return `${side}Arm` as Bone;
  if (/^Gauntlet_glove|^Glove_knuckle/.test(name)) return `${side}Hand` as Bone;
  if (/^Neck_/.test(name)) return 'Neck';
  if (/^Face|^Helmet|^Goggle/.test(name)) return 'Head';
  return 'torso'; // jacket body, hem, zipper, pockets, hood, collar, pack and straps
}

export interface PartsRig {
  /** Skinned body with a Mixamo-named skeleton, Y-up, facing +Z, in metres. */
  scene: THREE.Group;
  /** The model's own board, Y-up, along Z, base at y = 0, centred, unscaled (file units). */
  board: THREE.Group;
  /** Board length in file units (for scaling it to the physics board). */
  boardLength: number;
  /** Height of the board's top deck above its base, in file units. */
  boardTop: number;
  /** Ankle joint height above the board top, in metres (after `scale`). */
  ankleAboveDeck: number;
}

export function rigParts(src: THREE.Object3D, scale: number): PartsRig {
  src.updateMatrixWorld(true);
  // File (x, y, z) -> (-x, z, y): Z-up / front +Y  ->  Y-up / front +Z.
  const turn = new THREE.Matrix4().set(-1, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 0, 0, 0, 1);
  const toBody = new THREE.Matrix4().makeScale(scale, scale, scale).multiply(turn);

  // ------------------------------------------------------------ skeleton
  const pos = new Map<Bone, THREE.Vector3>();
  const T = newJoints(1).torso;
  const vc = (p: V3) => p.clone().applyMatrix4(toBody);
  for (const n of ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck'] as const) pos.set(n, vc(T(v3(J[n]))));
  const headTo = T(v3(J.Head));
  pos.set('Head', vc(headTo));
  pos.set('HeadTop_End', vc(headTo.clone().addScaledVector(v3(J.HeadTop_End).sub(v3(J.Head)), SHAPE.head)));
  for (const [side, mirror] of [['Left', -1], ['Right', 1]] as const) {
    const N = newJoints(mirror);
    const at = { UpLeg: N.hip, Leg: N.knee, Foot: N.ankle, Arm: N.sh, ForeArm: N.el, Hand: N.wr };
    for (const n of ['UpLeg', 'Leg', 'Foot', 'Arm', 'ForeArm', 'Hand'] as const) pos.set(`${side}${n}` as Bone, vc(at[n]));
  }
  const bones = new Map<Bone, THREE.Bone>();
  const order = Object.keys(PARENT) as Bone[];
  for (const n of order) {
    const b = new THREE.Bone();
    b.name = n;
    bones.set(n, b);
  }
  for (const n of order) {
    const b = bones.get(n)!, p = PARENT[n];
    if (p) {
      bones.get(p)!.add(b);
      b.position.copy(pos.get(n)!).sub(pos.get(p)!);
    } else b.position.copy(pos.get(n)!);
  }
  const scene = new THREE.Group();
  scene.name = 'SEND_IT_Rider_v2';
  scene.add(bones.get('Hips')!);
  scene.updateMatrixWorld(true);
  const boneList = order.map((n) => bones.get(n)!);
  const index = new Map(order.map((n, i) => [n, i]));
  const skeleton = new THREE.Skeleton(boneList);

  // ------------------------------------------------------------ parts
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const board = new THREE.Group();
  board.name = 'SEND_IT_Rider_v2_board';
  const boardTurn = new THREE.Matrix4().set(0, 1, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0, 0, 0, 0, 1); // file x->z, y->x, z->y
  let boardMinY = Infinity, boardLen = 0, deckTop = 0;
  const spineY = SPINE.map((n) => pos.get(n)!.y);
  const meshes: THREE.Mesh[] = [];
  src.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  const face = meshes.find((m) => m.name === 'Face');
  if (face) {
    face.geometry = face.geometry.clone().applyMatrix4(face.matrixWorld);
    face.matrixWorld.identity();
    for (const d of faceDetail(face)) {
      d.updateMatrixWorld(true);
      meshes.push(d);
    }
  }
  for (const mesh of meshes) {
    const target = boneFor(mesh.name);
    let g = mesh.geometry.clone();
    for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
    if (!g.attributes.normal) g.computeVertexNormals();
    if (!g.index) {
      const ix: number[] = [];
      for (let i = 0; i < g.attributes.position.count; i++) ix.push(i);
      g.setIndex(ix);
    }
    if (target === 'board') {
      g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(boardTurn, mesh.matrixWorld));
      g.computeBoundingBox();
      const bb = g.boundingBox!;
      if (mesh.name.startsWith('01_')) {
        boardMinY = bb.min.y;
        boardLen = bb.max.z - bb.min.z;
      } else deckTop = Math.max(deckTop, bb.min.y);
      const m = new THREE.Mesh(g, mesh.material);
      m.castShadow = true;
      board.add(m);
      continue;
    }
    g.applyMatrix4(mesh.matrixWorld);
    reshape(g, mesh.name, target);
    g.applyMatrix4(toBody);
    const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    const P = g.attributes.position;
    for (let i = 0; i < n; i++) {
      if (target !== 'torso') {
        si[i * 4] = index.get(target)!;
        sw[i * 4] = 1;
        continue;
      }
      // Torso: blend between the two spine joints this vertex sits between.
      const y = P.getY(i);
      let k = 0;
      while (k < spineY.length - 1 && y > spineY[k + 1]) k++;
      const a = SPINE[k], b = SPINE[Math.min(k + 1, SPINE.length - 1)];
      const t = a === b ? 0 : THREE.MathUtils.clamp((y - spineY[k]) / (spineY[k + 1] - spineY[k]), 0, 1);
      si[i * 4] = index.get(a)!;
      si[i * 4 + 1] = index.get(b)!;
      sw[i * 4] = 1 - t;
      sw[i * 4 + 1] = t;
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    const mat = mesh.material as THREE.Material;
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat)!.push(g);
  }
  // One skinned mesh per material keeps draw calls low on phones.
  for (const [mat, list] of byMat) {
    const g = mergeGeometries(list, false);
    if (!g) continue;
    const m = new THREE.SkinnedMesh(g, mat);
    scene.add(m);
  }
  scene.updateMatrixWorld(true);
  scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) (o as THREE.SkinnedMesh).bind(skeleton);
  });

  // Board base to y = 0, centred.
  board.children.forEach((c) => (c as THREE.Mesh).geometry.translate(0, -boardMinY, 0));
  // Binding base underside = deck top; bindings shrink toward the boot sole.
  const soleY = new THREE.Vector3(0, 0, SOLE_Z + (0.16 - SOLE_Z) * SHAPE.boot).applyMatrix4(toBody).y;
  return {
    scene,
    board,
    boardLength: boardLen,
    boardTop: deckTop - boardMinY,
    ankleAboveDeck: pos.get('LeftFoot')!.y - soleY,
  };
}
