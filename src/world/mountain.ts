import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { fbm, valueNoise, mulberry32 } from './noise';
import { wallHeight } from './scenery';
import { bakeSnowShade } from './terrainShade';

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

/**
 * World height of the mountain at (X, Z), without the run's detail meshes.
 * `sink` metres lower where the detailed run/walls cover it.
 */
export function mountainHeight(X: number, Z: number, sink = true) {
  const s = spine(Z);
  const side = X < 0 ? -1 : 1;
  const d = Math.abs(X) - HALF;
  // Local z along the slope (the walls' own coordinate), clamped to their range for the noise.
  const zl = Z / COS;
  // Valley walls continue the run's walls (world Y = plane + h / cos for slope-space h).
  let lat = d > 0 ? wallHeight(Math.min(d, 900), THREE.MathUtils.clamp(zl, -400, 1200), side) / COS : 0;
  // Above the top of the walls the run's groove fades out into one open face.
  lat *= 1 - 0.75 * THREE.MathUtils.smoothstep(-Z, 68, 420);
  // Down in the valley the walls open out into a broad basin.
  const basin = THREE.MathUtils.smoothstep(Z, 700, 1700);
  lat *= 1 - basin * 0.55;
  let y = s + lat + ranges(X, Z);
  // Gentle rolls on the valley floor.
  y += (fbm(X * 0.006, Z * 0.006, 3, 61) - 0.5) * 10 * basin;
  if (sink) {
    // Hidden under the detailed meshes: well below the run (dug landings go ~5 m
    // down), a few metres under the walls, rising to meet them near their outer edge.
    const inZ = 1 - THREE.MathUtils.smoothstep(Math.max(WALL_Z0 + 6 - zl, zl - (WALL_Z1 - 6), 0), 0, 6);
    const underRun = 1 - THREE.MathUtils.smoothstep(d, 4, 10);
    const inWall = 1 - THREE.MathUtils.smoothstep(d, WALL_REACH - 16, WALL_REACH - 2);
    const runZ = 1 - THREE.MathUtils.smoothstep(Math.max(-zl - 2, zl - 748, 0), 0, 6);
    y -= Math.max(inZ * inWall * 3.5, underRun * runZ * 14);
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
const ROCK = new THREE.Color(0.36, 0.34, 0.33);
const ROCK_DARK = new THREE.Color(0.2, 0.2, 0.21);

export interface Mountain {
  mesh: THREE.Mesh;
  material: THREE.MeshStandardMaterial;
  /** Vertices and triangles of the rideable inner part, for a physics collider. */
  collider: { vertices: Float32Array; indices: Uint32Array };
  forest: THREE.Group;
}

export function buildMountain(opts: { lowDetail: boolean }): Mountain {
  // Polar grid round the middle of the run: every cell is roughly square and
  // grows with distance (a few metres near the run, ~200 m at the horizon),
  // so detail falls off evenly in every direction with no stretched streaks.
  const CX = 0, CZ = 300;
  const nTheta = opts.lowDetail ? 192 : 288;
  const ratio = 1 + (Math.PI * 2) / nTheta;
  const radii: number[] = [];
  for (let r = 24; r < WORLD_RADIUS; r *= ratio) radii.push(r);
  radii.push(WORLD_RADIUS);
  const nr = radii.length + 1; // + the centre point ring
  const nVerts = nTheta * nr;
  const pos = new Float32Array(nVerts * 3);
  for (let k = 0; k < nr; k++) {
    const r = k === 0 ? 4 : radii[k - 1];
    for (let i = 0; i < nTheta; i++) {
      // Stagger alternate rings by half a step: triangles come out near-equilateral.
      const a = ((i + (k % 2) * 0.5) / nTheta) * Math.PI * 2;
      const X = CX + Math.cos(a) * r, Z = CZ + Math.sin(a) * r;
      const v = (k * nTheta + i) * 3;
      pos[v] = X;
      pos[v + 1] = mountainHeight(X, Z);
      pos[v + 2] = Z;
    }
  }
  const tri = (k0: number, k1: number) => {
    const out: number[] = [];
    for (let k = k0; k < k1; k++) {
      const odd = k % 2;
      for (let i = 0; i < nTheta; i++) {
        const i1 = (i + 1) % nTheta;
        const a = k * nTheta + i, b = k * nTheta + i1;
        const c = (k + 1) * nTheta + i, d = (k + 1) * nTheta + i1;
        // Winding so faces point up (+y); pick the diagonal that suits the stagger.
        if (!odd) { out.push(a, b, c, b, d, c); }
        else { out.push(a, d, c, a, b, d); }
      }
    }
    return out;
  };
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(tri(0, nr - 1));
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

  // Colour: snow holds on anything gentler than ~38°, rock shows on steeper faces,
  // more of it high up where the wind strips the snow. Noise breaks the line up.
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const col = new Float32Array(nx * 3);
  const c = new THREE.Color();
  for (let v = 0; v < nx; v++) {
    const X = pos[v * 3], Y = pos[v * 3 + 1], Z = pos[v * 3 + 2];
    const up = nrm.getY(v);
    const jitter = (fbm(X * 0.02, Z * 0.02, 3, 17) - 0.5) * 0.16 + (fbm(X * 0.004, Z * 0.004, 2, 19) - 0.5) * 0.12;
    const alt = THREE.MathUtils.smoothstep(Y, 300, 1400) * 0.06;
    const snowLine = 0.77 + alt + jitter; // cos of the steepest angle snow holds on
    const rock = 1 - THREE.MathUtils.smoothstep(up, snowLine - 0.05, snowLine + 0.04);
    c.copy(SNOW).lerp(fbm(X * 0.01, Z * 0.01, 2, 5) > 0.55 ? ROCK_DARK : ROCK, rock);
    col.set([c.r, c.g, c.b], v * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  bakeSnowShade(geo, { cavity: 0.8, patches: 1.4 });
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const mesh = new THREE.Mesh(geo, material);
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  // Physics: only the part a rider could actually reach (inner rings, ~1.6 km round).
  const kc = radii.findIndex((r) => r > 1600) + 1;
  const cv = pos.slice(0, (kc + 1) * nTheta * 3);
  const flipped = upSum < 0;
  const ciArr = tri(0, kc);
  if (flipped) for (let i = 0; i < ciArr.length; i += 3) { const t = ciArr[i + 1]; ciArr[i + 1] = ciArr[i + 2]; ciArr[i + 2] = t; }
  const ci = new Uint32Array(ciArr);

  const forest = buildDistantForest(opts.lowDetail ? 2600 : 5200);
  return { mesh, material, collider: { vertices: cv, indices: ci }, forest };
}

/**
 * Forest on the mountain beyond the walls: simple snowy conifer silhouettes
 * (two stacked cones, ~30 triangles), instanced. From a few hundred metres
 * away, through the haze, that's all a tree is. Below the treeline (~350 m
 * above the valley) and on slopes gentle enough to hold trees, in clumps.
 */
function buildDistantForest(count: number) {
  const parts: THREE.BufferGeometry[] = [];
  const cone = (r: number, h: number, y: number, sides: number, color: THREE.Color) => {
    const g = new THREE.ConeGeometry(r, h, sides, 1, true).translate(0, y + h / 2, 0).toNonIndexed();
    const n = g.getAttribute('position').count;
    const cc = new Float32Array(n * 3);
    const p = g.getAttribute('position');
    for (let i = 0; i < n; i++) {
      // Snow on the upper side of each tier, dark green underneath.
      const top = p.getY(i) > y + h * 0.6 ? 1 : 0;
      const k = top ? new THREE.Color(0.55, 0.6, 0.64) : color;
      cc.set([k.r, k.g, k.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(cc, 3));
    g.deleteAttribute('uv');
    return g;
  };
  const green = new THREE.Color(0.045, 0.085, 0.06);
  parts.push(cone(2.6, 6.5, 1.2, 5, green), cone(1.6, 5.5, 5.2, 5, green));
  const trunk = new THREE.CylinderGeometry(0.25, 0.35, 2, 3, 1, true).translate(0, 1, 0).toNonIndexed();
  const tc = new Float32Array(trunk.getAttribute('position').count * 3).fill(0.18);
  trunk.setAttribute('color', new THREE.BufferAttribute(tc, 3));
  trunk.deleteAttribute('uv');
  parts.push(trunk);
  const geo = mergeGeometries(parts)!;
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, flatShading: false });
  const rand = mulberry32(404);
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const mats: THREE.Matrix4[] = [];
  let guard = 0;
  while (mats.length < count && guard++ < count * 30) {
    // Sample a ring 200 m – 3.5 km round the run, denser nearer.
    const ang = rand() * Math.PI * 2;
    const r = 200 + Math.pow(rand(), 1.6) * 3300;
    const X = Math.cos(ang) * r, Z = 300 + Math.sin(ang) * r * 1.2;
    // Skip the run and its detailed walls (they have their own trees).
    const zl = Z / COS;
    if (Math.abs(X) < HALF + WALL_REACH - 10 && zl > WALL_Z0 - 20 && zl < WALL_Z1 + 10) continue;
    // Keep the resort clearing at the bottom open.
    if (Math.abs(X) < 260 && Z > 690 && Z < 1050) continue;
    const Y = mountainHeight(X, Z, false);
    if (Y > VALLEY_Y + 420 + (fbm(X * 0.003, Z * 0.003, 2, 9) - 0.5) * 160) continue;
    // Slope from neighbours: trees don't grow on cliffs.
    const dx = mountainHeight(X + 4, Z, false) - mountainHeight(X - 4, Z, false);
    const dz = mountainHeight(X, Z + 4, false) - mountainHeight(X, Z - 4, false);
    if (Math.hypot(dx, dz) / 8 > 0.75) continue;
    // Clumps and glades.
    if (fbm(X * 0.012, Z * 0.012, 2, 33) < 0.47) continue;
    const k = 0.8 + rand() * 0.9;
    q.setFromAxisAngle(up, rand() * Math.PI * 2);
    s.set(k, k * (0.85 + rand() * 0.4), k);
    p.set(X, Y - 0.4, Z);
    mats.push(m.compose(p, q, s).clone());
  }
  const mesh = new THREE.InstancedMesh(geo, mat, mats.length);
  mats.forEach((mm, i) => mesh.setMatrixAt(i, mm));
  const tint = new THREE.Color();
  for (let i = 0; i < mats.length; i++) {
    const l = 0.8 + rand() * 0.35;
    mesh.setColorAt(i, tint.setRGB(l, l, l));
  }
  mesh.instanceMatrix.needsUpdate = true;
  mesh.computeBoundingSphere();
  mesh.receiveShadow = true;
  const g = new THREE.Group();
  g.add(mesh);
  return g;
}
