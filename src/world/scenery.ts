import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, mulberry32 } from './noise';

const SNOW = new THREE.Color(0xf3f7ff);
const SNOW_SHADE = new THREE.Color(0xc9d9ef);
const ROCK = new THREE.Color(0x5d6b7a);
const ROCK_DARK = new THREE.Color(0x3c4652);

/**
 * Height of the valley walls beside the run, in slope space.
 * d = distance outside the groomed run edge (0 at the edge).
 */
export function wallHeight(d: number, z: number, side: number) {
  if (d <= 0) return 0;
  const n = fbm(d * 0.03 + side * 40, z * 0.02, 4, 11);
  // Gentle lip first, then a steeper climb with lumpy noise.
  const rise = Math.pow(d, 1.25) * 0.2;
  const bumps = (n - 0.5) * Math.min(d, 30) * 0.6;
  return rise + bumps + Math.min(d, 6) * 0.15;
}

/** Valley wall meshes either side of the run (slope space). */
export function createWalls(halfWidth: number, zStart: number, zEnd: number, mat: THREE.Material) {
  const meshes: THREE.Mesh[] = [];
  const reach = 140;
  for (const side of [-1, 1]) {
    const segX = 48, segZ = 90;
    const geo = new THREE.PlaneGeometry(reach, zEnd - zStart, segX, segZ);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i) + reach / 2; // 0 .. reach
      // Bunch vertices towards the run edge where detail matters.
      const d = Math.pow(lx / reach, 1.6) * reach - 1;
      const z = pos.getZ(i) + (zStart + zEnd) / 2;
      const h = wallHeight(d, z, side);
      pos.setXYZ(i, side * (halfWidth + d), h, z);
      // Shade by steepness and height: snow with occasional exposed rock up high.
      const steep = fbm(d * 0.08, z * 0.08, 3, 5);
      const rocky = d > 45 && steep > 0.62;
      c.copy(rocky ? (steep > 0.7 ? ROCK_DARK : ROCK) : SNOW).lerp(SNOW_SHADE, rocky ? 0 : Math.min(1, d / 160));
      colors.set([c.r, c.g, c.b], i * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    if (side < 0) {
      // Mirrored side: flip winding so faces point up.
      const idx = geo.getIndex()!;
      for (let i = 0; i < idx.count; i += 3) {
        const a = idx.getX(i + 1);
        idx.setX(i + 1, idx.getX(i + 2));
        idx.setX(i + 2, a);
      }
    }
    geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    meshes.push(mesh);
  }
  return meshes;
}

/** One snowy pine as a single vertex-coloured geometry (merged for instancing). */
function pineGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const paint = (g: THREE.BufferGeometry, col: THREE.Color) => {
    const n = g.getAttribute('position').count;
    const arr = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) arr.set([col.r, col.g, col.b], i * 3);
    g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
    return g.toNonIndexed();
  };
  const trunk = new THREE.CylinderGeometry(0.2, 0.3, 1.8, 7);
  trunk.translate(0, 0.8, 0);
  parts.push(paint(trunk, new THREE.Color(0x5b3a26)));
  const greens = [0x1b3b2c, 0x1f4532, 0x244e39, 0x2a5a40];
  const tiers = [
    { r: 2.3, h: 2.6, y: 1.1 },
    { r: 1.95, h: 2.4, y: 2.2 },
    { r: 1.55, h: 2.2, y: 3.3 },
    { r: 1.1, h: 2.0, y: 4.3 },
  ];
  tiers.forEach((t, i) => {
    const cone = new THREE.ConeGeometry(t.r, t.h, 11, 2);
    // Droop the branch tips so tiers read as boughs rather than cones.
    const cp = cone.getAttribute('position') as THREE.BufferAttribute;
    for (let v = 0; v < cp.count; v++) {
      const x = cp.getX(v), z = cp.getZ(v), y = cp.getY(v);
      const rr = Math.hypot(x, z) / t.r;
      const ang = Math.atan2(z, x);
      const jag = 1 + Math.sin(ang * 11) * 0.08 * rr;
      cp.setXYZ(v, x * jag, y - rr * rr * 0.35, z * jag);
    }
    cone.translate(0, t.y + t.h / 2, 0);
    parts.push(paint(cone, new THREE.Color(greens[i])));
    // Snow resting on each tier.
    const cap = new THREE.ConeGeometry(t.r * 0.62, t.h * 0.42, 11, 1);
    cap.translate(0, t.y + t.h - t.h * 0.21 + 0.02, 0);
    parts.push(paint(cap, new THREE.Color(0xf4f8ff)));
  });
  const merged = mergeGeometries(parts)!;
  merged.computeVertexNormals();
  // Break up flat colour: needle clumps darker/lighter per vertex.
  const col = merged.getAttribute('color') as THREE.BufferAttribute;
  const rnd = mulberry32(5);
  for (let i = 0; i < col.count; i++) {
    const f = 0.8 + rnd() * 0.35;
    col.setXYZ(i, col.getX(i) * f, col.getY(i) * f, col.getZ(i) * f);
  }
  return merged;
}

