import * as THREE from 'three';
import { scenicHeight } from './cirque';
import { SKY } from './sky';
import { fbm, valueNoise, mulberry32 } from './noise';
import { wallHeight } from './scenery';
import { bakeSnowShade } from './terrainShade';
import { addMountainRelief } from './surfaces';

/**
 * The mountain around the run, out to the horizon (~12 km): one big
 * heightfield in world space.
 *
 *  - Close in, it continues the run's own valley walls (same formula), so the
 *    near terrain flows into the far terrain with no edge. Inside the run's
 *    footprint it sits just under the detailed meshes and never shows.
 *  - Behind the start it climbs to the summit the run drops off; below the
 *    finish it settles into a broad valley floor where the resort sits.
 *  - Further out, ridged noise builds real mountain ranges: sharp ridgelines,
 *    cols, rock bands on the steep faces and snowfields on the gentle ones.
 *
 * World layout (metres): the run starts at Z = 0, Y = 0 and drops at 14° to
 * Z ≈ 592, Y ≈ -148. +X is across the hill.
 */

const A = THREE.MathUtils.degToRad(14);
const TAN = Math.tan(A), COS = Math.cos(A);
/** Run half width; walls start here. */
const HALF = 40;
/** Walls are detailed meshes out to this far from the run edge. */
const WALL_REACH = 140;
/** Wall meshes cover local z in this range. */
const WALL_Z0 = -70, WALL_Z1 = 640;
export const VALLEY_Y = -150;
export const WORLD_RADIUS = 12000;

/** Height of the run's centre line (the fall line), extended up to the summit and out along the valley. */
function spine(Z: number) {
  if (Z <= 0) {
    // Above the start the face carries on at the run's pitch past the top of
    // the walls, then steepens up to a summit ridge ~1.5 km back.
    const u = Math.max(0, -68 - Z);
    return -Z * TAN + u * 0.2 + Math.min(u, 600) * 0.12;
  }
  const plane = -Z * TAN;
  // Ease from the slope into the flat valley floor below the runout.
  const k = THREE.MathUtils.smoothstep(Z, 560, 700);
  return THREE.MathUtils.lerp(plane, VALLEY_Y + 2.4, k);
}

function ridged(x: number, z: number, oct: number, seed: number) {
  let sum = 0, amp = 0.5, freq = 1, w = 1, norm = 0;
  for (let i = 0; i < oct; i++) {
    let n = 1 - Math.abs(valueNoise(x * freq, z * freq, seed + i * 31) * 2 - 1);
    n *= n;
    n *= w;
    w = THREE.MathUtils.clamp(n * 1.8, 0, 1);
    sum += n * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2.03;
  }
  return sum / norm;
}

/** The big ranges: 0 near the run, building to full alpine relief a few km out. */
function ranges(X: number, Z: number) {
  // Domain warp bends the ridgelines so they don't run in straight lines.
  const wx = (fbm(X * 0.00035 + 4, Z * 0.00035, 3, 7) - 0.5) * 1600;
  const wz = (fbm(X * 0.00035, Z * 0.00035 + 9, 3, 8) - 0.5) * 1600;
  const x = X + wx, z = Z + wz;
  const r = ridged(x * 0.00042, z * 0.00042, 7, 5);
  const broad = fbm(x * 0.00012 + 2, z * 0.00012, 3, 3);
  // Keep the valley ahead open: relief grows away from the valley axis and
  // with distance; the summit massif behind the start gets its own height.
  const rr = Math.hypot(X, Z - 300);
  const side = THREE.MathUtils.smoothstep(Math.abs(X), 220, 1500);
  const far = THREE.MathUtils.smoothstep(rr, 900, 4200);
  const behind = THREE.MathUtils.smoothstep(-Z, 250, 1800);
  const grow = Math.max(side * (0.35 + 0.65 * far), far, behind * 0.55);
  // The horizon ranges sink a little near the world edge so they fade into haze, not a wall.
  const edge = 1 - THREE.MathUtils.smoothstep(rr, 9000, WORLD_RADIUS) * 0.6;
  return grow * edge * (Math.pow(r, 1.35) * 1900 + broad * 650 - 120);
}

