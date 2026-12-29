import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { KTX2Loader } from 'three/examples/jsm/loaders/KTX2Loader.js';
import { type OutfitId, OUTFITS } from './gear';
import { type RiderModel } from './riderModel';
import { RiderSkin } from './riderSkin';

type Part = THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>;
const names = ['Portrait', 'JacketR7', 'HelmetR7', 'KnitR7', 'AlpineTop', 'AlpineBase', 'Bindings'] as const;
const base = import.meta.env.BASE_URL + 'assets/alpine/';

async function shape(tier: 'lo' | 'hi') {
  const file = await new GLTFLoader().loadAsync(base + 'hunter-' + tier + '.glb');
  const parts = names.map(name => {
    const part = file.scene.getObjectByName(name) as Part;
    if (!part?.geometry.getAttribute('_dye')) throw Error('Missing Alpine part ' + name);
    return part;
  });
  if (!(parts[0] instanceof THREE.SkinnedMesh)) throw Error('Missing Alpine skin');
  const rig = parts[0].skeleton;
  if (rig.bones.length !== 25) throw Error('Incomplete Alpine skeleton');
  const meshes = parts.map(p => p.geometry);
  const original = meshes.map(g => g.getAttribute('color').array.slice());
  return { scene: file.scene, parts, meshes, original };
}

const loaded = new Map<string, Promise<THREE.Texture[]>>();
/** Shared by every rider on the hill (the race test has several). */
const textures = (renderer: THREE.WebGLRenderer, tier: string) => {
  let maps = loaded.get(tier);
  if (!maps) loaded.set(tier, maps = readTextures(renderer, tier));
  return maps;
};
async function readTextures(renderer: THREE.WebGLRenderer, tier: string): Promise<THREE.Texture[]> {
  const js = new URL('../../node_modules/three/examples/jsm/libs/basis/basis_transcoder.js', import.meta.url);
  const wasm = new URL('../../node_modules/three/examples/jsm/libs/basis/basis_transcoder.wasm', import.meta.url);
  const manager = new THREE.LoadingManager();
  manager.setURLModifier(url => url.endsWith('basis_transcoder.js') ? js.href : url.endsWith('basis_transcoder.wasm') ? wasm.href : url);
  const loader = new KTX2Loader(manager).setWorkerLimit(1).detectSupport(renderer);
  try {
    const maps = await Promise.all(['shell', 'surface', 'relief'].map(k => loader.loadAsync(base + k + '-' + tier + '.ktx2')));
    maps[0].colorSpace = THREE.SRGBColorSpace;
    maps[0].anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
    return maps;
  } finally {
    loader.dispose();
  }
}

type Shape = Awaited<ReturnType<typeof shape>>;
// Garment regions are baked into the two LODs, outside the texture UVs.
// Repaint from the immutable neutral swatch so toggling never accumulates errors.
function dye({ meshes, original }: Shape, id: OutfitId) {
  const look = OUTFITS[id];
  const tint = [new THREE.Color(), ...[look.main, look.main, look.pants, look.trim, look.knit]
    .map((hex, i) => new THREE.Color(hex).multiplyScalar([5.8, 6.7, 5, 7, 11][i]))];
  for (const i of [1, 3]) {
    const c = meshes[i].getAttribute('color'), mask = meshes[i].getAttribute('_dye');
    const rgb = original[i];
    for (let j = 0; j < c.count; j++) {
      const t = tint[id === 'sage-day' ? 0 : mask.getX(j)];
      c.setXYZ(j, rgb[3*j]*t.r, rgb[3*j+1]*t.g, rgb[3*j+2]*t.b);
    }
    c.needsUpdate = true;
  }
}