/** Instanced forest scattered on the valley walls. */
export function createForest(
  count: number,
  halfWidth: number,
  zStart: number,
  zEnd: number,
  toWorld: (x: number, y: number, z: number) => THREE.Vector3,
) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const mesh = new THREE.InstancedMesh(pineGeometry(), mat, count);
  const tint = new THREE.Color();
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  const rand = mulberry32(21);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  let placed = 0;
  let guard = 0;
  while (placed < count && guard++ < count * 10) {
    const side = rand() < 0.5 ? -1 : 1;
    // Denser near the run, thinning out up the walls.
    const d = 3 + Math.pow(rand(), 1.7) * 90;
    const z = zStart + rand() * (zEnd - zStart);
    // Clump trees using noise so the forest has glades.
    if (fbm(d * 0.05 + side * 9, z * 0.03, 2, 3) < 0.42) continue;
    const p = toWorld(side * (halfWidth + d), wallHeight(d, z, side) - 0.2, z);
    const k = 0.65 + rand() * 0.9;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rand() * Math.PI * 2);
    s.set(k, k * (0.9 + rand() * 0.35), k);
    m.compose(p, q, s);
    mesh.setMatrixAt(placed, m);
    // Slight per-tree colour variation.
    const l = 0.82 + rand() * 0.3;
    mesh.setColorAt(placed++, tint.setRGB(l, l * (0.95 + rand() * 0.1), l));
  }
  mesh.count = placed;
  return mesh;
}