/** Beyond this far from the middle of the run nothing is solid, so the skyline is free to be drawn for looks. */
const SKYLINE = 1750;
/** The peaks of the skyline: bearing from straight downhill (degrees, + is right of +Z toward +X), distance, height over the valley and foot radius (m). */
const PEAKS: [number, number, number, number][] = [
  [-52, 3900, 1500, 1700], [-27, 3300, 1080, 1300], [-13, 6400, 2350, 2500], [4, 4300, 1500, 1500], [13, 8200, 2900, 3000],
  [27, 5200, 2050, 1900], [44, 3500, 1350, 1500], [66, 5600, 2100, 2300], [96, 4200, 1600, 1900], [-84, 5200, 2000, 2300],
  [132, 4600, 1900, 2000], [170, 5400, 2300, 2500], [-128, 4400, 1800, 2000],
];
const SUMMITS = PEAKS.map(([deg, dist, height, foot], i) => {
  const a = THREE.MathUtils.degToRad(deg);
  return { x: Math.sin(a) * dist, z: 300 + Math.cos(a) * dist, height, foot, turn: i * 1.7 };
});

/** Pyramid summits with sharp arêtes and hanging bowls between them; lifts the far ranges, never lowers them. */
function skyline(X: number, Z: number, y: number) {
  const rr = Math.hypot(X, Z - 300);
  if (rr <= SKYLINE) return y;
  // Bends the arms so no two faces match; crags break up the edges.
  const bend = (fbm(X * 0.0011, Z * 0.0011, 3, 71) - 0.5) * 2.4, rough = (ridged(X * 0.0021, Z * 0.0021, 4, 77) - 0.45) * 0.42;
  let top = y;
  for (const s of SUMMITS) {
    const dx = X - s.x, dz = Z - s.z, d = Math.hypot(dx, dz) / s.foot;
    if (d >= 1.48) continue;
    // Close in along an arête, further out down the bowls between them.
    const arm = Math.abs(Math.sin((Math.atan2(dz, dx) + s.turn + bend) * 1.5)), out = d * (0.68 + 0.62 * Math.pow(1 - arm, 0.8));
    if (out < 1) top = Math.max(top, VALLEY_Y + s.height * (Math.pow(1 - out, 1.32) + rough * Math.min(1, out * 4) * (1 - out)));
  }
  return THREE.MathUtils.lerp(y, top, THREE.MathUtils.smoothstep(rr, SKYLINE, SKYLINE + 900));
}

/**
 * World height of the mountain at (X, Z), without the run's detail meshes.
 * `sink` metres lower where the detailed run/walls cover it.
 */
export function mountainHeight(X: number, Z: number, sink = true, slopeDeg = 14) {
  // Use the same fall-line datum as the chosen trail, including its valley.
  const angle = THREE.MathUtils.degToRad(slopeDeg);
  const cos = Math.cos(angle);
  const delta = slopeDeg === 14 ? 0 : Math.tan(angle) - TAN;
  const s = spine(Z) - Math.min(Z, 610 * cos) * delta;
  const side = X < 0 ? -1 : 1;
  const d = Math.abs(X) - HALF;
  // Local z along the slope (the walls' own coordinate), clamped to their range for the noise.
  const zl = Z / cos;
  // Valley walls continue the run's walls (world Y = plane + h / cos for slope-space h).
  let lat = d > 0 ? wallHeight(Math.min(d, 900), THREE.MathUtils.clamp(zl, -400, 1200), side) / cos : 0;
  // Above the top of the walls the run's groove fades out into one open face.
  lat *= 1 - 0.75 * THREE.MathUtils.smoothstep(-Z, 68, 420);
  // Down in the valley the walls open out into a broad basin.
  const basin = THREE.MathUtils.smoothstep(Z, 700, 1700);
  lat *= 1 - basin * 0.55;
  let y = s + lat + ranges(X, Z);
  // Gentle rolls on the valley floor.
  y += (fbm(X * 0.006, Z * 0.006, 3, 61) - 0.5) * 10 * basin;
  y = skyline(X, Z, y);
  if (sink) {
    // Hidden under the detailed meshes: well below the run (dug landings go ~5 m
    // down), a few metres under the walls, rising to meet them near their outer edge.
    const inZ = 1 - THREE.MathUtils.smoothstep(Math.max(WALL_Z0 + 6 - zl, zl - (WALL_Z1 - 6), 0), 0, 6);
    const underRun = 1 - THREE.MathUtils.smoothstep(d, 4, 10);
    const inWall = 1 - THREE.MathUtils.smoothstep(d, WALL_REACH - 16, WALL_REACH - 2);
    const runZ = 1 - THREE.MathUtils.smoothstep(Math.max(-zl - 2, zl - 748, 0), 0, 6);
    y -= Math.max(inZ * inWall * 3.5, underRun * runZ * (slopeDeg === 14 ? 14 : 22));
    // The start platform is cut into the slope.
    if (Math.abs(X) < 46 && Z < 2) {
      // Behind it the snow rises gently from just under the platform's edge.
      const behind = Math.max(0, -44 - Z);
      if (behind < 60) y = Math.min(y, -6 + behind * 0.4 + Math.max(0, Math.abs(X) - 30) * 0.3);
    }
  }
  return y;
}