/** One live skeleton. Only geometry changes when a touch player enters the shop. */
export async function loadAlpine(model: RiderModel, renderer: THREE.WebGLRenderer, phone: boolean) {
  const tier = phone ? 'lo' : 'hi';
  const [ride, [map, orm, normalMap]] = await Promise.all([shape(tier), textures(renderer, tier)]);
  const [head, , helmet, knit, deck, baseSheet, hardware] = ride.parts;
  for (const mesh of ride.parts) {
    mesh.material = new THREE.MeshStandardMaterial({
      name: mesh.name, vertexColors: true, map, roughnessMap: orm, metalnessMap: orm, aoMap: orm,
      normalMap, normalScale: new THREE.Vector2(0.68, 0.68), roughness: 1, metalness: 1,
      side: THREE.DoubleSide
    });
    mesh.castShadow = mesh.receiveShadow = true;
  }
  // The original top and base canvases still draw the two unlockable shop prints.
  const prints = model.board.children.slice(0, 2).map(o => (o as Part).material);
  for (const material of prints) {
    // The second UV set spans the board. UV0 indexes R7's packed atlas.
    material.map!.channel = 1;
    material.side = THREE.DoubleSide;
  }
  const alpine = [deck.material, baseSheet.material];
  const gear = [deck, baseSheet, hardware];
  gear.forEach(m => m.removeFromParent());
  const skin = new RiderSkin(model, ride, { url: '', kind: 'clothed', legLength: 0.86, footDrop: 0.043, headFollow: 0.55 });
  for (const m of ride.parts) m.material.side = THREE.DoubleSide;
  head.material.aoMapIntensity = 0.6;
  for (const m of model.board.children) m.visible = false;
  model.board.add(...gear);
  model.onBoard = id => {
    const pair = id === 'ridge-day' ? alpine : prints;
    deck.material = pair[0];
    baseSheet.material = pair[1];
  };

  let active = ride, outfit: OutfitId = 'sage-day', inShop = false;
  let close: Promise<Shape> | undefined;
  function swap(next: Shape) {
    if (next === active) return;
    active = next;
    dye(active, outfit);
    ride.parts.forEach((part, i) => { part.geometry = active.meshes[i]; });
  }
  const grip = gripCorrection(model, ride.parts);
  skin.alpine = {
    grip,
    headwear(kind) {
      helmet.visible = kind === 'helmet';
      knit.visible = !helmet.visible;
    },
    outfit(id) {
      if (id === outfit) return;
      outfit = id;
      dye(active, outfit);
    },
    shop(open) {
      if (!phone) return;
      inShop = open;
      if (!open) return swap(ride);
      close ??= shape('hi');
      close.then(detail => { if (inShop) swap(detail); })
        .catch(e => { close = undefined; console.warn('Keeping compact shop mesh', e); });
    }
  };
  skin.setHeadwear('helmet');
  return skin;
}

