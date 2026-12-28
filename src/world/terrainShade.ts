import * as THREE from 'three';
import { fbm } from './noise';

/**
 * Bakes the light snow actually gets into a terrain mesh's vertex colours,
 * so the mountain isn't one flat white:
 *
 *  - hollows and the bottoms of dips see less of the sky,
 *  - crests and wind lips catch more light and read warm white,
 *  - broad patches drift a few percent lighter/darker (wind-packed vs fresh),
 *  - steep faces are scoured a little greyer.
 *
 * Works on any indexed mesh (curvature from its own triangles). Multiplies
 * into an existing colour attribute if there is one.
 */
export function bakeSnowShade(
  geo: THREE.BufferGeometry,
  opts: { cavity?: number; patches?: number; steep?: number; toWorld?: THREE.Matrix4 } = {},
) {
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const n = pos.count;
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const idx = geo.getIndex();
  // Sum of neighbour offsets per vertex.
  const sum = new Float32Array(n * 3);
  const cnt = new Float32Array(n);
  const len = new Float32Array(n);
  const addEdge = (a: number, b: number) => {
    const dx = pos.getX(b) - pos.getX(a), dy = pos.getY(b) - pos.getY(a), dz = pos.getZ(b) - pos.getZ(a);
    sum[a * 3] += dx; sum[a * 3 + 1] += dy; sum[a * 3 + 2] += dz;
    cnt[a]++;
    len[a] += Math.hypot(dx, dy, dz);
  };
  if (idx) {
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i), b = idx.getX(i + 1), c = idx.getX(i + 2);
      addEdge(a, b); addEdge(b, a); addEdge(b, c); addEdge(c, b); addEdge(c, a); addEdge(a, c);
    }
  }
  let col = geo.getAttribute('color') as THREE.BufferAttribute | undefined;
  if (!col) {
    col = new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3);
    geo.setAttribute('color', col);
  }
  const cavK = opts.cavity ?? 1;
  const patchK = opts.patches ?? 1;
  const steepK = opts.steep ?? 1;
  const shade = new THREE.Color(0x757779);
  const slate = new THREE.Color(0x5e6062);
  const warm = new THREE.Color(1.0, 0.994, 0.98);
  const c = new THREE.Color();
  const w = new THREE.Vector3();
  const wn = new THREE.Vector3();
  const nm = opts.toWorld ? new THREE.Matrix3().getNormalMatrix(opts.toWorld) : null;
  for (let i = 0; i < n; i++) {
    const k = cnt[i] || 1;
    const avgLen = len[i] / k || 1;
    // Mean offset to the neighbours along the normal, relative to edge length:
    // > 0 means the neighbours sit above this vertex (a hollow).
    const cav = ((sum[i * 3] * nrm.getX(i) + sum[i * 3 + 1] * nrm.getY(i) + sum[i * 3 + 2] * nrm.getZ(i)) / k) / avgLen;
    const t = THREE.MathUtils.clamp(cav * 6 * cavK, -1, 1);
    c.setRGB(1, 1, 1);
    if (t > 0) c.lerp(shade, t * 0.49);
    else c.lerp(warm, -t);
    w.fromBufferAttribute(pos, i);
    wn.fromBufferAttribute(nrm, i);
    if (opts.toWorld) { w.applyMatrix4(opts.toWorld); wn.applyMatrix3(nm!).normalize(); }
    // Broad drift: ~60 m and ~15 m patches.
    const p = fbm(w.x * 0.016 + 7, w.z * 0.016 - 3, 3, 91) * 0.7 + fbm(w.x * 0.07, w.z * 0.07, 2, 13) * 0.3;
    const drift = 1 + (p - 0.5) * 0.09 * patchK;
    // Wind-scoured faces lose light without picking up a blue cast.
    const steep = THREE.MathUtils.smoothstep(1 - wn.y, 0.18, 0.5) * 0.17 * steepK;
    c.lerp(slate, steep * 0.55).multiplyScalar(1 - steep);
    col.setXYZ(
      i,
      col.getX(i) * c.r * drift,
      col.getY(i) * c.g * drift,
      col.getZ(i) * c.b * drift,
    );
  }
  col.needsUpdate = true;
}

/** Plain white vertex colours, for meshes that share a vertex-coloured material. */
export function whiteColors(geo: THREE.BufferGeometry) {
  const n = geo.getAttribute('position').count;
  geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).fill(1), 3));
  return geo;
}

/** Desktop-only infill over loose snow. Split both axes of each cell the
 * same number of times so the coarse diagonal is exactly preserved. A
 * single preallocated window is repopulated only on coarse cell crossings.
 * The displacement reaches zero before a row scrolls out of that window. */
export class PowderPatch {
  private readonly step: number;
  private readonly extent: number;
  private readonly dx: number;
  private readonly dz: number;
  private readonly verts: THREE.InterleavedBuffer;
  private readonly mesh: THREE.Mesh;
  private left = Infinity;
  private top = Infinity;
  private readonly local = new THREE.Vector3();