const SNOW = new THREE.Color(0.95, 0.965, 1.0);

export interface Mountain {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  /** Vertices and triangles of the rideable inner part, for a physics collider. */
  collider: { vertices: Float32Array; indices: Uint32Array };
  forest: THREE.Group;
}

export function buildMountain(opts: { lowDetail: boolean; slopeDeg?: number }): Mountain {
  // Polar grid round the middle of the run: every cell is roughly square and
  // grows with distance (a few metres near the run, ~200 m at the horizon),
  // so detail falls off evenly in every direction with no stretched streaks.
  const CX = 0, CZ = 300;
  const nTheta = opts.lowDetail ? 192 : 288;
  const ratio = 1 + (Math.PI * 2) / nTheta;
  const radii: number[] = [];
  for (let r = 24; r < WORLD_RADIUS; r *= ratio) radii.push(r);
  radii.push(WORLD_RADIUS);
  // Past SKYLINE the rings carry twice the points, so ridgelines stay sharp against the sky.
  const kFar = radii.findIndex((r) => r > SKYLINE) + 1;
  const pos: number[] = [];
  const ring = (k: number, n: number) => {
    const r = k === 0 ? 4 : radii[k - 1];
    for (let i = 0; i < n; i++) {
      // Stagger alternate rings by half a step: triangles come out near-equilateral.
      const a = ((i + (k % 2) * 0.5) / n) * Math.PI * 2;
      const X = CX + Math.cos(a) * r, Z = CZ + Math.sin(a) * r;
      const y = mountainHeight(X, Z, true, opts.slopeDeg);
      pos.push(X, r > SKYLINE ? scenicHeight(X, Z, y) : y, Z);
    }
  };
  for (let k = 0; k <= kFar; k++) ring(k, nTheta);
  const farStart = pos.length / 3;
  // The fine rings start one ring in, so the two grids overlap and leave no gap.
  for (let k = kFar - 1; k <= radii.length; k++) ring(k, nTheta * 2);
  const tri = (k0: number, k1: number, n = nTheta, first = 0, kBase = 0) => {
    const out: number[] = [];
    for (let k = k0; k < k1; k++) {
      const odd = k % 2, row = first + (k - kBase) * n;
      for (let i = 0; i < n; i++) {
        const i1 = (i + 1) % n;
        const a = row + i, b = row + i1;
        const c = row + n + i, d = row + n + i1;
        // Winding so faces point up (+y); pick the diagonal that suits the stagger.
        if (!odd) { out.push(a, b, c, b, d, c); }
        else { out.push(a, d, c, a, b, d); }
      }
    }
    return out;
  };
  // Refine only complete scenic triangles on the forward slopes. Split
  // shared edges once, including the transition triangles at the boundary.
  // The original regular rings remain available for baked sun visibility.
  const refine = (indices: number[]) => {
    const midpoints = new Map<number, number>();
    const eligible = new Uint8Array(pos.length / 3);
    for (let i = farStart; i < eligible.length; ++i) {
      const x = pos[i * 3], z = pos[i * 3 + 2] - CZ;
      const r = Math.hypot(x, z);
      if (r > 2450 && r < 5050 && Math.abs(x) < z) eligible[i] = 1;
    }
    const midpoint = (a: number, b: number) => {
      if (!eligible[a] || !eligible[b]) return -1;
      const id = Math.min(a, b) * eligible.length + Math.max(a, b);
      const found = midpoints.get(id);
      if (found !== undefined) return found;
      const x = (pos[3 * a] + pos[3 * b]) / 2, z = (pos[3 * a + 2] + pos[3 * b + 2]) / 2;
      const index = pos.length / 3;
      pos.push(x, scenicHeight(x, z, 0), z);
      midpoints.set(id, index);
      return index;
    };
    const out: number[] = [];
    // Rotate so a-b is always split, and b-c if two edges are split.
    const split = (a: number, b: number, c: number, u: number, v: number, w: number) => {
      if (w >= 0) out.push(a, u, w, u, b, v, w, v, c, u, v, w);
      else if (v >= 0) out.push(a, u, c, u, b, v, u, v, c);
      else out.push(a, u, c, u, b, c);
    };
    for (let i = 0; i < indices.length; i += 3) {
      const a = indices[i], b = indices[i + 1], c = indices[i + 2];
      const u = midpoint(a, b), v = midpoint(b, c), w = midpoint(c, a);
      if (u >= 0 && (w < 0 || v >= 0)) split(a, b, c, u, v, w);
      else if (v >= 0) split(b, c, a, v, w, u);
      else if (w >= 0) split(c, a, b, w, u, v);
      else out.push(a, b, c);
    }
    return out;
  };
  let farFaces = refine(tri(kFar - 1, radii.length, nTheta * 2, farStart, kFar - 1));
  if (!opts.lowDetail) farFaces = refine(farFaces);
  const nVerts = pos.length / 3;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex([...tri(0, kFar), ...farFaces]);
  geo.computeVertexNormals();
  // Faces must point up: flip if the winding came out the other way.
  const nrm0 = geo.getAttribute('normal') as THREE.BufferAttribute;
  let upSum = 0;
  for (let v = 0; v < nVerts; v += 97) upSum += nrm0.getY(v);
  if (upSum < 0) {
    const idx = geo.getIndex()!;
    for (let i = 0; i < idx.count; i += 3) {
      const t = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, t);
    }
    geo.computeVertexNormals();
  }
  const nx = nVerts; // vertex count, for the passes below

  // Snow holds on anything gentler than ~35°, less where the wind strips it. The
  // vertices only carry how far past that a face is; the material draws the rock.
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const col = new Float32Array(nx * 3);
  // Sample the existing polar mesh toward the sun once at load. Far beyond
  // the rider's shadow box this lets a ridge shade a valley or another peak
  // without a second depth map. Keep the playable foreground fully dynamic.
  const sun = SKY.sunDir, logRatio = Math.log(ratio);
  // The coarser phone grid smooths more cliffs away. Calibrated separately
  // for ~8% more snow-covered surface than edbe909 (see docs/mountain-light).
  const snowBias = opts.lowDetail ? 0.013 : 0.009;
  const rockSun = new Float32Array(nx * 2);
  const visibility = (x: number, y: number, z: number, radius: number) => {
    if (radius < 250) return 1;
    let blocked = 0;
    for (let d = Math.max(60, radius * 0.04); d < 4800; d *= 1.8) {
      const dx = x + sun.x * d - CX, dz = z + sun.z * d - CZ;
      const r = Math.hypot(dx, dz);
      if (r >= WORLD_RADIUS) break;
      if (r < 24) continue;
      const k = Math.round(Math.log(r / 24) / logRatio) + 1;
      const far = k >= kFar, n = far ? nTheta * 2 : nTheta;
      const row = far ? farStart + (k - kFar + 1) * n : k * n;
      const i = Math.round(Math.atan2(dz, dx) * n / (2 * Math.PI) - (k % 2) * 0.5);
      const above = pos[(row + (i + n) % n) * 3 + 1] - (y + sun.y * d);
      // Soften the horizon by about one grid cell to hide sampling steps.
      blocked = Math.max(blocked, above / (r * 2 * Math.PI / n + 10));
      if (blocked >= 1) break;
    }
    return 1 - THREE.MathUtils.smoothstep(blocked, 0.1, 1) * THREE.MathUtils.smoothstep(radius, 250, 550);
  };
  for (let v = 0; v < nx; v++) {
    const X = pos[v * 3], Y = pos[v * 3 + 1], Z = pos[v * 3 + 2];
    const jitter = (fbm(X * 0.004, Z * 0.004, 2, 19) - 0.5) * 0.12;
    const alt = THREE.MathUtils.smoothstep(Y, 100, 1200) * 0.06;
    // The far summits are steep all over: only their sheerest faces stay bare, or they turn into plain grey cones.
    const radius = Math.hypot(X - CX, Z - CZ);
    const sheer = THREE.MathUtils.smoothstep(radius, SKYLINE, SKYLINE + 900) * 0.16;
    rockSun[2 * v + 1] = visibility(X, Y, Z, radius);
    rockSun[2 * v] = THREE.MathUtils.clamp((0.83 + alt + jitter - sheer - nrm.getY(v)) * 4, -1, 1) - snowBias;
    col.set([SNOW.r, SNOW.g, SNOW.b], v * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('rockSun', new THREE.BufferAttribute(rockSun, 2));
  bakeSnowShade(geo, { cavity: 0.8, patches: 1.4 });
  // The clearance cut underneath the detailed run can peek out behind
  // the finish. Its nearly vertical sides are artificial. Light that rim
  // like a rounded snowbank without moving the mesh or its collider.
  const bank = new THREE.Vector3(), smooth = THREE.MathUtils.smoothstep;
  const slopeCos = Math.cos(THREE.MathUtils.degToRad(opts.slopeDeg ?? 14));
  for (let v = 0; v < nx; ++v) {
    const x = pos[v * 3], z = pos[v * 3 + 2] / slopeCos;
    if (z < WALL_Z1 - 70 || z > 800 || Math.abs(x) > HALF + 42) continue;
    const weight = smooth(z, WALL_Z1 - 70, WALL_Z1 - 18) * (1 - smooth(z, 765, 800))
      * (1 - smooth(Math.abs(x) - HALF, 19, 42));
    bank.fromBufferAttribute(nrm, v);
    bank.y += weight * 4.5;
    bank.normalize();
    nrm.setXYZ(v, bank.x, bank.y, bank.z);
    rockSun[2 * v] = THREE.MathUtils.lerp(rockSun[2 * v], -1, weight);
    const shade = .82 + .11 * bank.y + .06 * (fbm(x * .06, z * .03, 2, 51) - .5);
    for (let k = 3 * v; k < 3 * v + 3; ++k) col[k] = THREE.MathUtils.lerp(col[k], shade, weight);
  }
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  addMountainRelief(material, opts.lowDetail);
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  // Physics: only the part a rider could actually reach (inner rings, ~1.6 km round).
  const kc = radii.findIndex((r) => r > 1600) + 1;
  const cv = new Float32Array(pos.slice(0, (kc + 1) * nTheta * 3));
  const flipped = upSum < 0;
  const ciArr = tri(0, kc);
  if (flipped) for (let i = 0; i < ciArr.length; i += 3) { const t = ciArr[i + 1]; ciArr[i + 1] = ciArr[i + 2]; ciArr[i + 2] = t; }
  const ci = new Uint32Array(ciArr);

  const forest = buildDistantForest(opts.lowDetail ? 2600 : 5200, opts.slopeDeg);
  return { mesh, material, collider: { vertices: cv, indices: ci }, forest };
}

/** Beyond the walls only, bake two tightly cropped profiles and cross them
 * at the bole. Opaque alpha test, four triangles per distant tree. */
function forestProfiles() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const ctx = canvas.getContext('2d')!, rand = mulberry32(914);
  ctx.lineCap = 'round';
  for (const x of [64, 192]) {
    ctx.fillStyle = '#34424b';
    ctx.fillRect(x - 4, 12, 8, 244);
    for (let j = 0; j < 49; j++) {
      const t = 1 - j / 49, y = 10 + t * 190, start = x + 5 * Math.sin(t * 5);
      const reach = (j % 2 ? 1 : -1) * (5 + t ** 0.8 * (15 + 37 * rand()));
      const drop = (0.32 + rand() * 0.49) * Math.abs(reach);
      for (let k = 0; k < 2; k++) {
        ctx.lineWidth = (k ? 3 : 6) + t * 5;
        ctx.strokeStyle = k ? (reach > 0 ? '#d8d8d5' : '#a4acb4') : j % 3 ? '#253e3f' : '#345854';
        ctx.beginPath();
        ctx.moveTo(start, y - k * 3);
        ctx.quadraticCurveTo(start + 0.5 * reach, y + drop * 0.12 - k * 5, start + reach * (1 - k * 0.16), y + drop - k * 7);
        ctx.stroke();
      }
    }
  }
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute([
    -2.8, 0, 0, 2.8, 0, 0, -2.8, 12, 0, 2.8, 12, 0,
    0, 0, -2.8, 0, 0, 2.8, 0, 12, -2.8, 0, 12, 2.8,
  ], 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute([
    0, 0, 0.5, 0, 0, 1, 0.5, 1, 0.5, 0, 1, 0, 0.5, 1, 1, 1,
  ], 2));
  geo.setIndex([0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6]);
  const mat = new THREE.MeshBasicMaterial({ map, alphaTest: 0.284, side: THREE.DoubleSide });
  return { geo, mat };
}