/** Ring of big snow-capped peaks in the distance, hazed by fog for depth. */
export function createPeaks(center: THREE.Vector3, baseY: number) {
  const group = new THREE.Group();
  const rand = mulberry32(99);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const c = new THREE.Color();
  const count = 22;
  for (let i = 0; i < count; i++) {
    const radial = 128, rings = 48;
    const geo = new THREE.ConeGeometry(1, 1, radial, rings, true);
    geo.translate(0, 0.5, 0);
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const seed = i * 13 + 1;
    for (let v = 0; v < pos.count; v++) {
      const x = pos.getX(v), y = pos.getY(v), z = pos.getZ(v);
      const ang = Math.atan2(z, x);
      // Ridges: sharp noise around the cone, stronger low down.
      const ridge = 1 - Math.abs(fbm(Math.cos(ang) * 2.2 + seed, Math.sin(ang) * 2.2 + y * 2.5, 6, seed) * 2 - 1);
      const r = 0.55 + ridge * 0.7;
      const hh = y * (0.9 + fbm(Math.cos(ang) + seed, Math.sin(ang), 2, seed + 3) * 0.25);
      pos.setXYZ(v, x * r, Math.pow(hh, 1.15), z * r);
    }
    geo.computeVertexNormals();
    const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
    const colors = new Float32Array(pos.count * 3);
    for (let v = 0; v < pos.count; v++) {
      const y = pos.getY(v);
      const up = nrm.getY(v);
      const snowLine = 0.35 + fbm(pos.getX(v) * 6, pos.getZ(v) * 6, 2, seed) * 0.25;
      const snow = up > 0.62 || (y > snowLine && up > 0.35);
      c.copy(snow ? SNOW : up > 0.3 ? ROCK : ROCK_DARK);
      if (snow) c.lerp(SNOW_SHADE, 0.5 * (1 - up));
      colors.set([c.r, c.g, c.b], v * 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    const mesh = new THREE.Mesh(geo, mat);
    const ang = (i / count) * Math.PI * 2 + rand() * 0.2;
    const dist = 1500 + rand() * 700;
    const h = 380 + rand() * 520;
    const w = Math.min(h * (1.3 + rand() * 0.6), dist * 0.35);
    mesh.scale.set(w, h, w);
    mesh.position.set(center.x + Math.cos(ang) * dist, baseY - 160, center.z + Math.sin(ang) * dist);
    mesh.rotation.y = rand() * Math.PI * 2;
    group.add(mesh);
  }
  return group;
}

/** Procedural snow textures: colour with groomer corduroy and soft patches, plus a detailed normal map. */
export function makeSnowTextures() {
  const size = 512;
  const rand = mulberry32(3);
  const TAU = Math.PI * 2;
  // Tileable fbm by sampling on a 4D torus (two circles).
  const tile = (u: number, v: number, f: number, oct: number, seed: number) =>
    fbm(Math.cos(u * TAU) * f + Math.sin(v * TAU) * f * 0.7 + seed, Math.sin(u * TAU) * f + Math.cos(v * TAU) * f * 0.7, oct, seed);
  const h = new Float32Array(size * size);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const img = g.createImageData(size, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const u = x / size, v = y / size;
      const broad = tile(u, v, 1.2, 3, 4);
      const fine = tile(u, v, 6, 4, 9);
      const grain = rand();
      // Corduroy: rounded ridges every ~4 cm (u across the run), slightly wavy.
      const wav = Math.sin((u * 48 + fine * 0.6) * TAU);
      const cord = Math.pow(Math.abs(wav), 0.6) * Math.sign(wav);
      h[y * size + x] = cord * 0.35 + fine * 0.9 + broad * 0.6 + grain * 0.08;
      // Colour: brilliant white with faint blue in the grooves and soft patchiness.
      const shade = 0.93 + broad * 0.07 - (1 - (cord * 0.5 + 0.5)) * 0.06 + (grain - 0.5) * 0.03;
      const i = (y * size + x) * 4;
      img.data[i] = Math.min(255, 255 * shade * 0.975);
      img.data[i + 1] = Math.min(255, 255 * shade * 0.988);
      img.data[i + 2] = Math.min(255, 255 * Math.min(1, shade * 1.015));
      img.data[i + 3] = 255;
    }
  g.putImageData(img, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.colorSpace = THREE.SRGBColorSpace;

  const nc = document.createElement('canvas');
  nc.width = nc.height = size;
  const ng = nc.getContext('2d')!;
  const nimg = ng.createImageData(size, size);
  const at = (x: number, y: number) => h[((y + size) % size) * size + ((x + size) % size)];
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * 3.2;
      const dy = (at(x, y + 1) - at(x, y - 1)) * 3.2;
      const len = Math.hypot(dx, dy, 1);
      const i = (y * size + x) * 4;
      nimg.data[i] = ((-dx / len) * 0.5 + 0.5) * 255;
      nimg.data[i + 1] = ((-dy / len) * 0.5 + 0.5) * 255;
      nimg.data[i + 2] = (1 / len) * 255;
      nimg.data[i + 3] = 255;
    }
  ng.putImageData(nimg, 0, 0);
  const normal = new THREE.CanvasTexture(nc);
  for (const t of [map, normal]) {
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.generateMipmaps = true;
  }
  return { map, normal };
}