  constructor(private readonly base: THREE.PlaneGeometry, mat: THREE.Material, frame: THREE.Object3D, order: number) {
    const p = base.parameters;
    this.dx = p.width / p.widthSegments;
    this.dz = p.height / p.heightSegments;
    this.step = Math.round((this.dx + this.dz) * 2);
    this.extent = Math.ceil(12 / Math.min(this.dx, this.dz));
    const cells = 2 * this.extent * this.step, g = new THREE.PlaneGeometry(1, 1, cells, cells);
    this.verts = new THREE.InterleavedBuffer(new Float32Array((cells + 1) ** 2 * 18), 18).setUsage(THREE.DynamicDrawUsage);
    const link = (name: string, n: number, start: number) =>
      g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.verts, n, start));
    link('position', 3, 0); link('normal', 3, 3); link('color', 3, 6);
    link('snowMask', 4, 9); link('uv', 2, 13); link('snowDune', 3, 15);
    this.mesh = new THREE.Mesh(g, mat);
    this.mesh.name = 'Powder detail';
    this.mesh.renderOrder = order;
    this.mesh.receiveShadow = true;
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    frame.add(this.mesh);
  }

  update(eye: THREE.Vector3) {
    const p = this.base.parameters, nx = p.widthSegments, nz = p.heightSegments;
    const source = this.base.attributes, pos = source.position;
    this.local.copy(eye).applyMatrix4(this.inverse.copy(this.mesh.parent!.matrixWorld).invert());
    const u = (this.local.x - pos.getX(0)) / this.dx, v = (this.local.z - pos.getZ(0)) / this.dz;
    const half = this.extent, n = half * 2 * this.step;
    if (u < -half || u > nx + half || v < -half || v > nz + half) {
      this.mesh.visible = false;
      this.left = Infinity;
      return;
    }
    const left = THREE.MathUtils.clamp(Math.round(u) - half, 0, nx - 2 * half);
    const top = THREE.MathUtils.clamp(Math.round(v) - half, 0, nz - 2 * half);
    if (left === this.left && top === this.top) return;
    this.left = left;
    this.top = top;
    const d = this.verts.array, normal = source.normal, color = source.color, mask = source.snowMask;
    let active = false;
    for (let j = 0; j <= n; ++j) for (let i = 0; i <= n; ++i) {
      const k = (j * (n + 1) + i) * 18;
      const sx = left + i / this.step, sz = top + j / this.step;
      const ix = Math.min(nx - 1, Math.floor(sx)), iz = Math.min(nz - 1, Math.floor(sz));
      const x = pos.getX(ix) + (sx - ix) * this.dx, z = pos.getZ(iz * (nx + 1)) + (sz - iz) * this.dz;
      const low = sx - ix + sz - iz <= 1, a = iz * (nx + 1) + ix;
      const b = low ? a + 1 : a + nx + 1, c = low ? a + nx + 1 : a + 1, h = low ? a : a + nx + 2;
      const wb = low ? sx - ix : 1 - (sx - ix), wc = low ? sz - iz : 1 - (sz - iz), wh = 1 - wb - wc;
      d[k] = x;
      d[k + 1] = wh * pos.getY(h) + wb * pos.getY(b) + wc * pos.getY(c);
      d[k + 2] = z;
      for (let m = 0; m < 3; m++) {
        d[k + 3 + m] = wh * normal.array[h * 3 + m] + wb * normal.array[b * 3 + m] + wc * normal.array[c * 3 + m];
        d[k + 6 + m] = wh * color.array[h * 3 + m] + wb * color.array[b * 3 + m] + wc * color.array[c * 3 + m];
      }
      for (let m = 0; m < 4; m++) d[k + 9 + m] = wh * mask.array[h * 4 + m] + wb * mask.array[b * 4 + m] + wc * mask.array[c * 4 + m];
      d[k + 13] = x / 6;
      d[k + 14] = z / 6;
      const soft = d[k + 9] * (1 - d[k + 11]);
      d[k + 15] = soft * .045 * THREE.MathUtils.smoothstep(fbm(.71 * x + .26 * z, 1.3 * z - .49 * x, 2, 184), .21, .76);
      if (soft > .01) active = true;
    }
    this.mesh.visible = active;
    if (!active) return;
    const row = 18 * (n + 1);
    for (let k = 15; k < d.length; k += 18) {
      d[k + 1] = k % row < 18 || k % row > row - 18 ? 0 : (d[k - 18] - d[k + 18]) * this.step / (2 * this.dx);
      d[k + 2] = k < row || k + row >= d.length ? 0 : (d[k - row] - d[k + row]) * this.step / (2 * this.dz);
    }
    this.verts.needsUpdate = true;
  }

  private readonly inverse = new THREE.Matrix4();
}