function buildDistantForest(count: number, slopeDeg = 14) {
  const { geo, mat } = forestProfiles();
  const rand = mulberry32(404);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const mats: THREE.Matrix4[] = [];
  let guard = 0, siblings = 0, cx = 0, cz = 0;
  while (mats.length < count && guard++ < count * 50) {
    // Sample a ring 200 m – 3.5 km round the run, denser nearer.
    const ang = rand() * Math.PI * 2;
    const r = 200 + Math.pow(rand(), 1.6) * 3300;
    // Dense fingers of regeneration along the drainage, sparse high ridges.
    const child = siblings-- > 0;
    const X = child ? cx + (rand() - 0.5) * 61 : Math.cos(ang) * r;
    const Z = child ? cz + (rand() - 0.5) * 107 : 300 + Math.sin(ang) * r * 1.2;
    // Skip the run and its detailed walls (they have their own trees).
    const zl = Z / COS;
    if (Math.abs(X) < HALF + WALL_REACH - 10 && zl > WALL_Z0 - 20 && zl < WALL_Z1 + 10) continue;
    // Keep the resort clearing at the bottom open.
    if (Math.abs(X) < 260 && Z > 690 && Z < 1050) continue;
    const Y = mountainHeight(X, Z, false, slopeDeg);
    if (Y > VALLEY_Y + 420 + (fbm(X * 0.003, Z * 0.003, 2, 9) - 0.5) * 160) continue;
    // Slope from neighbours: trees don't grow on cliffs.
    const dx = mountainHeight(X + 4, Z, false, slopeDeg) - mountainHeight(X - 4, Z, false, slopeDeg);
    const dz = mountainHeight(X, Z + 4, false, slopeDeg) - mountainHeight(X, Z - 4, false, slopeDeg);
    if (Math.hypot(dx, dz) / 8 > 0.75) continue;
    // Clumps and glades.
    const altitude = THREE.MathUtils.smoothstep(Y - VALLEY_Y, 90, 420);
    const hollow = fbm(X * 0.012, Z * 0.006, 3, 33);
    if (hollow < (child ? 0.34 : 0.5) + altitude * 0.12 || rand() < altitude * 0.55) continue;
    if (!child) {
      cx = X;
      cz = Z;
      siblings = Math.floor((5 + rand() * 16) * (1 - altitude * 0.65));
    }
    const k = (0.62 + rand() * 0.9) * (1 - 0.3 * altitude);
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    s.set(k, k * (0.85 + rand() * 0.4), k);
    p.set(X, scenicHeight(X, Z, Y) - 0.4, Z);
    mats.push(m.compose(p, q, s).clone());
  }
  const mesh = new THREE.InstancedMesh(geo, mat, mats.length);
  mats.forEach((mm, i) => mesh.setMatrixAt(i, mm));
  const tint = new THREE.Color();
  for (let i = 0; i < mats.length; i++) {
    const l = 0.92 + rand() * 0.27;
    mesh.setColorAt(i, tint.setRGB(l, l, l));
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.receiveShadow = true;
  const g = new THREE.Group();
  g.add(mesh);
  return g;
}
