import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { mulberry32 } from './noise';

/**
 * Conifers built from real branch shapes instead of stacked cones: a tapered
 * trunk with whorls of drooping, alpha-cut needle sprays (painted procedurally
 * into a small atlas), and separate upward-facing snow sprays that are culled
 * from below so the underside of a bough stays green.
 *
 * Kinds: heavy snow, light snow, bare green, scraggly half-brown, dying (a few
 * rust needles left), and dead grey snags.
 */

// Atlas tiles (2x2): 0 green needles, 1 rust/dry needles, 2 bare twigs, 3 snow clumps,
// plus a solid strip along the bottom holding the bark colours (live left, dead right),
// so bark, needles and snow all share one material: one draw call per tree batch.
const TILE = 256;
const STRIP = 32;
const ATLAS_H = TILE * 2 + STRIP;
/** v (texture space, flipped from canvas y) of a canvas row. */
const vOf = (y: number) => 1 - y / ATLAS_H;
const BARK_V = vOf(TILE * 2 + STRIP / 2);

function paintAtlas() {
  const c = document.createElement('canvas');
  c.width = TILE * 2;
  c.height = ATLAS_H;
  const g = c.getContext('2d')!;
  const rnd = mulberry32(77);
  g.clearRect(0, 0, c.width, c.height);
  // Bark strip (opaque): live bark, dead bark.
  g.fillStyle = '#5a4a3e';
  g.fillRect(0, TILE * 2, TILE, STRIP);
  g.fillStyle = '#8a8178';
  g.fillRect(TILE, TILE * 2, TILE, STRIP);

  // A bough lies along x (0 = trunk end, TILE = tip), centred on y.
  const spray = (ox: number, oy: number, opts: { needles: string[]; density: number; twig: string; bare?: boolean }) => {
    const cy = oy + TILE / 2;
    const twig = (x0: number, y0: number, x1: number, y1: number, w: number) => {
      g.strokeStyle = opts.twig;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(x0, y0);
      g.quadraticCurveTo((x0 + x1) / 2, (y0 + y1) / 2 + (rnd() - 0.5) * 8, x1, y1);
      g.stroke();
    };
    // Main stem.
    twig(ox + 2, cy, ox + TILE - 8, cy + (rnd() - 0.5) * 10, 5);
    // Side shoots, alternating, shorter toward the tip (a flattened fir spray).
    const shoots: [number, number, number, number][] = [];
    for (let i = 0; i < 13; i++) {
      const t = 0.08 + i * 0.07;
      const x0 = ox + t * TILE;
      const side = i % 2 ? 1 : -1;
      const len = (1 - t) * TILE * 0.42 + 14;
      const x1 = x0 + len * 0.7;
      const y1 = cy + side * len * (0.55 + rnd() * 0.2) * (1 - t * 0.4);
      twig(x0, cy, x1, y1, 3 - t * 1.5);
      shoots.push([x0, cy, x1, y1]);
    }
    if (opts.bare) {
      // Tiny broken twigs off the shoots.
      for (const [x0, y0, x1, y1] of shoots)
        for (let k = 0; k < 3; k++) {
          const t = 0.3 + rnd() * 0.6;
          const px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t;
          twig(px, py, px + 6 + rnd() * 10, py + (rnd() - 0.5) * 18, 1.4);
        }
      return;
    }
    // Needles: short strokes along every shoot and the stem, angled forward.
    const lines: [number, number, number, number][] = [[ox + 2, cy, ox + TILE - 8, cy], ...shoots];
    for (const [x0, y0, x1, y1] of lines) {
      const len = Math.hypot(x1 - x0, y1 - y0);
      const ang = Math.atan2(y1 - y0, x1 - x0);
      const n = Math.floor(len * opts.density);
      for (let k = 0; k < n; k++) {
        const t = rnd();
        const px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t;
        const a = ang + (rnd() < 0.5 ? 1 : -1) * (0.5 + rnd() * 0.7);
        const l = 7 + rnd() * 9;
        g.strokeStyle = opts.needles[Math.floor(rnd() * opts.needles.length)];
        g.lineWidth = 1.6 + rnd() * 1.2;
        g.beginPath();
        g.moveTo(px, py);
        g.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l);
        g.stroke();
      }
    }
  };
  spray(0, 0, { needles: ['#145039', '#226047', '#387553', '#123f31', '#46865c'], density: 2.6, twig: '#4a3526' });
  spray(TILE, 0, { needles: ['#8a5a2b', '#a46b33', '#6e4a2a', '#b98546', '#5b4a32'], density: 0.9, twig: '#5a4636' });
  spray(0, TILE, { needles: [], density: 0, twig: '#7d7066', bare: true });

  // Snow clumps sitting along a spray: soft white blobs, densest near the stem.
  const ox = TILE, oy = TILE, cy = oy + TILE / 2;
  for (let i = 0; i < 260; i++) {
    const t = Math.pow(rnd(), 0.8);
    const x = ox + 6 + t * (TILE - 20);
    const spread = (1 - t * 0.6) * TILE * 0.34;
    const y = cy + (rnd() - 0.5) * 2 * spread * Math.pow(rnd(), 0.7);
    const r = 5 + rnd() * 10 * (1 - t * 0.5);
    const grad = g.createRadialGradient(x, y - r * 0.3, 0, x, y, r);
    const v = 235 + Math.floor(rnd() * 20);
    grad.addColorStop(0, `rgba(${v},${v + 2 > 255 ? 255 : v + 2},255,1)`);
    grad.addColorStop(0.7, `rgba(${v - 20},${v - 12},${v},1)`);
    grad.addColorStop(1, 'rgba(200,214,236,0)');
    g.fillStyle = grad;
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

type Rand = () => number;

/** Layer for objects only the sun's shadow camera renders (enable it on light.shadow.camera). */
export const SHADOW_LAYER = 1;

/** One drooping bough card, trunk end at the origin, pointing along +x before placement. */
function bough(
  rand: Rand,
  tile: number,
  len: number,
  width: number,
  droop: number,
  at: THREE.Vector3,
  yaw: number,
  pitch: number,
  roll: number,
  lift = 0,
) {
  const segs = 3;
  const g = new THREE.PlaneGeometry(len, width, segs, 1);
  g.rotateX(-Math.PI / 2); // lie flat, facing up
  g.translate(len / 2, lift, 0);
  const p = g.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const t = p.getX(i) / len;
    // Droop toward the tip, and curl the edges down a little.
    const z = p.getZ(i) / (width / 2);
    p.setY(i, p.getY(i) - droop * t * t - Math.abs(z) * width * 0.12);
  }
  // Map into the atlas tile: u along the bough, v across.
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const tu = (tile % 2) * 0.5;
  const v0 = vOf((tile < 2 ? 1 : 2) * TILE), vh = TILE / ATLAS_H; // canvas y is flipped in UV space
  for (let i = 0; i < uv.count; i++) uv.setXY(i, tu + uv.getX(i) * 0.5, v0 + uv.getY(i) * vh);
  const m = new THREE.Matrix4().compose(
    at,
    new THREE.Quaternion().setFromEuler(new THREE.Euler(roll, yaw, pitch, 'YZX')),
    new THREE.Vector3(1, 1, 1),
  );
  g.applyMatrix4(m);
  void rand;
  return g;
}