// Finger loops are rigid to the hand in the 25-joint rig. Bend just those
// loops against the actual camber, in board space, without changing the wrist.
function gripCorrection(model: RiderModel, parts: Part[]) {
  const shirt = parts[1];
  if (!(shirt instanceof THREE.SkinnedMesh)) throw Error('Missing Alpine jacket skin');
  const { skeleton } = shirt;
  const toBoard = new THREE.Matrix4(), toRest = new THREE.Matrix4(), v = new THREE.Vector3();
  const position = shirt.geometry.getAttribute('position') as THREE.BufferAttribute;
  const deck = parts[4].geometry.getAttribute('position');
  const index = shirt.geometry.getAttribute('skinIndex'), weights = shirt.geometry.getAttribute('skinWeight');
  const camber = new Float32Array(167);
  for (let z = 0; z < camber.length; z++) {
    const at = (z - 83) / 100;
    let lo = -2, hi = 2, low = 0, high = 0;
    for (let j = 0; j < deck.count; j++) {
      const p = deck.getZ(j);
      if (p <= at && p > lo) { lo = p; low = deck.getY(j); }
      if (p >= at && p < hi) { hi = p; high = deck.getY(j); }
    }
    camber[z] = lo < -1 ? high : hi > 1 ? low : THREE.MathUtils.lerp(low, high, (at-lo)/Math.max(hi-lo, 1e-6));
  }
  const hands = ['LeftHand', 'RightHand'].map(name => {
    const joint = skeleton.bones.findIndex(b => b.name.endsWith(name));
    const vertices: number[] = [];
    for (let i = 0; i < index.count; i++) {
      if (index.getX(i) === joint && weights.getX(i) > 0.99999) vertices.push(i);
    }
    // Relax the open fingers around the first knuckle. Keep a separate
    // rest shape so a gripping glove opens progressively into its fit.
    const original = vertices.map(i => new THREE.Vector3().fromBufferAttribute(position, i));
    const loose = original.map((p, j) => {
      const d = Math.max(0, Math.abs(p.x) - 0.754);
      const curl = 0.76 * THREE.MathUtils.smoothstep(d, 0, 0.094);
      const pad = p.clone();
      pad.x -= Math.sign(p.x) * d * (1 - Math.cos(curl)) * 0.52;
      pad.y -= 0.52 * d * Math.sin(curl);
      position.setXYZ(vertices[j], pad.x, pad.y, pad.z);
      return pad;
    });
    return { joint, vertices, original, loose };
  });
  position.needsUpdate = true;
  const done = [false, false];
  const surface = (z: number) => {
    const t = THREE.MathUtils.clamp(z*100+83, 0, 165.9999), j = Math.floor(t);
    return THREE.MathUtils.lerp(camber[j], camber[j+1], t-j);
  };
  return () => {
    for (let i = 0; i < 2; i++) {
      // Follow each wrist through an Indy switch, including its release before landing.
      const weight = THREE.MathUtils.smoothstep(model.contact[i], 0.45, 1);
      const active = weight > 0;
      if (!active && !done[i]) continue;
      const { joint, vertices, original, loose } = hands[i];
      // Both Indy wrists sit farther out than the single-hand grip. Curl
      // R7's rigid fingers in toward the toe edge before fitting the camber.
      const wrist = model.gripPoint[i];
      const pair = THREE.MathUtils.smoothstep(Math.min(model.contact[0], model.contact[1]), 0.45, 1);
      if (active) {
        // The rider's visual parent moves again after posing. Compose from
        // the current root and local board, before the scene traversal.
        toBoard.multiplyMatrices(model.root.matrixWorld, model.board.matrix)
          .invert().multiply(skeleton.bones[joint].matrixWorld)
          .multiply(skeleton.boneInverses[joint]);
        toRest.copy(toBoard).invert();
      }
      for (let j = 0; j < vertices.length; j++) {
        v.copy(active ? original[j] : loose[j]);
        if (active) {
          v.applyMatrix4(toBoard);
          if (pair) {
            const x = v.x - wrist.x, y = v.y - wrist.y;
            const curl = 0.25 * pair * THREE.MathUtils.smoothstep(-y, 0, 0.09);
            const c = Math.cos(curl), s = Math.sin(curl);
            v.x = wrist.x + c * x + s * y;
            v.y = wrist.y + c * y - s * x;
          }
          // Roll the distal pads just over the edge before fitting camber.
          // The coarse Melon glove otherwise straddles the edge between loops.
          if (wrist.x) {
            const pad = THREE.MathUtils.smoothstep(wrist.y - v.y, 0.045, 0.098);
            v.x -= Math.sign(wrist.x) * (wrist.x < 0 ? 0.006 : 0.005 + 0.004 * pair) * pad;
          }
          const height = surface(v.z), gap = v.y - height;
          const tip = Math.abs(v.z) > 0.47;
          const edge = Math.abs(v.x) - 0.140;
          // A soft crease where the four fingers wrap the sidewall.
          const pressure = Math.max(0, 0.013 - gap);
          const press = pressure * (tip ? 1 : 1 - THREE.MathUtils.smoothstep(edge, 0, 0.023));
          if (tip) v.z += Math.sign(v.z) * 0.27 * press;
          else v.x += Math.sign(v.x) * 0.12 * press;
          v.y += press * (1 - 0.013 / Math.sqrt(0.013 ** 2 + pressure ** 2)) + surface(v.z) - height;
          v.applyMatrix4(toRest).lerp(loose[j], 1-weight);
        }
        position.setXYZ(vertices[j], v.x, v.y, v.z);
      }
      done[i] = active;
      position.needsUpdate = true;
    }
  };
}
