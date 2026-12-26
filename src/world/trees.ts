import * as THREE from 'three';
import { mulberry32 } from './noise';
import { TRUNK } from './forestContact';
import { coniferProfile, distantFir } from './coniferProfile';
import { boughSkin } from './surfaces';

type Rand = () => number;
export const SHADOW_LAYER = 1;
/** `tint` shades the bough texture: a cool dark spruce and a warmer, broader fir. */
const KINDS = [{ weight: 6, spread: 2.15, tint: 0xe4eef2 }, { weight: 4, spread: 2.55, tint: 0xf4f4e8 }];

/**
 * A snow-loaded spruce. Up close it is whorls of separate drooping boughs, each
 * a notched frond with its own needles and snow, round a dark core you can see
 * into. At distance, crossed profiles retain the uneven snow silhouette;
 * `shadow` is the plain outline only the sun sees.
 */
export function spruce(seed = 45, far = false, shadow = false, kind = KINDS[0], trunk = true) {
  const rand = mulberry32(seed), height = 10 + rand() * 2;
  if (far && !shadow) return distantFir(kind.spread * 1.34, height);
  const pos: number[] = [], colors: number[] = [], uvs: number[] = [], indices: number[] = [];
  const bark = new THREE.Color(0x5a4234), lit = new THREE.Color(kind.tint);
  const under = lit.clone().multiplyScalar(0.6), core = new THREE.Color(0x263a35);
  // The texture holds two boughs side by side: snow-loaded (0) and half bare (1).
  // `s` runs along a bough, `w` across it from -1 to 1. Plain parts use the white margin.
  const point = (x: number, y: number, z: number, color: THREE.Color, s = -1, w = 0, bough = 0) => {
    colors.push(color.r, color.g, color.b);
    uvs.push(s < 0 ? 0.004 : (bough + 0.5 + w * 0.47) / 2, s < 0 ? 0.004 : 0.03 + s * 0.94);
    return pos.push(x, y, z) / 3 - 1;
  };
  function ring(y: number, r: number, color: THREE.Color, join: boolean, sides: number) {
    for (let i = 0; i < sides; i++) {
      const a = i * 2 * Math.PI / sides;
      const u = point(r * Math.cos(a), y, r * Math.sin(a), color), v = i === sides - 1 ? u - i : u + 1;
      if (join) indices.push(u - sides, u, v, u - sides, v, v - sides);
    }
  }
  if (trunk) {
    ring(TRUNK.bottom, TRUNK.radius, bark, false, TRUNK.sides);
    ring(TRUNK.top, TRUNK.radius, bark, true, TRUNK.sides);
  }
  if (shadow) {
    for (let j = 0; j < 3; j++) {
      const f = j / 3, y = 1.2 + f * (height - 2.8);
      ring(y, kind.spread * (1 - 0.79 * f), bark, false, 5);
      ring(Math.min(y + height * 0.46, height), 0, bark, true, 5);
    }
  } else {
    // Dark core, so the gaps between boughs look into shade and not through the tree.
    ring(1.25, kind.spread * 0.52, core, false, 7);
    ring(height - 0.5, 0, core, true, 7);
    const whorls = 10;
    for (let j = 0; j < whorls; j++) {
      const f = j / (whorls - 1), boughs = Math.round(9 - f * 4);
      const y = 2.65 + (height - 2.95) * Math.pow(f, 0.92), turn = rand() * 6;
      for (let i = 0; i < boughs; i++) {
        const a = turn + (i + (rand() - 0.5) * 0.5) * 2 * Math.PI / boughs, ca = Math.cos(a), sa = Math.sin(a);
        const reach = Math.max(0.3, kind.spread * (1 - 0.94 * f ** 1.4) * (0.86 + rand() * 0.32));
        const wide = reach * 0.52 + 0.12, droop = reach * (0.3 + rand() * 0.21) + 0.12, lift = (rand() - 0.5) * 0.3;
        const bough = rand() < 0.47 ? 0 : 1;
        // `up` is the height above the bough's spine line.
        const at = (s: number, w: number, up: number, color = lit) => {
          const o = s * reach, across = w * wide;
          return point(ca * o - sa * across, y + lift + up - droop * Math.pow(s, 1.5) - Math.abs(w) * wide * 0.35, sa * o + ca * across, color, s, w, bough);
        };
        const s0 = at(0.05, 0, 0.18, under), s1 = at(0.4, 0, wide * 0.33), s2 = at(0.7, 0, wide * 0.26), tip = at(1, 0, 0);
        // Notched edge: twigs reach out, then the outline cuts back in.
        const l1 = at(0.42, -1, 0), l2 = at(0.52, -0.6, 0), l3 = at(0.78, -0.72, 0);
        const r1 = at(0.42, 1, 0), r2 = at(0.52, 0.6, 0), r3 = at(0.78, 0.72, 0);
        indices.push(s0, s1, l1, s0, r1, s1, s1, l2, l1, s1, r1, r2, s1, s2, l2, s1, r2, s2, s2, l3, l2, s2, r2, r3, s2, tip, l3, s2, r3, tip);
        // Shaded underside, seen from the trail below.
        const u0 = at(0.05, 0, -0.11, core), u1 = at(0.42, -1, -0.12, core), u2 = at(0.42, 1, -0.12, core), u3 = at(0.98, 0, -0.19, core);
        indices.push(u0, u1, u3, u0, u3, u2, l3, u3, u1, l3, tip, u3, r3, u2, u3, r3, u3, tip);
      }
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

export function buildConifers(
  count: number,
  place: (rand: Rand) => { p: THREE.Vector3; scale: number } | null,
  seed = 21,
  nearX = 70,
  /** Geometry variants per kind, and length of the near-run batches. Fewer, longer batches = fewer draw calls (phones). */
  opts: { variants?: number; nearStretch?: number; outer?: boolean } = {},
) {
  const treeMat = new THREE.MeshStandardMaterial({ map: boughSkin(), vertexColors: true, roughness: 0.95 });
  treeMat.defines = { ...treeMat.defines, PRINT_FIR: 1 };
  const profile = coniferProfile();
  const group = new THREE.Group() as THREE.Group & { updateLod: (eye: THREE.Vector3) => void; lodDist: number };
  const lods: { mesh: THREE.InstancedMesh; full: THREE.BufferGeometry; far: THREE.BufferGeometry; box: THREE.Box3; close: boolean }[] = [];
  const rand = mulberry32(seed);
  const kinds = opts.outer ? KINDS.slice(0, 1) : KINDS;
  const total = kinds.reduce((a, k) => a + k.weight, 0);
  // Two geometry variants per kind so neighbours don't look cloned.
  const slots = kinds.flatMap((kind, ki) =>
    Array.from({ length: opts.variants ?? 2 }, (_, v) => ({
      kind,
      geo: spruce(1000 + ki * 17 + v * 101, false, false, kind),
      // Far-off trees: a full branching silhouette for twelve triangles.
      far: spruce(1000 + ki * 17 + v * 101, true, false, kind),
      // Shadow stand-in for the near trees: the same boughs without the snow on
      // top (it adds nothing to the shadow) and a lighter trunk.
      shadow: spruce(1000 + ki * 17 + v * 101, true, true, kind),
      cap: Math.ceil((count * kind.weight) / total / (opts.variants ?? 2)) + 2,
      n: 0,
    })),
  );

  // Trees beside the run are full detail and grouped into stretches down the
  // hill, so the renderer (and the sun's shadow pass, which only covers the
  // area round the rider) skips the stretches it can't see. Trees further out
  // use a lighter model and cast no shadow you could ever see. Together this
  // takes well over a million triangles a frame off phones.
  const STRETCH = opts.outer ? 600 : 210;
  const NEAR_STRETCH = opts.nearStretch ?? 120;
  const patches = new Map<string, { m: THREE.Matrix4; c: THREE.Color }[]>();
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let placed = 0;
  let guard = 0;
  while (placed < count && guard++ < count * 12) {
    const spot = place(rand);
    if (!spot) continue;
    // Pick a kind by weight, then one of its two variants with room left.
    let r = rand() * total;
    let ki = 0;
    while (ki < kinds.length - 1 && (r -= kinds[ki].weight) > 0) ki++;
    const V = opts.variants ?? 2;
    const si = ki * V + Math.min(V - 1, rand() < 0.5 ? 0 : 1);
    const slot = slots[si];
    if (slot.n >= slot.cap) continue;
    slot.n++;
    const k = spot.scale * (0.78 + rand() * 0.67);
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    const girth = k * (0.96 + rand() * 0.22);
    s.set(girth, k * (0.91 + rand() * 0.27), girth);
    m.compose(spot.p, q, s);
    const l = 0.85 + rand() * 0.25;
    const c = new THREE.Color(l, l * (0.96 + rand() * 0.08), l * (0.95 + rand() * 0.05));
    const near = !opts.outer && Math.abs(spot.p.x) < nearX;
    // Split the two sides so the empty piste doesn't trigger high detail.
    const column = opts.outer ? Math.floor(spot.p.x / STRETCH) : Math.sign(spot.p.x);
    // The resort clearing splits the central outer tiles. Do not let a
    // box spanning both sides pull hundreds of trees into the full LOD.
    const edge = opts.outer && Math.abs(spot.p.x) < 180 ? 'end' : '';
    const key = opts.outer && Math.hypot(spot.p.x, spot.p.z - 300) > 2000
      ? `${si}:sky:${Math.floor(Math.atan2(spot.p.z - 300, spot.p.x) * 4 / Math.PI)}`
      : `${si}:${near ? 'n' : 'f'}:${column}${edge}:${Math.floor(spot.p.z / (near ? NEAR_STRETCH : STRETCH))}`;
    let list = patches.get(key);
    if (!list) patches.set(key, (list = []));
    list.push({ m: m.clone(), c });
    placed++;
  }
  for (const [key, list] of patches) {
    const [si, band] = key.split(':');
    const slot = slots[Number(si)];
    const near = band === 'n';
    const mesh = new THREE.InstancedMesh(slot.far, profile, list.length);
    mesh.userData.forest = true;
    mesh.userData.trunk = slot.geo;
    mesh.receiveShadow = true;
    list.forEach((t, i) => {
      mesh.setMatrixAt(i, t.m);
      mesh.setColorAt(i, t.c);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    mesh.computeBoundingBox();
    lods.push({ mesh, full: slot.geo, far: slot.far, box: mesh.boundingBox!, close: false });
    if (near) {
      // Near trees cast their shadow through a snow-less stand-in that only the
      // sun's shadow camera sees (layer SHADOW_LAYER), sharing the same instances.
      const caster = new THREE.InstancedMesh(slot.shadow, treeMat, list.length);
      caster.instanceMatrix = mesh.instanceMatrix;
      caster.castShadow = true;
      caster.layers.set(SHADOW_LAYER);
      caster.computeBoundingSphere();
      group.add(caster);
    }
  }
  // Distance detail: a stretch of trees more than lodDist from the camera
  // (measured to its nearest edge) swaps to the lighter model. Near the rider,
  // where you can see the boughs, it's always the full tree.
  group.lodDist = 55;
  group.updateLod = (eye) => {
    for (const l of lods) {
      const close = l.box.distanceToPoint(eye) < group.lodDist + (l.close ? 7 : 0);
      if (close === l.close) continue;
      l.close = close;
      l.mesh.geometry = close ? l.full : l.far;
      l.mesh.material = close ? treeMat : profile;
    }
  };
  return group;
}