interface Kind {
  name: string;
  weight: number;
  needleTile: number; // 0 green, 1 rust, 2 bare
  fullness: number; // fraction of boughs kept
  snow: number; // fraction of boughs carrying a snow spray
  rustMix?: number; // chance a bough swaps to rust needles
  dead?: boolean;
}

const KINDS: Kind[] = [
  { name: 'heavy', weight: 0.3, needleTile: 0, fullness: 1, snow: 0.95 },
  { name: 'light', weight: 0.26, needleTile: 0, fullness: 0.95, snow: 0.4 },
  { name: 'green', weight: 0.14, needleTile: 0, fullness: 0.9, snow: 0.05 },
  { name: 'scraggly', weight: 0.12, needleTile: 0, fullness: 0.6, snow: 0.3, rustMix: 0.35 },
  { name: 'dying', weight: 0.08, needleTile: 1, fullness: 0.45, snow: 0.2, rustMix: 0.5, dead: true },
  { name: 'snag', weight: 0.1, needleTile: 2, fullness: 0.4, snow: 0.1, dead: true },
];

/** Build the merged geometry for one tree kind (about 9-12 m tall before instance scale). */
function treeGeometry(kind: Kind, seed: number, whorls = 15, trunkSides = 7, withSnow = true) {
  const rand = mulberry32(seed);
  const H = 10 + rand() * 2;
  const bark: THREE.BufferGeometry[] = [];
  const foliage: THREE.BufferGeometry[] = [];
  const snow: THREE.BufferGeometry[] = [];

  const trunkH = kind.dead && rand() < 0.5 ? H * 0.82 : H; // some snags are snapped off
  const trunk = new THREE.CylinderGeometry(kind.dead ? 0.1 : 0.05, 0.32, trunkH, trunkSides, trunkSides > 5 ? 4 : 1);
  const tp = trunk.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) {
    // A slight lean and wobble so no two trunks are rulers.
    const y = tp.getY(i) + trunkH / 2;
    tp.setX(i, tp.getX(i) + Math.sin(y * 0.6 + seed) * 0.05 + y * 0.01);
  }
  trunk.translate(0, trunkH / 2 - 0.3, 0);
  // Bark samples its solid strip in the atlas.
  const tuv = trunk.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < tuv.count; i++) tuv.setXY(i, kind.dead ? 0.75 : 0.25, BARK_V);
  bark.push(trunk);

  // Whorls from ~1.6 m up to the tip; boughs shorten and lift toward the top.
  for (let w = 0; w < whorls; w++) {
    const t = w / (whorls - 1);
    const y = 1.6 + t * (trunkH - 2.0);
    const n = Math.round(6 - t * 2);
    const off = rand() * Math.PI * 2;
    for (let k = 0; k < n; k++) {
      if (rand() > kind.fullness) continue;
      const yaw = off + (k / n) * Math.PI * 2 + (rand() - 0.5) * 0.5;
      const len = (1 - t) * 3.1 + 0.6 + rand() * 0.6;
      const width = len * (0.64 + rand() * 0.16);
      const droop = (kind.dead ? 0.25 : 0.6 + (1 - t) * 0.5) * len * 0.35;
      const pitch = THREE.MathUtils.degToRad(kind.dead ? -5 + rand() * 25 : 8 - t * 22 + (rand() - 0.5) * 10);
      const roll = (rand() - 0.5) * 0.6;
      const at = new THREE.Vector3(0, y + (rand() - 0.5) * 0.3, 0);
      let tile = kind.needleTile;
      if (kind.rustMix && rand() < kind.rustMix) tile = tile === 0 ? 1 : 2;
      foliage.push(bough(rand, tile, len, width, droop, at, yaw, pitch, roll));
      // Dead kinds: also a few bare stubs low down.
      if (kind.dead && rand() < 0.4) {
        const sy = new THREE.Vector3(0, y - 0.4, 0);
        foliage.push(bough(rand, 2, len * 0.6, width * 0.6, 0.1, sy, yaw + 1.1, pitch, roll));
      }
      // Snow rides on top of upper, outward-reaching boughs, a hair above the needles.
      const snowChance = kind.snow * (0.6 + t * 0.4);
      if (rand() < snowChance && withSnow) {
        snow.push(bough(rand, 3, len * 0.92, width * (kind.snow > 0.6 ? 0.95 : 0.75), droop, at, yaw, pitch, roll, 0.06));
      }
    }
  }
  // Leader at the top for live trees.
  if (!kind.dead) {
    const tip = new THREE.ConeGeometry(0.35, 1.4, 5);
    tip.translate(0, trunkH + 0.2, 0);
    // Give it foliage UVs (centre of the green tile).
    const uv = tip.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.12 + uv.getX(i) * 0.1, vOf(TILE / 2));
    foliage.push(tip.toNonIndexed());
  }

  const prep = (gs: THREE.BufferGeometry[], shade: (p: THREE.Vector3) => number, softNormals: boolean) => {
    const geos = gs.map((g) => (g.index ? g.toNonIndexed() : g));
    const m = mergeGeometries(geos)!;
    const p = m.getAttribute('position') as THREE.BufferAttribute;
    const nrm = m.getAttribute('normal') as THREE.BufferAttribute;
    const col = new Float32Array(p.count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i++) {
      v.fromBufferAttribute(p, i);
      const s = shade(v);
      col.set([s, s, s], i * 3);
      if (softNormals) {
        // Foliage shades like a soft volume: normals point out from the crown's core, biased up.
        const n = new THREE.Vector3(v.x, (v.y - H * 0.45) * 0.35 + 0.8, v.z).normalize();
        nrm.setXYZ(i, n.x, n.y, n.z);
      }
    }
    m.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return m;
  };
  // Inner needles sit in shadow; fake ambient occlusion by distance from the trunk and height.
  const crownAO = (v: THREE.Vector3) => {
    const r = Math.hypot(v.x, v.z);
    return THREE.MathUtils.clamp(0.45 + r * 0.22 + (v.y / H) * 0.25, 0.4, 1.05);
  };
  const parts = [prep(bark, (v) => 0.7 + (v.y / H) * 0.3, false), prep(foliage, crownAO, true)];
  if (snow.length) parts.push(prep(snow, (v) => THREE.MathUtils.clamp(0.8 + Math.hypot(v.x, v.z) * 0.08, 0.8, 1.05), false));
  // Strip to the attributes every part shares, then merge into one draw.
  for (const g of parts) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(k)) g.deleteAttribute(k);
  return mergeGeometries(parts)!;
}

