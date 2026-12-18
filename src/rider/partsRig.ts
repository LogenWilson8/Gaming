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
  const conv = (p: readonly number[], mirror = 1) => new THREE.Vector3(p[0] * mirror, p[1], p[2]).applyMatrix4(toBody);

  // ------------------------------------------------------------ skeleton
  const pos = new Map<Bone, THREE.Vector3>();
  for (const n of ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'HeadTop_End'] as const) pos.set(n, conv(J[n]));
  for (const [side, mirror] of [['Left', -1], ['Right', 1]] as const)
    for (const n of ['UpLeg', 'Leg', 'Foot', 'Arm', 'ForeArm', 'Hand'] as const) pos.set(`${side}${n}` as Bone, conv(J[n], mirror));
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
    g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toBody, mesh.matrixWorld));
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
  const soleY = new THREE.Vector3(0, 0, 0.16).applyMatrix4(toBody).y; // binding base underside = deck top
  return {
    scene,
    board,
    boardLength: boardLen,
    boardTop: deckTop - boardMinY,
    ankleAboveDeck: pos.get('LeftFoot')!.y - soleY,
  };
}
