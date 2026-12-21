import * as THREE from 'three';
import { fbm, mulberry32 } from './noise';
import { buildConifers } from './trees';

const isTouch = matchMedia('(pointer: coarse)').matches;
import { bakeSnowShade } from './terrainShade';

const SNOW = new THREE.Color(0xf8fbff);
const SNOW_SHADE = new THREE.Color(0xb8d2ef);
const ROCK = new THREE.Color(0x596879);
const ROCK_DARK = new THREE.Color(0x354658);

/**
 * Natural side hits along the edges of the run: [side, lip z, distance out
 * from the run edge, height]. Ride up the gentle back and they pop you off
 * the steeper front, toward the fall line.
 */
export const SIDE_HITS: [number, number, number, number][] = [
  [-1, 52, 9, 1.3], [1, 96, 11, 1.5], [-1, 168, 12, 1.7], [1, 244, 10, 1.4],
  [-1, 330, 9, 1.6], [1, 392, 12, 1.8], [-1, 446, 11, 1.5], [1, 506, 9, 1.4],
];

function sideHits(d: number, z: number, side: number) {
  let y = 0;
  for (const [s, lip, dc, hgt] of SIDE_HITS) {
    if (s !== side) continue;
    const u = z - lip;
    if (u < -12 || u > 4) continue;
    const across = Math.exp(-(((d - dc) / 3.2) ** 2));
    // Long ramp up to the lip, then a short roll-off.
    const prof = u < 0 ? THREE.MathUtils.smoothstep(u, -12, 0) ** 1.4 : 1 - THREE.MathUtils.smoothstep(u, 0, 4);
    y += hgt * across * prof;
  }
  return y;
}

/**
 * Height of the mountain beside the run, in slope space.
 * d = distance outside the groomed run edge (0 at the edge).
 *
 * Not a canyon: the run is cut down a mountain face, so the terrain beside
 * it carries on at roughly the run's level. A low snowbank lines the run's
 * edge (with side hits in it), then the face rolls away in spurs and gullies
 * that follow the fall line, slowly rising into the ridges either side.
 */
export function wallHeight(d: number, z: number, side: number) {
  if (d <= 0) return 0;
  const bank = 2.6 * THREE.MathUtils.smoothstep(d, 0, 16) - 1.2 * THREE.MathUtils.smoothstep(d, 16, 40);
  const face = d * 0.09 + Math.max(0, d - 90) * 0.12;
  // Spurs and gullies, stretched down the fall line.
  const spur = (fbm(d * 0.016 + side * 40, z * 0.0045, 3, 11) - 0.47) * Math.min(d, 140) * 0.42;
  // Small wind-blown lumps and pillows.
  const lumps = (fbm(d * 0.07 + side * 9, z * 0.06, 2, 23) - 0.5) * Math.min(d, 30) * 0.22;
  return bank + face + spur + lumps + sideHits(d, z, side);
}

/** Valley wall meshes either side of the run (slope space). */
export function createWalls(halfWidth: number, zStart: number, zEnd: number, mat: THREE.Material) {
  const meshes: THREE.Mesh[] = [];
  const reach = 140;
  for (const side of [-1, 1]) {
    const segX = 64, segZ = 320;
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
      // The first strip overlaps the run by a metre so there's never a gap.
      // Keep that overlap tucked just under the run's snow: if it pokes up
      // even a few centimetres it's a ledge along the run edge that catches
      // the board (it did: up to 6 cm in places).
      const h = d < 0 ? d * 0.08 : wallHeight(d, z, side);
      pos.setXYZ(i, side * (halfWidth + d), h, z);
      // Powder off the groomed run: brilliant white, faintly cooler further out.
      c.copy(SNOW).lerp(SNOW_SHADE, Math.min(1, d / 400));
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
    bakeSnowShade(geo, { cavity: 1.2 });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    meshes.push(mesh);
  }
  return meshes;
}

/** Mixed conifer forest (live, snowy, scraggly and dead) scattered on the valley walls. */
export function createForest(
  count: number,
  halfWidth: number,
  zStart: number,
  zEnd: number,
  toWorld: (x: number, y: number, z: number) => THREE.Vector3,
  park = false,
) {
  return buildConifers(count, (rand) => {
    const side = rand() < 0.5 ? -1 : 1;
    // Denser near the run, thinning out up the walls.
    const d = 3 + Math.pow(rand(), park ? 2.1 : 1.7) * 90;
    const z = zStart + rand() * (zEnd - zStart);
    // Clump trees using noise so the forest has glades.
    if (fbm(d * 0.05 + side * 9, z * 0.03, 2, 3) < 0.42) return null;
    // The chairlift line is cleared of trees.
    if (!park && side > 0 && Math.abs(d - 20) < 7) return null;
    // Keep side hits clear so you can see and ride them.
    for (const [hs, lip, dc] of SIDE_HITS) if (hs === side && Math.abs(z - lip + 4) < 14 && Math.abs(d - dc) < 9) return null;
    return { p: toWorld(side * (halfWidth + d), wallHeight(d, z, side) - 0.25, z), scale: park ? 1.08 : 1 };
  }, 21, halfWidth + (park && isTouch ? 22 : 28), isTouch ? { variants: 1, nearStretch: 160 } : {});
}

/** Ring of big snow-capped peaks in the distance, hazed by fog for depth. */
export function createPeaks(center: THREE.Vector3, baseY: number) {
  const group = new THREE.Group();
  const rand = mulberry32(99);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 });
  const c = new THREE.Color();
  const count = 22;
  for (let i = 0; i < count; i++) {
    const radial = 72, rings = 28; // far away and hazed: more detail never shows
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
export function makeSnowTextures(corduroy = 1) {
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
      // Wind-swept streaks: noise stretched along the fall line (v), so it reads as drifts.
      const streak = fbm(Math.cos(u * TAU) * 1.2 + Math.sin(v * TAU) * 0.25 + 31, Math.sin(u * TAU) * 1.2 + Math.cos(v * TAU) * 0.25, 3, 31);
      // Corduroy: rounded ridges every ~4 cm (u across the run), slightly wavy.
      const wav = Math.sin((u * 48 + fine * 0.6) * TAU);
      const cord = Math.pow(Math.abs(wav), 0.6) * Math.sign(wav);
      h[y * size + x] = cord * 0.35 * corduroy + fine * 0.9 + broad * 0.6 + streak * 0.25 + grain * 0.08;
      // Shallow hollows read darker, drifts and powder a little brighter; not
      // flat white, so the run, the landings and the edges stand apart.
      // fbm is 0..1 around 0.5, so centre it before using it as a dip or a lift.
      const recess = Math.max(0, 0.5 - broad) * 2;
      const shade = 0.94 + (broad - 0.5) * 0.12 + (streak - 0.5) * 0.05 - recess * 0.07 - (1 - (cord * 0.5 + 0.5)) * 0.05 * corduroy + (grain - 0.5) * 0.03;
      const i = (y * size + x) * 4;
      img.data[i] = Math.min(255, 255 * shade * 0.985);
      img.data[i + 1] = Math.min(255, 255 * shade * 0.997);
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