/**
 * Instanced forest of mixed conifers.
 * place(i) returns where tree i goes (or null to skip it) plus its scale.
 */
export function buildConifers(
  count: number,
  place: (rand: Rand) => { p: THREE.Vector3; scale: number } | null,
  seed = 21,
  nearX = 70,
  /** Geometry variants per kind, and length of the near-run batches. Fewer, longer batches = fewer draw calls (phones). */
  opts: { variants?: number; nearStretch?: number } = {},
) {
  const atlas = paintAtlas();
  // One material for bark, needles and snow. Snow sprays only show from above
  // (their undersides would hide the green bough below), so back faces that
  // sample the snow tile are dropped in the shader.
  const treeMat = new THREE.MeshStandardMaterial({
    map: atlas,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    roughness: 0.85,
    vertexColors: true,
  });
  treeMat.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace(
      '#include <alphatest_fragment>',
      `#include <alphatest_fragment>
      if (!gl_FrontFacing && vMapUv.x > 0.5 && vMapUv.y < ${vOf(TILE).toFixed(4)} && vMapUv.y > ${vOf(TILE * 2).toFixed(4)}) discard;`,
    );
  };
  treeMat.customProgramCacheKey = () => 'conifer-snowcull';
  const group = new THREE.Group() as THREE.Group & { updateLod: (eye: THREE.Vector3) => void; lodDist: number };
  const lods: { mesh: THREE.InstancedMesh; full: THREE.BufferGeometry; far: THREE.BufferGeometry; c: THREE.Vector3; r: number }[] = [];
  const rand = mulberry32(seed);
  const total = KINDS.reduce((a, k) => a + k.weight, 0);
  // Two geometry variants per kind so neighbours don't look cloned.
  const slots = KINDS.flatMap((kind, ki) =>
    Array.from({ length: opts.variants ?? 2 }, (_, v) => ({
      kind,
      geo: treeGeometry(kind, 1000 + ki * 17 + v * 101),
      // Far-off trees: same silhouette from half the boughs (a third of the triangles).
      far: treeGeometry(kind, 1000 + ki * 17 + v * 101, 8, 5),
      // Shadow stand-in for the near trees: the same boughs without the snow on
      // top (it adds nothing to the shadow) and a lighter trunk.
      shadow: treeGeometry(kind, 1000 + ki * 17 + v * 101, 15, 5, false),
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
