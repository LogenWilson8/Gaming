import * as THREE from 'three';
import { mulberry32 } from './noise';

type Rand = () => number;
export const SHADOW_LAYER = 1;
const KINDS = [{ weight: 6, spread: 2.15, tint: 0x284049 }, { weight: 4, spread: 2.55, tint: 0x35535c }];

// Shared indexed rings form overlapping skirts. The outer snow lip hangs
// lower at branch tips, with a dark underside visible from the trail.
export function spruce(seed = 45, far = false, shadow = false, kind = KINDS[0], trunk = true) {
  const rand = mulberry32(seed), height = 10 + rand() * 2;
  const sides = far || shadow ? 5 : 24, tiers = far || shadow ? 3 : 6;
  const pos: number[] = [], colors: number[] = [], indices: number[] = [];
  const bark = new THREE.Color(0x523f3a), fir = new THREE.Color(kind.tint), snow = new THREE.Color(0xe8ebf5);
  function ring(y: number, r: number, color: THREE.Color, join: boolean, phase = 0, relief = 0) {
    const base = pos.length / 3;
    for (let i = 0; i < sides; i++) {
      const a = i * 2 * Math.PI / sides;
      const tip = relief * (Math.cos(6 * a + phase) + 0.4 * Math.sin(3 * a + phase));
      pos.push(r * (1 + tip) * Math.cos(a), y - tip * 1.4, r * (1 + tip) * Math.sin(a));
      colors.push(color.r, color.g, color.b);
      const u = base + i, v = base + (i + 1) % sides;
      if (join) indices.push(u - sides, u, v, u - sides, v, v - sides);
    }
  }
  if (trunk) {
    ring(-0.45, 0.24, bark, false);
    ring(3, 0.17, bark, true);
  }
  for (let j = 0; j < tiers; j++) {
    const f = j / tiers, y = 1.55 + f * (height - 2.8), phase = rand() * 6;
    const r = kind.spread * (1 - 0.79 * f) * (0.95 + rand() * 0.1);
    const h = Math.min(height - y, (height - 2.8) / tiers + 1.65);
    if (far || shadow) {
      ring(y, r, fir, false);
      ring(y + h * 0.22, r * 0.87, shadow ? fir : snow, true);
      ring(y + h, 0, snow, true);
      continue;
    }
    ring(y + 0.6, 0, fir, false);
    ring(y, r, fir, true, phase, 0.14);
    ring(y + 0.23, r * 0.95, fir, true, phase, 0.14);
    ring(y + 0.22, r * 0.96, snow, false, phase, 0.14);
    ring(y + 0.47, r, snow, true, phase, 0.14);
    ring(y + 0.78, r * 0.88, snow, true, phase, 0.13);
    ring(y + h * 0.72, r * 0.42, snow, true, phase, 0.05);
    ring(y + h, 0, snow, true);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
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
  opts: { variants?: number; nearStretch?: number } = {},
) {
  const treeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const group = new THREE.Group() as THREE.Group & { updateLod: (eye: THREE.Vector3) => void; lodDist: number };
  const lods: { mesh: THREE.InstancedMesh; full: THREE.BufferGeometry; far: THREE.BufferGeometry; c: THREE.Vector3; r: number }[] = [];
  const rand = mulberry32(seed);
  const total = KINDS.reduce((a, k) => a + k.weight, 0);
  // Two geometry variants per kind so neighbours don't look cloned.
  const slots = KINDS.flatMap((kind, ki) =>
    Array.from({ length: opts.variants ?? 2 }, (_, v) => ({
      kind,
      geo: spruce(1000 + ki * 17 + v * 101, false, false, kind),
      // Far-off trees: same silhouette from half the boughs (a third of the triangles).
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
  const STRETCH = 320;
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
    while (ki < KINDS.length - 1 && (r -= KINDS[ki].weight) > 0) ki++;
    const V = opts.variants ?? 2;
    const si = ki * V + Math.min(V - 1, rand() < 0.5 ? 0 : 1);
    const slot = slots[si];
    if (slot.n >= slot.cap) continue;
    slot.n++;
    const k = spot.scale * (0.55 + rand() * 0.75);
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    s.set(k * (0.85 + rand() * 0.3), k * (0.85 + rand() * 0.35), k * (0.85 + rand() * 0.3));
    m.compose(spot.p, q, s);
    const l = 0.85 + rand() * 0.25;
    const c = new THREE.Color(l, l * (0.96 + rand() * 0.08), l * (0.95 + rand() * 0.05));
    const near = Math.abs(spot.p.x) < nearX;
    const key = `${si}:${near ? 'n' : 'f'}:${Math.floor(spot.p.z / (near ? NEAR_STRETCH : STRETCH))}`;
    let list = patches.get(key);
    if (!list) patches.set(key, (list = []));
    list.push({ m: m.clone(), c });
    placed++;
  }
  for (const [key, list] of patches) {
    const [si, band] = key.split(':');
    const slot = slots[Number(si)];
    const near = band === 'n';
    const mesh = new THREE.InstancedMesh(near ? slot.geo : slot.far, treeMat, list.length);
    mesh.receiveShadow = true;
    list.forEach((t, i) => {
      mesh.setMatrixAt(i, t.m);
      mesh.setColorAt(i, t.c);
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
    if (near) {
      const sph = mesh.boundingSphere!;
      lods.push({ mesh, full: slot.geo, far: slot.far, c: sph.center.clone(), r: sph.radius });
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
      const want = eye.distanceTo(l.c) - l.r > group.lodDist ? l.far : l.full;
      if (l.mesh.geometry !== want) l.mesh.geometry = want;
    }
  };
  return group;
}
